"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import {
  AlertTriangle,
  ArrowDownToLine,
  ArrowLeftRight,
  ArrowUpFromLine,
  Boxes,
  CalendarClock,
  ClipboardList,
  Package,
  Plus,
  Search,
  type LucideIcon,
} from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";

import { INVENTORY_CATEGORIES, type InventoryCategory as MaterialCategory, type InventoryItem, type InventoryMovement as Movement } from "@/lib/clinic-inventory";

type CategoryFilter = "Todos" | MaterialCategory;
type DialogMode = "new" | "movement" | null;
const categories: CategoryFilter[] = ["Todos", ...INVENTORY_CATEGORIES];

function daysUntil(expiration: string) {
  const [year, month, day] = expiration.split("-").map(Number);
  const target = Date.UTC(year, month - 1, day);
  const now = new Date();
  const today = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.ceil((target - today) / 86_400_000);
}

function expirationLabel(expiration?: string) {
  if (!expiration) return "Sin fecha";
  const [year, month, day] = expiration.split("-").map(Number);
  return new Intl.DateTimeFormat("es-CL", { day: "2-digit", month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(year, month - 1, day)));
}

function itemStatus(item: InventoryItem) {
  if (item.expiration && daysUntil(item.expiration) < 0) return { label: "Vencido", className: "bg-rose-50 text-rose-700" };
  if (item.expiration && daysUntil(item.expiration) <= 30) return { label: "Por vencer", className: "bg-amber-50 text-amber-800" };
  if (item.quantity <= item.minimum) return { label: "Stock bajo", className: "bg-rose-50 text-rose-700" };
  return { label: "Disponible", className: "bg-emerald-50 text-emerald-800" };
}

