-- SSH OpenBridge — private server-managed device registry.
-- Run this schema in Supabase. Never put service_role keys in client code.

create table if not exists public.ssh_openbridge_devices (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 60),
  agent_token_hash text,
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
revoke all on table public.ssh_openbridge_devices from public, anon, authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on table public.ssh_openbridge_devices to service_role;

comment on table public.ssh_openbridge_devices is
  'SSH OpenBridge device registry. agent_token_hash contains SHA-256 only; never store raw agent tokens.';

-- Pairing codes are random 256-bit values. Only their SHA-256 hashes are stored.
-- The code is valid for five minutes and can be redeemed once.
create table if not exists public.ssh_openbridge_pairings (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  device_name text not null check (char_length(device_name) between 1 and 60),
  pairing_hash text not null unique check (pairing_hash ~ '^[a-f0-9]{64}$'),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  consumed_at timestamptz,
  device_id uuid references public.ssh_openbridge_devices(id) on delete set null
);

create index if not exists ssh_openbridge_pairings_owner_expiry_idx
  on public.ssh_openbridge_pairings(owner_id, expires_at)
  where consumed_at is null;

alter table public.ssh_openbridge_pairings enable row level security;
revoke all on table public.ssh_openbridge_pairings from public, anon, authenticated;
revoke all on table public.ssh_openbridge_pairings from service_role;
grant select, insert, update, delete on table public.ssh_openbridge_pairings to service_role;

create or replace function public.create_ssh_openbridge_pairing(
  p_owner_id uuid,
  p_device_name text,
  p_pairing_hash text
)
returns timestamptz
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_active integer;
  v_pending integer;
  v_expires timestamptz;
begin
  if p_owner_id is null
    or p_device_name is null
    or char_length(trim(p_device_name)) < 1
    or char_length(trim(p_device_name)) > 60
    or p_pairing_hash !~ '^[a-f0-9]{64}$' then
    raise exception 'invalid_pairing_request' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_owner_id::text, 0));

  delete from public.ssh_openbridge_pairings
  where owner_id = p_owner_id
    and (expires_at <= now() or consumed_at is not null);

  select count(*) into v_active
  from public.ssh_openbridge_devices
  where owner_id = p_owner_id and revoked_at is null;

  select count(*) into v_pending
  from public.ssh_openbridge_pairings
  where owner_id = p_owner_id and consumed_at is null and expires_at > now();

  if v_active + v_pending >= 10 then
    raise exception 'device_limit_reached' using errcode = '23514';
  end if;

  v_expires := now() + interval '5 minutes';
  insert into public.ssh_openbridge_pairings(owner_id, device_name, pairing_hash, expires_at)
  values (p_owner_id, trim(p_device_name), p_pairing_hash, v_expires);
  return v_expires;
end;
$$;

create or replace function public.redeem_ssh_openbridge_pairing(
  p_pairing_hash text,
  p_agent_token_hash text
)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  v_pairing public.ssh_openbridge_pairings%rowtype;
  v_device public.ssh_openbridge_devices%rowtype;
begin
  if p_pairing_hash !~ '^[a-f0-9]{64}$'
    or p_agent_token_hash !~ '^[a-f0-9]{64}$' then
    return null;
  end if;

  select * into v_pairing
  from public.ssh_openbridge_pairings
  where pairing_hash = p_pairing_hash
    and consumed_at is null
    and expires_at > now()
  for update;

  if not found then return null; end if;

  perform pg_advisory_xact_lock(hashtextextended(v_pairing.owner_id::text, 0));

  update public.ssh_openbridge_pairings
    set consumed_at = now()
    where id = v_pairing.id and consumed_at is null;
  if not found then return null; end if;

  insert into public.ssh_openbridge_devices(owner_id, name, agent_token_hash, allowed_targets)
  values (v_pairing.owner_id, v_pairing.device_name, p_agent_token_hash, array['ssh']::text[])
  returning * into v_device;

  update public.ssh_openbridge_pairings set device_id = v_device.id where id = v_pairing.id;

  return jsonb_build_object(
    'id', v_device.id,
    'name', v_device.name,
    'created_at', v_device.created_at,
    'allowed_targets', v_device.allowed_targets
  );
end;
$$;

revoke all on function public.create_ssh_openbridge_pairing(uuid, text, text) from public, anon, authenticated;
revoke all on function public.redeem_ssh_openbridge_pairing(text, text) from public, anon, authenticated;
grant execute on function public.create_ssh_openbridge_pairing(uuid, text, text) to service_role;
grant execute on function public.redeem_ssh_openbridge_pairing(text, text) to service_role;
