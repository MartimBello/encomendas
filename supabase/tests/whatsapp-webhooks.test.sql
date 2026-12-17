begin;
select plan(14);

select has_table('public', 'whatsapp_webhook_events', 'raw WhatsApp webhook deliveries are stored');
select has_table('public', 'whatsapp_messages', 'inbound WhatsApp messages are stored');
select has_table('public', 'whatsapp_message_statuses', 'WhatsApp status history is stored');
select has_table('public', 'whatsapp_message_deliveries', 'current WhatsApp delivery state is stored');
select has_function(
  'public',
  'record_whatsapp_message_status',
  array['text','text','text','text','text','text','text','text','text','timestamp with time zone','text','text','jsonb'],
  'status recording RPC exists'
);

select lives_ok(
  $$ select public.record_whatsapp_message_status(
    repeat('a', 64), 'wamid.test', 'phone-1', 'user:customer-1', 'customer-1', null,
    null, null, 'sent', '2026-12-15 10:00:00+00', 'conversation-1', 'utility', '{"status":"sent"}'::jsonb
  ) $$,
  'a sent status can be recorded'
);
select is(
  (select status from public.whatsapp_message_deliveries where provider_message_id = 'wamid.test'),
  'sent',
  'sent becomes the current delivery state'
);

select public.record_whatsapp_message_status(
  repeat('b', 64), 'wamid.test', 'phone-1', 'user:customer-1', 'customer-1', null,
  null, null, 'delivered', '2026-12-15 10:01:00+00', 'conversation-1', 'utility', '{"status":"delivered"}'::jsonb
);
select is(
  (select status from public.whatsapp_message_deliveries where provider_message_id = 'wamid.test'),
  'delivered',
  'a later progression advances the current delivery state'
);
select is(
  (select count(*)::integer from public.whatsapp_message_statuses where provider_message_id = 'wamid.test'),
  2,
  'status history retains both events'
);

select public.record_whatsapp_message_status(
  repeat('c', 64), 'wamid.test', 'phone-1', 'user:customer-1', 'customer-1', null,
  null, null, 'sent', '2026-12-15 10:02:00+00', 'conversation-1', 'utility', '{"status":"sent"}'::jsonb
);
select is(
  (select status from public.whatsapp_message_deliveries where provider_message_id = 'wamid.test'),
  'delivered',
  'an out-of-order sent event cannot regress a delivered message'
);

select public.record_whatsapp_message_status(
  repeat('d', 64), 'wamid.test', 'phone-1', 'user:customer-1', 'customer-1', null,
  null, null, 'failed', '2026-12-15 10:03:00+00', 'conversation-1', 'utility', '{"status":"failed"}'::jsonb
);
select is(
  (select status from public.whatsapp_message_deliveries where provider_message_id = 'wamid.test'),
  'failed',
  'failed becomes a terminal delivery state'
);

select public.record_whatsapp_message_status(
  repeat('e', 64), 'wamid.test', 'phone-1', 'user:customer-1', 'customer-1', null,
  null, null, 'read', '2026-12-15 10:04:00+00', 'conversation-1', 'utility', '{"status":"read"}'::jsonb
);
select is(
  (select status from public.whatsapp_message_deliveries where provider_message_id = 'wamid.test'),
  'failed',
  'a late non-failure event cannot replace failed'
);

select public.record_whatsapp_message_status(
  repeat('e', 64), 'wamid.test', 'phone-1', 'user:customer-1', 'customer-1', null,
  null, null, 'read', '2026-12-15 10:04:00+00', 'conversation-1', 'utility', '{"status":"read"}'::jsonb
);
select is(
  (select count(*)::integer from public.whatsapp_message_statuses where provider_message_id = 'wamid.test'),
  5,
  'a retried status event is idempotent'
);
select is(
  (select recipient_key from public.whatsapp_message_deliveries where provider_message_id = 'wamid.test'),
  'user:customer-1',
  'current delivery state is tracked per recipient'
);

select * from finish();
rollback;
