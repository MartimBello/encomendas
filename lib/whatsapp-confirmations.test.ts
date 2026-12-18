import { describe, expect, it } from "vitest";
import type { Order } from "@/lib/domain";
import {
  buildWhatsAppTemplateValues,
  normalizeWhatsAppRecipient,
  prepareMetaPositionalWhatsAppTemplate,
  prepareMetaWhatsAppTemplate,
  renderMetaWhatsAppTemplate,
  renderWhatsAppTemplate,
  shouldListWhatsAppConfirmationOrder,
  updateWhatsAppParameterMapping,
  validateWhatsAppTemplate,
  whatsappOrderReference,
} from "@/lib/whatsapp-confirmations";

const order = {
  id: "order-1",
  order_number: "ENC-20261217-00001",
  campaign: { id: "campaign-1", name: "Natal 2026", slug: "natal-2026" },
  pickup_store: { id: "store-1", name: "Boavista", address: "Rua da Loja" },
  ordering_store: { id: "store-2", name: "Foz", address: "Rua da Origem" },
  revision: {
    customer_name: "Maria Silva",
    pickup_at: "2026-12-23T15:30:00.000Z",
    fulfillment_type: "pickup",
    general_notes: "Ligar antes do levantamento",
    items: [{
      product_id: null,
      product_name: "Bolo-rei",
      variation_name: "Grande",
      quantity: 2,
      unit_label: "un.",
      item_note: "Sem fruta",
      estimated_total_cents: 3200,
    }],
  },
} as unknown as Order;

describe("WhatsApp confirmation templates", () => {
  it("renders order fields and formatted item details", () => {
    const values = buildWhatsAppTemplateValues(order);
    const rendered = renderWhatsAppTemplate(
      "Olá {{customer_name}} · {{order_number}}\n{{items}}\n{{observations}}\n{{estimated_total}}",
      values,
    );

    expect(rendered).toContain("Olá Maria Silva · 00001");
    expect(values.items).toBe("• 2 un. — Bolo-rei · Grande");
    expect(values.items).not.toContain("Sem fruta");
    expect(values.observations).toBe("Gerais: Ligar antes do levantamento; • Bolo-rei · Grande: Sem fruta");
    expect(rendered).toContain(values.observations);
    expect(rendered).toContain("32,00 €");
  });

  it("rejects unknown fields and oversized messages", () => {
    expect(validateWhatsAppTemplate("Olá {{unknown_field}}")).toEqual({
      ok: false,
      message: "Campos desconhecidos: {{unknown_field}}.",
    });
    expect(validateWhatsAppTemplate("a".repeat(1025)).ok).toBe(false);
  });

  it("converts semantic fields to Meta positional parameters and previews them", () => {
    const prepared = prepareMetaWhatsAppTemplate(
      "Olá {{customer_name}}, encomenda {{order_number}} para {{customer_name}}.",
    );
    expect(prepared).toMatchObject({
      ok: true,
      providerBody: "Olá {{1}}, encomenda {{2}} para {{1}}.",
      parameterMapping: ["customer_name", "order_number"],
    });
    if (!prepared.ok) throw new Error(prepared.message);

    expect(renderMetaWhatsAppTemplate(
      prepared.providerBody,
      prepared.parameterMapping,
      buildWhatsAppTemplateValues(order),
    )).toBe("Olá Maria Silva, encomenda 00001 para Maria Silva.");
  });

  it("prepares pasted positional templates with examples for every Meta variable", () => {
    const body = "Confirmamos a encomenda {{1}} para {{2}} às {{3}}.\n{{4}}\n{{5}}\n{{6}}\nObservações: {{7}}";
    expect(prepareMetaWhatsAppTemplate(body, [
      "order_number",
      "service_date",
      "service_time",
      "service_location",
      "items",
      "estimated_total",
      "observations",
    ])).toMatchObject({
      ok: true,
      providerBody: body,
      parameterMapping: [
        "order_number",
        "service_date",
        "service_time",
        "service_location",
        "items",
        "estimated_total",
        "observations",
      ],
      sampleValues: [
        "01042",
        "24/12/2026",
        "15:30",
        "Loja de Lisboa",
        "1 × Peru assado, 2 × Bolo-rei",
        "84,50 €",
        "Gerais: tocar à campainha; Bolo-rei: sem fruta cristalizada",
      ],
    });
  });

  it("validates edited positional templates and their order-field mapping", () => {
    expect(prepareMetaPositionalWhatsAppTemplate(
      "Olá {{1}}, encomenda {{2}} atualizada.",
      ["customer_name", "order_number"],
    )).toMatchObject({
      ok: true,
      parameterMapping: ["customer_name", "order_number"],
      sampleValues: ["Maria Silva", "01042"],
    });
    expect(prepareMetaPositionalWhatsAppTemplate(
      "Olá {{2}}.",
      ["customer_name", "order_number"],
    )).toEqual({ ok: false, message: "A variável {{1}} está em falta." });
    expect(prepareMetaPositionalWhatsAppTemplate(
      "Olá {{customer_name}}.",
      ["customer_name"],
    )).toEqual({
      ok: false,
      message: "Ao editar, use apenas variáveis posicionais como {{1}} e {{2}}.",
    });
  });

  it("extends an outdated campaign mapping when a new field is associated", () => {
    expect(updateWhatsAppParameterMapping(
      ["customer_name", "order_number"],
      2,
      "observations",
      3,
    )).toEqual(["customer_name", "order_number", "observations"]);
  });

  it("excludes cancelled orders from WhatsApp confirmation management", () => {
    expect(shouldListWhatsAppConfirmationOrder({ status: "cancelled" })).toBe(false);
    expect(shouldListWhatsAppConfirmationOrder({ status: "accepted" })).toBe(true);
    expect(shouldListWhatsAppConfirmationOrder({ status: "pending" })).toBe(true);
  });

  it("uses only the trailing digits as the WhatsApp order reference", () => {
    expect(whatsappOrderReference("ENC-20261217-00001")).toBe("00001");
    expect(whatsappOrderReference("SAZ-001")).toBe("001");
    expect(whatsappOrderReference("MANUAL")).toBe("MANUAL");
  });
});

describe("WhatsApp recipients", () => {
  it("normalizes Portuguese local and international numbers", () => {
    expect(normalizeWhatsAppRecipient("912 345 678")).toBe("351912345678");
    expect(normalizeWhatsAppRecipient("+351 912 345 678")).toBe("351912345678");
    expect(normalizeWhatsAppRecipient("00351 912 345 678")).toBe("351912345678");
  });

  it("rejects missing and malformed recipients", () => {
    expect(normalizeWhatsAppRecipient(null)).toBeNull();
    expect(normalizeWhatsAppRecipient("123")).toBeNull();
  });
});
