"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";

// Mientras la factura se lee en segundo plano, vuelve a cargar la página para mostrar
// la revisión en cuanto esté lista.
export function ImportWaiting() {
  const router = useRouter();
  useEffect(() => {
    const timer = setInterval(() => router.refresh(), 8000);
    return () => clearInterval(timer);
  }, [router]);
  return (
    <p className="rounded-xl bg-amber-50 p-4 text-sm font-semibold text-amber-900">
      La estamos leyendo. Puede tardar un par de minutos; esta página se actualiza sola.
    </p>
  );
}
