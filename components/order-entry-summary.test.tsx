import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { OrderEntrySummary } from "@/components/order-entry-summary";

describe("OrderEntrySummary", () => {
  it("shows an empty summary before articles are added", () => {
    render(<OrderEntrySummary lines={[]} />);

    expect(screen.getByRole("heading", { name: "Resumo da encomenda" })).toBeVisible();
    expect(screen.getByText("Ainda não adicionou artigos.")).toBeVisible();
  });

  it("summarizes variations, unit weights and a partial total", () => {
    render(
      <OrderEntrySummary
        lines={[
          {
            key: "turkey-filled",
            name: "Peru assado",
            variation: "Com recheio",
            quantity: 2,
            unitLabel: "un.",
            unitWeights: [4, 3],
            unitWeightLabel: "kg",
            note: "Bem passado",
            lineTotalCents: 11193,
          },
          {
            key: "dessert",
            name: "Sobremesa",
            quantity: 1,
            unitLabel: "un.",
            lineTotalCents: null,
          },
        ]}
      />,
    );

    expect(screen.getByText("2 artigos selecionados")).toBeVisible();
    expect(screen.getByText("Com recheio")).toBeVisible();
    expect(screen.getByText("2 un. · 4 kg, 3 kg")).toBeVisible();
    expect(screen.getByText("Estimativa: 111,93 €")).toBeVisible();
    expect(screen.getByText("111,93 € · parcial")).toBeVisible();
    expect(screen.getByText("Existem artigos sem preço definido.")).toBeVisible();
  });
});
