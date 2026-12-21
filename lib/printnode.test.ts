import { describe, expect, it, vi } from "vitest";
import { PrintNodeError, submitZplPrintJob } from "@/lib/printnode";

describe("PrintNode ZPL jobs", () => {
  it("sends raw base64 ZPL to the configured printer with basic auth and idempotency", async () => {
    const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response("321", { status: 201 });
    });
    const printJobId = await submitZplPrintJob(
      { zpl: "^XA^XZ", title: "Etiquetas ENC-1", idempotencyKey: "job-1" },
      { PRINTNODE_API_KEY: "secret-key", PRINTNODE_PRINTER_ID: "42" },
      request as unknown as typeof fetch,
    );

    expect(printJobId).toBe(321);
    expect(request).toHaveBeenCalledOnce();
    const [url, init] = request.mock.calls[0];
    expect(url).toBe("https://api.printnode.com/printjobs");
    expect(init?.headers).toMatchObject({
      Authorization: `Basic ${Buffer.from("secret-key:").toString("base64")}`,
      "X-Idempotency-Key": "job-1",
    });
    expect(JSON.parse(String(init?.body))).toMatchObject({
      printerId: 42,
      contentType: "raw_base64",
      content: Buffer.from("^XA^XZ").toString("base64"),
    });
  });

  it("requires both server-side configuration values", async () => {
    await expect(submitZplPrintJob(
      { zpl: "^XA^XZ", title: "Test", idempotencyKey: "job-2" },
      { PRINTNODE_API_KEY: "", PRINTNODE_PRINTER_ID: "" },
    )).rejects.toBeInstanceOf(PrintNodeError);
  });

  it("turns authentication failures into an operator-friendly error", async () => {
    const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response("Unauthorized", { status: 401 });
    });
    await expect(submitZplPrintJob(
      { zpl: "^XA^XZ", title: "Test", idempotencyKey: "job-3" },
      { PRINTNODE_API_KEY: "bad", PRINTNODE_PRINTER_ID: "42" },
      request as unknown as typeof fetch,
    )).rejects.toThrow("chave do PrintNode");
  });
});
