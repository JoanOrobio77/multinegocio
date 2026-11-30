"use client";

import { createBrowserClient } from "@supabase/ssr";

export function createBrowserSupabase() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!);
}

// Las invitaciones y los enlaces de recuperar contraseña vuelven con los tokens en el
// fragmento de la URL (#access_token). Ese flujo implícito necesita este cliente; el PKCE
// por defecto los ignora y la página dice que el enlace ya se usó.
export function createImplicitBrowserSupabase() {
  return createBrowserClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: "implicit" },
  });
}
