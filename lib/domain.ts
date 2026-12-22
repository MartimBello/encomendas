export type AppRole = "admin" | "store" | "kitchen";
export type LocationType = "store" | "kitchen";
export type OrderStatus = "pending" | "accepted" | "rejected" | "cancelled";
export type OrderEventType =
  | "created"
  | "revised"
  | "accepted"
  | "rejected"
  | "cancelled"
  | "cancellation_acknowledged";
export type NotificationChannel = "email" | "push";
export type NotificationKind =
  | "new_order"
  | "revised_order"
  | "order_accepted"
  | "order_updated_accepted"
  | "order_rejected"
  | "order_cancelled"
  | "accepted_order_cancelled";
export type DeliveryStatus = "pending" | "processing" | "sent" | "failed" | "dead";
export type ProductQuantityMode = "standard" | "selection" | "unit_weight";
export type FulfillmentType = "pickup" | "delivery";
export type LabelPrintStatus = "submitting" | "submitted" | "sent_to_client" | "done" | "error" | "expired";

export interface Profile {
  id: string;
  full_name: string;
  role: AppRole;
  location_id: string | null;
  active: boolean;
  location?: Location | null;
}

export interface Location {
  id: string;
  name: string;
  kind: LocationType;
  address: string;
  active: boolean;
}

export interface Product {
  id: string;
  category_id: string;
  barcode_product_code: string | null;
  name: string;
  description: string;
  unit_label: string;
  minimum_quantity: number;
  quantity_step: number;
  quantity_mode: ProductQuantityMode;
  unit_weight_label: string;
  unit_price_cents: number | null;
  variation_barcode_codes: Record<string, string>;
  variation_prices: Record<string, number>;
  variations: string[];
  requires_note: boolean;
  active: boolean;
  position: number;
  category?: ProductCategory | null;
}

export interface ProductCategory {
  id?: string;
  name: string;
  position?: number;
}

export interface OrderingSettings {
  phone_required: boolean;
  general_notes_required: boolean;
  minimum_lead_minutes: number;
  booking_horizon_days: number;
  retention_months: number;
}

export interface PickupWindow {
  id: string;
  location_id: string;
  weekday: number;
  opens_at: string;
  closes_at: string;
  slot_minutes: number;
  active: boolean;
}

export interface SeasonalCampaign {
  id: string;
  name: string;
  slug: string;
  description: string;
  ordering_opens_at: string;
  ordering_closes_at: string;
  active: boolean;
  created_at: string;
  updated_at: string;
  products?: SeasonalProduct[];
  pickup_slots?: SeasonalPickupSlot[];
}

export interface SeasonalProduct {
  id: string;
  campaign_id: string;
  category_id: string | null;
  barcode_product_code: string | null;
  name: string;
  description: string;
  unit_label: string;
  minimum_quantity: number;
  quantity_step: number;
  quantity_mode: ProductQuantityMode;
  unit_weight_label: string;
  unit_price_cents: number | null;
  variation_barcode_codes: Record<string, string>;
  variation_prices: Record<string, number>;
  variations: string[];
  stock_limit: number | null;
  requires_note: boolean;
  active: boolean;
  position: number;
  category?: ProductCategory | null;
}

export interface SeasonalPickupSlot {
  id: string;
  campaign_id: string;
  location_id: string;
  pickup_date: string;
  opens_at: string;
  closes_at: string;
  slot_minutes: number;
  active: boolean;
  location?: Pick<Location, "id" | "name" | "address"> | null;
}

export interface OrderItem {
  id?: string;
  product_id: string | null;
  seasonal_product_id?: string | null;
  /** Snapshotted three-digit product or variation code used to build variable-weight EAN-13 labels. */
  barcode_product_code?: string | null;
  product_name?: string;
  variation_name?: string;
  unit_label?: string;
  quantity: number;
  unit_weights?: number[];
  unit_weight_label?: string;
  /** Calculated from the current catalog price when order data is loaded. */
  unit_price_cents?: number | null;
  /** Calculated from the current catalog price when order data is loaded. */
  estimated_total_cents?: number | null;
  item_note?: string;
  note?: string;
  position?: number;
}

