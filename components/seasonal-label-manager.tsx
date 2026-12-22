"use client";

import { useMemo, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CheckCircle2, Clock3, History, LoaderCircle, Printer, RefreshCw, Tags } from "lucide-react";
import { toast } from "sonner";
import { printSeasonalLabelItemsAction, refreshLabelPrintQueueAction, reprintLabelJobAction } from "@/app/orders/actions";
import type { LabelPrintJob } from "@/lib/domain";
import { formatDateTime } from "@/lib/dates";
import { labelPrintStatusLabels, labelPrintStatusVariant } from "@/lib/label-print-queue";
import type { LabelItemPrintState, LabelItemTrackingRow } from "@/lib/label-print-tracking";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { NativeSelect, NativeSelectOption } from "@/components/ui/native-select";
import { EmptyState } from "@/components/empty-state";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const itemState: Record<LabelItemPrintState, { label: string; variant: "accepted" | "pending" | "info" | "outline" }> = {
  not_printed: { label: "Por imprimir", variant: "outline" },
  pending: { label: "Em impressão", variant: "pending" },
  printed: { label: "Impressa", variant: "accepted" },
  stale: { label: "Stale · reimprimir", variant: "info" },
};

function ReprintJobButton({ job }: { job: LabelPrintJob }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  return <AlertDialog>
    <AlertDialogTrigger asChild><Button type="button" size="sm" variant="ghost" disabled={pending}>{pending ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Printer data-icon="inline-start" />}Reimprimir</Button></AlertDialogTrigger>
    <AlertDialogContent>
      <AlertDialogHeader><AlertDialogTitle>Reimprimir este trabalho?</AlertDialogTitle><AlertDialogDescription>Será criado um novo trabalho com a versão atualmente aceite das {job.order_count} encomenda{job.order_count === 1 ? "" : "s"}. O histórico anterior será mantido.</AlertDialogDescription></AlertDialogHeader>
      <AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={() => startTransition(async () => {
        const result = await reprintLabelJobAction(job.id);
        if (result.ok) { toast.success(result.message); router.refresh(); }
        else toast.error(result.message);
      })}>Confirmar reimpressão</AlertDialogAction></AlertDialogFooter>
    </AlertDialogContent>
  </AlertDialog>;
}

