import { readFileSync } from "node:fs";
import { join } from "node:path";
import PDFDocument from "pdfkit";
import type { Location, WeeklyMenuOrder, WeeklyMenuOrderItem } from "@/lib/domain";
import type { WeeklyMenu } from "@/lib/weekly-menu-schema";

const regularFont = readFileSync(join(process.cwd(), "assets/fonts/NotoSans-Regular.ttf"));
const boldFont = readFileSync(join(process.cwd(), "assets/fonts/NotoSans-Bold.ttf"));

const palette = {
  ink: "#17211e",
  muted: "#5e6b67",
  primary: "#4a7366",
  border: "#dce3df",
  soft: "#edf0ee",
  paper: "#ffffff",
};

const margin = 26;
const columnGap = 10;
const quantityWidth = 68;

type PdfDay = WeeklyMenu["dias"][number];

export type WeeklyMenuOrderPdfInput = {
  menu: WeeklyMenu;
  order: WeeklyMenuOrder;
  storeName: string;
  storeAddress?: string;
  generatedAt: string;
};

export type KitchenWeeklyMenuPdfInput = {
  menu: WeeklyMenu;
  orders: WeeklyMenuOrder[];
  stores: Pick<Location, "id" | "name">[];
  generatedAt: string;
};

function printable(value: string) {
  return value.replace(/[\u2011\u2013\u2014]/g, "-");
}

function collectDocument(doc: PDFKit.PDFDocument) {
  return new Promise<Buffer>((resolve, reject) => {
    const chunks: Buffer[] = [];
    doc.on("data", (chunk: Buffer) => chunks.push(chunk));
    doc.on("end", () => resolve(Buffer.concat(chunks)));
    doc.on("error", reject);
  });
}

function itemKey(dayKey: string, categoryKey: string, dishName: string) {
  return `${dayKey}\u001f${categoryKey}\u001f${dishName}`;
}

export function weeklyMenuQuantityLabel(item: WeeklyMenuOrderItem | undefined) {
  if (!item) return "-";
  if (item.not_required) return "Não necessário";
  if (item.unit_quantity !== null) return `${item.unit_quantity} un.`;
  if (item.pirex_quantity !== null) return `${item.pirex_quantity} Pirex`;
  return [
    item.box_p_quantity > 0 ? `P ${item.box_p_quantity}` : "",
    item.box_m_quantity > 0 ? `M ${item.box_m_quantity}` : "",
  ].filter(Boolean).join(" · ") || "-";
}

function compactQuantityLabel(item: WeeklyMenuOrderItem | undefined) {
  if (!item) return "-";
  if (item.not_required) return "Não";
  if (item.unit_quantity !== null) return `${item.unit_quantity} un.`;
  if (item.pirex_quantity !== null) return `${item.pirex_quantity} Px`;
  return [
    item.box_p_quantity > 0 ? `P${item.box_p_quantity}` : "",
    item.box_m_quantity > 0 ? `M${item.box_m_quantity}` : "",
  ].filter(Boolean).join(" ") || "-";
}

