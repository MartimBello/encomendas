"use server";

import { randomUUID } from "node:crypto";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { getOrder, getOrdersForLabels } from "@/lib/data";
import type { Order, Profile } from "@/lib/domain";
import { labelCountForItems } from "@/lib/label-layout";
import { printNodeStateToStatus } from "@/lib/label-print-queue";
import { labelItemContentHash, labelItemKey } from "@/lib/label-print-tracking";
import { nudgeNotificationWorker } from "@/lib/notification-worker";
import { DEFAULT_LABEL_PRINTER_DPI, generateOrdersLabelsZpl, LabelGenerationError } from "@/lib/order-labels";
import { getPrintNodeJobStates, PrintNodeError, submitZplPrintJob } from "@/lib/printnode";
import { createClient } from "@/lib/supabase/server";
import { formatItemQuantity } from "@/lib/utils";
import { databaseError, orderPayloadSchema, seasonalOrderPayloadSchema, type ActionResult, type OrderPayload, type SeasonalOrderPayload } from "@/lib/validation";

export async function createOrderAction(payload: OrderPayload): Promise<ActionResult<{ orderId: string }>> {
  const profile = await requireProfile(["store", "admin"]);
  const parsed = orderPayloadSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, message: "Confirme os campos assinalados.", fields: parsed.error.flatten().fieldErrors as Record<string, string[]> };
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Serviço de dados indisponível." };
  const { data, error } = await supabase.rpc("create_order", {
    p_idempotency_key: parsed.data.idempotency_key,
    p_customer_name: parsed.data.customer_name,
    p_customer_email: parsed.data.customer_email,
    p_customer_phone: parsed.data.customer_phone,
    p_customer_nif: parsed.data.customer_nif,
    p_fulfillment_type: parsed.data.fulfillment_type,
    p_delivery_address: parsed.data.delivery_address,
    p_pickup_store_id: parsed.data.pickup_store_id,
    p_pickup_at: parsed.data.pickup_at,
    p_general_notes: parsed.data.general_notes,
    p_items: parsed.data.items,
    p_ordering_store_id: profile.role === "admin" ? parsed.data.ordering_store_id ?? undefined : undefined,
  });
  if (error) return { ok: false, message: databaseError(error) };
  revalidatePath("/loja/encomendas");
  await nudgeNotificationWorker();
  return { ok: true, data: { orderId: String(data) }, message: "Encomenda enviada à cozinha." };
}

export async function createSeasonalOrderAction(payload: SeasonalOrderPayload): Promise<ActionResult<{ orderId: string }>> {
  const profile = await requireProfile(["store", "admin"]);
  const parsed = seasonalOrderPayloadSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, message: "Confirme os campos e adicione pelo menos um artigo." };
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Serviço de dados indisponível." };
  const { data, error } = await supabase.rpc("create_seasonal_order", {
    p_idempotency_key: parsed.data.idempotency_key,
    p_campaign_id: parsed.data.campaign_id,
    p_customer_name: parsed.data.customer_name,
    p_customer_email: parsed.data.customer_email,
    p_customer_phone: parsed.data.customer_phone,
    p_customer_nif: parsed.data.customer_nif,
    p_fulfillment_type: parsed.data.fulfillment_type,
    p_delivery_address: parsed.data.delivery_address,
    p_pickup_slot_id: parsed.data.pickup_slot_id,
    p_pickup_at: parsed.data.pickup_at,
    p_general_notes: parsed.data.general_notes,
    p_items: parsed.data.items,
    p_ordering_store_id: profile.role === "admin" ? parsed.data.ordering_store_id ?? undefined : undefined,
  });
  if (error) return { ok: false, message: databaseError(error) };
  revalidatePath("/loja/sazonais"); revalidatePath("/cozinha/sazonais");
  await nudgeNotificationWorker();
  return { ok: true, data: { orderId: String(data) }, message: "Encomenda sazonal confirmada." };
}

