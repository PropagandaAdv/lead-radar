-- Nessuna policy: ruoli anon e authenticated non vedono nulla. L'applicazione usa la connessione diretta
-- (ruolo postgres, che ignora la RLS). Le policy per organizzazione arrivano in Fase 1.
alter table sites enable row level security;
alter table visits enable row level security;
alter table pageviews enable row level security;
alter table ip_resolutions enable row level security;
alter table jobs enable row level security;
alter table provider_usage enable row level security;
alter table schema_migrations enable row level security;
