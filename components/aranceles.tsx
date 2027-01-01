"use client";

import { useEffect, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, Pencil, Percent, Plus, Search, Star, Trash2, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { normalizePrice, type PriceMap } from "@/lib/aranceles";
import { PRESTACIONES, PRESTACION_GROUPS, prestacionByCode, prestacionLabel } from "@/lib/prestaciones-catalog";
import { suggestedRange } from "@/lib/prestaciones-referencia";
import { CreatePrestacionDialog } from "@/components/create-prestacion-dialog";
import { AdjustTariffsDialog } from "@/components/adjust-tariffs-dialog";
import { percentLabel, type TariffAdjustment } from "@/lib/tariff-adjust";
import { PRESTACION_SPECIALTIES, SPECIALTY_CATALOG_GROUP, specialtyLabel, type CustomPrestacion } from "@/lib/custom-prestaciones";
import { BILLING_UNITS, type BillingUnit } from "@/lib/budget-pricing";
import { catalogTariffKey, customTariffKey, effectiveTariffUnit, type TariffPreference, type TariffPreferences } from "@/lib/arancel-smart";

const money = (amount: number) => "$" + amount.toLocaleString("es-CL");
const fold = (value: string) => value.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();

const OWN_ONLY_GROUP = "__propias-estetica";
const GROUPS = PRESTACION_GROUPS.map(group => ({
  name: group.name,
  label: prestacionLabel(group.name),
  items: PRESTACIONES.filter(item => item.group === group.name).map(item => ({ code: item.code, label: prestacionLabel(item.name), text: fold(item.name) })),
}));

GROUPS.push({ name: OWN_ONLY_GROUP, label: "Estética y blanqueamiento (tus prestaciones)", items: [] });
const groupOfSpecialty = (specialty: string) => SPECIALTY_CATALOG_GROUP[specialty] ?? OWN_ONLY_GROUP;

export type CartItem = { key: number; label: string; code?: string; amount: number; billingUnit?: BillingUnit; customTariffId?: number };
/** Cuando el panel se abre dentro de la ficha de un paciente: permite llevar prestaciones a su presupuesto. */
export type ArancelPatient = { name: string; budgets: Array<{ id: number; title: string }>; cart: CartItem[]; onCartChange: (items: CartItem[]) => void; onSend: (items: CartItem[], targetBudgetId: number | null) => void };

/** Aranceles: cada profesional fija el precio de las prestaciones que realiza. Se guarda al salir del campo. */
export function ArancelesPanel({ patient }: { patient?: ArancelPatient }) {
  const [target, setTarget] = useState("new");
  const [prices, setPrices] = useState<PriceMap>({});
  const [personalOnly, setPersonalOnly] = useState(true);
  const [hidden, setHiddenCodes] = useState<string[]>([]);
  const [names, setNames] = useState<Record<string, string>>({});
  const [renamingCode, setRenamingCode] = useState<string | null>(null);
  const [codeDraft, setCodeDraft] = useState("");
  const [showHidden, setShowHidden] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [loadError, setLoadError] = useState("");
  const [query, setQuery] = useState("");
  const [onlyPriced, setOnlyPriced] = useState(false);
  const [onlyFavorites, setOnlyFavorites] = useState(false);
  const [preferences, setPreferences] = useState<TariffPreferences>({});
  const [openGroups, setOpenGroups] = useState<Record<string, boolean>>({});
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState<Record<string, boolean>>({});
  const [message, setMessage] = useState("");
  const [customs, setCustoms] = useState<CustomPrestacion[]>([]);
  const [creating, setCreating] = useState(false);
  const [adjusting, setAdjusting] = useState(false);
  const [lastAdjustment, setLastAdjustment] = useState<TariffAdjustment | null>(null);
  const [undoing, setUndoing] = useState(false);
  const [notice, setNotice] = useState("");
  const [renaming, setRenaming] = useState<number | null>(null);
  const [renameDraft, setRenameDraft] = useState("");
  const [customDrafts, setCustomDrafts] = useState<Record<number, string>>({});
  const [customOpen, setCustomOpen] = useState(true);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/aranceles").then(async response => {
      const result = await response.json() as { personalOnly?: boolean; prices?: PriceMap; hidden?: string[]; names?: Record<string, string>; preferences?: TariffPreferences; error?: string };
      if (!response.ok) throw new Error(result.error || "No se pudo leer el arancel.");
      if (!cancelled) { setPersonalOnly(result.personalOnly === true); setPrices(result.prices ?? {}); setHiddenCodes(result.hidden ?? []); setNames(result.names ?? {}); setPreferences(result.preferences ?? {}); setLoaded(true); }
    }).catch(error => { if (!cancelled) { setLoadError(error instanceof Error ? error.message : "No se pudo leer el arancel."); setLoaded(true); } });
    return () => { cancelled = true; };
  }, []);

  useEffect(() => {
    let cancelled = false;
    fetch("/api/aranceles/custom").then(async response => {
      const result = await response.json() as { items?: CustomPrestacion[] };
      if (!response.ok) throw new Error();
      if (!cancelled) setCustoms(result.items ?? []);
    }).catch(() => { if (!cancelled) setLoadError("No se pudieron leer tus prestaciones."); });
    return () => { cancelled = true; };
  }, []);

  // El reajuste se ofrece solo en la sección Aranceles, no al armar el presupuesto de un paciente.
  const canAdjust = !patient && loaded && !loadError;
  useEffect(() => {
    if (!canAdjust) return;
    let cancelled = false;
    fetch("/api/aranceles/reajuste").then(async response => {
      const result = await response.json() as { last?: TariffAdjustment | null };
      if (response.ok && !cancelled) setLastAdjustment(result.last ?? null);
    }).catch(() => {});
    return () => { cancelled = true; };
  }, [canAdjust]);

  const words = useMemo(() => fold(query).trim().split(/\s+/).filter(Boolean), [query]);
  const searching = words.length > 0;
  const customVisible = useMemo(() => customs.filter(item => (!onlyFavorites || preferences[customTariffKey(item.id)]?.favorite) && (!onlyPriced || item.price !== null) && (!searching || words.every(word => fold(item.name + " " + specialtyLabel(item.specialty)).includes(word)))), [customs, onlyPriced, onlyFavorites, preferences, searching, words]);
  const hiddenSet = useMemo(() => new Set(hidden), [hidden]);
  const visible = useMemo(() => personalOnly ? [] : GROUPS.map(group => {
    const own = customVisible.filter(item => groupOfSpecialty(item.specialty) === group.name);
    const ownAll = customs.filter(item => groupOfSpecialty(item.specialty) === group.name);
    return {
      ...group,
      own,
      shown: group.items.filter(item => !hiddenSet.has(item.code) && (!onlyFavorites || preferences[catalogTariffKey(item.code)]?.favorite) && (!onlyPriced || prices[item.code] !== undefined) && (!searching || words.every(word => item.text.includes(word) || item.code.startsWith(word) || (names[item.code] !== undefined && fold(names[item.code]).includes(word))))),
      priced: group.items.filter(item => !hiddenSet.has(item.code) && prices[item.code] !== undefined).length + ownAll.filter(item => item.price !== null).length,
      total: group.items.filter(item => !hiddenSet.has(item.code)).length + ownAll.length,
    };
  }).filter(group => group.shown.length > 0 || group.own.length > 0), [personalOnly, customs, customVisible, hiddenSet, names, onlyPriced, onlyFavorites, preferences, prices, searching, words]);
  const totalPriced = Object.keys(prices).filter(code => !hiddenSet.has(code)).length;

  const commit = async (code: string, label: string) => {
    const draft = drafts[code];
    if (draft === undefined) return;
    const current = prices[code];
    const clear = () => setDrafts(previous => { const next = { ...previous }; delete next[code]; return next; });
    setMessage("");
    let price: number | null;
    if (draft.trim() === "") {
      if (current === undefined) { clear(); return; }
      if (!window.confirm(`¿Quitar el precio de «${label}»? Dejará de completarse solo en los presupuestos.`)) { clear(); return; }
      price = null;
    } else {
      price = normalizePrice(draft);
      if (price === null) { setMessage(`El precio de «${label}» debe ser un número entero en pesos, mayor que 0.`); return; }
      if (price === current) { clear(); return; }
    }
    setSaving(previous => ({ ...previous, [code]: true }));
    try {
      const response = await fetch("/api/aranceles", { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, price }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "No se pudo guardar el precio.");
      setPrices(previous => { const next = { ...previous }; if (price === null) delete next[code]; else next[code] = price; return next; });
      clear();
    } catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo guardar el precio."); }
    finally { setSaving(previous => ({ ...previous, [code]: false })); }
  };

  const customRequest = async (method: string, body: object, failure: string) => {
    const response = await fetch("/api/aranceles/custom", { method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    const result = await response.json() as { error?: string };
    if (!response.ok) throw new Error(result.error || failure);
  };
  const commitCustom = async (item: CustomPrestacion) => {
    const draft = customDrafts[item.id];
    if (draft === undefined) return;
    const clear = () => setCustomDrafts(previous => { const next = { ...previous }; delete next[item.id]; return next; });
    setMessage("");
    let price: number | null;
    if (draft.trim() === "") { if (item.price === null) { clear(); return; } price = null; }
    else {
      price = normalizePrice(draft);
      if (price === null) { setMessage(`El precio de «${item.name}» debe ser un número entero en pesos, mayor que 0.`); return; }
      if (price === item.price) { clear(); return; }
    }
    try { await customRequest("PUT", { id: item.id, price }, "No se pudo guardar el precio."); setCustoms(previous => previous.map(entry => entry.id === item.id ? { ...entry, price } : entry)); clear(); }
    catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo guardar el precio."); }
  };
  const commitRename = async (item: CustomPrestacion) => {
    const name = renameDraft.replace(/\s+/g, " ").trim();
    if (name === item.name) { setRenaming(null); return; }
    setMessage("");
    try { await customRequest("PUT", { id: item.id, name }, "No se pudo cambiar el nombre."); setCustoms(previous => previous.map(entry => entry.id === item.id ? { ...entry, name } : entry)); setRenaming(null); }
    catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo cambiar el nombre."); }
  };
  const removeCustom = async (item: CustomPrestacion) => {
    if (!window.confirm(`¿Quieres borrar esta prestación?\n\n«${item.name}»\n\nLos presupuestos ya hechos no cambian.`)) return;
    setMessage("");
    try { await customRequest("DELETE", { id: item.id }, "No se pudo eliminar la prestación."); setCustoms(previous => previous.filter(entry => entry.id !== item.id)); }
    catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo eliminar la prestación."); }
  };

  const commitCatalogName = async (code: string, original: string) => {
    const draft = codeDraft.replace(/\s+/g, " ").trim();
    const current = names[code] ?? original;
    setRenamingCode(null);
    if (draft === current) return;
    const reset = draft === "" || draft === original;
    if (!reset && draft.length < 3) { setMessage("El nombre debe tener al menos 3 letras."); return; }
    setMessage("");
    try {
      const response = await fetch("/api/aranceles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, name: reset ? null : draft }) });
      const result = await response.json() as { error?: string };
      if (!response.ok) throw new Error(result.error || "No se pudo cambiar el nombre.");
      setNames(previous => { const next = { ...previous }; if (reset) delete next[code]; else next[code] = draft; return next; });
    } catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo cambiar el nombre."); }
  };
  const setCatalogHidden = async (code: string, label: string, value: boolean) => {
    if (value && !window.confirm(`¿Quieres borrar esta prestación?\n\n«${label}»\n\nDejará de aparecer en tu lista y en tus presupuestos. Puedes recuperarla en «Prestaciones borradas».`)) return;
    setMessage("");
    try {
      await (async () => {
        const response = await fetch("/api/aranceles", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code, hidden: value }) });
        const result = await response.json() as { error?: string };
        if (!response.ok) throw new Error(result.error || "No se pudo actualizar la prestación.");
      })();
      setHiddenCodes(previous => value ? [...new Set([...previous, code])] : previous.filter(entry => entry !== code));
    } catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo actualizar la prestación."); }
  };

  const pricedCount = Object.keys(prices).length + customs.filter(item => item.price !== null).length;
  const tariffLabel = (key: string) => {
    if (key.startsWith("custom:")) return customs.find(item => customTariffKey(item.id) === key)?.name ?? "Prestación propia";
    const code = key.slice(8);
    return (names[code] ?? prestacionLabel(prestacionByCode(code)?.name ?? code)) + (hiddenSet.has(code) ? " (borrada de tu lista)" : "");
  };
  const undoAdjustment = async (last: TariffAdjustment) => {
    if (!window.confirm(`¿Deshacer el reajuste de ${percentLabel(last.percent)}?\n\nLos precios vuelven a como estaban. Los que cambiaste a mano después se conservan.`)) return;
    setMessage(""); setNotice(""); setUndoing(true);
    try {
      const response = await fetch("/api/aranceles/reajuste", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: last.id }) });
      const result = await response.json() as { prices?: PriceMap; customs?: CustomPrestacion[]; last?: TariffAdjustment | null; restored?: number; error?: string };
      if (!response.ok || !result.prices || !result.customs) throw new Error(result.error || "No se pudo deshacer el reajuste.");
      setPrices(result.prices); setCustoms(result.customs); setLastAdjustment(result.last ?? null);
      setNotice(`Reajuste deshecho: ${result.restored === 1 ? "1 precio volvió" : `${result.restored} precios volvieron`} a su valor anterior.`);
    } catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo deshacer el reajuste."); }
    finally { setUndoing(false); }
  };

  const updatePreference = async (key: string, patch: Partial<TariffPreference>) => {
    setMessage("");
    setSaving(previous => ({ ...previous, [key]: true }));
    try {
      const response = await fetch("/api/aranceles", { method: "POST", headers: {"Content-Type":"application/json"}, body: JSON.stringify({ tariffKey:key, ...patch }) });
      const result = await response.json() as { preference?: TariffPreference; error?: string };
      if (!response.ok || !result.preference) throw new Error(result.error || "No se pudo guardar la preferencia.");
      const preference = result.preference;
      setPreferences(previous => ({ ...previous, [key]: preference }));
    } catch (error) { setMessage(error instanceof Error ? error.message : "No se pudo guardar la preferencia."); }
    finally { setSaving(previous => ({ ...previous, [key]: false })); }
  };
  const preferenceControls = (key: string, label: string) => <span className="flex min-w-0 flex-wrap items-center gap-2 pt-1">
    <button type="button" disabled={!!saving[key]} aria-label={`Favorito: ${label}`} aria-pressed={!!preferences[key]?.favorite} onClick={() => void updatePreference(key, {favorite:!preferences[key]?.favorite})} className="rounded p-1 text-[#594775] hover:bg-[#f7f1eb]"><Star className={`size-4 ${preferences[key]?.favorite ? "fill-amber-400 text-amber-600" : ""}`}/></button>
    <select aria-label={`Unidad de cobro: ${label}`} disabled={!!saving[key]} value={preferences[key]?.unit ?? ""} onChange={e => void updatePreference(key, {unit: (e.target.value || null) as BillingUnit | null})} className="min-w-0 max-w-full rounded border border-[#e9e0d8] bg-white px-1.5 py-1 text-xs"><option value="">Sugerida: {effectiveTariffUnit(label)}</option>{BILLING_UNITS.map(unit => <option key={unit} value={unit}>{unit}</option>)}</select>
  </span>;
  const addToCart = (label: string, code: string | undefined, amount: number | null | undefined, key?: string) => {
    if (!patient) return;
    patient.onCartChange([...patient.cart, { key: Date.now() + Math.random(), label, ...(code ? { code } : {}), amount: amount ?? 0, ...(key?.startsWith("custom:") ? { customTariffId: Number(key.slice(7)) } : {}), billingUnit: effectiveTariffUnit(label, key ? preferences[key] : code ? preferences[catalogTariffKey(code)] : undefined) }]);
  };
  const addButton = (label: string, code: string | undefined, amount: number | null | undefined, testId: string, key?: string) => patient
    ? <button type="button" aria-label={`Agregar ${label} al presupuesto de ${patient.name}`} title="Agregar al presupuesto del paciente" onClick={() => addToCart(label, code, amount, key)} className="inline-flex items-center gap-1 rounded-lg bg-[#efe9e3] px-2 py-1.5 text-xs font-semibold text-[#594775] hover:bg-[#ece4dd]" data-testid={testId}><Plus className="size-3.5"/>Agregar</button>
    : null;
  const customRow = (item: CustomPrestacion, scope: "mine" | "group") => {
    const value = customDrafts[item.id] ?? (item.price !== null ? String(item.price) : "");
    return <li key={item.id} className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-x-3 gap-y-1 px-4 py-2 text-sm sm:grid-cols-[minmax(0,1fr)_170px_150px]" data-testid={`${scope}-row-${item.id}`}>
      {renaming === item.id
        ? <Input autoFocus maxLength={120} value={renameDraft} onChange={event => setRenameDraft(event.target.value)} onBlur={() => commitRename(item)} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setRenaming(null); }} aria-label="Nombre de la prestación" className="h-9"/>
        : <span className={item.price !== null ? "font-medium text-[#37353e]" : "text-[#534f61]"}>{item.name}{scope === "group" && <span className="ml-2 rounded-full bg-[#efe9e3] px-2 py-0.5 text-[11px] font-semibold text-[#594775]" data-testid={`own-badge-${item.id}`}>Mis prestaciones</span>}{preferenceControls(customTariffKey(item.id), item.name)}</span>}
      <span className="flex items-center gap-1"><span className="text-[#6e6b7b]">$</span><Input type="text" inputMode="numeric" aria-label={`Precio de ${item.name}`} placeholder="Sin precio" value={value} data-testid={`${scope}-price-${item.id}`}
        onChange={event => setCustomDrafts(previous => ({ ...previous, [item.id]: event.target.value }))} onBlur={() => commitCustom(item)} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} className="h-9 text-right"/></span>
      <span className="col-span-2 flex items-center justify-end gap-1 sm:col-span-1">
        {addButton(item.name, undefined, item.price, `${scope}-add-${item.id}`, customTariffKey(item.id))}
        <button type="button" aria-label={`Cambiar nombre de ${item.name}`} onClick={() => { setRenameDraft(item.name); setRenaming(item.id); }} className="rounded p-2 text-[#534f61] hover:bg-[#f7f1eb]"><Pencil className="size-4"/></button>
        <button type="button" aria-label={`Eliminar ${item.name}`} onClick={() => removeCustom(item)} className="rounded p-2 text-[#8c4a51] hover:bg-rose-50" data-testid={`${scope}-delete-${item.id}`}><Trash2 className="size-4"/></button>
      </span>
    </li>;
  };

  return <div className="surface space-y-5" data-live-record="aranceles" data-testid="aranceles">
    <div>
      <div className="flex flex-wrap items-center justify-between gap-3"><h2 className="text-xl font-semibold">Aranceles de las prestaciones</h2>
        <span className="flex flex-wrap gap-2">
        {canAdjust && pricedCount > 0 && <button type="button" onClick={() => { setNotice(""); setAdjusting(true); }} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#594775] px-4 text-sm font-semibold text-[#594775] hover:bg-[#f7f1eb]" data-testid="open-adjust-tariffs"><Percent className="size-4"/>Reajustar todos los precios</button>}
        <button type="button" onClick={() => { setNotice(""); setCreating(true); }} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#70568d]" data-testid="open-create-prestacion"><Plus className="size-4"/>Crear prestación</button></span></div>
      {canAdjust && lastAdjustment && <p className="mt-2 flex flex-wrap items-center gap-x-2 text-sm text-[#646072]" data-testid="last-adjustment">Último reajuste: {percentLabel(lastAdjustment.percent)} el {new Date(lastAdjustment.createdAt).toLocaleDateString("es-CL", { timeZone: "America/Santiago", day: "numeric", month: "long", year: "numeric" })}, {lastAdjustment.changed === 1 ? "1 precio" : `${lastAdjustment.changed} precios`}.
        <button type="button" disabled={undoing} onClick={() => void undoAdjustment(lastAdjustment)} className="min-h-10 font-semibold text-[#594775] underline disabled:opacity-60" data-testid="undo-adjustment">{undoing ? "Deshaciendo…" : "Deshacer"}</button></p>}
      {personalOnly ? loaded && !loadError && <p className="mt-2 text-sm text-[#594775]">Solo Mis prestaciones. Puedes volver a mostrar el catálogo en Configuración → Aranceles.</p> : <>
      <p className="mt-1 text-sm text-[#646072]">Abre cada grupo y escribe el precio (CLP) solo de las prestaciones que tú realizas. Las demás quedan sin precio. Estos valores son tuyos: ningún otro profesional los ve, y se usan para completar el valor al armar un presupuesto.</p>
      <p className="mt-1 text-xs text-[#9089a5]">El rango en gris es solo una sugerencia orientativa: entre el 60% y el 110% del valor referencial 2026 de un arancel de aseguradoras de salud (la fuente de este catálogo), pensado para precios de consulta privada. No es un precio oficial ni de mercado verificado; decide tú.</p></>}
    </div>
    <div className="flex flex-wrap items-center gap-3">
      <label className="relative min-w-[240px] flex-1"><span className="sr-only">Buscar prestación</span><Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-[#6e6b7b]"/><Input value={query} onChange={event => setQuery(event.target.value)} placeholder="Buscar prestación o código…" className="pl-9" data-testid="aranceles-search"/></label>
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="size-4" checked={onlyPriced} onChange={event => setOnlyPriced(event.target.checked)} data-testid="aranceles-only-priced"/>Solo con precio</label>
      <label className="flex items-center gap-2 text-sm font-medium"><input type="checkbox" className="size-4" checked={onlyFavorites} onChange={event => setOnlyFavorites(event.target.checked)}/>Solo favoritos</label>
      <span className="text-sm text-[#646072]" data-testid="aranceles-count">{personalOnly ? customs.filter(item => item.price !== null).length : totalPriced} de {personalOnly ? customs.length : PRESTACIONES.length - hidden.length} con precio</span>
    </div>
    {loadError && <p role="alert" className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800">{loadError}</p>}
    {message && <p role="alert" className="rounded-lg bg-amber-50 p-3 text-sm text-amber-950" data-testid="aranceles-message">{message}</p>}
    {hidden.length > 0 && <div className="rounded-xl border border-[#efe9e3] bg-[#fcfaf8] p-3 text-sm" data-testid="hidden-panel">
      <button type="button" aria-expanded={showHidden} onClick={() => setShowHidden(open => !open)} className="font-semibold text-[#594775] hover:underline" data-testid="toggle-hidden">Prestaciones borradas ({hidden.length}) {showHidden ? "▲" : "▼"}</button>
      {showHidden && <ul className="mt-2 divide-y divide-[#f7f1eb]">
        {hidden.map(code => ({ code, item: PRESTACIONES.find(entry => entry.code === code) })).filter(entry => entry.item).map(({ code, item }) => <li key={code} className="flex items-center justify-between gap-3 py-2"><span className="text-[#534f61]"><span className="mr-2 font-mono text-xs text-[#6e6b7b]">{code}</span>{prestacionLabel(item!.name)}</span><button type="button" onClick={() => setCatalogHidden(code, prestacionLabel(item!.name), false)} className="shrink-0 rounded-lg border border-[#dfd8d2] px-3 py-1 text-xs font-semibold text-[#534f61] hover:bg-[#f7f1eb]" data-testid={`restore-${code}`}>Recuperar</button></li>)}
      </ul>}
    </div>}
    {notice && <p role="status" className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-900" data-testid="aranceles-notice">{notice}</p>}
    {!loaded && <p role="status" className="text-sm text-[#6e6b7b]">Cargando tu arancel…</p>}
    <div className="space-y-2">
      {customs.length > 0 && customVisible.length > 0 && <section className="overflow-hidden rounded-xl border border-[#c2bdcd] bg-white" data-testid="custom-section">
        <button type="button" aria-expanded={customOpen || searching} onClick={() => setCustomOpen(open => !open)} className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-[#efe9e3] px-4 py-3 text-left hover:bg-[#efe8e2]">
          <span className="flex items-center gap-2 font-semibold text-[#37353e]">{customOpen || searching ? <ChevronDown className="size-4 text-[#594775]"/> : <ChevronRight className="size-4 text-[#594775]"/>}Mis prestaciones</span>
          <span className="text-xs font-medium text-[#594775]">{customs.filter(item => item.price !== null).length} con precio · {customs.length} creadas por ti</span>
        </button>
        {(customOpen || searching) && <div>
          {PRESTACION_SPECIALTIES.filter(spec => customVisible.some(item => item.specialty === spec.key)).map(spec => <div key={spec.key}>
            <p className="bg-[#fcfaf8] px-4 py-1.5 text-xs font-semibold uppercase tracking-wide text-[#6e6b7b]">{spec.label}</p>
            <ul className="divide-y divide-[#f7f1eb]">
              {customVisible.filter(item => item.specialty === spec.key).map(item => {
                return customRow(item, "mine");
              })}
            </ul>
          </div>)}
        </div>}
      </section>}
      {visible.map(group => {
        const open = searching || onlyPriced || onlyFavorites || openGroups[group.name];
        return <section key={group.name} className="overflow-hidden rounded-xl border border-[#e9e0d8] bg-white">
          <button type="button" aria-expanded={!!open} onClick={() => setOpenGroups(previous => ({ ...previous, [group.name]: !previous[group.name] }))} className="flex w-full flex-wrap items-center justify-between gap-x-3 gap-y-1 bg-[#fbf8f5] px-4 py-3 text-left hover:bg-[#f8f3ee]" data-testid={`arancel-group-${group.name}`}>
            <span className="flex min-w-0 items-center gap-2 font-semibold text-[#37353e]">{open ? <ChevronDown className="size-4 shrink-0 text-[#594775]"/> : <ChevronRight className="size-4 shrink-0 text-[#594775]"/>}{group.label}</span>
            <span className="pl-6 text-xs font-medium text-[#594775] sm:pl-0">{group.priced} con precio · {group.total} prestaciones</span>
          </button>
          {open && <ul className="divide-y divide-[#f7f1eb]">
            {group.own.map(item => customRow(item, "group"))}
            {group.shown.map(item => {
              const range = suggestedRange(item.code);
              const value = drafts[item.code] ?? (prices[item.code] !== undefined ? String(prices[item.code]) : "");
              return <li key={item.code} className="grid grid-cols-[minmax(0,1fr)_150px] items-center gap-x-3 gap-y-1 px-4 py-2 text-sm sm:grid-cols-[84px_minmax(0,1fr)_170px_330px]">
                <span className="hidden font-mono text-xs text-[#6e6b7b] sm:block">{item.code}</span>
                {renamingCode === item.code
                  ? <Input autoFocus maxLength={120} value={codeDraft} onChange={event => setCodeDraft(event.target.value)} onBlur={() => commitCatalogName(item.code, item.label)} onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); if (event.key === "Escape") setRenamingCode(null); }} aria-label="Nombre de la prestación" className="order-1 h-9 sm:order-none" data-testid={`arancel-name-input-${item.code}`}/>
                  : <span className={`order-1 sm:order-none ${prices[item.code] !== undefined ? "font-medium text-[#37353e]" : "text-[#534f61]"}`}>{names[item.code] ?? item.label}<span className="ml-2 rounded bg-[#f7f1eb] px-1.5 py-0.5 text-[11px] font-semibold text-[#594775]" data-testid={`unit-${item.code}`}>{effectiveTariffUnit(item.label, preferences[catalogTariffKey(item.code)])}</span>{names[item.code] && <span className="ml-2 text-[11px] font-normal text-[#9e9bb0]" title={`Nombre original: ${item.label}`}>(editada)</span>}{preferenceControls(catalogTariffKey(item.code), names[item.code] ?? item.label)}</span>}
                {range ? <span className="order-3 col-span-2 text-xs text-[#9e9bb0] sm:order-none sm:col-span-1 sm:text-right" title={`Sugerencia orientativa: 60%–110% del valor referencial 2026 del arancel (${money(range.reference)}). No es un precio oficial.`} data-testid={`arancel-range-${item.code}`}>{money(range.low)} – {money(range.high)}</span> : <span className="order-3 hidden sm:block"/>}
                <span className="order-2 flex items-center gap-1 sm:order-none">
                  <span className="text-[#6e6b7b]">$</span>
                  <Input type="text" inputMode="numeric" aria-label={`Precio de ${item.label}`} placeholder="Sin precio" value={value} disabled={!!saving[item.code]} data-testid={`arancel-price-${item.code}`}
                    onChange={event => setDrafts(previous => ({ ...previous, [item.code]: event.target.value }))}
                    onBlur={() => commit(item.code, item.label)}
                    onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
                    className="h-9 text-right"/>
                  {prices[item.code] !== undefined && drafts[item.code] === undefined && <span className="sr-only">{money(prices[item.code])}</span>}
                  {addButton(names[item.code] ?? item.label, item.code, prices[item.code], `arancel-add-${item.code}`)}
                  <button type="button" aria-label={`Cambiar nombre de ${names[item.code] ?? item.label}`} onClick={() => { setCodeDraft(names[item.code] ?? item.label); setRenamingCode(item.code); }} className="rounded p-2 text-[#534f61] hover:bg-[#f7f1eb]" data-testid={`arancel-rename-${item.code}`}><Pencil className="size-4"/></button>
                  <button type="button" aria-label={`Borrar ${names[item.code] ?? item.label}`} onClick={() => setCatalogHidden(item.code, names[item.code] ?? item.label, true)} className="rounded p-2 text-[#8c4a51] hover:bg-rose-50" data-testid={`arancel-delete-${item.code}`}><Trash2 className="size-4"/></button>
                </span>
              </li>;
            })}
          </ul>}
        </section>;
      })}
      {loaded && !loadError && visible.length === 0 && !customVisible.length && <p className="rounded-lg bg-[#fbf8f5] p-4 text-sm text-[#646072]">{onlyPriced && !searching ? "Aún no has fijado ningún precio." : "No hay prestaciones que coincidan con la búsqueda."}</p>}
    </div>
    {patient && patient.cart.length > 0 && <div className="sticky bottom-3 z-10 rounded-xl border border-[#594775] bg-white p-3 shadow-xl" data-testid="cart-bar">
      <p className="text-sm font-semibold text-[#37353e]">Para el presupuesto de {patient.name} ({patient.cart.length})</p>
      <ul className="mt-2 flex flex-wrap gap-2">
        {patient.cart.map(entry => <li key={entry.key} className="inline-flex max-w-full items-center gap-1 rounded-full bg-[#efe9e3] py-1 pl-3 pr-1 text-xs text-[#533f68]"><span className="truncate">{entry.label}{entry.amount ? ` · ${money(entry.amount)}` : " · sin precio"}</span><button type="button" aria-label={`Quitar ${entry.label}`} onClick={() => patient.onCartChange(patient.cart.filter(other => other.key !== entry.key))} className="rounded-full p-1 hover:bg-[#eae1d9]"><X className="size-3"/></button></li>)}
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="flex items-center gap-2 text-sm font-medium">Agregar a
          <select className="min-h-10 rounded-lg border border-[#dfd8d2] bg-white px-2 text-sm" value={target} onChange={event => setTarget(event.target.value)} data-testid="cart-target">
            <option value="new">Un presupuesto nuevo</option>
            {patient.budgets.map(budget => <option key={budget.id} value={String(budget.id)}>{budget.title || `Presupuesto ${budget.id}`}</option>)}
          </select>
        </label>
        <button type="button" onClick={() => { patient.onSend(patient.cart, target === "new" ? null : Number(target)); setTarget("new"); }} className="min-h-10 rounded-lg bg-[#594775] px-4 text-sm font-semibold text-white hover:bg-[#70568d]" data-testid="cart-send">Llevar al presupuesto</button>
        <button type="button" onClick={() => { if (window.confirm("¿Vaciar la selección?")) patient.onCartChange([]); }} className="min-h-10 rounded-lg border border-[#dfd8d2] px-3 text-sm font-semibold text-[#534f61] hover:bg-[#f7f1eb]">Vaciar</button>
      </div>
    </div>}
    {adjusting && <AdjustTariffsDialog prices={prices} customs={customs} labelOf={tariffLabel} onClose={() => setAdjusting(false)} onChanged={(state, applied) => {
      setPrices(state.prices); setCustoms(state.customs); setLastAdjustment(state.last);
      if (applied) { setAdjusting(false); setNotice(state.last ? `Listo: ${percentLabel(state.last.percent)} aplicado a ${state.last.changed === 1 ? "1 precio" : `${state.last.changed} precios`}.` : "Listo: precios reajustados."); }
    }}/>}
    {creating && <CreatePrestacionDialog onClose={() => setCreating(false)} onCreated={(items, created) => { setCustoms(items); setCreating(false); setCustomOpen(true); setNotice(created === 1 ? "Se creó 1 prestación. La encuentras en «Mis prestaciones»." : `Se crearon ${created} prestaciones. Las encuentras en «Mis prestaciones».`); }}/>}
  </div>;
}
