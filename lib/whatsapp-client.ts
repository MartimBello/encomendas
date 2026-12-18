import "server-only";

import { normalizeWhatsAppTemplateParameter } from "@/lib/whatsapp-confirmations";

type MetaError = {
  code?: number;
  error_subcode?: number;
  message?: string;
  error_data?: { details?: string };
  error_user_title?: string;
  error_user_msg?: string;
};

type MetaMessageResponse = {
  contacts?: { input?: string; wa_id?: string }[];
  messages?: { id?: string }[];
  error?: MetaError;
};

type MetaTemplateComponent = {
  type?: string;
  text?: string;
  [key: string]: unknown;
};

type MetaTemplate = {
  id?: string;
  name?: string;
  language?: string;
  category?: string;
  status?: string;
  parameter_format?: string;
  components?: MetaTemplateComponent[];
  quality_score?: unknown;
  rejected_reason?: string;
};

type MetaTemplateListResponse = {
  data?: MetaTemplate[];
  paging?: { cursors?: { after?: string } };
  error?: MetaError;
};

type MetaTemplateMutationResponse = {
  id?: string;
  status?: string;
  category?: string;
  error?: MetaError;
};

type MetaTemplateReadResponse = MetaTemplate & { error?: MetaError };

export type WhatsAppSendResult =
  | { ok: true; messageId: string; waId: string | null }
  | { ok: false; code: string; message: string };

export type WhatsAppMetaTemplate = {
  providerTemplateId: string;
  name: string;
  language: string;
  category: "UTILITY" | "MARKETING" | "AUTHENTICATION";
  status: string;
  parameterFormat: "POSITIONAL" | "NAMED";
  body: string;
  parameterCount: number;
  qualityScore: string | null;
  rejectionReason: string | null;
};

export type WhatsAppTemplateManagementResult =
  | { ok: true; templates: WhatsAppMetaTemplate[] }
  | { ok: false; code: string; message: string };

export type WhatsAppTemplateCreateResult =
  | { ok: true; providerTemplateId: string; status: string; category: string }
  | { ok: false; code: string; message: string };

export type WhatsAppTemplateUpdateResult =
  | { ok: true; status: string; category: string }
  | { ok: false; code: string; message: string };

export function getWhatsAppSendConfiguration() {
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const businessAccountId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
  const configuredVersion = process.env.WHATSAPP_GRAPH_API_VERSION || "v25.0";
  const apiVersion = /^v\d+\.\d+$/.test(configuredVersion) ? configuredVersion : "v25.0";
  const defaultCountryCode = (process.env.WHATSAPP_DEFAULT_COUNTRY_CODE || "351").replace(/\D/g, "");

  return {
    accessToken,
    phoneNumberId,
    businessAccountId,
    apiVersion,
    defaultCountryCode,
    sendingConfigured: Boolean(accessToken && phoneNumberId),
    managementConfigured: Boolean(accessToken && businessAccountId),
    configured: Boolean(accessToken && phoneNumberId),
  };
}

function metaFailure(error: MetaError | undefined, fallbackCode: number | string, fallbackMessage: string) {
  const detail = error?.error_data?.details ?? error?.error_user_msg ?? error?.message ?? fallbackMessage;
  const message = error?.error_user_title && !detail.includes(error.error_user_title)
    ? `${error.error_user_title}: ${detail}`
    : detail;
  return {
    ok: false as const,
    code: String(error?.error_subcode ?? error?.code ?? fallbackCode),
    message,
  };
}

function networkFailure(error: unknown) {
  return {
    ok: false as const,
    code: error instanceof DOMException && error.name === "TimeoutError" ? "timeout" : "network_error",
    message: error instanceof Error ? error.message : "Não foi possível contactar a API do WhatsApp.",
  };
}

function templateBody(template: MetaTemplate) {
  return template.components?.find((component) => component.type?.toUpperCase() === "BODY")?.text?.trim() ?? "";
}

