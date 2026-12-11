-- ============================================
-- LOYERPRO - Schéma de base de données Supabase
-- ============================================

-- ============================================
-- 1. PROFILS (étend auth.users)
-- ============================================
create table if not exists public.profiles (
  id uuid references auth.users not null primary key,
  email text,
  full_name text,
  role text check (role in ('owner', 'admin', 'tenant')) not null default 'tenant',
  phone text,
  avatar_url text,
  business_name text,
  business_logo_path text,
  is_active boolean default true,
  deleted_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.profiles add column if not exists business_name text;
alter table public.profiles add column if not exists business_logo_path text;
alter table public.profiles add column if not exists deleted_at timestamptz;
alter table public.profiles drop constraint if exists profiles_role_check;
alter table public.profiles add constraint profiles_role_check
  check (role in ('owner', 'admin', 'tenant'));

-- ============================================
-- 2. PROPRIÉTÉS / LOGEMENTS
-- ============================================
create table if not exists public.properties (
  id uuid default gen_random_uuid() primary key,
  unit text not null,
  rent numeric not null default 0,
  tenant_id uuid references public.profiles(id),
  owner_id uuid references public.profiles(id) not null,
  description text,
  address text,
  city text,
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- ============================================
-- 3. LOCATAIRES (profils avec rôle tenant)
-- ============================================
create table if not exists public.tenants (
  id uuid default gen_random_uuid() primary key,
  user_id uuid references public.profiles(id),
  property_id uuid references public.properties(id),
  full_name text not null,
  phone text,
  email text,
  day integer check (day >= 1 and day <= 28) default 5,
  management_permissions text[] not null default '{}',
  is_active boolean default true,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.tenants add column if not exists management_permissions text[] not null default '{}';
alter table public.tenants drop constraint if exists tenants_management_permissions_check;
alter table public.tenants add constraint tenants_management_permissions_check check (
  management_permissions <@ array[
    'properties_tenants',
    'leases_dues',
    'payments',
    'expenses_reports',
    'maintenance',
    'announcements_messages'
  ]::text[]
);

-- ============================================
-- 4. BAUX DE LOCATION
-- ============================================
create table if not exists public.leases (
  id uuid default gen_random_uuid() primary key,
  property_id uuid references public.properties(id) not null,
  tenant_id uuid references public.profiles(id) not null,
  start_date date not null,
  end_date date,
  monthly_rent numeric not null default 0,
  due_day integer check (due_day >= 1 and due_day <= 28) default 5,
  status text check (status in ('active', 'expired', 'terminated')) default 'active',
  deposit numeric,
  document_path text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.leases add column if not exists document_path text;

-- ============================================
-- 5. ÉCHÉANCES / FACTURES
-- ============================================
create table if not exists public.dues (
  id uuid default gen_random_uuid() primary key,
  tenant_id uuid references public.profiles(id) not null,
  property_id uuid references public.properties(id),
  type text not null default 'Loyer',
  label text,
  amount numeric not null default 0,
  paid numeric not null default 0,
  due_date date not null,
  status text check (status in ('ok', 'partial', 'late', 'pending')) default 'pending',
  lease_id uuid references public.leases(id),
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

alter table public.dues add column if not exists label text;
update public.dues
set paid = least(greatest(coalesce(paid, 0), 0), greatest(coalesce(amount, 0), 0)),
    amount = greatest(coalesce(amount, 0), 0)
where paid is null or paid < 0 or paid > amount or amount is null or amount < 0;
alter table public.dues drop constraint if exists dues_amount_check;
alter table public.dues add constraint dues_amount_check check (amount >= 0);
alter table public.dues drop constraint if exists dues_paid_check;
alter table public.dues add constraint dues_paid_check check (paid >= 0 and paid <= amount);

-- ============================================
-- 6. PAIEMENTS
-- ============================================
create table if not exists public.payments (
  id uuid default gen_random_uuid() primary key,
  due_id uuid references public.dues(id) not null,
  tenant_id uuid references public.profiles(id) not null,
  amount numeric not null default 0,
  mode text check (mode in ('mobile_money', 'cash', 'bank_transfer', 'feda_pay', 'cinet_pay')) not null,
  reference text,
  transaction_id text,
  receipt_url text,
  paid_at timestamptz default now(),
  created_at timestamptz default now()
);

-- ============================================
-- 7. DEMANDES DE MAINTENANCE
-- ============================================
create table if not exists public.maintenance_requests (
  id uuid default gen_random_uuid() primary key,
  property_id uuid references public.properties(id) not null,
  tenant_id uuid references public.profiles(id) not null,
  title text not null,
  description text not null,
  priority text check (priority in ('low', 'medium', 'high', 'urgent')) default 'medium',
  status text check (status in ('open', 'in_progress', 'resolved', 'closed')) default 'open',
  estimated_cost numeric,
  actual_cost numeric,
  resolved_at timestamptz,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- ============================================
-- 8. DÉPENSES
-- ============================================
create table if not exists public.expenses (
  id uuid default gen_random_uuid() primary key,
  property_id uuid references public.properties(id),
  category text not null,
  amount numeric not null default 0,
  description text not null,
  receipt_url text,
  date date not null,
  created_by uuid references public.profiles(id) not null,
  created_at timestamptz default now()
);

-- ============================================
-- 9. ANNONCES
-- ============================================
create table if not exists public.announcements (
  id uuid default gen_random_uuid() primary key,
  title text not null,
  content text not null,
  author_id uuid references public.profiles(id) not null,
  owner_id uuid references public.profiles(id),
  target_role text check (target_role in ('all', 'owner', 'admin', 'tenant')) default 'all',
  is_pinned boolean default false,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);
alter table public.announcements add column if not exists owner_id uuid references public.profiles(id);
update public.announcements announcement
set owner_id = announcement.author_id
from public.profiles author
where announcement.author_id = author.id
  and author.role = 'owner'
  and announcement.owner_id is null;

-- ============================================
-- 10. CONVERSATIONS
-- ============================================
create table if not exists public.conversations (
  id uuid default gen_random_uuid() primary key,
  participant_a uuid references public.profiles(id) not null,
  participant_b uuid references public.profiles(id),
  is_group boolean default false,
  group_name text,
  created_at timestamptz default now(),
  updated_at timestamptz default now()
);

-- ============================================
-- 11. MESSAGES
-- ============================================
create table if not exists public.messages (
  id uuid default gen_random_uuid() primary key,
  conversation_id uuid references public.conversations(id) not null,
  sender_id uuid references public.profiles(id) not null,
  receiver_id uuid references public.profiles(id),
  text text not null,
  is_read boolean default false,
  payment_id uuid references public.payments(id),
  created_at timestamptz default now()
);

-- ============================================
-- 12. PARAMÈTRES DU SITE ET OFFRES
-- ============================================
create table if not exists public.app_settings (
  singleton boolean primary key default true check (singleton),
  site_name text not null default 'AHOE',
  logo_url text,
  support_email text,
  support_phone text,
  about_title text not null default 'À propos de AHOE',
  about_content text not null default 'AHOE accompagne les propriétaires et les locataires dans la gestion locative.',
  currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  locale text not null default 'fr-TG' check (locale ~ '^[a-z]{2}(-[A-Z]{2})?$'),
  maintenance_mode boolean not null default false,
  payment_providers jsonb not null default '{"fedapay": false, "cinetpay": false}'::jsonb,
  updated_by uuid references public.profiles(id),
  updated_at timestamptz not null default now()
);
alter table public.app_settings add column if not exists about_title text not null default 'À propos de AHOE';
alter table public.app_settings add column if not exists about_content text not null default 'AHOE accompagne les propriétaires et les locataires dans la gestion locative.';

create table if not exists public.subscription_plans (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  name text not null,
  price numeric not null default 0 check (price >= 0),
  billing_interval text not null check (billing_interval in ('monthly', 'yearly')),
  max_properties integer check (max_properties is null or max_properties > 0),
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references public.profiles(id),
  plan_id uuid not null references public.subscription_plans(id),
  status text not null check (status in ('pending', 'active', 'past_due', 'canceled', 'expired')),
  current_period_start date not null,
  current_period_end date not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.subscription_invoices (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.subscriptions(id),
  owner_id uuid not null references public.profiles(id),
  plan_id uuid not null references public.subscription_plans(id),
  amount numeric not null check (amount >= 0),
  currency text not null default 'XOF' check (currency ~ '^[A-Z]{3}$'),
  period_start date not null,
  period_end date not null,
  status text not null check (status in ('pending', 'paid', 'failed', 'canceled')),
  provider text check (provider in ('fedapay', 'cinetpay')),
  provider_transaction_id text unique,
  checkout_url text,
  paid_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (subscription_id, period_start)
);

alter table public.payments add column if not exists status text;
update public.payments
set status = case
  when mode in ('feda_pay', 'cinet_pay') and transaction_id is not null then 'pending'
  else 'paid'
end,
paid_at = case
  when mode in ('feda_pay', 'cinet_pay') and transaction_id is not null then null
  else paid_at
end
where status is null;
alter table public.payments alter column status set default 'paid';
alter table public.payments alter column status set not null;
do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'payments_status_check'
      and conrelid = 'public.payments'::regclass
  ) then
    alter table public.payments
      add constraint payments_status_check
      check (status in ('pending', 'paid', 'failed', 'canceled'));
  end if;
end;
$$;

create table if not exists public.user_activity (
  id bigint generated always as identity primary key,
  actor_id uuid references public.profiles(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  created_at timestamptz not null default now()
);

create index if not exists idx_subscriptions_owner on public.subscriptions(owner_id, status);
create index if not exists idx_subscription_invoices_owner on public.subscription_invoices(owner_id, created_at desc);
create index if not exists idx_subscription_invoices_paid on public.subscription_invoices(paid_at);
create index if not exists idx_payments_status_paid_at on public.payments(status, paid_at);
create unique index if not exists idx_payments_provider_transaction on public.payments(transaction_id)
  where transaction_id is not null;
create index if not exists idx_user_activity_created on public.user_activity(created_at desc);
create index if not exists idx_user_activity_actor on public.user_activity(actor_id, created_at desc);
create unique index if not exists idx_one_open_subscription_per_owner
  on public.subscriptions(owner_id)
  where status in ('pending', 'active', 'past_due');

insert into public.app_settings (singleton)
values (true)
on conflict (singleton) do nothing;

-- Activer RLS après la création des tables pour couvrir aussi une base neuve.
alter table public.profiles enable row level security;
alter table public.properties enable row level security;
alter table public.tenants enable row level security;
alter table public.leases enable row level security;
alter table public.dues enable row level security;
alter table public.payments enable row level security;
alter table public.maintenance_requests enable row level security;
alter table public.expenses enable row level security;
alter table public.announcements enable row level security;
alter table public.messages enable row level security;
alter table public.conversations enable row level security;
alter table public.app_settings enable row level security;
alter table public.subscription_plans enable row level security;
alter table public.subscriptions enable row level security;
alter table public.subscription_invoices enable row level security;
alter table public.user_activity enable row level security;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'professional-logos',
  'professional-logos',
  false,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

grant select, insert, update, delete on storage.objects to authenticated;

drop policy if exists "Authenticated view professional logos" on storage.objects;
create policy "Authenticated view professional logos" on storage.objects
  for select to authenticated
  using (bucket_id = 'professional-logos');
drop policy if exists "Owners upload own professional logos" on storage.objects;
create policy "Owners upload own professional logos" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'professional-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.profiles profile
      where profile.id = auth.uid()
        and profile.role = 'owner'
        and profile.is_active is true
    )
  );
drop policy if exists "Owners update own professional logos" on storage.objects;
create policy "Owners update own professional logos" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'professional-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.profiles profile
      where profile.id = auth.uid()
        and profile.role = 'owner'
        and profile.is_active is true
    )
  )
  with check (
    bucket_id = 'professional-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.profiles profile
      where profile.id = auth.uid()
        and profile.role = 'owner'
        and profile.is_active is true
    )
  );
drop policy if exists "Owners delete own professional logos" on storage.objects;
create policy "Owners delete own professional logos" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'professional-logos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.profiles profile
      where profile.id = auth.uid()
        and profile.role = 'owner'
        and profile.is_active is true
    )
  );

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'site-assets',
  'site-assets',
  true,
  2097152,
  array['image/jpeg', 'image/png', 'image/webp']
)
on conflict (id) do update
set public = true,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