export interface OrderRevision {
  id: string;
  order_id: string;
  version: number;
  customer_name: string | null;
  customer_email: string | null;
  customer_phone: string | null;
  customer_nif: string | null;
  pickup_store_id: string | null;
  pickup_at: string;
  fulfillment_type: FulfillmentType;
  delivery_address: string | null;
  general_notes: string;
  created_at: string;
  anonymized_at: string | null;
  items?: OrderItem[];
}

export interface Order {
  id: string;
  order_number: string;
  campaign_id: string | null;
  ordering_store_id: string;
  pickup_store_id: string | null;
  status: OrderStatus;
  current_version: number;
  current_revision_id: string;
  accepted_revision_id: string | null;
  accepted_at: string | null;
  rejected_at: string | null;
  cancelled_at: string | null;
  rejection_reason: string | null;
  cancellation_requires_ack: boolean;
  cancellation_acknowledged_at: string | null;
  created_at: string;
  updated_at: string;
  ordering_store?: Pick<Location, "id" | "name" | "address"> | null;
  pickup_store?: Pick<Location, "id" | "name" | "address"> | null;
  campaign?: Pick<SeasonalCampaign, "id" | "name" | "slug"> | null;
  revision?: OrderRevision | null;
}

export interface OrderEvent {
  id: number;
  order_id: string;
  revision_version: number | null;
  event_type: OrderEventType;
  actor_id: string | null;
  metadata: Record<string, unknown>;
  created_at: string;
}

export interface NotificationJob {
  id: string;
  order_id: string;
  revision_version: number | null;
  channel: NotificationChannel;
  kind: NotificationKind;
  recipient: string | null;
  status: DeliveryStatus;
  attempts: number;
  next_attempt_at: string;
  last_error: string | null;
  created_at: string;
}

export interface LabelPrintJobOrder {
  id: string;
  print_job_id: string;
  order_id: string | null;
  revision_id: string | null;
  order_number: string;
  item_count: number;
  label_count: number;
}

export interface LabelPrintJobItem {
  id: string;
  print_job_id: string;
  order_id: string | null;
  revision_id: string | null;
  order_item_id: string | null;
  order_number: string;
  item_key: string;
  content_hash: string;
  product_name: string;
  variation_name: string;
  quantity_label: string;
}

export interface LabelPrintJob {
  id: string;
  printnode_job_id: number | null;
  idempotency_key: string;
  title: string;
  status: LabelPrintStatus;
  order_count: number;
  item_count: number;
  label_count: number;
  requested_by: string | null;
  requested_by_name: string;
  requested_at: string;
  submitted_at: string | null;
  status_updated_at: string;
  completed_at: string | null;
  printnode_message: string | null;
  error_message: string | null;
  orders?: LabelPrintJobOrder[];
  items?: LabelPrintJobItem[];
}

export interface WeeklyMenuOrderItem {
  id: string;
  order_id: string;
  day_key: string;
  day_label: string;
  category_key: string;
  category_label: string;
  dish_name: string;
  box_p_quantity: number;
  box_m_quantity: number;
  pirex_quantity: number | null;
  unit_quantity: number | null;
  not_required: boolean;
  position: number;
}

export interface WeeklyMenuOrder {
  id: string;
  store_id: string;
  reference_date: string;
  menu_title: string;
  source_updated_at: string;
  created_at: string;
  updated_at: string;
  store?: Pick<Location, "id" | "name" | "address"> | null;
  items?: WeeklyMenuOrderItem[];
}

export const roleLabels: Record<AppRole, string> = {
  admin: "Administração",
  store: "Loja",
  kitchen: "Cozinha",
};

export const statusLabels: Record<OrderStatus, string> = {
  pending: "Por aceitar",
  accepted: "Aceite",
  rejected: "Rejeitada",
  cancelled: "Cancelada",
};
