import { describe, expect, it } from "vitest";
import type { OrderItem } from "@/lib/domain";
import { estimateLineTotalCents, formatVariationBarcodeCodes, getProductBarcodeCode, getProductUnitPriceCents, orderRevenueEstimate } from "@/lib/utils";

describe("revenue estimates", () => {
  it("uses quantity for standard and selection products", () => {
    expect(estimateLineTotalCents({ unit_price_cents: 1299, quantity_mode: "standard" }, 2.5)).toBe(3248);
    expect(estimateLineTotalCents({ unit_price_cents: 450, quantity_mode: "selection" }, 3)).toBe(1350);
  });

  it("uses the sum of individual weights for weighed products", () => {
    expect(estimateLineTotalCents({ unit_price_cents: 2500, quantity_mode: "unit_weight" }, 2, [2.2, 2.8])).toBe(12500);
  });

  it("uses a variation price before the product base price", () => {
    const product = { unit_price_cents: 450, variation_prices: { Grande: 650 }, quantity_mode: "selection" as const };
    expect(getProductUnitPriceCents(product, "Grande")).toBe(650);
    expect(getProductUnitPriceCents(product, "Pequeno")).toBe(450);
    expect(estimateLineTotalCents(product, 2, [], "Grande")).toBe(1300);
  });

  it("uses and formats a variation barcode before the product fallback code", () => {
    const product = {
      barcode_product_code: "100",
      variation_barcode_codes: { Grande: "102", Pequeno: "101" },
      variations: ["Pequeno", "Grande", "Sem código"],
    };
    expect(getProductBarcodeCode(product, "Grande")).toBe("102");
    expect(getProductBarcodeCode(product, "Sem código")).toBe("100");
    expect(formatVariationBarcodeCodes(product)).toBe("Pequeno = 101\nGrande = 102");
  });

  it("keeps missing prices distinguishable and marks mixed orders as partial", () => {
    expect(estimateLineTotalCents({ unit_price_cents: null, quantity_mode: "standard" }, 2)).toBeNull();
    const items = [
      { estimated_total_cents: 2598 },
      { estimated_total_cents: null },
    ] as OrderItem[];
    expect(orderRevenueEstimate(items)).toEqual({ totalCents: 2598, complete: false });
    expect(orderRevenueEstimate([{ estimated_total_cents: null } as OrderItem])).toBeNull();
  });
});