-- Créer le profil propriétaire lors d'une inscription publique.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, full_name, phone, role)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    nullif(new.raw_user_meta_data ->> 'phone', ''),
    'owner'
  );
  return new;
end;
$$;

create or replace function public.sync_tenant_profile_fields()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.tenants
  set full_name = new.full_name, phone = new.phone
  where user_id = new.id;
  return new;
end;
$$;

drop trigger if exists sync_tenant_profile_fields on public.profiles;
create trigger sync_tenant_profile_fields
  after update of full_name, phone on public.profiles
  for each row
  when (old.full_name is distinct from new.full_name or old.phone is distinct from new.phone)
  execute function public.sync_tenant_profile_fields();

create or replace function public.guard_professional_profile_fields()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() = 'authenticated'
    and old.role <> 'owner'
    and (
      old.business_name is distinct from new.business_name
      or old.business_logo_path is distinct from new.business_logo_path
    )
  then
    raise exception 'Seuls les propriétaires peuvent modifier leur profil professionnel.';
  end if;
  return new;
end;
$$;

drop trigger if exists guard_professional_profile_fields on public.profiles;
create trigger guard_professional_profile_fields
  before update of business_name, business_logo_path on public.profiles
  for each row execute function public.guard_professional_profile_fields();

create or replace function public.current_user_is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role = 'admin' and is_active is true
  );
$$;

drop policy if exists "Public can view site assets" on storage.objects;
create policy "Public can view site assets" on storage.objects
  for select using (bucket_id = 'site-assets');
drop policy if exists "Admins manage site assets" on storage.objects;
create policy "Admins manage site assets" on storage.objects
  for all to authenticated
  using (bucket_id = 'site-assets' and public.current_user_is_admin())
  with check (bucket_id = 'site-assets' and public.current_user_is_admin());

create or replace function public.current_user_has_owner_permission(permission_key text, target_owner_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.profiles profile
    where profile.id = auth.uid()
      and profile.role = 'owner'
      and profile.is_active is true
      and profile.id = target_owner_id
  ) or exists (
    select 1
    from public.tenants tenant
    join public.properties property on property.id = tenant.property_id
    join public.profiles tenant_profile on tenant_profile.id = tenant.user_id
    join public.profiles owner_profile on owner_profile.id = property.owner_id
    where tenant.user_id = auth.uid()
      and tenant.is_active is true
      and tenant_profile.role = 'tenant'
      and tenant_profile.is_active is true
      and owner_profile.role = 'owner'
      and owner_profile.is_active is true
      and property.owner_id = target_owner_id
      and permission_key = any(tenant.management_permissions)
  );
$$;

create or replace function public.current_user_has_permission(permission_key text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles profile
    where profile.id = auth.uid()
      and profile.role = 'owner'
      and profile.is_active is true
  ) or exists (
    select 1
    from public.tenants tenant
    join public.profiles profile on profile.id = tenant.user_id
    join public.properties property on property.id = tenant.property_id
    join public.profiles owner_profile on owner_profile.id = property.owner_id
    where tenant.user_id = auth.uid()
      and tenant.is_active is true
      and profile.role = 'tenant'
      and profile.is_active is true
      and owner_profile.role = 'owner'
      and owner_profile.is_active is true
      and permission_key = any(tenant.management_permissions)
  );
$$;

revoke all on function public.current_user_has_owner_permission(text, uuid) from public, anon;
grant execute on function public.current_user_has_owner_permission(text, uuid) to authenticated;
revoke all on function public.current_user_has_permission(text) from public, anon;
grant execute on function public.current_user_has_permission(text) to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'lease-documents',
  'lease-documents',
  false,
  10485760,
  array['application/pdf', 'image/jpeg', 'image/png']
)
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "Lease participants view lease documents" on storage.objects;
create policy "Lease participants view lease documents" on storage.objects
  for select to authenticated
  using (
    bucket_id = 'lease-documents'
    and exists (
      select 1
      from public.leases lease
      join public.properties property on property.id = lease.property_id
      where lease.id::text = split_part(storage.objects.name, '/', 2)
        and property.owner_id::text = split_part(storage.objects.name, '/', 1)
        and (
          public.current_user_has_owner_permission('leases_dues', property.owner_id)
          or lease.tenant_id = auth.uid()
        )
    )
  );
drop policy if exists "Owners and delegated tenants upload lease documents" on storage.objects;
create policy "Owners and delegated tenants upload lease documents" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'lease-documents'
    and exists (
      select 1
      from public.leases lease
      join public.properties property on property.id = lease.property_id
      where lease.id::text = split_part(storage.objects.name, '/', 2)
        and property.owner_id::text = split_part(storage.objects.name, '/', 1)
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
  );
