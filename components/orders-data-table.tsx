"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ArrowRight, LoaderCircle, Search, Tags, X } from "lucide-react";
import { toast } from "sonner";
import { printOrdersLabelsAction } from "@/app/orders/actions";
import type { Order } from "@/lib/domain";
import { formatDateTime } from "@/lib/dates";
import { labelCountForItems } from "@/lib/label-layout";
import { formatCurrency, orderRevenueEstimate } from "@/lib/utils";
import { StatusBadge } from "@/components/status-badge";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

const statuses = [["all", "Todas"], ["pending", "Por aceitar"], ["accepted", "Aceites"], ["rejected", "Rejeitadas"], ["cancelled", "Canceladas"]] as const;

function listHref(route: string, status: string, search?: string) {
  const params = new URLSearchParams();
  if (status !== "all") params.set("estado", status);
  if (search) params.set("q", search);
  const query = params.toString();
  return query ? `${route}?${query}` : route;
}

export function OrdersDataTable({ orders, route, detailRoute, search, status, emptyMessage = "Sem encomendas neste estado" }: {
  orders: Order[];
  route: string;
  detailRoute: string;
  search?: string;
  status?: string;
  emptyMessage?: string;
}) {
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(() => new Set());
  const [printing, startPrinting] = useTransition();
  const activeStatus = statuses.some(([value]) => value === status) ? status! : "all";
  const eligibleOrders = orders.filter((order) => order.status === "accepted" && order.revision?.id === order.accepted_revision_id);
  const selectedOrders = eligibleOrders.filter((order) => selectedOrderIds.has(order.id));
  const allSelected = eligibleOrders.length > 0 && eligibleOrders.every((order) => selectedOrderIds.has(order.id));
  const someSelected = selectedOrders.length > 0 && !allSelected;
  const selectedItemCount = selectedOrders.reduce((total, order) => total + (order.revision?.items?.length ?? 0), 0);
  const selectedLabelCount = labelCountForItems(selectedItemCount);
  const revenueEstimates = orders.map((order) => orderRevenueEstimate(order.revision?.items));
  const knownRevenue = revenueEstimates.filter((estimate): estimate is NonNullable<typeof estimate> => estimate !== null);
  const totalRevenue = knownRevenue.length ? knownRevenue.reduce((total, estimate) => total + estimate.totalCents, 0) : null;
  const revenueComplete = knownRevenue.length === orders.length && knownRevenue.every((estimate) => estimate.complete);

  function toggleOrder(orderId: string, checked: boolean) {
    setSelectedOrderIds((current) => {
      const next = new Set(current);
      if (!checked) next.delete(orderId);
      else if (eligibleOrders.filter((order) => current.has(order.id)).length < 100) next.add(orderId);
      else toast.error("Pode imprimir até 100 encomendas de cada vez.");
      return next;
    });
  }

  function toggleAll(checked: boolean) {
    if (!checked) {
      setSelectedOrderIds(new Set());
      return;
    }
    const selected = eligibleOrders.slice(0, 100).map((order) => order.id);
    setSelectedOrderIds(new Set(selected));
    if (eligibleOrders.length > 100) toast.info("Foram selecionadas as primeiras 100 encomendas aceites.");
  }

  function printSelected() {
    const ids = selectedOrders.map((order) => order.id);
    startPrinting(async () => {
      const result = await printOrdersLabelsAction(ids);
      if (result.ok) {
        toast.success(result.message);
        setSelectedOrderIds(new Set());
      } else toast.error(result.message);
    });
  }

  return <div className="flex flex-col gap-4">
    <form action={route} className="flex flex-col gap-2 sm:flex-row">
      <FieldGroup className="flex-1">
        <Field>
          <FieldLabel htmlFor={`${route}-order-search`} className="sr-only">Pesquisar encomendas</FieldLabel>
          <Input id={`${route}-order-search`} name="q" defaultValue={search} placeholder="Nome do cliente ou número da encomenda" />
        </Field>
      </FieldGroup>
      {activeStatus !== "all" && <input type="hidden" name="estado" value={activeStatus} />}
      <Button variant="outline"><Search data-icon="inline-start" />Pesquisar</Button>
      {search && <Button asChild variant="ghost"><Link href={listHref(route, activeStatus)}><X data-icon="inline-start" />Limpar</Link></Button>}
    </form>

    <div className="flex gap-2 overflow-x-auto pb-1">
      {statuses.map(([value, label]) => <Button key={value} asChild variant={activeStatus === value ? "default" : "outline"} size="sm"><Link href={listHref(route, value, search)}>{label}</Link></Button>)}
    </div>

    <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3">
      <p className="text-sm text-muted-foreground">Selecione encomendas aceites para imprimir as etiquetas continuamente num único trabalho.</p>
      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button type="button" variant="outline" disabled={!selectedOrders.length || printing}>
            {printing ? <LoaderCircle className="animate-spin" /> : <Tags />}
            {printing ? "A enviar…" : `Imprimir selecionadas (${selectedOrders.length})`}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Imprimir etiquetas selecionadas?</AlertDialogTitle>
            <AlertDialogDescription>
              Será enviado um único trabalho para o PrintNode com {selectedLabelCount} etiqueta{selectedLabelCount === 1 ? "" : "s"} de {selectedOrders.length} encomenda{selectedOrders.length === 1 ? "" : "s"}. Os artigos ocupam os espaços disponíveis continuamente, mesmo quando muda a encomenda. A impressão começa assim que o PrintNode receber o trabalho.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancelar</AlertDialogCancel>
            <AlertDialogAction className="bg-primary text-primary-foreground hover:bg-primary/90" onClick={printSelected}>Imprimir agora</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>

    <div className="rounded-xl border bg-card">
      <Table>
        <TableHeader><TableRow><TableHead><Checkbox aria-label="Selecionar todas as encomendas aceites" checked={allSelected ? true : someSelected ? "indeterminate" : false} onCheckedChange={(checked) => toggleAll(checked === true)} disabled={!eligibleOrders.length || printing} /></TableHead><TableHead>Encomenda</TableHead><TableHead>Cliente</TableHead><TableHead>Tipo</TableHead><TableHead>Receção</TableHead><TableHead>Loja</TableHead><TableHead>Estimativa</TableHead><TableHead>Estado</TableHead><TableHead><span className="sr-only">Ações</span></TableHead></TableRow></TableHeader>
        <TableBody>
          {orders.map((order) => { const revenue = orderRevenueEstimate(order.revision?.items); const eligible = order.status === "accepted" && order.revision?.id === order.accepted_revision_id; return <TableRow key={order.id}>
            <TableCell><Checkbox aria-label={`Selecionar ${order.order_number}`} checked={selectedOrderIds.has(order.id)} onCheckedChange={(checked) => toggleOrder(order.id, checked === true)} disabled={!eligible || printing} /></TableCell>
            <TableCell className="font-mono text-xs font-semibold"><Link href={`${detailRoute}/${order.id}`} className="hover:underline">{order.order_number}</Link></TableCell>
            <TableCell className="font-medium">{order.revision?.customer_name || "Dados anonimizados"}</TableCell>
            <TableCell>{order.campaign ? <Badge variant="secondary">Sazonal · {order.campaign.name}</Badge> : <Badge variant="outline">Regular</Badge>}</TableCell>
            <TableCell>{order.revision ? <><p>{order.revision.fulfillment_type === "delivery" ? "Entrega" : "Levantamento"}</p><p className="text-xs text-muted-foreground">{formatDateTime(order.revision.pickup_at)}</p></> : "—"}</TableCell>
            <TableCell><p>{order.ordering_store?.name || "—"}</p>{order.revision?.fulfillment_type === "pickup" && order.pickup_store?.name && order.pickup_store.name !== order.ordering_store?.name && <p className="text-xs text-muted-foreground">Levantar: {order.pickup_store.name}</p>}</TableCell>
            <TableCell><p className="font-medium">{revenue ? formatCurrency(revenue.totalCents) : "—"}</p>{revenue && !revenue.complete && <p className="text-xs text-muted-foreground">Parcial</p>}</TableCell>
            <TableCell><StatusBadge status={order.status} revised={order.current_version > 1} /></TableCell>
            <TableCell className="text-right"><Button asChild variant="ghost" size="sm"><Link href={`${detailRoute}/${order.id}`}>Ver<ArrowRight data-icon="inline-end" /></Link></Button></TableCell>
          </TableRow>; })}
          {!orders.length && <TableRow><TableCell colSpan={9} className="py-10 text-center text-muted-foreground">{search ? "Nenhuma encomenda corresponde à pesquisa." : emptyMessage}</TableCell></TableRow>}
        </TableBody>
      </Table>
    </div>
    <div className="flex flex-wrap justify-between gap-2 text-sm text-muted-foreground"><p>{orders.length} {orders.length === 1 ? "encomenda" : "encomendas"}</p><p>Receita estimada: <span className="font-medium text-foreground">{totalRevenue === null ? "Sem preços definidos" : `${formatCurrency(totalRevenue)}${revenueComplete ? "" : " · parcial"}`}</span></p></div>
  </div>;
}
