create extension if not exists pgcrypto;

-- App-owned credentials. Existing Supabase Auth password hashes are copied
-- during migration so email/password users can keep signing in.
create table if not exists public.app_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique,
  password_hash text not null,
  email_verified_at timestamptz,
  created_at timestamptz not null default now()
);
alter table public.app_users add column if not exists email_verified_at timestamptz;

create table if not exists public.password_reset_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists password_reset_tokens_user_expiry_idx
  on public.password_reset_tokens(user_id, expires_at);

create table if not exists public.email_verification_tokens (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.app_users(id) on delete cascade,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists email_verification_tokens_user_expiry_idx
  on public.email_verification_tokens(user_id, expires_at);

insert into public.app_users(id, email, password_hash, email_verified_at, created_at)
select id, lower(email), coalesce(encrypted_password, ''), coalesce(email_confirmed_at, created_at), created_at
from auth.users
where email is not null
on conflict (id) do nothing;

create table if not exists public.profiles (
  id uuid primary key references public.app_users(id) on delete cascade,
  email text not null,
  balance_cents bigint not null default 0 check (balance_cents >= 0),
  markup_percent numeric(5,2) not null default 35 check (markup_percent between 0 and 200),
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);

-- Move profiles created by the previous Supabase Auth setup to app_users.
do $$
declare fk record;
begin
  for fk in
    select conname from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and contype = 'f'
      and confrelid = 'auth.users'::regclass
  loop
    execute format('alter table public.profiles drop constraint %I', fk.conname);
  end loop;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass and conname = 'profiles_id_app_users_fkey'
  ) then
    alter table public.profiles add constraint profiles_id_app_users_fkey
      foreign key (id) references public.app_users(id) on delete cascade;
  end if;
end $$;

update public.profiles p set email = u.email
from public.app_users u where u.id = p.id and p.email is distinct from u.email;

create table if not exists public.activations (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  provider_id text not null unique,
  phone text not null,
  service text not null,
  country integer not null,
  provider_cost_cents bigint not null,
  charge_cents bigint not null,
  status text not null default 'active' check (status in ('active','received','finished','cancelled')),
  created_at timestamptz not null default now()
);
create index if not exists activations_user_status_idx on public.activations(user_id, status, created_at desc);

create table if not exists public.pix_payments (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  syncpay_identifier text unique,
  amount_cents bigint not null check (amount_cents >= 100),
  pix_code text,
  status text not null default 'creating',
  status_check_count integer not null default 0,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists pix_payments_user_created_idx on public.pix_payments(user_id, created_at desc);
create index if not exists pix_payments_status_created_idx on public.pix_payments(status, created_at);

create table if not exists public.wallet_transactions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles(id) on delete cascade,
  amount_cents bigint not null,
  kind text not null check (kind in ('purchase','refund','topup','adjustment')),
  description text not null,
  activation_id uuid references public.activations(id) on delete set null,
  pix_payment_id uuid unique references public.pix_payments(id) on delete set null,
  created_at timestamptz not null default now()
);
alter table public.wallet_transactions add column if not exists pix_payment_id uuid unique references public.pix_payments(id) on delete set null;
create index if not exists wallet_transactions_user_idx on public.wallet_transactions(user_id, created_at desc);

create table if not exists public.syncpay_webhook_events (
  event_id text primary key,
  event_name text not null,
  payment_reference_id text,
  received_at timestamptz not null default now()
);

drop trigger if exists on_auth_user_created on auth.users;
drop function if exists public.handle_new_user();

