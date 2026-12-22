import { createHash } from "node:crypto";
import type { LabelPrintJob, Order, OrderItem } from "@/lib/domain";
import { formatDate, pickupSlotParts } from "@/lib/dates";
import { formatItemQuantity, formatProductName } from "@/lib/utils";

export type LabelItemPrintState = "not_printed" | "pending" | "printed" | "stale";

export type LabelItemTrackingRow = {
  orderId: string;
  revisionId: string;
  orderItemId: string;
  orderNumber: string;
  customerName: string;
  serviceDate: string;
  serviceDateLabel: string;
  product: string;
  quantity: string;
  state: LabelItemPrintState;
  lastPrintedAt: string | null;
};

function normalizedIdentity(value: string | null | undefined) {
  return (value ?? "").normalize("NFKC").trim().toLocaleLowerCase("pt");
}

export function labelItemKey(item: OrderItem) {
  return item.seasonal_product_id
    ? `seasonal:${item.seasonal_product_id}`
    : item.product_id
      ? `product:${item.product_id}`
      : `legacy:${normalizedIdentity(item.product_name)}`;
}

export function labelItemContentHash(orderNumber: string, item: OrderItem) {
  const content = JSON.stringify({
    orderNumber,
    productName: normalizedIdentity(item.product_name),
    variationName: normalizedIdentity(item.variation_name),
    unitLabel: normalizedIdentity(item.unit_label),
    quantity: Number(item.quantity),
    unitWeights: (item.unit_weights ?? []).map(Number),
    unitWeightLabel: normalizedIdentity(item.unit_weight_label),
    barcodeProductCode: item.barcode_product_code ?? null,
  });
  return createHash("sha256").update(content).digest("hex");
}

export function campaignLabelPrintJobs(orders: Order[], jobs: LabelPrintJob[]) {
  const orderIds = new Set(orders.map((order) => order.id));
  return jobs.filter((job) => (job.orders ?? []).some((entry) => entry.order_id && orderIds.has(entry.order_id)));
}

export function buildLabelItemTracking(orders: Order[], jobs: LabelPrintJob[]): LabelItemTrackingRow[] {
  const itemAttempts = jobs.flatMap((job) => (job.items ?? []).map((item) => ({ job, item })));
  return orders
    .filter((order) => order.status === "accepted" && order.revision?.id === order.accepted_revision_id)
    .flatMap((order) => (order.revision?.items ?? []).flatMap((item) => {
      if (!item.id || !order.revision) return [];
      const serviceDate = pickupSlotParts(order.revision.pickup_at).date;
      const key = labelItemKey(item);
      const hash = labelItemContentHash(order.order_number, item);
      const attempts = itemAttempts.filter((attempt) => attempt.item.order_id === order.id && attempt.item.item_key === key);
      const completedMatching = attempts.filter((attempt) => attempt.job.status === "done" && attempt.item.content_hash === hash);
      const pendingMatching = attempts.filter((attempt) => ["submitting", "submitted", "sent_to_client"].includes(attempt.job.status) && attempt.item.content_hash === hash);
      const completedOlder = attempts.filter((attempt) => attempt.job.status === "done");
      const state: LabelItemPrintState = completedMatching.length
        ? "printed"
        : pendingMatching.length
          ? "pending"
          : completedOlder.length
            ? "stale"
            : "not_printed";
      const lastPrintedAt = completedOlder
        .map((attempt) => attempt.job.completed_at ?? attempt.job.status_updated_at)
        .sort()
        .at(-1) ?? null;
      return [{
        orderId: order.id,
        revisionId: order.revision.id,
        orderItemId: item.id,
        orderNumber: order.order_number,
        customerName: order.revision.customer_name || "Dados anonimizados",
        serviceDate,
        serviceDateLabel: formatDate(`${serviceDate}T12:00:00Z`),
        product: formatProductName(item.product_name, item.variation_name),
        quantity: formatItemQuantity(item),
        state,
        lastPrintedAt,
      }];
    }));
}