export async function reviseSeasonalOrderAction(payload: SeasonalOrderPayload): Promise<ActionResult<{ orderId: string }>> {
  await requireProfile(["store", "admin"]);
  const parsed = seasonalOrderPayloadSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.order_id) return { ok: false, message: "Confirme os dados da revisão sazonal." };
  const supabase = await createClient();
  const { error } = await supabase!.rpc("submit_seasonal_order_revision", {
    p_order_id: parsed.data.order_id,
    p_customer_name: parsed.data.customer_name,
    p_customer_email: parsed.data.customer_email,
    p_customer_phone: parsed.data.customer_phone,
    p_customer_nif: parsed.data.customer_nif,
    p_fulfillment_type: parsed.data.fulfillment_type,
    p_delivery_address: parsed.data.delivery_address,
    p_pickup_slot_id: parsed.data.pickup_slot_id,
    p_pickup_at: parsed.data.pickup_at,
    p_general_notes: parsed.data.general_notes,
    p_items: parsed.data.items,
  });
  if (error) return { ok: false, message: databaseError(error) };
  revalidatePath("/loja/encomendas");
  revalidatePath("/loja/sazonais");
  revalidatePath("/cozinha/sazonais");
  revalidatePath(`/loja/encomendas/${parsed.data.order_id}`);
  revalidatePath("/admin/encomendas");
  revalidatePath(`/admin/encomendas/${parsed.data.order_id}`);
  await nudgeNotificationWorker();
  return { ok: true, data: { orderId: parsed.data.order_id }, message: "Encomenda sazonal atualizada e confirmada." };
}

export async function reviseOrderAction(payload: OrderPayload): Promise<ActionResult<{ orderId: string }>> {
  await requireProfile(["store", "admin"]);
  const parsed = orderPayloadSchema.safeParse(payload);
  if (!parsed.success || !parsed.data.order_id) return { ok: false, message: "Confirme os dados da revisão." };
  const supabase = await createClient();
  const { error } = await supabase!.rpc("submit_order_revision", {
    p_order_id: parsed.data.order_id,
    p_customer_name: parsed.data.customer_name,
    p_customer_email: parsed.data.customer_email,
    p_customer_phone: parsed.data.customer_phone,
    p_customer_nif: parsed.data.customer_nif,
    p_fulfillment_type: parsed.data.fulfillment_type,
    p_delivery_address: parsed.data.delivery_address,
    p_pickup_store_id: parsed.data.pickup_store_id,
    p_pickup_at: parsed.data.pickup_at,
    p_general_notes: parsed.data.general_notes,
    p_items: parsed.data.items,
  });
  if (error) return { ok: false, message: databaseError(error) };
  revalidatePath("/loja/encomendas");
  revalidatePath(`/loja/encomendas/${parsed.data.order_id}`);
  revalidatePath("/admin/encomendas");
  revalidatePath(`/admin/encomendas/${parsed.data.order_id}`);
  await nudgeNotificationWorker();
  return { ok: true, data: { orderId: parsed.data.order_id }, message: "Revisão enviada para nova aceitação." };
}

export async function acceptOrderAction(orderId: string, expectedVersion: number): Promise<ActionResult> {
  await requireProfile(["kitchen", "admin"]);
  const supabase = await createClient();
  const { error } = await supabase!.rpc("accept_order", { p_order_id: orderId, p_expected_version: expectedVersion });
  if (error) return { ok: false, message: databaseError(error) };
  revalidatePath("/cozinha");
  revalidatePath("/cozinha/sazonais");
  await nudgeNotificationWorker();
  return { ok: true, message: "Encomenda aceite e confirmação preparada." };
}

export async function rejectOrderAction(orderId: string, expectedVersion: number, reason: string): Promise<ActionResult> {
  await requireProfile(["kitchen", "admin"]);
  const supabase = await createClient();
  const { error } = await supabase!.rpc("reject_order", { p_order_id: orderId, p_expected_version: expectedVersion, p_reason: reason || "Sem disponibilidade" });
  if (error) return { ok: false, message: databaseError(error) };
  revalidatePath("/cozinha");
  revalidatePath("/cozinha/sazonais");
  await nudgeNotificationWorker();
  return { ok: true, message: "Encomenda rejeitada." };
}

