import "server-only";

/**
 * Passes a webhook on to the loyalty app, which sends promotions from the same number. Meta only
 * calls one address per number. The body and signature go unchanged, so that the loyalty app can
 * check them with the same app secret. Throws when it was not received, so that Meta sends it again.
 */
export async function forwardWhatsAppWebhook(body: string, signature: string) {
  const url = process.env.WHATSAPP_FORWARD_URL;
  if (!url) return;
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-Hub-Signature-256": signature },
    body,
    signal: AbortSignal.timeout(10_000),
  });
  if (!response.ok) throw new Error(`Loyalty app answered with HTTP ${response.status}`);
}
