import "server-only";

type PrintNodeEnvironment = {
  PRINTNODE_API_KEY?: string;
  PRINTNODE_PRINTER_ID?: string;
};

export class PrintNodeError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PrintNodeError";
  }
}

function parsePrinterId(value: string) {
  const trimmed = value.trim();
  const unquoted = (
    (trimmed.startsWith('"') && trimmed.endsWith('"'))
    || (trimmed.startsWith("'") && trimmed.endsWith("'"))
  ) ? trimmed.slice(1, -1).trim() : trimmed;
  if (!/^\d+$/.test(unquoted)) {
    throw new PrintNodeError("PRINTNODE_PRINTER_ID deve conter apenas o identificador numérico da impressora, sem nome, URL ou prefixo.");
  }
  const printerId = Number(unquoted);
  if (!Number.isSafeInteger(printerId) || printerId <= 0) {
    throw new PrintNodeError("PRINTNODE_PRINTER_ID tem de ser um identificador numérico válido da impressora no PrintNode.");
  }
  return printerId;
}

export async function submitZplPrintJob(
  input: { zpl: string; title: string; idempotencyKey: string },
  environment: PrintNodeEnvironment = {
    PRINTNODE_API_KEY: process.env.PRINTNODE_API_KEY,
    PRINTNODE_PRINTER_ID: process.env.PRINTNODE_PRINTER_ID,
  },
  request: typeof fetch = fetch,
) {
  const apiKey = environment.PRINTNODE_API_KEY?.trim();
  const rawPrinterId = environment.PRINTNODE_PRINTER_ID?.trim();
  if (!apiKey || !rawPrinterId) {
    throw new PrintNodeError("Configure PRINTNODE_API_KEY e PRINTNODE_PRINTER_ID no servidor.");
  }
  const printerId = parsePrinterId(rawPrinterId);

  let response: Response;
  try {
    response = await request("https://api.printnode.com/printjobs", {
      method: "POST",
      headers: {
        Authorization: `Basic ${Buffer.from(`${apiKey}:`).toString("base64")}`,
        "Content-Type": "application/json",
        "X-Idempotency-Key": input.idempotencyKey,
      },
      body: JSON.stringify({
        printerId,
        title: input.title,
        contentType: "raw_base64",
        content: Buffer.from(input.zpl, "utf8").toString("base64"),
        source: "Encomendas",
        expireAfter: 600,
      }),
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new PrintNodeError("Não foi possível contactar o PrintNode. Tente novamente.");
  }

  if (!response.ok) {
    if (response.status === 401) throw new PrintNodeError("A chave do PrintNode foi recusada.");
    if (response.status === 404) throw new PrintNodeError("A impressora configurada não foi encontrada no PrintNode.");
    throw new PrintNodeError(`O PrintNode recusou a impressão (erro ${response.status}).`);
  }

  const printJobId = Number(await response.text());
  if (!Number.isSafeInteger(printJobId) || printJobId <= 0) {
    throw new PrintNodeError("O PrintNode devolveu uma resposta inválida.");
  }
  return printJobId;
}
