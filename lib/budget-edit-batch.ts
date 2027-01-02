import { MAX_BUDGET_ITEMS } from "./budget-pricing.ts";
import { assignedTariff, tariffClarification, type CatalogTariff } from "./budget-one-step.ts";
import { editVoiceBudget, rowProperties } from "./live-budget.ts";
import type { BudgetItem } from "./budget-plans.ts";
import type { ToothNumbering } from "./tooth-numbering.ts";

type Data=Record<string,unknown>;
const record=(x:unknown):x is Data=>!!x&&typeof x==="object"&&!Array.isArray(x);
const reject=(message:string,index?:number)=>({ok:false as const,changed:false,saved:false,needsClarification:true,index,message});

// Un solo borrador y una sola revisión. Los índices nunca se desplazan:
// agregar, quitar, guardar y enviar conservan sus rutas y autorizaciones.
export function applyBudgetEdits(source:{title:string;notes:string;items:BudgetItem[]},
    input:{changes?:unknown;title?:unknown;notes?:unknown;index?:unknown;row?:unknown;items?:unknown},
    catalogs:readonly CatalogTariff[],numbering?:ToothNumbering|null){
  const changes=input.changes;
  if(!Array.isArray(changes)||!changes.length||changes.length>MAX_BUDGET_ITEMS||input.index!==undefined||
    input.row!==undefined||input.items!==undefined)return reject("Indica los cambios juntos, con un índice por prestación.");
  let {title,notes,items}=source;
  if(input.title!==undefined){
    if(typeof input.title!=="string"||!input.title.trim()||input.title.trim().length>180)return reject("Revisa el título del plan.");
    title=input.title.trim();
  }
  if(input.notes!==undefined){
    if(typeof input.notes!=="string"||input.notes.trim().length>2000)return reject("Revisa las observaciones.");
    notes=input.notes.trim();
  }
  const seen=new Set<number>();
  let priceChanged=false;
  for(const entry of changes){
    if(!record(entry)||Object.keys(entry).some(k=>k!=="index"&&k!=="row")||typeof entry.index!=="number"||
       !Number.isSafeInteger(entry.index)||!source.items[entry.index]?.label.trim()||seen.has(entry.index))
      return reject("Revisa los índices y reúne los cambios de cada fila.");
    const {index,row}=entry;
    seen.add(index);
    if(!record(row)||!Object.keys(row).length||Object.keys(row).some(k=>!Object.hasOwn(rowProperties,k))||
       "teeth" in row&&"zone" in row)return reject("Revisa los campos de la prestación.",index);
    const select="label" in row||"tariffKey" in row;
    const tariff=select?assignedTariff(typeof row.label==="string"?row.label:"",catalogs,row.tariffKey):undefined;
    if(select&&(!tariff||"label" in row&&(typeof row.label!=="string"||!row.label.trim())))return reject(tariffClarification,index);
    const patch=tariff?{...row,tariffKey:tariff.key,billingUnit:tariff.unit}:row;
    const result=editVoiceBudget(title,items,{operation:"update",index,row:patch},tariff,numbering);
    if(!result.ok)return reject(result.message,index);
    items=result.items;
    priceChanged||="unitPrice" in row||"priceInput" in row;
  }
  return {ok:true as const,title,notes,items,priceChanged,count:seen.size};
}
