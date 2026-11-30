"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { FileText, LoaderCircle, Share } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";

type ShareState =
  | { href: string; mode: "native"; file: File }
  | { href: string; mode: "fallback" };

export function PdfShareButton({ href, fileName, title }: { href: string; fileName: string; title: string }) {
  const [preparedShare, setPreparedShare] = useState<ShareState | null>(null);
  const shareState = preparedShare?.href === href ? preparedShare : null;

  useEffect(() => {
    const controller = new AbortController();

    if (typeof navigator.share !== "function") {
      void Promise.resolve().then(() => setPreparedShare({ href, mode: "fallback" }));
      return () => controller.abort();
    }

    void fetch(href, { credentials: "same-origin", signal: controller.signal })
      .then((response) => {
        if (!response.ok) throw new Error("PDF request failed");
        return response.blob();
      })
      .then((blob) => {
        const file = new File([blob], fileName, { type: "application/pdf" });
        if (typeof navigator.canShare === "function" && !navigator.canShare({ files: [file] })) {
          setPreparedShare({ href, mode: "fallback" });
          return;
        }
        setPreparedShare({ href, mode: "native", file });
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError") return;
        setPreparedShare({ href, mode: "fallback" });
      });

    return () => controller.abort();
  }, [fileName, href]);

  if (shareState?.mode === "fallback") {
    return <Button asChild><Link href={href} target="_blank" rel="noreferrer"><FileText />Abrir PDF</Link></Button>;
  }

  if (!shareState) {
    return <Button disabled><LoaderCircle className="animate-spin" />A preparar impressão…</Button>;
  }

  const shareFile = shareState.file;
  async function sharePdf() {
    try {
      await navigator.share({ title, files: [shareFile] });
    } catch (error) {
      if (error instanceof DOMException && error.name === "AbortError") return;
      toast.error("Não foi possível abrir as opções de partilha. Pode abrir o PDF diretamente.");
      setPreparedShare({ href, mode: "fallback" });
    }
  }

  return <Button type="button" onClick={sharePdf}><Share />Partilhar ou imprimir</Button>;
}
