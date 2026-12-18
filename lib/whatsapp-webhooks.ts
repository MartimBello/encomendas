import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import type { Json } from "@/lib/database.types";

type JsonRecord = { [key: string]: Json | undefined };

export interface WhatsAppIncomingMessage {
  provider_message_id: string;
  waba_id: string;
  phone_number_id: string;
  display_phone_number: string | null;
  sender_user_id: string | null;
  sender_phone: string | null;
  sender_name: string | null;
  message_type: string;
  message_text: string | null;
  message_timestamp: string;
  payload: NonNullable<Json>;
}

export interface WhatsAppMessageStatus {
  event_key: string;
  provider_message_id: string;
  phone_number_id: string;
  recipient_key: string;
  recipient_user_id: string | null;
  recipient_phone: string | null;
  recipient_participant_user_id: string | null;
  recipient_participant_phone: string | null;
  status: string;
  status_timestamp: string;
  conversation_id: string | null;
  pricing_category: string | null;
  payload: NonNullable<Json>;
}

export interface WhatsAppTemplateStatusUpdate {
  provider_template_id: string | null;
  waba_id: string;
  status: string;
  template_name: string | null;
  template_language: string | null;
  rejection_reason: string | null;
}

export interface ExtractedWhatsAppWebhook {
  wabaIds: string[];
  messages: WhatsAppIncomingMessage[];
  statuses: WhatsAppMessageStatus[];
  templateStatusUpdates: WhatsAppTemplateStatusUpdate[];
}

function isRecord(value: Json | undefined): value is JsonRecord {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function asRecord(value: Json | undefined): JsonRecord | null {
  return isRecord(value) ? value : null;
}

function asArray(value: Json | undefined): Json[] {
  return Array.isArray(value) ? value : [];
}

function asString(value: Json | undefined): string | null {
  return typeof value === "string" && value.length > 0 ? value : null;
}

function asIdentifier(value: Json | undefined): string | null {
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0) return String(value);
  return asString(value);
}

function unixTimestamp(value: Json | undefined): string | null {
  const raw = asString(value);
  if (!raw) return null;
  const seconds = Number(raw);
  if (!Number.isFinite(seconds) || seconds < 0) return null;
  return new Date(seconds * 1000).toISOString();
}

function nestedString(value: Json | undefined, ...path: string[]): string | null {
  let current = value;
  for (const key of path) {
    const record = asRecord(current);
    if (!record) return null;
    current = record[key];
  }
  return asString(current);
}

function messageText(message: JsonRecord): string | null {
  return nestedString(message.text, "body")
    ?? nestedString(message.button, "text")
    ?? nestedString(message.interactive, "button_reply", "title")
    ?? nestedString(message.interactive, "list_reply", "title");
}

function contactForMessage(contacts: Json[], senderUserId: string | null, senderPhone: string | null) {
  return contacts
    .map(asRecord)
    .find((contact) => contact && (
      (senderUserId && asString(contact.user_id) === senderUserId)
      || (senderPhone && asString(contact.wa_id) === senderPhone)
    )) ?? null;
}

function recipientKey(status: JsonRecord) {
  const participantUserId = asString(status.recipient_participant_user_id);
  if (participantUserId) return `user:${participantUserId}`;
  const participantPhone = asString(status.recipient_participant_id);
  if (participantPhone) return `phone:${participantPhone}`;
  const userId = asString(status.recipient_user_id);
  if (userId) return `user:${userId}`;
  const phone = asString(status.recipient_id);
  if (phone) return `phone:${phone}`;
  return "unknown";
}

