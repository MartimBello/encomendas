import { requireProfile } from "@/lib/auth";
import { getWeeklyMenuOrder } from "@/lib/data";
import { getWeeklyMenu } from "@/lib/weekly-menu";
import { renderWeeklyMenuOrderPdf } from "@/lib/weekly-menu-order-pdf";

export const runtime = "nodejs";

function error(message: string, status: number) {
  return Response.json({ error: message }, { status, headers: { "Cache-Control": "private, no-store" } });
}

export async function GET() {
  const profile = await requireProfile(["store"]);
  if (!profile.location) return error("O utilizador não está associado a uma loja.", 422);

  const menu = await getWeeklyMenu();
  const order = await getWeeklyMenuOrder(menu.dataReferencia);
  if (!order) return error("Guarde a encomenda antes de imprimir.", 404);

  const pdf = await renderWeeklyMenuOrderPdf({
    menu,
    order,
    storeName: profile.location.name,
    storeAddress: profile.location.address,
    generatedAt: new Date().toISOString(),
  });
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="ementa-${menu.dataReferencia}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
