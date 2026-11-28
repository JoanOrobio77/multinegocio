-- La clave de servicio confirma la lectura. Corre una sola vez, después de 011.
-- Una instalación nueva no lo necesita: grants.sql ya incluye este permiso.

do $$
begin
  if exists (select 1 from pg_roles where rolname = 'service_role') then
    grant select on ai_usage to service_role;
  end if;
end $$;
