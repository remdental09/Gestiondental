import {useState} from "react";
import {createRoot} from "react-dom/client";
import {BudgetItemsEditor} from "@/components/budget-plan";
import {ArancelesPanel} from "@/components/aranceles";
import type {BudgetItem} from "@/lib/budget-plans";
import "@/app/globals.css";
function Fixture(){
  const [items,setItems]=useState<BudgetItem[]>([{label:"",amount:0,phase:"Fase 1",discountPercent:0}]);
  const [tab,setTab]=useState("budget");
  return <main className="mx-auto max-w-5xl p-3">
    <h1>Presupuesto ficticio</h1>
    <nav className="flex flex-wrap gap-3"><button type="button" onClick={()=>setTab("budget")}>Editor de prueba</button><button type="button" onClick={()=>setTab("tariffs")}>Aranceles de prueba</button></nav>
    {tab==="budget"?<BudgetItemsEditor items={items} onChange={setItems}/>:<ArancelesPanel/>}
    <output data-testid="items" className="sr-only">{JSON.stringify(items)}</output>
  </main>;
}
createRoot(document.getElementById("root")!).render(<Fixture/>);
