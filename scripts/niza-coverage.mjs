// Ejecutar con Node 22.13+ --experimental-strip-types y esbuild instalado.
import {build} from 'esbuild';
import {writeFileSync, readdirSync, readFileSync} from 'node:fs';
import ts from 'typescript';
import assert from 'node:assert/strict';
import {clinicCapabilities,clinicOperationsTool} from '../lib/live-clinic-operations.ts';
import {navAllowed,tabAllowed,apiDenied} from '../lib/role-policy.ts';
import {inEngine,NIZA_ENGINES} from '../lib/niza-engines.ts';

// tools/list no necesita una clínica. El entorno vacío impide consultar datos reales.
// Además del catálogo se cargan los grupos de nombres que el ejecutor del panel (components/gpt-live-panel.tsx) despacha:
// así se comprueba que ninguna herramienta declarada quede sin conexión real (voz y chat usan el mismo ejecutor).
const executorGroups={'lib/live-clinic-operations.ts':'clinicOperationsNames','lib/live-ui.ts':'liveUiNames','lib/live-computer.ts':'liveComputerNames',
 'lib/live-screen.ts':'liveScreenNames','lib/niza-manual.ts':'liveManualNames','lib/vademecum.ts':'liveVademecumNames','lib/live-document.ts':'liveDocumentNames',
 'lib/live-local-print.ts':'localPrintNames','lib/live-chart.ts':'liveChartNames','lib/live-patient-intake.ts':'livePatientNames','lib/live-specialists.ts':'liveSpecialistNames',
 'lib/niza-file-tools.ts':'nizaFileNames','lib/live-record-management.ts':'recordManagementNames','lib/live-budget.ts':'liveBudgetNames',
 'lib/live-budget-delivery.ts':'liveBudgetDeliveryNames','lib/live-reminders.ts':'liveReminderNames','lib/live-admin.ts':'liveAdminNames','lib/live-team.ts':'liveTeamNames',
 'lib/live-view.ts':'liveViewNames','lib/live-navigation.ts':'liveNavigationNames'};
const entry="export { clinicalFunctions, liveNames } from './lib/live-clinical.ts';\n"+Object.entries(executorGroups).map(([file,name])=>"export { "+name+" } from './"+file+"';").join('\n');
const result=await build({stdin:{contents:entry,resolveDir:process.cwd(),loader:'ts'},alias:{'@':'.'},bundle:true,platform:'node',format:'esm',write:false,logLevel:'error',
 plugins:[{name:'sin-recursos',setup(b){
  b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'test'}));
  b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const env = {}'}));
 }}]});
const loaded=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
const catalog=await loaded.clinicalFunctions('fixture',{vademecum:true});
const names=new Set(catalog.map(t=>t.name));
assert.equal(names.size,catalog.length);
// Toda función MCP habilitada para Niza debe aparecer en tools/list; si no, se filtraría en silencio.
for(const name of loaded.liveNames)assert.ok(names.has(name),'liveNames sin herramienta MCP: '+name);
const panelSource=readFileSync('components/gpt-live-panel.tsx','utf8');
const panelConstants={prepare_appointment_whatsapp:'APPOINTMENT_WHATSAPP',send_appointment_email:'APPOINTMENT_EMAIL'};
/** Grupo del ejecutor que atiende la función: un grupo importado, una rama propia del panel o la ruta /api/live/action. */
function executorOf(name){
 for(const group of Object.values(executorGroups))if(loaded[group].has(name))return group;
 if(new RegExp('item\\.name ?=== ?"'+name+'"|"'+name+'"').test(panelSource))return 'rama propia del panel';
 if(panelConstants[name]&&panelSource.includes('item.name==='+panelConstants[name]))return 'rama propia del panel';
 if(loaded.liveNames.has(name))return '/api/live/action';
 return null;
}
const disconnected=[...names].filter(name=>!executorOf(name));
assert.deepEqual(disconnected,[],'Herramientas declaradas sin ejecutor: '+disconnected.join(', '));
for(const group of Object.values(executorGroups))for(const name of loaded[group])assert.ok(names.has(name),group+' atiende '+name+' pero no está en el catálogo');
const voiceOnly=new Set(['voice_volume','show_microphone']);
const {sections,patientTabs}=clinicCapabilities();
const mapped=new Set([...sections,...patientTabs].flatMap(entry=>entry.operations||[]));
for(const op of clinicOperationsTool.parameters.properties.operation.enum)assert.ok(mapped.has(op),op);
const lines=['# Cobertura operativa de Niza','',
 'El catálogo con vademécum habilitado contiene '+names.size+' herramientas de negocio e interfaz. Voz agrega select_engine al activar motores. El chat excluye voice_volume y show_microphone. Los permisos se aplican en la cuenta, las rutas y los manejadores. El registro por sí solo no acredita ejecución.',
 '', '## Accesos por pantalla','',
 'Cada sección admite open_section y cada pestaña de ficha admite open_patient_record dentro del rol. Las columnas recogen el mapa de descubrimiento. Las áreas administrativas usan manage_clinic_operations y sus validaciones.',
 '', '| Vista | Herramientas | Operaciones o áreas |','|---|---|---|'];
