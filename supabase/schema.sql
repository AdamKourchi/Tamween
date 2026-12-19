-- ============================================================================
-- إدارة التموين الغذائي (Food Supply Inventory) — Supabase PostgreSQL Schema
-- Free-tier optimized, atomic stock ledger, strict Row Level Security (RLS)
--
-- How to apply:
--   1. Open your Supabase project -> SQL Editor -> New query
--   2. Paste this entire file and click "Run"
--   3. Create your first Admin user in Authentication -> Users -> Add user
--      (The very first user created automatically receives the 'admin' role!)
-- ============================================================================

-- 0. Extensions
create extension if not exists pgcrypto;

-- ============================================================================
-- 1. TABLES
-- ============================================================================

-- User profiles & roles (linked 1-to-1 with auth.users, username-based auth)
create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  username text,
  full_name text not null default 'مستخدم',
  role text not null default 'assistant' check (role in ('admin', 'assistant')),
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.profiles add column if not exists username text;

create unique index if not exists idx_profiles_username_lower
  on public.profiles (lower(trim(username)))
  where username is not null;

-- Food supply catalog
create table if not exists public.items (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(trim(name)) between 1 and 120),
  category text not null default 'أخرى' check (char_length(trim(category)) between 1 and 60),
  unit text not null default 'كغ' check (char_length(trim(unit)) between 1 and 30),
  min_stock numeric(14, 3) not null default 0 check (min_stock >= 0),
  current_stock numeric(14, 3) not null default 0 check (current_stock >= 0),
  notes text not null default '' check (char_length(notes) <= 500),
  is_archived boolean not null default false,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- Unique active item name (case-insensitive, trimmed)
create unique index if not exists idx_items_unique_active_name
  on public.items (lower(trim(name)))
  where is_archived = false;

create index if not exists idx_items_category on public.items (category) where is_archived = false;
create index if not exists idx_items_low_stock on public.items (current_stock, min_stock) where is_archived = false;

-- Immutable stock movement ledger
create table if not exists public.transactions (
  id uuid primary key default gen_random_uuid(),
  item_id uuid not null references public.items(id) on delete cascade,
  type text not null check (type in ('in', 'out', 'adjust')),
  qty numeric(14, 3) not null check (qty > 0),
  direction smallint not null check (direction in (-1, 1)),
  balance_after numeric(14, 3) not null check (balance_after >= 0),
  occurred_at timestamptz not null default now(),
  party text not null default '' check (char_length(party) <= 120),
  reference_no text not null default '' check (char_length(reference_no) <= 60),
  note text not null default '' check (char_length(note) <= 500),
  reversed_tx_id uuid references public.transactions(id) on delete set null,
  created_by uuid references auth.users(id) on delete set null,
  created_by_name text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists idx_transactions_occurred_at on public.transactions (occurred_at desc);
create index if not exists idx_transactions_item_occurred on public.transactions (item_id, occurred_at desc);
create index if not exists idx_transactions_type_occurred on public.transactions (type, occurred_at desc);
create unique index if not exists idx_transactions_unique_reversal
  on public.transactions (reversed_tx_id)
  where reversed_tx_id is not null;

-- ============================================================================
-- 2. SECURITY HELPER FUNCTIONS
-- ============================================================================

create or replace function public.is_active_user()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.is_active = true
  );
$$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.profiles p
    where p.id = auth.uid()
      and p.role = 'admin'
      and p.is_active = true
  );
$$;

-- ============================================================================
-- 3. TRIGGERS (Auto-profile, timestamps, tamper guards)
-- ============================================================================

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

drop trigger if exists trg_profiles_updated_at on public.profiles;
create trigger trg_profiles_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

drop trigger if exists trg_items_updated_at on public.items;
create trigger trg_items_updated_at
  before update on public.items
  for each row execute function public.set_updated_at();

-- Automatically create a profile when a user is added to auth.users.
-- The VERY FIRST user in the system becomes 'admin'; subsequent users default to 'assistant'.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_is_first boolean;
  v_username text;
  v_name text;
  v_role text;
