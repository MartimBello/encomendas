"use client";

import { useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Braces,
  Eye,
  FileCheck2,
  LoaderCircle,
  MessageCircle,
  Pencil,
  Plus,
  RefreshCw,
  Save,
  Send,
  ShieldCheck,
} from "lucide-react";
import { toast } from "sonner";
import {
  createWhatsAppMessageTemplateAction,
  saveWhatsAppConfirmationTemplateAction,
  sendWhatsAppConfirmationsAction,
  syncWhatsAppMessageTemplatesAction,
  updateWhatsAppMessageTemplateAction,
} from "@/app/admin/whatsapp/actions";
import type {
  WhatsAppConfirmationRow,
  WhatsAppConfirmationStatus,
  WhatsAppManagedTemplate,
} from "@/lib/whatsapp-confirmation-data";
import { formatDateTime } from "@/lib/dates";
import {
  defaultWhatsAppConfirmationTemplate,
  prepareMetaPositionalWhatsAppTemplate,
  prepareMetaWhatsAppTemplate,
  renderMetaWhatsAppTemplate,
  updateWhatsAppParameterMapping,
  validateWhatsAppParameterMapping,
  validateWhatsAppTemplateName,
  whatsappTemplateFields,
  whatsappTemplateLanguages,
  whatsappPositionalParameterCount,
  type WhatsAppTemplateToken,
} from "@/lib/whatsapp-confirmations";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardFooter, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle, DialogTrigger } from "@/components/ui/dialog";
import { Field, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectGroup, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";

type CampaignOption = { id: string; name: string };
type BadgeVariant = "outline" | "pending" | "info" | "accepted" | "rejected" | "secondary";

const statusPresentation: Record<WhatsAppConfirmationStatus, { label: string; variant: BadgeVariant }> = {
  not_sent: { label: "Por enviar", variant: "outline" },
  pending: { label: "A enviar", variant: "pending" },
  accepted: { label: "Aceite pela Meta", variant: "info" },
  sent: { label: "Enviada", variant: "info" },
  delivered: { label: "Entregue", variant: "accepted" },
  read: { label: "Lida", variant: "accepted" },
  played: { label: "Reproduzida", variant: "accepted" },
  failed: { label: "Falhou", variant: "rejected" },
};

const templateStatusPresentation: Record<string, { label: string; variant: BadgeVariant }> = {
  APPROVED: { label: "Aprovado", variant: "accepted" },
  PENDING: { label: "Em análise", variant: "pending" },
  REJECTED: { label: "Rejeitado", variant: "rejected" },
  PAUSED: { label: "Pausado", variant: "pending" },
  DISABLED: { label: "Desativado", variant: "rejected" },
  IN_APPEAL: { label: "Em recurso", variant: "pending" },
  PENDING_DELETION: { label: "A eliminar", variant: "pending" },
  DELETED: { label: "Eliminado", variant: "outline" },
  LIMIT_EXCEEDED: { label: "Limite excedido", variant: "rejected" },
  ARCHIVED: { label: "Arquivado", variant: "outline" },
};

function templatePresentation(status: string) {
  return templateStatusPresentation[status] ?? { label: status, variant: "secondary" as const };
}

function OrderPreviewDialog({
  row,
  template,
  parameterMapping,
}: {
  row: WhatsAppConfirmationRow;
  template: WhatsAppManagedTemplate | null;
  parameterMapping: string[];
}) {
  const mapping = template
    ? validateWhatsAppParameterMapping(parameterMapping, template.parameterCount)
    : { ok: false as const };
  const preview = template && mapping.ok
    ? renderMetaWhatsAppTemplate(template.body, mapping.mapping, row.templateValues)
    : "Associe o modelo e todos os campos para gerar a pré-visualização.";

  return <Dialog>
    <DialogTrigger asChild>
      <Button variant="ghost" size="sm"><Eye data-icon="inline-start" />Pré-visualizar</Button>
    </DialogTrigger>
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>Mensagem · {row.orderNumber}</DialogTitle>
        <DialogDescription>{row.customerName} · {row.customerPhone || "Sem telefone"}</DialogDescription>
      </DialogHeader>
      <div className="max-h-[60vh] overflow-y-auto rounded-xl bg-muted p-4 text-sm leading-relaxed whitespace-pre-wrap">
        {preview}
      </div>
    </DialogContent>
  </Dialog>;
}

function EditMetaTemplateDialog({
  template,
  managementConfigured,
}: {
  template: WhatsAppManagedTemplate;
  managementConfigured: boolean;
}) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [open, setOpen] = useState(false);
  const [body, setBody] = useState(template.body);
  const [parameterMapping, setParameterMapping] = useState<string[]>(template.suggestedParameterMapping);
  const [selectedField, setSelectedField] = useState<WhatsAppTemplateToken>("customer_name");
  const [updating, startUpdating] = useTransition();
  const parameterCount = Math.min(100, whatsappPositionalParameterCount(body));
  const effectiveMapping = Array.from(
    { length: parameterCount },
    (_, index) => parameterMapping[index] ?? "",
  );
  const validation = prepareMetaPositionalWhatsAppTemplate(body, effectiveMapping);
  const editable = template.parameterFormat === "POSITIONAL"
    && template.status !== "DELETED"
    && template.status !== "PENDING_DELETION";

  function resetEditor() {
    const count = whatsappPositionalParameterCount(template.body);
    setBody(template.body);
    setParameterMapping(
      template.suggestedParameterMapping.length === count
        ? template.suggestedParameterMapping
        : Array.from({ length: count }, () => ""),
    );
  }

  function changeOpen(nextOpen: boolean) {
    if (nextOpen) resetEditor();
    setOpen(nextOpen);
  }

  function updateMapping(index: number, token: string) {
    setParameterMapping(effectiveMapping.map((value, mappingIndex) => (
      mappingIndex === index ? token : value
    )));
  }

  function insertField() {
    let fieldIndex = effectiveMapping.indexOf(selectedField);
    let nextMapping = effectiveMapping;
    if (fieldIndex < 0) {
      nextMapping = [...effectiveMapping, selectedField];
      fieldIndex = nextMapping.length - 1;
      setParameterMapping(nextMapping);
    }

    const token = `{{${fieldIndex + 1}}}`;
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? body.length;
    const end = textarea?.selectionEnd ?? start;
    setBody(`${body.slice(0, start)}${token}${body.slice(end)}`);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function updateTemplate() {
    if (!validation.ok) return;
    startUpdating(async () => {
      const result = await updateWhatsAppMessageTemplateAction(
        template.id,
        validation.body,
        validation.parameterMapping,
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      setOpen(false);
      router.refresh();
    });
  }

  return <Dialog open={open} onOpenChange={changeOpen}>
    <DialogTrigger asChild>
      <Button variant="ghost" size="sm" disabled={!managementConfigured || !editable}>
        <Pencil data-icon="inline-start" />Editar
      </Button>
    </DialogTrigger>
    <DialogContent className="max-w-2xl">
      <DialogHeader>
        <DialogTitle>Editar modelo · {template.name}</DialogTitle>
        <DialogDescription>
          O nome e o idioma não podem ser alterados. Alterar o conteúdo pode colocar o modelo novamente em análise pela Meta.
        </DialogDescription>
      </DialogHeader>
      <FieldGroup>
        <Field data-invalid={!validation.ok || undefined}>
          <FieldLabel htmlFor={`edit-template-body-${template.id}`}>Mensagem</FieldLabel>
          <Textarea
            ref={textareaRef}
            id={`edit-template-body-${template.id}`}
            value={body}
            onChange={(event) => setBody(event.target.value)}
            rows={10}
            maxLength={1024}
            aria-invalid={!validation.ok}
          />
          <FieldDescription>
            {body.length} de 1024 caracteres. Preserve variáveis como {`{{1}}`} e {`{{2}}`} ou insira um campo abaixo.
          </FieldDescription>
          {!validation.ok && <FieldError>{validation.message}</FieldError>}
        </Field>
        <Field>
          <FieldLabel htmlFor={`edit-template-field-${template.id}`}>Inserir campo da encomenda</FieldLabel>
          <div className="flex flex-col gap-2 sm:flex-row">
            <Select value={selectedField} onValueChange={(value) => setSelectedField(value as WhatsAppTemplateToken)}>
              <SelectTrigger id={`edit-template-field-${template.id}`}><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {whatsappTemplateFields.map((field) => <SelectItem key={field.token} value={field.token}>{field.label}</SelectItem>)}
                </SelectGroup>
              </SelectContent>
            </Select>
            <Button type="button" variant="outline" onClick={insertField}><Braces data-icon="inline-start" />Inserir</Button>
          </div>
        </Field>
        {Array.from({ length: parameterCount }, (_, index) => <Field key={index}>
          <FieldLabel htmlFor={`edit-template-${template.id}-parameter-${index + 1}`}>Variável {`{{${index + 1}}}`}</FieldLabel>
          <Select value={effectiveMapping[index] ?? ""} onValueChange={(value) => updateMapping(index, value)}>
            <SelectTrigger id={`edit-template-${template.id}-parameter-${index + 1}`}>
              <SelectValue placeholder="Escolha um campo da encomenda" />
            </SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {whatsappTemplateFields.map((field) => <SelectItem key={field.token} value={field.token}>{field.label}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>)}
      </FieldGroup>
      <DialogFooter>
        <Button type="button" variant="outline" onClick={() => setOpen(false)} disabled={updating}>Cancelar</Button>
        <Button type="button" onClick={updateTemplate} disabled={updating || !validation.ok}>
          {updating ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Save data-icon="inline-start" />}
          {updating ? "A atualizar…" : "Atualizar na Meta"}
        </Button>
      </DialogFooter>
    </DialogContent>
  </Dialog>;
}

export function WhatsAppConfirmationManager({
  campaigns,
  selectedCampaignId,
  templates,
  initialSelectedTemplateId,
  initialParameterMapping,
  rows,
  sendingConfigured,
  managementConfigured,
  storageConfigured,
}: {
  campaigns: CampaignOption[];
  selectedCampaignId: string;
  templates: WhatsAppManagedTemplate[];
  initialSelectedTemplateId: string | null;
  initialParameterMapping: string[];
  rows: WhatsAppConfirmationRow[];
  sendingConfigured: boolean;
  managementConfigured: boolean;
  storageConfigured: boolean;
}) {
  const router = useRouter();
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const [newTemplateName, setNewTemplateName] = useState("");
  const [newTemplateLanguage, setNewTemplateLanguage] = useState("pt_PT");
  const [newTemplateBody, setNewTemplateBody] = useState(defaultWhatsAppConfirmationTemplate);
  const [newTemplateParameterMapping, setNewTemplateParameterMapping] = useState<string[]>([]);
  const [selectedField, setSelectedField] = useState<WhatsAppTemplateToken>("customer_name");
  const [selectedTemplateId, setSelectedTemplateId] = useState(initialSelectedTemplateId ?? "");
  const [savedTemplateId, setSavedTemplateId] = useState(initialSelectedTemplateId ?? "");
  const [parameterMapping, setParameterMapping] = useState<string[]>(initialParameterMapping);
  const [savedParameterMapping, setSavedParameterMapping] = useState<string[]>(initialParameterMapping);
  const [selectedOrderIds, setSelectedOrderIds] = useState<Set<string>>(new Set());
  const [confirmationIds, setConfirmationIds] = useState<string[] | null>(null);
  const [creating, startCreating] = useTransition();
  const [syncing, startSyncing] = useTransition();
  const [saving, startSaving] = useTransition();
  const [sending, startSending] = useTransition();

  const selectedTemplate = templates.find((template) => template.id === selectedTemplateId) ?? null;
  const newTemplateParameterCount = Math.min(100, whatsappPositionalParameterCount(newTemplateBody));
  const newTemplateEffectiveMapping = Array.from(
    { length: newTemplateParameterCount },
    (_, index) => newTemplateParameterMapping[index] ?? "",
  );
  const draftValidation = prepareMetaWhatsAppTemplate(newTemplateBody, newTemplateEffectiveMapping);
  const nameValidation = validateWhatsAppTemplateName(newTemplateName);
  const mappingValidation = selectedTemplate
    ? validateWhatsAppParameterMapping(parameterMapping, selectedTemplate.parameterCount)
    : { ok: false as const, message: "Selecione um modelo." };
  const configurationDirty = selectedTemplateId !== savedTemplateId
    || parameterMapping.join("\0") !== savedParameterMapping.join("\0");
  const liveTemplateReady = Boolean(
    selectedTemplate
      && selectedTemplate.status === "APPROVED"
      && selectedTemplate.parameterFormat === "POSITIONAL"
      && mappingValidation.ok,
  );
  const selectableRows = useMemo(
    () => rows.filter((row) => row.canSend && row.confirmationStatus !== "pending"),
    [rows],
  );
  const pendingRows = useMemo(
    () => selectableRows.filter((row) => row.confirmationStatus === "not_sent" || row.confirmationStatus === "failed"),
    [selectableRows],
  );
  const selectedRows = selectableRows.filter((row) => selectedOrderIds.has(row.orderId));
  const allSelected = selectableRows.length > 0 && selectedRows.length === selectableRows.length;
  const someSelected = selectedRows.length > 0 && !allSelected;
  const canDispatch = sendingConfigured && storageConfigured && liveTemplateReady && !configurationDirty;

  function insertField() {
    const token = `{{${selectedField}}}`;
    const textarea = textareaRef.current;
    const start = textarea?.selectionStart ?? newTemplateBody.length;
    const end = textarea?.selectionEnd ?? start;
    const next = `${newTemplateBody.slice(0, start)}${token}${newTemplateBody.slice(end)}`;
    setNewTemplateBody(next);
    requestAnimationFrame(() => {
      textarea?.focus();
      textarea?.setSelectionRange(start + token.length, start + token.length);
    });
  }

  function createTemplate() {
    if (!draftValidation.ok || !nameValidation.ok) return;
    startCreating(async () => {
      const result = await createWhatsAppMessageTemplateAction(
        nameValidation.name,
        newTemplateLanguage,
        newTemplateBody,
        newTemplateEffectiveMapping,
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      toast.success(result.message);
      setNewTemplateName("");
      setNewTemplateParameterMapping([]);
      router.refresh();
    });
  }

  function updateNewTemplateMapping(index: number, token: string) {
    setNewTemplateParameterMapping((current) => updateWhatsAppParameterMapping(
      current,
      index,
      token as WhatsAppTemplateToken,
      newTemplateParameterCount,
    ));
  }

  function syncTemplates() {
    startSyncing(async () => {
      const result = await syncWhatsAppMessageTemplatesAction();
      if (!result.ok) toast.error(result.message);
      else toast.success(result.message);
      router.refresh();
    });
  }

  function selectTemplate(templateId: string) {
    const template = templates.find((candidate) => candidate.id === templateId);
    setSelectedTemplateId(templateId);
    if (!template) {
      setParameterMapping([]);
      return;
    }
    setParameterMapping(
      template.suggestedParameterMapping.length === template.parameterCount
        ? template.suggestedParameterMapping
        : Array.from({ length: template.parameterCount }, () => ""),
    );
  }

  function updateMapping(index: number, token: string) {
    if (!selectedTemplate) return;
    setParameterMapping((current) => updateWhatsAppParameterMapping(
      current,
      index,
      token as WhatsAppTemplateToken,
      selectedTemplate.parameterCount,
    ));
  }

  function saveCampaignConfiguration() {
    if (!selectedTemplate || !mappingValidation.ok) return;
    startSaving(async () => {
      const result = await saveWhatsAppConfirmationTemplateAction(
        selectedCampaignId,
        selectedTemplate.id,
        mappingValidation.mapping,
      );
      if (!result.ok) {
        toast.error(result.message);
        return;
      }
      setSavedTemplateId(selectedTemplate.id);
      setSavedParameterMapping(mappingValidation.mapping);
      toast.success(result.message);
      router.refresh();
    });
  }

  function requestSend(orderIds: string[]) {
    if (configurationDirty) {
      toast.error("Guarde a associação do modelo antes de enviar.");
      return;
    }
    if (orderIds.length) setConfirmationIds(orderIds);
  }

  function sendConfirmed() {
    const orderIds = confirmationIds ?? [];
    setConfirmationIds(null);
    startSending(async () => {
      let sent = 0;
      let failed = 0;
      let trackingFailures = 0;
      let blockingMessage: string | null = null;
      for (let index = 0; index < orderIds.length; index += 100) {
        const result = await sendWhatsAppConfirmationsAction(selectedCampaignId, orderIds.slice(index, index + 100));
        sent += result.sent ?? 0;
        failed += result.failed ?? 0;
        trackingFailures += result.trackingFailures ?? 0;
        if (!result.ok && result.sent === undefined && result.failed === undefined) {
          blockingMessage = result.message;
          break;
        }
      }
      const summary = blockingMessage ?? [
        `${sent} enviada${sent === 1 ? "" : "s"}`,
        failed ? `${failed} não enviada${failed === 1 ? "" : "s"}` : null,
        trackingFailures ? `${trackingFailures} sem atualização do registo` : null,
      ].filter(Boolean).join(" · ");
      if (blockingMessage || sent === 0) toast.error(summary);
      else if (failed || trackingFailures) toast.warning(summary);
      else toast.success(summary);
      setSelectedOrderIds(new Set());
      router.refresh();
    });
  }

  function toggleAll(checked: boolean) {
    setSelectedOrderIds(checked ? new Set(selectableRows.map((row) => row.orderId)) : new Set());
  }

  function toggleOrder(orderId: string, checked: boolean) {
    setSelectedOrderIds((current) => {
      const next = new Set(current);
      if (checked) next.add(orderId);
      else next.delete(orderId);
      return next;
    });
  }

  return <div className="flex flex-col gap-5">
    <Card>
      <CardHeader>
        <CardTitle>Campanha</CardTitle>
        <CardDescription>Escolha a campanha sazonal cujas confirmações pretende gerir.</CardDescription>
      </CardHeader>
      <CardContent>
        <Field>
          <FieldLabel htmlFor="whatsapp-campaign">Campanha sazonal</FieldLabel>
          <Select value={selectedCampaignId} onValueChange={(value) => router.push(`/admin/whatsapp?campaign=${value}`)}>
            <SelectTrigger id="whatsapp-campaign"><SelectValue /></SelectTrigger>
            <SelectContent>
              <SelectGroup>
                {campaigns.map((campaign) => <SelectItem key={campaign.id} value={campaign.id}>{campaign.name}</SelectItem>)}
              </SelectGroup>
            </SelectContent>
          </Select>
        </Field>
      </CardContent>
    </Card>

    <Alert>
      <ShieldCheck />
      <AlertTitle>Envios iniciados pela empresa usam modelos aprovados</AlertTitle>
      <AlertDescription>
        Os modelos são submetidos à Meta como Utility. Depois de aprovados, podem iniciar uma confirmação sem uma mensagem prévia do cliente. Confirme que cada cliente deu consentimento para receber mensagens por WhatsApp.
      </AlertDescription>
    </Alert>

    {!managementConfigured && <Alert>
      <AlertTitle>Gestão de modelos por configurar</AlertTitle>
      <AlertDescription>Defina WHATSAPP_BUSINESS_ACCOUNT_ID e use um token com whatsapp_business_management.</AlertDescription>
    </Alert>}
    {!sendingConfigured && <Alert>
      <AlertTitle>API de envio por configurar</AlertTitle>
      <AlertDescription>Defina WHATSAPP_ACCESS_TOKEN e WHATSAPP_PHONE_NUMBER_ID no servidor.</AlertDescription>
    </Alert>}
    {!storageConfigured && <Alert>
      <AlertTitle>Registo de envios indisponível</AlertTitle>
      <AlertDescription>Defina SUPABASE_SERVICE_ROLE_KEY para guardar envios e relacionar estados de entrega.</AlertDescription>
    </Alert>}

    <Card>
      <CardHeader>
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="flex flex-col gap-1.5">
            <CardTitle className="flex items-center gap-2"><FileCheck2 />Modelos da Meta</CardTitle>
            <CardDescription>Crie e edite modelos Utility e acompanhe a aprovação sem sair da aplicação.</CardDescription>
          </div>
          <Button variant="outline" onClick={syncTemplates} disabled={syncing || !managementConfigured}>
            {syncing ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <RefreshCw data-icon="inline-start" />}
            {syncing ? "A sincronizar…" : "Sincronizar"}
          </Button>
        </div>
      </CardHeader>
      <CardContent className="flex flex-col gap-6">
        <FieldGroup>
          <div className="grid gap-4 md:grid-cols-2">
            <Field data-invalid={newTemplateName.length > 0 && !nameValidation.ok || undefined}>
              <FieldLabel htmlFor="meta-template-name">Nome do novo modelo</FieldLabel>
              <Input
                id="meta-template-name"
                value={newTemplateName}
                onChange={(event) => setNewTemplateName(event.target.value)}
                placeholder="seasonal_order_confirmation"
                aria-invalid={newTemplateName.length > 0 && !nameValidation.ok}
              />
              <FieldDescription>Apenas minúsculas, números e underscores.</FieldDescription>
              {newTemplateName.length > 0 && !nameValidation.ok && <FieldError>{nameValidation.message}</FieldError>}
            </Field>
            <Field>
              <FieldLabel htmlFor="meta-template-language">Idioma</FieldLabel>
              <Select value={newTemplateLanguage} onValueChange={setNewTemplateLanguage}>
                <SelectTrigger id="meta-template-language"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {whatsappTemplateLanguages.map((language) => <SelectItem key={language.code} value={language.code}>{language.label}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>
          </div>
          <Field data-invalid={!draftValidation.ok || undefined}>
            <FieldLabel htmlFor="meta-template-body">Corpo do modelo</FieldLabel>
            <Textarea
              ref={textareaRef}
              id="meta-template-body"
              value={newTemplateBody}
              onChange={(event) => setNewTemplateBody(event.target.value)}
              rows={10}
              maxLength={1024}
              aria-invalid={!draftValidation.ok}
            />
            <FieldDescription>{newTemplateBody.length} de 1024 caracteres. A Meta recebe exemplos para todos os campos.</FieldDescription>
            {!draftValidation.ok && <FieldError>{draftValidation.message}</FieldError>}
          </Field>
          {newTemplateParameterCount === 0 && <Field>
            <FieldLabel htmlFor="meta-template-field">Inserir campo da encomenda</FieldLabel>
            <div className="flex flex-col gap-2 sm:flex-row">
              <Select value={selectedField} onValueChange={(value) => setSelectedField(value as WhatsAppTemplateToken)}>
                <SelectTrigger id="meta-template-field"><SelectValue /></SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {whatsappTemplateFields.map((field) => <SelectItem key={field.token} value={field.token}>{field.label} · {`{{${field.token}}}`}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <Button type="button" variant="outline" onClick={insertField}><Braces data-icon="inline-start" />Inserir</Button>
            </div>
          </Field>}
          {Array.from({ length: newTemplateParameterCount }, (_, index) => <Field key={index}>
            <FieldLabel htmlFor={`new-template-parameter-${index + 1}`}>Variável {`{{${index + 1}}}`}</FieldLabel>
            <Select
              value={newTemplateEffectiveMapping[index] ?? ""}
              onValueChange={(value) => updateNewTemplateMapping(index, value)}
            >
              <SelectTrigger id={`new-template-parameter-${index + 1}`}>
                <SelectValue placeholder="Escolha um campo da encomenda" />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {whatsappTemplateFields.map((field) => (
                    <SelectItem key={field.token} value={field.token}>{field.label}</SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>)}
          <Button
            type="button"
            className="self-start"
            onClick={createTemplate}
            disabled={creating || !managementConfigured || !draftValidation.ok || !nameValidation.ok}
          >
            {creating ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Plus data-icon="inline-start" />}
            {creating ? "A submeter…" : "Submeter à Meta"}
          </Button>
        </FieldGroup>

        <div className="overflow-x-auto">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Modelo</TableHead>
                <TableHead>Categoria</TableHead>
                <TableHead>Estado</TableHead>
                <TableHead>Campos</TableHead>
                <TableHead>Sincronização</TableHead>
                <TableHead><span className="sr-only">Ações</span></TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {templates.map((template) => {
                const presentation = templatePresentation(template.status);
                return <TableRow key={template.id}>
                  <TableCell>
                    <p className="font-medium">{template.name}</p>
                    <p className="text-xs text-muted-foreground">{template.language}</p>
                    {template.rejectionReason && <p className="mt-1 max-w-md text-xs text-destructive">{template.rejectionReason}</p>}
                  </TableCell>
                  <TableCell><Badge variant="outline">{template.category}</Badge></TableCell>
                  <TableCell><Badge variant={presentation.variant}>{presentation.label}</Badge></TableCell>
                  <TableCell>{template.parameterCount}</TableCell>
                  <TableCell className="text-xs text-muted-foreground">{formatDateTime(template.lastSyncedAt)}</TableCell>
                  <TableCell className="text-right">
                    <EditMetaTemplateDialog template={template} managementConfigured={managementConfigured} />
                  </TableCell>
                </TableRow>;
              })}
              {!templates.length && <TableRow>
                <TableCell colSpan={6} className="py-10 text-center text-muted-foreground">
                  Ainda não existem modelos sincronizados.
                </TableCell>
              </TableRow>}
            </TableBody>
          </Table>
        </div>
      </CardContent>
    </Card>

    <Card>
      <CardHeader>
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
          <div className="flex flex-col gap-1.5">
            <CardTitle>Modelo da campanha</CardTitle>
            <CardDescription>Associe um modelo aprovado e defina qual campo da encomenda preenche cada variável.</CardDescription>
          </div>
          <Button
            onClick={saveCampaignConfiguration}
            disabled={saving || !configurationDirty || !selectedTemplate || !mappingValidation.ok}
          >
            {saving ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Save data-icon="inline-start" />}
            {saving ? "A guardar…" : "Guardar associação"}
          </Button>
        </div>
      </CardHeader>
      <CardContent>
        <FieldGroup>
          <Field>
            <FieldLabel htmlFor="campaign-meta-template">Modelo da Meta</FieldLabel>
            <Select value={selectedTemplateId} onValueChange={selectTemplate}>
              <SelectTrigger id="campaign-meta-template"><SelectValue placeholder="Selecione um modelo" /></SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {templates.filter((template) => template.parameterFormat === "POSITIONAL").map((template) => (
                    <SelectItem key={template.id} value={template.id}>
                      {template.name} · {template.language} · {templatePresentation(template.status).label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </Field>

          {selectedTemplate && <div className="flex flex-col gap-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge variant={templatePresentation(selectedTemplate.status).variant}>{templatePresentation(selectedTemplate.status).label}</Badge>
              <Badge variant="outline">{selectedTemplate.category}</Badge>
              <span className="text-sm text-muted-foreground">{selectedTemplate.name} · {selectedTemplate.language}</span>
            </div>
            <div className="rounded-xl bg-muted p-4 text-sm leading-relaxed whitespace-pre-wrap">{selectedTemplate.body}</div>
            {Array.from({ length: selectedTemplate.parameterCount }, (_, index) => <Field key={index}>
              <FieldLabel htmlFor={`template-parameter-${index + 1}`}>Variável {`{{${index + 1}}}`}</FieldLabel>
              <Select value={parameterMapping[index] ?? ""} onValueChange={(value) => updateMapping(index, value)}>
                <SelectTrigger id={`template-parameter-${index + 1}`}><SelectValue placeholder="Escolha um campo da encomenda" /></SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    {whatsappTemplateFields.map((field) => <SelectItem key={field.token} value={field.token}>{field.label}</SelectItem>)}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </Field>)}
            {!mappingValidation.ok && <FieldError>{mappingValidation.message}</FieldError>}
          </div>}
        </FieldGroup>
      </CardContent>
      {configurationDirty && <CardFooter>
        <p className="text-sm text-muted-foreground">Existem alterações por guardar. Os envios ficam bloqueados até guardar a associação.</p>
      </CardFooter>}
    </Card>

    <Card>
      <CardHeader>
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-start">
          <div className="flex flex-col gap-1.5">
            <CardTitle className="flex items-center gap-2"><MessageCircle />Confirmações de encomenda</CardTitle>
            <CardDescription>{rows.length} encomenda{rows.length === 1 ? "" : "s"} na campanha · {selectableRows.length} {selectableRows.length === 1 ? "elegível" : "elegíveis"} para envio.</CardDescription>
          </div>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => requestSend(selectedRows.map((row) => row.orderId))} disabled={sending || !canDispatch || selectedRows.length === 0}>
              <Send data-icon="inline-start" />Enviar selecionadas ({selectedRows.length})
            </Button>
            <Button onClick={() => requestSend(pendingRows.map((row) => row.orderId))} disabled={sending || !canDispatch || pendingRows.length === 0}>
              {sending ? <LoaderCircle data-icon="inline-start" className="animate-spin" /> : <Send data-icon="inline-start" />}
              Enviar pendentes ({pendingRows.length})
            </Button>
          </div>
        </div>
      </CardHeader>
      <CardContent className="overflow-x-auto">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>
                <Checkbox
                  aria-label="Selecionar todas as encomendas elegíveis"
                  checked={allSelected ? true : someSelected ? "indeterminate" : false}
                  onCheckedChange={(checked) => toggleAll(checked === true)}
                  disabled={selectableRows.length === 0 || sending}
                />
              </TableHead>
              <TableHead>Encomenda</TableHead>
              <TableHead>Cliente</TableHead>
              <TableHead>Estado</TableHead>
              <TableHead><span className="sr-only">Ações</span></TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.map((row) => {
              const presentation = statusPresentation[row.confirmationStatus];
              const selectable = row.canSend && row.confirmationStatus !== "pending";
              return <TableRow key={row.orderId}>
                <TableCell>
                  <Checkbox
                    aria-label={`Selecionar ${row.orderNumber}`}
                    checked={selectedOrderIds.has(row.orderId)}
                    onCheckedChange={(checked) => toggleOrder(row.orderId, checked === true)}
                    disabled={!selectable || sending}
                  />
                </TableCell>
                <TableCell>
                  <p className="font-medium">{row.orderNumber}</p>
                  <p className="text-xs text-muted-foreground">{row.serviceLabel}</p>
                </TableCell>
                <TableCell>
                  <p>{row.customerName}</p>
                  <p className="text-xs text-muted-foreground">{row.customerPhone || "Sem telefone"}</p>
                  {row.ineligibleReason && <p className="mt-1 max-w-xs text-xs text-muted-foreground">{row.ineligibleReason}</p>}
                </TableCell>
                <TableCell>
                  <Badge variant={presentation.variant}>{presentation.label}</Badge>
                  {row.lastStatusAt && <p className="mt-1 text-xs text-muted-foreground">{formatDateTime(row.lastStatusAt)}</p>}
                  {row.lastError && <p className="mt-1 max-w-xs truncate text-xs text-destructive" title={row.lastError}>{row.lastError}</p>}
                </TableCell>
                <TableCell className="text-right">
                  <OrderPreviewDialog row={row} template={selectedTemplate} parameterMapping={parameterMapping} />
                </TableCell>
              </TableRow>;
            })}
            {!rows.length && <TableRow>
              <TableCell colSpan={5} className="py-10 text-center text-muted-foreground">Ainda não existem encomendas nesta campanha.</TableCell>
            </TableRow>}
          </TableBody>
        </Table>
      </CardContent>
    </Card>

    <AlertDialog open={confirmationIds !== null} onOpenChange={(open) => { if (!open) setConfirmationIds(null); }}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>Enviar confirmações por WhatsApp?</AlertDialogTitle>
          <AlertDialogDescription>
            Serão enviadas {confirmationIds?.length ?? 0} mensagem{confirmationIds?.length === 1 ? "" : "s"} usando o modelo aprovado {selectedTemplate?.name}. Esta ação não pode ser anulada.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel>Cancelar</AlertDialogCancel>
          <AlertDialogAction onClick={sendConfirmed}>Enviar agora</AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  </div>;
}