export function InventoryPanel() {
  const [items, setItems] = useState<InventoryItem[]>([]);
  const [movements, setMovements] = useState<Movement[]>([]);
  const [category, setCategory] = useState<CategoryFilter>("Todos");
  const [query, setQuery] = useState("");
  const [dialog, setDialog] = useState<DialogMode>(null);
  const [movementType, setMovementType] = useState<Movement["type"]>("Consumo");
  const [movementItemId, setMovementItemId] = useState(0);
  const [formError, setFormError] = useState("");
  const [notice, setNotice] = useState("");

  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  async function loadInventory() {
    const response = await fetch("/api/inventario", { cache: "no-store" });
    const data = await response.json() as { items?: InventoryItem[]; movements?: Movement[]; error?: string };
    if (!response.ok || !data.items || !data.movements) throw new Error(data.error || "No se pudo leer el inventario.");
    setItems(data.items); setMovements(data.movements);
    return data;
  }
  useEffect(() => {
    let active = true;
    fetch("/api/inventario", { cache: "no-store" }).then(async response => {
      const data = await response.json() as { items?: InventoryItem[]; movements?: Movement[]; error?: string };
      if (!response.ok || !data.items || !data.movements) throw new Error(data.error || "No se pudo leer el inventario.");
      if (active) { setItems(data.items); setMovements(data.movements); }
    }).catch(error => { if (active) setFormError(error instanceof Error ? error.message : "No se pudo leer el inventario."); })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);
  async function persist(body: Record<string, unknown>, success: string) {
    if (busy) return;
    setBusy(true); setFormError(""); setNotice("");
    try {
      const response = await fetch("/api/inventario", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ ...body, requestId: crypto.randomUUID() }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "No se pudo guardar.");
      await loadInventory();
      setNotice(success); setDialog(null);
    } catch (error) {
      setFormError((error instanceof Error ? error.message : "No se pudo verificar el cambio.") + " Revisa el inventario antes de repetir.");
    } finally { setBusy(false); }
  }

  const filteredItems = useMemo(() => {
    const normalizedQuery = query.trim().toLocaleLowerCase("es-CL");
    return items.filter(item => {
      const matchesCategory = category === "Todos" || item.category === category;
      const matchesQuery = !normalizedQuery || `${item.name} ${item.detail} ${item.location} ${item.category}`.toLocaleLowerCase("es-CL").includes(normalizedQuery);
      return matchesCategory && matchesQuery;
    });
  }, [category, items, query]);

  const lowStockCount = items.filter(item => item.quantity <= item.minimum).length;
  const expiringCount = items.filter(item => item.expiration && daysUntil(item.expiration) >= 0 && daysUntil(item.expiration) <= 30).length;
  const selectedMovementItem = items.find(item => item.id === movementItemId) ?? items[0];

  function openMovement(itemId?: number, type: Movement["type"] = "Consumo") {
    if (itemId) setMovementItemId(itemId);
    else if (items[0]) setMovementItemId(items[0].id);
    setMovementType(type);
    setFormError("");
    setDialog("movement");
  }

  async function saveNewItem(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const name = String(form.get("name") ?? "").trim();
    const quantity = Number(form.get("quantity"));
    const minimum = Number(form.get("minimum"));
    if (!name || quantity < 0 || minimum < 0) {
      setFormError("Completa el nombre y cantidades válidas para continuar.");
      return;
    }
    await persist({
      action: "item", name, quantity, minimum,
      detail: String(form.get("detail") ?? "").trim(),
      category: String(form.get("category") ?? "Restauración"),
      unit: String(form.get("unit") ?? "unidades").trim(),
      location: String(form.get("location") ?? "Bodega").trim(),
      expiration: String(form.get("expiration") ?? ""),
    }, "Material guardado y verificado.");
  }

  async function saveMovement(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const itemId = Number(form.get("item"));
    const quantity = Number(form.get("quantity"));
    const item = items.find(candidate => candidate.id === itemId);
    if (!item || !Number.isFinite(quantity) || quantity <= 0) {
      setFormError("Indica un material y una cantidad mayor que cero.");
      return;
    }
    if (movementType === "Consumo" && quantity > item.quantity) {
      setFormError(`Solo hay ${item.quantity} ${item.unit} en esta vista.`);
      return;
    }
    const location = String(form.get("location") ?? "").trim() || item.location;
    await persist({ action: "movement", itemId, type: movementType, quantity, location }, "Movimiento guardado y verificado.");
  }

  return (
    <div className="space-y-6" data-live-record="inventario" data-testid="inventory-panel">
      <header className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="text-sm font-semibold uppercase tracking-[0.12em] text-[#7e6e94]">Gestión de clínica</p>
          <h1 className="mt-1 text-3xl font-bold tracking-tight text-[#39304a]">Inventario</h1>
          <p className="mt-2 max-w-2xl text-base text-[#6e6b7b]">Controla materiales, existencias, vencimientos y consumo por box.</p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" className="border-[#dbd2ca] bg-white text-[#594775]" onClick={() => { setFormError(""); setDialog("new"); }}>
            <Plus aria-hidden="true"/> Nuevo material
          </Button>
          <Button type="button" className="bg-[#594775] text-white hover:bg-[#4a3b62]" disabled={!items.length || busy} onClick={() => openMovement()}>
            <ArrowLeftRight aria-hidden="true"/> Registrar movimiento
          </Button>
        </div>
      </header>

      <div className="flex items-start gap-3 rounded-xl border border-[#e8ded6] bg-[#faf6f2] p-4 text-sm text-[#5b4673]" role="note">
        <Boxes className="mt-0.5 size-5 shrink-0" aria-hidden="true"/>
        <p><strong>Inventario de la clínica.</strong> Los materiales y movimientos se guardan en el espacio de la clínica.</p>
      </div>
      {loading && <p role="status">Cargando inventario…</p>}
      {formError && !dialog && <p role="alert" className="text-rose-700">{formError}</p>}
      {notice && <p className="rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-900" role="status">{notice}</p>}

      <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3" aria-label="Resumen de inventario">
        <SummaryCard icon={Package} label="Materiales en catálogo" value={items.length.toLocaleString("es-CL")} detail="Materiales registrados en la clínica" tone="purple"/>
        <SummaryCard icon={AlertTriangle} label="Bajo el mínimo" value={lowStockCount.toLocaleString("es-CL")} detail="Revisar reposición" tone="red"/>
        <SummaryCard icon={CalendarClock} label="Vencen en 30 días" value={expiringCount.toLocaleString("es-CL")} detail="Revisar fechas y lotes" tone="amber"/>
      </section>

      <section className="overflow-hidden rounded-2xl border border-[#ece4dd] bg-white shadow-sm" aria-labelledby="materiales-heading">
        <div className="flex flex-col gap-4 border-b border-[#f6efe8] p-5 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h2 id="materiales-heading" className="text-xl font-semibold text-[#39304a]">Materiales</h2>
            <p className="mt-1 text-sm text-[#6e6b7b]">Existencia actual, stock mínimo y ubicación en la clínica.</p>
          </div>
          <label className="relative block w-full lg:max-w-sm">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#7a7485]" aria-hidden="true"/>
            <Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar material o ubicación" className="pl-9" aria-label="Buscar materiales"/>
          </label>
        </div>

        <div className="flex flex-wrap gap-2 border-b border-[#f6efe8] px-5 py-3" role="group" aria-label="Filtrar por categoría">
          {categories.map(option => (
            <button key={option} type="button" aria-pressed={category === option} onClick={() => setCategory(option)} className={`shrink-0 rounded-full px-3 py-1.5 text-sm font-medium transition ${category === option ? "bg-[#594775] text-white" : "bg-[#faf6f2] text-[#595466] hover:bg-[#f6ede6]"}`}>
              {option}
            </button>
          ))}
        </div>

        <div className="hidden overflow-hidden 2xl:block">
          <table className="w-full table-fixed text-left text-sm">
            <thead className="bg-[#fdfaf8] text-xs font-semibold uppercase tracking-wide text-[#746d7e]">
              <tr><th className="px-5 py-3">Material</th><th className="px-4 py-3">Categoría</th><th className="px-4 py-3">Existencia</th><th className="px-4 py-3">Mínimo</th><th className="px-4 py-3">Vencimiento</th><th className="px-4 py-3">Estado</th><th className="px-5 py-3"><span className="sr-only">Acción</span></th></tr>
            </thead>
            <tbody className="divide-y divide-[#f7f0ea]">
              {filteredItems.map(item => <InventoryRow key={item.id} item={item} onMovement={() => openMovement(item.id)}/>)}
            </tbody>
          </table>
        </div>

        <div className="divide-y divide-[#f7f0ea] 2xl:hidden">
          {filteredItems.map(item => <InventoryMobileCard key={item.id} item={item} onMovement={() => openMovement(item.id)}/>)}
        </div>
        {!filteredItems.length && <div className="p-10 text-center" role="status"><p className="font-semibold text-[#383343]">No encontramos materiales</p><p className="mt-1 text-sm text-[#6e6b7b]">Prueba otra búsqueda o categoría.</p></div>}
      </section>

      <section className="rounded-2xl border border-[#ece4dd] bg-white p-5 shadow-sm" aria-labelledby="movimientos-heading">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <span className="flex size-10 items-center justify-center rounded-xl bg-[#f8f1eb] text-[#685185]"><ClipboardList className="size-5" aria-hidden="true"/></span>
            <div><h2 id="movimientos-heading" className="text-lg font-semibold text-[#39304a]">Movimientos recientes</h2><p className="text-sm text-[#6e6b7b]">Entradas y consumo de materiales.</p></div>
          </div>
          <span className="rounded-full bg-[#faf6f2] px-3 py-1 text-xs font-semibold text-[#6c5489]">{movements.length} movimientos</span>
        </div>
        <div className="mt-4 divide-y divide-[#f7f0ea]">
          {movements.slice(0, 5).map(movement => <MovementRow key={movement.id} movement={movement}/>) }
        </div>
      </section>

      <Dialog open={dialog !== null} onOpenChange={open => { if (!open) { setDialog(null); setFormError(""); } }}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-6xl">
          <DialogHeader>
            <DialogTitle>{dialog === "new" ? "Agregar material" : "Registrar movimiento"}</DialogTitle>
            <DialogDescription>{dialog === "new" ? "Define el material y dónde se guarda." : "Registra una entrada de stock o el consumo de un box."} El cambio se guardará en la clínica.</DialogDescription>
          </DialogHeader>
          {dialog === "new" ? (
            <form className="space-y-4" onSubmit={saveNewItem}>
              <FormField label="Nombre del material" id="inventory-name"><Input autoFocus id="inventory-name" name="name" placeholder="Ej. Cemento de ionómero" required/></FormField>
              <FormField label="Detalle o presentación" id="inventory-detail"><Input id="inventory-detail" name="detail" placeholder="Marca, formato, tamaño…"/></FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label="Categoría" id="inventory-category"><select id="inventory-category" name="category" defaultValue="Restauración" className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm"><CategoryOptions/></select></FormField>
                <FormField label="Unidad de control" id="inventory-unit"><Input id="inventory-unit" name="unit" placeholder="unidades, cajas…" defaultValue="unidades" required/></FormField>
                <FormField label="Cantidad disponible" id="inventory-quantity"><Input id="inventory-quantity" name="quantity" type="number" min="0" step="any" defaultValue="0" required/></FormField>
                <FormField label="Avisarme al llegar a" id="inventory-minimum"><Input id="inventory-minimum" name="minimum" type="number" min="0" step="any" defaultValue="1" required/></FormField>
              </div>
              <FormField label="Vencimiento del lote (opcional)" id="inventory-expiration"><Input id="inventory-expiration" name="expiration" type="date"/></FormField>
              <FormField label="Ubicación" id="inventory-location"><Input id="inventory-location" name="location" placeholder="Bodega, box o repisa" defaultValue="Bodega"/></FormField>
              {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
              <DialogFooter><Button type="button" variant="outline" onClick={() => setDialog(null)}>Cancelar</Button><Button type="submit" disabled={busy} className="bg-[#594775] hover:bg-[#4a3b62]">Guardar material</Button></DialogFooter>
            </form>
          ) : dialog === "movement" ? (
            <form className="space-y-4" onSubmit={saveMovement}>
              <div className="grid grid-cols-2 gap-2 rounded-xl bg-[#fbf7f3] p-1" role="group" aria-label="Tipo de movimiento">
                {(["Consumo", "Entrada"] as const).map(type => <button key={type} type="button" aria-pressed={movementType === type} onClick={() => { setMovementType(type); setFormError(""); }} className={`flex min-h-11 items-center justify-center gap-2 rounded-lg text-sm font-semibold ${movementType === type ? "bg-white text-[#594775] shadow-sm" : "text-[#6b6777]"}`}>{type === "Consumo" ? <ArrowUpFromLine className="size-4" aria-hidden="true"/> : <ArrowDownToLine className="size-4" aria-hidden="true"/>}{type}</button>)}
              </div>
              <FormField label="Material" id="movement-item"><select id="movement-item" name="item" value={selectedMovementItem?.id ?? ""} onChange={event => setMovementItemId(Number(event.target.value))} className="h-10 w-full rounded-md border border-input bg-background px-3 text-sm">{items.map(item => <option key={item.id} value={item.id}>{item.name} · {item.quantity} {item.unit}</option>)}</select></FormField>
              <div className="grid gap-4 sm:grid-cols-2">
                <FormField label={`Cantidad ${selectedMovementItem ? `(${selectedMovementItem.unit})` : ""}`} id="movement-quantity"><Input autoFocus id="movement-quantity" name="quantity" type="number" min="0.01" step="any" defaultValue="1" required/></FormField>
                <FormField label={movementType === "Consumo" ? "Box que lo utiliza" : "Dónde se almacena"} id="movement-location"><Input id="movement-location" name="location" defaultValue={movementType === "Consumo" ? "Box 1" : "Bodega"}/></FormField>
              </div>
              {selectedMovementItem && <p className="rounded-lg bg-[#fbf7f3] p-3 text-sm text-[#5f5a6b]">Existencia actual: <strong>{selectedMovementItem.quantity} {selectedMovementItem.unit}</strong>. El consumo no puede superar la cantidad disponible.</p>}
              {formError && <p role="alert" className="text-sm text-rose-700">{formError}</p>}
              <DialogFooter><Button type="button" variant="outline" onClick={() => setDialog(null)}>Cancelar</Button><Button type="submit" disabled={busy} className="bg-[#594775] hover:bg-[#4a3b62]">Registrar {movementType.toLocaleLowerCase("es-CL")}</Button></DialogFooter>
            </form>
          ) : null}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SummaryCard({ icon: Icon, label, value, detail, tone }: { icon: LucideIcon; label: string; value: string; detail: string; tone: "purple" | "red" | "amber" }) {
  const tones = {
    purple: "bg-[#f8f1eb] text-[#695085]",
    red: "bg-rose-50 text-rose-700",
    amber: "bg-amber-50 text-amber-800",
  };
  return <article className="rounded-2xl border border-[#ece4dd] bg-white p-5 shadow-sm">
    <div className="flex items-start justify-between gap-3"><div><p className="text-sm font-medium text-[#6e6b7b]">{label}</p><p className="mt-2 text-3xl font-bold tracking-tight text-[#39304a]">{value}</p><p className="mt-1 text-sm text-[#7a7686]">{detail}</p></div><span className={`flex size-11 shrink-0 items-center justify-center rounded-xl ${tones[tone]}`}><Icon className="size-5" aria-hidden="true"/></span></div>
  </article>;
}

function InventoryRow({ item, onMovement }: { item: InventoryItem; onMovement: () => void }) {
  const status = itemStatus(item);
  return <tr className="hover:bg-[#fdfcfb]">
    <td className="px-5 py-4"><p className="font-semibold text-[#383343]">{item.name}</p><p className="mt-0.5 text-xs text-[#7a7686]">{item.detail} · {item.location}</p></td>
    <td className="px-4 py-4 text-[#615c6d]">{item.category}</td>
    <td className="px-4 py-4"><span className="font-semibold text-[#383343]">{item.quantity}</span> <span className="text-[#6e6b7b]">{item.unit}</span></td>
    <td className="px-4 py-4 text-[#6e6b7b]">{item.minimum} {item.unit}</td>
    <td className="px-4 py-4 text-[#6e6b7b]">{expirationLabel(item.expiration)}</td>
    <td className="px-4 py-4"><span className={`whitespace-nowrap rounded-full px-2.5 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span></td>
    <td className="px-5 py-4"><Button type="button" size="sm" variant="outline" className="border-[#e5dad1] text-[#594775]" onClick={onMovement}>Mover</Button></td>
  </tr>;
}

function InventoryMobileCard({ item, onMovement }: { item: InventoryItem; onMovement: () => void }) {
  const status = itemStatus(item);
  return <article className="space-y-3 p-4">
    <div className="flex items-start justify-between gap-3"><div><p className="font-semibold text-[#383343]">{item.name}</p><p className="mt-0.5 text-sm text-[#7a7686]">{item.detail}</p></div><span className={`shrink-0 rounded-full px-2 py-1 text-xs font-semibold ${status.className}`}>{status.label}</span></div>
    <div className="grid grid-cols-2 gap-2 text-sm"><p className="text-[#6e6b7b]">Existencia <strong className="text-[#383343]">{item.quantity} {item.unit}</strong></p><p className="text-[#6e6b7b]">Mínimo <strong className="text-[#383343]">{item.minimum} {item.unit}</strong></p><p className="text-[#6e6b7b]">Categoría <strong className="text-[#383343]">{item.category}</strong></p><p className="text-[#6e6b7b]">Vence <strong className="text-[#383343]">{expirationLabel(item.expiration)}</strong></p></div>
    <div className="flex items-center justify-between gap-3"><span className="truncate text-sm text-[#7a7686]">{item.location}</span><Button type="button" size="sm" variant="outline" className="border-[#e5dad1] text-[#594775]" onClick={onMovement}>Registrar uso / entrada</Button></div>
  </article>;
}

function MovementRow({ movement }: { movement: Movement }) {
  const isEntry = movement.type === "Entrada";
  return <div className="flex items-center gap-3 py-3 first:pt-4 last:pb-0">
    <span className={`flex size-9 shrink-0 items-center justify-center rounded-full ${isEntry ? "bg-emerald-50 text-emerald-700" : "bg-[#f8f1eb] text-[#685185]"}`}>{isEntry ? <ArrowDownToLine className="size-4" aria-hidden="true"/> : <ArrowUpFromLine className="size-4" aria-hidden="true"/>}</span>
    <div className="min-w-0 flex-1"><p className="truncate text-sm font-semibold text-[#383343]">{movement.itemName}</p><p className="mt-0.5 text-sm text-[#7a7686]">{movement.type} · {movement.location} · {movement.when}</p></div>
    <p className={`shrink-0 text-sm font-semibold ${isEntry ? "text-emerald-700" : "text-[#595466]"}`}>{isEntry ? "+" : "−"}{movement.quantity} {movement.unit}</p>
  </div>;
}

function FormField({ label, id, children }: { label: string; id: string; children: ReactNode }) {
  return <label htmlFor={id} className="block space-y-1.5 text-sm font-medium text-[#524c5e]">{label}{children}</label>;
}

function CategoryOptions() {
  return <>{categories.filter(category => category !== "Todos").map(category => <option key={category} value={category}>{category}</option>)}</>;
}
