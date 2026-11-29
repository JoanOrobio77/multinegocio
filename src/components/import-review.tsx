"use client";

import { useState } from "react";
import { confirmImport } from "@/app/admin/import-actions";
import { linkedProductName, lowConfidence } from "@/lib/import/match";
import { sellsAtOrBelowCost, type PriceKind } from "@/lib/import/price";

export type ReviewLine = {
  nombre: string;
  presentacion: string | null;
  cantidad: number | null;
  precio_unitario: number | null;
  tipo_precio_ia?: PriceKind | null;
  codigo_barras: string | null;
  confirmado?: boolean;
  confianza: number | null;
  costo: number | null;
  master_product_id: string | null;
  master_name: string | null;
  score: number | null;
  product_id: string | null;
  product_name: string | null;
  action: "crear" | "vincular" | "actualizar" | "omitir";
  etiqueta?: string | null;
};

const ACTIONS = [
  ["crear", "Crear nuevo"],
  ["vincular", "Vincular al catálogo"],
  ["actualizar", "Actualizar existente"],
  ["omitir", "Omitir"],
] as const;

function readyAction(action: ReviewLine["action"], hasCatalog: boolean, productId: string | null) {
  if (action === "vincular" && !hasCatalog) return productId ? "actualizar" : "crear";
  return action;
}