export function SeasonalLabelManager({ campaignId, rows, jobs }: { campaignId: string; rows: LabelItemTrackingRow[]; jobs: LabelPrintJob[] }) {
  const router = useRouter();
  const [serviceDate, setServiceDate] = useState("");
  const [selected, setSelected] = useState<Set<string>>(() => new Set());
  const [printing, startPrinting] = useTransition();
  const [refreshing, startRefreshing] = useTransition();
  const dayOptions = useMemo(() => [...new Map(rows.map((row) => [row.serviceDate, { value: row.serviceDate, label: row.serviceDateLabel }])).values()].sort((left, right) => left.value.localeCompare(right.value)), [rows]);
  const visibleRows = useMemo(() => serviceDate ? rows.filter((row) => row.serviceDate === serviceDate) : rows, [rows, serviceDate]);
  const selectedRows = visibleRows.filter((row) => selected.has(row.orderItemId));
  const selectedLabelCount = useMemo(() => {
    const byOrder = new Map<string, number>();
    for (const row of selectedRows) byOrder.set(row.orderId, (byOrder.get(row.orderId) ?? 0) + 1);
    return [...byOrder.values()].reduce((total, count) => total + Math.ceil(count / 3), 0);
  }, [selectedRows]);
  const totals = useMemo(() => ({
    notPrinted: visibleRows.filter((row) => row.state === "not_printed").length,
    pending: visibleRows.filter((row) => row.state === "pending").length,
    printed: visibleRows.filter((row) => row.state === "printed").length,
    stale: visibleRows.filter((row) => row.state === "stale").length,
  }), [visibleRows]);
  const orderGroups = useMemo(() => {
    const groups = new Map<string, { orderId: string; orderNumber: string; customerName: string; serviceDateLabel: string; rows: LabelItemTrackingRow[] }>();
    for (const row of visibleRows) {
      const current = groups.get(row.orderId);
      if (current) current.rows.push(row);
      else groups.set(row.orderId, { orderId: row.orderId, orderNumber: row.orderNumber, customerName: row.customerName, serviceDateLabel: row.serviceDateLabel, rows: [row] });
    }
    return [...groups.values()];
  }, [visibleRows]);

  function changeServiceDate(nextDate: string) {
    setServiceDate(nextDate);
    setSelected(new Set());
  }

  function selectRows(nextRows: LabelItemTrackingRow[]) {
    setSelected(new Set(nextRows.map((row) => row.orderItemId)));
  }

  function toggleRow(itemId: string, checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      if (checked) next.add(itemId); else next.delete(itemId);
      return next;
    });
  }

  function toggleOrder(orderRows: LabelItemTrackingRow[], checked: boolean) {
    setSelected((current) => {
      const next = new Set(current);
      for (const row of orderRows) {
        if (checked) next.add(row.orderItemId); else next.delete(row.orderItemId);
      }
      return next;
    });
  }

  function printSelected() {
    startPrinting(async () => {
      const result = await printSeasonalLabelItemsAction(campaignId, selectedRows.map((row) => ({ orderId: row.orderId, itemId: row.orderItemId })));
      if (result.ok) {
        toast.success(result.message);
        setSelected(new Set());
        router.refresh();
      } else toast.error(result.message);
    });
  }

  function refreshQueue() {
    startRefreshing(async () => {
      const result = await refreshLabelPrintQueueAction(campaignId);
      if (result.ok) { toast.success(result.message); router.refresh(); }
      else toast.error(result.message);
    });
  }

  return <section className="flex flex-col gap-5">
    <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
      <div><h2 className="text-xl font-semibold">Gestão de etiquetas</h2><p className="text-sm text-muted-foreground">Controle cada artigo, detete alterações e consulte todos os trabalhos enviados ao PrintNode.</p></div>
      <Button type="button" variant="outline" disabled={refreshing} onClick={refreshQueue}>{refreshing ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <RefreshCw data-icon="inline-start" />}Atualizar estados</Button>
    </div>

    <Field className="max-w-sm">
      <FieldLabel htmlFor="label-service-date">Dia a imprimir</FieldLabel>
      <NativeSelect id="label-service-date" value={serviceDate} onChange={(event) => changeServiceDate(event.target.value)}>
        <NativeSelectOption value="">Todos os dias</NativeSelectOption>
        {dayOptions.map((day) => <NativeSelectOption key={day.value} value={day.value}>{day.label}</NativeSelectOption>)}
      </NativeSelect>
      <FieldDescription>A lista, as contagens e a seleção em massa ficam limitadas ao dia escolhido.</FieldDescription>
    </Field>

    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
      <Card><CardHeader className="flex-row items-center justify-between gap-3 pb-2"><CardTitle className="text-sm">Por imprimir</CardTitle><Tags className="text-muted-foreground" /></CardHeader><CardContent><p className="text-2xl font-semibold">{totals.notPrinted}</p></CardContent></Card>
      <Card><CardHeader className="flex-row items-center justify-between gap-3 pb-2"><CardTitle className="text-sm">Stale</CardTitle><AlertTriangle className="text-muted-foreground" /></CardHeader><CardContent><p className="text-2xl font-semibold">{totals.stale}</p></CardContent></Card>
      <Card><CardHeader className="flex-row items-center justify-between gap-3 pb-2"><CardTitle className="text-sm">Em impressão</CardTitle><Clock3 className="text-muted-foreground" /></CardHeader><CardContent><p className="text-2xl font-semibold">{totals.pending}</p></CardContent></Card>
      <Card><CardHeader className="flex-row items-center justify-between gap-3 pb-2"><CardTitle className="text-sm">Impressas</CardTitle><CheckCircle2 className="text-muted-foreground" /></CardHeader><CardContent><p className="text-2xl font-semibold">{totals.printed}</p></CardContent></Card>
    </div>

    <Alert><Printer /><AlertTitle>O que significa “impressa”?</AlertTitle><AlertDescription>O PrintNode confirmou que entregou o trabalho à fila de impressão do computador. Uma avaria posterior da impressora não pode ser confirmada pelo PrintNode. Cada etiqueta física comporta até três artigos.</AlertDescription></Alert>

    <Card>
      <CardHeader><CardTitle>Etiquetas por encomenda</CardTitle><CardDescription>Cada encomenda apresenta os respetivos artigos. Cada artigo cujo conteúdo da etiqueta mudou fica marcado individualmente como stale.</CardDescription></CardHeader>
      <CardContent className="flex flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-muted/30 p-3">
          <div className="flex flex-wrap gap-2"><Button type="button" size="sm" variant="outline" onClick={() => selectRows(visibleRows.filter((row) => row.state === "not_printed" || row.state === "stale"))}>Selecionar por imprimir/stale</Button><Button type="button" size="sm" variant="ghost" onClick={() => selectRows(visibleRows)}>Selecionar todas</Button><Button type="button" size="sm" variant="ghost" onClick={() => setSelected(new Set())} disabled={!selected.size}>Limpar seleção</Button></div>
          <AlertDialog>
            <AlertDialogTrigger asChild><Button type="button" disabled={!selectedRows.length || printing}>{printing ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Printer data-icon="inline-start" />}Imprimir {selectedRows.length} artigo{selectedRows.length === 1 ? "" : "s"}</Button></AlertDialogTrigger>
            <AlertDialogContent><AlertDialogHeader><AlertDialogTitle>Enviar etiquetas para impressão?</AlertDialogTitle><AlertDialogDescription>{selectedRows.length} artigo{selectedRows.length === 1 ? "" : "s"} de {new Set(selectedRows.map((row) => row.orderId)).size} encomenda{new Set(selectedRows.map((row) => row.orderId)).size === 1 ? "" : "s"} corresponde{selectedRows.length === 1 ? "" : "m"} a {selectedLabelCount} etiqueta{selectedLabelCount === 1 ? "" : "s"} física{selectedLabelCount === 1 ? "" : "s"}. O trabalho ficará registado no histórico.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancelar</AlertDialogCancel><AlertDialogAction onClick={printSelected}>Imprimir agora</AlertDialogAction></AlertDialogFooter></AlertDialogContent>
          </AlertDialog>
        </div>
        {orderGroups.length ? <div className="flex flex-col gap-3">{orderGroups.map((group) => {
          const allOrderItemsSelected = group.rows.every((row) => selected.has(row.orderItemId));
          const someOrderItemsSelected = group.rows.some((row) => selected.has(row.orderItemId));
          const staleCount = group.rows.filter((row) => row.state === "stale").length;
          const notPrintedCount = group.rows.filter((row) => row.state === "not_printed").length;
          return <Card key={group.orderId} className="shadow-none">
            <CardHeader className="flex-row items-start justify-between gap-4">
              <div className="flex items-start gap-3"><Checkbox aria-label={`Selecionar todos os artigos da encomenda ${group.orderNumber}`} checked={allOrderItemsSelected ? true : someOrderItemsSelected ? "indeterminate" : false} onCheckedChange={(checked) => toggleOrder(group.rows, checked === true)} /><div><CardTitle className="font-mono text-base">{group.orderNumber}</CardTitle><CardDescription>{group.customerName} · {group.serviceDateLabel} · {group.rows.length} artigo{group.rows.length === 1 ? "" : "s"} · {Math.ceil(group.rows.length / 3)} etiqueta{Math.ceil(group.rows.length / 3) === 1 ? "" : "s"}</CardDescription></div></div>
              <div className="flex flex-wrap justify-end gap-2">{staleCount > 0 && <Badge variant="info">{staleCount} stale</Badge>}{notPrintedCount > 0 && <Badge variant="outline">{notPrintedCount} por imprimir</Badge>}</div>
            </CardHeader>
            <CardContent className="p-0"><div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead><span className="sr-only">Selecionar</span></TableHead><TableHead>Artigo</TableHead><TableHead>Quantidade</TableHead><TableHead>Estado</TableHead><TableHead>Última impressão</TableHead></TableRow></TableHeader><TableBody>{group.rows.map((row) => <TableRow key={row.orderItemId}><TableCell><Checkbox aria-label={`Selecionar ${row.product} da encomenda ${row.orderNumber}`} checked={selected.has(row.orderItemId)} onCheckedChange={(checked) => toggleRow(row.orderItemId, checked === true)} /></TableCell><TableCell className="font-medium">{row.product}</TableCell><TableCell>{row.quantity}</TableCell><TableCell><Badge variant={itemState[row.state].variant}>{itemState[row.state].label}</Badge></TableCell><TableCell>{row.lastPrintedAt ? formatDateTime(row.lastPrintedAt) : "—"}</TableCell></TableRow>)}</TableBody></Table></div></CardContent>
          </Card>;
        })}</div> : <EmptyState title="Sem etiquetas" description={serviceDate ? "Não existem artigos em encomendas aceites para este dia." : "Ainda não existem artigos em encomendas aceites nesta campanha."} icon={Tags} />}
      </CardContent>
    </Card>

    <Card>
      <CardHeader><div className="flex items-center gap-2"><History className="text-muted-foreground" /><CardTitle>Histórico de impressão</CardTitle></div><CardDescription>Cada tentativa permanece registada com o operador, o número de artigos e o número de etiquetas físicas.</CardDescription></CardHeader>
      <CardContent className="p-0">
        <div className="overflow-x-auto"><Table><TableHeader><TableRow><TableHead>Pedido</TableHead><TableHead>Operador</TableHead><TableHead>Encomendas</TableHead><TableHead>Artigos</TableHead><TableHead>Etiquetas</TableHead><TableHead>Estado</TableHead><TableHead>PrintNode</TableHead><TableHead><span className="sr-only">Ações</span></TableHead></TableRow></TableHeader>
          <TableBody>{jobs.map((job) => <TableRow key={job.id}><TableCell>{formatDateTime(job.requested_at)}</TableCell><TableCell>{job.requested_by_name || "—"}</TableCell><TableCell><p>{job.order_count}</p><p className="max-w-56 truncate text-xs text-muted-foreground">{(job.orders ?? []).map((entry) => entry.order_number).join(", ")}</p></TableCell><TableCell>{job.item_count}</TableCell><TableCell className="font-semibold">{job.label_count}</TableCell><TableCell><Badge variant={labelPrintStatusVariant(job.status)}>{labelPrintStatusLabels[job.status]}</Badge>{job.error_message && <p className="mt-1 max-w-xs text-xs text-destructive">{job.error_message}</p>}</TableCell><TableCell>{job.printnode_job_id ?? "—"}</TableCell><TableCell>{["submitting", "submitted", "sent_to_client"].includes(job.status) ? null : <ReprintJobButton job={job} />}</TableCell></TableRow>)}</TableBody>
        </Table></div>
        {!jobs.length && <p className="p-8 text-center text-sm text-muted-foreground">Ainda não existem trabalhos de impressão nesta campanha.</p>}
      </CardContent>
    </Card>
  </section>;
}
