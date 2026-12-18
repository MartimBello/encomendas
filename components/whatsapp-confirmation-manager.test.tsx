import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { WhatsAppConfirmationManager } from "@/components/whatsapp-confirmation-manager";
import type { WhatsAppManagedTemplate } from "@/lib/whatsapp-confirmation-data";

const refresh = vi.fn();
const updateTemplate = vi.fn();

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh }),
}));

vi.mock("@/app/admin/whatsapp/actions", () => ({
  createWhatsAppMessageTemplateAction: vi.fn(),
  saveWhatsAppConfirmationTemplateAction: vi.fn(),
  sendWhatsAppConfirmationsAction: vi.fn(),
  syncWhatsAppMessageTemplatesAction: vi.fn(),
  updateWhatsAppMessageTemplateAction: (...args: unknown[]) => updateTemplate(...args),
}));

vi.mock("sonner", () => ({
  toast: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}));

const template: WhatsAppManagedTemplate = {
  id: "11111111-1111-4111-8111-111111111111",
  providerTemplateId: "meta-template-1",
  name: "seasonal_order_confirmation",
  language: "pt_PT",
  category: "UTILITY",
  status: "APPROVED",
  parameterFormat: "POSITIONAL",
  body: "Olá {{1}}, confirmamos a encomenda {{2}}.",
  parameterCount: 2,
  suggestedParameterMapping: ["customer_name", "order_number"],
  qualityScore: null,
  rejectionReason: null,
  lastSyncedAt: "2026-12-18T00:00:00.000Z",
};

afterEach(cleanup);

describe("WhatsApp confirmation manager", () => {
  beforeEach(() => {
    refresh.mockReset();
    updateTemplate.mockReset();
    updateTemplate.mockResolvedValue({ ok: true, message: "Modelo atualizado." });
  });

  it("edits an existing Meta template and preserves its field mapping", async () => {
    render(<WhatsAppConfirmationManager
      campaigns={[{ id: "22222222-2222-4222-8222-222222222222", name: "Natal 2026" }]}
      selectedCampaignId="22222222-2222-4222-8222-222222222222"
      templates={[template]}
      initialSelectedTemplateId={template.id}
      initialParameterMapping={template.suggestedParameterMapping}
      rows={[]}
      sendingConfigured
      managementConfigured
      storageConfigured
    />);

    fireEvent.click(screen.getByRole("button", { name: "Editar" }));
    expect(screen.getByRole("heading", { name: "Editar modelo · seasonal_order_confirmation" })).toBeVisible();

    const message = screen.getByLabelText("Mensagem");
    fireEvent.change(message, { target: { value: "Olá {{1}}, a encomenda {{2}} foi atualizada." } });
    fireEvent.click(screen.getByRole("button", { name: "Atualizar na Meta" }));

    await waitFor(() => expect(updateTemplate).toHaveBeenCalledWith(
      template.id,
      "Olá {{1}}, a encomenda {{2}} foi atualizada.",
      ["customer_name", "order_number"],
    ));
    expect(refresh).toHaveBeenCalled();
  });

  it("shows field associations when a positional template is pasted", () => {
    render(<WhatsAppConfirmationManager
      campaigns={[{ id: "22222222-2222-4222-8222-222222222222", name: "Natal 2026" }]}
      selectedCampaignId="22222222-2222-4222-8222-222222222222"
      templates={[]}
      initialSelectedTemplateId={null}
      initialParameterMapping={[]}
      rows={[]}
      sendingConfigured
      managementConfigured
      storageConfigured
    />);

    fireEvent.change(screen.getByLabelText("Corpo do modelo"), {
      target: { value: "Encomenda {{1}} para {{2}} às {{3}} em {{4}}. {{5}} Total {{6}}. Observações: {{7}}" },
    });

    expect(screen.getByLabelText("Variável {{1}}")).toBeVisible();
    expect(screen.getByLabelText("Variável {{7}}")).toBeVisible();
    expect(screen.queryByLabelText("Inserir campo da encomenda")).not.toBeInTheDocument();
  });
});
