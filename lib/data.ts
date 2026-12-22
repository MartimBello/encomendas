import "server-only";

import { createClient } from "@/lib/supabase/server";
import type { LabelPrintJob, Location, NotificationJob, Order, OrderItem, OrderRevision, OrderStatus, OrderingSettings, PickupWindow, Product, ProductQuantityMode, SeasonalCampaign, WeeklyMenuOrder } from "@/lib/domain";
import { estimateLineTotalCents, getProductBarcodeCode, getProductUnitPriceCents } from "@/lib/utils";

type SupabaseClient = NonNullable<Awaited<ReturnType<typeof createClient>>>;
type CatalogPrice = {
  id: string;
  barcode_product_code: string | null;
  variation_barcode_codes: Record<string, string>;
  quantity_mode: ProductQuantityMode;
  unit_price_cents: number | null;
  variation_prices: Record<string, number>;
};

async function calculateOrderItemPrices(supabase: SupabaseClient, items: OrderItem[]) {
  if (!items.length) return;

  const productIds = [...new Set(items.flatMap((item) => item.product_id ? [item.product_id] : []))];
  const seasonalProductIds = [...new Set(items.flatMap((item) => item.seasonal_product_id ? [item.seasonal_product_id] : []))];
  const [productsResult, seasonalProductsResult] = await Promise.all([
    productIds.length
      ? supabase.from("products").select("id,barcode_product_code,variation_barcode_codes,quantity_mode,unit_price_cents,variation_prices").in("id", productIds)
      : Promise.resolve({ data: [], error: null }),
    seasonalProductIds.length
      ? supabase.from("seasonal_products").select("id,barcode_product_code,variation_barcode_codes,quantity_mode,unit_price_cents,variation_prices").in("id", seasonalProductIds)
      : Promise.resolve({ data: [], error: null }),
  ]);
  if (productsResult.error) throw productsResult.error;
  if (seasonalProductsResult.error) throw seasonalProductsResult.error;

  const productPrices = new Map((productsResult.data ?? []).map((product) => [product.id, product as unknown as CatalogPrice]));
  const seasonalProductPrices = new Map((seasonalProductsResult.data ?? []).map((product) => [product.id, product as unknown as CatalogPrice]));

  for (const item of items) {
    item.unit_price_cents = null;
    item.estimated_total_cents = null;
    const product = item.product_id
      ? productPrices.get(item.product_id)
      : seasonalProductPrices.get(item.seasonal_product_id ?? "");
    if (!product) continue;
    item.barcode_product_code ??= getProductBarcodeCode(product, item.variation_name);
    item.unit_price_cents = getProductUnitPriceCents(product, item.variation_name);
    item.estimated_total_cents = estimateLineTotalCents(product, Number(item.quantity), item.unit_weights ?? [], item.variation_name);
  }
}

const orderListSelect = `
  id, order_number, campaign_id, ordering_store_id, pickup_store_id, status, current_version,
  current_revision_id, accepted_revision_id, accepted_at, rejected_at, cancelled_at,
  rejection_reason, cancellation_requires_ack, cancellation_acknowledged_at, created_at, updated_at,
  ordering_store:locations!orders_ordering_store_id_fkey(id,name,address),
  pickup_store:locations!orders_pickup_store_id_fkey(id,name,address),
  campaign:seasonal_campaigns(id,name,slug),
  revision:order_revisions!orders_current_revision_fk(id,order_id,version,customer_name,customer_email,customer_phone,customer_nif,pickup_store_id,pickup_at,fulfillment_type,delivery_address,general_notes,created_at,anonymized_at)
`;

export async function getWeeklyMenuOrder(referenceDate: string) {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data, error } = await supabase
    .from("weekly_menu_orders")
    .select("*, items:weekly_menu_order_items(*)")
    .eq("reference_date", referenceDate)
    .order("position", { referencedTable: "weekly_menu_order_items" })
    .maybeSingle();
  if (error) throw error;
  return data as unknown as WeeklyMenuOrder | null;
}

export async function getWeeklyMenuOrdersForKitchen(referenceDate: string) {
  const supabase = await createClient();
  if (!supabase) return { orders: [] as WeeklyMenuOrder[], stores: [] as Location[] };
  const [{ data: orders, error: ordersError }, { data: stores, error: storesError }] = await Promise.all([
    supabase
      .from("weekly_menu_orders")
      .select("*, store:locations!weekly_menu_orders_store_id_fkey(id,name,address), items:weekly_menu_order_items(*)")
      .eq("reference_date", referenceDate)
      .order("position", { referencedTable: "weekly_menu_order_items" }),
    supabase.from("locations").select("*").eq("kind", "store").eq("active", true).order("name"),
  ]);
  if (ordersError) throw ordersError;
  if (storesError) throw storesError;
  return {
    orders: (orders ?? []) as unknown as WeeklyMenuOrder[],
    stores: (stores ?? []) as Location[],
  };
}