drop policy if exists "Owners and delegated tenants update lease documents" on storage.objects;
create policy "Owners and delegated tenants update lease documents" on storage.objects
  for update to authenticated
  using (
    bucket_id = 'lease-documents'
    and exists (
      select 1
      from public.leases lease
      join public.properties property on property.id = lease.property_id
      where lease.id::text = split_part(storage.objects.name, '/', 2)
        and property.owner_id::text = split_part(storage.objects.name, '/', 1)
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
  )
  with check (
    bucket_id = 'lease-documents'
    and exists (
      select 1
      from public.leases lease
      join public.properties property on property.id = lease.property_id
      where lease.id::text = split_part(storage.objects.name, '/', 2)
        and property.owner_id::text = split_part(storage.objects.name, '/', 1)
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
  );
drop policy if exists "Owners and delegated tenants delete lease documents" on storage.objects;
create policy "Owners and delegated tenants delete lease documents" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'lease-documents'
    and exists (
      select 1
      from public.leases lease
      join public.properties property on property.id = lease.property_id
      where lease.id::text = split_part(storage.objects.name, '/', 2)
        and property.owner_id::text = split_part(storage.objects.name, '/', 1)
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
  );

create or replace function public.get_admin_dashboard_stats()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_period_start date := current_date - 29;
begin
  if not public.current_user_is_admin() then
    raise exception 'Accès réservé aux administrateurs.';
  end if;

  return jsonb_build_object(
    'periodStart', v_period_start,
    'accountsCount', (select count(*) from public.profiles),
    'activeAccountsCount', (select count(*) from public.profiles where is_active is distinct from false),
    'ownersCount', (select count(*) from public.profiles where role = 'owner'),
    'tenantsCount', (select count(*) from public.profiles where role = 'tenant'),
    'activeSubscriptions', (
      select count(*) from public.subscriptions subscription
      where subscription.status = 'active' and subscription.current_period_end >= current_date
    ),
    'subscriptionRevenue', (
      select coalesce(sum(invoice.amount), 0) from public.subscription_invoices invoice
      where invoice.status = 'paid' and invoice.paid_at >= v_period_start
    ),
    'subscriberTrend', (
      select coalesce(
        jsonb_agg(
          jsonb_build_object(
            'month', to_char(month_start, 'YYYY-MM'),
            'newSubscriptions', new_subscriptions
          )
          order by month_start
        ),
        '[]'::jsonb
      )
      from (
        select months.month_start, count(subscription.id)::integer as new_subscriptions
        from generate_series(
          date_trunc('month', current_date) - interval '5 months',
          date_trunc('month', current_date),
          interval '1 month'
        ) as months(month_start)
        left join public.subscriptions subscription
          on subscription.created_at >= months.month_start
          and subscription.created_at < months.month_start + interval '1 month'
        group by months.month_start
      ) monthly_subscriptions
    )
  );
end;
$$;

drop function if exists public.get_owner_dashboard_stats();
create or replace function public.get_owner_dashboard_stats(target_owner_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_period_start date := current_date - 29;
begin
  if auth.uid() is null or not public.current_user_has_owner_permission('expenses_reports', target_owner_id) then
    raise exception 'Accès refusé.';
  end if;

  return jsonb_build_object(
    'periodStart', v_period_start,
    'collected', (
      select coalesce(sum(payment.amount), 0)
      from public.payments payment
      join public.dues due on due.id = payment.due_id
      where payment.status = 'paid'
        and payment.paid_at >= v_period_start
        and (
          exists (
            select 1 from public.properties property
            where property.id = due.property_id and property.owner_id = target_owner_id
          )
          or exists (
            select 1
            from public.tenants tenant
            join public.properties property on property.id = tenant.property_id
            where tenant.user_id = due.tenant_id and property.owner_id = target_owner_id
          )
        )
    ),
    'expected', (
      select coalesce(sum(due.amount), 0)
      from public.dues due
      where due.due_date between v_period_start and current_date
        and (
          exists (
            select 1 from public.properties property
            where property.id = due.property_id and property.owner_id = target_owner_id
          )
          or exists (
            select 1
            from public.tenants tenant
            join public.properties property on property.id = tenant.property_id
            where tenant.user_id = due.tenant_id and property.owner_id = target_owner_id
          )
        )
    ),
    'late', (
      select count(*)
      from public.dues due
      where due.status = 'late'
        and (
          exists (
            select 1 from public.properties property
            where property.id = due.property_id and property.owner_id = target_owner_id
          )
          or exists (
            select 1
            from public.tenants tenant
            join public.properties property on property.id = tenant.property_id
            where tenant.user_id = due.tenant_id and property.owner_id = target_owner_id
          )
        )
    ),
    'vacant', (
      select count(*) from public.properties property
      where property.owner_id = target_owner_id and property.tenant_id is null
    ),
    'tenantsCount', (
      select count(*) from public.tenants tenant
      join public.properties property on property.id = tenant.property_id
      where property.owner_id = target_owner_id and tenant.is_active is true
    ),
    'propertiesCount', (
      select count(*) from public.properties property
      where property.owner_id = target_owner_id
    ),
    'maintenanceOpen', (
      select count(*) from public.maintenance_requests request
      join public.properties property on property.id = request.property_id
      where property.owner_id = target_owner_id
        and request.status in ('open', 'in_progress')
    ),
    'expensesTotal', (
      select coalesce(sum(expense.amount), 0)
      from public.expenses expense
      where expense.date >= v_period_start
        and expense.date <= current_date
        and (
          exists (
            select 1 from public.properties property
            where property.id = expense.property_id and property.owner_id = target_owner_id
          )
          or (expense.property_id is null and expense.created_by = target_owner_id)
        )
    )
  );
end;
$$;

create or replace function public.apply_confirmed_rent_payment(p_payment_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  payment_row public.payments%rowtype;
  due_row public.dues%rowtype;
  new_paid numeric;
  new_status text;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Accès réservé au service de paiement.';
  end if;

  select * into payment_row
  from public.payments
  where id = p_payment_id
  for update;
  if not found then raise exception 'Paiement introuvable.'; end if;
  if payment_row.status = 'paid' then
    return jsonb_build_object('payment_id', p_payment_id, 'already_paid', true);
  end if;
  if payment_row.status <> 'pending' then
    raise exception 'Ce paiement ne peut pas être confirmé.';
  end if;

  select * into due_row
  from public.dues
  where id = payment_row.due_id
    and tenant_id = payment_row.tenant_id
  for update;
  if not found then raise exception 'Échéance associée introuvable.'; end if;
  new_paid := coalesce(due_row.paid, 0) + payment_row.amount;
  if new_paid > due_row.amount then raise exception 'Le montant dépasse le solde de l’échéance.'; end if;

  new_status := case
    when new_paid >= due_row.amount then 'ok'
    when due_row.due_date < current_date then 'late'
    else 'partial'
  end;
  update public.payments
  set status = 'paid', paid_at = now()
  where id = p_payment_id;
  update public.dues
  set paid = new_paid, status = new_status, updated_at = now()
  where id = due_row.id;

  return jsonb_build_object('payment_id', p_payment_id, 'already_paid', false, 'due_status', new_status);
end;
$$;

create or replace function public.apply_confirmed_subscription_invoice(p_invoice_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  invoice_row public.subscription_invoices%rowtype;
  subscription_row public.subscriptions%rowtype;
begin
  if auth.role() <> 'service_role' then
    raise exception 'Accès réservé au service de paiement.';
  end if;

  select * into invoice_row
  from public.subscription_invoices
  where id = p_invoice_id
  for update;
  if not found then raise exception 'Facture introuvable.'; end if;
  if invoice_row.status = 'paid' then
    return jsonb_build_object('invoice_id', p_invoice_id, 'already_paid', true);
  end if;
  if invoice_row.status <> 'pending' then
    raise exception 'Cette facture ne peut pas être confirmée.';
  end if;

  select * into subscription_row
  from public.subscriptions
  where id = invoice_row.subscription_id
    and owner_id = invoice_row.owner_id
  for update;
  if not found then
    raise exception 'Abonnement en attente introuvable.';
  end if;
  if subscription_row.status <> 'pending' then
    raise exception 'Abonnement en attente introuvable.';
  end if;

  update public.subscription_invoices
  set status = 'paid', paid_at = now(), updated_at = now()
  where id = p_invoice_id;
  update public.subscriptions
  set status = 'active',
      current_period_start = invoice_row.period_start,
      current_period_end = invoice_row.period_end,
      updated_at = now()
  where id = subscription_row.id;

  return jsonb_build_object('invoice_id', p_invoice_id, 'already_paid', false);
end;
$$;

drop function if exists public.get_public_app_settings();
create function public.get_public_app_settings()
returns table (
  site_name text,
  logo_url text,
  support_email text,
  support_phone text,
  about_title text,
  about_content text,
  currency text,
  locale text,
  maintenance_mode boolean,
  payment_providers jsonb
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    settings.site_name,
    settings.logo_url,
    settings.support_email,
    settings.support_phone,
    settings.about_title,
    settings.about_content,
    settings.currency,
    settings.locale,
    settings.maintenance_mode,
    settings.payment_providers
  from public.app_settings settings
  where settings.singleton = true;
$$;

create or replace function public.get_tenant_owner_contact()
returns table (owner_name text, owner_phone text, property_unit text)
language sql
stable
security definer
set search_path = public
as $$
  select owner.full_name, owner.phone, property.unit
  from public.tenants tenant
  join public.properties property on property.id = tenant.property_id
  join public.profiles owner on owner.id = property.owner_id
  where tenant.user_id = auth.uid()
    and tenant.is_active
    and property.tenant_id = auth.uid()
  order by tenant.created_at desc
  limit 1;
$$;

create or replace function public.get_public_professional_profiles()
returns table (
  business_name text,
  full_name text,
  email text,
  phone text,
  business_logo_path text
)
language sql
stable
security definer
set search_path = ''
as $$
  select
    owner_profile.business_name,
    owner_profile.full_name,
    owner_profile.email,
    owner_profile.phone,
    owner_profile.business_logo_path
  from public.profiles owner_profile
  where owner_profile.role = 'owner'
    and owner_profile.is_active is true
    and auth.uid() is not null
  order by coalesce(owner_profile.business_name, owner_profile.full_name);
$$;

create or replace function public.get_or_create_owner_conversation()
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  owner_profile_id uuid;
  conversation_id uuid;
begin
  select property.owner_id into owner_profile_id
  from public.tenants tenant
  join public.properties property on property.id = tenant.property_id
  where tenant.user_id = auth.uid()
    and tenant.is_active
    and property.tenant_id = auth.uid()
  order by tenant.created_at desc
  limit 1;

  if owner_profile_id is null then
    raise exception 'Aucun logement actif associé à ce compte.';
  end if;

  select conversation.id into conversation_id
  from public.conversations conversation
  where (conversation.participant_a = auth.uid() and conversation.participant_b = owner_profile_id)
     or (conversation.participant_a = owner_profile_id and conversation.participant_b = auth.uid())
  limit 1;

  if conversation_id is null then
    insert into public.conversations (participant_a, participant_b)
    values (owner_profile_id, auth.uid())
    returning id into conversation_id;
  end if;

  return conversation_id;
end;
$$;

create or replace function public.get_or_create_tenant_conversation(target_tenant_id uuid)
returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  conversation_id uuid;
begin
  if not exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('owner', 'admin')
  ) then
    raise exception 'Accès réservé aux propriétaires et administrateurs.';
  end if;

  if not exists (
    select 1
    from public.tenants tenant
    join public.properties property on property.id = tenant.property_id
    where tenant.user_id = target_tenant_id
      and tenant.is_active
      and (public.current_user_is_admin() or property.owner_id = auth.uid())
  ) then
    raise exception 'Locataire introuvable ou non associé à votre compte.';
  end if;

  select conversation.id into conversation_id
  from public.conversations conversation
  where (conversation.participant_a = auth.uid() and conversation.participant_b = target_tenant_id)
     or (conversation.participant_a = target_tenant_id and conversation.participant_b = auth.uid())
  limit 1;

  if conversation_id is null then
    insert into public.conversations (participant_a, participant_b)
    values (auth.uid(), target_tenant_id)
    returning id into conversation_id;
  end if;

  return conversation_id;
end;
$$;

revoke all on function public.current_user_is_admin() from public, anon;
grant execute on function public.current_user_is_admin() to authenticated;
revoke all on function public.get_admin_dashboard_stats() from public, anon;
revoke all on function public.get_owner_dashboard_stats(uuid) from public, anon;
revoke all on function public.apply_confirmed_rent_payment(uuid) from public, anon, authenticated;
grant execute on function public.apply_confirmed_rent_payment(uuid) to service_role;
revoke all on function public.apply_confirmed_subscription_invoice(uuid) from public, anon, authenticated;
grant execute on function public.apply_confirmed_subscription_invoice(uuid) to service_role;
revoke all on function public.get_public_app_settings() from public;
grant execute on function public.get_public_app_settings() to anon, authenticated;
revoke all on function public.get_tenant_owner_contact() from public, anon;
grant execute on function public.get_tenant_owner_contact() to authenticated;
revoke all on function public.get_public_professional_profiles() from public, anon;
grant execute on function public.get_public_professional_profiles() to authenticated;
revoke all on function public.get_or_create_owner_conversation() from public, anon;
grant execute on function public.get_or_create_owner_conversation() to authenticated;
revoke all on function public.get_or_create_tenant_conversation(uuid) from public, anon;
grant execute on function public.get_or_create_tenant_conversation(uuid) to authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create or replace function public.current_user_is_owner_or_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1 from public.profiles
    where id = auth.uid() and role in ('owner', 'admin') and is_active is true
  );
$$;

-- ============================================
-- INDEX
-- ============================================
create index if not exists idx_properties_owner on public.properties(owner_id);
create index if not exists idx_properties_tenant on public.properties(tenant_id);
create index if not exists idx_tenants_user on public.tenants(user_id);
create index if not exists idx_tenants_property on public.tenants(property_id);
create index if not exists idx_leases_property on public.leases(property_id);
create index if not exists idx_leases_tenant on public.leases(tenant_id);
create index if not exists idx_dues_tenant on public.dues(tenant_id);
create index if not exists idx_dues_status on public.dues(status);
create index if not exists idx_dues_due_date on public.dues(due_date);
create index if not exists idx_payments_due on public.payments(due_id);
create index if not exists idx_payments_tenant on public.payments(tenant_id);
create index if not exists idx_maintenance_property on public.maintenance_requests(property_id);
create index if not exists idx_maintenance_tenant on public.maintenance_requests(tenant_id);
create index if not exists idx_expenses_property on public.expenses(property_id);
create index if not exists idx_messages_conversation on public.messages(conversation_id);
create index if not exists idx_announcements_owner on public.announcements(owner_id);

-- ============================================
-- POLITIQUES RLS
-- ============================================

-- Profils : les utilisateurs peuvent lire leur propre profil, owners/admins peuvent tout lire
drop policy if exists "Users can view own profile" on public.profiles;
create policy "Users can view own profile" on public.profiles
  for select using (auth.uid() = id);
drop policy if exists "Admins can view all profiles" on public.profiles;
create policy "Admins can view all profiles" on public.profiles
  for select using (public.current_user_is_admin());
drop policy if exists "Owners can view their tenants' profiles" on public.profiles;
create policy "Owners can view their tenants' profiles" on public.profiles
  for select using (
    exists (
      select 1 from public.properties property
      where property.owner_id = auth.uid()
        and property.tenant_id = profiles.id
    )
    or exists (
      select 1
      from public.tenants tenant
      join public.properties property on property.id = tenant.property_id
      where tenant.user_id = profiles.id
        and property.owner_id = auth.uid()
    )
  );
drop policy if exists "Conversation participants view profiles" on public.profiles;
create policy "Conversation participants view profiles" on public.profiles
  for select using (
    exists (
      select 1 from public.conversations conversation
      where (conversation.participant_a = auth.uid() or conversation.participant_b = auth.uid())
        and (conversation.participant_a = profiles.id or conversation.participant_b = profiles.id)
    )
  );
drop policy if exists "Users can update own profile" on public.profiles;
create policy "Users can update own profile" on public.profiles
  for update using (auth.uid() = id)
  with check (auth.uid() = id);
grant select on public.profiles to authenticated;
revoke update on public.profiles from anon, authenticated;
grant update (full_name, phone, avatar_url, business_name, business_logo_path) on public.profiles to authenticated;
grant select, insert, update, delete on public.properties, public.tenants,
  public.leases, public.dues, public.maintenance_requests, public.expenses
  to authenticated;
grant select on public.payments to authenticated;
grant insert (due_id, tenant_id, amount, mode, reference, receipt_url, paid_at)
  on public.payments to authenticated;

drop policy if exists "Admins manage app settings" on public.app_settings;
create policy "Admins manage app settings" on public.app_settings
  for all using (public.current_user_is_admin())
  with check (public.current_user_is_admin());
drop policy if exists "Admins manage subscription plans" on public.subscription_plans;
create policy "Admins manage subscription plans" on public.subscription_plans
  for all using (public.current_user_is_admin())
  with check (public.current_user_is_admin());
grant select, update on public.app_settings to authenticated;
grant select, insert, update, delete on public.subscription_plans to authenticated;
drop policy if exists "Authenticated view active plans" on public.subscription_plans;
create policy "Authenticated view active plans" on public.subscription_plans
  for select using (is_active = true or public.current_user_is_admin());
drop policy if exists "Owners view their subscriptions" on public.subscriptions;
create policy "Owners view their subscriptions" on public.subscriptions
  for select using (owner_id = auth.uid() or public.current_user_is_admin());
drop policy if exists "Owners view their subscription invoices" on public.subscription_invoices;
create policy "Owners view their subscription invoices" on public.subscription_invoices
  for select using (owner_id = auth.uid() or public.current_user_is_admin());
drop policy if exists "Admins view user activity" on public.user_activity;
create policy "Admins view user activity" on public.user_activity
  for select using (public.current_user_is_admin());
grant select on public.subscriptions, public.subscription_invoices to authenticated;
grant select on public.user_activity to authenticated;
grant execute on function public.get_admin_dashboard_stats() to authenticated;
grant execute on function public.get_owner_dashboard_stats(uuid) to authenticated;
grant all on public.profiles, public.properties, public.tenants, public.leases,
  public.dues, public.payments, public.maintenance_requests, public.expenses,
  public.announcements, public.conversations, public.messages, public.app_settings,
  public.subscription_plans, public.subscriptions, public.subscription_invoices,
  public.user_activity to service_role;

-- Remove permissive legacy policies before installing scoped equivalents.
drop policy if exists "Owners/admin view all properties" on public.properties;
drop policy if exists "Tenants view own property" on public.properties;
drop policy if exists "Owners/admin manage properties" on public.properties;
drop policy if exists "Owners/admin manage tenants" on public.tenants;
drop policy if exists "Tenants view own record" on public.tenants;
drop policy if exists "Owners/admin manage leases" on public.leases;
drop policy if exists "Tenants view own lease" on public.leases;
drop policy if exists "Owners/admin manage dues" on public.dues;
drop policy if exists "Tenants view own dues" on public.dues;
drop policy if exists "Owners/admin manage payments" on public.payments;
drop policy if exists "Owners/admin view payments" on public.payments;
drop policy if exists "Owners/admin insert manual payments" on public.payments;
drop policy if exists "Tenants view own payments" on public.payments;
drop policy if exists "Tenants insert own payments" on public.payments;
drop policy if exists "Owners/admin manage maintenance" on public.maintenance_requests;
drop policy if exists "Tenants manage own maintenance" on public.maintenance_requests;
drop policy if exists "Owners/admin manage expenses" on public.expenses;
drop policy if exists "All view expenses" on public.expenses;
drop policy if exists "Owners view staff expenses" on public.expenses;
drop policy if exists "Owners/admin manage announcements" on public.announcements;
drop policy if exists "All view announcements" on public.announcements;
drop policy if exists "Users view targeted announcements" on public.announcements;
grant select, insert, update, delete on public.announcements to authenticated;
drop policy if exists "Owners view staff announcements" on public.announcements;
drop policy if exists "Staff view employer tenants" on public.profiles;
drop policy if exists "Staff manage employer properties" on public.properties;
drop policy if exists "Staff view employer properties for assigned modules" on public.properties;
drop policy if exists "Staff manage employer tenants" on public.tenants;
drop policy if exists "Staff view employer tenants for leases" on public.tenants;
drop policy if exists "Staff manage employer leases" on public.leases;
drop policy if exists "Staff manage employer dues" on public.dues;
drop policy if exists "Staff view employer dues for payments" on public.dues;
drop policy if exists "Staff view employer payments" on public.payments;
drop policy if exists "Staff insert employer manual payments" on public.payments;
drop policy if exists "Staff manage employer maintenance" on public.maintenance_requests;
drop policy if exists "Staff manage employer expenses" on public.expenses;
drop policy if exists "Staff manage employer announcements" on public.announcements;
drop policy if exists "Staff view employer announcements" on public.announcements;
drop function if exists public.current_user_staff_owner_id();

drop policy if exists "Owners/admin view all properties" on public.properties;
drop policy if exists "Tenants view own property" on public.properties;
drop policy if exists "Owners/admin manage properties" on public.properties;
create policy "Owners and delegated tenants view scoped properties" on public.properties
  for select using (
    public.current_user_has_owner_permission('properties_tenants', owner_id)
    or public.current_user_has_owner_permission('leases_dues', owner_id)
    or public.current_user_has_owner_permission('payments', owner_id)
    or public.current_user_has_owner_permission('expenses_reports', owner_id)
    or public.current_user_has_owner_permission('maintenance', owner_id)
    or public.current_user_has_owner_permission('announcements_messages', owner_id)
    or tenant_id = auth.uid()
  );
create policy "Owners and delegated tenants manage scoped properties" on public.properties
  for all using (public.current_user_has_owner_permission('properties_tenants', owner_id))
  with check (public.current_user_has_owner_permission('properties_tenants', owner_id));

create or replace function public.guard_property_assignment()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.role() = 'authenticated' then
    if old.owner_id is distinct from new.owner_id then
      raise exception 'Le propriétaire d’un logement ne peut pas être modifié.';
    end if;
    if new.tenant_id is not null and not exists (
      select 1 from public.tenants tenant
      where tenant.property_id = new.id
        and tenant.user_id = new.tenant_id
    ) then
      raise exception 'Le locataire doit être associé à ce logement.';
    end if;
  end if;
  return new;
end;
$$;
drop trigger if exists guard_property_assignment on public.properties;
create trigger guard_property_assignment
  before update of owner_id, tenant_id on public.properties
  for each row execute function public.guard_property_assignment();

drop policy if exists "Owners/admin manage tenants" on public.tenants;
drop policy if exists "Tenants view own record" on public.tenants;
create policy "Owners and delegated tenants manage scoped tenants" on public.tenants
  for all using (
    exists (
      select 1 from public.properties property
      where property.id = tenants.property_id
        and public.current_user_has_owner_permission('properties_tenants', property.owner_id)
    )
  )
  with check (
    exists (
      select 1 from public.properties property
      where property.id = tenants.property_id
        and public.current_user_has_owner_permission('properties_tenants', property.owner_id)
    )
  );
create policy "Delegated tenants view scoped tenant records" on public.tenants
  for select using (
    user_id = auth.uid()
    or exists (
      select 1 from public.properties property
      where property.id = tenants.property_id
        and (
          public.current_user_has_owner_permission('properties_tenants', property.owner_id)
          or public.current_user_has_owner_permission('leases_dues', property.owner_id)
          or public.current_user_has_owner_permission('payments', property.owner_id)
          or public.current_user_has_owner_permission('maintenance', property.owner_id)
          or public.current_user_has_owner_permission('announcements_messages', property.owner_id)
        )
    )
  );

create or replace function public.guard_tenant_management_permissions()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  property_owner_id uuid;
begin
  if auth.role() = 'authenticated'
  then
    select property.owner_id into property_owner_id
    from public.properties property
    where property.id = new.property_id;

    if property_owner_id is distinct from auth.uid()
      and (
        new.management_permissions is distinct from coalesce(old.management_permissions, '{}'::text[])
      )
    then
      raise exception 'Seul le propriétaire peut modifier les droits attribués au locataire.';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists guard_tenant_management_permissions on public.tenants;
create trigger guard_tenant_management_permissions
  before insert or update of management_permissions on public.tenants
  for each row execute function public.guard_tenant_management_permissions();

drop policy if exists "Owners/admin manage dues" on public.dues;
drop policy if exists "Tenants view own dues" on public.dues;
drop policy if exists "Staff view employer dues for payments" on public.dues;
create policy "Owners and delegated tenants manage scoped dues" on public.dues
  for all using (
    exists (
      select 1 from public.properties property
      where property.id = dues.property_id
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
    or exists (
      select 1 from public.tenants tenant
      join public.properties property on property.id = tenant.property_id
      where tenant.user_id = dues.tenant_id
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
  )
  with check (
    exists (
      select 1 from public.properties property
      where property.id = dues.property_id
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
    or exists (
      select 1 from public.tenants tenant
      join public.properties property on property.id = tenant.property_id
      where tenant.user_id = dues.tenant_id
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
  );
create policy "Delegated tenants view dues for payments" on public.dues
  for select using (
    exists (
      select 1 from public.properties property
      where property.id = dues.property_id
        and public.current_user_has_owner_permission('payments', property.owner_id)
    )
  );
create policy "Tenants view own dues" on public.dues
  for select using (tenant_id = auth.uid());

drop policy if exists "Owners/admin view payments" on public.payments;
drop policy if exists "Owners/admin insert manual payments" on public.payments;
drop policy if exists "Tenants view own payments" on public.payments;
drop policy if exists "Staff view employer payments" on public.payments;
drop policy if exists "Staff insert employer manual payments" on public.payments;
create policy "Owners and delegated tenants view scoped payments" on public.payments
  for select using (
    exists (
      select 1 from public.dues due
      join public.properties property on property.id = due.property_id
      where due.id = payments.due_id
        and public.current_user_has_owner_permission('payments', property.owner_id)
    )
    or exists (
      select 1 from public.tenants tenant
      join public.properties property on property.id = tenant.property_id
      where tenant.user_id = payments.tenant_id
        and public.current_user_has_owner_permission('payments', property.owner_id)
    )
    or tenant_id = auth.uid()
  );
create policy "Owners and delegated tenants insert manual payments" on public.payments
  for insert with check (
    payments.status = 'paid'
    and payments.mode in ('mobile_money', 'cash', 'bank_transfer')
    and payments.tenant_id = (
      select due.tenant_id from public.dues due where due.id = payments.due_id
    )
    and exists (
      select 1 from public.dues due
      join public.properties property on property.id = due.property_id
      where due.id = payments.due_id
        and due.tenant_id = payments.tenant_id
        and public.current_user_has_owner_permission('payments', property.owner_id)
    )
  );
create policy "Tenants view own payments" on public.payments
  for select using (tenant_id = auth.uid());

drop policy if exists "Owners/admin manage maintenance" on public.maintenance_requests;
drop policy if exists "Tenants manage own maintenance" on public.maintenance_requests;
drop policy if exists "Staff manage employer maintenance" on public.maintenance_requests;
create policy "Owners and delegated tenants manage scoped maintenance" on public.maintenance_requests
  for all using (
    exists (
      select 1 from public.properties property
      where property.id = maintenance_requests.property_id
        and public.current_user_has_owner_permission('maintenance', property.owner_id)
    )
  )
  with check (
    exists (
      select 1 from public.properties property
      where property.id = maintenance_requests.property_id
        and public.current_user_has_owner_permission('maintenance', property.owner_id)
    )
    and exists (
      select 1 from public.tenants tenant
      where tenant.user_id = maintenance_requests.tenant_id
        and tenant.property_id = maintenance_requests.property_id
    )
  );
create policy "Tenants manage own maintenance" on public.maintenance_requests
  for all using (tenant_id = auth.uid())
  with check (tenant_id = auth.uid());

drop policy if exists "Owners/admin manage expenses" on public.expenses;
drop policy if exists "Owners view staff expenses" on public.expenses;
drop policy if exists "Staff manage employer expenses" on public.expenses;
create policy "Owners and delegated tenants manage scoped expenses" on public.expenses
  for all using (
    (
      property_id is null
      and created_by = auth.uid()
      and exists (
        select 1 from public.profiles profile
        where profile.id = auth.uid() and profile.role = 'owner' and profile.is_active is true
      )
    )
    or exists (
      select 1 from public.properties property
      where property.id = expenses.property_id
        and public.current_user_has_owner_permission('expenses_reports', property.owner_id)
    )
  )
  with check (
    created_by = auth.uid()
    and (
      (
        property_id is null
        and exists (
          select 1 from public.profiles profile
          where profile.id = auth.uid() and profile.role = 'owner' and profile.is_active is true
        )
      )
      or exists (
        select 1 from public.properties property
        where property.id = expenses.property_id
          and public.current_user_has_owner_permission('expenses_reports', property.owner_id)
      )
    )
  );

drop policy if exists "Owners/admin manage announcements" on public.announcements;
drop policy if exists "Users view targeted announcements" on public.announcements;
drop policy if exists "Staff manage employer announcements" on public.announcements;
drop policy if exists "Staff view employer announcements" on public.announcements;
drop policy if exists "Owners view staff announcements" on public.announcements;
create policy "Owners and delegated tenants manage scoped announcements" on public.announcements
  for all using (
    owner_id is not null
    and public.current_user_has_owner_permission('announcements_messages', owner_id)
    and (author_id = auth.uid() or owner_id = auth.uid())
  )
  with check (
    owner_id is not null
    and public.current_user_has_owner_permission('announcements_messages', owner_id)
    and author_id = auth.uid()
    and target_role in ('all', 'tenant', 'owner')
  );
create policy "Users view scoped announcements" on public.announcements
  for select using (
    target_role in ('all', 'owner', 'tenant')
    and (
      owner_id is null
      or owner_id = auth.uid()
      or exists (
        select 1 from public.tenants tenant
        join public.properties property on property.id = tenant.property_id
        where tenant.user_id = auth.uid()
          and property.owner_id = announcements.owner_id
      )
      or exists (
        select 1 from public.properties property
        where property.tenant_id = auth.uid()
          and property.owner_id = announcements.owner_id
      )
    )
    and (
      target_role = 'all'
      or exists (
        select 1 from public.profiles profile
        where profile.id = auth.uid() and profile.role = announcements.target_role
      )
    )
  );

drop policy if exists "Staff view employer tenants" on public.profiles;
create policy "Owners and delegated tenants view scoped tenant profiles" on public.profiles
  for select using (
    exists (
      select 1 from public.tenants tenant
      join public.properties property on property.id = tenant.property_id
      where tenant.user_id = profiles.id
        and (
          public.current_user_has_owner_permission('properties_tenants', property.owner_id)
          or public.current_user_has_owner_permission('leases_dues', property.owner_id)
          or public.current_user_has_owner_permission('payments', property.owner_id)
          or public.current_user_has_owner_permission('maintenance', property.owner_id)
        )
    )
  );

drop policy if exists "Owners/admin manage leases" on public.leases;
drop policy if exists "Tenants view own lease" on public.leases;
create policy "Owners and delegated tenants manage scoped leases" on public.leases
  for all using (
    exists (
      select 1 from public.properties property
      where property.id = leases.property_id
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
  )
  with check (
    exists (
      select 1 from public.properties property
      where property.id = leases.property_id
        and public.current_user_has_owner_permission('leases_dues', property.owner_id)
    )
  );
create policy "Tenants view own lease" on public.leases
  for select using (tenant_id = auth.uid());

create or replace function public.get_or_create_tenant_conversation(target_tenant_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  conversation_id uuid;
  conversation_owner_id uuid;
begin
  if auth.uid() is null or not public.current_user_has_permission('announcements_messages') then
    raise exception 'Accès refusé.';
  end if;

  select property.owner_id into conversation_owner_id
  from public.tenants tenant
  join public.properties property on property.id = tenant.property_id
  where tenant.user_id = target_tenant_id
    and tenant.is_active is true
    and public.current_user_has_owner_permission('announcements_messages', property.owner_id)
  limit 1;

  if conversation_owner_id is null then
    raise exception 'Locataire introuvable ou non associé à votre compte.';
  end if;

  select conversation.id into conversation_id
  from public.conversations conversation
  where (conversation.participant_a = auth.uid() and conversation.participant_b = target_tenant_id)
     or (conversation.participant_a = target_tenant_id and conversation.participant_b = auth.uid())
  limit 1;

  if conversation_id is null then
    insert into public.conversations (participant_a, participant_b)
    values (auth.uid(), target_tenant_id)
    returning id into conversation_id;
  end if;

  return conversation_id;
end;
$$;
revoke all on function public.get_or_create_tenant_conversation(uuid) from public, anon;
grant execute on function public.get_or_create_tenant_conversation(uuid) to authenticated;

create or replace function public.admin_get_or_create_owner_conversation(target_owner_id uuid)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  conversation_id uuid;
begin
  if auth.uid() is null or not public.current_user_is_admin() then
    raise exception 'Accès réservé aux administrateurs.';
  end if;

  if not exists (
    select 1 from public.profiles owner_profile
    where owner_profile.id = target_owner_id
      and owner_profile.role = 'owner'
      and owner_profile.deleted_at is null
  ) then
    raise exception 'Compte propriétaire introuvable.';
  end if;

  select conversation.id into conversation_id
  from public.conversations conversation
  where (conversation.participant_a = auth.uid() and conversation.participant_b = target_owner_id)
     or (conversation.participant_a = target_owner_id and conversation.participant_b = auth.uid())
  limit 1;

  if conversation_id is null then
    insert into public.conversations (participant_a, participant_b)
    values (auth.uid(), target_owner_id)
    returning id into conversation_id;
  end if;

  return conversation_id;
end;
$$;
revoke all on function public.admin_get_or_create_owner_conversation(uuid) from public, anon;
grant execute on function public.admin_get_or_create_owner_conversation(uuid) to authenticated;

-- Conversations : seuls les participants peuvent lire; les RPC créent les fils.
drop policy if exists "Participants manage own conversations" on public.conversations;
drop policy if exists "Participants read conversations" on public.conversations;
create policy "Participants read conversations" on public.conversations
  for select using (participant_a = auth.uid() or participant_b = auth.uid());
revoke insert, update, delete on public.conversations from authenticated;
grant select on public.conversations to authenticated;

-- Messages : l'expéditeur est toujours le compte authentifié.
drop policy if exists "Participants manage messages" on public.messages;
drop policy if exists "Participants read messages" on public.messages;
drop policy if exists "Participants send messages" on public.messages;
drop policy if exists "Recipients mark messages read" on public.messages;
create policy "Participants read messages" on public.messages
  for select using (
    exists (
      select 1 from public.conversations conversation
      where conversation.id = messages.conversation_id
        and (conversation.participant_a = auth.uid() or conversation.participant_b = auth.uid())
    )
  );
create policy "Participants send messages" on public.messages
  for insert with check (
    sender_id = auth.uid()
    and exists (
      select 1 from public.conversations conversation
      where conversation.id = messages.conversation_id
        and (conversation.participant_a = auth.uid() or conversation.participant_b = auth.uid())
    )
  );
create policy "Recipients mark messages read" on public.messages
  for update
  using (
    sender_id <> auth.uid()
    and exists (
      select 1 from public.conversations conversation
      where conversation.id = messages.conversation_id
        and (conversation.participant_a = auth.uid() or conversation.participant_b = auth.uid())
    )
  )
  with check (
    sender_id <> auth.uid()
    and exists (
      select 1 from public.conversations conversation
      where conversation.id = messages.conversation_id
        and (conversation.participant_a = auth.uid() or conversation.participant_b = auth.uid())
    )
  );
revoke insert, update, delete on public.messages from authenticated;
grant insert (conversation_id, sender_id, receiver_id, text, payment_id) on public.messages to authenticated;
grant update (is_read) on public.messages to authenticated;
grant select on public.messages to authenticated;

create or replace function public.touch_conversation_on_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversations
  set updated_at = now()
  where id = new.conversation_id;
  return new;
end;
$$;
drop trigger if exists touch_conversation_on_message on public.messages;
create trigger touch_conversation_on_message
  after insert on public.messages
  for each row execute function public.touch_conversation_on_message();

-- ============================================
-- TRIGGER: updated_at automatique
-- ============================================
create or replace function public.update_updated_at_column()
returns trigger as $$
begin
  new.updated_at = now();
  return new;
end;
$$ language plpgsql;

create or replace function public.record_user_activity()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  actor uuid := auth.uid();
  row_id text;
begin
  if actor is null then
    if tg_op = 'DELETE' then return old; end if;
    return new;
  end if;

  if tg_op = 'DELETE' then
    row_id := coalesce(to_jsonb(old) ->> 'id', to_jsonb(old) ->> 'singleton');
    insert into public.user_activity (actor_id, action, entity_type, entity_id)
    values (actor, lower(tg_op), tg_table_name, row_id);
    return old;
  end if;

  row_id := coalesce(to_jsonb(new) ->> 'id', to_jsonb(new) ->> 'singleton');
  if tg_op = 'UPDATE' and to_jsonb(old) = to_jsonb(new) then
    return new;
  end if;

  insert into public.user_activity (actor_id, action, entity_type, entity_id)
  values (actor, lower(tg_op), tg_table_name, row_id);
  return new;
end;
$$;

create or replace function public.log_auth_event(event_name text)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if auth.uid() is null or event_name not in ('login', 'logout') then
    raise exception 'Événement d’authentification invalide.';
  end if;

  insert into public.user_activity (actor_id, action, entity_type)
  values (auth.uid(), event_name, 'auth');
end;
$$;

revoke all on function public.record_user_activity() from public, anon, authenticated;
revoke all on function public.log_auth_event(text) from public, anon;
grant execute on function public.log_auth_event(text) to authenticated;

drop trigger if exists update_subscriptions_updated_at on public.subscriptions;
create trigger update_subscriptions_updated_at before update on public.subscriptions for each row execute function public.update_updated_at_column();
drop trigger if exists update_subscription_invoices_updated_at on public.subscription_invoices;
create trigger update_subscription_invoices_updated_at before update on public.subscription_invoices for each row execute function public.update_updated_at_column();

drop trigger if exists audit_profiles on public.profiles;
create trigger audit_profiles after insert or update or delete on public.profiles for each row execute function public.record_user_activity();
drop trigger if exists audit_properties on public.properties;
create trigger audit_properties after insert or update or delete on public.properties for each row execute function public.record_user_activity();
drop trigger if exists audit_tenants on public.tenants;
create trigger audit_tenants after insert or update or delete on public.tenants for each row execute function public.record_user_activity();
drop trigger if exists audit_leases on public.leases;
create trigger audit_leases after insert or update or delete on public.leases for each row execute function public.record_user_activity();
drop trigger if exists audit_dues on public.dues;
create trigger audit_dues after insert or update or delete on public.dues for each row execute function public.record_user_activity();
drop trigger if exists audit_payments on public.payments;
create trigger audit_payments after insert or update or delete on public.payments for each row execute function public.record_user_activity();
drop trigger if exists audit_maintenance_requests on public.maintenance_requests;
create trigger audit_maintenance_requests after insert or update or delete on public.maintenance_requests for each row execute function public.record_user_activity();
drop trigger if exists audit_expenses on public.expenses;
create trigger audit_expenses after insert or update or delete on public.expenses for each row execute function public.record_user_activity();
drop trigger if exists audit_announcements on public.announcements;
create trigger audit_announcements after insert or update or delete on public.announcements for each row execute function public.record_user_activity();
drop trigger if exists audit_conversations on public.conversations;
create trigger audit_conversations after insert or update or delete on public.conversations for each row execute function public.record_user_activity();
drop trigger if exists audit_messages on public.messages;
create trigger audit_messages after insert or update or delete on public.messages for each row execute function public.record_user_activity();
drop trigger if exists audit_app_settings on public.app_settings;
create trigger audit_app_settings after insert or update or delete on public.app_settings for each row execute function public.record_user_activity();
drop trigger if exists audit_subscription_plans on public.subscription_plans;
create trigger audit_subscription_plans after insert or update or delete on public.subscription_plans for each row execute function public.record_user_activity();
drop trigger if exists audit_subscriptions on public.subscriptions;
create trigger audit_subscriptions after insert or update or delete on public.subscriptions for each row execute function public.record_user_activity();
drop trigger if exists audit_subscription_invoices on public.subscription_invoices;
create trigger audit_subscription_invoices after insert or update or delete on public.subscription_invoices for each row execute function public.record_user_activity();

drop trigger if exists update_profiles_updated_at on public.profiles;
create trigger update_profiles_updated_at before update on public.profiles for each row execute function public.update_updated_at_column();
drop trigger if exists update_properties_updated_at on public.properties;
create trigger update_properties_updated_at before update on public.properties for each row execute function public.update_updated_at_column();
drop trigger if exists update_tenants_updated_at on public.tenants;
create trigger update_tenants_updated_at before update on public.tenants for each row execute function public.update_updated_at_column();
drop trigger if exists update_leases_updated_at on public.leases;
create trigger update_leases_updated_at before update on public.leases for each row execute function public.update_updated_at_column();
drop trigger if exists update_dues_updated_at on public.dues;
create trigger update_dues_updated_at before update on public.dues for each row execute function public.update_updated_at_column();
drop trigger if exists update_payments_updated_at on public.payments;
drop trigger if exists update_maintenance_requests_updated_at on public.maintenance_requests;
create trigger update_maintenance_requests_updated_at before update on public.maintenance_requests for each row execute function public.update_updated_at_column();
drop trigger if exists update_expenses_updated_at on public.expenses;

-- Après inscription du compte administrateur dans Supabase Auth, promouvoir son profil
-- depuis l’éditeur SQL Supabase en remplaçant l’adresse par celle du compte voulu :
-- update public.profiles set role = 'admin' where email = 'admin@example.com';
drop trigger if exists update_announcements_updated_at on public.announcements;
create trigger update_announcements_updated_at before update on public.announcements for each row execute function public.update_updated_at_column();
drop trigger if exists update_conversations_updated_at on public.conversations;
create trigger update_conversations_updated_at before update on public.conversations for each row execute function public.update_updated_at_column();
drop trigger if exists update_messages_updated_at on public.messages;

-- ============================================
-- CORRECTIONS ET FONCTIONNALITES MANQUANTES
-- ============================================

-- Statut et soldes des échéances recalculés de façon centralisée.
create or replace function public.refresh_due_status(p_due_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  due_row public.dues%rowtype;
  next_status text;
begin
  select * into due_row from public.dues where id = p_due_id for update;
  if not found then
    return;
  end if;

  next_status := case
    when due_row.paid >= due_row.amount then 'ok'
    when due_row.paid > 0 and due_row.due_date < current_date then 'late'
    when due_row.paid > 0 then 'partial'
    when due_row.due_date < current_date then 'late'
    else 'pending'
  end;

  update public.dues
  set paid = greatest(due_row.paid, 0),
      status = next_status,
      updated_at = now()
  where id = p_due_id
    and (status is distinct from next_status or paid is distinct from greatest(due_row.paid, 0));
end;
$$;

-- Synchronise automatiquement une échéance après paiement manuel.
create or replace function public.sync_manual_payment_due()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  manual_modes text[] := array['mobile_money', 'cash', 'bank_transfer'];
  due_row public.dues%rowtype;
  old_amount numeric := 0;
  new_amount numeric := 0;
  is_paid boolean;
begin
  if tg_op = 'DELETE' then
    if old.status = 'paid' and old.mode = any(manual_modes) then
      select * into due_row from public.dues where id = old.due_id for update;
      if found then
        update public.dues
        set paid = greatest(coalesce(due_row.paid, 0) - coalesce(old.amount, 0), 0),
            updated_at = now()
        where id = due_row.id;
        perform public.refresh_due_status(due_row.id);
      end if;
    end if;
    return old;
  end if;

  if tg_op = 'UPDATE' then
    if old.status = 'paid' and old.mode = any(manual_modes) then
      old_amount := old.amount;
    end if;
  end if;

  is_paid := new.status = 'paid';
  if is_paid and new.mode = any(manual_modes) then
    new_amount := new.amount;
  end if;

  if new_amount = 0 and old_amount = 0 then
    return new;
  end if;

  select * into due_row
  from public.dues
  where id = new.due_id and tenant_id = new.tenant_id
  for update;
  if not found then
    raise exception 'Paiement incompatible avec l''échéance.';
  end if;

  if coalesce(due_row.paid, 0) - old_amount + new_amount > due_row.amount then
    raise exception 'Le paiement dépasse le solde de l''échéance.';
  end if;

  update public.dues
  set paid = greatest(coalesce(due_row.paid, 0) - old_amount + new_amount, 0),
      updated_at = now()
  where id = due_row.id;

  perform public.refresh_due_status(due_row.id);
  return new;
end;
$$;

drop trigger if exists sync_manual_payment_due on public.payments;
create trigger sync_manual_payment_due
  after insert or update or delete on public.payments
  for each row execute function public.sync_manual_payment_due();

create or replace function public.sync_due_status()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.paid := least(greatest(coalesce(new.paid, 0), 0), greatest(coalesce(new.amount, 0), 0));
  new.status := case
    when new.paid >= new.amount then 'ok'
    when new.paid > 0 and new.due_date < current_date then 'late'
    when new.paid > 0 then 'partial'
    when new.due_date < current_date then 'late'
    else 'pending'
  end;
  return new;
end;
$$;

drop trigger if exists sync_due_status on public.dues;
create trigger sync_due_status
  before insert or update on public.dues
  for each row execute function public.sync_due_status();

-- Crée automatiquement un bail actif lors de l'affectation d'un locataire.
create or replace function public.create_tenant_lease()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  property_row public.properties%rowtype;
begin
  if tg_op = 'DELETE' then
    delete from public.leases where tenant_id = old.user_id;
    return old;
  end if;

  if new.property_id is null or new.user_id is null or new.is_active is false then
    return new;
  end if;

  select * into property_row
  from public.properties
  where id = new.property_id;
  if not found then
    return new;
  end if;

  if not exists (
    select 1 from public.leases
    where tenant_id = new.user_id and property_id = new.property_id and status = 'active'
  ) then
    insert into public.leases (
      property_id, tenant_id, start_date, monthly_rent, due_day, status
    ) values (
      new.property_id, new.user_id, current_date,
      coalesce(property_row.rent, 0), coalesce(new.day, 5), 'active'
    );
  end if;
  return new;
end;
$$;

drop trigger if exists create_tenant_lease on public.tenants;
create trigger create_tenant_lease
  after insert or update or delete on public.tenants
  for each row execute function public.create_tenant_lease();

create or replace function public.manage_owner_tenant(
  target_tenant_id uuid,
  new_full_name text,
  new_phone text,
  new_day integer,
  target_property_id uuid,
  archive_tenant boolean default false
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  tenant_row public.tenants%rowtype;
  old_owner_id uuid;
  target_property public.properties%rowtype;
begin
  if auth.uid() is null or trim(coalesce(new_full_name, '')) = '' then
    raise exception 'Un nom complet est requis.';
  end if;
  if new_day is null or new_day < 1 or new_day > 28 then
    raise exception 'Le jour d’échéance doit être compris entre 1 et 28.';
  end if;

  select * into tenant_row
  from public.tenants
  where id = target_tenant_id
  for update;
  if not found or tenant_row.property_id is null or tenant_row.user_id is null then
    raise exception 'Le dossier locataire ou son logement est introuvable.';
  end if;

  select owner_id into old_owner_id
  from public.properties
  where id = tenant_row.property_id;
  if old_owner_id is null
    or not public.current_user_has_owner_permission('properties_tenants', old_owner_id)
  then
    raise exception 'Accès refusé.';
  end if;

  if archive_tenant then
    update public.leases
    set status = 'terminated',
        end_date = least(coalesce(end_date, current_date), current_date),
        updated_at = now()
    where tenant_id = tenant_row.user_id
      and property_id = tenant_row.property_id
      and status = 'active';

    update public.tenants
    set full_name = trim(new_full_name),
        phone = nullif(trim(coalesce(new_phone, '')), ''),
        day = new_day,
        is_active = false,
        updated_at = now()
    where id = target_tenant_id
    returning * into tenant_row;

    update public.properties
    set tenant_id = null, updated_at = now()
    where id = tenant_row.property_id
      and tenant_id = tenant_row.user_id;
  else
    if target_property_id is null then
      raise exception 'Sélectionnez un logement pour ce locataire.';
    end if;

    select * into target_property
    from public.properties
    where id = target_property_id
      and is_active is true
    for update;
    if not found or target_property.owner_id is distinct from old_owner_id then
      raise exception 'Le logement choisi n’appartient pas à votre portefeuille ou est inactif.';
    end if;
    if target_property.tenant_id is not null
      and target_property.tenant_id <> tenant_row.user_id
    then
      raise exception 'Ce logement est déjà attribué à un autre locataire.';
    end if;

    if target_property_id is distinct from tenant_row.property_id then
      update public.leases
      set status = 'terminated',
          end_date = least(coalesce(end_date, current_date), current_date),
          updated_at = now()
      where tenant_id = tenant_row.user_id
        and property_id = tenant_row.property_id
        and status = 'active';

      update public.properties
      set tenant_id = null, updated_at = now()
      where id = tenant_row.property_id
        and tenant_id = tenant_row.user_id;
    end if;

    update public.tenants
    set full_name = trim(new_full_name),
        phone = nullif(trim(coalesce(new_phone, '')), ''),
        day = new_day,
        property_id = target_property_id,
        is_active = true,
        updated_at = now()
    where id = target_tenant_id
    returning * into tenant_row;

    update public.properties
    set tenant_id = tenant_row.user_id, updated_at = now()
    where id = target_property_id;
  end if;

  update public.profiles
  set full_name = trim(new_full_name),
      phone = nullif(trim(coalesce(new_phone, '')), ''),
      updated_at = now()
  where id = tenant_row.user_id;

  return to_jsonb(tenant_row);
end;
$$;

revoke all on function public.manage_owner_tenant(uuid, text, text, integer, uuid, boolean) from public, anon;
grant execute on function public.manage_owner_tenant(uuid, text, text, integer, uuid, boolean) to authenticated;

create or replace function public.renew_owner_lease(
  target_lease_id uuid,
  renewal_start_date date,
  renewal_end_date date,
  renewal_monthly_rent numeric,
  renewal_due_day integer
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  old_lease public.leases%rowtype;
  new_lease_id uuid;
begin
  if auth.uid() is null then
    raise exception 'Connexion requise.';
  end if;

  select * into old_lease
  from public.leases
  where id = target_lease_id
  for update;
  if not found
    or coalesce(old_lease.status, '') not in ('active', 'expired')
    or not public.current_user_has_owner_permission(
      'leases_dues',
      (select owner_id from public.properties where id = old_lease.property_id)
    )
  then
    raise exception 'Bail introuvable ou accès refusé.';
  end if;
  if renewal_start_date is null
    or renewal_start_date <= old_lease.start_date
    or (renewal_end_date is not null and renewal_end_date <= renewal_start_date)
    or renewal_monthly_rent is null
    or renewal_monthly_rent <= 0
    or renewal_due_day is null
    or renewal_due_day < 1
    or renewal_due_day > 28
  then
    raise exception 'Vérifiez les dates, le loyer et le jour d’échéance.';
  end if;
  if exists (
    select 1 from public.leases lease
    where lease.tenant_id = old_lease.tenant_id
      and lease.status = 'active'
      and lease.id <> old_lease.id
  ) then
    raise exception 'Le locataire possède déjà un autre bail actif.';
  end if;

  update public.leases
  set status = 'expired',
      end_date = renewal_start_date - 1,
      updated_at = now()
  where id = old_lease.id;

  insert into public.leases (
    property_id, tenant_id, start_date, end_date, monthly_rent, due_day, status
  ) values (
    old_lease.property_id,
    old_lease.tenant_id,
    renewal_start_date,
    renewal_end_date,
    renewal_monthly_rent,
    renewal_due_day,
    'active'
  )
  returning id into new_lease_id;

  return new_lease_id;
end;
$$;

revoke all on function public.renew_owner_lease(uuid, date, date, numeric, integer) from public, anon;
grant execute on function public.renew_owner_lease(uuid, date, date, numeric, integer) to authenticated;

-- Génération SQL des échéances mensuelles, avec droits serveur et propriétaire vérifiés.
create or replace function public.generate_monthly_rent_dues(p_month date default null)
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  target_month date := coalesce(p_month, (date_trunc('month', current_date) + interval '1 month')::date);
  tenant_row record;
  created_count integer := 0;
  active_lease public.leases%rowtype;
begin
  if auth.uid() is null or not public.current_user_has_permission('leases_dues') then
    raise exception 'Accès refusé.';
  end if;

  for tenant_row in
    select tenant.id, tenant.user_id, tenant.property_id, tenant.day,
           property.owner_id, property.rent
    from public.tenants tenant
    join public.properties property on property.id = tenant.property_id
    where tenant.is_active is true
      and tenant.user_id is not null
      and public.current_user_has_owner_permission('leases_dues', property.owner_id)
  loop
    select * into active_lease
    from public.leases
    where tenant_id = tenant_row.user_id
      and property_id = tenant_row.property_id
      and status = 'active'
    order by start_date desc
    limit 1;

    if not exists (
      select 1
      from public.dues
      where tenant_id = tenant_row.user_id
        and property_id = tenant_row.property_id
        and type = 'Loyer'
        and date_trunc('month', due_date) = date_trunc('month', target_month)
    ) then
      insert into public.dues (
        tenant_id, property_id, type, amount, paid, due_date, status, lease_id
      ) values (
        tenant_row.user_id,
        tenant_row.property_id,
        'Loyer',
        coalesce(active_lease.monthly_rent, tenant_row.rent, 0),
        0,
        make_date(
          extract(year from target_month)::integer,
          extract(month from target_month)::integer,
          least(coalesce(active_lease.due_day, tenant_row.day, 5), 28)
        ),
        'pending',
        active_lease.id
      );
      created_count := created_count + 1;
    end if;
  end loop;

  return created_count;
end;
$$;

revoke all on function public.generate_monthly_rent_dues(date) from public, anon;
grant execute on function public.generate_monthly_rent_dues(date) to authenticated;

create or replace function public.refresh_due_statuses()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  affected integer := 0;
begin
  if auth.uid() is null or not public.current_user_has_permission('leases_dues') then
    raise exception 'Accès refusé.';
  end if;

  update public.dues due
  set status = case
        when due.paid >= due.amount then 'ok'
        when due.paid > 0 and due.due_date < current_date then 'late'
        when due.paid > 0 then 'partial'
        when due.due_date < current_date then 'late'
        else 'pending'
      end,
      updated_at = now()
  where (
      exists (
        select 1 from public.properties property
        where property.id = due.property_id
          and public.current_user_has_owner_permission('leases_dues', property.owner_id)
      )
      or exists (
        select 1
        from public.tenants tenant
        join public.properties property on property.id = tenant.property_id
        where tenant.user_id = due.tenant_id
          and public.current_user_has_owner_permission('leases_dues', property.owner_id)
      )
    )
    and status is distinct from case
        when due.paid >= due.amount then 'ok'
        when due.paid > 0 and due.due_date < current_date then 'late'
        when due.paid > 0 then 'partial'
        when due.due_date < current_date then 'late'
        else 'pending'
      end;
  get diagnostics affected = row_count;
  return affected;
end;
$$;

revoke all on function public.refresh_due_statuses() from public, anon;
grant execute on function public.refresh_due_statuses() to authenticated;

create unique index if not exists idx_unique_monthly_rent_due
  on public.dues (
    tenant_id,
    type,
    due_date
  )
  where type = 'Loyer';

-- ============================================
-- SEED DATA (optionnel, à exécuter manuellement)
-- ============================================
-- Exemple d'insertion d'un propriétaire (à adapter avec un vrai UUID auth.users)
-- insert into public.profiles (id, email, full_name, role, phone) values
--   ('00000000-0000-0000-0000-000000000001', 'proprietaire@example.com', 'K. Mensah', 'owner', '+22890123456');
