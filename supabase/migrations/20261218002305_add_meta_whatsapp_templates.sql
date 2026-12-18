create table public.whatsapp_message_templates (
  id uuid primary key default gen_random_uuid(),
  provider_template_id text not null unique,
  name text not null check (name ~ '^[a-z0-9_]+$'),
  language text not null check (language ~ '^[a-z]{2,3}(_[A-Z]{2})?$'),
  category text not null check (category in ('UTILITY', 'MARKETING', 'AUTHENTICATION')),
  status text not null check (status in (
    'APPROVED',
    'IN_APPEAL',
    'PENDING',
    'REJECTED',
    'PENDING_DELETION',
    'DELETED',
    'DISABLED',
    'PAUSED',
    'LIMIT_EXCEEDED',
    'ARCHIVED'
  )),
  parameter_format text not null default 'POSITIONAL' check (parameter_format in ('POSITIONAL', 'NAMED')),
  body text not null check (length(body) between 1 and 1024),
  parameter_count integer not null default 0 check (parameter_count between 0 and 100),
  suggested_parameter_mapping text[] not null default '{}',
  quality_score text,
  rejection_reason text,
  created_by uuid references auth.users(id) on delete set null,
  updated_by uuid references auth.users(id) on delete set null,
  last_synced_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name, language)
);

alter table public.whatsapp_confirmation_templates
  add column message_template_id uuid references public.whatsapp_message_templates(id) on delete restrict,
  add column parameter_mapping text[] not null default '{}';

alter table public.whatsapp_confirmation_dispatches
  add column message_template_id uuid references public.whatsapp_message_templates(id) on delete set null,
  add column template_name text,
  add column template_language text;

create index whatsapp_message_templates_status_idx
  on public.whatsapp_message_templates(status, name, language);

create trigger whatsapp_message_templates_touch
before update on public.whatsapp_message_templates
for each row execute function public.touch_updated_at();

alter table public.whatsapp_message_templates enable row level security;

create policy whatsapp_message_templates_admin_all
on public.whatsapp_message_templates
for all to authenticated
using (public.current_profile_role() = 'admin')
with check (public.current_profile_role() = 'admin');

grant select, insert, update on public.whatsapp_message_templates to authenticated;
