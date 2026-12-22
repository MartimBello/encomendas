export function ProductBarcodeCodeList({ product }: {
  product: {
    barcode_product_code: string | null;
    variation_barcode_codes: Record<string, string>;
    variations: string[];
  };
}) {
  const variationCodes = product.variations.flatMap((variation) => {
    const code = product.variation_barcode_codes?.[variation];
    return code ? [{ variation, code }] : [];
  });

  if (!product.barcode_product_code && !variationCodes.length) return <>—</>;

  return <div className="space-y-1 font-mono text-xs">
    {product.barcode_product_code && <p><span className="font-sans text-muted-foreground">Geral:</span> {product.barcode_product_code}</p>}
    {variationCodes.map(({ variation, code }) => <p key={variation}><span className="font-sans text-muted-foreground">{variation}:</span> {code}</p>)}
  </div>;
}
