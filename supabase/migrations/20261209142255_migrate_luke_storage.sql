create extension if not exists pgcrypto with schema extensions;

create schema if not exists private;
revoke all on schema private from public;
grant usage on schema private to anon;

create table if not exists private.luke_config (
  id boolean primary key default true check (id),
  secret_hash text not null,
  created_at timestamptz not null default now()
);
alter table private.luke_config enable row level security;
revoke all on private.luke_config from public, anon, authenticated;

create table if not exists public.luke_orders (
  id text primary key,
  name text not null check (char_length(name) between 2 and 160),
  phone text not null default '',
  numbers smallint[] not null check (cardinality(numbers) between 1 and 20),
  total integer not null check (total > 0),
  status text not null default 'pending' check (status in ('pending', 'approved', 'released')),
  created_at timestamptz not null default now(),
  expires_at timestamptz not null,
  reviewed_at timestamptz,
  receipt_path text,
  receipt_original_name text,
  receipt_mime text,
  receipt_removed_at timestamptz,
  email_status text not null default 'pending' check (email_status in ('pending', 'sent', 'failed', 'not_configured')),
  email_error text
);
create index if not exists luke_orders_created_at_idx on public.luke_orders (created_at desc);
create index if not exists luke_orders_status_expires_idx on public.luke_orders (status, expires_at);
alter table public.luke_orders enable row level security;
revoke all on public.luke_orders from public, anon, authenticated;
grant select, insert, update, delete on public.luke_orders to service_role;

create or replace function private.luke_assert_secret(p_secret text)
returns void
language plpgsql
security definer
set search_path = pg_catalog, private, extensions
as $$
begin
  if p_secret is null or char_length(p_secret) < 32 or not exists (
    select 1
    from private.luke_config
    where id is true
      and secret_hash = encode(extensions.digest(p_secret, 'sha256'), 'hex')
  ) then
    raise exception 'unauthorized' using errcode = '42501';
  end if;
end;
$$;

create or replace function private.luke_request_authorized()
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, private, extensions
as $$
declare
  supplied text;
begin
  supplied := coalesce(current_setting('request.headers', true)::jsonb ->> 'x-luke-backend-key', '');
  return char_length(supplied) >= 32 and exists (
    select 1
    from private.luke_config
    where id is true
      and secret_hash = encode(extensions.digest(supplied, 'sha256'), 'hex')
  );
exception when others then
  return false;
end;
$$;

