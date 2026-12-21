import "server-only";

type PrintNodeEnvironment = {
  PRINTNODE_API_KEY?: string;
  PRINTNODE_PRINTER_ID?: string;
};

export type PrintNodeJobState = {
  printJobId: number;
  state: string;
  message: string;
  createTimestamp: string;
  age: number;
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

export async function getPrintNodeJobStates(
  printJobIds: number[],
  environment: Pick<PrintNodeEnvironment, "PRINTNODE_API_KEY"> = {
    PRINTNODE_API_KEY: process.env.PRINTNODE_API_KEY,
  },
  request: typeof fetch = fetch,
) {
  const apiKey = environment.PRINTNODE_API_KEY?.trim();
  if (!apiKey) throw new PrintNodeError("Configure PRINTNODE_API_KEY no servidor.");
  const ids = [...new Set(printJobIds)];
  if (!ids.length) return new Map<number, PrintNodeJobState>();
  if (ids.length > 100 || ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) {
    throw new PrintNodeError("Não foi possível consultar os identificadores dos trabalhos no PrintNode.");
  }

  let response: Response;
  try {
    response = await request(`https://api.printnode.com/printjobs/${ids.join(",")}/states`, {
      headers: { Authorization: `Basic ${Buffer.from(`${apiKey}:`).toString("base64")}` },
      cache: "no-store",
      signal: AbortSignal.timeout(15_000),
    });
  } catch {
    throw new PrintNodeError("Não foi possível consultar o estado dos trabalhos no PrintNode.");
  }

  if (!response.ok) {
    if (response.status === 401) throw new PrintNodeError("A chave do PrintNode foi recusada.");
    throw new PrintNodeError(`Não foi possível atualizar a fila do PrintNode (erro ${response.status}).`);
  }

  const payload: unknown = await response.json();
  if (!Array.isArray(payload)) throw new PrintNodeError("O PrintNode devolveu estados de impressão inválidos.");
  const latest = new Map<number, PrintNodeJobState>();
  for (const value of payload) {
    if (!value || typeof value !== "object") continue;
    const state = value as Partial<PrintNodeJobState>;
    if (!Number.isSafeInteger(state.printJobId) || typeof state.state !== "string") continue;
    if (!["new", "sent_to_client", "done", "error", "expired"].includes(state.state)) continue;
    const normalized: PrintNodeJobState = {
      printJobId: state.printJobId!,
      state: state.state,
      message: typeof state.message === "string" ? state.message : "",
      createTimestamp: typeof state.createTimestamp === "string" ? state.createTimestamp : "",
      age: typeof state.age === "number" ? state.age : 0,
    };
    const current = latest.get(normalized.printJobId);
    if (!current || normalized.age >= current.age) latest.set(normalized.printJobId, normalized);
  }
  return latest;
}
