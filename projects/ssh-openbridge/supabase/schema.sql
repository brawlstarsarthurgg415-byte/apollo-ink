-- SSH OpenBridge — private server-managed device registry.
-- Run this in the Supabase SQL Editor. Never put service_role keys in client code.

create table if not exists public.ssh_openbridge_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  agent_token_hash text, -- SHA-256 of the active token; NULL after revocation.
  allowed_targets text[] not null default array['ssh']::text[],
  created_at timestamptz not null default now(),
  last_seen_at timestamptz,
  revoked_at timestamptz
);

create index if not exists ssh_openbridge_devices_owner_created_idx
  on public.ssh_openbridge_devices (owner_id, created_at desc);

create index if not exists ssh_openbridge_devices_active_idx
  on public.ssh_openbridge_devices (id)
  where revoked_at is null;

alter table public.ssh_openbridge_devices enable row level security;

-- All access is performed by the relay using its server-only service_role key.
-- No browser/anon/authenticated policy is created.
revoke all on table public.ssh_openbridge_devices from public, anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.ssh_openbridge_devices to service_role;

comment on table public.ssh_openbridge_devices is
  'SSH OpenBridge device registry. agent_token_hash contains SHA-256 only; never store raw agent tokens.';
