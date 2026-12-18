"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireProfile } from "@/lib/auth";
import { getSeasonalExportOrders } from "@/lib/data";
import {
  createWhatsAppMessageTemplate,
  getWhatsAppSendConfiguration,
  sendWhatsAppTemplateMessage,
  updateWhatsAppMessageTemplate,
} from "@/lib/whatsapp-client";
import {
  buildWhatsAppTemplateValues,
  normalizeWhatsAppRecipient,
  prepareMetaPositionalWhatsAppTemplate,
  prepareMetaWhatsAppTemplate,
  renderMetaWhatsAppTemplate,
  validateWhatsAppParameterMapping,
  validateWhatsAppTemplateName,
  whatsappTemplateLanguages,
  whatsappTemplateParameters,
} from "@/lib/whatsapp-confirmations";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { synchronizeWhatsAppMessageTemplates } from "@/lib/whatsapp-template-sync";
import type { ActionResult } from "@/lib/validation";

export type WhatsAppSendActionResult = ActionResult & {
  sent?: number;
  failed?: number;
  trackingFailures?: number;
};

const knownTemplateStatuses = new Set([
  "APPROVED",
  "IN_APPEAL",
  "PENDING",
  "REJECTED",
  "PENDING_DELETION",
  "DELETED",
  "DISABLED",
  "PAUSED",
  "LIMIT_EXCEEDED",
  "ARCHIVED",
]);

const knownTemplateCategories = new Set(["UTILITY", "MARKETING", "AUTHENTICATION"]);
const knownLanguages = new Set<string>(whatsappTemplateLanguages.map((language) => language.code));

export async function syncWhatsAppMessageTemplatesAction(): Promise<ActionResult> {
  const actor = await requireProfile(["admin"]);
  const result = await synchronizeWhatsAppMessageTemplates(actor.id);
  if (!result.ok) return { ok: false, message: result.message };

  revalidatePath("/admin/whatsapp");
  return {
    ok: true,
    message: `${result.templates.length} modelo${result.templates.length === 1 ? "" : "s"} sincronizado${result.templates.length === 1 ? "" : "s"}.`,
  };
}

export async function createWhatsAppMessageTemplateAction(
  name: string,
  language: string,
  body: string,
  parameterMapping: string[] = [],
): Promise<ActionResult> {
  const actor = await requireProfile(["admin"]);
  const validatedName = validateWhatsAppTemplateName(name);
  const prepared = prepareMetaWhatsAppTemplate(body, parameterMapping);
  if (!validatedName.ok) return { ok: false, message: validatedName.message };
  if (!knownLanguages.has(language)) return { ok: false, message: "Idioma do modelo inválido." };
  if (!prepared.ok) return { ok: false, message: prepared.message };

  const metaResult = await createWhatsAppMessageTemplate({
    name: validatedName.name,
    language,
    body: prepared.providerBody,
    sampleValues: prepared.sampleValues,
  });
  if (!metaResult.ok) return { ok: false, message: metaResult.message };

  const supabase = await createClient();
  const category = knownTemplateCategories.has(metaResult.category) ? metaResult.category : "UTILITY";
  const status = knownTemplateStatuses.has(metaResult.status) ? metaResult.status : "PENDING";
  const { error } = await supabase!.from("whatsapp_message_templates").upsert({
    provider_template_id: metaResult.providerTemplateId,
    name: validatedName.name,
    language,
    category,
    status,
    parameter_format: "POSITIONAL",
    body: prepared.providerBody,
    parameter_count: prepared.parameterMapping.length,
    suggested_parameter_mapping: prepared.parameterMapping,
    created_by: actor.id,
    updated_by: actor.id,
    last_synced_at: new Date().toISOString(),
  }, { onConflict: "provider_template_id" });
  if (error) {
    return {
      ok: false,
      message: "O modelo foi submetido à Meta, mas não foi possível guardá-lo localmente. Sincronize os modelos.",
    };
  }

  revalidatePath("/admin/whatsapp");
  return { ok: true, message: "Modelo submetido à Meta para aprovação." };
}