begin
  perform pg_advisory_xact_lock(928374651);
  select not exists (select 1 from public.profiles) into v_is_first;

  v_username := lower(trim(coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    nullif(split_part(coalesce(new.email, ''), '@', 1), ''),
    'user_' || left(new.id::text, 8)
  )));

  v_name := coalesce(
    nullif(trim(new.raw_user_meta_data ->> 'full_name'), ''),
    v_username,
    'مستخدم'
  );

  v_role := case
    when v_is_first then 'admin'
    when (new.raw_user_meta_data ->> 'role') in ('admin', 'assistant') then new.raw_user_meta_data ->> 'role'
    else 'assistant'
  end;

  insert into public.profiles (id, username, full_name, role, is_active)
  values (
    new.id,
    left(v_username, 32),
    left(v_name, 80),
    v_role,
    true
  )
  on conflict (id) do update
    set username = coalesce(excluded.username, public.profiles.username),
        full_name = excluded.full_name,
        role = excluded.role;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- Guard against privilege escalation or disabling the last active admin
create or replace function public.guard_profile_update()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  v_other_admins int;
begin
  -- Allow service_role / postgres SQL editor operations
  if auth.uid() is null then
    return new;
  end if;

  if not public.is_admin() then
    if new.role is distinct from old.role or new.is_active is distinct from old.is_active then
      raise exception 'غير مصرح بتغيير الصلاحيات أو حالة الحساب';
    end if;
  end if;

  -- Never allow removing or disabling the last active admin
  if old.role = 'admin' and old.is_active = true
     and (new.role <> 'admin' or new.is_active = false) then
    select count(*) into v_other_admins
    from public.profiles
    where role = 'admin' and is_active = true and id <> old.id;

    if v_other_admins = 0 then
      raise exception 'لا يمكن تعطيل أو تخفيض صلاحية آخر مدير نشط في النظام';
    end if;
  end if;

  return new;
end;
$$;

drop trigger if exists trg_profiles_guard on public.profiles;
create trigger trg_profiles_guard
  before update on public.profiles
  for each row execute function public.guard_profile_update();

-- Prevent direct tampering with items.current_stock outside atomic RPCs
create or replace function public.guard_item_stock()
returns trigger
language plpgsql
as $$
begin
  if current_setting('app.allow_stock_mutation', true) is distinct from 'true' then
    if tg_op = 'INSERT' then
      new.current_stock := 0;
    elsif tg_op = 'UPDATE' and new.current_stock is distinct from old.current_stock then
      raise exception 'يتم تعديل الرصيد فقط عبر تسجيل حركة وارد أو صادر أو تسوية';
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists trg_items_guard_stock on public.items;
create trigger trg_items_guard_stock
  before insert or update on public.items
  for each row execute function public.guard_item_stock();

-- ============================================================================
-- 4. ROW LEVEL SECURITY (RLS)
-- ============================================================================

alter table public.profiles enable row level security;
alter table public.items enable row level security;
alter table public.transactions enable row level security;

-- PROFILES policies
drop policy if exists "profiles_select_self_or_admin" on public.profiles;
create policy "profiles_select_self_or_admin"
  on public.profiles for select
  to authenticated
  using (id = auth.uid() or public.is_admin());

drop policy if exists "profiles_update_self_or_admin" on public.profiles;
create policy "profiles_update_self_or_admin"
  on public.profiles for update
  to authenticated
  using (id = auth.uid() or public.is_admin())
  with check (id = auth.uid() or public.is_admin());

-- ITEMS policies
drop policy if exists "items_select_active_users" on public.items;
create policy "items_select_active_users"
  on public.items for select
  to authenticated
  using (public.is_active_user());

drop policy if exists "items_insert_admin" on public.items;
create policy "items_insert_admin"
  on public.items for insert
  to authenticated
  with check (public.is_admin());

