import { afterEach, describe, expect, it, vi } from "vitest";
import { forwardWhatsAppWebhook } from "@/lib/whatsapp-forwarding";

const url = "https://loyalty.example.pt/api/webhooks/whatsapp";

describe("forwardWhatsAppWebhook", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
  });

  it("does nothing when no address is configured", async () => {
    vi.stubEnv("WHATSAPP_FORWARD_URL", "");
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    await forwardWhatsAppWebhook("{}", "sha256=abc");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends the body and signature unchanged", async () => {
    vi.stubEnv("WHATSAPP_FORWARD_URL", url);
    const fetchMock = vi.fn().mockResolvedValue(new Response("OK"));
    vi.stubGlobal("fetch", fetchMock);
    await forwardWhatsAppWebhook('{ "a": 1 }', "sha256=abc");
    expect(fetchMock).toHaveBeenCalledWith(url, expect.objectContaining({
      method: "POST",
      body: '{ "a": 1 }',
      headers: expect.objectContaining({ "X-Hub-Signature-256": "sha256=abc" }),
    }));
  });

  it("fails when the loyalty app did not accept it", async () => {
    vi.stubEnv("WHATSAPP_FORWARD_URL", url);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 500 })));
    await expect(forwardWhatsAppWebhook("{}", "sha256=abc")).rejects.toThrow("500");
  });
});
