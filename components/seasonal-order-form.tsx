"use client";

import { useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CalendarDays, LoaderCircle, Minus, Plus, Send } from "lucide-react";
import { toast } from "sonner";
import { formatInTimeZone, fromZonedTime } from "date-fns-tz";
import { format } from "date-fns";
import { pt } from "date-fns/locale";
import { createSeasonalOrderAction, reviseSeasonalOrderAction } from "@/app/orders/actions";
import type { FulfillmentType, OrderRevision, OrderingSettings, SeasonalCampaign } from "@/lib/domain";
import { APP_TIME_ZONE } from "@/lib/dates";
import { estimateLineTotalCents, formatCurrency, formatQuantity, getProductUnitPriceCents } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Calendar } from "@/components/ui/calendar";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { FulfillmentFields } from "@/components/fulfillment-fields";
import { OrderEntrySummary } from "@/components/order-entry-summary";

type SelectedItem = { quantity: number; unit_weights: number[]; note: string };

function itemKey(productId: string, variation = "") { return `${productId}\u0000${variation}`; }

function initialItems(initial?: OrderRevision) {
  return Object.fromEntries((initial?.items ?? []).flatMap((item) => item.seasonal_product_id ? [[itemKey(item.seasonal_product_id, item.variation_name || ""), { quantity: Number(item.quantity), unit_weights: item.unit_weights?.map(Number) ?? [], note: item.item_note || "" }]] : [])) as Record<string, SelectedItem>;
}

