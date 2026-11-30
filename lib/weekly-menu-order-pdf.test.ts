// @vitest-environment node

import { writeFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import type { WeeklyMenuOrder, WeeklyMenuOrderItem } from "@/lib/domain";
import { renderKitchenDailyMenuPdf, renderWeeklyMenuOrderPdf, weeklyMenuQuantityLabel } from "@/lib/weekly-menu-order-pdf";
import { weeklyMenuSchema } from "@/lib/weekly-menu-schema";

const menu = weeklyMenuSchema.parse({
  ementa: "Semana 49 - 30/11 a 05/12",
  dataReferencia: "2026-11-30",
  ultimaAtualizacao: "2026-11-30T11:06:52.084+00:00",
  categorias: [
    { key: "sopa", label: "Sopa" },
    { key: "carne", label: "Carne" },
    { key: "peixe", label: "Peixe" },
    { key: "vegetariano", label: "Vegetariano" },
    { key: "acompanhamento", label: "Acompanhamento" },
  ],
  dias: [
    {
      dia: "segunda", diaLabel: "Segunda-feira", pratos: {
        sopa: ["Creme de Cenoura"], carne: ["Panados de Frango", "Iscas de Novilho", "Hambúrgueres com Cogumelos"],
        peixe: ["Filetes de Peixe-Galo", "Arroz de Tamboril e Camarão", "Bacalhau Espiritual"], vegetariano: ["Rocambole de Espinafres com Legumes"],
        acompanhamento: ["Arroz Branco", "Brócolos Salteados", "Batatas salteadas com coentro", "Arroz de Coentros e Cenoura"],
      },
    },
    {
      dia: "terca", diaLabel: "Terça-feira", pratos: {
        sopa: ["Sopa de Agrião"], carne: ["Panados de Frango", "Picanha no Alho", "Chilli de Carne"],
        peixe: ["Filetes de Peixe-Galo", "Lulas Estufadas com Natas", "Bacalhau com Broa e Grelos"], vegetariano: ["Quinoa com manga e espinafres"],
        acompanhamento: ["Arroz Branco", "Feijão Preto"],
      },
    },
    {
      dia: "quarta", diaLabel: "Quarta-feira", pratos: {
        sopa: ["Creme de Alho Francês"], carne: ["Panados de Frango", "Caril de Frango", "Lombinhos de Porco com Mostarda"],
        peixe: ["Filetes de Peixe-Galo", "Bacalhau à Brás", "Moqueca de Peixe com Camarão"], vegetariano: ["Ovos à la tripe"],
        acompanhamento: ["Arroz Branco", "Feijão Verde Salteado"],
      },
    },
    {
      dia: "quinta", diaLabel: "Quinta-feira", pratos: {
        sopa: ["Sopa Camponesa"], carne: ["Panados de Frango", "Bifes de Lombo Vaca com Cogumelos", "Jardineira de Carne"],
        peixe: ["Filetes de Peixe-Galo", "Bacalhau com Espargos Verdes", "Crepe de Camarão"], vegetariano: [],
        acompanhamento: ["Arroz Branco", "Salada Caprese", "Legumes Gratinados"],
      },
    },
    {
      dia: "sexta", diaLabel: "Sexta-feira", pratos: {
        sopa: ["Sopa de Tomate à Antiga"], carne: ["Panados de Frango", "Arroz de Pato", "Feijoada à Transmontana"],
        peixe: ["Filetes de Peixe-Galo", "Bacalhau das Olguinhas", "Camarão na Moranga"], vegetariano: ["Legumes à brás"],
        acompanhamento: ["Arroz Branco", "Salada de Couve Roxa, Maionese de Lima e Manga"],
      },
    },
    {
      dia: "sabado", diaLabel: "Sábado", pratos: {
        sopa: [], carne: ["Bifes de Cebolada", "Rolo de Carne com Farinheira"], peixe: ["Folhado de Bacalhau", "Lulas Guisadas"],
        vegetariano: ["Pie de Legumes"], acompanhamento: ["Arroz Branco", "Batata Doce Salteada"],
      },
    },
  ],
});

function item(overrides: Partial<WeeklyMenuOrderItem> = {}): WeeklyMenuOrderItem {
  return {
    id: "item", order_id: "order", day_key: "segunda", day_label: "Segunda-feira", category_key: "sopa", category_label: "Sopa",
    dish_name: "Creme de Cenoura", box_p_quantity: 0, box_m_quantity: 0, pirex_quantity: null, unit_quantity: null,
    not_required: true, position: 0, ...overrides,
  };
}

function completeOrder(storeId = "store", modeOffset = 0): WeeklyMenuOrder {
  let position = 0;
  const items = menu.dias.flatMap((day) => menu.categorias.flatMap((category) => (day.pratos[category.key] ?? []).map((dishName) => {
    const mode = (position + modeOffset) % 4;
    const current = item({
      id: `item-${storeId}-${position}`,
      order_id: `order-${storeId}`,
      day_key: day.dia,
      day_label: day.diaLabel,
      category_key: category.key,
      category_label: category.label,
      dish_name: dishName,
      not_required: mode === 3,
      box_p_quantity: mode === 0 ? 2 : 0,
      box_m_quantity: mode === 0 ? 1 : 0,
      pirex_quantity: mode === 1 ? 2 : null,
      unit_quantity: mode === 2 ? 5 : null,
      position,
    });
    position += 1;
    return current;
  })));
  return {
    id: `order-${storeId}`,
    store_id: storeId,
    reference_date: menu.dataReferencia,
    menu_title: menu.ementa,
    source_updated_at: menu.ultimaAtualizacao,
    created_at: "2026-11-30T10:00:00Z",
    updated_at: "2026-11-30T11:00:00Z",
    items,
  };
}

describe("weekly menu order PDF", () => {
  it("formats every supported quantity mode", () => {
    expect(weeklyMenuQuantityLabel(undefined)).toBe("-");
    expect(weeklyMenuQuantityLabel(item())).toBe("Não necessário");
    expect(weeklyMenuQuantityLabel(item({ not_required: false, unit_quantity: 4 }))).toBe("4 un.");
    expect(weeklyMenuQuantityLabel(item({ not_required: false, pirex_quantity: 2 }))).toBe("2 Pirex");
    expect(weeklyMenuQuantityLabel(item({ not_required: false, box_p_quantity: 3, box_m_quantity: 1 }))).toBe("P 3 · M 1");
  });

  it("renders a realistic six-day order as a PDF", async () => {
    const pdf = await renderWeeklyMenuOrderPdf({
      menu,
      order: completeOrder(),
      storeName: "Loja da Boavista",
      storeAddress: "Avenida da Boavista, Porto",
      generatedAt: "2026-11-30T11:30:00Z",
    });

    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(pdf.length).toBeGreaterThan(20_000);
    if (process.env.WEEKLY_MENU_PDF_OUTPUT) await writeFile(process.env.WEEKLY_MENU_PDF_OUTPUT, pdf);
  });

  it("renders both stores side by side on a landscape page for the selected day", async () => {
    const pdf = await renderKitchenDailyMenuPdf({
      menu,
      orders: [completeOrder("boavista"), completeOrder("matosinhos", 1)],
      stores: [
        { id: "boavista", name: "Loja da Boavista" },
        { id: "matosinhos", name: "Loja de Matosinhos" },
      ],
      dayKey: "segunda",
      generatedAt: "2026-11-30T11:30:00Z",
    });

    expect(pdf.subarray(0, 4).toString()).toBe("%PDF");
    expect(pdf.length).toBeGreaterThan(20_000);
    if (process.env.KITCHEN_WEEKLY_MENU_PDF_OUTPUT) await writeFile(process.env.KITCHEN_WEEKLY_MENU_PDF_OUTPUT, pdf);
  });
});
