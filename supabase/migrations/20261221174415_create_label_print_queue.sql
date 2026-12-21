create type public.label_print_status as enum (
  'submitting',
  'submitted',
  'sent_to_client',
  'done',
  'error',
  'expired'
);

create table public.label_print_jobs (
  id uuid primary key default gen_random_uuid(),
  printnode_job_id bigint unique check (printnode_job_id > 0),
  idempotency_key uuid not null unique,
  title text not null check (length(trim(title)) between 1 and 200),
  status public.label_print_status not null default 'submitting',
  order_count integer not null check (order_count between 1 and 100),
  item_count integer not null check (item_count > 0),
  label_count integer not null check (label_count > 0),
  requested_by uuid references auth.users(id) on delete set null,
  requested_by_name text not null default '',
  requested_at timestamptz not null default now(),
  submitted_at timestamptz,
  status_updated_at timestamptz not null default now(),
  completed_at timestamptz,
  printnode_message text,
  error_message text
);

create table public.label_print_job_orders (
  id uuid primary key default gen_random_uuid(),
  print_job_id uuid not null references public.label_print_jobs(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  revision_id uuid references public.order_revisions(id) on delete set null,
  order_number text not null,
  item_count integer not null check (item_count > 0),
  label_count integer not null check (label_count > 0),
  unique (print_job_id, order_id, revision_id)
);

create table public.label_print_job_items (
  id uuid primary key default gen_random_uuid(),
  print_job_id uuid not null references public.label_print_jobs(id) on delete cascade,
  order_id uuid references public.orders(id) on delete set null,
  revision_id uuid references public.order_revisions(id) on delete set null,
  order_item_id uuid references public.order_items(id) on delete set null,
  order_number text not null,
  item_key text not null,
  content_hash text not null check (content_hash ~ '^[0-9a-f]{64}$'),
  product_name text not null,
  variation_name text not null default '',
  quantity_label text not null,
  unique (print_job_id, order_item_id)
);

create index label_print_jobs_requested_at_idx
  on public.label_print_jobs (requested_at desc);
create index label_print_jobs_active_idx
  on public.label_print_jobs (status, requested_at)
  where status in ('submitting', 'submitted', 'sent_to_client');
create index label_print_job_orders_order_idx
  on public.label_print_job_orders (order_id, revision_id);
create index label_print_job_items_lookup_idx
  on public.label_print_job_items (order_id, item_key, content_hash);

alter table public.label_print_jobs enable row level security;
alter table public.label_print_job_orders enable row level security;
alter table public.label_print_job_items enable row level security;

create or replace function public.can_read_label_print_job(target public.label_print_jobs)
returns boolean stable security definer set search_path = '' language sql as $$
  select target.requested_by = auth.uid()
    or public.current_profile_role() in ('admin', 'kitchen')
    or exists (
      select 1
      from public.label_print_job_orders link
      join public.orders orders on orders.id = link.order_id
      where link.print_job_id = target.id
        and public.can_read_order(orders)
    );
$$;

create policy label_print_jobs_read
on public.label_print_jobs for select to authenticated
using (public.can_read_label_print_job(label_print_jobs));

create policy label_print_jobs_insert
on public.label_print_jobs for insert to authenticated
with check (
  requested_by = auth.uid()
  and public.current_profile_role() is not null
);

create policy label_print_jobs_update
on public.label_print_jobs for update to authenticated
using (
  requested_by = auth.uid()
  or public.current_profile_role() in ('admin', 'kitchen')
)
with check (
  requested_by = auth.uid()
  or public.current_profile_role() in ('admin', 'kitchen')
);

create policy label_print_job_orders_read
on public.label_print_job_orders for select to authenticated
using (
  public.current_profile_role() in ('admin', 'kitchen')
  or exists (
    select 1 from public.orders
    where orders.id = label_print_job_orders.order_id
      and public.can_read_order(orders)
  )
);

create policy label_print_job_orders_insert
on public.label_print_job_orders for insert to authenticated
with check (
  exists (
    select 1 from public.label_print_jobs jobs
    where jobs.id = label_print_job_orders.print_job_id
      and jobs.requested_by = auth.uid()
  )
  and exists (
    select 1 from public.orders
    where orders.id = label_print_job_orders.order_id
      and public.can_read_order(orders)
  )
);

create policy label_print_job_items_read
on public.label_print_job_items for select to authenticated
using (
  public.current_profile_role() in ('admin', 'kitchen')
  or exists (
    select 1 from public.orders
    where orders.id = label_print_job_items.order_id
      and public.can_read_order(orders)
  )
);

create policy label_print_job_items_insert
on public.label_print_job_items for insert to authenticated
with check (
  exists (
    select 1 from public.label_print_jobs jobs
    where jobs.id = label_print_job_items.print_job_id
      and jobs.requested_by = auth.uid()
  )
  and exists (
    select 1 from public.orders
    where orders.id = label_print_job_items.order_id
      and public.can_read_order(orders)
  )
);
