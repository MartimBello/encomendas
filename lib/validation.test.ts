import { describe, expect, it } from "vitest";
import { orderPayloadSchema, settingsSchema } from "@/lib/validation";

const validOrder = {
  idempotency_key: "550e8400-e29b-41d4-a716-446655440000",
  customer_name: "Maria Silva",
  customer_email: "maria@example.pt",
  customer_phone: "912345678",
  customer_nif: "123456789",
  pickup_store_id: "10000000-0000-0000-0000-000000000002",
  pickup_at: "2026-12-10T10:00:00.000Z",
  fulfillment_type: "pickup",
  delivery_address: "",
  general_notes: "",
  items: [{ product_id: "30000000-0000-0000-0000-000000000001", quantity: 2, note: "" }],
};

describe("order validation", () => {
  it("accepts the complete order contract", () => expect(orderPayloadSchema.safeParse(validOrder).success).toBe(true));
  it("keeps the selected product variation", () => expect(orderPayloadSchema.parse({ ...validOrder, items: [{ ...validOrder.items[0], variation: "Com recheio" }] }).items[0].variation).toBe("Com recheio"));
  it("keeps individual unit weights", () => expect(orderPayloadSchema.parse({ ...validOrder, items: [{ ...validOrder.items[0], quantity: 3, unit_weights: [4, 3, 5] }] }).items[0].unit_weights).toEqual([4, 3, 5]));
  it("rejects non-positive unit weights", () => expect(orderPayloadSchema.safeParse({ ...validOrder, items: [{ ...validOrder.items[0], unit_weights: [0] }] }).success).toBe(false));
  it("accepts an empty customer email", () => expect(orderPayloadSchema.safeParse({ ...validOrder, customer_email: "" }).success).toBe(true));
  it("rejects an invalid customer email", () => expect(orderPayloadSchema.safeParse({ ...validOrder, customer_email: "bad" }).success).toBe(false));
  it("accepts an empty customer NIF", () => expect(orderPayloadSchema.safeParse({ ...validOrder, customer_nif: "" }).success).toBe(true));
  it("accepts a 9-digit customer NIF", () => expect(orderPayloadSchema.safeParse({ ...validOrder, customer_nif: "501964843" }).success).toBe(true));
  it("rejects a malformed customer NIF", () => expect(orderPayloadSchema.safeParse({ ...validOrder, customer_nif: "123ABC" }).success).toBe(false));
  it("requires at least one item", () => expect(orderPayloadSchema.safeParse({ ...validOrder, items: [] }).success).toBe(false));
  it("rejects non-positive quantities", () => expect(orderPayloadSchema.safeParse({ ...validOrder, items: [{ ...validOrder.items[0], quantity: 0 }] }).success).toBe(false));
  it("requires an address for home delivery", () => expect(orderPayloadSchema.safeParse({ ...validOrder, fulfillment_type: "delivery", delivery_address: "" }).success).toBe(false));
  it("accepts home delivery without a pickup store", () => expect(orderPayloadSchema.safeParse({ ...validOrder, fulfillment_type: "delivery", delivery_address: "Rua das Flores, 10, Porto", pickup_store_id: null }).success).toBe(true));
  it("requires a pickup store for store pickup", () => expect(orderPayloadSchema.safeParse({ ...validOrder, pickup_store_id: null }).success).toBe(false));
});

describe("settings validation", () => {
  it("bounds retention and booking horizons", () => expect(settingsSchema.safeParse({ phone_required: true, general_notes_required: false, minimum_lead_minutes: 60, booking_horizon_days: 366, retention_months: 0 }).success).toBe(false));
});
