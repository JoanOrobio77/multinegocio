"use server";

import { refresh, updateTag } from "next/cache";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireAdmin } from "@/lib/auth";
import { createAdminSupabase } from "@/lib/supabase/admin";
import { AiCallError, aiConfigured, aiReadsPdf, extractPriceLines } from "@/lib/ai/client";
import { esperaPorOcupado } from "@/lib/ai/busy";
import { applyColumnMap, parseCsv, parseXlsx } from "@/lib/import/csv";
import { detectImport } from "@/lib/import/files";
import { STUCK_AFTER_MS } from "@/lib/import/lectura";
import { chooseImportMatch, linkedProductName } from "@/lib/import/match";
import { applyPriceChoice, documentAmount, sellsAtOrBelowCost, type PriceKind } from "@/lib/import/price";
import type { AiLine } from "@/lib/import/schema";

function text(value: FormDataEntryValue | null) {
  return String(value ?? "").trim();
}

async function here(path: string) {
  const headerStore = await headers();
  const host = (headerStore.get("x-business-host") || headerStore.get("host") || "")
    .split(",")[0]
    .trim()
    .toLowerCase()
    .replace(/:\d+$/, "");
  const slug = headerStore.get("x-business-slug");
  if ((host !== "localhost" && host !== "127.0.0.1") || !slug) return path;
  return `${path}${path.includes("?") ? "&" : "?"}negocio=${encodeURIComponent(slug)}`;
}

async function fail(path: string, message: string): Promise<never> {
  const base = await here(path);
  redirect(`${base}${base.includes("?") ? "&" : "?"}error=${encodeURIComponent(message)}`);
}

// Cierra una reserva de lecturas. Se usa también en segundo plano, así que recibe el
// cliente de servicio y el negocio en vez de leer la sesión de la petición.
async function settleReservation(
  admin: ReturnType<typeof createAdminSupabase>,
  businessId: string,
  reservation: string,
  units: number,
) {
  const { data, error } = await admin.from("ai_usage").select("business_id").eq("id", reservation).maybeSingle();
  if (error || data?.business_id !== businessId) {
    throw new Error("No encontramos esa reserva.");
  }
  const result =
    units > 0
      ? await admin.rpc("settle_ai_read", { p_reservation: reservation, p_units: units })
      : await admin.rpc("release_ai_read", { p_reservation: reservation });
  if (result.error) throw new Error(result.error.message.replace(/^ERROR:\s*/i, ""));
}

async function shop() {
  const session = await requireAdmin();
  if (session.business.template !== "tienda") redirect(await here("/admin"));
  return session;
}

function priceKind(value: unknown): PriceKind | null {
  return value === "compra" || value === "venta" ? value : null;
}

type DraftLine = {
  nombre: string;
  presentacion: string | null;
  cantidad: number | null;
  precio_unitario: number | null;
  tipo_precio: "compra" | "venta" | null;
  tipo_precio_ia: "compra" | "venta" | null;
  codigo_barras: string | null;
  confianza: number | null;
  costo: number | null;
  master_product_id: string | null;
  master_name: string | null;
  score: number | null;
  product_id: string | null;
  product_name: string | null;
  action: "crear" | "vincular" | "actualizar" | "omitir";
  etiqueta: string | null;
};

async function enrich(
  supabase: Awaited<ReturnType<typeof shop>>["supabase"],
  businessId: string,
  lines: Omit<DraftLine, "master_product_id" | "master_name" | "score" | "product_id" | "product_name" | "action" | "etiqueta">[],
  owner: boolean,
  margin: number,
  chosen: PriceKind,
) {
  const { data } = await supabase.rpc("match_catalog_lines", {
    p_business_id: businessId,
    p_lines: lines.map((line) => ({
      nombre: line.nombre,
      presentacion: line.presentacion,
      codigo_barras: line.codigo_barras,
    })),
  });
  const matches = (data ?? []) as {
    idx: number;
    master_product_id: string | null;
    master_name: string | null;
    score: number | null;
    product_id: string | null;
    product_name: string | null;
    alias_product_id: string | null;
    alias_product_name: string | null;
    alias_master_id: string | null;
    alias_master_name: string | null;
    alias_store_product_id: string | null;
    alias_store_product_name: string | null;
  }[];
  return lines.map((line, index) => {
    const match = matches.find((item) => item.idx === index);
    const suggestion = chooseImportMatch({
      learnedBusiness: match?.alias_product_id
        ? { id: match.alias_product_id, name: match.alias_product_name ?? "" }
        : null,
      learnedGlobal: match?.alias_master_id
        ? {
            id: match.alias_master_id,
            name: match.alias_master_name ?? "",
            storeProduct: match.alias_store_product_id
              ? { id: match.alias_store_product_id, name: match.alias_store_product_name ?? "" }
              : null,
          }
        : null,
      existing: match?.product_id ? { id: match.product_id, name: match.product_name ?? "" } : null,
      master: match?.master_product_id
        ? { id: match.master_product_id, name: match.master_name ?? "", score: Number(match.score ?? 0) }
        : null,
    });
    const priced = applyPriceChoice({ value: line.precio_unitario, chosen, owner, margin });
    const stored: DraftLine = {
      ...line,
      tipo_precio: priced.tipo_precio,
      tipo_precio_ia: line.tipo_precio_ia ?? null,
      precio_unitario: priced.precio_unitario,
      costo: priced.costo,
      master_product_id: suggestion.masterId,
      master_name: suggestion.masterName,
      score: suggestion.score,
      product_id: suggestion.productId,
      product_name: suggestion.productName,
      action: suggestion.action,
      etiqueta: suggestion.label,
      confianza: suggestion.label ? 1 : line.confianza,
    };
    return stored;
  });
}

