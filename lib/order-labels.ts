import type { Order, OrderItem } from "@/lib/domain";
import { ITEMS_PER_LABEL, labelCountForItems } from "@/lib/label-layout";
import { formatItemQuantity, formatProductName } from "@/lib/utils";

const LABEL_WIDTH_MM = 60;
const LABEL_LENGTH_MM = 140;
const BARCODE_TOP_OFFSET_MM = 30;
const BARCODE_HEIGHT_MM = 8.5;
export const DEFAULT_LABEL_PRINTER_DPI = 300;

export class LabelGenerationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "LabelGenerationError";
  }
}

function normalizeUnit(value: string | undefined) {
  return (value ?? "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
}

function weightToGrams(value: number, unit: string | undefined) {
  const normalized = normalizeUnit(unit);
  if (["kg", "quilo", "quilos", "quilograma", "quilogramas"].includes(normalized)) return value * 1_000;
  if (["g", "gr", "grama", "gramas"].includes(normalized)) return value;
  throw new LabelGenerationError(`A unidade de peso “${unit || "—"}” não pode ser convertida para o código de barras.`);
}

export function getItemBarcodeValue(item: OrderItem) {
  if (item.unit_weights?.length) {
    return Math.round(weightToGrams(item.unit_weights.reduce((total, weight) => total + Number(weight), 0), item.unit_weight_label));
  }

  const unit = normalizeUnit(item.unit_label);
  if (["kg", "quilo", "quilos", "quilograma", "quilogramas", "g", "gr", "grama", "gramas"].includes(unit)) {
    return Math.round(weightToGrams(Number(item.quantity), item.unit_label));
  }

  // Non-weight quantities use three decimal places: one unit is encoded as 01000.
  return Math.round(Number(item.quantity) * 1_000);
}

export function ean13CheckDigit(data: string) {
  if (!/^\d{12}$/.test(data)) throw new LabelGenerationError("Os dados EAN-13 devem ter 12 algarismos antes do dígito de controlo.");
  const sum = [...data].reduce((total, digit, index) => total + Number(digit) * (index % 2 === 0 ? 1 : 3), 0);
  return String((10 - (sum % 10)) % 10);
}

export function itemBarcode(item: OrderItem) {
  const code = item.barcode_product_code;
  if (!code || !/^\d{3}$/.test(code)) {
    throw new LabelGenerationError(`O artigo “${formatProductName(item.product_name, item.variation_name)}” não tem um código de etiqueta com 3 algarismos.`);
  }
  const encodedValue = getItemBarcodeValue(item);
  if (!Number.isSafeInteger(encodedValue) || encodedValue < 0 || encodedValue > 99_999) {
    throw new LabelGenerationError(`A quantidade ou o peso de “${formatProductName(item.product_name, item.variation_name)}” excede o limite de 5 algarismos da etiqueta.`);
  }
  const data = `29${code.padStart(5, "0")}${String(encodedValue).padStart(5, "0")}`;
  return { data, full: `${data}${ean13CheckDigit(data)}`, encodedValue };
}

function zplText(value: string, maximumLength: number) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[\^~\\\x00-\x1f\x7f]/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, maximumLength);
}

function dots(mm: number, dpi: number) {
  return Math.round(mm * (dpi === 300 ? 12 : 8));
}

export function labelOrderReference(orderNumber: string) {
  return orderNumber.match(/(\d+)$/)?.[1] ?? orderNumber;
}

