export function suggestSalePrice(cost: number, marginPercent = 30) {
  if (!Number.isFinite(cost) || cost < 0) return 0;
  const margin = Number.isFinite(marginPercent) ? marginPercent : 30;
  const raw = cost * (1 + margin / 100);
  if (raw <= 0) return 0;
  if (raw < 50) return Math.max(1, Math.round(raw));
  return Math.round(raw / 100) * 100;
}
