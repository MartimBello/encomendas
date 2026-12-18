import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

const { listWhatsAppMessageTemplates, createClient } = vi.hoisted(() => ({
  listWhatsAppMessageTemplates: vi.fn(),
  createClient: vi.fn(),
}));

vi.mock("@/lib/whatsapp-client", () => ({ listWhatsAppMessageTemplates }));
vi.mock("@/lib/supabase/server", () => ({ createClient }));

import { synchronizeWhatsAppMessageTemplates } from "@/lib/whatsapp-template-sync";

beforeEach(() => {
  vi.clearAllMocks();
});

describe("WhatsApp template synchronization", () => {
  it("persists an approved Meta status while retaining the local field mapping", async () => {
    listWhatsAppMessageTemplates.mockResolvedValue({
      ok: true,
      templates: [{
        providerTemplateId: "template-id",
        name: "seasonal_order_confirmation",
        language: "pt_PT",
        category: "UTILITY",
        status: "APPROVED",
        parameterFormat: "POSITIONAL",
        body: "Olá {{1}}.",
        parameterCount: 1,
        qualityScore: "GREEN",
        rejectionReason: null,
      }],
    });
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const from = vi.fn()
      .mockReturnValueOnce({
        select: vi.fn().mockResolvedValue({
          data: [{
            provider_template_id: "template-id",
            suggested_parameter_mapping: ["customer_name"],
          }],
          error: null,
        }),
      })
      .mockReturnValueOnce({ upsert });
    createClient.mockResolvedValue({ from });

    const result = await synchronizeWhatsAppMessageTemplates("admin-id");

    expect(result).toMatchObject({ ok: true });
    expect(upsert).toHaveBeenCalledWith([
      expect.objectContaining({
        provider_template_id: "template-id",
        status: "APPROVED",
        suggested_parameter_mapping: ["customer_name"],
        updated_by: "admin-id",
      }),
    ], { onConflict: "provider_template_id" });
  });
});
