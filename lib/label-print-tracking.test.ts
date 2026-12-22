import { describe, expect, it } from "vitest";
import type { LabelPrintJob, Order, OrderItem } from "@/lib/domain";
import { buildLabelItemTracking, labelItemContentHash, labelItemKey } from "@/lib/label-print-tracking";

const currentItem: OrderItem = {
  id: "item-current",
  product_id: null,
  seasonal_product_id: "product-one",
  barcode_product_code: "123",
  product_name: "Peru",
  variation_name: "Recheado",
  unit_label: "un.",
  quantity: 1,
  unit_weights: [],
  unit_weight_label: "kg",
};

function acceptedOrder(item: OrderItem | OrderItem[] = currentItem): Order {
  return {
    id: "order-one",
    order_number: "SAZ-20261221-00170",
    campaign_id: "campaign",
    ordering_store_id: "store",
    pickup_store_id: "store",
    status: "accepted",
    current_version: 2,
    current_revision_id: "revision-current",
    accepted_revision_id: "revision-current",
    accepted_at: "2026-12-21T10:00:00Z",
    rejected_at: null,
    cancelled_at: null,
    rejection_reason: null,
    cancellation_requires_ack: false,
    cancellation_acknowledged_at: null,
    created_at: "2026-12-20T10:00:00Z",
    updated_at: "2026-12-21T10:00:00Z",
    revision: { id: "revision-current", order_id: "order-one", version: 2, customer_name: "Cliente", customer_email: null, customer_phone: null, customer_nif: null, pickup_store_id: "store", pickup_at: "2026-12-24T10:00:00Z", fulfillment_type: "pickup", delivery_address: null, general_notes: "", created_at: "2026-12-21T10:00:00Z", anonymized_at: null, items: Array.isArray(item) ? item : [item] },
  };
}

function printJob(status: LabelPrintJob["status"], hash: string): LabelPrintJob {
  return {
    id: `job-${status}`,
    printnode_job_id: 123,
    idempotency_key: "key",
    title: "Etiquetas",
    status,
    order_count: 1,
    item_count: 1,
    label_count: 1,
    requested_by: "user",
    requested_by_name: "Operador",
    requested_at: "2026-12-21T09:00:00Z",
    submitted_at: "2026-12-21T09:00:01Z",
    status_updated_at: "2026-12-21T09:00:03Z",
    completed_at: status === "done" ? "2026-12-21T09:00:03Z" : null,
    printnode_message: null,
    error_message: null,
    orders: [{ id: "link", print_job_id: `job-${status}`, order_id: "order-one", revision_id: "revision-old", order_number: "SAZ-20261221-00170", item_count: 1, label_count: 1 }],
    items: [{ id: "item-link", print_job_id: `job-${status}`, order_id: "order-one", revision_id: "revision-old", order_item_id: "item-old", order_number: "SAZ-20261221-00170", item_key: labelItemKey(currentItem), content_hash: hash, product_name: "Peru", variation_name: "Recheado", quantity_label: "1 un." }],
  };
}

describe("item-level label print tracking", () => {
  it("keeps an unchanged item printed across order revisions", () => {
    const hash = labelItemContentHash("SAZ-20261221-00170", currentItem);
    expect(buildLabelItemTracking([acceptedOrder()], [printJob("done", hash)])[0]).toMatchObject({
      state: "printed",
      serviceDate: "2026-12-24",
      serviceDateLabel: "24/12/2026",
      lastPrintedAt: "2026-12-21T09:00:03Z",
    });
  });

  it("marks an item changed when its label content differs from the completed print", () => {
    const changed = { ...currentItem, quantity: 2, id: "item-new" };
    const oldHash = labelItemContentHash("SAZ-20261221-00170", currentItem);
    expect(buildLabelItemTracking([acceptedOrder(changed)], [printJob("done", oldHash)])[0].state).toBe("stale");
  });

  it("recognizes a changed variation as an update to the same product label", () => {
    const changed = { ...currentItem, variation_name: "Sem recheio", id: "item-new" };
    const oldHash = labelItemContentHash("SAZ-20261221-00170", currentItem);
    expect(buildLabelItemTracking([acceptedOrder(changed)], [printJob("done", oldHash)])[0].state).toBe("stale");
  });

  it("marks only the changed item stale when an order revision contains other unchanged labels", () => {
    const secondItem: OrderItem = { ...currentItem, id: "item-second", seasonal_product_id: "product-two", barcode_product_code: "124", product_name: "Bolo-rei", variation_name: "Grande" };
    const job = printJob("done", labelItemContentHash("SAZ-20261221-00170", currentItem));
    job.items!.push({ id: "item-link-two", print_job_id: job.id, order_id: "order-one", revision_id: "revision-old", order_item_id: "item-second-old", order_number: "SAZ-20261221-00170", item_key: labelItemKey(secondItem), content_hash: labelItemContentHash("SAZ-20261221-00170", secondItem), product_name: "Bolo-rei", variation_name: "Grande", quantity_label: "1 un." });
    const revisedItems = [{ ...currentItem, id: "item-current-new", quantity: 2 }, { ...secondItem, id: "item-second-new" }];

    expect(buildLabelItemTracking([acceptedOrder(revisedItems)], [job]).map(({ product, state }) => ({ product, state }))).toEqual([
      { product: "Peru · Recheado", state: "stale" },
      { product: "Bolo-rei · Grande", state: "printed" },
    ]);
  });

  it("shows a matching active job as pending and failed-only attempts as not printed", () => {
    const hash = labelItemContentHash("SAZ-20261221-00170", currentItem);
    expect(buildLabelItemTracking([acceptedOrder()], [printJob("sent_to_client", hash)])[0].state).toBe("pending");
    expect(buildLabelItemTracking([acceptedOrder()], [printJob("error", hash)])[0].state).toBe("not_printed");
  });
});