drop policy if exists "items_update_admin" on public.items;
create policy "items_update_admin"
  on public.items for update
  to authenticated
  using (public.is_admin())
  with check (public.is_admin());

drop policy if exists "items_delete_admin" on public.items;
create policy "items_delete_admin"
  on public.items for delete
  to authenticated
  using (public.is_admin());

-- TRANSACTIONS policies (read-only for clients; all writes via atomic RPCs)
drop policy if exists "transactions_select_active_users" on public.transactions;
create policy "transactions_select_active_users"
  on public.transactions for select
  to authenticated
  using (public.is_active_user());

-- ============================================================================
-- 5. ATOMIC RPC FUNCTIONS
-- ============================================================================

-- Record incoming, outgoing, or adjustment transaction atomically with row lock
create or replace function public.record_transaction(
  p_item_id uuid,
  p_type text,
  p_qty numeric,
  p_party text default '',
  p_reference_no text default '',
  p_note text default '',
  p_occurred_at timestamptz default now(),
  p_adjust_direction smallint default 1
)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
  v_item public.items%rowtype;
  v_direction smallint;
  v_new_stock numeric(14, 3);
  v_tx public.transactions%rowtype;
begin
  if auth.uid() is null then
    raise exception 'يجب تسجيل الدخول أولاً';
  end if;

  select * into v_profile
  from public.profiles
  where id = auth.uid();

  if not found or not v_profile.is_active then
    raise exception 'الحساب غير نشط أو غير مصرح له';
  end if;

  if p_type not in ('in', 'out', 'adjust') then
    raise exception 'نوع الحركة غير صالح';
  end if;

  if p_type in ('in', 'adjust') and v_profile.role <> 'admin' then
    raise exception 'هذه العملية متاحة للمدير فقط';
  end if;

  if p_qty is null or p_qty <= 0 then
    raise exception 'يجب أن تكون الكمية أكبر من صفر';
  end if;

  -- Lock item row to prevent concurrent over-withdrawals
  select * into v_item
  from public.items
  where id = p_item_id and is_archived = false
  for update;

  if not found then
    raise exception 'المادة غير موجودة أو مؤرشفة';
  end if;

  v_direction := case
    when p_type = 'in' then 1
    when p_type = 'out' then -1
    when p_adjust_direction = -1 then -1
    else 1
  end;

  v_new_stock := v_item.current_stock + (p_qty * v_direction);
  if v_new_stock < 0 then
    raise exception 'الكمية المطلوبة أكبر من الرصيد المتوفر (% %)',
      trim(to_char(v_item.current_stock, 'FM999999990.##')), v_item.unit;
  end if;

  perform set_config('app.allow_stock_mutation', 'true', true);

  update public.items
  set current_stock = v_new_stock,
      updated_at = now()
  where id = v_item.id;

  insert into public.transactions (
    item_id,
    type,
    qty,
    direction,
    balance_after,
    occurred_at,
    party,
    reference_no,
    note,
    created_by,
    created_by_name
  ) values (
    v_item.id,
    p_type,
    round(p_qty, 3),
    v_direction,
    v_new_stock,
    coalesce(p_occurred_at, now()),
    left(trim(coalesce(p_party, '')), 120),
    left(trim(coalesce(p_reference_no, '')), 60),
    left(trim(coalesce(p_note, '')), 500),
    v_profile.id,
    v_profile.full_name
  )
  returning * into v_tx;

  return v_tx;
end;
$$;

-- Reverse (undo) a transaction by creating an offsetting adjustment entry (Admin only)
create or replace function public.reverse_transaction(
  p_tx_id uuid,
  p_reason text default 'عكس حركة'
)
returns public.transactions
language plpgsql
security definer
set search_path = public
as $$
declare
  v_profile public.profiles%rowtype;
  v_orig public.transactions%rowtype;
  v_item public.items%rowtype;
  v_rev_dir smallint;
  v_new_stock numeric(14, 3);
  v_tx public.transactions%rowtype;
