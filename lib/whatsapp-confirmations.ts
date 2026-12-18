import type { Order } from "@/lib/domain";
import { formatDate, pickupSlotParts } from "@/lib/dates";
import { formatCurrency, formatItemQuantity, formatProductName, orderRevenueEstimate } from "@/lib/utils";

export const whatsappTemplateFields = [
  { token: "customer_name", label: "Nome do cliente" },
  { token: "order_number", label: "Número da encomenda" },
  { token: "campaign_name", label: "Nome da campanha" },
  { token: "service_date", label: "Data do serviço" },
  { token: "service_time", label: "Hora do serviço" },
  { token: "service_location", label: "Local do serviço" },
  { token: "ordering_store", label: "Loja que registou" },
  { token: "items", label: "Lista de artigos" },
  { token: "observations", label: "Observações" },
  { token: "estimated_total", label: "Total estimado" },
] as const;

export type WhatsAppTemplateToken = (typeof whatsappTemplateFields)[number]["token"];
export type WhatsAppTemplateValues = Record<WhatsAppTemplateToken, string>;

export const whatsappTemplateLanguages = [
  { code: "pt_PT", label: "Português (Portugal)" },
  { code: "pt_BR", label: "Português (Brasil)" },
  { code: "en", label: "English" },
] as const;

export const defaultWhatsAppConfirmationTemplate = `Olá {{customer_name}},

Confirmamos a encomenda {{order_number}} para {{service_date}} às {{service_time}}, em {{service_location}}.

{{items}}

Total estimado: {{estimated_total}}

Obrigado.`;

const tokenPattern = /{{\s*([a-z_]+)\s*}}/g;
const positionalTokenPattern = /{{\s*(\d+)\s*}}/g;
const anyTokenPattern = /{{\s*([^{}]+?)\s*}}/g;
const allowedTokens = new Set<string>(whatsappTemplateFields.map((field) => field.token));

export const whatsappTemplateExampleValues: WhatsAppTemplateValues = {
  customer_name: "Maria Silva",
  order_number: "01042",
  campaign_name: "Natal 2026",
  service_date: "24/12/2026",
  service_time: "15:30",
  service_location: "Loja de Lisboa",
  ordering_store: "Loja de Lisboa",
  items: "1 × Peru assado, 2 × Bolo-rei",
  observations: "Gerais: tocar à campainha; Bolo-rei: sem fruta cristalizada",
  estimated_total: "84,50 €",
};

export function validateWhatsAppTemplate(body: string) {
  const trimmed = body.trim();
  const unknownTokens = [...trimmed.matchAll(anyTokenPattern)]
    .map((match) => match[1].trim())
    .filter((token, index, tokens) => (
      !allowedTokens.has(token)
      && !/^[1-9]\d*$/.test(token)
      && tokens.indexOf(token) === index
    ));

  if (!trimmed) return { ok: false as const, message: "Escreva a mensagem de confirmação." };
  if (trimmed.length > 1024) return { ok: false as const, message: "O corpo do modelo não pode exceder 1024 caracteres." };
  if (unknownTokens.length) {
    return { ok: false as const, message: `Campos desconhecidos: ${unknownTokens.map((token) => `{{${token}}}`).join(", ")}.` };
  }
  return { ok: true as const, body: trimmed };
}

export function validateWhatsAppTemplateName(name: string) {
  const normalized = name.trim().toLowerCase();
  if (!normalized) return { ok: false as const, message: "Defina o nome do modelo." };
  if (!/^[a-z0-9_]+$/.test(normalized)) {
    return { ok: false as const, message: "Use apenas letras minúsculas, números e underscores no nome." };
  }
  return { ok: true as const, name: normalized };
}

