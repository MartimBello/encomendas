import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { ProductBarcodeCodeList } from "@/components/product-barcode-code-list";

describe("ProductBarcodeCodeList", () => {
  it("shows the general code and each configured variation code", () => {
    render(<ProductBarcodeCodeList product={{
      barcode_product_code: "100",
      variation_barcode_codes: { Pequeno: "101", Grande: "102" },
      variations: ["Pequeno", "Grande"],
    }} />);

    expect(screen.getByText("Geral:")).toBeInTheDocument();
    expect(screen.getByText("100")).toBeInTheDocument();
    expect(screen.getByText("Pequeno:")).toBeInTheDocument();
    expect(screen.getByText("101")).toBeInTheDocument();
    expect(screen.getByText("Grande:")).toBeInTheDocument();
    expect(screen.getByText("102")).toBeInTheDocument();
  });
});
