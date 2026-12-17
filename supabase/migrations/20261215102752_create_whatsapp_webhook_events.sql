create table public.whatsapp_webhook_events (
  id uuid primary key default gen_random_uuid(),
  payload_hash text not null unique check (payload_hash ~ '^[0-9a-f]{64}$'),
  waba_ids text[] not null default '{}',
  payload jsonb not null,
  received_at timestamptz not null default now(),
  processed_at timestamptz,
  processing_error text
);

create table public.whatsapp_messages (
  provider_message_id text primary key,
  waba_id text not null,
  phone_number_id text not null,
  display_phone_number text,
  sender_user_id text,
  sender_phone text,
  sender_name text,
  message_type text not null,
  message_text text,
  message_timestamp timestamptz not null,
  payload jsonb not null,
  received_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.whatsapp_message_statuses (
  id bigint generated always as identity primary key,
  event_key text not null unique check (event_key ~ '^[0-9a-f]{64}$'),
  provider_message_id text not null,
  phone_number_id text not null,
  recipient_key text not null,
  recipient_user_id text,
  recipient_phone text,
  recipient_participant_user_id text,
  recipient_participant_phone text,
  status text not null,
  status_timestamp timestamptz not null,
  conversation_id text,
  pricing_category text,
  payload jsonb not null,
  received_at timestamptz not null default now()
);

create table public.whatsapp_message_deliveries (
  provider_message_id text not null,
  recipient_key text not null,
  phone_number_id text not null,
  recipient_user_id text,
  recipient_phone text,
  recipient_participant_user_id text,
  recipient_participant_phone text,
  status text not null,
  status_timestamp timestamptz not null,
  conversation_id text,
  pricing_category text,
  payload jsonb not null,
  updated_at timestamptz not null default now(),
  primary key (provider_message_id, recipient_key)
);

create index whatsapp_messages_sender_user_idx
  on public.whatsapp_messages(sender_user_id, message_timestamp desc)
  where sender_user_id is not null;
create index whatsapp_messages_sender_phone_idx
  on public.whatsapp_messages(sender_phone, message_timestamp desc)
  where sender_phone is not null;
create index whatsapp_message_statuses_message_idx
  on public.whatsapp_message_statuses(provider_message_id, status_timestamp desc);
create index whatsapp_webhook_events_received_idx
  on public.whatsapp_webhook_events(received_at desc);

create trigger whatsapp_messages_touch before update on public.whatsapp_messages
for each row execute function public.touch_updated_at();

create or replace function public.record_whatsapp_message_status(
  p_event_key text,
  p_provider_message_id text,
  p_phone_number_id text,
  p_recipient_key text,
  p_recipient_user_id text,
  p_recipient_phone text,
  p_recipient_participant_user_id text,
  p_recipient_participant_phone text,
  p_status text,
  p_status_timestamp timestamptz,
  p_conversation_id text,
  p_pricing_category text,
  p_payload jsonb
)
returns void
security definer
set search_path = ''
language plpgsql
as $$
begin
  insert into public.whatsapp_message_statuses (
    event_key,
    provider_message_id,
    phone_number_id,
    recipient_key,
    recipient_user_id,
    recipient_phone,
    recipient_participant_user_id,
    recipient_participant_phone,
    status,
    status_timestamp,
    conversation_id,
    pricing_category,
    payload
  ) values (
    p_event_key,
    p_provider_message_id,
    p_phone_number_id,
    p_recipient_key,
    p_recipient_user_id,
    p_recipient_phone,
    p_recipient_participant_user_id,
    p_recipient_participant_phone,
    p_status,
    p_status_timestamp,
    p_conversation_id,
    p_pricing_category,
    p_payload
  ) on conflict (event_key) do nothing;

  insert into public.whatsapp_message_deliveries (
    provider_message_id,
    recipient_key,
    phone_number_id,
    recipient_user_id,
    recipient_phone,
    recipient_participant_user_id,
    recipient_participant_phone,
    status,
    status_timestamp,
    conversation_id,
    pricing_category,
    payload
  ) values (
    p_provider_message_id,
    p_recipient_key,
    p_phone_number_id,
    p_recipient_user_id,
    p_recipient_phone,
    p_recipient_participant_user_id,
    p_recipient_participant_phone,
    p_status,
    p_status_timestamp,
    p_conversation_id,
    p_pricing_category,
    p_payload
  )
  on conflict (provider_message_id, recipient_key) do update
  set
    phone_number_id = excluded.phone_number_id,
    recipient_user_id = excluded.recipient_user_id,
    recipient_phone = excluded.recipient_phone,
    recipient_participant_user_id = excluded.recipient_participant_user_id,
    recipient_participant_phone = excluded.recipient_participant_phone,
    status = excluded.status,
    status_timestamp = excluded.status_timestamp,
    conversation_id = excluded.conversation_id,
    pricing_category = excluded.pricing_category,
    payload = excluded.payload,
    updated_at = now()
  where
    case excluded.status
      when 'failed' then 100
      when 'played' then 4
      when 'read' then 3
      when 'delivered' then 2
      when 'sent' then 1
      else 0
    end > case public.whatsapp_message_deliveries.status
      when 'failed' then 100
      when 'played' then 4
      when 'read' then 3
      when 'delivered' then 2
      when 'sent' then 1
      else 0
    end
    or (
      excluded.status = public.whatsapp_message_deliveries.status
      and excluded.status_timestamp > public.whatsapp_message_deliveries.status_timestamp
    );
end;
$$;

alter table public.whatsapp_webhook_events enable row level security;
alter table public.whatsapp_messages enable row level security;
alter table public.whatsapp_message_statuses enable row level security;
alter table public.whatsapp_message_deliveries enable row level security;

revoke all on public.whatsapp_webhook_events from anon, authenticated;
revoke all on public.whatsapp_messages from anon, authenticated;
revoke all on public.whatsapp_message_statuses from anon, authenticated;
revoke all on public.whatsapp_message_deliveries from anon, authenticated;
revoke all on sequence public.whatsapp_message_statuses_id_seq from anon, authenticated;
grant select, insert, update, delete on public.whatsapp_webhook_events to service_role;
grant select, insert, update, delete on public.whatsapp_messages to service_role;
grant select, insert, update, delete on public.whatsapp_message_statuses to service_role;
grant select, insert, update, delete on public.whatsapp_message_deliveries to service_role;
grant usage, select on sequence public.whatsapp_message_statuses_id_seq to service_role;
revoke all on function public.record_whatsapp_message_status(
  text, text, text, text, text, text, text, text, text, timestamptz, text, text, jsonb
) from public, anon, authenticated;
grant execute on function public.record_whatsapp_message_status(
  text, text, text, text, text, text, text, text, text, timestamptz, text, text, jsonb
) to service_role;