export function prepareMetaWhatsAppTemplate(body: string, positionalMapping: string[] = []) {
  const validation = validateWhatsAppTemplate(body);
  if (!validation.ok) return validation;

  const placeholders = [...validation.body.matchAll(anyTokenPattern)].map((match) => match[1].trim());
  const hasPositionalParameters = placeholders.some((placeholder) => /^[1-9]\d*$/.test(placeholder));
  const hasSemanticParameters = placeholders.some((placeholder) => allowedTokens.has(placeholder));
  if (hasPositionalParameters && hasSemanticParameters) {
    return {
      ok: false as const,
      message: "Não misture variáveis posicionais como {{1}} com campos como {{order_number}}.",
    };
  }
  if (hasPositionalParameters) {
    const prepared = prepareMetaPositionalWhatsAppTemplate(validation.body, positionalMapping);
    if (!prepared.ok) return prepared;
    return {
      ...prepared,
      providerBody: prepared.body,
    };
  }

  const parameterMapping: WhatsAppTemplateToken[] = [];
  const providerBody = validation.body.replace(tokenPattern, (match, token: string) => {
    if (!allowedTokens.has(token)) return match;
    let index = parameterMapping.indexOf(token as WhatsAppTemplateToken);
    if (index < 0) {
      parameterMapping.push(token as WhatsAppTemplateToken);
      index = parameterMapping.length - 1;
    }
    return `{{${index + 1}}}`;
  });

  return {
    ok: true as const,
    body: validation.body,
    providerBody,
    parameterMapping,
    sampleValues: parameterMapping.map((token) => whatsappTemplateExampleValues[token]),
  };
}

export function whatsappPositionalParameterCount(body: string) {
  return Math.max(0, ...[...body.matchAll(positionalTokenPattern)].map((match) => Number(match[1])));
}

export function prepareMetaPositionalWhatsAppTemplate(body: string, mapping: string[]) {
  const trimmed = body.trim();
  if (!trimmed) return { ok: false as const, message: "Escreva a mensagem de confirmação." };
  if (trimmed.length > 1024) {
    return { ok: false as const, message: "O corpo do modelo não pode exceder 1024 caracteres." };
  }

  const placeholders = [...trimmed.matchAll(anyTokenPattern)].map((match) => match[1].trim());
  const invalidPlaceholder = placeholders.find((placeholder) => !/^[1-9]\d*$/.test(placeholder));
  if (invalidPlaceholder) {
    return { ok: false as const, message: "Ao editar, use apenas variáveis posicionais como {{1}} e {{2}}." };
  }

  const parameterIndexes = new Set(placeholders.map(Number));
  const parameterCount = whatsappPositionalParameterCount(trimmed);
  if (parameterCount > 100) {
    return { ok: false as const, message: "O modelo não pode ter mais de 100 variáveis." };
  }
  for (let index = 1; index <= parameterCount; index += 1) {
    if (!parameterIndexes.has(index)) {
      return { ok: false as const, message: `A variável {{${index}}} está em falta.` };
    }
  }

  const validatedMapping = validateWhatsAppParameterMapping(mapping, parameterCount);
  if (!validatedMapping.ok) return validatedMapping;
  return {
    ok: true as const,
    body: trimmed,
    parameterMapping: validatedMapping.mapping,
    sampleValues: validatedMapping.mapping.map((token) => whatsappTemplateExampleValues[token]),
  };
}

export function validateWhatsAppParameterMapping(mapping: string[], parameterCount: number) {
  if (mapping.length !== parameterCount) {
    return { ok: false as const, message: `Associe os ${parameterCount} campos do modelo.` };
  }
  const invalid = mapping.find((token) => !allowedTokens.has(token));
  if (invalid) return { ok: false as const, message: `O campo ${invalid} não é válido.` };
  return { ok: true as const, mapping: mapping as WhatsAppTemplateToken[] };
}

export function updateWhatsAppParameterMapping(
  mapping: string[],
  index: number,
  token: WhatsAppTemplateToken,
  parameterCount: number,
) {
  if (index < 0 || index >= parameterCount) return mapping;
  return Array.from(
    { length: parameterCount },
    (_, mappingIndex) => mappingIndex === index ? token : mapping[mappingIndex] ?? "",
  );
}