begin
  if not public.is_admin() then
    raise exception 'عكس الحركات متاح للمدير فقط';
  end if;

  select * into v_profile from public.profiles where id = auth.uid();

  select * into v_orig from public.transactions where id = p_tx_id;
  if not found then
    raise exception 'الحركة غير موجودة';
  end if;

  if exists (select 1 from public.transactions where reversed_tx_id = p_tx_id) then
    raise exception 'تم عكس هذه الحركة مسبقاً';
  end if;

  select * into v_item
  from public.items
  where id = v_orig.item_id
  for update;

  v_rev_dir := -v_orig.direction;
  v_new_stock := v_item.current_stock + (v_orig.qty * v_rev_dir);
  if v_new_stock < 0 then
    raise exception 'لا يمكن عكس هذه الحركة لأن الرصيد سيصبح سالباً';
  end if;

  perform set_config('app.allow_stock_mutation', 'true', true);

  update public.items
  set current_stock = v_new_stock,
      updated_at = now()
  where id = v_item.id;

  insert into public.transactions (
    item_id,
    type,
    qty,
    direction,
    balance_after,
    occurred_at,
    party,
    reference_no,
    note,
    reversed_tx_id,
    created_by,
    created_by_name
  ) values (
    v_orig.item_id,
    'adjust',
    v_orig.qty,
    v_rev_dir,
    v_new_stock,
    now(),
    v_orig.party,
    v_orig.reference_no,
    left('عكس حركة: ' || trim(coalesce(nullif(p_reason, ''), 'تصحيح إدخال')), 500),
    v_orig.id,
    v_profile.id,
    v_profile.full_name
  )
  returning * into v_tx;

  return v_tx;
end;
$$;

-- Accurate period movement report computed in PostgreSQL (low egress, exact opening/closing)
create or replace function public.get_period_report(
  p_from timestamptz,
  p_to timestamptz,
  p_category text default null
)
returns table (
  item_id uuid,
  item_name text,
  category text,
  unit text,
  min_stock numeric,
  open_stock numeric,
  total_in numeric,
  total_out numeric,
  close_stock numeric
)
language sql
stable
security definer
set search_path = public
as $$
  with guard as (
    select 1 where public.is_active_user()
  ),
  agg as (
    select
      t.item_id,
      coalesce(sum(t.qty * t.direction) filter (where t.occurred_at < p_from), 0) as open_stock,
      coalesce(sum(t.qty) filter (where t.occurred_at >= p_from and t.occurred_at <= p_to and t.direction = 1), 0) as total_in,
      coalesce(sum(t.qty) filter (where t.occurred_at >= p_from and t.occurred_at <= p_to and t.direction = -1), 0) as total_out
    from public.transactions t
    group by t.item_id
  )
  select
    i.id as item_id,
    i.name as item_name,
    i.category,
    i.unit,
    i.min_stock,
    coalesce(a.open_stock, 0) as open_stock,
    coalesce(a.total_in, 0) as total_in,
    coalesce(a.total_out, 0) as total_out,
    coalesce(a.open_stock, 0) + coalesce(a.total_in, 0) - coalesce(a.total_out, 0) as close_stock
  from public.items i
  cross join guard
  left join agg a on a.item_id = i.id
  where i.is_archived = false
    and (p_category is null or p_category = '' or i.category = p_category)
    and (
      coalesce(a.total_in, 0) > 0
      or coalesce(a.total_out, 0) > 0
      or abs(coalesce(a.open_stock, 0)) > 0.0001
    )
  order by i.category, i.name;
$$;

-- Seed default starter items (Admin only, only if catalog is empty)
create or replace function public.seed_default_items()
returns integer
language plpgsql
security definer
set search_path = public
as $$
declare
  v_count int;