export async function updateWhatsAppMessageTemplateAction(
  messageTemplateId: string,
  body: string,
  parameterMapping: string[],
): Promise<ActionResult> {
  const actor = await requireProfile(["admin"]);
  const parsed = z.object({
    messageTemplateId: z.uuid(),
    body: z.string().max(1024),
    parameterMapping: z.array(z.string()).max(100),
  }).safeParse({ messageTemplateId, body, parameterMapping });
  if (!parsed.success) return { ok: false, message: "Alteração do modelo inválida." };

  const prepared = prepareMetaPositionalWhatsAppTemplate(parsed.data.body, parsed.data.parameterMapping);
  if (!prepared.ok) return { ok: false, message: prepared.message };

  const supabase = await createClient();
  const { data: template, error: templateError } = await supabase!
    .from("whatsapp_message_templates")
    .select("id,provider_template_id,category,status,parameter_format")
    .eq("id", parsed.data.messageTemplateId)
    .maybeSingle();
  if (templateError || !template) return { ok: false, message: "O modelo selecionado já não existe." };
  if (template.parameter_format !== "POSITIONAL") {
    return { ok: false, message: "Este fluxo suporta apenas modelos com parâmetros posicionais." };
  }
  if (template.status === "DELETED" || template.status === "PENDING_DELETION") {
    return { ok: false, message: "Um modelo eliminado ou em eliminação não pode ser editado." };
  }
  if (!knownTemplateCategories.has(template.category)) {
    return { ok: false, message: "A categoria do modelo não é suportada." };
  }

  const metaResult = await updateWhatsAppMessageTemplate({
    providerTemplateId: template.provider_template_id,
    category: template.category as "UTILITY" | "MARKETING" | "AUTHENTICATION",
    body: prepared.body,
    sampleValues: prepared.sampleValues,
  });
  if (!metaResult.ok) return { ok: false, message: metaResult.message };

  const status = knownTemplateStatuses.has(metaResult.status) ? metaResult.status : "PENDING";
  const category = knownTemplateCategories.has(metaResult.category) ? metaResult.category : template.category;
  const { error } = await supabase!
    .from("whatsapp_message_templates")
    .update({
      body: prepared.body,
      parameter_count: prepared.parameterMapping.length,
      suggested_parameter_mapping: prepared.parameterMapping,
      status,
      category,
      quality_score: null,
      rejection_reason: null,
      updated_by: actor.id,
      last_synced_at: new Date().toISOString(),
    })
    .eq("id", template.id);
  if (error) {
    return {
      ok: false,
      message: "O modelo foi atualizado na Meta, mas não foi possível atualizar o registo local. Sincronize os modelos.",
    };
  }

  revalidatePath("/admin/whatsapp");
  return { ok: true, message: "Modelo atualizado e reenviado à Meta para validação." };
}

export async function saveWhatsAppConfirmationTemplateAction(
  campaignId: string,
  messageTemplateId: string,
  parameterMapping: string[],
): Promise<ActionResult> {
  const actor = await requireProfile(["admin"]);
  const parsed = z.object({
    campaignId: z.uuid(),
    messageTemplateId: z.uuid(),
    parameterMapping: z.array(z.string()).max(100),
  }).safeParse({ campaignId, messageTemplateId, parameterMapping });
  if (!parsed.success) return { ok: false, message: "Configuração inválida." };

  const supabase = await createClient();
  const { data: template, error: templateError } = await supabase!
    .from("whatsapp_message_templates")
    .select("id,body,parameter_count,parameter_format")
    .eq("id", parsed.data.messageTemplateId)
    .maybeSingle();
  if (templateError || !template) return { ok: false, message: "O modelo selecionado já não existe." };
  if (template.parameter_format !== "POSITIONAL") {
    return { ok: false, message: "Este fluxo suporta apenas modelos com parâmetros posicionais." };
  }
  const mapping = validateWhatsAppParameterMapping(parsed.data.parameterMapping, template.parameter_count);
  if (!mapping.ok) return { ok: false, message: mapping.message };

  const { error } = await supabase!.from("whatsapp_confirmation_templates").upsert({
    campaign_id: parsed.data.campaignId,
    body: template.body,
    message_template_id: template.id,
    parameter_mapping: mapping.mapping,
    created_by: actor.id,
    updated_by: actor.id,
  }, { onConflict: "campaign_id" });
  if (error) return { ok: false, message: "Não foi possível associar o modelo à campanha." };

  revalidatePath("/admin/whatsapp");
  return { ok: true, message: "Modelo e campos da campanha guardados." };
}

async function inBatches<T>(values: T[], size: number, task: (value: T) => Promise<void>) {
  for (let index = 0; index < values.length; index += size) {
    await Promise.all(values.slice(index, index + size).map(task));
  }
}