export async function startImport(formData: FormData) {
  const session = await shop();
  const { supabase, business } = session;
  const chosen = priceKind(text(formData.get("price_kind")));
  if (!chosen) return fail("/admin/importar", "Indica si los precios son de compra o de venta.");
  const file = formData.get("file");
  if (!(file instanceof File) || file.size === 0) return fail("/admin/importar", "Elige un archivo.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const detected = detectImport(bytes, file.name);
  if ("error" in detected) return fail("/admin/importar", detected.error);

  if (detected.kind === "pdf" && aiConfigured() && !aiReadsPdf()) {
    return fail("/admin/importar", "Groq lee fotos JPG, PNG o WebP. Un PDF no se envía. Saca una foto de la factura o usa Excel.");
  }
  if ((detected.kind === "image" || detected.kind === "pdf") && !aiConfigured()) {
    return fail("/admin/importar", "La lectura con IA no está configurada. Puedes importar un Excel o un CSV.");
  }

  const userId = (await supabase.auth.getUser()).data.user?.id;
  if (!userId) return fail("/admin/importar", "Entra de nuevo al panel.");
  const id = crypto.randomUUID();
  const extension = detected.kind === "xlsx" ? "xlsx" : detected.kind === "pdf" ? "pdf" : detected.kind === "csv" ? "csv" : "img";
  const path = `${business.id}/imports/${id}.${extension}`;
  const byAi = detected.kind === "image" || detected.kind === "pdf";
  const { error: jobError } = await supabase.from("import_jobs").insert({
    id,
    business_id: business.id,
    user_id: userId,
    kind: detected.kind,
    status: byAi ? "en_cola" : "revisando",
    lectura_desde: byAi ? new Date().toISOString() : null,
    file_path: path,
    price_kind: chosen,
  });
  if (jobError) return fail("/admin/importar", "No se pudo abrir la importación.");
  const { error: uploadError } = await supabase.storage.from("imports").upload(path, bytes, { contentType: detected.mime });
  if (uploadError) {
    await supabase.from("import_jobs").update({ status: "fallido" }).eq("id", id);
    return fail("/admin/importar", "No se pudo guardar el archivo.");
  }

  if (detected.kind === "csv" || detected.kind === "xlsx") {
    let rows: string[][];
    try {
      rows = detected.kind === "csv" ? parseCsv(Buffer.from(bytes).toString("utf8")) : parseXlsx(bytes);
    } catch (error) {
      const message = error instanceof Error ? error.message : "No se pudo leer el archivo.";
      await supabase.from("import_jobs").update({ status: "fallido" }).eq("id", id);
      return fail("/admin/importar", message);
    }
    await supabase.from("import_jobs").update({ result: { headers: rows[0] ?? [], rows: rows.slice(0, 8), all: rows } }).eq("id", id);
    redirect(await here(`/admin/importar/${id}`));
  }

  // La lectura con IA puede tardar o esperar a que Groq esté libre: se hace después de responder.
  after(() => readInBackground(session, id));
  redirect(await here(`/admin/importar/${id}`));
}

const READ_BUDGET_MS = 200_000;

type Shop = Awaited<ReturnType<typeof shop>>;

// Lee la foto o el PDF de una importación en cola. Si Groq está ocupado espera lo que indica
// y vuelve a intentar, dentro de un presupuesto de tiempo. Si el presupuesto se agota, la
// importación queda en cola con un aviso y el dueño puede reintentar.
async function readInBackground(session: Shop, jobId: string) {
  const { supabase, business, owner } = session;
  const admin = createAdminSupabase();
  const deadline = Date.now() + READ_BUDGET_MS;
  try {
    const { data: job } = await supabase
      .from("import_jobs")
      .select("file_path, price_kind")
      .eq("id", jobId)
      .eq("business_id", business.id)
      .maybeSingle();
    if (!job?.file_path) throw new Error("No encontramos el archivo de la importación.");
    const download = await supabase.storage.from("imports").download(job.file_path);
    if (download.error || !download.data) throw new Error("No se pudo leer el archivo guardado.");
    const bytes = new Uint8Array(await download.data.arrayBuffer());
    const detected = detectImport(bytes, "");
    if ("error" in detected || (detected.kind !== "image" && detected.kind !== "pdf")) {
      throw new Error("El archivo no es una foto ni un PDF.");
    }
    const chosen = priceKind(job.price_kind) ?? "compra";
    const { data: settings } = await supabase
      .from("business_settings")
      .select("sale_margin_percent")
      .eq("business_id", business.id)
      .maybeSingle();
    const margin = settings?.sale_margin_percent ?? 30;

    for (;;) {
      let reservation: string | null = null;
      let consumed = 0;
      try {
        const reserved = await supabase.rpc("reserve_ai_read", { p_business_id: business.id, p_units: 2 });
        if (reserved.error || typeof reserved.data !== "string") {
          throw new Error(reserved.error?.message.replace(/^ERROR:\s*/i, "") || "Llegaste al límite de lecturas con IA de hoy.");
        }
        reservation = reserved.data;
        const extracted = await extractPriceLines({ bytes, mime: detected.mime });
        consumed = extracted.calls;
        await settleReservation(admin, business.id, reservation, consumed);
        reservation = null;
        const lineas = await enrich(
          supabase,
          business.id,
          extracted.document.lineas.map(toDraft),
          owner,
          margin,
          chosen,
        );
        await supabase
          .from("import_jobs")
          .update({ status: "revisando", result: { lineas } })
          .eq("id", jobId)
          .eq("business_id", business.id);
        return;
      } catch (error) {
        if (error instanceof AiCallError) consumed = error.calls;
        const message = error instanceof Error ? error.message : "No se pudo leer el documento.";
        if (reservation) {
          await settleReservation(admin, business.id, reservation, consumed).catch(() => undefined);
        }
        const wait = esperaPorOcupado(message);
        if (wait === null) throw error;
        if (Date.now() + wait * 1000 > deadline) {
          await admin
            .from("import_jobs")
            .update({ result: { aviso: "La IA sigue ocupada. Podrás reintentar en unos minutos." } })
            .eq("id", jobId)
            .eq("business_id", business.id);
          return;
        }
        await new Promise((resolve) => setTimeout(resolve, wait * 1000));
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "No se pudo leer el documento.";
    await admin
      .from("import_jobs")
      .update({ status: "fallido", result: { aviso: message } })
      .eq("id", jobId)
      .eq("business_id", business.id);
  }
}

// Vuelve a leer una importación que quedó atascada. Solo entra si la lectura lleva más de
// STUCK_AFTER_MS sin terminar, así no se leen dos veces a la vez.
export async function retryImport(formData: FormData) {
  const session = await shop();
  const { supabase, business } = session;
  const id = text(formData.get("id"));
  const { data: claimed } = await supabase
    .from("import_jobs")
    .update({ lectura_desde: new Date().toISOString(), result: {} })
    .eq("id", id)
    .eq("business_id", business.id)
    .eq("status", "en_cola")
    .lt("lectura_desde", new Date(Date.now() - STUCK_AFTER_MS).toISOString())
    .select("id");
  if (claimed?.length) after(() => readInBackground(session, id));
  redirect(await here(`/admin/importar/${id}`));
}

function toDraft(line: AiLine) {
  return {
    nombre: line.nombre,
    presentacion: line.presentacion ?? null,
    cantidad: line.cantidad ?? null,
    precio_unitario: line.precio_unitario ?? null,
    tipo_precio: line.tipo_precio ?? null,
    tipo_precio_ia: line.tipo_precio ?? null,
    codigo_barras: line.codigo_barras ?? null,
    confianza: line.confianza,
    costo: null,
  };
}

export async function mapImportColumns(formData: FormData) {
  const { supabase, business, owner } = await shop();
  const id = text(formData.get("id"));
  const { data: job } = await supabase.from("import_jobs").select("id, result, price_kind").eq("id", id).eq("business_id", business.id).maybeSingle();
  const chosen = priceKind(job?.price_kind);
  const all = (job?.result as { all?: string[][] } | null)?.all;
  if (!job || !all || !chosen) return fail("/admin/importar", "No encontramos esa importación.");
  const mapping = {
    name: Number(formData.get("name")),
    presentation: Number(formData.get("presentation")),
    cost: owner ? Number(formData.get("cost")) : -1,
    price: Number(formData.get("price")),
    stock: Number(formData.get("stock")),
    barcode: Number(formData.get("barcode")),
  };
  if (!Number.isInteger(mapping.name) || mapping.name < 0) return fail(`/admin/importar/${id}`, "Indica cuál columna es el nombre.");
  const mapped = applyColumnMap(all, mapping);
  const { data: settings } = await supabase.from("business_settings").select("sale_margin_percent").eq("business_id", business.id).maybeSingle();
  const lineas = await enrich(
    supabase,
    business.id,
    mapped.map((row) => ({
      nombre: row.nombre,
      presentacion: row.presentacion,
      cantidad: row.cantidad,
      precio_unitario: documentAmount(chosen, row.costo, row.precio),
      tipo_precio: chosen,
      tipo_precio_ia: null,
      codigo_barras: row.codigo_barras,
      confianza: 1,
      costo: null,
    })),
    owner,
    settings?.sale_margin_percent ?? 30,
    chosen,
  );
  await supabase.from("import_jobs").update({ result: { lineas } }).eq("id", id).eq("business_id", business.id);
  refresh();
  redirect(await here(`/admin/importar/${id}`));
}

export async function confirmImport(formData: FormData) {
  const { supabase, business, owner } = await shop();
  const id = text(formData.get("id"));
  let lines: {
    action: string;
    name: string;
    presentation?: string;
    master_product_id?: string | null;
    product_id?: string | null;
    category_id?: number | null;
    price?: number;
    cost?: number | null;
    quantity?: number;
    barcode?: string | null;
    confirmed?: boolean;
    source_name?: string | null;
    source_presentation?: string | null;
  }[];
  try {
    lines = JSON.parse(text(formData.get("lines")));
  } catch {
    return fail(`/admin/importar/${id}`, "Revisa la tabla antes de guardar.");
  }
  const whole = (value: number | null | undefined) =>
    value == null || !Number.isFinite(value) ? null : Math.round(value);
  if (owner) {
    for (const line of lines) {
      if (line.action === "omitir") continue;
      const price = whole(line.price) ?? 0;
      const cost = whole(line.cost);
      if (sellsAtOrBelowCost(price, cost) && line.confirmed !== true) {
        return fail(`/admin/importar/${id}`, `${line.name || "Una fila"}: el precio de venta no supera el costo. Confirma esa línea para guardarla.`);
      }
    }
  }
  const productIds = [...new Set(lines.flatMap((line) => (line.action === "actualizar" && line.product_id ? [line.product_id] : [])))];
  const masterIds = [...new Set(lines.flatMap((line) => (line.action === "vincular" && line.master_product_id ? [line.master_product_id] : [])))];
  const [{ data: storeProducts }, { data: masterProducts }] = await Promise.all([
    productIds.length
      ? supabase.from("products").select("id, name").eq("business_id", business.id).in("id", productIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
    masterIds.length
      ? supabase.from("master_products").select("id, name").in("id", masterIds)
      : Promise.resolve({ data: [] as { id: string; name: string }[] }),
  ]);
  const productNames = new Map((storeProducts ?? []).map((item) => [item.id, item.name]));
  const masterNames = new Map((masterProducts ?? []).map((item) => [item.id, item.name]));
  const payload = lines.map((line) => ({
    action: line.action,
    name: linkedProductName(
      line.action === "vincular" || line.action === "actualizar" || line.action === "omitir" ? line.action : "crear",
      line.name,
      line.product_id ? productNames.get(line.product_id) ?? null : null,
      line.master_product_id ? masterNames.get(line.master_product_id) ?? null : null,
    ),
    presentation: line.presentation ?? "",
    master_product_id: line.master_product_id || null,
    product_id: line.product_id || null,
    category_id: line.category_id || null,
    price: whole(line.price),
    quantity: Math.max(0, whole(line.quantity) ?? 0),
    barcode: line.barcode || "",
    source_name: line.source_name || line.name,
    source_presentation: line.source_presentation || line.presentation || "",
    ...(owner ? { cost: whole(line.cost) } : {}),
  }));
  const { error } = await supabase.rpc("confirm_catalog_import", {
    p_business_id: business.id,
    p_lines: payload,
  });
  if (error) {
    const message = error.message.replace(/^ERROR:\s*/i, "");
    console.error(error.message);
    return fail(`/admin/importar/${id}`, message || "No se guardó ninguna línea.");
  }
  await supabase.from("import_jobs").update({ status: "confirmado" }).eq("id", id).eq("business_id", business.id);
  updateTag(`catalog:${business.slug}`);
  refresh();
  redirect(await here("/admin/importar?ok=1"));
}