export function SeasonalOrderForm({ campaign, settings, orderId, initial, detailRoute = "/loja/encomendas" }: { campaign: SeasonalCampaign; settings: OrderingSettings; orderId?: string; initial?: OrderRevision; detailRoute?: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const products = (campaign.products ?? []).filter((product) => product.active).sort((a, b) => (a.category?.position ?? Number.MAX_SAFE_INTEGER) - (b.category?.position ?? Number.MAX_SAFE_INTEGER) || a.position - b.position).map((product) => product.quantity_mode === "selection" ? { ...product, unit_label: "×" } : product);
  const productChoices = products.flatMap((product) => (product.variations.length ? product.variations : [""]).map((variation) => ({ product, variation, key: itemKey(product.id, variation) })));
  const productGroups = [...new Map(productChoices.map((choice) => {
    const name = choice.product.category?.name ?? "Outros";
    return [name, { name, choices: productChoices.filter((entry) => (entry.product.category?.name ?? "Outros") === name) }];
  })).values()];
  const slots = (campaign.pickup_slots ?? []).filter((slot) => slot.active && slot.pickup_date >= new Date().toLocaleDateString("sv-SE", { timeZone: APP_TIME_ZONE })).sort((a, b) => a.pickup_date.localeCompare(b.pickup_date) || a.opens_at.localeCompare(b.opens_at));
  const initialDateKey = initial?.pickup_at ? formatInTimeZone(initial.pickup_at, APP_TIME_ZONE, "yyyy-MM-dd") : "";
  const initialTime = initial?.pickup_at ? formatInTimeZone(initial.pickup_at, APP_TIME_ZONE, "HH:mm") : "";
  const initialWindow = slots.find((slot) => slot.pickup_date === initialDateKey && (initial?.fulfillment_type === "delivery" || slot.location_id === initial?.pickup_store_id) && initialTime >= slot.opens_at.slice(0, 5) && initialTime < slot.closes_at.slice(0, 5));
  const [items, setItems] = useState<Record<string, SelectedItem>>(() => initialItems(initial));
  const [pickupDate, setPickupDate] = useState<Date | undefined>(() => initialDateKey ? new Date(`${initialDateKey}T12:00:00`) : undefined);
  const [calendarOpen, setCalendarOpen] = useState(false);
  const [pickupWindowId, setPickupWindowId] = useState(initialWindow?.id ?? "");
  const [pickupAt, setPickupAt] = useState(initial?.pickup_at ?? "");
  const [fulfillmentType, setFulfillmentType] = useState<FulfillmentType>(initial?.fulfillment_type ?? "pickup");
  const [deliveryAddress, setDeliveryAddress] = useState(initial?.delivery_address ?? "");
  const idempotencyKey = useRef<string | null>(null);
  const selectedDateKey = pickupDate ? format(pickupDate, "yyyy-MM-dd") : "";
  const availableDates = new Set(slots.map((slot) => slot.pickup_date));
  const dateWindows = slots.filter((slot) => slot.pickup_date === selectedDateKey);
  const selectedWindow = slots.find((slot) => slot.id === pickupWindowId);
  const pickupTimes = selectedWindow ? buildPickupTimes(selectedWindow.pickup_date, selectedWindow.opens_at, selectedWindow.closes_at, selectedWindow.slot_minutes) : [];
  const deliveryTimes = [...new Map(dateWindows.flatMap((slot) => buildPickupTimes(slot.pickup_date, slot.opens_at, slot.closes_at, slot.slot_minutes).map((time) => ({ ...time, slotId: slot.id }))).map((time) => [time.value, time])).values()];
  const summaryLines = productChoices.flatMap(({ product, variation, key }) => {
    const item = items[key];
    return item?.quantity > 0 ? [{
      key,
      name: product.name,
      variation,
      quantity: item.quantity,
      unitLabel: product.unit_label,
      unitWeights: item.unit_weights,
      unitWeightLabel: product.unit_weight_label,
      note: item.note,
      lineTotalCents: estimateLineTotalCents(product, item.quantity, item.unit_weights, variation),
    }] : [];
  });

  function changeQuantity(key: string, minimum: number, step: number, direction: 1 | -1, unitWeights = false) {
    setItems((current) => {
      const existing = current[key]?.quantity ?? 0;
      const quantity = direction === 1 ? (existing === 0 ? minimum : existing + step) : existing <= minimum ? 0 : Math.max(minimum, existing - step);
      const normalized = unitWeights ? Math.round(quantity) : Number(quantity.toFixed(3));
      return { ...current, [key]: {
        quantity: normalized,
        unit_weights: unitWeights ? Array.from({ length: normalized }, (_, index) => current[key]?.unit_weights[index] ?? 0) : [],
        note: current[key]?.note ?? "",
      } };
    });
  }

  function submit(formData: FormData) {
    const selected = productChoices.flatMap(({ product, variation, key }) => {
      const item = items[key];
      return item?.quantity > 0 ? [{ product_id: product.id, variation, quantity: item.quantity, unit_weights: item.unit_weights, note: item.note }] : [];
    });
    if (!selected.length) { toast.error("Adicione pelo menos um artigo do menu especial."); return; }
    const invalidWeights = productChoices.some(({ product, key }) => {
      const item = items[key];
      return product.quantity_mode === "unit_weight" && item?.quantity > 0 && (item.unit_weights.length !== item.quantity || item.unit_weights.some((weight) => !Number.isFinite(weight) || weight <= 0));
    });
    if (invalidWeights) { toast.error("Indique o peso de cada unidade nos artigos assinalados."); return; }
    idempotencyKey.current ??= crypto.randomUUID();
    startTransition(async () => {
      const payload = {
        idempotency_key: idempotencyKey.current!, order_id: orderId, campaign_id: campaign.id,
        customer_name: String(formData.get("customer_name") ?? ""), customer_email: String(formData.get("customer_email") ?? ""),
        customer_phone: String(formData.get("customer_phone") ?? ""), customer_nif: String(formData.get("customer_nif") ?? ""),
        pickup_slot_id: String(formData.get("pickup_slot_id") ?? ""),
        pickup_at: String(formData.get("pickup_at") ?? ""),
        fulfillment_type: fulfillmentType, delivery_address: fulfillmentType === "delivery" ? deliveryAddress : "",
        general_notes: String(formData.get("general_notes") ?? ""), items: selected,
      };
      const result = orderId ? await reviseSeasonalOrderAction(payload) : await createSeasonalOrderAction(payload);
      if (!result.ok) { toast.error(result.message); return; }
      if (!orderId) { setItems({}); setPickupDate(undefined); setPickupWindowId(""); setPickupAt(""); setFulfillmentType("pickup"); setDeliveryAddress(""); idempotencyKey.current = null; }
      toast.success(result.message); router.push(`${detailRoute}/${result.data?.orderId}`); router.refresh();
    });
  }

  return <form action={submit} className="space-y-5">
    <Card><CardHeader><CardTitle>Cliente e receção</CardTitle></CardHeader><CardContent className="grid gap-4 md:grid-cols-2">
      <div><Label htmlFor="season-customer-name">Nome do cliente *</Label><Input id="season-customer-name" name="customer_name" autoComplete="name" defaultValue={initial?.customer_name ?? ""} required /></div>
      <div><Label htmlFor="season-customer-email">Email (opcional)</Label><Input id="season-customer-email" name="customer_email" type="email" inputMode="email" autoComplete="email" defaultValue={initial?.customer_email ?? ""} /></div>
      <div><Label htmlFor="season-customer-phone">Telefone {settings.phone_required ? "*" : ""}</Label><Input id="season-customer-phone" name="customer_phone" type="tel" inputMode="tel" autoComplete="tel" defaultValue={initial?.customer_phone ?? ""} required={settings.phone_required} /></div>
      <Field><FieldLabel htmlFor="season-customer-nif">NIF (opcional)</FieldLabel><Input id="season-customer-nif" name="customer_nif" inputMode="numeric" autoComplete="off" pattern="[0-9]{9}" maxLength={9} placeholder="123456789" defaultValue={initial?.customer_nif ?? ""} /></Field>
      <FulfillmentFields idPrefix="seasonal-order" type={fulfillmentType} address={deliveryAddress} onTypeChange={(type) => { setFulfillmentType(type); setPickupWindowId(""); setPickupAt(""); if (type === "pickup") setDeliveryAddress(""); }} onAddressChange={setDeliveryAddress} className="md:col-span-2" />
      <div><Label>Data de {fulfillmentType === "delivery" ? "entrega" : "levantamento"} *</Label><Popover open={calendarOpen} onOpenChange={setCalendarOpen}><PopoverTrigger asChild><Button type="button" variant="outline" aria-label={`Data de ${fulfillmentType === "delivery" ? "entrega" : "levantamento"}`} className="mt-2 w-full justify-start font-normal"><CalendarDays />{pickupDate ? format(pickupDate, "PPP", { locale: pt }) : "Escolher data"}</Button></PopoverTrigger><PopoverContent className="w-auto p-0" align="start"><Calendar mode="single" selected={pickupDate} onSelect={(date) => { setPickupDate(date); setPickupWindowId(""); setPickupAt(""); if (date) setCalendarOpen(false); }} disabled={(date) => !availableDates.has(format(date, "yyyy-MM-dd"))} /></PopoverContent></Popover></div>
      <input type="hidden" name="pickup_slot_id" value={pickupWindowId} /><input type="hidden" name="pickup_at" value={pickupAt} />
      {fulfillmentType === "pickup" && <div><Label>Loja de levantamento *</Label><Select value={pickupWindowId} onValueChange={(value) => { setPickupWindowId(value); setPickupAt(""); }} disabled={!pickupDate}><SelectTrigger aria-label="Loja de levantamento" className="mt-2"><SelectValue placeholder="Escolher loja" /></SelectTrigger><SelectContent><SelectGroup>{dateWindows.map((slot) => <SelectItem key={slot.id} value={slot.id}>{slot.location?.name} · {slot.opens_at.slice(0, 5)}–{slot.closes_at.slice(0, 5)}</SelectItem>)}</SelectGroup></SelectContent></Select></div>}
      <div><Label>Hora de {fulfillmentType === "delivery" ? "entrega" : "levantamento"} *</Label><Select value={pickupAt} onValueChange={(value) => { setPickupAt(value); if (fulfillmentType === "delivery") setPickupWindowId(deliveryTimes.find((time) => time.value === value)?.slotId ?? ""); }} disabled={fulfillmentType === "delivery" ? !pickupDate || !deliveryTimes.length : !selectedWindow}><SelectTrigger aria-label={`Hora de ${fulfillmentType === "delivery" ? "entrega" : "levantamento"}`} className="mt-2"><SelectValue placeholder="Escolher hora" /></SelectTrigger><SelectContent><SelectGroup>{(fulfillmentType === "delivery" ? deliveryTimes : pickupTimes).map((time) => <SelectItem key={time.value} value={time.value}>{time.label}</SelectItem>)}</SelectGroup></SelectContent></Select></div>
    </CardContent></Card>

    <Card><CardHeader><CardTitle>Menu especial · {campaign.name}</CardTitle></CardHeader><CardContent className="flex flex-col gap-6">
      {productGroups.map((group) => <section key={group.name} className="flex flex-col gap-3">
        <h3 className="text-sm font-semibold text-muted-foreground">{group.name}</h3>
        <div className="grid gap-4 lg:grid-cols-2">{group.choices.map(({ product, variation, key }, choiceIndex) => {
          const selected = items[key] ?? { quantity: 0, unit_weights: [], note: "" };
          const choiceName = `${product.name}${variation ? ` · ${variation}` : ""}`;
          const unitPrice = getProductUnitPriceCents(product, variation);
          return <article key={key} className="rounded-xl border p-4">
            <div className="flex items-start justify-between gap-4"><div><h4 className="font-semibold">{product.name}</h4>{variation && <p className="mt-1 font-medium text-primary">{variation}</p>}{product.description && <p className="mt-1 text-sm text-muted-foreground">{product.description}</p>}<p className="mt-2 text-xs text-muted-foreground">{product.quantity_mode === "selection" ? "Escolha por opção" : `Mínimo ${formatQuantity(product.minimum_quantity)} · incrementos de ${formatQuantity(product.quantity_step)} ${product.unit_label}`}{product.stock_limit !== null ? ` · stock limitado a ${formatQuantity(product.stock_limit)}` : ""}</p><p className="mt-1 text-sm font-medium">{unitPrice === null ? "Sem preço definido" : `${formatCurrency(unitPrice)} / ${product.quantity_mode === "unit_weight" ? product.unit_weight_label : product.quantity_mode === "selection" ? "seleção" : product.unit_label}`}</p></div><div className="flex shrink-0 items-center gap-2"><Button type="button" variant="outline" size="icon" aria-label={`Retirar ${choiceName}`} onClick={() => changeQuantity(key, product.minimum_quantity, product.quantity_step, -1, product.quantity_mode === "unit_weight")}><Minus /></Button><span className="min-w-16 text-center font-semibold">{formatQuantity(selected.quantity)} {product.unit_label}</span><Button type="button" size="icon" aria-label={`Adicionar ${choiceName}`} onClick={() => changeQuantity(key, product.minimum_quantity, product.quantity_step, 1, product.quantity_mode === "unit_weight")}><Plus /></Button></div></div>
            {selected.quantity > 0 && <div className="mt-4 flex flex-col gap-4">{product.quantity_mode === "unit_weight" && <div className="grid gap-3 sm:grid-cols-2"><p className="text-sm font-medium sm:col-span-2">Peso de cada unidade</p>{selected.unit_weights.map((weight, index) => <div key={index}><Label htmlFor={`season-weight-${product.id}-${choiceIndex}-${index}`}>Unidade {index + 1} ({product.unit_weight_label}) *</Label><Input id={`season-weight-${product.id}-${choiceIndex}-${index}`} type="number" min="0.001" step="0.001" value={weight || ""} required onChange={(event) => setItems((current) => ({ ...current, [key]: { ...selected, unit_weights: selected.unit_weights.map((entry, weightIndex) => weightIndex === index ? Number(event.target.value) : entry) } }))} /></div>)}</div>}<div><Label htmlFor={`season-note-${product.id}-${choiceIndex}`}>Observação {product.requires_note ? "*" : ""}</Label><Input id={`season-note-${product.id}-${choiceIndex}`} value={selected.note} required={product.requires_note} onChange={(event) => setItems((current) => ({ ...current, [key]: { ...selected, note: event.target.value } }))} placeholder="Preparação, corte ou outra indicação" /></div></div>}
          </article>;
        })}</div>
      </section>)}
      {!products.length && <p className="text-sm text-muted-foreground">Esta campanha ainda não tem artigos disponíveis.</p>}
    </CardContent></Card>

    <Card><CardHeader><CardTitle>Observações gerais</CardTitle></CardHeader><CardContent><Label htmlFor="season-general-notes">Notas {settings.general_notes_required ? "*" : ""}</Label><Textarea id="season-general-notes" name="general_notes" defaultValue={initial?.general_notes ?? ""} required={settings.general_notes_required} maxLength={2000} /></CardContent></Card>
    <OrderEntrySummary lines={summaryLines} />
    <Button size="lg" className="w-full sm:w-auto" disabled={pending || !products.length || !slots.length || !pickupWindowId || !pickupAt || (fulfillmentType === "delivery" && deliveryAddress.trim().length < 5)}>{pending ? <LoaderCircle className="animate-spin" /> : <Send />}{orderId ? "Guardar alterações" : "Enviar encomenda sazonal"}</Button>
  </form>;
}

function buildPickupTimes(date: string, opensAt: string, closesAt: string, step: number) {
  const [openHour, openMinute] = opensAt.split(":").map(Number); const [closeHour, closeMinute] = closesAt.split(":").map(Number);
  const result: { value: string; label: string }[] = [];
  for (let minutes = openHour * 60 + openMinute; minutes < closeHour * 60 + closeMinute; minutes += step) {
    const time = `${String(Math.floor(minutes / 60)).padStart(2, "0")}:${String(minutes % 60).padStart(2, "0")}`;
    const utc = fromZonedTime(`${date}T${time}:00`, APP_TIME_ZONE);
    if (utc > new Date()) result.push({ value: utc.toISOString(), label: time });
  }
  return result;
}
