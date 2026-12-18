import "server-only";

import { listWhatsAppMessageTemplates } from "@/lib/whatsapp-client";
import { createClient } from "@/lib/supabase/server";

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

export async function synchronizeWhatsAppMessageTemplates(actorId?: string) {
  const result = await listWhatsAppMessageTemplates();
  if (!result.ok) return result;

  const supabase = await createClient();
  if (!supabase) {
    return { ok: false as const, code: "storage_not_configured", message: "Supabase indisponível." };
  }

  const providerIds = new Set(result.templates.map((template) => template.providerTemplateId));
  const { data: existing, error: existingError } = await supabase
    .from("whatsapp_message_templates")
    .select("provider_template_id,suggested_parameter_mapping");
  if (existingError) {
    return { ok: false as const, code: "storage_error", message: "Não foi possível consultar os modelos guardados." };
  }

  const mappings = new Map(
    (existing ?? []).map((template) => [template.provider_template_id, template.suggested_parameter_mapping]),
  );
  const syncedAt = new Date().toISOString();
  const rows = result.templates.map((template) => ({
    provider_template_id: template.providerTemplateId,
    name: template.name,
    language: template.language,
    category: knownTemplateCategories.has(template.category) ? template.category : "UTILITY",
    status: knownTemplateStatuses.has(template.status) ? template.status : "PENDING",
    parameter_format: template.parameterFormat,
    body: template.body,
    parameter_count: template.parameterCount,
    suggested_parameter_mapping: mappings.get(template.providerTemplateId) ?? [],
    quality_score: template.qualityScore,
    rejection_reason: template.rejectionReason,
    ...(actorId ? { updated_by: actorId } : {}),
    last_synced_at: syncedAt,
  }));
  if (rows.length) {
    const { error } = await supabase
      .from("whatsapp_message_templates")
      .upsert(rows, { onConflict: "provider_template_id" });
    if (error) {
      return { ok: false as const, code: "storage_error", message: "A Meta respondeu, mas não foi possível guardar os modelos." };
    }
  }

  const missingProviderIds = (existing ?? [])
    .map((template) => template.provider_template_id)
    .filter((providerTemplateId) => !providerIds.has(providerTemplateId));
  if (missingProviderIds.length) {
    const { error } = await supabase
      .from("whatsapp_message_templates")
      .update({
        status: "DELETED",
        ...(actorId ? { updated_by: actorId } : {}),
        last_synced_at: syncedAt,
      })
      .in("provider_template_id", missingProviderIds);
    if (error) {
      return { ok: false as const, code: "storage_error", message: "A Meta respondeu, mas não foi possível atualizar os modelos removidos." };
    }
  }

  return { ok: true as const, templates: result.templates };
}
