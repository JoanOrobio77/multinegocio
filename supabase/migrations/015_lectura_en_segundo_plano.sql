-- Lectura de facturas con IA en segundo plano.
-- Corre una sola vez, después de 014.
-- Una instalación nueva no lo necesita: schema.sql ya lo incluye.

-- 'en_cola': la factura se está leyendo; la página de revisión se actualiza sola.
alter table import_jobs drop constraint if exists import_jobs_status_check;
alter table import_jobs add constraint import_jobs_status_check
  check (status in ('en_cola', 'revisando', 'confirmado', 'fallido'));

-- Cuándo empezó la lectura. Sirve para saber si quedó atascada y permitir reintentar.
alter table import_jobs add column if not exists lectura_desde timestamptz;
