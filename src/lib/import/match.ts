export type MasterCandidate = {
  id: string;
  name: string;
  score: number;
};

export function chooseSuggestion(existing: { id: string; name: string } | null, master: MasterCandidate | null) {
  if (existing) return { action: "actualizar" as const, masterId: master?.id ?? null, productId: existing.id };
  if (master && master.score >= 0.3) return { action: "vincular" as const, masterId: master.id, productId: null };
  return { action: "crear" as const, masterId: null, productId: null };
}

export function chooseImportMatch(input: {
  learnedBusiness: { id: string; name: string } | null;
  learnedGlobal: { id: string; name: string; storeProduct: { id: string; name: string } | null } | null;
  existing: { id: string; name: string } | null;
  master: MasterCandidate | null;
}) {
  if (input.learnedBusiness) {
    return {
      action: "actualizar" as const,
      productId: input.learnedBusiness.id,
      productName: input.learnedBusiness.name,
      masterId: null as string | null,
      masterName: null as string | null,
      score: 1,
      label: "Aprendido de tus importaciones",
    };
  }
  if (input.learnedGlobal) {
    const store = input.learnedGlobal.storeProduct;
    return {
      action: store ? ("actualizar" as const) : ("vincular" as const),
      productId: store?.id ?? null,
      productName: store?.name ?? null,
      masterId: input.learnedGlobal.id,
      masterName: input.learnedGlobal.name,
      score: 0.95,
      label: "Aprendido de otros estancos",
    };
  }
  const suggestion = chooseSuggestion(input.existing, input.master);
  return {
    action: suggestion.action,
    productId: suggestion.productId,
    productName: input.existing?.name ?? null,
    masterId: suggestion.masterId,
    masterName: suggestion.action === "crear" ? null : input.master?.name ?? null,
    score: input.master?.score ?? 0,
    label: null as string | null,
  };
}

export function linkedProductName(
  action: "crear" | "vincular" | "actualizar" | "omitir",
  readName: string,
  productName: string | null,
  masterName: string | null,
) {
  if (action === "actualizar" && productName) return productName;
  if (action === "vincular" && masterName) return masterName;
  return readName;
}

export function lowConfidence(aiConfidence: number | null, matchScore: number | null) {
  return (aiConfidence !== null && aiConfidence < 0.6) || (matchScore !== null && matchScore < 0.4);
}
