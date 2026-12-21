import type { LabelPrintStatus } from "@/lib/domain";

export const labelPrintStatusLabels: Record<LabelPrintStatus, string> = {
  submitting: "A enviar",
  submitted: "Recebido pelo PrintNode",
  sent_to_client: "Enviado para o computador",
  done: "Entregue à fila da impressora",
  error: "Erro",
  expired: "Expirado",
};

export function labelPrintStatusVariant(status: LabelPrintStatus) {
  if (status === "done") return "accepted" as const;
  if (status === "error" || status === "expired") return "rejected" as const;
  if (status === "sent_to_client") return "info" as const;
  return "pending" as const;
}

export function printNodeStateToStatus(state: string): LabelPrintStatus | null {
  if (state === "new") return "submitted";
  if (state === "sent_to_client" || state === "done" || state === "error" || state === "expired") return state;
  return null;
}