export async function cancelOrderAction(orderId: string): Promise<ActionResult> {
  await requireProfile(["store", "admin"]);
  const supabase = await createClient();
  const { error } = await supabase!.rpc("cancel_order", { p_order_id: orderId });
  if (error) return { ok: false, message: databaseError(error) };
  revalidatePath("/loja/encomendas");
  revalidatePath("/loja/sazonais");
  revalidatePath(`/loja/encomendas/${orderId}`);
  await nudgeNotificationWorker();
  return { ok: true, message: "Encomenda cancelada." };
}

export async function acknowledgeCancellationAction(orderId: string): Promise<ActionResult> {
  await requireProfile(["kitchen", "admin"]);
  const supabase = await createClient();
  const { error } = await supabase!.rpc("acknowledge_cancellation", { p_order_id: orderId });
  if (error) return { ok: false, message: databaseError(error) };
  revalidatePath("/cozinha");
  revalidatePath("/cozinha/sazonais");
  return { ok: true, message: "Cancelamento reconhecido." };
}

type LabelPrintResult = { printJobId: number; labelCount: number; orderCount: number; queueJobId: string };

async function submitOrdersLabels(orders: Order[], profile: Profile): Promise<ActionResult<LabelPrintResult>> {
  const rawDpi = process.env.LABEL_PRINTER_DPI?.trim() || String(DEFAULT_LABEL_PRINTER_DPI);
  const { zpl, labelCount, orderCount } = generateOrdersLabelsZpl(orders, Number(rawDpi));
  const itemCount = orders.reduce((total, order) => total + (order.revision?.items?.length ?? 0), 0);
  const title = orderCount === 1 ? `Etiquetas ${orders[0].order_number}` : `Etiquetas de ${orderCount} encomendas`;
  const queueJobId = randomUUID();
  const idempotencyKey = randomUUID();
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Serviço de dados indisponível." };

  const { error: jobError } = await supabase.from("label_print_jobs").insert({
    id: queueJobId,
    idempotency_key: idempotencyKey,
    title,
    status: "submitting",
    order_count: orderCount,
    item_count: itemCount,
    label_count: labelCount,
    requested_by: profile.id,
    requested_by_name: profile.full_name,
  });
  if (jobError) return { ok: false, message: databaseError(jobError, "Não foi possível registar o trabalho na fila de impressão.") };

  const { error: linksError } = await supabase.from("label_print_job_orders").insert(orders.map((order) => ({
    print_job_id: queueJobId,
    order_id: order.id,
    revision_id: order.accepted_revision_id,
    order_number: order.order_number,
    item_count: order.revision?.items?.length ?? 0,
    label_count: labelCountForItems(order.revision?.items?.length ?? 0),
  })));
  if (linksError) {
    const message = databaseError(linksError, "Não foi possível associar as encomendas ao trabalho de impressão.");
    await supabase.from("label_print_jobs").update({ status: "error", error_message: message, completed_at: new Date().toISOString(), status_updated_at: new Date().toISOString() }).eq("id", queueJobId);
    return { ok: false, message };
  }

  const { error: itemsError } = await supabase.from("label_print_job_items").insert(orders.flatMap((order) =>
    (order.revision?.items ?? []).map((item) => ({
      print_job_id: queueJobId,
      order_id: order.id,
      revision_id: order.accepted_revision_id,
      order_item_id: item.id,
      order_number: order.order_number,
      item_key: labelItemKey(item),
      content_hash: labelItemContentHash(order.order_number, item),
      product_name: item.product_name ?? "",
      variation_name: item.variation_name ?? "",
      quantity_label: formatItemQuantity(item),
    })),
  ));
  if (itemsError) {
    const message = databaseError(itemsError, "Não foi possível registar os artigos do trabalho de impressão.");
    const now = new Date().toISOString();
    await supabase.from("label_print_jobs").update({ status: "error", error_message: message, completed_at: now, status_updated_at: now }).eq("id", queueJobId);
    return { ok: false, message };
  }

  try {
    const printJobId = await submitZplPrintJob({ zpl, title, idempotencyKey });
    const now = new Date().toISOString();
    const { error: updateError } = await supabase.from("label_print_jobs").update({
      printnode_job_id: printJobId,
      status: "submitted",
      submitted_at: now,
      status_updated_at: now,
      error_message: null,
    }).eq("id", queueJobId);
    revalidatePath("/admin/sazonais/[campaignId]/relatorios", "page");
    if (updateError) {
      return {
        ok: true,
        data: { printJobId, labelCount, orderCount, queueJobId },
        message: `O PrintNode recebeu o trabalho ${printJobId}, mas o histórico não pôde ser atualizado. Confirme-o no PrintNode.`,
      };
    }
    return {
      ok: true,
      data: { printJobId, labelCount, orderCount, queueJobId },
      message: `${labelCount} etiqueta${labelCount === 1 ? "" : "s"} de ${orderCount} encomenda${orderCount === 1 ? "" : "s"} enviada${labelCount === 1 ? "" : "s"} para a impressora.`,
    };
  } catch (error) {
    const message = error instanceof PrintNodeError ? error.message : "Não foi possível enviar as etiquetas para o PrintNode.";
    const now = new Date().toISOString();
    await supabase.from("label_print_jobs").update({ status: "error", error_message: message, completed_at: now, status_updated_at: now }).eq("id", queueJobId);
    revalidatePath("/admin/sazonais/[campaignId]/relatorios", "page");
    return { ok: false, message };
  }
}

