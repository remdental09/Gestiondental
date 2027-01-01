"use client";
import {useEffect,useState} from "react";
import {device,platforms} from "@/lib/niza-operations";
import {matrix} from "@/lib/niza-integral-matrix";
export default function Check(){
 const [report,setReport]=useState<Awaited<ReturnType<typeof matrix>>>();
 const [error,setError]=useState(false);
 useEffect(()=>{
   let active=true;
   matrix(device(navigator.userAgent,navigator.maxTouchPoints)).then(r=>{if(active)setReport(r)}).catch(()=>{if(active)setError(true)});
   return ()=>{active=false};
 },[]);
 return <main style={{maxWidth:580,margin:"6vh auto",padding:24,lineHeight:1.55,color:"#143b42",background:"white",borderRadius:18}}>
  <b style={{color:"#a3440e"}}>SPEAKDENT LAB · PR 1352</b>
  <h1 style={{fontSize:25,fontWeight:700}}>Prueba integral privada</h1>
  <p role="status">{error?"No se completaron los controles.":!report?"Ejecutando controles…":platforms[report.platform]+" · "+(report.cases-report.problems.length)+" de "+report.cases+" controles simulados superados."}</p>
  {!!report?.problems.length&&<p role="alert">{report.problems.join(", ")}</p>}
  <p>La prueba de micrófono se hace en SpeakDent con Niza. Usa solo la ficha ficticia del laboratorio y datos inventados.</p>
  <ol style={{listStyle:"decimal",paddingLeft:24,marginBlock:20}}>
   <li>Activa Niza y pide abrir la ficha de prueba.</li>
   <li>Dicta una evolución de prueba y revisa el texto antes de confirmar.</li>
   <li>Pide mostrar el odontograma y vuelve a la ficha.</li>
   <li>Prueba el periodontograma. En el teléfono debe dirigir Niza. En PC la guía local debe tomar el control.</li>
  </ol>
  <a href="/" style={{display:"block",textAlign:"center",background:"#11665c",color:"white",padding:14,borderRadius:10,fontWeight:700}}>Abrir SpeakDent LAB</a>
  <p style={{fontSize:14,marginTop:16}}>El laboratorio bloquea envíos, cobros externos y sincronización con agenda real.</p>
 </main>
}