function dateLabel(referenceDate: string, offset: number) {
  const date = new Date(`${referenceDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return new Intl.DateTimeFormat("pt-PT", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "UTC" }).format(date);
}

function dateTimeLabel(value: string) {
  return new Intl.DateTimeFormat("pt-PT", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: "Europe/Lisbon",
  }).format(new Date(value));
}

function splitDays(days: PdfDay[], columnCount: number) {
  const daysPerColumn = Math.ceil(days.length / columnCount);
  return Array.from({ length: columnCount }, (_, index) => days.slice(index * daysPerColumn, (index + 1) * daysPerColumn));
}

function rowHeight(doc: PDFKit.PDFDocument, dishName: string, quantity: string, dishWidth: number, fontSize: number) {
  doc.font("Noto").fontSize(fontSize);
  return Math.max(fontSize + 5, Math.max(
    doc.heightOfString(printable(dishName), { width: dishWidth - 8 }),
    doc.heightOfString(printable(quantity), { width: quantityWidth - 8 }),
  ) + 4);
}

function dayHeight(
  doc: PDFKit.PDFDocument,
  menu: WeeklyMenu,
  day: PdfDay,
  items: Map<string, WeeklyMenuOrderItem>,
  columnWidth: number,
  fontSize: number,
) {
  const dishWidth = columnWidth - quantityWidth;
  let height = 21;
  for (const category of menu.categorias) {
    const dishes = day.pratos[category.key] ?? [];
    if (!dishes.length) continue;
    height += 13;
    for (const dishName of dishes) {
      const item = items.get(itemKey(day.dia, category.key, dishName));
      height += rowHeight(doc, dishName, weeklyMenuQuantityLabel(item), dishWidth, fontSize);
    }
  }
  return height;
}

function fittingFontSize(
  doc: PDFKit.PDFDocument,
  menu: WeeklyMenu,
  columns: PdfDay[][],
  items: Map<string, WeeklyMenuOrderItem>,
  columnWidth: number,
  availableHeight: number,
) {
  for (let fontSize = 7.25; fontSize >= 4.5; fontSize -= 0.25) {
    const tallest = Math.max(...columns.map((days) => days.reduce((total, day, index) => (
      total + dayHeight(doc, menu, day, items, columnWidth, fontSize) + (index > 0 ? 8 : 0)
    ), 0)));
    if (tallest <= availableHeight) return fontSize;
  }
  return 4.5;
}

function drawDay(
  doc: PDFKit.PDFDocument,
  menu: WeeklyMenu,
  day: PdfDay,
  dayIndex: number,
  items: Map<string, WeeklyMenuOrderItem>,
  x: number,
  y: number,
  columnWidth: number,
  fontSize: number,
) {
  const dishWidth = columnWidth - quantityWidth;
  doc.roundedRect(x, y, columnWidth, 21, 3).fill(palette.primary);
  doc.fillColor(palette.paper).font("NotoBold").fontSize(8).text(
    printable(day.diaLabel.replace("-feira", "")),
    x + 6,
    y + 6,
    { width: dishWidth - 10, lineBreak: false },
  );
  doc.font("Noto").fontSize(7).text(dateLabel(menu.dataReferencia, dayIndex), x + dishWidth, y + 6.5, {
    width: quantityWidth - 6,
    align: "right",
    lineBreak: false,
  });
  let cursorY = y + 21;

  for (const category of menu.categorias) {
    const dishes = day.pratos[category.key] ?? [];
    if (!dishes.length) continue;
    doc.rect(x, cursorY, columnWidth, 13).fillAndStroke(palette.soft, palette.border);
    doc.fillColor(palette.ink).font("NotoBold").fontSize(6.2).text(printable(category.label.toUpperCase()), x + 5, cursorY + 3.5, {
      width: columnWidth - 10,
      lineBreak: false,
    });
    cursorY += 13;

    for (const dishName of dishes) {
      const item = items.get(itemKey(day.dia, category.key, dishName));
      const quantity = weeklyMenuQuantityLabel(item);
      const height = rowHeight(doc, dishName, quantity, dishWidth, fontSize);
      doc.rect(x, cursorY, dishWidth, height).fillAndStroke(palette.paper, palette.border);
      doc.rect(x + dishWidth, cursorY, quantityWidth, height).fillAndStroke(palette.paper, palette.border);
      doc.fillColor(palette.ink).font("Noto").fontSize(fontSize).text(printable(dishName), x + 4, cursorY + 2.5, {
        width: dishWidth - 8,
      });
      doc.font(item ? "NotoBold" : "Noto").text(printable(quantity), x + dishWidth + 4, cursorY + 2.5, {
        width: quantityWidth - 8,
        align: "right",
      });
      cursorY += height;
    }
  }
  return cursorY;
}

function kitchenRowHeight(
  doc: PDFKit.PDFDocument,
  dishName: string,
  quantities: string[],
  dishWidth: number,
  storeWidth: number,
  fontSize: number,
) {
  doc.font("Noto").fontSize(fontSize);
  return Math.max(fontSize + 5, Math.max(
    doc.heightOfString(printable(dishName), { width: dishWidth - 8 }),
    ...quantities.map((quantity) => doc.heightOfString(printable(quantity), { width: storeWidth - 6 })),
  ) + 4);
}

function kitchenDayHeight(
  doc: PDFKit.PDFDocument,
  menu: WeeklyMenu,
  day: PdfDay,
  stores: KitchenWeeklyMenuPdfInput["stores"],
  itemsByStore: Map<string, Map<string, WeeklyMenuOrderItem>>,
  columnWidth: number,
  fontSize: number,
) {
  const storeWidth = Math.min(62, columnWidth * 0.45 / Math.max(1, stores.length));
  const dishWidth = columnWidth - storeWidth * stores.length;
  let height = 33;
  for (const category of menu.categorias) {
    const dishes = day.pratos[category.key] ?? [];
    if (!dishes.length) continue;
    height += 13;
    for (const dishName of dishes) {
      const key = itemKey(day.dia, category.key, dishName);
      const quantities = stores.map((store) => compactQuantityLabel(itemsByStore.get(store.id)?.get(key)));
      height += kitchenRowHeight(doc, dishName, quantities, dishWidth, storeWidth, fontSize);
    }
  }
  return height;
}

function fittingKitchenFontSize(
  doc: PDFKit.PDFDocument,
  menu: WeeklyMenu,
  columns: PdfDay[][],
  stores: KitchenWeeklyMenuPdfInput["stores"],
  itemsByStore: Map<string, Map<string, WeeklyMenuOrderItem>>,
  columnWidth: number,
  availableHeight: number,
) {
  for (let fontSize = 7; fontSize >= 4.5; fontSize -= 0.25) {
    const tallest = Math.max(...columns.map((days) => days.reduce((total, day, index) => (
      total + kitchenDayHeight(doc, menu, day, stores, itemsByStore, columnWidth, fontSize) + (index > 0 ? 8 : 0)
    ), 0)));
    if (tallest <= availableHeight) return fontSize;
  }
  return 4.5;
}

function storeLabel(name: string) {
  return name.replace(/^Loja (?:da|de|do|das|dos) /i, "").replace(/^Loja /i, "");
}

function drawKitchenDay(
  doc: PDFKit.PDFDocument,
  menu: WeeklyMenu,
  day: PdfDay,
  dayIndex: number,
  stores: KitchenWeeklyMenuPdfInput["stores"],
  itemsByStore: Map<string, Map<string, WeeklyMenuOrderItem>>,
  x: number,
  y: number,
  columnWidth: number,
  fontSize: number,
) {
  const storeWidth = Math.min(62, columnWidth * 0.45 / Math.max(1, stores.length));
  const dishWidth = columnWidth - storeWidth * stores.length;
  doc.roundedRect(x, y, columnWidth, 21, 3).fill(palette.primary);
  doc.fillColor(palette.paper).font("NotoBold").fontSize(8).text(
    printable(day.diaLabel.replace("-feira", "")),
    x + 6,
    y + 6,
    { width: dishWidth - 10, lineBreak: false },
  );
  doc.font("Noto").fontSize(7).text(dateLabel(menu.dataReferencia, dayIndex), x + dishWidth, y + 6.5, {
    width: columnWidth - dishWidth - 6,
    align: "right",
    lineBreak: false,
  });
  let cursorY = y + 21;
  doc.rect(x, cursorY, dishWidth, 12).fillAndStroke(palette.paper, palette.border);
  doc.fillColor(palette.muted).font("NotoBold").fontSize(5.5).text("PRATO", x + 4, cursorY + 3.5, {
    width: dishWidth - 8,
    lineBreak: false,
  });
  stores.forEach((store, storeIndex) => {
    const storeX = x + dishWidth + storeIndex * storeWidth;
    doc.rect(storeX, cursorY, storeWidth, 12).fillAndStroke(palette.paper, palette.border);
    doc.fillColor(palette.muted).font("NotoBold").fontSize(5.2).text(printable(storeLabel(store.name)), storeX + 3, cursorY + 3.5, {
      width: storeWidth - 6,
      align: "center",
      ellipsis: true,
      lineBreak: false,
    });
  });
  cursorY += 12;

  for (const category of menu.categorias) {
    const dishes = day.pratos[category.key] ?? [];
    if (!dishes.length) continue;
    doc.rect(x, cursorY, columnWidth, 13).fillAndStroke(palette.soft, palette.border);
    doc.fillColor(palette.ink).font("NotoBold").fontSize(6.2).text(printable(category.label.toUpperCase()), x + 5, cursorY + 3.5, {
      width: columnWidth - 10,
      lineBreak: false,
    });
    cursorY += 13;

    for (const dishName of dishes) {
      const key = itemKey(day.dia, category.key, dishName);
      const quantities = stores.map((store) => compactQuantityLabel(itemsByStore.get(store.id)?.get(key)));
      const height = kitchenRowHeight(doc, dishName, quantities, dishWidth, storeWidth, fontSize);
      doc.rect(x, cursorY, dishWidth, height).fillAndStroke(palette.paper, palette.border);
      doc.fillColor(palette.ink).font("Noto").fontSize(fontSize).text(printable(dishName), x + 4, cursorY + 2.5, {
        width: dishWidth - 8,
      });
      quantities.forEach((quantity, storeIndex) => {
        const storeX = x + dishWidth + storeIndex * storeWidth;
        doc.rect(storeX, cursorY, storeWidth, height).fillAndStroke(palette.paper, palette.border);
        doc.fillColor(palette.ink).font(quantity === "-" ? "Noto" : "NotoBold").fontSize(fontSize).text(printable(quantity), storeX + 3, cursorY + 2.5, {
          width: storeWidth - 6,
          align: "center",
        });
      });
      cursorY += height;
    }
  }
  return cursorY;
}

export async function renderWeeklyMenuOrderPdf({ menu, order, storeName, storeAddress, generatedAt }: WeeklyMenuOrderPdfInput) {
  const doc = new PDFDocument({
    autoFirstPage: false,
    compress: true,
    layout: "landscape",
    margin,
    size: "A4",
    info: {
      Title: `Ementa semanal - ${storeName}`,
      Author: "Encomendas",
      Subject: menu.ementa,
    },
  });
  doc.registerFont("Noto", regularFont);
  doc.registerFont("NotoBold", boldFont);
  const result = collectDocument(doc);
  doc.addPage();

  const pageWidth = doc.page.width;
  const pageHeight = doc.page.height;
  const items = new Map((order.items ?? []).map((item) => [itemKey(item.day_key, item.category_key, item.dish_name), item]));
  const totalDishes = menu.dias.reduce((total, day) => total + menu.categorias.reduce((dayTotal, category) => dayTotal + (day.pratos[category.key] ?? []).length, 0), 0);
  const decidedDishes = [...items.values()].filter((item) => item.not_required || item.unit_quantity !== null || item.pirex_quantity !== null || item.box_p_quantity > 0 || item.box_m_quantity > 0).length;

  doc.fillColor(palette.ink).font("NotoBold").fontSize(17).text("Encomenda da ementa semanal", margin, margin, {
    width: pageWidth - margin * 2 - 220,
    lineBreak: false,
  });
  doc.fillColor(palette.primary).fontSize(10).text(printable(storeName), margin, margin + 24, {
    width: pageWidth - margin * 2 - 220,
    lineBreak: false,
  });
  if (storeAddress) {
    doc.fillColor(palette.muted).font("Noto").fontSize(7).text(printable(storeAddress), margin, margin + 39, {
      width: pageWidth - margin * 2 - 220,
      lineBreak: false,
    });
  }
  doc.fillColor(palette.ink).font("NotoBold").fontSize(9).text(printable(menu.ementa), pageWidth - margin - 220, margin + 1, {
    width: 220,
    align: "right",
    lineBreak: false,
  });
  doc.fillColor(palette.muted).font("Noto").fontSize(7).text(
    `${decidedDishes} de ${totalDishes} pratos decididos\nGuardado em ${dateTimeLabel(order.updated_at)}\nGerado em ${dateTimeLabel(generatedAt)}`,
    pageWidth - margin - 220,
    margin + 18,
    { width: 220, align: "right" },
  );
  const ruleY = margin + 61;
  doc.moveTo(margin, ruleY).lineTo(pageWidth - margin, ruleY).strokeColor(palette.primary).lineWidth(1.4).stroke();

  const contentTop = ruleY + 9;
  const footerTop = pageHeight - margin - 12;
  const availableHeight = footerTop - contentTop;
  const columnCount = Math.min(3, Math.max(1, Math.ceil(menu.dias.length / 2)));
  const columns = splitDays(menu.dias, columnCount);
  const columnWidth = (pageWidth - margin * 2 - columnGap * (columnCount - 1)) / columnCount;
  const fontSize = fittingFontSize(doc, menu, columns, items, columnWidth, availableHeight);

  columns.forEach((days, columnIndex) => {
    const x = margin + columnIndex * (columnWidth + columnGap);
    let y = contentTop;
    for (const day of days) {
      const dayIndex = menu.dias.indexOf(day);
      y = drawDay(doc, menu, day, dayIndex, items, x, y, columnWidth, fontSize) + 8;
    }
  });

  doc.moveTo(margin, footerTop - 4).lineTo(pageWidth - margin, footerTop - 4).strokeColor(palette.border).lineWidth(0.6).stroke();
  doc.fillColor(palette.muted).font("Noto").fontSize(6.5).text("P/M: caixas pequenas/médias · Pirex: tabuleiros · -: por decidir", margin, footerTop, {
    width: pageWidth - margin * 2,
    lineBreak: false,
  });

  doc.end();
  return result;
}

export async function renderKitchenWeeklyMenuPdf({ menu, orders, stores, generatedAt }: KitchenWeeklyMenuPdfInput) {
  const doc = new PDFDocument({
    autoFirstPage: false,
    compress: true,
    layout: "landscape",
    margin,
    size: "A4",
    info: {
      Title: "Ementa semanal - encomendas das lojas",
      Author: "Encomendas",
      Subject: menu.ementa,
    },
  });
  doc.registerFont("Noto", regularFont);
  doc.registerFont("NotoBold", boldFont);
  const result = collectDocument(doc);
  doc.addPage();

  const pageWidth = doc.page.width;
  const pageHeight = doc.page.height;
  const itemsByStore = new Map(orders.map((order) => [
    order.store_id,
    new Map((order.items ?? []).map((item) => [itemKey(item.day_key, item.category_key, item.dish_name), item])),
  ]));

  doc.fillColor(palette.ink).font("NotoBold").fontSize(17).text("Ementa semanal - encomendas das lojas", margin, margin, {
    width: pageWidth - margin * 2 - 220,
    lineBreak: false,
  });
  doc.fillColor(palette.primary).fontSize(10).text(`${orders.length} de ${stores.length} lojas enviaram a encomenda`, margin, margin + 24, {
    width: pageWidth - margin * 2 - 220,
    lineBreak: false,
  });
  doc.fillColor(palette.ink).font("NotoBold").fontSize(9).text(printable(menu.ementa), pageWidth - margin - 220, margin + 1, {
    width: 220,
    align: "right",
    lineBreak: false,
  });
  doc.fillColor(palette.muted).font("Noto").fontSize(7).text(`Gerado em ${dateTimeLabel(generatedAt)}`, pageWidth - margin - 220, margin + 20, {
    width: 220,
    align: "right",
    lineBreak: false,
  });
  const ruleY = margin + 49;
  doc.moveTo(margin, ruleY).lineTo(pageWidth - margin, ruleY).strokeColor(palette.primary).lineWidth(1.4).stroke();

  const contentTop = ruleY + 9;
  const footerTop = pageHeight - margin - 12;
  const availableHeight = footerTop - contentTop;
  const columnCount = Math.min(3, Math.max(1, Math.ceil(menu.dias.length / 2)));
  const columns = splitDays(menu.dias, columnCount);
  const columnWidth = (pageWidth - margin * 2 - columnGap * (columnCount - 1)) / columnCount;
  const fontSize = fittingKitchenFontSize(doc, menu, columns, stores, itemsByStore, columnWidth, availableHeight);

  columns.forEach((days, columnIndex) => {
    const x = margin + columnIndex * (columnWidth + columnGap);
    let y = contentTop;
    for (const day of days) {
      const dayIndex = menu.dias.indexOf(day);
      y = drawKitchenDay(doc, menu, day, dayIndex, stores, itemsByStore, x, y, columnWidth, fontSize) + 8;
    }
  });

  doc.moveTo(margin, footerTop - 4).lineTo(pageWidth - margin, footerTop - 4).strokeColor(palette.border).lineWidth(0.6).stroke();
  doc.fillColor(palette.muted).font("Noto").fontSize(6.5).text("P/M: caixas pequenas/médias · Px: Pirex · un.: unidades · Não: não necessário · -: por decidir", margin, footerTop, {
    width: pageWidth - margin * 2,
    lineBreak: false,
  });

  doc.end();
  return result;
}
