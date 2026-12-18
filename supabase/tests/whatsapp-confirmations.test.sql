begin;
select plan(17);

select has_table('public', 'whatsapp_confirmation_templates', 'campaign WhatsApp templates exist');
select has_table('public', 'whatsapp_confirmation_dispatches', 'WhatsApp confirmation dispatches exist');
select has_table('public', 'whatsapp_message_templates', 'Meta WhatsApp templates exist');
select has_column('public', 'whatsapp_confirmation_templates', 'body', 'templates store their message body');
select has_column('public', 'whatsapp_confirmation_templates', 'message_template_id', 'campaigns select a Meta template');
select has_column('public', 'whatsapp_confirmation_templates', 'parameter_mapping', 'campaigns map Meta parameters to order fields');
select has_column('public', 'whatsapp_confirmation_dispatches', 'rendered_message', 'dispatches snapshot the rendered message');
select has_column('public', 'whatsapp_confirmation_dispatches', 'provider_message_id', 'dispatches retain the Meta message ID');
select has_column('public', 'whatsapp_confirmation_dispatches', 'template_name', 'dispatches retain the Meta template name');
select has_column('public', 'whatsapp_confirmation_dispatches', 'request_status', 'dispatches track request state');
select has_column('public', 'whatsapp_confirmation_dispatches', 'revision_version', 'dispatches identify the order revision');
select has_column('public', 'whatsapp_message_templates', 'provider_template_id', 'Meta template IDs are retained');
select has_column('public', 'whatsapp_message_templates', 'status', 'Meta template approval state is retained');
select has_column('public', 'whatsapp_message_templates', 'suggested_parameter_mapping', 'created templates retain their suggested mapping');
select policies_are(
  'public',
  'whatsapp_message_templates',
  array['whatsapp_message_templates_admin_all'],
  'only admins manage Meta message templates'
);
select policies_are(
  'public',
  'whatsapp_confirmation_templates',
  array['whatsapp_confirmation_templates_admin_all'],
  'only admins manage campaign message templates'
);
select policies_are(
  'public',
  'whatsapp_confirmation_dispatches',
  array[
    'whatsapp_confirmation_dispatches_admin_insert',
    'whatsapp_confirmation_dispatches_admin_read',
    'whatsapp_confirmation_dispatches_admin_update'
  ],
  'only admins read and record confirmation dispatches'
);

select * from finish();
rollback;