drop function if exists public.record_activation_purchase(text,text,text,integer,bigint,bigint);
create or replace function public.record_activation_purchase(
  p_user_id uuid, p_provider_id text, p_phone text, p_service text, p_country integer,
  p_provider_cost_cents bigint, p_charge_cents bigint
) returns uuid language plpgsql security definer set search_path = public as $$
declare new_id uuid;
begin
  if p_user_id is null then raise exception 'authentication required'; end if;
  if p_charge_cents < 1 or p_provider_cost_cents < 1 then raise exception 'invalid charge'; end if;
  update profiles set balance_cents = balance_cents - p_charge_cents
  where id = p_user_id and balance_cents >= p_charge_cents;
  if not found then raise exception 'Saldo insuficiente'; end if;
  insert into activations(user_id, provider_id, phone, service, country, provider_cost_cents, charge_cents)
  values(p_user_id, p_provider_id, p_phone, p_service, p_country, p_provider_cost_cents, p_charge_cents)
  returning id into new_id;
  insert into wallet_transactions(user_id, amount_cents, kind, description, activation_id)
  values(p_user_id, -p_charge_cents, 'purchase', 'Compra de ativação SMS', new_id);
  return new_id;
end; $$;

drop function if exists public.refund_cancelled_activation(uuid);
create or replace function public.refund_cancelled_activation(p_activation_id uuid, p_user_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare row_activation activations%rowtype;
begin
  select * into row_activation from activations
  where id = p_activation_id and user_id = p_user_id for update;
  if not found then raise exception 'Ativação não encontrada'; end if;
  if row_activation.status <> 'cancelled' then
    update activations set status = 'cancelled' where id = p_activation_id;
    update profiles set balance_cents = balance_cents + row_activation.charge_cents where id = row_activation.user_id;
    insert into wallet_transactions(user_id, amount_cents, kind, description, activation_id)
    values(row_activation.user_id, row_activation.charge_cents, 'refund', 'Reembolso de ativação cancelada', p_activation_id);
  end if;
end; $$;

drop function if exists public.admin_adjust_balance(uuid,bigint,text);
create or replace function public.admin_adjust_balance(
  p_actor_id uuid, p_user_id uuid, p_amount_cents bigint, p_description text
) returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists(select 1 from profiles where id = p_actor_id and is_admin) then raise exception 'admin required'; end if;
  if p_amount_cents = 0 then raise exception 'amount cannot be zero'; end if;
  update profiles set balance_cents = balance_cents + p_amount_cents
  where id = p_user_id and balance_cents + p_amount_cents >= 0;
  if not found then raise exception 'Cliente não encontrado ou saldo ficaria negativo'; end if;
  insert into wallet_transactions(user_id, amount_cents, kind, description)
  values(p_user_id, p_amount_cents, 'adjustment', coalesce(p_description, 'Ajuste administrativo'));
end; $$;

alter table public.app_users enable row level security;
alter table public.password_reset_tokens enable row level security;
alter table public.email_verification_tokens enable row level security;
alter table public.profiles enable row level security;
alter table public.activations enable row level security;
alter table public.wallet_transactions enable row level security;
alter table public.pix_payments enable row level security;
alter table public.syncpay_webhook_events enable row level security;

drop policy if exists "read own profile" on public.profiles;
create policy "read own profile" on public.profiles for select using (auth.uid() = id);
drop policy if exists "read own activations" on public.activations;
create policy "read own activations" on public.activations for select using (auth.uid() = user_id);
drop policy if exists "read own wallet transactions" on public.wallet_transactions;
create policy "read own wallet transactions" on public.wallet_transactions for select using (auth.uid() = user_id);

revoke execute on function public.record_activation_purchase(uuid,text,text,text,integer,bigint,bigint) from public, anon, authenticated;
revoke execute on function public.refund_cancelled_activation(uuid,uuid) from public, anon, authenticated;
revoke execute on function public.admin_adjust_balance(uuid,uuid,bigint,text) from public, anon, authenticated;
grant execute on function public.record_activation_purchase(uuid,text,text,text,integer,bigint,bigint) to service_role;
grant execute on function public.refund_cancelled_activation(uuid,uuid) to service_role;
grant execute on function public.admin_adjust_balance(uuid,uuid,bigint,text) to service_role;