function labelSection(orderNumber: string, item: OrderItem, index: number, dpi: number) {
  const sectionTop = (LABEL_LENGTH_MM / ITEMS_PER_LABEL) * index;
  const barcode = itemBarcode(item);
  const product = zplText(formatProductName(item.product_name, item.variation_name), 54);
  const quantity = zplText(`Qtd: ${formatItemQuantity(item)}`, 60);
  const contentWidth = dots(54, dpi);
  const moduleWidth = dpi >= 300 ? 2 : 1;
  const barcodeLeft = dpi >= 300 ? 22 : 24;

  return [
    `^FO${dots(3, dpi)},${dots(sectionTop + 1.5, dpi)}^A0N,${dots(8, dpi)},${dots(7.2, dpi)}^FD${zplText(labelOrderReference(orderNumber), 12)}^FS`,
    `^FO${dots(3, dpi)},${dots(sectionTop + 11, dpi)}^A0N,${dots(5, dpi)},${dots(3.6, dpi)}^FB${contentWidth},2,${dots(0.5, dpi)},L,0^FD${product}^FS`,
    `^FO${dots(3, dpi)},${dots(sectionTop + 23, dpi)}^A0N,${dots(5, dpi)},${dots(4, dpi)}^FD${quantity}^FS`,
    `^BY${moduleWidth},2,${dots(BARCODE_HEIGHT_MM, dpi)}`,
    `^FO${dots(barcodeLeft, dpi)},${dots(sectionTop + BARCODE_TOP_OFFSET_MM, dpi)}^BEN,${dots(BARCODE_HEIGHT_MM, dpi)},Y,N^FD${barcode.data}^FS`,
    ...(index < ITEMS_PER_LABEL - 1
      ? [`^FO${dots(2, dpi)},${dots(sectionTop + LABEL_LENGTH_MM / ITEMS_PER_LABEL, dpi)}^GB${dots(56, dpi)},1,1^FS`]
      : []),
  ].join("\n");
}

type LabelEntry = {
  orderNumber: string;
  item: OrderItem;
};

function assertSupportedDpi(dpi: number) {
  if (![203, 300].includes(dpi)) throw new LabelGenerationError("A resolução da impressora tem de ser 203 ou 300 dpi.");
}

function renderLabels(entries: LabelEntry[], dpi: number) {
  const labels: string[] = [];
  for (let offset = 0; offset < entries.length; offset += ITEMS_PER_LABEL) {
    const pageEntries = entries.slice(offset, offset + ITEMS_PER_LABEL);
    labels.push([
      "^XA",
      "^CI27",
      "^MNY",
      "^MMT",
      `^PW${dots(LABEL_WIDTH_MM, dpi)}`,
      `^LL${dots(LABEL_LENGTH_MM, dpi)}`,
      "^LH0,0",
      ...pageEntries.map((entry, index) => labelSection(entry.orderNumber, entry.item, index, dpi)),
      "^PQ1,0,1,N",
      "^XZ",
    ].join("\n"));
  }

  return { zpl: labels.join("\n"), labelCount: labelCountForItems(entries.length) };
}

export function generateOrderLabelsZpl(order: Pick<Order, "order_number" | "revision">, dpi = DEFAULT_LABEL_PRINTER_DPI) {
  assertSupportedDpi(dpi);
  const items = order.revision?.items ?? [];
  if (!items.length) throw new LabelGenerationError("A encomenda não tem artigos para imprimir.");

  // Validate every line before returning any printable data.
  items.forEach(itemBarcode);
  return renderLabels(items.map((item) => ({ orderNumber: order.order_number, item })), dpi);
}

export function generateOrdersLabelsZpl(orders: Pick<Order, "order_number" | "revision">[], dpi = DEFAULT_LABEL_PRINTER_DPI) {
  if (!orders.length) throw new LabelGenerationError("Selecione pelo menos uma encomenda para imprimir.");
  assertSupportedDpi(dpi);

  const entries = orders.flatMap((order) => {
    const items = order.revision?.items ?? [];
    try {
      if (!items.length) throw new LabelGenerationError("A encomenda não tem artigos para imprimir.");
      items.forEach(itemBarcode);
    } catch (error) {
      if (error instanceof LabelGenerationError) {
        throw new LabelGenerationError(`Encomenda ${order.order_number}: ${error.message}`);
      }
      throw error;
    }
    return items.map((item) => ({ orderNumber: order.order_number, item }));
  });
  const batch = renderLabels(entries, dpi);

  return {
    ...batch,
    orderCount: orders.length,
  };
}