begin
  if not public.is_admin() then
    raise exception 'متاح للمدير فقط';
  end if;

  select count(*) into v_count from public.items where is_archived = false;
  if v_count > 0 then
    return 0;
  end if;

  insert into public.items (name, category, unit, min_stock, created_by) values
    ('زيت نباتي', 'زيوت ودهون', 'لتر', 20, auth.uid()),
    ('أرز', 'حبوب وبقوليات', 'كغ', 50, auth.uid()),
    ('دقيق', 'دقيق ومخبوزات', 'كغ', 50, auth.uid()),
    ('سكر', 'سكريات ومشروبات', 'كغ', 30, auth.uid()),
    ('عدس', 'حبوب وبقوليات', 'كغ', 20, auth.uid()),
    ('فاصولياء', 'حبوب وبقوليات', 'كغ', 20, auth.uid());

  return 6;
end;
$$;

-- Resolve a username to the internal auth email for sign-in (works for both existing & new users)
create or replace function public.resolve_login_email(p_username text)
returns text
language plpgsql
security definer
set search_path = public
as $$
declare
  v_clean text;
  v_email text;
begin
  v_clean := lower(trim(coalesce(p_username, '')));
  if v_clean = '' then
    return null;
  end if;

  -- 1. Match by profiles.username (case-insensitive)
  select u.email into v_email
  from public.profiles p
  join auth.users u on u.id = p.id
  where lower(trim(p.username)) = v_clean
  limit 1;

  if v_email is not null then
    return v_email;
  end if;

  -- 2. If the user entered a full email directly
  if position('@' in v_clean) > 0 then
    return v_clean;
  end if;

  -- 3. Fallback: match by email prefix in auth.users
  select u.email into v_email
  from auth.users u
  where lower(split_part(coalesce(u.email, ''), '@', 1)) = v_clean
  limit 1;

  return coalesce(v_email, v_clean || '@tamween.local');
end;
$$;

-- Admin: create a new user account using username + password
create or replace function public.admin_create_user(
  p_username text,
  p_password text,
  p_full_name text default '',
  p_role text default 'assistant'
)
returns public.profiles
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_username text;
  v_email text;
  v_full_name text;
  v_user_id uuid;
  v_now timestamptz := now();
  v_profile public.profiles%rowtype;
begin
  if not public.is_admin() then
    raise exception 'إنشاء المستخدمين متاح للمدير فقط';
  end if;

  v_username := lower(trim(coalesce(p_username, '')));
  if v_username !~ '^[a-z0-9._-]{3,32}$' then
    raise exception 'اسم المستخدم يجب أن يكون بين 3 و32 حرفاً (أحرف إنجليزية، أرقام، أو . _ - فقط)';
  end if;

  if p_password is null or char_length(p_password) < 6 then
    raise exception 'يجب أن تتكون كلمة المرور من 6 أحرف على الأقل';
  end if;

  if p_role not in ('admin', 'assistant') then
    raise exception 'الدور المحدد غير صالح';
  end if;

  v_email := v_username || '@tamween.local';
  v_full_name := left(coalesce(nullif(trim(p_full_name), ''), v_username), 80);

  if exists (select 1 from public.profiles where lower(trim(username)) = v_username)
     or exists (select 1 from auth.users where lower(email) = v_email) then
    raise exception 'اسم المستخدم مستخدم مسبقاً';
  end if;

  v_user_id := gen_random_uuid();

  insert into auth.users (
    instance_id,
    id,
    aud,
    role,
    email,
    encrypted_password,
    email_confirmed_at,
    raw_app_meta_data,
    raw_user_meta_data,
    created_at,
    updated_at,
    confirmation_token,
    email_change,
    email_change_token_new,
    recovery_token
  ) values (
    '00000000-0000-0000-0000-000000000000',
    v_user_id,
    'authenticated',
    'authenticated',
    v_email,
    crypt(p_password, gen_salt('bf')),
    v_now,
    jsonb_build_object('provider', 'email', 'providers', array['email']),
    jsonb_build_object('username', v_username, 'full_name', v_full_name, 'role', p_role),
    v_now,
    v_now,
    '',
    '',
    '',
    ''
  );

  insert into auth.identities (
    id,
    user_id,
    provider_id,
    identity_data,
    provider,
    last_sign_in_at,
    created_at,
    updated_at
  ) values (
    gen_random_uuid(),
    v_user_id,
    v_user_id::text,
    jsonb_build_object('sub', v_user_id::text, 'email', v_email, 'email_verified', true, 'phone_verified', false),
    'email',
    v_now,
    v_now,
    v_now
  );

  select * into v_profile from public.profiles where id = v_user_id;
  return v_profile;