create or replace function private.luke_numbers(p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare
  result jsonb;
begin
  perform private.luke_assert_secret(p_secret);
  select coalesce(jsonb_object_agg(number::text, state), '{}'::jsonb)
  into result
  from (
    select unnest(numbers) as number,
      case when status = 'approved' then 'sold' else 'reserved' end as state
    from public.luke_orders
    where status = 'approved'
       or (status = 'pending' and expires_at > now())
  ) occupied;
  return result;
end;
$$;

create or replace function private.luke_admin_orders(p_secret text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare
  result jsonb;
begin
  perform private.luke_assert_secret(p_secret);
  select coalesce(jsonb_agg(to_jsonb(item) order by item.created_at desc), '[]'::jsonb)
  into result
  from public.luke_orders item;
  return result;
end;
$$;

create or replace function private.luke_create_order(
  p_secret text,
  p_id text,
  p_name text,
  p_phone text,
  p_numbers smallint[],
  p_total integer,
  p_receipt_path text,
  p_receipt_original_name text,
  p_receipt_mime text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare
  item public.luke_orders;
begin
  perform private.luke_assert_secret(p_secret);
  if p_id is null or btrim(p_id) = '' or p_name is null or char_length(btrim(p_name)) < 2
     or p_numbers is null or cardinality(p_numbers) < 1 or cardinality(p_numbers) > 20
     or exists (select 1 from unnest(p_numbers) n where n < 1 or n > 200)
     or (select count(distinct n) from unnest(p_numbers) n) <> cardinality(p_numbers)
     or p_total <> cardinality(p_numbers) * 10
     or p_receipt_path is null or p_receipt_mime not in ('image/jpeg', 'image/png', 'application/pdf') then
    raise exception 'invalid_order' using errcode = '22023';
  end if;

  perform pg_advisory_xact_lock(hashtextextended('todos-pelo-luke-reservations', 0));
  if exists (
    select 1 from public.luke_orders
    where numbers && p_numbers
      and (status = 'approved' or (status = 'pending' and expires_at > now()))
  ) then
    raise exception 'number_unavailable' using errcode = 'P0001';
  end if;

  insert into public.luke_orders (
    id, name, phone, numbers, total, status, created_at, expires_at,
    receipt_path, receipt_original_name, receipt_mime
  ) values (
    btrim(p_id), btrim(p_name), coalesce(btrim(p_phone), ''), p_numbers, p_total,
    'pending', now(), now() + interval '24 hours',
    p_receipt_path, p_receipt_original_name, p_receipt_mime
  ) returning * into item;
  return to_jsonb(item);
end;
$$;

create or replace function private.luke_update_email(
  p_secret text,
  p_id text,
  p_email_status text,
  p_email_error text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare
  item public.luke_orders;
begin
  perform private.luke_assert_secret(p_secret);
  update public.luke_orders
  set email_status = p_email_status,
      email_error = left(p_email_error, 300)
  where id = p_id
  returning * into item;
  if item.id is null then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  return to_jsonb(item);
end;
$$;

create or replace function private.luke_approve_order(p_secret text, p_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare
  item public.luke_orders;
begin
  perform private.luke_assert_secret(p_secret);
  perform pg_advisory_xact_lock(hashtextextended('todos-pelo-luke-reservations', 0));
  select * into item from public.luke_orders where id = p_id for update;
  if item.id is null then raise exception 'order_not_found' using errcode = 'P0002'; end if;
  if item.status <> 'pending' or item.expires_at <= now() then raise exception 'order_processed' using errcode = 'P0001'; end if;
  if exists (
    select 1 from public.luke_orders
    where id <> p_id and numbers && item.numbers
      and (status = 'approved' or (status = 'pending' and expires_at > now()))
  ) then
    raise exception 'number_unavailable' using errcode = 'P0001';
  end if;
  update public.luke_orders
  set status = 'approved', reviewed_at = now()
  where id = p_id
  returning * into item;
  return to_jsonb(item);
end;
$$;

create or replace function private.luke_release_order(p_secret text, p_id text)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, public, private, extensions
as $$
declare
  item public.luke_orders;
begin
  perform private.luke_assert_secret(p_secret);
  update public.luke_orders
  set status = 'released', reviewed_at = now(), receipt_path = null, receipt_removed_at = now()
  where id = p_id and status in ('pending', 'approved')
  returning * into item;
  if item.id is null then raise exception 'order_not_found_or_processed' using errcode = 'P0002'; end if;
  return to_jsonb(item);
end;
$$;

create or replace function public.luke_numbers(p_secret text)
returns jsonb language sql security invoker
set search_path = pg_catalog, public, private
as $$ select private.luke_numbers(p_secret) $$;

create or replace function public.luke_admin_orders(p_secret text)
returns jsonb language sql security invoker
set search_path = pg_catalog, public, private
as $$ select private.luke_admin_orders(p_secret) $$;

create or replace function public.luke_create_order(
  p_secret text, p_id text, p_name text, p_phone text, p_numbers smallint[], p_total integer,
  p_receipt_path text, p_receipt_original_name text, p_receipt_mime text
)
returns jsonb language sql security invoker
set search_path = pg_catalog, public, private
as $$ select private.luke_create_order(p_secret, p_id, p_name, p_phone, p_numbers, p_total, p_receipt_path, p_receipt_original_name, p_receipt_mime) $$;

create or replace function public.luke_update_email(p_secret text, p_id text, p_email_status text, p_email_error text)
returns jsonb language sql security invoker
set search_path = pg_catalog, public, private
as $$ select private.luke_update_email(p_secret, p_id, p_email_status, p_email_error) $$;

create or replace function public.luke_approve_order(p_secret text, p_id text)
returns jsonb language sql security invoker
set search_path = pg_catalog, public, private
as $$ select private.luke_approve_order(p_secret, p_id) $$;

create or replace function public.luke_release_order(p_secret text, p_id text)
returns jsonb language sql security invoker
set search_path = pg_catalog, public, private
as $$ select private.luke_release_order(p_secret, p_id) $$;

revoke all on all functions in schema private from public;
revoke all on function public.luke_numbers(text) from public;
revoke all on function public.luke_admin_orders(text) from public;
revoke all on function public.luke_create_order(text, text, text, text, smallint[], integer, text, text, text) from public;
revoke all on function public.luke_update_email(text, text, text, text) from public;
revoke all on function public.luke_approve_order(text, text) from public;
revoke all on function public.luke_release_order(text, text) from public;

grant execute on function private.luke_numbers(text) to anon;
grant execute on function private.luke_admin_orders(text) to anon;
grant execute on function private.luke_create_order(text, text, text, text, smallint[], integer, text, text, text) to anon;
grant execute on function private.luke_update_email(text, text, text, text) to anon;
grant execute on function private.luke_approve_order(text, text) to anon;
grant execute on function private.luke_release_order(text, text) to anon;
grant execute on function private.luke_assert_secret(text) to anon;
grant execute on function private.luke_request_authorized() to anon;

grant execute on function public.luke_numbers(text) to anon;
grant execute on function public.luke_admin_orders(text) to anon;
grant execute on function public.luke_create_order(text, text, text, text, smallint[], integer, text, text, text) to anon;
grant execute on function public.luke_update_email(text, text, text, text) to anon;
grant execute on function public.luke_approve_order(text, text) to anon;
grant execute on function public.luke_release_order(text, text) to anon;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('luke-receipts', 'luke-receipts', false, 8388608, array['image/jpeg', 'image/png', 'application/pdf'])
on conflict (id) do update set
  public = excluded.public,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists luke_receipts_insert on storage.objects;
drop policy if exists luke_receipts_select on storage.objects;
drop policy if exists luke_receipts_delete on storage.objects;

create policy luke_receipts_insert on storage.objects
for insert to anon
with check (bucket_id = 'luke-receipts' and (select private.luke_request_authorized()));

create policy luke_receipts_select on storage.objects
for select to anon
using (bucket_id = 'luke-receipts' and (select private.luke_request_authorized()));

create policy luke_receipts_delete on storage.objects
for delete to anon
using (bucket_id = 'luke-receipts' and (select private.luke_request_authorized()));

notify pgrst, 'reload schema';