function templateParameterCount(body: string, format: "POSITIONAL" | "NAMED") {
  if (format === "NAMED") {
    return new Set([...body.matchAll(/{{\s*([a-z][a-z0-9_]*)\s*}}/gi)].map((match) => match[1])).size;
  }
  return Math.max(0, ...[...body.matchAll(/{{\s*(\d+)\s*}}/g)].map((match) => Number(match[1])));
}

function normalizeMetaTemplate(template: MetaTemplate): WhatsAppMetaTemplate | null {
  const body = templateBody(template);
  const category = template.category?.toUpperCase();
  if (!template.id || !template.name || !template.language || !template.status || !body) return null;
  if (category !== "UTILITY" && category !== "MARKETING" && category !== "AUTHENTICATION") return null;
  const parameterFormat = template.parameter_format?.toUpperCase() === "NAMED" ? "NAMED" : "POSITIONAL";
  return {
    providerTemplateId: template.id,
    name: template.name,
    language: template.language,
    category,
    status: template.status.toUpperCase(),
    parameterFormat,
    body,
    parameterCount: templateParameterCount(body, parameterFormat),
    qualityScore: template.quality_score == null
      ? null
      : typeof template.quality_score === "string"
        ? template.quality_score
        : JSON.stringify(template.quality_score),
    rejectionReason: template.rejected_reason ?? null,
  };
}

export async function listWhatsAppMessageTemplates(): Promise<WhatsAppTemplateManagementResult> {
  const configuration = getWhatsAppSendConfiguration();
  if (!configuration.accessToken || !configuration.businessAccountId) {
    return { ok: false, code: "not_configured", message: "A gestão de modelos da Meta não está configurada." };
  }

  const templates: WhatsAppMetaTemplate[] = [];
  let after: string | null = null;
  try {
    for (let page = 0; page < 10; page += 1) {
      const search = new URLSearchParams({
        fields: "id,name,language,category,status,parameter_format,components,quality_score,rejected_reason",
        limit: "100",
      });
      if (after) search.set("after", after);
      const response = await fetch(
        `https://graph.facebook.com/${configuration.apiVersion}/${encodeURIComponent(configuration.businessAccountId)}/message_templates?${search}`,
        {
          headers: { Authorization: `Bearer ${configuration.accessToken}` },
          signal: AbortSignal.timeout(20_000),
          cache: "no-store",
        },
      );
      const payload = await response.json().catch(() => ({})) as MetaTemplateListResponse;
      if (!response.ok) {
        return metaFailure(payload.error, response.status, `A Meta respondeu com o estado HTTP ${response.status}.`);
      }
      for (const template of payload.data ?? []) {
        const normalized = normalizeMetaTemplate(template);
        if (normalized) templates.push(normalized);
      }
      after = payload.paging?.cursors?.after ?? null;
      if (!after) break;
    }
    return { ok: true, templates };
  } catch (error) {
    return networkFailure(error);
  }
}

export async function createWhatsAppMessageTemplate(input: {
  name: string;
  language: string;
  body: string;
  sampleValues: string[];
}): Promise<WhatsAppTemplateCreateResult> {
  const configuration = getWhatsAppSendConfiguration();
  if (!configuration.accessToken || !configuration.businessAccountId) {
    return { ok: false, code: "not_configured", message: "A gestão de modelos da Meta não está configurada." };
  }

  const bodyComponent: Record<string, unknown> = { type: "BODY", text: input.body };
  if (input.sampleValues.length) bodyComponent.example = { body_text: [input.sampleValues] };

  try {
    const response = await fetch(
      `https://graph.facebook.com/${configuration.apiVersion}/${encodeURIComponent(configuration.businessAccountId)}/message_templates`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${configuration.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          name: input.name,
          language: input.language,
          category: "UTILITY",
          allow_category_change: true,
          parameter_format: "POSITIONAL",
          components: [bodyComponent],
        }),
        signal: AbortSignal.timeout(20_000),
      },
    );
    const payload = await response.json().catch(() => ({})) as MetaTemplateMutationResponse;
    if (!response.ok || !payload.id) {
      return metaFailure(payload.error, response.status, `A Meta respondeu com o estado HTTP ${response.status}.`);
    }
    return {
      ok: true,
      providerTemplateId: payload.id,
      status: payload.status?.toUpperCase() ?? "PENDING",
      category: payload.category?.toUpperCase() ?? "UTILITY",
    };
  } catch (error) {
    return networkFailure(error);
  }
}