export async function printSeasonalLabelItemsAction(campaignId: string, selectedItems: { orderId: string; itemId: string }[]): Promise<ActionResult<LabelPrintResult>> {
  const profile = await requireProfile(["admin"]);
  const parsedCampaignId = z.uuid().safeParse(campaignId);
  const parsedItems = z.array(z.object({ orderId: z.uuid(), itemId: z.uuid() })).min(1).max(300).safeParse(selectedItems);
  if (!parsedCampaignId.success || !parsedItems.success) return { ok: false, message: "Selecione entre 1 e 300 artigos válidos." };
  const uniqueSelections = [...new Map(parsedItems.data.map((selection) => [`${selection.orderId}:${selection.itemId}`, selection])).values()];
  const orderIds = [...new Set(uniqueSelections.map((selection) => selection.orderId))];
  if (orderIds.length > 100) return { ok: false, message: "Pode imprimir artigos de até 100 encomendas de cada vez." };

  try {
    const orders = await getOrdersForLabels(orderIds);
    if (orders.length !== orderIds.length || orders.some((order) => order.campaign_id !== parsedCampaignId.data || !order.revision || order.status !== "accepted" || order.revision.id !== order.accepted_revision_id)) {
      return { ok: false, message: "Uma ou mais encomendas já não pertencem a esta campanha ou não têm uma versão aceite." };
    }
    let matchedItemCount = 0;
    const selectedOrders = orders.flatMap((order) => {
      if (!order.revision) return [];
      const selectedIds = new Set(uniqueSelections.filter((selection) => selection.orderId === order.id).map((selection) => selection.itemId));
      const items = (order.revision.items ?? []).filter((item) => item.id && selectedIds.has(item.id));
      matchedItemCount += items.length;
      return [{ ...order, revision: { ...order.revision, items } }];
    });
    if (matchedItemCount !== uniqueSelections.length) return { ok: false, message: "Um ou mais artigos foram atualizados. Recarregue o relatório e volte a selecionar." };
    const result = await submitOrdersLabels(selectedOrders, profile);
    revalidatePath(`/admin/sazonais/${parsedCampaignId.data}/relatorios`);
    return result;
  } catch (error) {
    if (error instanceof LabelGenerationError || error instanceof PrintNodeError) return { ok: false, message: error.message };
    return { ok: false, message: "Não foi possível preparar as etiquetas selecionadas." };
  }
}

