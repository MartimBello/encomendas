import { MessageCircle } from "lucide-react";
import { getSeasonalCampaigns } from "@/lib/data";
import { getWhatsAppConfirmationDashboard } from "@/lib/whatsapp-confirmation-data";
import { EmptyState } from "@/components/empty-state";
import { PageHeader } from "@/components/page-header";
import { WhatsAppConfirmationManager } from "@/components/whatsapp-confirmation-manager";

export default async function WhatsAppConfirmationsPage({
  searchParams,
}: {
  searchParams: Promise<{ campaign?: string }>;
}) {
  const [campaigns, query] = await Promise.all([getSeasonalCampaigns(true), searchParams]);
  if (!campaigns.length) {
    return <>
      <PageHeader title="Confirmações WhatsApp" description="Prepare e acompanhe confirmações manuais para campanhas sazonais." />
      <EmptyState icon={MessageCircle} title="Sem campanhas sazonais" description="Crie primeiro uma campanha sazonal para configurar as mensagens de confirmação." />
    </>;
  }

  const selectedCampaign = campaigns.find((campaign) => campaign.id === query.campaign) ?? campaigns[0];
  const dashboard = await getWhatsAppConfirmationDashboard(selectedCampaign.id);

  return <>
    <PageHeader title="Confirmações WhatsApp" description="Submeta modelos à Meta, associe campos das encomendas, envie e acompanhe confirmações sazonais." />
    <WhatsAppConfirmationManager
      key={selectedCampaign.id}
      campaigns={campaigns.map((campaign) => ({ id: campaign.id, name: campaign.name }))}
      selectedCampaignId={selectedCampaign.id}
      templates={dashboard.templates}
      initialSelectedTemplateId={dashboard.selectedTemplateId}
      initialParameterMapping={dashboard.parameterMapping}
      rows={dashboard.rows}
      sendingConfigured={dashboard.sendingConfigured}
      managementConfigured={dashboard.managementConfigured}
      storageConfigured={dashboard.storageConfigured}
    />
  </>;
}