export async function updateWhatsAppMessageTemplate(input: {
  providerTemplateId: string;
  category: "UTILITY" | "MARKETING" | "AUTHENTICATION";
  body: string;
  sampleValues: string[];
}): Promise<WhatsAppTemplateUpdateResult> {
  const configuration = getWhatsAppSendConfiguration();
  if (!configuration.accessToken) {
    return { ok: false, code: "not_configured", message: "A gestão de modelos da Meta não está configurada." };
  }

  try {
    const templateUrl = `https://graph.facebook.com/${configuration.apiVersion}/${encodeURIComponent(input.providerTemplateId)}`;
    const currentResponse = await fetch(`${templateUrl}?fields=components`, {
      headers: { Authorization: `Bearer ${configuration.accessToken}` },
      signal: AbortSignal.timeout(20_000),
      cache: "no-store",
    });
    const currentPayload = await currentResponse.json().catch(() => ({})) as MetaTemplateReadResponse;
    if (!currentResponse.ok) {
      return metaFailure(
        currentPayload.error,
        currentResponse.status,
        `A Meta respondeu com o estado HTTP ${currentResponse.status}.`,
      );
    }
    const currentComponents = currentPayload.components ?? [];
    if (!currentComponents.some((component) => component.type?.toUpperCase() === "BODY")) {
      return { ok: false, code: "invalid_template", message: "O modelo da Meta não contém um corpo editável." };
    }
    const components = currentComponents.map((component) => {
      if (component.type?.toUpperCase() !== "BODY") return component;
      const updated: MetaTemplateComponent = { ...component, text: input.body };
      if (input.sampleValues.length) updated.example = { body_text: [input.sampleValues] };
      else delete updated.example;
      return updated;
    });

    const response = await fetch(
      templateUrl,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${configuration.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          category: input.category,
          components,
        }),
        signal: AbortSignal.timeout(20_000),
      },
    );
    const payload = await response.json().catch(() => ({})) as MetaTemplateMutationResponse;
    if (!response.ok) {
      return metaFailure(payload.error, response.status, `A Meta respondeu com o estado HTTP ${response.status}.`);
    }
    return {
      ok: true,
      status: payload.status?.toUpperCase() ?? "PENDING",
      category: payload.category?.toUpperCase() ?? input.category,
    };
  } catch (error) {
    return networkFailure(error);
  }
}

export async function sendWhatsAppTemplateMessage(
  recipient: string,
  template: { name: string; language: string; parameters: string[] },
): Promise<WhatsAppSendResult> {
  const configuration = getWhatsAppSendConfiguration();
  if (!configuration.accessToken || !configuration.phoneNumberId) {
    return { ok: false, code: "not_configured", message: "A API do WhatsApp não está configurada." };
  }

  try {
    const response = await fetch(
      `https://graph.facebook.com/${configuration.apiVersion}/${encodeURIComponent(configuration.phoneNumberId)}/messages`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${configuration.accessToken}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: recipient,
          type: "template",
          template: {
            name: template.name,
            language: { code: template.language },
            components: template.parameters.length
              ? [{
                  type: "body",
                  parameters: template.parameters.map((text) => ({
                    type: "text",
                    text: normalizeWhatsAppTemplateParameter(text),
                  })),
                }]
              : undefined,
          },
        }),
        signal: AbortSignal.timeout(20_000),
      },
    );

    const payload = await response.json().catch(() => ({})) as MetaMessageResponse;
    const messageId = payload.messages?.[0]?.id;
    if (response.ok && messageId) {
      return { ok: true, messageId, waId: payload.contacts?.[0]?.wa_id ?? null };
    }
    return metaFailure(payload.error, response.status, `A Meta respondeu com o estado HTTP ${response.status}.`);
  } catch (error) {
    return networkFailure(error);
  }
}
