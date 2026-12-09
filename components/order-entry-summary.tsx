import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { cn, formatCurrency, formatItemQuantity } from "@/lib/utils";

export type OrderEntrySummaryLine = {
  key: string;
  name: string;
  variation?: string;
  quantity: number;
  unitLabel: string;
  unitWeights?: number[];
  unitWeightLabel?: string;
  note?: string;
  lineTotalCents: number | null;
};

export function OrderEntrySummary({ lines, className }: { lines: OrderEntrySummaryLine[]; className?: string }) {
  const pricedLines = lines.filter((line): line is OrderEntrySummaryLine & { lineTotalCents: number } => line.lineTotalCents !== null);
  const estimatedTotal = pricedLines.length ? pricedLines.reduce((total, line) => total + line.lineTotalCents, 0) : null;
  const estimateComplete = pricedLines.length === lines.length;

  return (
    <Card className={cn(className)}>
      <CardHeader className="flex-row items-start justify-between gap-4">
        <div className="flex flex-col gap-1.5">
          <CardTitle>Resumo da encomenda</CardTitle>
          <CardDescription>
            {lines.length === 0 ? "Os artigos adicionados aparecem aqui." : `${lines.length} ${lines.length === 1 ? "artigo selecionado" : "artigos selecionados"}`}
          </CardDescription>
        </div>
        <Badge variant="secondary">{lines.length}</Badge>
      </CardHeader>
      <CardContent className="flex flex-col gap-4">
        {lines.length === 0 ? (
          <p className="rounded-xl bg-muted p-4 text-center text-sm text-muted-foreground">Ainda não adicionou artigos.</p>
        ) : (
          <>
            <ul className="flex flex-col gap-3">
              {lines.map((line, index) => (
                <li key={line.key} className="flex flex-col gap-3">
                  {index > 0 && <Separator />}
                  <div className="flex items-start justify-between gap-4">
                    <div className="min-w-0">
                      <p className="font-medium">{line.name}</p>
                      {line.variation && <p className="text-sm font-medium text-primary">{line.variation}</p>}
                      {line.note && <p className="text-sm text-muted-foreground">{line.note}</p>}
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold">
                        {formatItemQuantity({
                          quantity: line.quantity,
                          unit_label: line.unitLabel,
                          unit_weights: line.unitWeights,
                          unit_weight_label: line.unitWeightLabel,
                        })}
                      </p>
                      <p className="text-sm text-muted-foreground">
                        {line.lineTotalCents === null ? "Sem preço" : `Estimativa: ${formatCurrency(line.lineTotalCents)}`}
                      </p>
                    </div>
                  </div>
                </li>
              ))}
            </ul>
            <div className="flex items-center justify-between gap-4 rounded-xl bg-muted p-4">
              <span className="font-medium">Total estimado</span>
              <strong className="text-right">
                {estimatedTotal === null ? "Sem preços definidos" : `${formatCurrency(estimatedTotal)}${estimateComplete ? "" : " · parcial"}`}
              </strong>
            </div>
            {!estimateComplete && <p className="text-sm text-muted-foreground">Existem artigos sem preço definido.</p>}
          </>
        )}
      </CardContent>
    </Card>
  );
}
