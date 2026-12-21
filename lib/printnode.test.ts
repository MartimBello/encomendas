import { describe, expect, it, vi } from "vitest";
import { getPrintNodeJobStates, PrintNodeError, submitZplPrintJob } from "@/lib/printnode";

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

  it("accepts a printer ID copied with wrapping quotes", async () => {
    const request = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      void input;
      void init;
      return new Response("322", { status: 201 });
    });
    await submitZplPrintJob(
      { zpl: "^XA^XZ", title: "Test", idempotencyKey: "job-quoted" },
      { PRINTNODE_API_KEY: "secret-key", PRINTNODE_PRINTER_ID: '"42"' },
      request as unknown as typeof fetch,
    );

    expect(JSON.parse(String(request.mock.calls[0][1]?.body))).toMatchObject({ printerId: 42 });
  });

  it("explains that the printer ID must not include a label or URL", async () => {
    await expect(submitZplPrintJob(
      { zpl: "^XA^XZ", title: "Test", idempotencyKey: "job-invalid-id" },
      { PRINTNODE_API_KEY: "secret-key", PRINTNODE_PRINTER_ID: "printerId=42" },
    )).rejects.toThrow("apenas o identificador numérico");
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

describe("PrintNode job states", () => {
  it("returns the latest state for each requested print job", async () => {
    const request = vi.fn(async () => new Response(JSON.stringify([
      { printJobId: 321, state: "new", message: "", createTimestamp: "2026-12-21T10:00:00Z", age: 0 },
      { printJobId: 321, state: "done", message: "Printed", createTimestamp: "2026-12-21T10:00:02Z", age: 2000 },
      { printJobId: 321, state: "client_cleanup", message: "", createTimestamp: "2026-12-21T10:00:04Z", age: 4000 },
      { printJobId: 322, state: "error", message: "Printer offline", createTimestamp: "2026-12-21T10:00:03Z", age: 3000 },
    ]), { status: 200 }));

    const states = await getPrintNodeJobStates(
      [321, 322, 321],
      { PRINTNODE_API_KEY: "secret-key" },
      request as unknown as typeof fetch,
    );

    expect(request).toHaveBeenCalledWith("https://api.printnode.com/printjobs/321,322/states", expect.objectContaining({ cache: "no-store" }));
    expect(states.get(321)?.state).toBe("done");
    expect(states.get(322)?.message).toBe("Printer offline");
  });

  it("does not contact PrintNode for an empty list", async () => {
    const request = vi.fn();
    const states = await getPrintNodeJobStates([], { PRINTNODE_API_KEY: "secret-key" }, request as unknown as typeof fetch);
    expect(states.size).toBe(0);
    expect(request).not.toHaveBeenCalled();
  });
});
