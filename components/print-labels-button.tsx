"use client";

import { useTransition } from "react";
import { LoaderCircle, Tags } from "lucide-react";
import { toast } from "sonner";
import { printOrderLabelsAction } from "@/app/orders/actions";
import { Button } from "@/components/ui/button";

export function PrintLabelsButton({ orderId }: { orderId: string }) {
  const [pending, startTransition] = useTransition();
  return <Button
    type="button"
    variant="outline"
    disabled={pending}
    onClick={() => startTransition(async () => {
      const result = await printOrderLabelsAction(orderId);
      if (result.ok) toast.success(result.message);
      else toast.error(result.message);
    })}
  >
    {pending ? <LoaderCircle className="animate-spin" /> : <Tags />}
    {pending ? "A enviar…" : "Imprimir etiquetas"}
  </Button>;
}
