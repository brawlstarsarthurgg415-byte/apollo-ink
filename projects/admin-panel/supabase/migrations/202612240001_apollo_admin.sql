-- Apollo Link Admin: catálogo, auditoria e proteção de tentativas de login.
-- Execute somente no projeto Supabase escolhido para esta central.
create table if not exists public.apollo_admin_catalog (
 slug text primary key check (slug ~ '^(apps|projects)/[a-z0-9][a-z0-9._-]*$'),
 display_name text,
 enabled boolean not null default true,
 updated_by uuid references auth.users(id) on delete set null,
 updated_at timestamptz not null default now()
);
create table if not exists public.apollo_admin_audit (
 id uuid primary key default gen_random_uuid(),
 actor_id uuid references auth.users(id) on delete set null,
 action text not null check (char_length(action) between 1 and 80),
 target text not null check (char_length(target) <= 220),
 details jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
create index if not exists apollo_admin_audit_created_idx on public.apollo_admin_audit(created_at desc);
create table if not exists public.apollo_admin_login_attempts (
 key_hash text primary key check (key_hash ~ '^[a-f0-9]{64}$'),
 failures integer not null default 0 check (failures >= 0),
 window_started_at timestamptz not null default now(),
 locked_until timestamptz
);
alter table public.apollo_admin_catalog enable row level security;
alter table public.apollo_admin_audit enable row level security;
alter table public.apollo_admin_login_attempts enable row level security;
revoke all on public.apollo_admin_catalog from public, anon, authenticated;
revoke all on public.apollo_admin_audit from public, anon, authenticated;
revoke all on public.apollo_admin_login_attempts from public, anon, authenticated;
grant select, insert, update, delete on public.apollo_admin_catalog to service_role;
grant select, insert on public.apollo_admin_audit to service_role;
grant select, insert, update, delete on public.apollo_admin_login_attempts to service_role;

create or replace function public.apollo_admin_login_allowed(p_key_hash text)
returns boolean language plpgsql security definer set search_path = pg_catalog, public as $$
declare v public.apollo_admin_login_attempts%rowtype; v_now timestamptz := now();
begin
 if p_key_hash !~ '^[a-f0-9]{64}$' then return false; end if;
 insert into public.apollo_admin_login_attempts(key_hash) values (p_key_hash) on conflict do nothing;
 select * into v from public.apollo_admin_login_attempts where key_hash=p_key_hash for update;
 if v.locked_until is not null and v.locked_until>v_now then return false; end if;
 if v.window_started_at<v_now-interval '15 minutes' then
  update public.apollo_admin_login_attempts set failures=0,window_started_at=v_now,locked_until=null where key_hash=p_key_hash;
  return true;
 end if;
 return v.failures<5;
end $$;

create or replace function public.apollo_admin_record_login_failure(p_key_hash text)
returns void language plpgsql security definer set search_path = pg_catalog, public as $$
declare v public.apollo_admin_login_attempts%rowtype; v_now timestamptz:=now();
begin
 if p_key_hash !~ '^[a-f0-9]{64}$' then return; end if;
 insert into public.apollo_admin_login_attempts(key_hash) values (p_key_hash) on conflict do nothing;
 select * into v from public.apollo_admin_login_attempts where key_hash=p_key_hash for update;
 if v.window_started_at<v_now-interval '15 minutes' then
  update public.apollo_admin_login_attempts set failures=1,window_started_at=v_now,locked_until=null where key_hash=p_key_hash;
 else
  update public.apollo_admin_login_attempts set failures=failures+1,
   locked_until=case when failures+1>=5 then v_now+interval '30 minutes' else locked_until end
  where key_hash=p_key_hash;
 end if;
end $$;

create or replace function public.apollo_admin_clear_login_failures(p_key_hash text)
returns void language sql security definer set search_path = pg_catalog, public as $$
 delete from public.apollo_admin_login_attempts where key_hash=p_key_hash;
$$;
revoke all on function public.apollo_admin_login_allowed(text) from public, anon, authenticated;
revoke all on function public.apollo_admin_record_login_failure(text) from public, anon, authenticated;
revoke all on function public.apollo_admin_clear_login_failures(text) from public, anon, authenticated;
grant execute on function public.apollo_admin_login_allowed(text) to service_role;
grant execute on function public.apollo_admin_record_login_failure(text) to service_role;
grant execute on function public.apollo_admin_clear_login_failures(text) to service_role;
