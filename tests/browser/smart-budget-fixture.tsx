import {useState} from "react";
import {createRoot} from "react-dom/client";
import {BudgetItemsEditor} from "@/components/budget-plan";
import {BudgetPaymentDialog,type ManualPaymentInput} from "@/components/budget-payment-dialog";
import {ArancelesPanel} from "@/components/aranceles";
import type {BudgetItem} from "@/lib/budget-plans";
import "@/app/globals.css";
function Fixture(){
  const [items,setItems]=useState<BudgetItem[]>([{label:"",amount:0,phase:"Fase 1",discountPercent:0}]);
  const [tab,setTab]=useState("budget");
  const [paymentOpen,setPaymentOpen]=useState(false);
  const [savedPayment,setSavedPayment]=useState<ManualPaymentInput|null>(null);
  return <main className="mx-auto max-w-5xl p-3">
    <h1>Presupuesto ficticio</h1>
    <nav className="flex flex-wrap gap-3"><button type="button" onClick={()=>setTab("budget")}>Editor de prueba</button><button type="button" onClick={()=>setTab("tariffs")}>Aranceles de prueba</button><button type="button" onClick={()=>setPaymentOpen(true)}>Pago de prueba</button></nav>
    {tab==="budget"?<BudgetItemsEditor items={items} onChange={setItems}/>:<ArancelesPanel/>}
    <BudgetPaymentDialog open={paymentOpen} budget={{id:901,patientId:77,title:"Tratamiento ficticio",items:[{label:"Implante de prueba",amount:200000,phase:"Fase 1",discountPercent:0}],status:"Aceptado",date:"13-12-2026",isAlternative:false,parentBudgetId:null}} paid={0} onOpenChange={setPaymentOpen} onSave={async payment=>{setSavedPayment(payment);}}/>
    <output data-testid="saved-payment" className="sr-only">{JSON.stringify(savedPayment)}</output>
    <output data-testid="items" className="sr-only">{JSON.stringify(items)}</output>
  </main>;
}
createRoot(document.getElementById("root")!).render(<Fixture/>);
