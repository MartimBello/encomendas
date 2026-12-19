alter table public.order_revisions
  add column customer_nif text,
  add constraint order_revisions_customer_nif_check
    check (customer_nif is null or customer_nif ~ '^[0-9]{9}$');

create function public.normalize_customer_nif(p_customer_nif text)
returns text
immutable
security definer
set search_path = ''
language plpgsql
as $$
declare
  clean_nif text := nullif(trim(coalesce(p_customer_nif, '')), '');
begin
  if clean_nif is not null and clean_nif !~ '^[0-9]{9}$' then
    raise exception 'O NIF deve ter 9 algarismos.';
  end if;
  return clean_nif;
end;
$$;

alter function public.create_order(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,uuid)
  rename to create_order_without_customer_nif;
alter function public.submit_order_revision(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text)
  rename to submit_order_revision_without_customer_nif;
alter function public.create_seasonal_order(uuid,uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,uuid)
  rename to create_seasonal_order_without_customer_nif;
alter function public.submit_seasonal_order_revision(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text)
  rename to submit_seasonal_order_revision_without_customer_nif;

create function public.create_order(
  p_idempotency_key uuid,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_pickup_store_id uuid,
  p_pickup_at timestamptz,
  p_general_notes text,
  p_items jsonb,
  p_fulfillment_type text,
  p_delivery_address text,
  p_ordering_store_id uuid default null,
  p_customer_nif text default null
)
returns uuid
security definer
set search_path = ''
language plpgsql
as $$
declare
  result_id uuid;
  existing_revision_id uuid;
  clean_nif text;
begin
  clean_nif := public.normalize_customer_nif(p_customer_nif);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text, 0));
  select current_revision_id into existing_revision_id
  from public.orders
  where idempotency_key = p_idempotency_key;

  result_id := public.create_order_without_customer_nif(
    p_idempotency_key,
    p_customer_name,
    p_customer_email,
    p_customer_phone,
    p_pickup_store_id,
    p_pickup_at,
    p_general_notes,
    p_items,
    p_fulfillment_type,
    p_delivery_address,
    p_ordering_store_id
  );

  if existing_revision_id is null then
    update public.order_revisions
    set customer_nif = clean_nif
    where id = (select current_revision_id from public.orders where id = result_id);
  end if;

  return result_id;
end;
$$;

create function public.submit_order_revision(
  p_order_id uuid,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_pickup_store_id uuid,
  p_pickup_at timestamptz,
  p_general_notes text,
  p_items jsonb,
  p_fulfillment_type text,
  p_delivery_address text,
  p_customer_nif text default null
)
returns integer
security definer
set search_path = ''
language plpgsql
as $$
declare
  next_version integer;
  clean_nif text;
begin
  clean_nif := public.normalize_customer_nif(p_customer_nif);
  next_version := public.submit_order_revision_without_customer_nif(
    p_order_id,
    p_customer_name,
    p_customer_email,
    p_customer_phone,
    p_pickup_store_id,
    p_pickup_at,
    p_general_notes,
    p_items,
    p_fulfillment_type,
    p_delivery_address
  );

  update public.order_revisions
  set customer_nif = clean_nif
  where id = (select current_revision_id from public.orders where id = p_order_id);

  return next_version;
end;
$$;

create function public.create_seasonal_order(
  p_idempotency_key uuid,
  p_campaign_id uuid,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_pickup_slot_id uuid,
  p_pickup_at timestamptz,
  p_general_notes text,
  p_items jsonb,
  p_fulfillment_type text,
  p_delivery_address text,
  p_ordering_store_id uuid default null,
  p_customer_nif text default null
)
returns uuid
security definer
set search_path = ''
language plpgsql
as $$
declare
  result_id uuid;
  existing_revision_id uuid;
  clean_nif text;
