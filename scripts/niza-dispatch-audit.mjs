// Inventario reproducible, sin enviar órdenes ni leer historias clínicas.
import {tools} from "../lib/niza-operations.ts";
import {dispatchPlan} from "../lib/niza-dispatch.ts";
import {writeFileSync} from "node:fs";
const types={effect:"Acción",draft:"Borrador",read:"Consulta",navigation:"Interfaz",observation:"Diagnóstico"};
const boolean=v=>v?"Sí":"—";
const rows=Object.keys(tools).sort().map(name=>{
  const {policy,requiresRecords,queueRead,resumeNeedsOrder,awaitBackup}=dispatchPlan(name,{});
  return [name,types[policy.kind],boolean(requiresRecords),boolean(queueRead),boolean(resumeNeedsOrder),boolean(awaitBackup),policy.reservation,boolean(policy.retryRead)];
});
const output=[
  "# Coordinación de Niza por operación",
  "",
  "Generado con `node --experimental-strip-types scripts/niza-dispatch-audit.mjs`.",
  "",
  "Cada fila usa argumentos vacíos. La política se vuelve a calcular con los argumentos de la llamada. Una consulta con paciente explícito puede prescindir de la pantalla. Una lista que puede convertirse en guardado espera la escritura anterior. La selección de motor se coordina aparte.",
  "",
  "«Carga» indica dependencia de la carga inicial de fichas. «Lectura» indica que puede pasar la barrera de escritura de una sesión anterior. «Orden» exige una nueva orden al retomar una llamada. «Respaldo» indica espera condicional de audio vinculado, también aplicable ante confirmación pendiente o RUT. «Reserva» distingue protección de sesión y comprobante propio de presupuesto. Solo se reintentan lecturas autorizadas.",
  "",
  "| Operación | Tipo | Carga | Lectura | Orden | Respaldo | Reserva | Reintento |",
  "|---|---|---|---|---|---|---|---|",
  ...rows.map(row=>"| "+row.join(" | ")+" |"),""
].join("\n");
writeFileSync(new URL("../docs/NIZA-DESPACHO.md",import.meta.url),output);