export function ImportReview({
  jobId,
  lines,
  categories,
  masters,
  owner,
  priceNotice,
}: {
  jobId: string;
  lines: ReviewLine[];
  categories: { id: number; name: string }[];
  masters: { id: string; name: string; presentation: string }[];
  owner: boolean;
  priceNotice?: string | null;
}) {
  const [rows, setRows] = useState(lines);
  const [error, setError] = useState<string | null>(null);
  const hasCatalog = masters.length > 0;
  const actions = hasCatalog ? ACTIONS : ACTIONS.filter(([value]) => value !== "vincular");

  function update(index: number, patch: Partial<ReviewLine>) {
    setRows((current) => current.map((row, rowIndex) => (rowIndex === index ? { ...row, ...patch } : row)));
  }

  return (
    <form
      action={confirmImport}
      onSubmit={(event) => {
        const data = new FormData(event.currentTarget);
        const payload = rows.map((row, index) => {
          const action = readyAction(row.action, hasCatalog, row.product_id);
          const master = masters.find((item) => item.id === String(data.get(`master-${index}`) || ""));
          return {
            action,
            name: linkedProductName(action, row.nombre, row.product_name, master?.name ?? row.master_name),
            presentation: row.presentacion,
            master_product_id: String(data.get(`master-${index}`) || ""),
            product_id: row.product_id,
            category_id: Number(data.get(`category-${index}`) || 0),
            price: Math.round(Number(data.get(`price-${index}`) || 0)),
            quantity: Math.round(Number(data.get(`qty-${index}`) || 0)),
            barcode: row.codigo_barras,
            confirmed: row.confirmado === true,
            source_name: row.nombre,
            source_presentation: row.presentacion,
            ...(owner ? { cost: Math.round(Number(data.get(`cost-${index}`) || 0)) } : {}),
          };
        });
        const problems: string[] = [];
        for (const line of payload) {
          if (line.action === "omitir") continue;
          if (!line.name.trim()) problems.push("Hay una fila sin nombre.");
          if (!(line.price > 0)) problems.push(`${line.name || "Una fila"}: escribe el precio de venta.`);
          if (owner && sellsAtOrBelowCost(line.price, line.cost) && !line.confirmed) {
            problems.push(`${line.name}: el precio de venta no supera el costo. Confirma esa línea para guardarla.`);
          }
          if (line.action === "vincular" && !line.master_product_id) {
            problems.push(`${line.name}: Vincular pide un producto en Sugerencia. Si dice Sin catálogo, elige Crear nuevo.`);
          }
          if ((line.action === "crear" || line.action === "vincular") && !line.category_id) {
            problems.push(`${line.name}: elige la categoría.`);
          }
        }
        if (problems.length > 0) {
          event.preventDefault();
          setError(`${problems.slice(0, 3).join(" ")} Nada se guardó.`);
          return;
        }
        setError(null);
        const hidden = event.currentTarget.elements.namedItem("lines");
        if (hidden instanceof HTMLInputElement) hidden.value = JSON.stringify(payload);
      }}
    >
      <input type="hidden" name="id" value={jobId} />
      <input type="hidden" name="lines" />
      {priceNotice && <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-950">{priceNotice}</p>}
      <p className="text-sm text-slate-600">Las filas amarillas tienen baja confianza. Las rojas venden a un precio que no supera el costo: confírmalas antes de guardar.</p>
      {!hasCatalog && (
        <p className="mt-2 text-sm text-slate-600">
          El catálogo compartido no tiene productos publicados. Crear nuevo lo agrega solo a esta tienda. Actualizar existente cambia uno que ya está.
        </p>
      )}
      <div className="mt-3 overflow-x-auto">
        <table className="w-full min-w-[860px] text-left text-sm">
          <thead>
            <tr className="text-slate-500">
              <th className="p-2">Producto</th>
              <th className="p-2">Sugerencia</th>
              <th className="p-2">Acción</th>
              <th className="p-2">Categoría</th>
              <th className="p-2">Precio</th>
              {owner && <th className="p-2">Costo</th>}
              <th className="p-2">Cantidad</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((row, index) => {
              const warn = !row.etiqueta && lowConfidence(row.confianza, row.score);
              const action = readyAction(row.action, hasCatalog, row.product_id);
              const price = Number(row.precio_unitario ?? 0);
              const below = owner && sellsAtOrBelowCost(price, row.costo);
              const masterName = masters.find((item) => item.id === row.master_product_id)?.name ?? row.master_name;
              const shownName = linkedProductName(action, row.nombre, row.product_name, masterName);
              const nameLocked = shownName !== row.nombre;
              return (
                <tr key={`${row.nombre}-${index}`} className={below ? "bg-red-100" : warn ? "bg-amber-100" : undefined}>
                  <td className="p-2">
                    <input
                      value={shownName}
                      readOnly={nameLocked}
                      onChange={(event) => update(index, { nombre: event.target.value })}
                      className="w-full rounded-lg border border-black/10 px-2 py-1 read-only:bg-slate-50"
                    />
                    <p className="mt-1 text-xs text-slate-500">
                      {row.etiqueta ? `${row.etiqueta} · ` : ""}
                      {row.presentacion || "Sin presentación"}
                      {row.score !== null ? ` · parecido ${Math.round(row.score * 100)}%` : ""}
                      {row.product_name ? ` · ya está: ${row.product_name}` : ""}
                    </p>
                  </td>
                  <td className="p-2">
                    <select
                      name={`master-${index}`}
                      value={row.master_product_id ?? ""}
                      onChange={(event) => {
                        const master = masters.find((item) => item.id === event.target.value);
                        update(index, { master_product_id: event.target.value || null, master_name: master?.name ?? null });
                      }}
                      className="max-w-52 rounded-lg border border-black/10 px-2 py-1"
                    >
                      <option value="">Sin catálogo</option>
                      {masters.map((master) => (
                        <option key={master.id} value={master.id}>
                          {master.name} {master.presentation}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="p-2">
                    <select
                      value={action}
                      onChange={(event) => update(index, { action: event.target.value as ReviewLine["action"] })}
                      className="rounded-lg border border-black/10 px-2 py-1"
                    >
                      {actions.map(([value, label]) => (
                        <option key={value} value={value}>
                          {label}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="p-2">
                    <select name={`category-${index}`} className="rounded-lg border border-black/10 px-2 py-1" disabled={action === "actualizar" || action === "omitir"}>
                      <option value="">Categoría</option>
                      {categories.map((category) => (
                        <option key={category.id} value={category.id}>
                          {category.name}
                        </option>
                      ))}
                    </select>
                  </td>
                  <td className="p-2">
                    <input
                      name={`price-${index}`}
                      type="number"
                      min={0}
                      value={row.precio_unitario ?? ""}
                      onChange={(event) => update(index, { precio_unitario: event.target.value === "" ? null : Number(event.target.value) })}
                      className="w-24 rounded-lg border border-black/10 px-2 py-1"
                    />
                    {below && (
                      <label className="mt-1 flex items-center gap-1 text-xs font-semibold text-red-800">
                        <input
                          type="checkbox"
                          checked={row.confirmado === true}
                          onChange={(event) => update(index, { confirmado: event.target.checked })}
                        />
                        Confirmo este precio
                      </label>
                    )}
                  </td>
                  {owner && (
                    <td className="p-2">
                      <input
                        name={`cost-${index}`}
                        type="number"
                        min={0}
                        value={row.costo ?? ""}
                        onChange={(event) => update(index, { costo: event.target.value === "" ? null : Number(event.target.value) })}
                        className="w-24 rounded-lg border border-black/10 px-2 py-1"
                      />
                    </td>
                  )}
                  <td className="p-2">
                    <input name={`qty-${index}`} type="number" min={0} defaultValue={row.cantidad ?? 0} className="w-20 rounded-lg border border-black/10 px-2 py-1" />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {error && <p className="mt-3 text-sm font-semibold text-red-700">{error}</p>}
      <button className="mt-4 rounded-xl bg-brand-700 px-4 py-3 font-bold text-white">Confirmar y guardar</button>
    </form>
  );
}
