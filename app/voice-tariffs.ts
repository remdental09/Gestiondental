import { personalTariffsOnly, loadHidden, loadNames, loadPrices, loadTariffPreferences } from "@/app/aranceles-db";
import { listCustom } from "@/app/custom-prestaciones-db";
import { catalogTariffKey, customTariffKey, effectiveTariffUnit } from "@/lib/arancel-smart";
import { PRESTACIONES, prestacionLabel } from "@/lib/prestaciones-catalog";
import type { CatalogTariff } from "@/lib/budget-one-step";

/** Arancel personal completo (catálogo con sus nombres y valores, más prestaciones propias), sin las ocultas. */
export async function loadVoiceTariffs(owner: string, includeHidden=false) {
  const [personalOnly, preferences, customs] = await Promise.all([personalTariffsOnly(owner), loadTariffPreferences(owner), listCustom(owner)]);
  const own: CatalogTariff[] = customs.map(item => {
    const key = customTariffKey(item.id);
    return { key, label: item.name, price: item.price, unit: effectiveTariffUnit(item.name, preferences[key]), favorite: !!preferences[key]?.favorite, group: item.specialty, original: item.name };
  });
  if (personalOnly) return { tariffs: own, preferences, personalOnly };
  const [prices, hidden, names] = await Promise.all([loadPrices(owner), loadHidden(owner), loadNames(owner)]);
  const catalog: (CatalogTariff & {hidden?:boolean})[] = PRESTACIONES.filter(item => includeHidden || !hidden.includes(item.code)).map(item => {
    const key = catalogTariffKey(item.code), label = names[item.code] ?? prestacionLabel(item.name);
    return { key, label, ...(includeHidden && hidden.includes(item.code)?{hidden:true}:{}), price: prices[item.code] ?? null, unit: effectiveTariffUnit(label, preferences[key]), favorite: !!preferences[key]?.favorite, group: item.group, original: item.name };
  });
  return { tariffs: [...catalog, ...own], preferences, personalOnly };
}