end;
$$;

-- Admin: permanently delete a user account (preserves historical transactions)
create or replace function public.admin_delete_user(
  p_user_id uuid
)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_target public.profiles%rowtype;
  v_other_admins int;
begin
  if not public.is_admin() then
    raise exception 'حذف المستخدمين متاح للمدير فقط';
  end if;

  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'لا يمكنك حذف حسابك الحالي';
  end if;

  select * into v_target from public.profiles where id = p_user_id;
  if not found then
    raise exception 'المستخدم غير موجود';
  end if;

  if v_target.role = 'admin' and v_target.is_active = true then
    select count(*) into v_other_admins
    from public.profiles
    where role = 'admin' and is_active = true and id <> p_user_id;

    if v_other_admins = 0 then
      raise exception 'لا يمكن حذف آخر مدير نشط في النظام';
    end if;
  end if;

  delete from auth.users where id = p_user_id;
end;
$$;

-- Restrict RPC execute permissions to authenticated users only
revoke all on function public.record_transaction(uuid, text, numeric, text, text, text, timestamptz, smallint) from public;
grant execute on function public.record_transaction(uuid, text, numeric, text, text, text, timestamptz, smallint) to authenticated;

revoke all on function public.reverse_transaction(uuid, text) from public;
grant execute on function public.reverse_transaction(uuid, text) to authenticated;

revoke all on function public.get_period_report(timestamptz, timestamptz, text) from public;
grant execute on function public.get_period_report(timestamptz, timestamptz, text) to authenticated;

revoke all on function public.seed_default_items() from public;
grant execute on function public.seed_default_items() to authenticated;

revoke all on function public.resolve_login_email(text) from public;
grant execute on function public.resolve_login_email(text) to anon, authenticated;

revoke all on function public.admin_create_user(text, text, text, text) from public;
grant execute on function public.admin_create_user(text, text, text, text) to authenticated;

revoke all on function public.admin_delete_user(uuid) from public;
grant execute on function public.admin_delete_user(uuid) to authenticated;

-- Backfill profiles and usernames for any auth.users created before running this script
do $$
declare
  v_has_admin boolean;
begin
  select exists (select 1 from public.profiles where role = 'admin') into v_has_admin;

  insert into public.profiles (id, username, full_name, role, is_active)
  select
    u.id,
    left(lower(trim(coalesce(nullif(u.raw_user_meta_data ->> 'username', ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'user_' || left(u.id::text, 8)))), 32),
    left(coalesce(nullif(trim(u.raw_user_meta_data ->> 'full_name'), ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'مستخدم'), 80),
    case when (not v_has_admin and row_number() over (order by u.created_at asc) = 1) then 'admin' else 'assistant' end,
    true
  from auth.users u
  where not exists (select 1 from public.profiles p where p.id = u.id)
  on conflict (id) do nothing;

  update public.profiles p
  set username = left(lower(trim(coalesce(nullif(u.raw_user_meta_data ->> 'username', ''), nullif(split_part(coalesce(u.email, ''), '@', 1), ''), 'user_' || left(u.id::text, 8)))), 32)
  from auth.users u
  where p.id = u.id
    and (p.username is null or trim(p.username) = '');
end;
$$;

-- ============================================================================
-- OPTIONAL: Manually promote an existing user to Admin (run separately if needed)
-- update public.profiles set role = 'admin', is_active = true where username = 'admin';
-- ============================================================================