export function sha256Hex(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

export function secretsMatch(actual: string, expected: string) {
  const actualBytes = Buffer.from(actual);
  const expectedBytes = Buffer.from(expected);
  return actualBytes.length === expectedBytes.length && timingSafeEqual(actualBytes, expectedBytes);
}

export function verifyMetaSignature(body: string, signatureHeader: string | null, appSecret: string) {
  if (!signatureHeader?.startsWith("sha256=")) return false;
  const supplied = signatureHeader.slice("sha256=".length);
  if (!/^[0-9a-f]{64}$/i.test(supplied)) return false;
  const expected = createHmac("sha256", appSecret).update(body).digest("hex");
  return secretsMatch(supplied.toLowerCase(), expected);
}

export function extractWhatsAppWebhook(payload: Json): ExtractedWhatsAppWebhook {
  const root = asRecord(payload);
  const wabaIds = new Set<string>();
  const messages: WhatsAppIncomingMessage[] = [];
  const statuses: WhatsAppMessageStatus[] = [];
  const templateStatusUpdates: WhatsAppTemplateStatusUpdate[] = [];

  if (!root || asString(root.object) !== "whatsapp_business_account") {
    return { wabaIds: [], messages, statuses, templateStatusUpdates };
  }

  for (const entryValue of asArray(root.entry)) {
    const entry = asRecord(entryValue);
    const wabaId = entry ? asString(entry.id) : null;
    if (!entry || !wabaId) continue;
    wabaIds.add(wabaId);

    for (const changeValue of asArray(entry.changes)) {
      const change = asRecord(changeValue);
      const value = change ? asRecord(change.value) : null;
      if (!change || !value) continue;

      if (asString(change.field) === "message_template_status_update") {
        const providerTemplateId = asIdentifier(value.message_template_id);
        const status = asString(value.event)?.toUpperCase() ?? null;
        const templateName = asString(value.message_template_name);
        const templateLanguage = asString(value.message_template_language);
        if (status && (providerTemplateId || (templateName && templateLanguage))) {
          templateStatusUpdates.push({
            provider_template_id: providerTemplateId,
            waba_id: wabaId,
            status,
            template_name: templateName,
            template_language: templateLanguage,
            rejection_reason: asString(value.reason),
          });
        }
        continue;
      }

      if (asString(change.field) !== "messages") continue;

      const metadata = asRecord(value.metadata);
      const phoneNumberId = metadata ? asString(metadata.phone_number_id) : null;
      if (!phoneNumberId) continue;
      const displayPhoneNumber = metadata ? asString(metadata.display_phone_number) : null;
      const contacts = asArray(value.contacts);

      for (const messageValue of asArray(value.messages)) {
        const message = asRecord(messageValue);
        if (!message) continue;
        const providerMessageId = asString(message.id);
        const timestamp = unixTimestamp(message.timestamp);
        const type = asString(message.type);
        if (!providerMessageId || !timestamp || !type) continue;

        const senderUserId = asString(message.from_user_id);
        const senderPhone = asString(message.from);
        const contact = contactForMessage(contacts, senderUserId, senderPhone);

        messages.push({
          provider_message_id: providerMessageId,
          waba_id: wabaId,
          phone_number_id: phoneNumberId,
          display_phone_number: displayPhoneNumber,
          sender_user_id: senderUserId,
          sender_phone: senderPhone,
          sender_name: contact ? nestedString(contact.profile, "name") : null,
          message_type: type,
          message_text: messageText(message),
          message_timestamp: timestamp,
          payload: messageValue as NonNullable<Json>,
        });
      }

      for (const statusValue of asArray(value.statuses)) {
        const status = asRecord(statusValue);
        if (!status) continue;
        const providerMessageId = asString(status.id);
        const statusName = asString(status.status);
        const timestamp = unixTimestamp(status.timestamp);
        if (!providerMessageId || !statusName || !timestamp) continue;

        const key = recipientKey(status);
        statuses.push({
          event_key: sha256Hex(JSON.stringify([providerMessageId, key, statusName, timestamp])),
          provider_message_id: providerMessageId,
          phone_number_id: phoneNumberId,
          recipient_key: key,
          recipient_user_id: asString(status.recipient_user_id),
          recipient_phone: asString(status.recipient_id),
          recipient_participant_user_id: asString(status.recipient_participant_user_id),
          recipient_participant_phone: asString(status.recipient_participant_id),
          status: statusName,
          status_timestamp: timestamp,
          conversation_id: nestedString(status.conversation, "id"),
          pricing_category: nestedString(status.pricing, "category"),
          payload: statusValue as NonNullable<Json>,
        });
      }
    }
  }

  return { wabaIds: [...wabaIds], messages, statuses, templateStatusUpdates };
}
