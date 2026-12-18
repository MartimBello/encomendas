import "server-only";

import type { Database } from "@/lib/database.types";
import { getSeasonalExportOrders } from "@/lib/data";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { getWhatsAppSendConfiguration } from "@/lib/whatsapp-client";
import { synchronizeWhatsAppMessageTemplates } from "@/lib/whatsapp-template-sync";
import {
  buildWhatsAppTemplateValues,
  normalizeWhatsAppRecipient,
  shouldListWhatsAppConfirmationOrder,
  validateWhatsAppParameterMapping,
  type WhatsAppTemplateToken,
  type WhatsAppTemplateValues,
} from "@/lib/whatsapp-confirmations";

type Dispatch = Database["public"]["Tables"]["whatsapp_confirmation_dispatches"]["Row"];

export type WhatsAppConfirmationStatus =
  | "not_sent"
  | "pending"
  | "accepted"
  | "sent"
  | "delivered"
  | "read"
  | "played"
  | "failed";

export interface WhatsAppManagedTemplate {
  id: string;
  providerTemplateId: string;
  name: string;
  language: string;
  category: string;
  status: string;
  parameterFormat: string;
  body: string;
  parameterCount: number;
  suggestedParameterMapping: WhatsAppTemplateToken[];
  qualityScore: string | null;
  rejectionReason: string | null;
  lastSyncedAt: string;
}

export interface WhatsAppConfirmationRow {
  orderId: string;
  orderNumber: string;
  orderStatus: string;
  customerName: string;
  customerPhone: string | null;
  recipient: string | null;
  serviceLabel: string;
  templateValues: WhatsAppTemplateValues;
  canSend: boolean;
  ineligibleReason: string | null;
  confirmationStatus: WhatsAppConfirmationStatus;
  lastStatusAt: string | null;
  lastError: string | null;
}

function chunks<T>(values: T[], size = 100) {
  const result: T[][] = [];
  for (let index = 0; index < values.length; index += size) result.push(values.slice(index, index + size));
  return result;
}

