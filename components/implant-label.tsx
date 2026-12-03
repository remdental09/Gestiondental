"use client";
import { useEffect, useState } from "react";
import type { ProductView } from "@/components/biomedical-products";
import { categoryLabel, expiryLabel, measureText } from "@/lib/biomedical-products";
import { implantProducts, type Piece } from "@/lib/implant-pieces";
import { phaseLabel } from "@/lib/implants";

const day = (iso: string) => iso ? iso.split("-").reverse().join("-") : "sin fecha";

/**
 * Lo registrado en «Productos» para este implante (foto de la etiqueta y sus datos), a la vista al tocar la pieza.
 * Solo muestra; se corrige en «Productos» o en la etapa. `version` cambia cuando la ficha se vuelve a leer.
 */
export function ImplantLabelCards({ patientId, implant, implants, version }: {
  patientId: number; implant: { id: number; tooth: string; productId: number | null };
  implants: readonly { id: number; tooth: string; productId: number | null }[]; version: readonly Piece[];
}) {
  const [products, setProducts] = useState<ProductView[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let live = true;
    fetch(`/api/productos?patientId=${patientId}`, { cache: "no-store" })
      .then(async response => { if (!response.ok) throw new Error(); return response.json() as Promise<{ products: ProductView[] }>; })
      .then(data => { if (live) { setProducts(data.products); setFailed(false); } })
      .catch(() => { if (live) setFailed(true); });
    return () => { live = false; };
  }, [patientId, version]);
  if (failed) return <p role="status" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">No se pudo cargar la etiqueta. Está en «Productos».</p>;
  const list = implantProducts(products ?? [], implant, implants);
  if (!list.length) return null;
  return <div className="space-y-2" data-testid="implant-label-cards">
    <h4 className="text-sm font-semibold">Etiqueta y productos de este implante</h4>
    {list.map(product => {
      const trace = [product.reference && `Ref. ${product.reference}`, product.lot && `Lote ${product.lot}`, product.serial && `Serie ${product.serial}`, product.expiry && `Vence ${expiryLabel(product.expiry)}`].filter(Boolean).join(" · ");
      const extra = [
        product.manufacturer && `Fabricante: ${product.manufacturer}`, product.registration && `Registro sanitario: ${product.registration}`,
        product.manufactured && `Fabricación: ${expiryLabel(product.manufactured)}`, product.gtin && `GTIN: ${product.gtin}`,
        ...product.details.map(item => item.label ? `${item.label}: ${item.value}` : item.value),
      ].filter(Boolean);
      return <article key={product.id} className="flex items-start gap-3 rounded-xl border border-[#e6e4ee] bg-white p-3 text-sm" data-testid="implant-label-card">
        {product.thumbUrl && <a href={product.imageUrl} target="_blank" rel="noopener noreferrer" aria-label="Abrir la foto de la etiqueta" className="shrink-0"><img src={product.thumbUrl} alt={`Etiqueta: ${categoryLabel(product.category)} ${product.brand}`.trim()} className="size-20 rounded-lg border border-[#e6e4ee] object-cover" loading="lazy"/></a>}
        <div className="min-w-0 flex-1 break-words">
          <p className="font-semibold">{[product.kind || categoryLabel(product.category), product.brand].filter(Boolean).join(" · ")}</p>
          <p className="text-[#615f73]">{[day(product.placedOn), product.createdByName, product.implantId === implant.id && product.stage && phaseLabel(product.stage)].filter(Boolean).join(" · ")}</p>
          {(product.model || measureText(product)) && <p className="mt-1 font-medium">{[product.model, measureText(product)].filter(Boolean).join(" · ")}</p>}
          <p className="mt-1">{trace || <span className="text-[#7a5a12]">Sin lote ni serie registrados</span>}</p>
          {extra.length > 0 && <ul className="mt-1 text-[#615f73]">{extra.map((line, index) => <li key={index}>{line}</li>)}</ul>}
          {product.note && <p className="mt-1 text-[#615f73]">{product.note}</p>}
        </div>
      </article>;
    })}
  </div>;
}