begin
  clean_nif := public.normalize_customer_nif(p_customer_nif);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended(p_idempotency_key::text, 0));
  select current_revision_id into existing_revision_id
  from public.orders
  where idempotency_key = p_idempotency_key;

  result_id := public.create_seasonal_order_without_customer_nif(
    p_idempotency_key,
    p_campaign_id,
    p_customer_name,
    p_customer_email,
    p_customer_phone,
    p_pickup_slot_id,
    p_pickup_at,
    p_general_notes,
    p_items,
    p_fulfillment_type,
    p_delivery_address,
    p_ordering_store_id
  );

  if existing_revision_id is null then
    update public.order_revisions
    set customer_nif = clean_nif
    where id = (select current_revision_id from public.orders where id = result_id);
  end if;

  return result_id;
end;
$$;

create function public.submit_seasonal_order_revision(
  p_order_id uuid,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_pickup_slot_id uuid,
  p_pickup_at timestamptz,
  p_general_notes text,
  p_items jsonb,
  p_fulfillment_type text,
  p_delivery_address text,
  p_customer_nif text default null
)
returns integer
security definer
set search_path = ''
language plpgsql
as $$
declare
  next_version integer;
  clean_nif text;
begin
  clean_nif := public.normalize_customer_nif(p_customer_nif);
  next_version := public.submit_seasonal_order_revision_without_customer_nif(
    p_order_id,
    p_customer_name,
    p_customer_email,
    p_customer_phone,
    p_pickup_slot_id,
    p_pickup_at,
    p_general_notes,
    p_items,
    p_fulfillment_type,
    p_delivery_address
  );

  update public.order_revisions
  set customer_nif = clean_nif
  where id = (select current_revision_id from public.orders where id = p_order_id);

  return next_version;
end;
$$;

create or replace function public.anonymize_expired_orders()
returns integer security definer set search_path = '' language plpgsql as $$
declare affected integer;
begin
  update public.order_revisions revision set
    customer_name = 'Dados removidos', customer_email = null, customer_phone = null,
    customer_nif = null, delivery_address = null, anonymized_at = now()
  from public.orders orders, public.ordering_settings settings
  where revision.order_id = orders.id and settings.id
    and revision.anonymized_at is null
    and orders.created_at < now() - make_interval(months => settings.retention_months);
  get diagnostics affected = row_count;
  return affected;
end;
$$;

create or replace function public.search_orders(p_query text)
returns table(order_id uuid)
stable
security invoker
set search_path = ''
language sql
as $$
  select orders.id
  from public.orders
  join public.order_revisions revision on revision.id = orders.current_revision_id
  where length(trim(p_query)) > 0
    and (
      extensions.unaccent(orders.order_number) ilike '%' || extensions.unaccent(trim(p_query)) || '%'
      or extensions.unaccent(coalesce(revision.customer_name, '')) ilike '%' || extensions.unaccent(trim(p_query)) || '%'
      or coalesce(revision.customer_nif, '') ilike '%' || trim(p_query) || '%'
    );
$$;

revoke all on function public.normalize_customer_nif(text) from public, anon, authenticated;
revoke all on function public.create_order_without_customer_nif(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,uuid) from public, anon, authenticated;
revoke all on function public.submit_order_revision_without_customer_nif(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text) from public, anon, authenticated;
revoke all on function public.create_seasonal_order_without_customer_nif(uuid,uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,uuid) from public, anon, authenticated;
revoke all on function public.submit_seasonal_order_revision_without_customer_nif(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text) from public, anon, authenticated;
revoke all on function public.create_order(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,uuid,text) from public, anon, authenticated;
revoke all on function public.submit_order_revision(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,text) from public, anon, authenticated;
revoke all on function public.create_seasonal_order(uuid,uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,uuid,text) from public, anon, authenticated;
revoke all on function public.submit_seasonal_order_revision(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,text) from public, anon, authenticated;

grant execute on function public.create_order(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,uuid,text) to authenticated;
grant execute on function public.submit_order_revision(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,text) to authenticated;
grant execute on function public.create_seasonal_order(uuid,uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,uuid,text) to authenticated;
grant execute on function public.submit_seasonal_order_revision(uuid,text,text,text,uuid,timestamptz,text,jsonb,text,text,text) to authenticated;