export async function getWhatsAppConfirmationDashboard(campaignId: string) {
  const supabase = await createClient();
  if (!supabase) throw new Error("Supabase indisponível.");

  const configuration = getWhatsAppSendConfiguration();
  const [orders, campaignTemplateResult, templatesResult, dispatchResult] = await Promise.all([
    getSeasonalExportOrders(campaignId),
    supabase
      .from("whatsapp_confirmation_templates")
      .select("message_template_id,parameter_mapping")
      .eq("campaign_id", campaignId)
      .maybeSingle(),
    supabase
      .from("whatsapp_message_templates")
      .select("*")
      .order("name")
      .order("language"),
    supabase
      .from("whatsapp_confirmation_dispatches")
      .select("*")
      .eq("campaign_id", campaignId)
      .order("created_at", { ascending: false }),
  ]);
  if (campaignTemplateResult.error) throw campaignTemplateResult.error;
  if (templatesResult.error) throw templatesResult.error;
  if (dispatchResult.error) throw dispatchResult.error;

  let templateRows = templatesResult.data ?? [];
  if (
    configuration.managementConfigured
    && templateRows.some((template) => template.status === "PENDING" || template.status === "IN_APPEAL")
  ) {
    const syncResult = await synchronizeWhatsAppMessageTemplates();
    if (syncResult.ok) {
      const refreshedTemplates = await supabase
        .from("whatsapp_message_templates")
        .select("*")
        .order("name")
        .order("language");
      if (!refreshedTemplates.error) templateRows = refreshedTemplates.data ?? [];
    }
  }

  const templates: WhatsAppManagedTemplate[] = templateRows.map((template) => ({
    id: template.id,
    providerTemplateId: template.provider_template_id,
    name: template.name,
    language: template.language,
    category: template.category,
    status: template.status,
    parameterFormat: template.parameter_format,
    body: template.body,
    parameterCount: template.parameter_count,
    suggestedParameterMapping: template.suggested_parameter_mapping as WhatsAppTemplateToken[],
    qualityScore: template.quality_score,
    rejectionReason: template.rejection_reason,
    lastSyncedAt: template.last_synced_at,
  }));
  const selectedTemplateId = campaignTemplateResult.data?.message_template_id ?? null;
  const selectedTemplate = templates.find((template) => template.id === selectedTemplateId) ?? null;
  const rawMapping = campaignTemplateResult.data?.parameter_mapping
    ?? selectedTemplate?.suggestedParameterMapping
    ?? [];
  const mapping = selectedTemplate
    ? validateWhatsAppParameterMapping(rawMapping, selectedTemplate.parameterCount)
    : { ok: false as const, message: "Selecione um modelo." };
  const templateReady = Boolean(
    selectedTemplate
      && selectedTemplate.status === "APPROVED"
      && selectedTemplate.parameterFormat === "POSITIONAL"
      && mapping.ok,
  );

  const latestDispatches = new Map<string, Dispatch>();
  for (const dispatch of dispatchResult.data ?? []) {
    if (!latestDispatches.has(dispatch.order_id)) latestDispatches.set(dispatch.order_id, dispatch);
  }

  const providerIds = [...latestDispatches.values()]
    .map((dispatch) => dispatch.provider_message_id)
    .filter((id): id is string => Boolean(id));
  const deliveryByMessageId = new Map<string, { status: string; status_timestamp: string }>();
  const admin = createAdminClient();
  if (admin && providerIds.length) {
    const results = await Promise.all(chunks(providerIds).map((providerChunk) => admin
      .from("whatsapp_message_deliveries")
      .select("provider_message_id,status,status_timestamp")
      .in("provider_message_id", providerChunk)));
    for (const result of results) {
      if (result.error) throw result.error;
      for (const delivery of result.data ?? []) deliveryByMessageId.set(delivery.provider_message_id, delivery);
    }
  }

  const rows: WhatsAppConfirmationRow[] = orders.filter(shouldListWhatsAppConfirmationOrder).map((order) => {
    const recipient = normalizeWhatsAppRecipient(order.revision?.customer_phone, configuration.defaultCountryCode);
    const latest = latestDispatches.get(order.id);
    const delivery = latest?.provider_message_id ? deliveryByMessageId.get(latest.provider_message_id) : null;
    const pendingIsStale = latest?.request_status === "pending"
      && new Date(latest.created_at).getTime() < Date.now() - 5 * 60 * 1000;
    const confirmationStatus = (delivery?.status
      ?? (latest?.request_status === "failed" || pendingIsStale ? "failed" : latest?.request_status)
      ?? "not_sent") as WhatsAppConfirmationStatus;
    let ineligibleReason: string | null = null;
    if (!selectedTemplate) ineligibleReason = "Associe um modelo da Meta à campanha.";
    else if (selectedTemplate.status !== "APPROVED") ineligibleReason = "O modelo ainda não foi aprovado pela Meta.";
    else if (selectedTemplate.parameterFormat !== "POSITIONAL") ineligibleReason = "O modelo não usa parâmetros posicionais.";
    else if (!mapping.ok) ineligibleReason = mapping.message;
    else if (order.status !== "accepted") ineligibleReason = "Apenas encomendas aceites podem receber confirmação.";
    else if (!recipient) ineligibleReason = "O telefone não é válido para WhatsApp.";
    else if (latest?.request_status === "pending" && !pendingIsStale) ineligibleReason = "Existe um envio em curso.";

    return {
      orderId: order.id,
      orderNumber: order.order_number,
      orderStatus: order.status,
      customerName: order.revision?.customer_name ?? "Dados anonimizados",
      customerPhone: order.revision?.customer_phone ?? null,
      recipient,
      serviceLabel: order.revision?.fulfillment_type === "delivery"
        ? order.revision.delivery_address ?? "Entrega ao domicílio"
        : order.pickup_store?.name ?? "Loja a confirmar",
      templateValues: buildWhatsAppTemplateValues(order),
      canSend: ineligibleReason === null,
      ineligibleReason,
      confirmationStatus,
      lastStatusAt: delivery?.status_timestamp ?? latest?.completed_at ?? latest?.created_at ?? null,
      lastError: latest?.error_message ?? (pendingIsStale ? "O envio anterior foi interrompido e pode ser repetido." : null),
    };
  });

  return {
    templates,
    selectedTemplateId,
    parameterMapping: mapping.ok ? mapping.mapping : rawMapping,
    templateReady,
    rows,
    sendingConfigured: configuration.sendingConfigured,
    managementConfigured: configuration.managementConfigured,
    storageConfigured: Boolean(admin),
  };
}
