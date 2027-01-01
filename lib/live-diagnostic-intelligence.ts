import {diagnosticGroups,summarizeDiagnosticSamples,type DiagnosticRow,type DiagnosticSample,type DiagnosticGroup} from "./live-diagnostics.ts";

/** Inferencia determinista y auditable. Nunca ejecuta una recomendación ni consume IA. */
export type DiagnosticFinding={
 id:string;priority:"critical"|"high"|"medium"|"info";certainty:"observed"|"hypothesis"|"pending";
 title:string;evidence:string;cause:string;recommendation:string;
};
const rules:Record<string,{title:string;cause:string;recommendation:string}>={
 db:{title:"Lectura de base de datos fallida",cause:"Conectividad, binding D1 o tiempo de espera; no demuestra pérdida de datos.",recommendation:"Revisar binding, estado y registros de D1; repetir solo la lectura SELECT 1."},
 r2:{title:"Almacenamiento sin respuesta",cause:"Binding R2, conectividad o tiempo de espera.",recommendation:"Revisar binding y acceso a R2; repetir HEAD sin descargar archivos."},
 orchestrator:{title:"Prueba de coordinación fallida",cause:"La cola sintética no terminó en el orden esperado o excedió el tiempo.",recommendation:"Revisar serialización y vigencia de sesión con pruebas ficticias; no repetir escrituras."},
 catalog:{title:"Catálogo de herramientas no accesible",cause:"El registro interno de herramientas no respondió; podría afectar varios motores.",recommendation:"Revisar RPC interno, versión publicada y tiempo de respuesta. Volver a consultar el catálogo."},
 pharma_catalog:{title:"Catálogo farmacológico incompleto",cause:"Configuración o registro de herramientas; no demuestra fallo de una receta.",recommendation:"Verificar NIZA_VADEMECUM y herramientas de consulta; reproducir con datos ficticios."},
 pharmacology_validation_events:{title:"Esquema de revisión farmacológica no comprobado",cause:"Tabla ausente, columnas incompatibles o lectura de metadatos fallida.",recommendation:"Revisar migración y esquema en staging; no aprobar referencias automáticamente."},
 pharmacology_regimens:{title:"Esquema de pautas no comprobado",cause:"Versión de tabla o lectura de metadatos.",recommendation:"Comprobar registro de una pauta ficticia en staging; no cambiar pautas reales."},
 prescription_review_receipts:{title:"Esquema de comprobantes no comprobado",cause:"Posible problema de esquema o D1.",recommendation:"Revisar atomicidad y esquema en staging antes de emitir recetas; no reintentar una emisión sin verificar su estado."},
 live:{title:"Configuración de voz incompleta",cause:"La prueba local detectó ausencia de la configuración esperada.",recommendation:"Verificar configuración de GPT Live en el Worker, sin copiar claves ni abrir sesiones automáticamente."}
};
const actions:Record<DiagnosticGroup,string>={
 dictation:"Reproducir con un paciente ficticio; contrastar revisión, confirmación y comprobante de guardado.",
 chart:"Comparar una marca ficticia con la relectura del odontograma, pieza y superficie.",
 periodontal:"Contrastar el examen ficticio y su identificador con la relectura periodontal.",
 agenda:"Verificar una cita ficticia en ficha, agenda general y Google Calendar antes de volver a escribir.",
 images:"Comprobar ID, autorización y carga del original ficticio; no deducir interpretación radiológica.",
 records:"Comprobar identificación, filtros, paginación y lectura de una ficha ficticia.",
 specialists:"Probar cada herramienta especializada con datos ficticios y revisar su resultado estructurado.",
 navigation:"Comprobar destino y estado real de pantalla con una ficha ficticia.",
 budget:"Contrastar orden de guardado, lectura, revisión y recibo del folio con un presupuesto ficticio."
};
const labels:Record<DiagnosticGroup,string>={dictation:"Dictado",chart:"Odontograma",periodontal:"Periodonto",agenda:"Agenda",images:"Imagenología",records:"Fichas",specialists:"Motores especializados",navigation:"Navegación",budget:"Presupuestos"};
const priorities={critical:0,high:1,medium:2,info:3};
export function intelligentDiagnostics(rows:DiagnosticRow[],samples:DiagnosticSample[]):DiagnosticFinding[]{
 const out:DiagnosticFinding[]=[];
 const map=new Map(rows.map(r=>[r.id,r.status]));
 for(const [id,rule] of Object.entries(rules)){
   if(map.get(id)==="error")out.push({id:"probe-"+id,priority:id==="db"||id==="orchestrator"?"critical":"high",certainty:"observed",title:rule.title,evidence:"La comprobación interna devolvió fallo; el motivo subyacente no está confirmado.",cause:rule.cause,recommendation:rule.recommendation});
 }
 for(const group of Object.keys(diagnosticGroups) as DiagnosticGroup[]){
   if(map.get(group)==="error")out.push({id:"catalog-"+group,priority:"high",certainty:"observed",title:labels[group]+": herramientas faltantes",evidence:"El catálogo consultado no contiene todas las funciones esperadas de este grupo.",cause:"Posible desajuste de registro, versión o configuración del motor.",recommendation:"Comparar el catálogo con las herramientas registradas en la versión publicada; "+actions[group]});
 }
 const upstream=["db","catalog","orchestrator"].filter(id=>map.get(id)==="error");
 for(const s of summarizeDiagnosticSamples(samples)){
   const label=labels[s.group];
   if(s.conflicts)out.push({id:"conflict-"+s.group,priority:"critical",certainty:"observed",title:label+": resultados contradictorios",evidence:s.conflicts+" respuestas incompatibles observadas en "+s.count+" acciones de la pestaña.",cause:"El contrato de resultado o verificación puede ser incoherente; no permite saber si hubo escritura.",recommendation:"No repetir ni revertir automáticamente. "+actions[s.group]});
   if(s.partial||s.unverified)out.push({id:"verification-"+s.group,priority:s.partial?"high":"medium",certainty:"observed",title:label+": resultado incompleto o sin verificar",evidence:s.partial+" parciales y "+s.unverified+" sin verificar de "+s.count+" acciones.",cause:"Falta confirmación estructurada del resultado; no demuestra fallo ni éxito de guardado.",recommendation:"Comprobar el resultado existente antes de intentar otra operación. "+actions[s.group]});
   if(s.failures)out.push({id:"failure-"+s.group,priority:s.failures>=3?"high":"medium",certainty:"hypothesis",title:label+": fallos observados",evidence:s.failures+" fallos de "+s.count+" acciones; las métricas no contienen la causa exacta.",cause:upstream.length?"Coincide con una comprobación fallida de infraestructura compartida. Es una hipótesis, no una relación causal demostrada.":map.get(s.group)==="error"?"Coincide con herramientas faltantes en el catálogo; podría haber un desajuste de registro.":"Posible fallo de ejecución, validación o comunicación del motor; faltan datos para aislarlo.",recommendation:(upstream.length?"Revisar primero las comprobaciones compartidas fallidas. ":"")+actions[s.group]});
   const measured=samples.filter(x=>x.group===s.group&&x.outcome!=="waiting");
   const slow=measured.filter(x=>x.ms>=10000).length;
   if(measured.length>=3&&slow>=3)out.push({id:"latency-"+s.group,priority:"medium",certainty:"hypothesis",title:label+": latencia repetida",evidence:slow+" de "+measured.length+" ejecuciones no pendientes de confirmación duraron al menos 10 segundos.",cause:"Posible lentitud del motor, red o backend; no incluye espera en cola ni tiempo de razonamiento.",recommendation:"Medir por separado la red, el procesamiento y la respuesta en una prueba ficticia. Umbral exploratorio de 10 s, no SLA."});
 }
 for(const id of ["pharma_reference_guard","pharma_review_guard","pharma_transfer_guard","pharma_issuance_guard"])if(map.get(id)==="error")out.push({id:"probe-"+id,priority:"critical",certainty:"observed",title:"Farmacología: barrera sintética fallida",evidence:"La prueba local de una barrera no superó su comprobación.",cause:"Posible regresión del contrato de seguridad; no acredita un daño clínico.",recommendation:"Revisar pruebas y detener el uso de la función afectada hasta verificarla en staging."});
 if(map.get("pharma_clinical_validation")==="warning")out.push({id:"pending-pharma",priority:"info",certainty:"pending",title:"Farmacología: validación clínica pendiente",evidence:"El diagnóstico no coteja fuentes clínicas ni emite recetas.",cause:"La disponibilidad técnica no confirma la adecuación de pautas.",recommendation:"Completar revisión clínica y pruebas integrales en un entorno ficticio."});
 if(map.get("live")==="warning")out.push({id:"pending-live",priority:"info",certainty:"pending",title:"Voz aún sin validar",evidence:"La clave está configurada; no se abrió una sesión de voz.",cause:"Disponibilidad real desconocida.",recommendation:"Iniciar una conversación de prueba manual y comprobar una operación de lectura."});
 if(map.get("calendar")==="untested")out.push({id:"pending-calendar",priority:"info",certainty:"pending",title:"Sincronización aún sin validar",evidence:"No se ejecutó una prueba de sincronización de cita.",cause:"No hay evidencia suficiente para atribuir un fallo a Google Calendar.",recommendation:"Verificar manualmente una cita ficticia en las tres vistas."});
 return out.sort((a,b)=>priorities[a.priority]-priorities[b.priority]||a.id.localeCompare(b.id));
}