for(const group of [sections,patientTabs])for(const s of group){
 assert.ok(s.tools?.length,s.screen);
 for(const tool of s.tools)assert.ok(names.has(tool),tool);
 lines.push('| '+(group===sections?'Menú':'Ficha')+' · '+s.screen+' | '+s.tools.join(', ')+' | '+(s.operations?.join(', ')||'—')+' |');
}
const roles=['titular','admin','dentista','recepcion','asistente'];
lines.push('','## Visibilidad según el rol','',
 'La tabla aplica las reglas de navegación de la interfaz. Una vista visible no concede permiso de escritura. La primera fila comprueba acceso a las rutas de voz y chat. Cada acción también está sujeta a la sesión y las comprobaciones de su módulo.','','| Destino | '+roles.join(' | ')+' |','|---|---|---|---|---|---|');
function row(title,allowed){lines.push('| '+title+' | '+roles.map(role=>allowed(role)?'Sí':'No').join(' | ')+' |')}
row('Voz y chat',role=>['/api/live/session','/api/live/action','/api/niza/chat'].every(path=>!apiDenied(role,'POST',path)));
for(const {screen} of sections)row('Menú · '+screen,role=>navAllowed(role,screen));
for(const {screen} of patientTabs)row('Ficha · '+screen,role=>tabAllowed(role,screen));
lines.push('','## Sin ficha abierta (Inicio, Agenda, Pacientes y demás secciones)','',
 'Con un paciente identificado se pueden consultar siete especialidades y listar registros de especialidad, pagos y cuotas desde cualquier sección sin ficha abierta (antes solo desde Inicio). En implantes, imágenes y mediciones periodontales existentes se conserva la confirmación asociada a la clínica, paciente y versión. Las preparaciones que solo existen dentro de la ficha (revisor de evoluciones, anamnesis, visor de imágenes, visita clínica) abren esa ficha como soporte aunque no se pidiera verla, salvo que haya un formulario en edición. Una escritura o confirmación nunca abre otra ficha para ejecutarse. Una ficha abierta distinta no se sustituye de forma implícita.');
lines.push('','## Esquemas de sesión','',
 'Se indican los parámetros de primer nivel. El asterisco marca los obligatorios. Los parámetros anidados y sus restricciones se consultan en clinicalFunctions. Las opciones pueden variar por cuenta.',
 '', 'La columna Ejecutor indica qué código real atiende la llamada; el script falla si alguna queda sin conexión. Voz y chat comparten el mismo ejecutor, permisos y confirmaciones; el chat solo omite las dos funciones de audio.',
 '', '| Función | Motores | Ejecutor | Voz | Chat | Parámetros | Acciones declaradas |','|---|---|---|---|---|---|---|');
