-- Fase 0: tabelle minime per validare il flusso su un singolo sito.
-- Il modello completo (organizations, RLS, companies, ...) arriva in Fase 1.
create table sites (
  id uuid primary key default gen_random_uuid(),
  site_key text not null unique,
  name text not null,
  domains text[] not null,
  excluded_ips text[] not null default '{}',
  retention_days int not null default 180,
  created_at timestamptz not null default now()
);

create table visits (
  id uuid primary key default gen_random_uuid(),
  site_id uuid not null references sites(id) on delete cascade,
  client_vid text not null,
  started_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  active_seconds int not null default 0,
  referrer text,
  utm jsonb,
  landing_path text,
  is_bot boolean not null default false,
  -- IP in chiaro solo per l'identificazione: azzerato dopo il lavoro e comunque entro 24 ore.
  ip_hmac text,
  ip_plain text,
  ip_plain_expires_at timestamptz,
  -- pending | identified | operator | unknown | skipped | budget_stopped | failed
  status text not null default 'pending',
  skip_reason text,
  verdict text,
  company_name text,
  operator_name text,
  company_domain text,
  country text,
  confidence real,
  provider text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);
create index visits_site_client on visits(site_id, client_vid, last_seen_at desc);
create index visits_status on visits(status);
create index visits_plain_expiry on visits(ip_plain_expires_at) where ip_plain is not null;

create table pageviews (
  id uuid primary key default gen_random_uuid(),
  visit_id uuid not null references visits(id) on delete cascade,
  client_pid text not null,
  path text not null,
  title text,
  active_seconds int not null default 0,
  started_at timestamptz not null default now(),
  unique (visit_id, client_pid)
);

-- Cache per IP (solo HMAC). Ogni dato porta fonte, data e affidabilità.
create table ip_resolutions (
  ip_hmac text primary key,
  provider text not null,
  verdict text not null,
  company_name text,
  operator_name text,
  domain text,
  country text,
  confidence real,
  raw jsonb,
  fetched_at timestamptz not null default now(),
  expires_at timestamptz not null
);

create table jobs (
  id bigserial primary key,
  type text not null,
  payload jsonb not null default '{}',
  status text not null default 'queued', -- queued | running | done | failed
  run_at timestamptz not null default now(),
  attempts int not null default 0,
  max_attempts int not null default 6,
  last_error text,
  locked_at timestamptz,
  created_at timestamptz not null default now()
);
create index jobs_ready on jobs(run_at) where status = 'queued';

create table provider_usage (
  id bigserial primary key,
  provider text not null,
  called_at timestamptz not null default now(),
  found boolean not null,
  cost_usd numeric(10,4) not null default 0
);
create index provider_usage_called on provider_usage(provider, called_at);
