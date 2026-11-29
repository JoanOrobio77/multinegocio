-- Quien importa dice si el documento trae precios de compra o de venta.
-- Corre una sola vez, después de 012.
-- Una instalación nueva no lo necesita: schema.sql ya incluye esta columna.

alter table import_jobs
  add column if not exists price_kind text not null default 'compra';

alter table import_jobs
  drop constraint if exists import_jobs_price_kind_check;

alter table import_jobs
  add constraint import_jobs_price_kind_check
  check (price_kind in ('compra', 'venta'));
