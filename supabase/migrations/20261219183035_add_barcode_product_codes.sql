alter table public.products
  add column barcode_product_code text
  constraint products_barcode_product_code_format_check
  check (barcode_product_code is null or barcode_product_code ~ '^[0-9]{3}$');

alter table public.seasonal_products
  add column barcode_product_code text
  constraint seasonal_products_barcode_product_code_format_check
  check (barcode_product_code is null or barcode_product_code ~ '^[0-9]{3}$');

alter table public.order_items
  add column barcode_product_code text
  constraint order_items_barcode_product_code_format_check
  check (barcode_product_code is null or barcode_product_code ~ '^[0-9]{3}$');

create unique index products_barcode_product_code_key
  on public.products (barcode_product_code)
  where barcode_product_code is not null;

create unique index seasonal_products_barcode_product_code_key
  on public.seasonal_products (barcode_product_code)
  where barcode_product_code is not null;

update public.order_items item
set barcode_product_code = coalesce(
  (select product.barcode_product_code from public.products product where product.id = item.product_id),
  (select product.barcode_product_code from public.seasonal_products product where product.id = item.seasonal_product_id)
);

create or replace function public.snapshot_order_item_barcode_product_code()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.product_id is not null then
    select product.barcode_product_code
    into new.barcode_product_code
    from public.products product
    where product.id = new.product_id;
  elsif new.seasonal_product_id is not null then
    select product.barcode_product_code
    into new.barcode_product_code
    from public.seasonal_products product
    where product.id = new.seasonal_product_id;
  end if;
  return new;
end;
$$;

create trigger order_items_snapshot_barcode_product_code
before insert on public.order_items
for each row execute function public.snapshot_order_item_barcode_product_code();

revoke all on function public.snapshot_order_item_barcode_product_code() from public;
grant execute on function public.snapshot_order_item_barcode_product_code() to authenticated, service_role;