export async function sendWhatsAppConfirmationsAction(
  campaignId: string,
  orderIds: string[],
): Promise<WhatsAppSendActionResult> {
  const actor = await requireProfile(["admin"]);
  const parsed = z.object({
    campaignId: z.uuid(),
    orderIds: z.array(z.uuid()).min(1).max(100).refine((ids) => new Set(ids).size === ids.length),
  }).safeParse({ campaignId, orderIds });
  if (!parsed.success) return { ok: false, message: "Escolha entre 1 e 100 encomendas válidas." };

  const configuration = getWhatsAppSendConfiguration();
  if (!configuration.sendingConfigured) {
    return { ok: false, message: "Configure WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID antes de enviar." };
  }
  const admin = createAdminClient();
  if (!admin) return { ok: false, message: "Configure SUPABASE_SERVICE_ROLE_KEY para registar os envios." };

  const supabase = await createClient();
  const [orders, campaignTemplateResult] = await Promise.all([
    getSeasonalExportOrders(parsed.data.campaignId),
    supabase!
      .from("whatsapp_confirmation_templates")
      .select("message_template_id,parameter_mapping")
      .eq("campaign_id", parsed.data.campaignId)
      .maybeSingle(),
  ]);
  if (campaignTemplateResult.error || !campaignTemplateResult.data?.message_template_id) {
    return { ok: false, message: "Associe um modelo aprovado da Meta a esta campanha." };
  }

  const { data: template, error: templateError } = await supabase!
    .from("whatsapp_message_templates")
    .select("id,name,language,status,body,parameter_count,parameter_format")
    .eq("id", campaignTemplateResult.data.message_template_id)
    .maybeSingle();
  if (templateError || !template) return { ok: false, message: "O modelo selecionado já não existe." };
  if (template.status !== "APPROVED") return { ok: false, message: "A Meta ainda não aprovou o modelo selecionado." };
  if (template.parameter_format !== "POSITIONAL") {
    return { ok: false, message: "O modelo selecionado não usa parâmetros posicionais." };
  }
  const mapping = validateWhatsAppParameterMapping(
    campaignTemplateResult.data.parameter_mapping,
    template.parameter_count,
  );
  if (!mapping.ok) return { ok: false, message: mapping.message };

  const selectedIds = new Set(parsed.data.orderIds);
  const selectedOrders = orders.filter((order) => selectedIds.has(order.id));
  if (selectedOrders.length !== selectedIds.size) {
    return { ok: false, message: "Uma ou mais encomendas não pertencem a esta campanha." };
  }

  const staleCutoff = new Date(Date.now() - 5 * 60 * 1000).toISOString();
  const { error: staleError } = await admin
    .from("whatsapp_confirmation_dispatches")
    .update({
      request_status: "failed",
      error_code: "interrupted",
      error_message: "O envio foi interrompido antes de receber uma resposta da Meta.",
      completed_at: new Date().toISOString(),
    })
    .in("order_id", parsed.data.orderIds)
    .eq("request_status", "pending")
    .lt("created_at", staleCutoff);
  if (staleError) return { ok: false, message: "Não foi possível recuperar envios anteriormente interrompidos." };

  const prepared = selectedOrders.map((order) => ({
    order,
    recipient: normalizeWhatsAppRecipient(order.revision?.customer_phone, configuration.defaultCountryCode),
  }));
  let sent = 0;
  let failed = 0;
  let trackingFailures = 0;

  await inBatches(prepared, 4, async ({ order, recipient }) => {
    if (order.status !== "accepted" || !recipient) {
      failed += 1;
      return;
    }

    const values = buildWhatsAppTemplateValues(order);
    const rendered = renderMetaWhatsAppTemplate(template.body, mapping.mapping, values).trim();
    const parameters = whatsappTemplateParameters(mapping.mapping, values);
    const { data: dispatch, error: insertError } = await admin
      .from("whatsapp_confirmation_dispatches")
      .insert({
        campaign_id: parsed.data.campaignId,
        order_id: order.id,
        revision_version: order.current_version,
        recipient,
        message_template_id: template.id,
        template_name: template.name,
        template_language: template.language,
        template_body: template.body,
        rendered_message: rendered,
        requested_by: actor.id,
      })
      .select("id")
      .single();
    if (insertError || !dispatch) {
      failed += 1;
      return;
    }

    const result = await sendWhatsAppTemplateMessage(recipient, {
      name: template.name,
      language: template.language,
      parameters,
    });
    const completedAt = new Date().toISOString();
    if (!result.ok) {
      failed += 1;
      const { error: updateError } = await admin
        .from("whatsapp_confirmation_dispatches")
        .update({
          request_status: "failed",
          error_code: result.code.slice(0, 120),
          error_message: result.message.slice(0, 2000),
          completed_at: completedAt,
        })
        .eq("id", dispatch.id);
      if (updateError) trackingFailures += 1;
      return;
    }

    sent += 1;
    const { error: updateError } = await admin
      .from("whatsapp_confirmation_dispatches")
      .update({
        request_status: "accepted",
        provider_message_id: result.messageId,
        completed_at: completedAt,
      })
      .eq("id", dispatch.id);
    if (updateError) trackingFailures += 1;
  });

  revalidatePath("/admin/whatsapp");
  const parts = [`${sent} enviada${sent === 1 ? "" : "s"}`];
  if (failed) parts.push(`${failed} não enviada${failed === 1 ? "" : "s"}`);
  if (trackingFailures) parts.push(`${trackingFailures} sem atualização do registo`);
  return {
    ok: sent > 0 && failed === 0 && trackingFailures === 0,
    message: parts.join(" · "),
    sent,
    failed,
    trackingFailures,
  };
}
