-- Equivalencias aprendidas al confirmar una importación.
-- Corre una sola vez, después de 013.
-- Una instalación nueva no lo necesita: schema.sql y grants.sql ya lo incluyen.

create extension if not exists unaccent;

insert into platform_settings (key, value)
values ('import_alias_min_businesses', '{"min":3}'::jsonb)
on conflict (key) do nothing;

create table if not exists import_aliases_business (
  business_id uuid not null references businesses(id) on delete cascade,
  clave text not null check (char_length(clave) between 1 and 180),
  ejemplo text not null check (char_length(ejemplo) between 1 and 200),
  product_id uuid not null references products(id) on delete cascade,
  veces_usado int not null default 1 check (veces_usado > 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (business_id, clave)
);

create table if not exists import_aliases_global (
  clave text primary key check (char_length(clave) between 1 and 180),
  master_product_id uuid not null references master_products(id) on delete cascade,
  estado text not null default 'propuesta' check (estado in ('propuesta', 'activa')),
  confirmaciones int not null default 0 check (confirmaciones >= 0),
  created_at timestamptz not null default now()
);

create table if not exists import_alias_confirmations (
  clave text not null references import_aliases_global(clave) on delete cascade,
  business_id uuid not null references businesses(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (clave, business_id)
);

create function normalize_import_text(p_text text)
returns text
language sql
immutable
parallel safe
set search_path = public, extensions
as $$
  select btrim(regexp_replace(
    regexp_replace(
      regexp_replace(
        regexp_replace(
          regexp_replace(lower(unaccent(coalesce(p_text, ''))), '(\d+)\s*ml\M', '\1 ml', 'g'),
          '(\d+)\s*lt\M', '\1 l', 'g'
        ),
        '(\d+)\s*l\M', '\1 l', 'g'
      ),
      '(\d+)\s*kg\M', '\1 kg', 'g'
    ),
    '[^a-z0-9]+', ' ', 'g'
  ));
$$;

create function import_alias_key(p_name text, p_presentation text)
returns text
language sql
immutable
parallel safe
set search_path = public, extensions
as $$
  select case
    when extra = '' or position(extra in base) > 0 then base
    else btrim(base || ' ' || extra)
  end
  from (
    select normalize_import_text(coalesce(p_name, '')) as base,
           normalize_import_text(coalesce(p_presentation, '')) as extra
  ) parts;
$$;

create function remember_import_line(
  p_business_id uuid,
  p_action text,
  p_product uuid,
  p_master uuid,
  p_source_name text,
  p_source_presentation text
) returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_key text;
  v_example text;
  v_min int;
  v_current uuid;
  v_count int;
begin
  if p_action not in ('actualizar', 'vincular') or p_product is null then
    return;
  end if;
  v_example := left(btrim(coalesce(p_source_name, '')), 200);
  v_key := import_alias_key(v_example, p_source_presentation);
  if v_key = '' then
    return;
  end if;
  insert into import_aliases_business (business_id, clave, ejemplo, product_id)
  values (p_business_id, v_key, v_example, p_product)
  on conflict (business_id, clave) do update
    set product_id = excluded.product_id,
        ejemplo = excluded.ejemplo,
        veces_usado = import_aliases_business.veces_usado + 1,
        updated_at = now();

  if p_master is null then
    return;
  end if;
  if not exists (
    select 1 from master_products m
    where m.id = p_master and m.active and not m.draft
  ) then
    return;
  end if;

  insert into import_aliases_global (clave, master_product_id)
  values (v_key, p_master)
  on conflict (clave) do nothing;

  select master_product_id into v_current from import_aliases_global where clave = v_key;
  if v_current is distinct from p_master then
    if not exists (
      select 1 from import_alias_confirmations
      where clave = v_key and business_id <> p_business_id
    ) then
      update import_aliases_global
      set master_product_id = p_master, estado = 'propuesta', confirmaciones = 0
      where clave = v_key;
      delete from import_alias_confirmations where clave = v_key;
    else
      return;
    end if;
  end if;

  insert into import_alias_confirmations (clave, business_id)
  values (v_key, p_business_id)
  on conflict do nothing;

  select count(*) into v_count from import_alias_confirmations where clave = v_key;
  select coalesce((value->>'min')::int, 3) into v_min
  from platform_settings where key = 'import_alias_min_businesses';
  v_min := greatest(coalesce(v_min, 3), 1);
  update import_aliases_global
  set confirmaciones = v_count,
      estado = case
        when estado = 'activa' then 'activa'
        when v_count >= v_min then 'activa'
        else 'propuesta'
      end
  where clave = v_key;
end $$;

drop function if exists match_catalog_lines(uuid, jsonb);

create function match_catalog_lines(p_business_id uuid, p_lines jsonb)
returns table (
  idx int,
  master_product_id uuid,
  master_name text,
  score real,
  product_id uuid,
  product_name text,
  alias_product_id uuid,
  alias_product_name text,
  alias_master_id uuid,
  alias_master_name text,
  alias_store_product_id uuid,
  alias_store_product_name text
)
language plpgsql stable security definer set search_path = public, extensions as $$
declare
  v_line jsonb;
  v_index int := 0;
  v_name text;
  v_barcode text;
  v_key text;
  v_master uuid;
  v_label text;
  v_score real;
  v_product uuid;
  v_product_name text;
  v_alias_product uuid;
  v_alias_product_name text;
  v_alias_master uuid;
  v_alias_master_name text;
  v_alias_store uuid;
  v_alias_store_name text;
begin
  if not public.is_member(p_business_id) then
    return;
  end if;
  if jsonb_typeof(p_lines) <> 'array' then
    return;
  end if;
  for v_line in select value from jsonb_array_elements(p_lines) loop
    v_name := lower(btrim(coalesce(v_line->>'nombre', '')));
    v_barcode := nullif(btrim(coalesce(v_line->>'codigo_barras', '')), '');
    v_key := import_alias_key(v_line->>'nombre', v_line->>'presentacion');
    v_alias_product := null;
    v_alias_product_name := null;
    v_alias_master := null;
    v_alias_master_name := null;
    v_alias_store := null;
    v_alias_store_name := null;
    if v_key <> '' then
      select p.id, p.name into v_alias_product, v_alias_product_name
      from import_aliases_business a
      join products p on p.id = a.product_id and p.business_id = a.business_id
      where a.business_id = p_business_id and a.clave = v_key and p.active
      limit 1;
      select g.master_product_id, m.name || ' ' || m.presentation
        into v_alias_master, v_alias_master_name
      from import_aliases_global g
      join master_products m on m.id = g.master_product_id
      where g.clave = v_key and g.estado = 'activa' and m.active and not m.draft
      limit 1;
      if v_alias_master is not null then
        select p.id, p.name into v_alias_store, v_alias_store_name
        from products p
        where p.business_id = p_business_id and p.master_product_id = v_alias_master and p.active
        limit 1;
      end if;
    end if;
    v_master := null;
    v_label := null;
    v_score := 0;
    v_product := null;
    v_product_name := null;
    if v_barcode is not null then
      select m.id, m.name || ' ' || m.presentation, 1
        into v_master, v_label, v_score
      from master_products m
      where m.barcode = v_barcode and m.active and not m.draft
      limit 1;
    end if;
    if v_master is null and v_name <> '' then
      select m.id, m.name || ' ' || m.presentation,
             greatest(
               similarity(lower(m.name), v_name),
               similarity(lower(m.brand), v_name),
               coalesce((select max(similarity(lower(alias), v_name)) from unnest(m.aliases) alias), 0)
             )
        into v_master, v_label, v_score
      from master_products m
      where m.active and not m.draft
      order by 3 desc
      limit 1;
    end if;
    if v_score is null or v_score < 0.3 then
      v_master := null;
      v_label := null;
      v_score := coalesce(v_score, 0);
    end if;
    select p.id, p.name into v_product, v_product_name
    from products p
    where p.business_id = p_business_id
      and (
        (v_barcode is not null and p.barcode = v_barcode)
        or (v_master is not null and p.master_product_id = v_master)
        or (v_name <> '' and similarity(lower(p.name), v_name) > 0.55)
      )
    order by case when v_barcode is not null and p.barcode = v_barcode then 0 else 1 end
    limit 1;
    idx := v_index;
    master_product_id := v_master;
    master_name := v_label;
    score := v_score;
    product_id := v_product;
    product_name := v_product_name;
    alias_product_id := v_alias_product;
    alias_product_name := v_alias_product_name;
    alias_master_id := v_alias_master;
    alias_master_name := v_alias_master_name;
    alias_store_product_id := v_alias_store;
    alias_store_product_name := v_alias_store_name;
    return next;
    v_index := v_index + 1;
  end loop;
end $$;

create or replace function confirm_catalog_import(p_business_id uuid, p_lines jsonb)
returns int
language plpgsql security definer set search_path = public as $$
declare
  v_item jsonb;
  v_action text;
  v_name text;
  v_price int;
  v_qty int;
  v_cost int;
  v_master uuid;
  v_product uuid;
  v_category int;
  v_barcode text;
  v_saved int := 0;
  v_owner boolean := public.is_owner(p_business_id);
begin
  if not public.is_member(p_business_id) then
    raise exception 'No autorizado';
  end if;
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) < 1 or jsonb_array_length(p_lines) > 200 then
    raise exception 'La importación debe tener entre 1 y 200 líneas';
  end if;

  for v_item in select value from jsonb_array_elements(p_lines) loop
    v_action := coalesce(v_item->>'action', '');
    if v_action = 'omitir' then
      continue;
    end if;
    if v_action not in ('crear', 'vincular', 'actualizar') then
      raise exception 'Acción no válida';
    end if;
    v_name := btrim(coalesce(v_item->>'name', ''));
    v_price := nullif(v_item->>'price', '')::int;
    v_qty := coalesce(nullif(v_item->>'quantity', '')::int, 0);
    v_barcode := nullif(btrim(coalesce(v_item->>'barcode', '')), '');
    v_master := nullif(v_item->>'master_product_id', '')::uuid;
    if v_price is null or v_price <= 0 or v_qty < 0 or v_qty > 100000 then
      raise exception 'Revisa el precio y el stock';
    end if;
    if char_length(v_name) < 1 or char_length(v_name) > 120 then
      raise exception 'Revisa el nombre';
    end if;
    if v_master is not null and not exists (
      select 1 from master_products m where m.id = v_master and m.active and not m.draft
    ) then
      raise exception 'Ese producto del catálogo no está disponible';
    end if;
    if v_action = 'vincular' and v_master is null then
      raise exception 'Elige el producto del catálogo';
    end if;

    if v_action = 'actualizar' then
      v_product := nullif(v_item->>'product_id', '')::uuid;
      update products
      set price = v_price,
          name = v_name,
          master_product_id = coalesce(v_master, master_product_id),
          barcode = coalesce(v_barcode, barcode)
      where id = v_product and business_id = p_business_id;
      if not found then
        raise exception 'No encontramos ese producto en la tienda';
      end if;
    else
      v_category := nullif(v_item->>'category_id', '')::int;
      if not exists (
        select 1 from categories c where c.id = v_category and c.business_id = p_business_id
      ) then
        raise exception 'La categoría no es de esta tienda';
      end if;
      insert into products (
        business_id, category_id, name, description, price, master_product_id, barcode, kind
      ) values (
        p_business_id, v_category, v_name, nullif(btrim(coalesce(v_item->>'presentation', '')), ''),
        v_price, v_master, v_barcode, 'product'
      ) returning id into v_product;
    end if;

    if v_owner and nullif(v_item->>'cost', '') is not null then
      v_cost := (v_item->>'cost')::int;
      if v_cost is null or v_cost < 0 then
        raise exception 'Costo o stock mínimo inválido';
      end if;
      update products set cost = v_cost where id = v_product and business_id = p_business_id;
    end if;
    if v_qty > 0 then
      insert into inventory_movements (business_id, product_id, quantity, reason, note)
      values (p_business_id, v_product, v_qty, 'entrada', 'Importación');
    end if;
    perform remember_import_line(
      p_business_id,
      v_action,
      v_product,
      v_master,
      coalesce(nullif(btrim(v_item->>'source_name'), ''), v_name),
      v_item->>'source_presentation'
    );
    v_saved := v_saved + 1;
  end loop;
  return v_saved;
end $$;

alter table import_aliases_business enable row level security;
alter table import_aliases_global enable row level security;
alter table import_alias_confirmations enable row level security;

drop policy if exists "miembros leen equivalencias" on import_aliases_business;
drop policy if exists "dueño olvida equivalencias" on import_aliases_business;
drop policy if exists "superadmin lee equivalencias globales" on import_aliases_global;
drop policy if exists "superadmin aprueba equivalencias globales" on import_aliases_global;
drop policy if exists "superadmin borra equivalencias globales" on import_aliases_global;
drop policy if exists "superadmin lee confirmaciones de equivalencias" on import_alias_confirmations;

create policy "miembros leen equivalencias" on import_aliases_business for select to authenticated
  using (is_member(business_id));
create policy "dueño olvida equivalencias" on import_aliases_business for delete to authenticated
  using (is_owner(business_id));

create policy "superadmin lee equivalencias globales" on import_aliases_global for select to authenticated
  using (is_platform_admin());
create policy "superadmin aprueba equivalencias globales" on import_aliases_global for update to authenticated
  using (is_platform_admin()) with check (is_platform_admin());
create policy "superadmin borra equivalencias globales" on import_aliases_global for delete to authenticated
  using (is_platform_admin());

create policy "superadmin lee confirmaciones de equivalencias" on import_alias_confirmations for select to authenticated
  using (is_platform_admin());

revoke all on function normalize_import_text(text) from public, anon, authenticated;
revoke all on function import_alias_key(text, text) from public, anon, authenticated;
revoke all on function remember_import_line(uuid, text, uuid, uuid, text, text) from public, anon, authenticated;
revoke all on function match_catalog_lines(uuid, jsonb) from public, anon, authenticated;
grant execute on function normalize_import_text(text), import_alias_key(text, text) to authenticated;
grant execute on function match_catalog_lines(uuid, jsonb) to authenticated;
grant select, delete on import_aliases_business to authenticated;
grant select, update, delete on import_aliases_global to authenticated;
grant select on import_alias_confirmations to authenticated;