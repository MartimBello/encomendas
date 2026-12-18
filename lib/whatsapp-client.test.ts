import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import {
  createWhatsAppMessageTemplate,
  listWhatsAppMessageTemplates,
  sendWhatsAppTemplateMessage,
  updateWhatsAppMessageTemplate,
} from "@/lib/whatsapp-client";

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("WhatsApp Cloud API client", () => {
  it("sends an approved template with positional body parameters", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "phone-number-id");
    vi.stubEnv("WHATSAPP_GRAPH_API_VERSION", "v25.0");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      contacts: [{ wa_id: "351912345678" }],
      messages: [{ id: "wamid.sent-1" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(sendWhatsAppTemplateMessage("351912345678", {
      name: "seasonal_order_confirmation",
      language: "pt_PT",
      parameters: ["Maria", "NATAL-1042"],
    })).resolves.toEqual({
      ok: true,
      messageId: "wamid.sent-1",
      waId: "351912345678",
    });
    expect(fetchMock).toHaveBeenCalledWith(
      "https://graph.facebook.com/v25.0/phone-number-id/messages",
      expect.objectContaining({
        method: "POST",
        headers: {
          Authorization: "Bearer test-token",
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: "351912345678",
          type: "template",
          template: {
            name: "seasonal_order_confirmation",
            language: { code: "pt_PT" },
            components: [{
              type: "body",
              parameters: [
                { type: "text", text: "Maria" },
                { type: "text", text: "NATAL-1042" },
              ],
            }],
          },
        }),
      }),
    );
  });

  it("removes unsupported whitespace from template parameter values", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "phone-number-id");
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({
      messages: [{ id: "wamid.sent-2" }],
    }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await sendWhatsAppTemplateMessage("351912345678", {
      name: "seasonal_order_confirmation",
      language: "pt_PT",
      parameters: ["Peru assado\nBolo-rei", "Sem\tfruta   cristalizada"],
    });

    expect(fetchMock).toHaveBeenCalledWith(
      expect.any(String),
      expect.objectContaining({
        body: JSON.stringify({
          messaging_product: "whatsapp",
          recipient_type: "individual",
          to: "351912345678",
          type: "template",
          template: {
            name: "seasonal_order_confirmation",
            language: { code: "pt_PT" },
            components: [{
              type: "body",
              parameters: [
                { type: "text", text: "Peru assado Bolo-rei" },
                { type: "text", text: "Sem fruta cristalizada" },
              ],
            }],
          },
        }),
      }),
    );
  });

  it("creates a utility template in the configured WhatsApp Business Account", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_BUSINESS_ACCOUNT_ID", "waba-id");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      id: "template-id",
      status: "PENDING",
      category: "UTILITY",
    }), { status: 200, headers: { "Content-Type": "application/json" } })));

    await expect(createWhatsAppMessageTemplate({
      name: "seasonal_order_confirmation",
      language: "pt_PT",
      body: "Olá {{1}}, encomenda {{2}}.",
      sampleValues: ["Maria", "NATAL-1042"],
    })).resolves.toEqual({
      ok: true,
      providerTemplateId: "template-id",
      status: "PENDING",
      category: "UTILITY",
    });
  });

  it("lists and normalizes templates managed by Meta", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_BUSINESS_ACCOUNT_ID", "waba-id");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      data: [{
        id: "template-id",
        name: "seasonal_order_confirmation",
        language: "pt_PT",
        category: "UTILITY",
        status: "APPROVED",
        parameter_format: "POSITIONAL",
        components: [{ type: "BODY", text: "Olá {{1}}, encomenda {{2}}." }],
      }],
    }), { status: 200, headers: { "Content-Type": "application/json" } })));

    const result = await listWhatsAppMessageTemplates();
    expect(result).toMatchObject({
      ok: true,
      templates: [{
        providerTemplateId: "template-id",
        status: "APPROVED",
        parameterCount: 2,
      }],
    });
  });

  it("updates a template body through the Meta template endpoint", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_GRAPH_API_VERSION", "v25.0");
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: "template-id",
        components: [
          { type: "BODY", text: "Mensagem anterior {{1}}." },
          { type: "FOOTER", text: "Obrigado." },
        ],
      }), { status: 200, headers: { "Content-Type": "application/json" } }))
      .mockResolvedValueOnce(new Response(JSON.stringify({
        id: "template-id",
        status: "PENDING",
        category: "UTILITY",
      }), { status: 200, headers: { "Content-Type": "application/json" } }));
    vi.stubGlobal("fetch", fetchMock);

    await expect(updateWhatsAppMessageTemplate({
      providerTemplateId: "template-id",
      category: "UTILITY",
      body: "Olá {{1}}, encomenda {{2}} atualizada.",
      sampleValues: ["Maria", "NATAL-1042"],
    })).resolves.toEqual({ ok: true, status: "PENDING", category: "UTILITY" });
    expect(fetchMock).toHaveBeenNthCalledWith(
      2,
      "https://graph.facebook.com/v25.0/template-id",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({
          category: "UTILITY",
          components: [{
            type: "BODY",
            text: "Olá {{1}}, encomenda {{2}} atualizada.",
            example: { body_text: [["Maria", "NATAL-1042"]] },
          }, { type: "FOOTER", text: "Obrigado." }],
        }),
      }),
    );
  });

  it("returns Meta error details for a rejected message", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_PHONE_NUMBER_ID", "phone-number-id");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: {
        code: 131047,
        error_subcode: 2494010,
        message: "Message failed",
        error_data: { details: "Re-engagement message" },
      },
    }), { status: 400, headers: { "Content-Type": "application/json" } })));

    await expect(sendWhatsAppTemplateMessage("351912345678", {
      name: "seasonal_order_confirmation",
      language: "pt_PT",
      parameters: [],
    })).resolves.toEqual({
      ok: false,
      code: "2494010",
      message: "Re-engagement message",
    });
  });

  it("returns Meta user-facing details for an invalid parameter", async () => {
    vi.stubEnv("WHATSAPP_ACCESS_TOKEN", "test-token");
    vi.stubEnv("WHATSAPP_BUSINESS_ACCOUNT_ID", "waba-id");
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(JSON.stringify({
      error: {
        code: 100,
        message: "Invalid parameter",
        error_user_title: "Formato do modelo inválido",
        error_user_msg: "Os valores de exemplo não podem conter quebras de linha.",
      },
    }), { status: 400, headers: { "Content-Type": "application/json" } })));

    await expect(createWhatsAppMessageTemplate({
      name: "seasonal_order_confirmation",
      language: "pt_PT",
      body: "Olá {{1}}.",
      sampleValues: ["Maria"],
    })).resolves.toEqual({
      ok: false,
      code: "100",
      message: "Formato do modelo inválido: Os valores de exemplo não podem conter quebras de linha.",
    });
  });
});
