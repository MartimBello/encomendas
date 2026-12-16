create or replace function public.submit_order_revision(
  p_order_id uuid,
  p_customer_name text,
  p_customer_email text,
  p_customer_phone text,
  p_pickup_store_id uuid,
  p_pickup_at timestamptz,
  p_general_notes text,
  p_items jsonb,
  p_fulfillment_type text,
  p_delivery_address text
)
returns integer security definer set search_path = '' language plpgsql as $$
declare
  target public.orders;
  next_version integer;
  revision_id uuid;
begin
  select * into target from public.orders where id = p_order_id for update;
  if target.id is null then raise exception 'Encomenda não encontrada.'; end if;
  if public.current_profile_role() <> 'admin' and not (
    public.current_profile_role() = 'store' and target.ordering_store_id = public.current_profile_location()
  ) then raise exception 'Sem permissão.'; end if;
  if target.status = 'cancelled' then raise exception 'A encomenda está cancelada.'; end if;
  if target.campaign_id is not null then raise exception 'Use a edição própria da campanha sazonal.'; end if;
  perform public.assert_valid_items(p_items);
  perform public.assert_order_details(
    p_customer_name,
    p_customer_email,
    p_customer_phone,
    coalesce(p_pickup_store_id, target.ordering_store_id),
    p_pickup_at,
    p_general_notes
  );
  perform public.assert_fulfillment_details(p_fulfillment_type, p_delivery_address);

  next_version := target.current_version + 1;
  insert into public.order_revisions (
    order_id, version, customer_name, customer_email, customer_phone,
    pickup_store_id, pickup_at, fulfillment_type, delivery_address, general_notes, created_by
  ) values (
    target.id, next_version, trim(p_customer_name), nullif(lower(trim(coalesce(p_customer_email, ''))), ''), nullif(trim(p_customer_phone), ''),
    p_pickup_store_id, p_pickup_at, p_fulfillment_type,
    case when p_fulfillment_type = 'delivery' then trim(p_delivery_address) else null end,
    trim(coalesce(p_general_notes, '')), auth.uid()
  ) returning id into revision_id;
  perform public.insert_revision_items(revision_id, p_items);

  update public.orders set
    current_version = next_version, current_revision_id = revision_id, pickup_store_id = p_pickup_store_id,
    status = 'pending', accepted_by = null, accepted_at = null, rejected_by = null,
    rejected_at = null, rejection_reason = null, updated_at = now()
  where id = target.id;
  insert into public.order_events(order_id, revision_version, event_type, actor_id, metadata)
    values (target.id, next_version, 'revised', auth.uid(), jsonb_build_object('fulfillment_type', p_fulfillment_type));
  insert into public.notification_outbox(order_id, revision_version, channel, kind)
    values (target.id, next_version, 'push', 'revised_order');
  return next_version;
end;
$$;