export async function printOrderLabelsAction(orderId: string): Promise<ActionResult<{ printJobId: number; labelCount: number }>> {
  const profile = await requireProfile(["admin", "store", "kitchen"]);
  const parsed = z.uuid().safeParse(orderId);
  if (!parsed.success) return { ok: false, message: "Encomenda inválida." };

  const result = await getOrder(parsed.data);
  if (!result?.order.revision) return { ok: false, message: "A encomenda não foi encontrada." };
  if (result.order.status !== "accepted" || result.order.revision.id !== result.order.accepted_revision_id) {
    return { ok: false, message: "Só é possível imprimir etiquetas da versão aceite da encomenda." };
  }

  try {
    const printResult = await submitOrdersLabels([result.order], profile);
    if (!printResult.ok) return printResult;
    return { ok: true, data: { printJobId: printResult.data!.printJobId, labelCount: printResult.data!.labelCount }, message: printResult.message };
  } catch (error) {
    if (error instanceof LabelGenerationError || error instanceof PrintNodeError) {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: "Não foi possível preparar as etiquetas." };
  }
}

export async function printOrdersLabelsAction(orderIds: string[]): Promise<ActionResult<{ printJobId: number; labelCount: number; orderCount: number }>> {
  const profile = await requireProfile(["admin", "store", "kitchen"]);
  const uniqueOrderIds = [...new Set(orderIds)];
  const parsed = z.array(z.uuid()).min(1).max(100).safeParse(uniqueOrderIds);
  if (!parsed.success) return { ok: false, message: "Selecione entre 1 e 100 encomendas válidas." };

  try {
    const orders = await getOrdersForLabels(parsed.data);
    if (orders.length !== parsed.data.length) {
      return { ok: false, message: "Uma ou mais encomendas não foram encontradas ou não estão acessíveis." };
    }
    if (orders.some((order) => !order.revision || order.status !== "accepted" || order.revision.id !== order.accepted_revision_id)) {
      return { ok: false, message: "Só é possível imprimir etiquetas das versões aceites das encomendas." };
    }

    const printResult = await submitOrdersLabels(orders, profile);
    if (!printResult.ok) return printResult;
    return { ok: true, data: { printJobId: printResult.data!.printJobId, labelCount: printResult.data!.labelCount, orderCount: printResult.data!.orderCount }, message: printResult.message };
  } catch (error) {
    if (error instanceof LabelGenerationError || error instanceof PrintNodeError) {
      return { ok: false, message: error.message };
    }
    return { ok: false, message: "Não foi possível preparar as etiquetas selecionadas." };
  }
}

export async function refreshLabelPrintQueueAction(campaignId?: string): Promise<ActionResult<{ updatedCount: number }>> {
  const profile = await requireProfile(["admin", "store", "kitchen"]);
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Serviço de dados indisponível." };

  let query = supabase
    .from("label_print_jobs")
    .select("id,printnode_job_id,status,requested_by,requested_at")
    .in("status", ["submitting", "submitted", "sent_to_client"])
    .order("requested_at", { ascending: false })
    .limit(100);
  if (profile.role === "store") query = query.eq("requested_by", profile.id);
  const { data: jobs, error } = await query;
  if (error) return { ok: false, message: databaseError(error, "Não foi possível consultar a fila de impressão.") };

  try {
    const states = await getPrintNodeJobStates((jobs ?? []).flatMap((job) => job.printnode_job_id ? [job.printnode_job_id] : []));
    let updatedCount = 0;
    for (const job of jobs ?? []) {
      const state = job.printnode_job_id ? states.get(job.printnode_job_id) : undefined;
      const mappedStatus = state ? printNodeStateToStatus(state.state) : null;
      const staleSubmission = !job.printnode_job_id && Date.now() - new Date(job.requested_at).getTime() > 2 * 60_000;
      if (!mappedStatus && !staleSubmission) continue;
      const status = staleSubmission ? "error" : mappedStatus!;
      const final = status === "done" || status === "error" || status === "expired";
      const now = new Date().toISOString();
      const message = staleSubmission
        ? "O envio foi interrompido antes de guardar o identificador do PrintNode. Confirme o painel do PrintNode antes de voltar a imprimir."
        : state?.message || null;
      const { error: updateError } = await supabase.from("label_print_jobs").update({
        status,
        status_updated_at: state?.createTimestamp || now,
        completed_at: final ? state?.createTimestamp || now : null,
        printnode_message: state?.message || null,
        error_message: status === "error" || status === "expired" ? message : null,
      }).eq("id", job.id);
      if (!updateError) updatedCount += 1;
    }
    if (campaignId && z.uuid().safeParse(campaignId).success) revalidatePath(`/admin/sazonais/${campaignId}/relatorios`);
    return { ok: true, data: { updatedCount }, message: updatedCount ? `${updatedCount} trabalho${updatedCount === 1 ? "" : "s"} atualizado${updatedCount === 1 ? "" : "s"}.` : "A fila já está atualizada." };
  } catch (refreshError) {
    return { ok: false, message: refreshError instanceof PrintNodeError ? refreshError.message : "Não foi possível atualizar a fila de impressão." };
  }
}

