import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { PdfShareButton } from "@/components/pdf-share-button";

describe("PdfShareButton", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("opens the native share sheet with the prepared PDF", async () => {
    const share = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, "share", { configurable: true, value: share });
    Object.defineProperty(navigator, "canShare", { configurable: true, value: vi.fn().mockReturnValue(true) });
    vi.spyOn(globalThis, "fetch").mockResolvedValue({
      ok: true,
      blob: async () => new Blob(["pdf"], { type: "application/pdf" }),
    } as Response);

    render(<PdfShareButton href="/cozinha/ementa/pdf?dia=segunda" fileName="ementa-segunda.pdf" title="Ementa - Segunda-feira" />);
    const button = await screen.findByRole("button", { name: "Partilhar ou imprimir" });
    fireEvent.click(button);

    await waitFor(() => expect(share).toHaveBeenCalledOnce());
    const shared = share.mock.calls[0][0];
    expect(shared.title).toBe("Ementa - Segunda-feira");
    expect(shared.files[0]).toBeInstanceOf(File);
    expect(shared.files[0].name).toBe("ementa-segunda.pdf");
  });

  it("opens the PDF normally when native file sharing is unavailable", async () => {
    Object.defineProperty(navigator, "share", { configurable: true, value: undefined });

    render(<PdfShareButton href="/cozinha/ementa/pdf?dia=segunda" fileName="ementa-segunda.pdf" title="Ementa - Segunda-feira" />);

    const link = await screen.findByRole("link", { name: "Abrir PDF" });
    expect(link).toHaveAttribute("href", "/cozinha/ementa/pdf?dia=segunda");
  });
});
