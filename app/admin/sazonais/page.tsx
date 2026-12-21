import Link from "next/link";
import { ChartNoAxesColumn, Ellipsis, MessageCircle, Pencil } from "lucide-react";
import { getSeasonalCampaigns } from "@/lib/data";
import { formatDateTime } from "@/lib/dates";
import { PageHeader } from "@/components/page-header";
import { SeasonalCampaignCreateDialog } from "@/components/seasonal-admin-forms";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";

function periodState(opens: string, closes: string) {
  const now = Date.now();
  if (now < new Date(opens).getTime()) return { label: "Agendada", variant: "info" as const };
  if (now > new Date(closes).getTime()) return { label: "Encerrada", variant: "cancelled" as const };
  return { label: "A aceitar", variant: "accepted" as const };
}

export default async function SeasonalAdminPage() {
  const campaigns = await getSeasonalCampaigns(true);

  return <>
    <PageHeader
      title="Campanhas sazonais"
      description="Crie campanhas para Natal, Páscoa e outras épocas e abra cada campanha para configurar todos os detalhes."
      actions={<SeasonalCampaignCreateDialog />}
    />
    <Card>
      <CardHeader>
        <CardTitle>Campanhas configuradas</CardTitle>
        <CardDescription>O menu, os dias de levantamento e o período de aceitação são geridos dentro de cada campanha.</CardDescription>
      </CardHeader>
      <CardContent>
        <Table>
          <TableHeader><TableRow><TableHead>Campanha</TableHead><TableHead>Aceitação de encomendas</TableHead><TableHead>Configuração</TableHead><TableHead>Estado</TableHead><TableHead><span className="sr-only">Ações</span></TableHead></TableRow></TableHeader>
          <TableBody>
            {campaigns.map((campaign) => {
              const state = periodState(campaign.ordering_opens_at, campaign.ordering_closes_at);
              return <TableRow key={campaign.id}>
                <TableCell><p className="font-medium">{campaign.name}</p><p className="text-xs text-muted-foreground">{campaign.description || "Sem descrição"}</p></TableCell>
                <TableCell><p>{formatDateTime(campaign.ordering_opens_at)}</p><p className="text-xs text-muted-foreground">até {formatDateTime(campaign.ordering_closes_at)}</p></TableCell>
                <TableCell>{campaign.products?.length ?? 0} artigos · {campaign.pickup_slots?.length ?? 0} levantamentos</TableCell>
                <TableCell><Badge variant={campaign.active ? state.variant : "outline"}>{campaign.active ? state.label : "Inativa"}</Badge></TableCell>
                <TableCell className="text-right"><DropdownMenu><DropdownMenuTrigger asChild><Button variant="ghost" size="icon" aria-label={`Ações para ${campaign.name}`}><Ellipsis /></Button></DropdownMenuTrigger><DropdownMenuContent align="end"><DropdownMenuGroup><DropdownMenuItem asChild><Link href={`/admin/whatsapp?campaign=${campaign.id}`}><MessageCircle />Confirmações WhatsApp</Link></DropdownMenuItem><DropdownMenuItem asChild><Link href={`/admin/sazonais/${campaign.id}/relatorios`}><ChartNoAxesColumn />Gestão de campanha</Link></DropdownMenuItem><DropdownMenuItem asChild><Link href={`/admin/sazonais/${campaign.id}`}><Pencil />Editar</Link></DropdownMenuItem></DropdownMenuGroup></DropdownMenuContent></DropdownMenu></TableCell>
              </TableRow>;
            })}
            {!campaigns.length && <TableRow><TableCell colSpan={5} className="py-10 text-center text-muted-foreground">Ainda não existem campanhas sazonais.</TableCell></TableRow>}
          </TableBody>
        </Table>
      </CardContent>
    </Card>
  </>;
}
