create table public.whatsapp_confirmation_templates (
  campaign_id uuid primary key references public.seasonal_campaigns(id) on delete cascade,
  body text not null check (length(body) between 1 and 4096),
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.whatsapp_confirmation_dispatches (
  id uuid primary key default gen_random_uuid(),
  campaign_id uuid not null references public.seasonal_campaigns(id) on delete cascade,
  order_id uuid not null references public.orders(id) on delete cascade,
  revision_version integer not null check (revision_version > 0),
  recipient text not null check (recipient ~ '^[1-9][0-9]{7,14}$'),
  template_body text not null check (length(template_body) between 1 and 4096),
  rendered_message text not null check (length(rendered_message) between 1 and 4096),
  request_status text not null default 'pending' check (request_status in ('pending', 'accepted', 'failed')),
  provider_message_id text unique,
  error_code text,
  error_message text,
  requested_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  completed_at timestamptz
);

create index whatsapp_confirmation_dispatches_campaign_idx
  on public.whatsapp_confirmation_dispatches(campaign_id, created_at desc);
create index whatsapp_confirmation_dispatches_order_idx
  on public.whatsapp_confirmation_dispatches(order_id, created_at desc);
create index whatsapp_confirmation_dispatches_pending_idx
  on public.whatsapp_confirmation_dispatches(created_at)
  where request_status = 'pending';
create unique index whatsapp_confirmation_dispatches_one_pending_per_order
  on public.whatsapp_confirmation_dispatches(order_id)
  where request_status = 'pending';

create trigger whatsapp_confirmation_templates_touch
before update on public.whatsapp_confirmation_templates
for each row execute function public.touch_updated_at();

alter table public.whatsapp_confirmation_templates enable row level security;
alter table public.whatsapp_confirmation_dispatches enable row level security;

create policy whatsapp_confirmation_templates_admin_all
on public.whatsapp_confirmation_templates
for all to authenticated
using (public.current_profile_role() = 'admin')
with check (public.current_profile_role() = 'admin');

create policy whatsapp_confirmation_dispatches_admin_read
on public.whatsapp_confirmation_dispatches
for select to authenticated
using (public.current_profile_role() = 'admin');

create policy whatsapp_confirmation_dispatches_admin_insert
on public.whatsapp_confirmation_dispatches
for insert to authenticated
with check (public.current_profile_role() = 'admin');

create policy whatsapp_confirmation_dispatches_admin_update
on public.whatsapp_confirmation_dispatches
for update to authenticated
using (public.current_profile_role() = 'admin')
with check (public.current_profile_role() = 'admin');

grant select, insert, update on public.whatsapp_confirmation_templates to authenticated;
grant select, insert, update on public.whatsapp_confirmation_dispatches to authenticated;
