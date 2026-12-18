import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { extractWhatsAppWebhook, secretsMatch, sha256Hex, verifyMetaSignature } from "@/lib/whatsapp-webhooks";

describe("WhatsApp webhook authentication", () => {
  it("validates Meta signatures against the unmodified request body", () => {
    const body = JSON.stringify({ object: "whatsapp_business_account" });
    const secret = "app-secret";
    const signature = `sha256=${createHmac("sha256", secret).update(body).digest("hex")}`;

    expect(verifyMetaSignature(body, signature, secret)).toBe(true);
    expect(verifyMetaSignature(`${body}\n`, signature, secret)).toBe(false);
    expect(verifyMetaSignature(body, "sha256=invalid", secret)).toBe(false);
    expect(verifyMetaSignature(body, null, secret)).toBe(false);
  });

  it("compares verification tokens without accepting prefixes", () => {
    expect(secretsMatch("verification-token", "verification-token")).toBe(true);
    expect(secretsMatch("verification", "verification-token")).toBe(false);
  });
});

describe("WhatsApp webhook extraction", () => {
  it("extracts inbound text messages with business-scoped user IDs", () => {
    const payload = {
      object: "whatsapp_business_account",
      entry: [{
        id: "waba-1",
        changes: [{
          field: "messages",
          value: {
            metadata: { display_phone_number: "351210000000", phone_number_id: "phone-1" },
            contacts: [{ profile: { name: "Cliente" }, user_id: "user-1" }],
            messages: [{
              from_user_id: "user-1",
              id: "wamid.message-1",
              timestamp: "1797321600",
              type: "text",
              text: { body: "Confirmo" },
            }],
          },
        }],
      }],
    };

    expect(extractWhatsAppWebhook(payload)).toEqual({
      wabaIds: ["waba-1"],
      messages: [{
        provider_message_id: "wamid.message-1",
        waba_id: "waba-1",
        phone_number_id: "phone-1",
        display_phone_number: "351210000000",
        sender_user_id: "user-1",
        sender_phone: null,
        sender_name: "Cliente",
        message_type: "text",
        message_text: "Confirmo",
        message_timestamp: "2026-12-15T08:00:00.000Z",
        payload: payload.entry[0].changes[0].value.messages[0],
      }],
      statuses: [],
      templateStatusUpdates: [],
    });
  });

  it("extracts approved template status updates", () => {
    const payload = {
      object: "whatsapp_business_account",
      entry: [{
        id: "waba-1",
        changes: [{
          field: "message_template_status_update",
          value: {
            event: "APPROVED",
            message_template_id: 123456789,
            message_template_name: "seasonal_order_confirmation",
            message_template_language: "pt_PT",
          },
        }],
      }],
    };

    expect(extractWhatsAppWebhook(payload)).toEqual({
      wabaIds: ["waba-1"],
      messages: [],
      statuses: [],
      templateStatusUpdates: [{
        provider_template_id: "123456789",
        waba_id: "waba-1",
        status: "APPROVED",
        template_name: "seasonal_order_confirmation",
        template_language: "pt_PT",
        rejection_reason: null,
      }],
    });
  });

  it("keeps participant-specific status updates and stable event keys", () => {
    const status = {
      id: "wamid.outbound-1",
      recipient_id: "351910000000",
      recipient_participant_user_id: "participant-1",
      status: "delivered",
      timestamp: "1797321600",
      conversation: { id: "conversation-1" },
      pricing: { category: "utility" },
    };
    const payload = {
      object: "whatsapp_business_account",
      entry: [{
        id: "waba-1",
        changes: [{
          field: "messages",
          value: {
            metadata: { phone_number_id: "phone-1" },
            statuses: [status],
          },
        }],
      }],
    };

    const extracted = extractWhatsAppWebhook(payload);
    expect(extracted.statuses).toEqual([{
      event_key: sha256Hex(JSON.stringify([
        "wamid.outbound-1",
        "user:participant-1",
        "delivered",
        "2026-12-15T08:00:00.000Z",
      ])),
      provider_message_id: "wamid.outbound-1",
      phone_number_id: "phone-1",
      recipient_key: "user:participant-1",
      recipient_user_id: null,
      recipient_phone: "351910000000",
      recipient_participant_user_id: "participant-1",
      recipient_participant_phone: null,
      status: "delivered",
      status_timestamp: "2026-12-15T08:00:00.000Z",
      conversation_id: "conversation-1",
      pricing_category: "utility",
      payload: status,
    }]);
  });

  it("ignores unrelated and malformed changes", () => {
    expect(extractWhatsAppWebhook({ object: "page", entry: [] })).toEqual({
      wabaIds: [],
      messages: [],
      statuses: [],
      templateStatusUpdates: [],
    });
  });
});
