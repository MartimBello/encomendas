import type { NextRequest } from "next/server";
import { requireProfile } from "@/lib/auth";
import { getWeeklyMenuOrdersForKitchen } from "@/lib/data";
import { getWeeklyMenu } from "@/lib/weekly-menu";
import { renderKitchenDailyMenuPdf } from "@/lib/weekly-menu-order-pdf";

export const runtime = "nodejs";

function error(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET(request: NextRequest) {
  await requireProfile(["kitchen"]);
  const menu = await getWeeklyMenu();
  const dayKey = request.nextUrl.searchParams.get("dia") ?? "";
  const dayIndex = menu.dias.findIndex((day) => day.dia === dayKey);
  if (dayIndex < 0) return error("Dia da ementa inválido.", 400);
  const { orders, stores } = await getWeeklyMenuOrdersForKitchen(menu.dataReferencia);
  const pdf = await renderKitchenDailyMenuPdf({ menu, orders, stores, dayKey, generatedAt: new Date().toISOString() });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="ementa-lojas-${dateForDay(menu.dataReferencia, dayIndex)}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}

function dateForDay(referenceDate: string, offset: number) {
  const date = new Date(`${referenceDate}T12:00:00Z`);
  date.setUTCDate(date.getUTCDate() + offset);
  return date.toISOString().slice(0, 10);
}