export async function getOrders(options?: { status?: string; search?: string; limit?: number; kind?: "regular" | "seasonal" }) {
  const supabase = await createClient();
  if (!supabase) return [] as Order[];
  const search = options?.search?.trim().replace(/[^\p{L}\p{N}\s#-]/gu, "").slice(0, 120);
  let matchingOrderIds: string[] | undefined;
  if (search) {
    const { data: matches, error: searchError } = await supabase.rpc("search_orders", { p_query: search });
    if (searchError) throw searchError;
    matchingOrderIds = matches.map((match) => match.order_id);
    if (!matchingOrderIds.length) return [] as Order[];
  }
  let query = supabase.from("orders").select(orderListSelect).order("updated_at", { ascending: false }).limit(options?.limit ?? 100);
  if (options?.status && options.status !== "all") query = query.eq("status", options.status as OrderStatus);
  if (matchingOrderIds) query = query.in("id", matchingOrderIds);
  if (options?.kind === "regular") query = query.is("campaign_id", null);
  if (options?.kind === "seasonal") query = query.not("campaign_id", "is", null);
  const { data, error } = await query;
  if (error) throw error;
  const orders = (data ?? []) as unknown as Order[];
  const revisionIds = orders.map((order) => order.revision?.id).filter((id): id is string => Boolean(id));
  if (revisionIds.length) {
    const { data: items, error: itemsError } = await supabase.from("order_items").select("*").in("revision_id", revisionIds).order("position");
    if (itemsError) throw itemsError;
    await calculateOrderItemPrices(supabase, (items ?? []) as OrderItem[]);
    for (const order of orders) if (order.revision) order.revision.items = (items ?? []).filter((item) => item.revision_id === order.revision?.id);
  }
  return orders;
}

export async function getOrdersForLabels(orderIds: string[]) {
  if (!orderIds.length) return [] as Order[];
  const supabase = await createClient();
  if (!supabase) return [] as Order[];
  const { data, error } = await supabase.from("orders").select(orderListSelect).in("id", orderIds);
  if (error) throw error;

  const orders = (data ?? []) as unknown as Order[];
  const revisionIds = orders.map((order) => order.revision?.id).filter((id): id is string => Boolean(id));
  if (revisionIds.length) {
    const { data: items, error: itemsError } = await supabase.from("order_items").select("*").in("revision_id", revisionIds).order("position");
    if (itemsError) throw itemsError;
    const databaseItems = items ?? [];
    await calculateOrderItemPrices(supabase, databaseItems as OrderItem[]);
    for (const order of orders) {
      if (order.revision) order.revision.items = databaseItems.filter((item) => item.revision_id === order.revision?.id) as OrderItem[];
    }
  }

  const byId = new Map(orders.map((order) => [order.id, order]));
  return orderIds.flatMap((id) => {
    const order = byId.get(id);
    return order ? [order] : [];
  });
}

export async function getSeasonalExportOrders(campaignId: string) {
  const supabase = await createClient();
  if (!supabase) return [] as Order[];
  const orders: Order[] = [];
  const pageSize = 1000;

  for (let from = 0; ; from += pageSize) {
    const { data, error } = await supabase
      .from("orders")
      .select(orderListSelect)
      .eq("campaign_id", campaignId)
      .order("created_at", { ascending: true })
      .range(from, from + pageSize - 1);
    if (error) throw error;
    const page = (data ?? []) as unknown as Order[];
    orders.push(...page);
    if (page.length < pageSize) break;
  }

  const revisionIds = orders.map((order) => order.revision?.id).filter((id): id is string => Boolean(id));
  for (let index = 0; index < revisionIds.length; index += 40) {
    const ids = revisionIds.slice(index, index + 40);
    const { data: items, error } = await supabase.from("order_items").select("*").in("revision_id", ids).order("position");
    if (error) throw error;
    await calculateOrderItemPrices(supabase, (items ?? []) as OrderItem[]);
    for (const order of orders) {
      if (order.revision && ids.includes(order.revision.id)) {
        order.revision.items = (items ?? []).filter((item) => item.revision_id === order.revision?.id);
      }
    }
  }

  return orders;
}

export async function getSeasonalCampaigns(includeInactive = false) {
  const supabase = await createClient();
  if (!supabase) return [] as SeasonalCampaign[];
  let query = supabase.from("seasonal_campaigns").select("*, products:seasonal_products(*,category:product_categories(id,name,position)), pickup_slots:seasonal_pickup_slots(*,location:locations(id,name,address))").order("ordering_opens_at", { ascending: false });
  if (!includeInactive) query = query.eq("active", true);
  const { data, error } = await query;
  if (error) throw error;
  return (data ?? []) as unknown as SeasonalCampaign[];
}

export async function getSeasonalCampaign(campaignId: string) {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data, error } = await supabase.from("seasonal_campaigns").select("*, products:seasonal_products(*,category:product_categories(id,name,position)), pickup_slots:seasonal_pickup_slots(*,location:locations(id,name,address))").eq("id", campaignId).maybeSingle();
  if (error) throw error;
  return data as unknown as SeasonalCampaign | null;
}

export async function getOrder(orderId: string) {
  const supabase = await createClient();
  if (!supabase) return null;
  const { data: order, error } = await supabase.from("orders").select(orderListSelect).eq("id", orderId).maybeSingle();
  if (error) throw error;
  if (!order) return null;
  const typed = order as unknown as Order;
  if (typed.revision) {
    const { data: items, error: itemsError } = await supabase.from("order_items").select("*").eq("revision_id", typed.revision.id).order("position");
    if (itemsError) throw itemsError;
    await calculateOrderItemPrices(supabase, (items ?? []) as OrderItem[]);
    typed.revision.items = items ?? [];
  }
  const { data: revisions } = await supabase.from("order_revisions").select("*").eq("order_id", orderId).order("version", { ascending: false });
  const typedRevisions = (revisions ?? []) as OrderRevision[];
  const revisionIds = typedRevisions.map((revision) => revision.id);
  if (revisionIds.length) {
    const { data: items, error: itemsError } = await supabase.from("order_items").select("*").in("revision_id", revisionIds).order("position");
    if (itemsError) throw itemsError;
    await calculateOrderItemPrices(supabase, (items ?? []) as OrderItem[]);
    for (const revision of typedRevisions) revision.items = (items ?? []).filter((item) => item.revision_id === revision.id);
  }
  return { order: typed, revisions: typedRevisions };
}

export async function getOrderFormOptions() {
  const supabase = await createClient();
  if (!supabase) return { locations: [], products: [], windows: [], settings: defaultSettings };
  const [{ data: locations }, { data: products }, { data: windows }, { data: settings }] = await Promise.all([
    supabase.from("locations").select("*").eq("kind", "store").eq("active", true).order("name"),
    supabase.from("products").select("*, category:product_categories(id,name,position)").eq("active", true).order("position"),
    supabase.from("pickup_windows").select("*").eq("active", true),
    supabase.from("ordering_settings").select("*").eq("id", true).single(),
  ]);
  return {
    locations: (locations ?? []) as Location[],
    products: (products ?? []) as unknown as Product[],
    windows: (windows ?? []) as PickupWindow[],
    settings: (settings ?? defaultSettings) as OrderingSettings,
  };
}

export const defaultSettings: OrderingSettings = {
  phone_required: true,
  general_notes_required: false,
  minimum_lead_minutes: 1440,
  booking_horizon_days: 60,
  retention_months: 24,
};

export async function getNotificationJobs() {
  const supabase = await createClient();
  if (!supabase) return [] as NotificationJob[];
  const { data, error } = await supabase.from("notification_outbox").select("*").order("created_at", { ascending: false }).limit(100);
  if (error) throw error;
  return (data ?? []) as NotificationJob[];
}

export async function getLabelPrintJobs(limit = 100) {
  const supabase = await createClient();
  if (!supabase) return [] as LabelPrintJob[];
  const { data, error } = await supabase
    .from("label_print_jobs")
    .select("*, orders:label_print_job_orders(*), items:label_print_job_items(*)")
    .order("requested_at", { ascending: false })
    .limit(Math.min(Math.max(limit, 1), 250));
  if (error) throw error;
  return (data ?? []) as unknown as LabelPrintJob[];
}

export async function getAdminOverview() {
  const supabase = await createClient();
  if (!supabase) return { orders: 0, pending: 0, stores: 0, failures: 0 };
  const [orders, pending, stores, failures] = await Promise.all([
    supabase.from("orders").select("id", { count: "exact", head: true }),
    supabase.from("orders").select("id", { count: "exact", head: true }).eq("status", "pending"),
    supabase.from("locations").select("id", { count: "exact", head: true }).eq("kind", "store").eq("active", true),
    supabase.from("notification_outbox").select("id", { count: "exact", head: true }).in("status", ["failed", "dead"]),
  ]);
  return { orders: orders.count ?? 0, pending: pending.count ?? 0, stores: stores.count ?? 0, failures: failures.count ?? 0 };
}
