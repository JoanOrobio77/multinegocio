export function normalizeImportText(value: string) {
  const folded = value
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase();
  const units = folded
    .replace(/(\d+)\s*ml\b/g, "$1 ml")
    .replace(/(\d+)\s*lt\b/g, "$1 l")
    .replace(/(\d+)\s*l\b/g, "$1 l")
    .replace(/(\d+)\s*kg\b/g, "$1 kg");
  return units.replace(/[^a-z0-9]+/g, " ").trim();
}

export function importAliasKey(name: string, presentation: string | null | undefined) {
  const base = normalizeImportText(name);
  const extra = normalizeImportText(presentation ?? "");
  if (!extra || base.includes(extra)) return base;
  return `${base} ${extra}`.replace(/\s+/g, " ").trim();
}
