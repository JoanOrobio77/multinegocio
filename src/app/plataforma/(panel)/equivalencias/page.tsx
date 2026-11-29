import { Suspense } from "react";
import { decideSharedAlias } from "../../alias-actions";
import { requirePlatformAdmin } from "@/lib/auth";

export const metadata = { title: "Equivalencias compartidas" };

export default function SharedAliasesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; ok?: string; error?: string }>;
}) {
  return (
    <Suspense fallback={<p className="text-slate-500">Cargando equivalencias...</p>}>
      <Aliases searchParams={searchParams} />
    </Suspense>
  );
}

async function Aliases({ searchParams }: { searchParams: Promise<{ q?: string; ok?: string; error?: string }> }) {
  const query = await searchParams;
  const { supabase } = await requirePlatformAdmin();
  const term = (query.q ?? "").trim();
  let request = supabase
    .from("import_aliases_global")
    .select("clave, estado, confirmaciones, created_at, master_products(name, presentation)")
    .order("created_at", { ascending: false })
    .limit(200);
  if (term) request = request.ilike("clave", `%${term}%`);
  const { data } = await request;
  const rows = (data ?? []) as {
    clave: string;
    estado: string;
    confirmaciones: number;
    master_products: { name: string; presentation: string } | { name: string; presentation: string }[] | null;
  }[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-brand-900">Equivalencias compartidas</h1>
      <p className="text-sm text-slate-600">
        Una propuesta pasa a activa cuando la confirman los negocios del umbral, o cuando la apruebas. Rechazar y borrar la quitan para todos.
      </p>
      {query.error && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{query.error}</p>}
      {query.ok && <p className="rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-800">Listo.</p>}
      <form className="flex gap-2" method="get">
        <input name="q" defaultValue={term} placeholder="Buscar la clave" className="w-full rounded-xl border border-black/10 px-3 py-2" />
        <button className="rounded-xl bg-black px-4 py-2 text-sm font-bold text-white">Buscar</button>
      </form>
      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-black/10">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-slate-500">
              <th className="p-3">Clave</th>
              <th className="p-3">Catálogo</th>
              <th className="p-3">Estado</th>
              <th className="p-3">Negocios</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const master = Array.isArray(row.master_products) ? row.master_products[0] : row.master_products;
              return (
                <tr key={row.clave} className="border-t border-black/5">
                  <td className="p-3">{row.clave}</td>
                  <td className="p-3">{master ? `${master.name} ${master.presentation}` : "Producto borrado"}</td>
                  <td className="p-3">{row.estado === "activa" ? "Activa" : "Propuesta"}</td>
                  <td className="p-3">{row.confirmaciones}</td>
                  <td className="p-3">
                    <div className="flex justify-end gap-2">
                      {row.estado !== "activa" && (
                        <form action={decideSharedAlias}>
                          <input type="hidden" name="clave" value={row.clave} />
                          <input type="hidden" name="decision" value="aprobar" />
                          <button className="rounded-lg bg-brand-700 px-3 py-1 font-semibold text-white">Aprobar</button>
                        </form>
                      )}
                      <form action={decideSharedAlias}>
                        <input type="hidden" name="clave" value={row.clave} />
                        <input type="hidden" name="decision" value={row.estado === "activa" ? "borrar" : "rechazar"} />
                        <button className="rounded-lg bg-white px-3 py-1 font-semibold ring-1 ring-black/10">
                          {row.estado === "activa" ? "Borrar" : "Rechazar"}
                        </button>
                      </form>
                    </div>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td className="p-3 text-slate-500" colSpan={5}>
                  No hay equivalencias compartidas.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
