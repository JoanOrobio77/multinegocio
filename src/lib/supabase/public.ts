import { createClient } from "@supabase/supabase-js";

export function isSupabaseConfigured() {
  return Boolean(process.env.NEXT_PUBLIC_SUPABASE_URL && process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
}

// Cliente sin sesión para pedir correos de Auth a nombre de otra persona. Usa el flujo
// implícito: el enlace trae los tokens en la URL y lo abre cualquiera, sin depender de la
// cookie del navegador que lo pidió (el cliente de servidor con PKCE sí depende de ella).
export function createImplicitAuthClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { flowType: "implicit", persistSession: false, autoRefreshToken: false },
  });
}

// Cliente sin sesión: solo ve lo que las políticas RLS dejan público.
export function createPublicClient() {
  return createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, {
    auth: { persistSession: false },
  });
}
