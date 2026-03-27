-- Registrar service schema
create schema if not exists registrar;

create table if not exists registrar.sessions (
  session_id text primary key,
  org_id text not null,
  device_id text not null,
  nonce text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  status text not null default 'PENDING' -- PENDING | CONSUMED
);

create index if not exists registrar_sessions_org_idx on registrar.sessions(org_id);
create index if not exists registrar_sessions_device_idx on registrar.sessions(device_id);

create table if not exists registrar.devices (
  org_id text not null,
  device_id text not null,
  first_seen_at timestamptz not null default now(),
  last_enrolled_at timestamptz,
  last_cert_serial text,
  last_cert_not_after timestamptz,
  primary key (org_id, device_id)
);

create index if not exists registrar_devices_org_idx on registrar.devices(org_id);
