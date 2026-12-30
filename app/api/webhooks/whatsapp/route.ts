import type { Json } from "@/lib/database.types";
import { createAdminClient } from "@/lib/supabase/admin";
import { forwardWhatsAppWebhook } from "@/lib/whatsapp-forwarding";
import {
  extractWhatsAppWebhook,
  secretsMatch,
  sha256Hex,
  verifyMetaSignature,
} from "@/lib/whatsapp-webhooks";

export const runtime = "nodejs";

const MAX_WEBHOOK_BYTES = 3 * 1024 * 1024;
const TEMPLATE_STATUSES = new Set([
  "APPROVED",
  "IN_APPEAL",
  "PENDING",
  "REJECTED",
  "PENDING_DELETION",
  "DELETED",
  "DISABLED",
  "PAUSED",
  "LIMIT_EXCEEDED",
  "ARCHIVED",
]);

export function GET(request: Request) {
  const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;
  if (!verifyToken) return new Response("Webhook verification is not configured.", { status: 503 });

  const searchParams = new URL(request.url).searchParams;
  const mode = searchParams.get("hub.mode");
  const token = searchParams.get("hub.verify_token");
  const challenge = searchParams.get("hub.challenge");

  if (mode !== "subscribe" || !token || challenge === null || !secretsMatch(token, verifyToken)) {
    return new Response("Forbidden", { status: 403 });
  }

  return new Response(challenge, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function POST(request: Request) {
  const appSecret = process.env.WHATSAPP_APP_SECRET;
  if (!appSecret) return new Response("Webhook signature verification is not configured.", { status: 503 });

  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_WEBHOOK_BYTES) {
    return new Response("Payload too large.", { status: 413 });
  }

  const body = await request.text();
  if (Buffer.byteLength(body, "utf8") > MAX_WEBHOOK_BYTES) {
    return new Response("Payload too large.", { status: 413 });
  }

  const signature = request.headers.get("x-hub-signature-256");
  if (!signature || !verifyMetaSignature(body, signature, appSecret)) {
    return new Response("Invalid signature.", { status: 401 });
  }

  let payload: NonNullable<Json>;
  try {
    const parsed = JSON.parse(body) as Json;
    if (parsed === null) return new Response("Invalid JSON payload.", { status: 400 });
    payload = parsed;
  } catch {
    return new Response("Invalid JSON.", { status: 400 });
  }

  const admin = createAdminClient();
  if (!admin) return new Response("Webhook storage is not configured.", { status: 503 });

  const payloadHash = sha256Hex(body);
  const extracted = extractWhatsAppWebhook(payload);
  const { error: eventError } = await admin.from("whatsapp_webhook_events").upsert({
    payload_hash: payloadHash,
    waba_ids: extracted.wabaIds,
    payload,
  }, {
    onConflict: "payload_hash",
    ignoreDuplicates: true,
  });

  if (eventError) {
    console.error("Could not store WhatsApp webhook delivery", eventError.message);
    return new Response("Could not store webhook.", { status: 500 });
  }

  try {
    if (extracted.messages.length > 0) {
      const { error } = await admin.from("whatsapp_messages").upsert(extracted.messages, {
        onConflict: "provider_message_id",
      });
      if (error) throw error;
    }

    for (const status of extracted.statuses) {
      const { error } = await admin.rpc("record_whatsapp_message_status", {
        p_event_key: status.event_key,
        p_provider_message_id: status.provider_message_id,
        p_phone_number_id: status.phone_number_id,
        p_recipient_key: status.recipient_key,
        p_recipient_user_id: status.recipient_user_id,
        p_recipient_phone: status.recipient_phone,
        p_recipient_participant_user_id: status.recipient_participant_user_id,
        p_recipient_participant_phone: status.recipient_participant_phone,
        p_status: status.status,
        p_status_timestamp: status.status_timestamp,
        p_conversation_id: status.conversation_id,
        p_pricing_category: status.pricing_category,
        p_payload: status.payload,
      });
      if (error) throw error;
    }

    const configuredWabaId = process.env.WHATSAPP_BUSINESS_ACCOUNT_ID;
    for (const update of extracted.templateStatusUpdates) {
      if (!TEMPLATE_STATUSES.has(update.status)) continue;
      if (configuredWabaId && update.waba_id !== configuredWabaId) continue;
      let query = admin
        .from("whatsapp_message_templates")
        .update({
          status: update.status,
          rejection_reason: update.status === "REJECTED" ? update.rejection_reason : null,
          last_synced_at: new Date().toISOString(),
        });
      if (update.provider_template_id) {
        query = query.eq("provider_template_id", update.provider_template_id);
      } else if (update.template_name && update.template_language) {
        query = query
          .eq("name", update.template_name)
          .eq("language", update.template_language);
      } else {
        continue;
      }
      const { error } = await query;
      if (error) throw error;
    }

    const { error: processedError } = await admin
      .from("whatsapp_webhook_events")
      .update({ processed_at: new Date().toISOString(), processing_error: null })
      .eq("payload_hash", payloadHash);
    if (processedError) throw processedError;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unknown processing error";
    console.error("Could not process WhatsApp webhook delivery", message);
    await admin
      .from("whatsapp_webhook_events")
      .update({ processing_error: message.slice(0, 1000) })
      .eq("payload_hash", payloadHash);
    return new Response("Could not process webhook.", { status: 500 });
  }

  try {
    await forwardWhatsAppWebhook(body, signature);
  } catch (error) {
    // Everything above is safe to repeat, so Meta can send this webhook again.
    console.error("Could not forward WhatsApp webhook", error instanceof Error ? error.message : "Unknown error");
    return new Response("Could not forward webhook.", { status: 502 });
  }

  return new Response("EVENT_RECEIVED", { status: 200 });
}
