"use server";

import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireOwner } from "@/lib/auth";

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

export async function forgetAlias(formData: FormData) {
  const { supabase, business } = await requireOwner();
  const clave = text(formData.get("clave"));
  if (!clave) redirect(await here("/admin/equivalencias?error=Elige+una+equivalencia"));
  const { error } = await supabase.from("import_aliases_business").delete().eq("business_id", business.id).eq("clave", clave);
  if (error) redirect(await here("/admin/equivalencias?error=No+se+pudo+olvidar"));
  redirect(await here("/admin/equivalencias?ok=1"));
}
