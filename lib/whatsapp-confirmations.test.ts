import { describe, expect, it } from "vitest";
import type { Order } from "@/lib/domain";
import {
  buildWhatsAppTemplateValues,
  normalizeWhatsAppRecipient,
  prepareMetaWhatsAppTemplate,
  renderMetaWhatsAppTemplate,
  renderWhatsAppTemplate,
  validateWhatsAppTemplate,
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
      "Olá {{customer_name}} · {{order_number}}\n{{items}}\n{{estimated_total}}",
      values,
    );

    expect(rendered).toContain("Olá Maria Silva · ENC-20261217-00001");
    expect(rendered).toContain("• 2 un. — Bolo-rei · Grande (Sem fruta)");
    expect(rendered).toContain("32,00 €");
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
    )).toBe("Olá Maria Silva, encomenda ENC-20261217-00001 para Maria Silva.");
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
