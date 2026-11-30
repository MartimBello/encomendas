import { requireProfile } from "@/lib/auth";
import { getWeeklyMenuOrdersForKitchen } from "@/lib/data";
import { getWeeklyMenu } from "@/lib/weekly-menu";
import { renderKitchenWeeklyMenuPdf } from "@/lib/weekly-menu-order-pdf";

export const runtime = "nodejs";

export async function GET() {
  await requireProfile(["kitchen"]);
  const menu = await getWeeklyMenu();
  const { orders, stores } = await getWeeklyMenuOrdersForKitchen(menu.dataReferencia);
  const pdf = await renderKitchenWeeklyMenuPdf({ menu, orders, stores, generatedAt: new Date().toISOString() });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="ementa-lojas-${menu.dataReferencia}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
