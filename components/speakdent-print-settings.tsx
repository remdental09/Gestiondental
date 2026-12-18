"use client";
import {useState} from "react";
import {pairLocalPrint,clearLocalPrint,listLocalPrinters,budgetPrinterChoice,setBudgetPrinterChoice,type LocalPrinter} from "@/lib/live-local-print";
export function SpeakDentPrintSettings(){
 const [choice,setChoice]=useState(()=>budgetPrinterChoice());
 const [key,setKey]=useState(""),[message,setMessage]=useState(""),[printers,setPrinters]=useState<LocalPrinter[]>([]),[busy,setBusy]=useState(false);
 async function connect(pair:boolean){setBusy(true);setMessage("");try{const list=pair?await pairLocalPrint(key):await listLocalPrinters();setPrinters(list);setKey("");setMessage("SpeakDent Print conectado en esta pestaña.");}catch(e){setPrinters([]);setMessage(e instanceof Error?e.message:"No se pudo conectar.");}finally{setBusy(false);}}
 return <section className="space-y-3 rounded-xl border border-[#ece4dd] bg-white p-5" data-testid="speakdent-print-settings" data-live-human-only>
 <h3 className="font-semibold">SpeakDent Print · impresoras locales (Windows)</h3>
 <p className="text-sm">Abre el módulo local en este computador y pega su clave de sesión. Si el navegador solicita acceso al dispositivo local, autorízalo. No compartas la clave.</p>
 <input type="password" autoComplete="off" value={key} onChange={e=>setKey(e.target.value)} aria-label="Clave de emparejamiento SpeakDent Print" className="w-full rounded-md border p-2" />
 <div className="flex flex-wrap gap-2"><button type="button" disabled={busy||!key.trim()} onClick={()=>void connect(true)} className="rounded-lg border px-3 py-2">Emparejar</button><button type="button" disabled={busy} onClick={()=>void connect(false)} className="rounded-lg border px-3 py-2">Ver impresoras</button><button type="button" disabled={busy} onClick={()=>{clearLocalPrint();setPrinters([]);setMessage("Desconectado de esta pestaña.");}} className="rounded-lg border px-3 py-2">Desconectar</button></div>
 {printers.length>0&&<label className="block text-sm">Impresora para presupuestos
 <select className="mt-1 w-full rounded-md border p-2" value={choice} onChange={e=>{setChoice(e.target.value);setBudgetPrinterChoice(e.target.value);}}>
 <option value="">Predeterminada de Windows</option>{printers.map(p=><option key={p.name} value={p.name}>{p.name}</option>)}
 </select></label>}
 <p role="status" className="text-sm">{message}</p>{printers.length>0&&<ul className="text-sm">{printers.map(p=><li key={p.name}>{p.name}{p.default?" (predeterminada)":""}</li>)}</ul>}
 </section>;
}