export async function reprintLabelJobAction(queueJobId: string): Promise<ActionResult<LabelPrintResult>> {
  const profile = await requireProfile(["admin", "store", "kitchen"]);
  const parsed = z.uuid().safeParse(queueJobId);
  if (!parsed.success) return { ok: false, message: "Trabalho de impressão inválido." };
  const supabase = await createClient();
  if (!supabase) return { ok: false, message: "Serviço de dados indisponível." };
  const { data: links, error } = await supabase.from("label_print_job_items").select("order_id,item_key").eq("print_job_id", parsed.data);
  if (error) return { ok: false, message: databaseError(error, "Não foi possível consultar as encomendas deste trabalho.") };
  const orderIds = [...new Set((links ?? []).flatMap((link) => link.order_id ? [link.order_id] : []))];
  if (!orderIds.length) return { ok: false, message: "Este trabalho já não tem encomendas disponíveis para reimpressão." };
  try {
    const orders = await getOrdersForLabels(orderIds);
    if (orders.length !== orderIds.length || orders.some((order) => !order.revision || order.status !== "accepted" || order.revision.id !== order.accepted_revision_id)) {
      return { ok: false, message: "Uma ou mais encomendas já não têm uma versão aceite para reimprimir." };
    }
    let matchedItemCount = 0;
    const selectedOrders = orders.flatMap((order) => {
      if (!order.revision) return [];
      const itemKeys = new Set((links ?? []).filter((link) => link.order_id === order.id).map((link) => link.item_key));
      const items = (order.revision.items ?? []).filter((item) => itemKeys.has(labelItemKey(item)));
      matchedItemCount += items.length;
      return items.length ? [{ ...order, revision: { ...order.revision, items } }] : [];
    });
    if (matchedItemCount !== (links ?? []).length) return { ok: false, message: "Um ou mais artigos deste trabalho já não existem na versão aceite." };
    return await submitOrdersLabels(selectedOrders, profile);
  } catch (reprintError) {
    if (reprintError instanceof LabelGenerationError || reprintError instanceof PrintNodeError) return { ok: false, message: reprintError.message };
    return { ok: false, message: "Não foi possível preparar a reimpressão." };
  }
}

export async function savePushSubscriptionAction(subscription: { endpoint: string; keys: { p256dh: string; auth: string } }): Promise<ActionResult> {
  const profile = await requireProfile(["kitchen", "admin"]);
  const supabase = await createClient();
  const { error } = await supabase!.from("push_subscriptions").upsert({ user_id: profile.id, endpoint: subscription.endpoint, p256dh: subscription.keys.p256dh, auth_key: subscription.keys.auth, user_agent: "browser", last_seen_at: new Date().toISOString() }, { onConflict: "endpoint" });
  return error ? { ok: false, message: databaseError(error) } : { ok: true, message: "Notificações ativadas." };
}
