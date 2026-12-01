export type PriceKind = "compra" | "venta";

export function documentAmount(chosen: PriceKind, cost: number | null, price: number | null) {
  const primary = chosen === "compra" ? cost : price;
  const fallback = chosen === "compra" ? price : cost;
  return primary ?? fallback;
}

export function applyPriceChoice(input: {
  value: number | null;
  chosen: PriceKind;
  owner: boolean;
  margin: number;
}) {
  const amount = input.value != null && Number.isFinite(input.value) && input.value > 0 ? Math.round(input.value) : null;
  if (input.chosen === "venta") {
    return { precio_unitario: amount, costo: null, tipo_precio: "venta" as const };
  }
  const sale = amount ? suggestSalePrice(amount, input.margin) : 0;
  return {
    precio_unitario: sale || null,
    costo: input.owner && amount ? amount : null,
    tipo_precio: "compra" as const,
  };
}

export function priceKindNotice(chosen: PriceKind, aiKinds: (PriceKind | null | undefined)[]) {
  const other: PriceKind = chosen === "compra" ? "venta" : "compra";
  if (!aiKinds.some((kind) => kind === other)) return null;
  const aiText = other === "venta" ? "de venta" : "de compra";
  const chosenText = chosen === "compra" ? "de compra" : "de venta";
  return `La IA cree que estos precios son ${aiText}; los tratamos como ${chosenText} porque así lo indicaste.`;
}

export function sellsAtOrBelowCost(price: number, cost: number | null | undefined) {
  return cost != null && cost > 0 && price <= cost;
}

export function suggestSalePrice(cost: number, marginPercent = 30) {
  if (!Number.isFinite(cost) || cost < 0) return 0;
  const margin = Number.isFinite(marginPercent) ? marginPercent : 30;
  const raw = cost * (1 + margin / 100);
  if (raw <= 0) return 0;
  if (raw < 50) return Math.max(1, Math.round(raw));
  return Math.round(raw / 100) * 100;
}
