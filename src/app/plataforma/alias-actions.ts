"use server";

import { redirect } from "next/navigation";
import { requirePlatformAdmin } from "@/lib/auth";

function text(value: FormDataEntryValue | null) {
  return String(value ?? "").trim();
}

export async function decideSharedAlias(formData: FormData) {
  const { supabase } = await requirePlatformAdmin();
  const clave = text(formData.get("clave"));
  const decision = text(formData.get("decision"));
  if (!clave) redirect("/plataforma/equivalencias?error=Elige+una+equivalencia");
  if (decision === "aprobar") {
    const { error } = await supabase.from("import_aliases_global").update({ estado: "activa" }).eq("clave", clave);
    if (error) redirect("/plataforma/equivalencias?error=No+se+pudo+aprobar");
  } else if (decision === "rechazar" || decision === "borrar") {
    const { error } = await supabase.from("import_aliases_global").delete().eq("clave", clave);
    if (error) redirect("/plataforma/equivalencias?error=No+se+pudo+borrar");
  }
  redirect("/plataforma/equivalencias?ok=1");
}
