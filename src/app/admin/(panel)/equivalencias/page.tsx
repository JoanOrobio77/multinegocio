import { Suspense } from "react";
import { forgetAlias } from "../../alias-actions";
import { requireOwner } from "@/lib/auth";

export const metadata = { title: "Equivalencias aprendidas" };

export default function LearnedAliasesPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; negocio?: string; ok?: string; error?: string }>;
}) {
  return (
    <Suspense fallback={<p className="text-slate-500">Cargando equivalencias...</p>}>
      <Aliases searchParams={searchParams} />
    </Suspense>
  );
}

async function Aliases({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; negocio?: string; ok?: string; error?: string }>;
}) {
  const query = await searchParams;
  const { supabase, business } = await requireOwner();
  if (business.template !== "tienda") return <p className="text-slate-600">Las equivalencias son para la tienda.</p>;
  const term = (query.q ?? "").trim();
  let request = supabase
    .from("import_aliases_business")
    .select("clave, ejemplo, veces_usado, updated_at, products(name)")
    .eq("business_id", business.id)
    .order("updated_at", { ascending: false })
    .limit(100);
  if (term) request = request.ilike("ejemplo", `%${term}%`);
  const { data } = await request;
  const rows = (data ?? []) as {
    clave: string;
    ejemplo: string;
    veces_usado: number;
    products: { name: string } | { name: string }[] | null;
  }[];

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-bold text-brand-900">Equivalencias aprendidas</h1>
      <p className="text-sm text-slate-600">
        Textos de facturas que esta tienda ya vinculó a un producto. Olvidar una hace que la próxima importación vuelva a buscar por similitud.
      </p>
      {query.error && <p className="rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{query.error}</p>}
      {query.ok && <p className="rounded-xl bg-green-50 p-3 text-sm font-semibold text-green-800">Listo.</p>}
      <form className="flex gap-2" method="get">
        {query.negocio && <input type="hidden" name="negocio" value={query.negocio} />}
        <input
          name="q"
          defaultValue={term}
          placeholder="Buscar el texto de la factura"
          className="w-full rounded-xl border border-black/10 px-3 py-2"
        />
        <button className="rounded-xl bg-black px-4 py-2 text-sm font-bold text-white">Buscar</button>
      </form>
      <div className="overflow-x-auto rounded-2xl bg-white ring-1 ring-black/10">
        <table className="w-full text-left text-sm">
          <thead>
            <tr className="text-slate-500">
              <th className="p-3">Texto leído</th>
              <th className="p-3">Producto</th>
              <th className="p-3">Veces</th>
              <th className="p-3"></th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row) => {
              const product = Array.isArray(row.products) ? row.products[0] : row.products;
              return (
                <tr key={row.clave} className="border-t border-black/5">
                  <td className="p-3">{row.ejemplo}</td>
                  <td className="p-3">{product?.name ?? "Producto borrado"}</td>
                  <td className="p-3">{row.veces_usado}</td>
                  <td className="p-3 text-right">
                    <form action={forgetAlias}>
                      <input type="hidden" name="clave" value={row.clave} />
                      <button className="rounded-lg bg-white px-3 py-1 font-semibold ring-1 ring-black/10">Olvidar</button>
                    </form>
                  </td>
                </tr>
              );
            })}
            {rows.length === 0 && (
              <tr>
                <td className="p-3 text-slate-500" colSpan={4}>
                  Todavía no hay equivalencias.
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