export function normalizeWhatsAppTemplateParameter(value: string) {
  return value.replace(/\s+/g, " ").trim();
}

export function whatsappOrderReference(orderNumber: string) {
  const normalized = orderNumber.trim();
  return normalized.match(/(\d+)$/)?.[1] ?? normalized;
}

export function whatsappTemplateParameters(mapping: WhatsAppTemplateToken[], values: WhatsAppTemplateValues) {
  return mapping.map((token) => normalizeWhatsAppTemplateParameter(values[token]));
}

export function renderMetaWhatsAppTemplate(
  body: string,
  mapping: WhatsAppTemplateToken[],
  values: WhatsAppTemplateValues,
) {
  return body.replace(positionalTokenPattern, (match, rawIndex: string) => {
    const token = mapping[Number(rawIndex) - 1];
    return token ? normalizeWhatsAppTemplateParameter(values[token]) : match;
  });
}

export function renderWhatsAppTemplate(body: string, values: WhatsAppTemplateValues) {
  return body.replace(tokenPattern, (match, token: string) => (
    allowedTokens.has(token)
      ? normalizeWhatsAppTemplateParameter(values[token as WhatsAppTemplateToken])
      : match
  ));
}

export function buildWhatsAppTemplateValues(order: Order): WhatsAppTemplateValues {
  const revision = order.revision;
  const service = revision ? pickupSlotParts(revision.pickup_at) : { date: "", time: "" };
  const revenue = orderRevenueEstimate(revision?.items);
  const items = (revision?.items ?? []).map((item) => (
    `• ${formatItemQuantity(item)} — ${formatProductName(item.product_name, item.variation_name)}`
  )).join("; ");
  const itemObservations = (revision?.items ?? []).flatMap((item) => {
    const note = item.item_note?.trim();
    return note ? [`• ${formatProductName(item.product_name, item.variation_name)}: ${note}`] : [];
  });
  const generalObservations = revision?.general_notes?.trim();
  const observations = [
    ...(generalObservations ? [`Gerais: ${generalObservations}`] : []),
    ...itemObservations,
  ].map(normalizeWhatsAppTemplateParameter).join("; ");

  return {
    customer_name: revision?.customer_name?.trim() || "Cliente",
    order_number: whatsappOrderReference(order.order_number),
    campaign_name: order.campaign?.name ?? "Campanha sazonal",
    service_date: service.date ? formatDate(`${service.date}T12:00:00Z`) : "Data a confirmar",
    service_time: service.time || "Hora a confirmar",
    service_location: revision?.fulfillment_type === "delivery"
      ? revision.delivery_address?.trim() || "Morada a confirmar"
      : order.pickup_store?.name ?? "Loja a confirmar",
    ordering_store: order.ordering_store?.name ?? "Loja a confirmar",
    items: items || "Artigos a confirmar",
    observations: observations || "Sem observações",
    estimated_total: revenue
      ? `${formatCurrency(revenue.totalCents)}${revenue.complete ? "" : " (estimativa parcial)"}`
      : "A confirmar",
  };
}

export function shouldListWhatsAppConfirmationOrder(order: Pick<Order, "status">) {
  return order.status !== "cancelled";
}

export function normalizeWhatsAppRecipient(phone: string | null | undefined, defaultCountryCode = "351") {
  const raw = phone?.trim();
  if (!raw) return null;

  const hadInternationalPrefix = raw.startsWith("+") || raw.startsWith("00");
  let digits = raw.replace(/\D/g, "");
  if (raw.startsWith("00")) digits = digits.slice(2);

  const countryCode = defaultCountryCode.replace(/\D/g, "");
  if (!hadInternationalPrefix && countryCode && digits.length <= 10 && !digits.startsWith(countryCode)) {
    digits = `${countryCode}${digits}`;
  }

  return /^[1-9][0-9]{7,14}$/.test(digits) ? digits : null;
}
