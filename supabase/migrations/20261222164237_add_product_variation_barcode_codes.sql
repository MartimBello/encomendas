create function public.valid_variation_barcode_codes(p_variations text[], p_codes jsonb)
returns boolean
immutable
language plpgsql
set search_path = ''
as $$
declare
  code record;
begin
  if jsonb_typeof(p_codes) <> 'object' then
    return false;
  end if;

  for code in select key, value from jsonb_each(p_codes)
  loop
    if not code.key = any(p_variations)
      or jsonb_typeof(code.value) <> 'string'
      or (code.value #>> '{}') !~ '^[0-9]{3}$'
    then
      return false;
    end if;
  end loop;

  return true;
end;
$$;

alter table public.products
  add column variation_barcode_codes jsonb not null default '{}'::jsonb,
  add constraint products_variation_barcode_codes_valid
    check (public.valid_variation_barcode_codes(variations, variation_barcode_codes));

alter table public.seasonal_products
  add column variation_barcode_codes jsonb not null default '{}'::jsonb,
  add constraint seasonal_products_variation_barcode_codes_valid
    check (public.valid_variation_barcode_codes(variations, variation_barcode_codes));

create function public.assert_unique_product_barcode_codes()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  codes text[];
begin
  perform pg_catalog.pg_advisory_xact_lock(849205173);

  select coalesce(array_agg(entry.code), array[]::text[])
  into codes
  from (
    select new.barcode_product_code as code
    where new.barcode_product_code is not null
    union all
    select value
    from pg_catalog.jsonb_each_text(new.variation_barcode_codes)
  ) entry;

  if cardinality(codes) <> (select count(distinct entry.code) from unnest(codes) as entry(code)) then
    raise exception 'Este código de etiqueta já está atribuído a outra variação.'
      using errcode = '23505', constraint = 'product_barcode_codes_unique';
  end if;

  if tg_table_name = 'products' then
    if exists (
      select 1
      from public.products product
      where product.id <> new.id
        and (
          product.barcode_product_code = any(codes)
          or exists (
            select 1
            from pg_catalog.jsonb_each_text(product.variation_barcode_codes) variation
            where variation.value = any(codes)
          )
        )
    ) or exists (
      select 1
      from public.seasonal_products product
      where product.barcode_product_code = any(codes)
        or exists (
          select 1
          from pg_catalog.jsonb_each_text(product.variation_barcode_codes) variation
          where variation.value = any(codes)
        )
    ) then
      raise exception 'Este código de etiqueta já está atribuído a outro artigo.'
        using errcode = '23505', constraint = 'product_barcode_codes_unique';
    end if;
  else
    if exists (
      select 1
      from public.seasonal_products product
      where product.id <> new.id
        and (
          product.barcode_product_code = any(codes)
          or exists (
            select 1
            from pg_catalog.jsonb_each_text(product.variation_barcode_codes) variation
            where variation.value = any(codes)
          )
        )
    ) or exists (
      select 1
      from public.products product
      where product.barcode_product_code = any(codes)
        or exists (
          select 1
          from pg_catalog.jsonb_each_text(product.variation_barcode_codes) variation
          where variation.value = any(codes)
        )
    ) then
      raise exception 'Este código de etiqueta já está atribuído a outro artigo.'
        using errcode = '23505', constraint = 'product_barcode_codes_unique';
    end if;
  end if;

  return new;
end;
$$;

create trigger products_unique_barcode_codes
before insert or update of barcode_product_code, variation_barcode_codes, variations on public.products
for each row execute function public.assert_unique_product_barcode_codes();

create trigger seasonal_products_unique_barcode_codes
before insert or update of barcode_product_code, variation_barcode_codes, variations on public.seasonal_products
for each row execute function public.assert_unique_product_barcode_codes();

create or replace function public.snapshot_order_item_barcode_product_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.product_id is not null then
    select coalesce(
      product.variation_barcode_codes ->> new.variation_name,
      product.barcode_product_code
    )
    into new.barcode_product_code
    from public.products product
    where product.id = new.product_id;
  elsif new.seasonal_product_id is not null then
    select coalesce(
      product.variation_barcode_codes ->> new.variation_name,
      product.barcode_product_code
    )
    into new.barcode_product_code
    from public.seasonal_products product
    where product.id = new.seasonal_product_id;
  end if;
  return new;
end;
$$;

revoke all on function public.valid_variation_barcode_codes(text[], jsonb) from public;
revoke all on function public.assert_unique_product_barcode_codes() from public;
grant execute on function public.valid_variation_barcode_codes(text[], jsonb) to authenticated, service_role;
