import { describe, expect, it } from "vitest";
import type { Order, OrderItem, OrderRevision } from "@/lib/domain";
import { ean13CheckDigit, generateOrderLabelsZpl, generateOrdersLabelsZpl, getItemBarcodeValue, itemBarcode, labelOrderReference, LabelGenerationError } from "@/lib/order-labels";

function item(overrides: Partial<OrderItem> = {}): OrderItem {
  return {
    id: crypto.randomUUID(),
    product_id: crypto.randomUUID(),
    product_name: "Vitela assada",
    unit_label: "kg",
    quantity: 1.25,
    barcode_product_code: "123",
    ...overrides,
  };
}

function order(items: OrderItem[]) {
  return {
    order_number: "ENC-20261219-00001",
    revision: { items } as OrderRevision,
  } as Pick<Order, "order_number" | "revision">;
}

describe("order label barcodes", () => {
  it("builds 29 + 00XXX + five-digit gram weight + a valid EAN-13 check digit", () => {
    expect(itemBarcode(item())).toEqual({ data: "290012301250", full: "2900123012509", encodedValue: 1250 });
    expect(ean13CheckDigit("290012301250")).toBe("9");
  });

  it("adds individual weights and converts kilograms to grams", () => {
    const weighted = item({ unit_label: "un.", quantity: 3, unit_weights: [4, 3, 5], unit_weight_label: "kg" });
    expect(getItemBarcodeValue(weighted)).toBe(12_000);
  });

  it("encodes unit quantities with three decimal places", () => {
    const oneUnit = itemBarcode(item({ unit_label: "un.", quantity: 1 }));
    const twoUnits = itemBarcode(item({ unit_label: "un.", quantity: 2 }));
    expect(oneUnit).toEqual({ data: "290012301000", full: `290012301000${ean13CheckDigit("290012301000")}`, encodedValue: 1_000 });
    expect(twoUnits).toEqual({ data: "290012302000", full: `290012302000${ean13CheckDigit("290012302000")}`, encodedValue: 2_000 });
  });

  it("rejects missing product codes and weights above the five-digit limit", () => {
    expect(() => itemBarcode(item({ barcode_product_code: null }))).toThrow(LabelGenerationError);
    expect(() => itemBarcode(item({ quantity: 100, unit_label: "kg" }))).toThrow("limite de 5 algarismos");
  });
});

describe("ZPL order labels", () => {
  it("shows only the trailing order sequence", () => {
    expect(labelOrderReference("ENC-20261219-00170")).toBe("00170");
    expect(labelOrderReference("SAZ-20261219-00421")).toBe("00421");
    expect(labelOrderReference("MANUAL")).toBe("MANUAL");
  });

  it("uses 60 × 140 mm media and places at most three items on each label", () => {
    const items = Array.from({ length: 4 }, (_, index) => item({ product_name: `Artigo ${index + 1}`, barcode_product_code: String(index + 1).padStart(3, "0") }));
    const result = generateOrderLabelsZpl(order(items), 203);
    expect(result.labelCount).toBe(2);
    expect(result.zpl.match(/\^XA/g)).toHaveLength(2);
    expect(result.zpl).toContain("^PW480");
    expect(result.zpl).toContain("^LL1120");
    expect(result.zpl.match(/\^BEN/g)).toHaveLength(4);
    expect(result.zpl).toContain("^A0N,64,58^FD00001^FS");
    expect(result.zpl).toContain("^A0N,40,29");
    expect(result.zpl).toContain("^FDQtd: 1,25 kg^FS");
    expect(result.zpl).toContain("^BY1,2,68");
    expect(result.zpl).toContain("^FO192,240^BEN,68,Y,N");
    expect(result.zpl).not.toContain("ENC-20261219");
  });

  it("keeps the third barcode clear of the bottom edge at every supported resolution", () => {
    const threeItems = order(Array.from({ length: 3 }, (_, index) => item({ barcode_product_code: String(index + 1).padStart(3, "0") })));
    const zpl203 = generateOrderLabelsZpl(threeItems, 203).zpl;
    const zpl300 = generateOrderLabelsZpl(threeItems, 300).zpl;

    expect(zpl203).toContain("^FO192,987^BEN,68,Y,N");
    expect(zpl300).toContain("^FO264,1480^BEN,102,Y,N");
  });

  it("uses 300 dpi by default and strips ZPL control characters from menu text", () => {
    const result = generateOrderLabelsZpl(order([item({ product_name: "Pão ^ especial ~ casa" })]));
    expect(result.zpl).toContain("^PW720");
    expect(result.zpl).toContain("^LL1680");
    expect(result.zpl).not.toContain("Pao ^ especial");
    expect(result.zpl).toContain("Pao especial casa");
  });

  it("packs items from consecutive orders into every available label section", () => {
    const first = order(Array.from({ length: 4 }, (_, index) => item({ barcode_product_code: String(index + 1).padStart(3, "0") })));
    const second = { ...order([item({ barcode_product_code: "005" })]), order_number: "ENC-20261219-00002" };
    const result = generateOrdersLabelsZpl([first, second]);

    expect(result).toMatchObject({ labelCount: 2, orderCount: 2 });
    expect(result.zpl.match(/\^XA/g)).toHaveLength(2);
    expect(result.zpl.match(/\^FD00001\^FS/g)).toHaveLength(4);
    expect(result.zpl.match(/\^FD00002\^FS/g)).toHaveLength(1);
    expect(result.zpl).toContain("^FO36,578^A0N,96,86^FD00002^FS");
  });

  it("identifies the order that prevents a batch from printing", () => {
    const invalid = { ...order([item({ barcode_product_code: null })]), order_number: "ENC-BAD" };
    expect(() => generateOrdersLabelsZpl([invalid])).toThrow("Encomenda ENC-BAD");
  });
});