for(const {name,parameters:p} of catalog.sort((a,b)=>a.name.localeCompare(b.name))){
 const props=p.properties||{};
 const engines=NIZA_ENGINES.filter(e=>inEngine(name,e));
 const options=['action','operation','mode','destination'].flatMap(k=>props[k]?.enum||[]);
 lines.push('| `'+name+'` | '+(engines.length===3?'todos':engines.join(', '))+' | '+executorOf(name)+' | Sí | '+(voiceOnly.has(name)?'No (audio)':'Sí')+' | '+Object.keys(props).map(k=>k+(p.required?.includes(k)?'∗':'')).join(', ')+' | '+options.join(', ')+' |');
}
lines.push('','## Controles de interfaz','',
 'Conteo estático de etiquetas JSX por archivo. Incluye variantes condicionales y componentes reutilizados. Un control repetido por fila se cuenta una vez. La última columna señala controles sin texto hijo ni etiqueta explícita en el mismo nodo para revisión en navegador. Pueden tener una etiqueta externa. La interacción genérica depende de la visibilidad, el formulario activo y las protecciones de la aplicación.',
 '', '| Archivo | Botones | Campos | Listas | Sin texto ni etiqueta local |','|---|---:|---:|---:|---:|');
for(const path of ['app/page.tsx',...readdirSync('components',{recursive:true}).filter(n=>n.endsWith('.tsx')).sort().map(n=>'components/'+n)]){
 const source=ts.createSourceFile(path,readFileSync(path,'utf8'),ts.ScriptTarget.Latest,true);
 const counts=[0,0,0,0];
 function visit(node){
  if(ts.isJsxOpeningElement(node)||ts.isJsxSelfClosingElement(node)){
   const tag=node.tagName.getText(source).toLowerCase();
   const idx=['button','checkbox','switch','tabsTrigger'.toLowerCase()].includes(tag)?0:['input','textarea'].includes(tag)?1:['select','combobox'].includes(tag)?2:-1;
   if(idx>=0){
    counts[idx]++;
    if(!node.attributes.properties.some(a=>a.name && ['aria-label','aria-labelledby','title','placeholder'].includes(a.name.getText(source))) &&
       !(ts.isJsxElement(node.parent)&&node.parent.children.some(c=>ts.isJsxText(c)&&c.text.trim())))counts[3]++;
   }
  }
  ts.forEachChild(node,visit);
 }
 visit(source);
 if(counts.some(Boolean))lines.push('| '+path+' | '+counts.join(' | ')+' |');
}
lines.push('','## Verificación y límites','',
 'La prueba de navegador monta Home y el panel React en Chromium. Los turnos escritos usan el chat. La voz usa eventos de transcripción y herramientas simulados. Se interceptan todas las solicitudes. Se prueban la lectura de anamnesis sin navegar, la preparación sin ventanas, la corrección de precio y la separación de fichas en ambos tamaños. En móvil se muestra el borrador por petición. En escritorio se comprueban guardado único, relectura y correo con confirmación. Desde Inicio se consulta periodoncia de otra ficha y se corrige una medición tras confirmar. En ficha se comprueba un examen nuevo. Los formularios repetidos se prueban con HTML de prueba. NIZA_MODULES=1 activa el recorrido de navegación con servicios simulados. La navegación no valida cada acción del módulo.',
 '', 'Siguen pendientes la voz acústica, la selección de llamadas por el modelo real, los permisos de cada cuenta en producción, la entrega externa y el recorrido interactivo de cada control. WhatsApp prepara el mensaje. El dispositivo debe autorizar los archivos e impresoras. Los módulos que necesitan una ficha visible pueden pedir al profesional que la abra.',
 '', 'Para regenerar, ejecutar `node --experimental-strip-types scripts/niza-coverage.mjs`. Para navegador, compilar primero y ejecutar `node scripts/test-niza-browser.mjs` con esbuild, playwright-core y CHROMIUM configurado.');
writeFileSync('docs/NIZA_COVERAGE.md',lines.join('\n')+'\n');
