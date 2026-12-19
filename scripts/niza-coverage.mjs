// Ejecutar con Node 22.13+ --experimental-strip-types y esbuild instalado.
import {build} from 'esbuild';
import {writeFileSync, readdirSync, readFileSync} from 'node:fs';
import ts from 'typescript';
import assert from 'node:assert/strict';
import {nizaAccessMap} from '../lib/niza-access-map.ts';
import {inEngine,NIZA_ENGINES} from '../lib/niza-engines.ts';

// tools/list no necesita una clínica. El entorno vacío impide consultar datos reales.
const result=await build({entryPoints:['lib/live-clinical.ts'],bundle:true,platform:'node',format:'esm',write:false,
 plugins:[{name:'sin-recursos',setup(b){
  b.onResolve({filter:/^cloudflare:workers$/},()=>({path:'env',namespace:'test'}));
  b.onLoad({filter:/.*/,namespace:'test'},()=>({contents:'export const env = {}'}));
 }}]});
const {clinicalFunctions}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'));
const catalog=await clinicalFunctions('fixture',{vademecum:true});
const names=new Set(catalog.map(t=>t.name));
assert.equal(names.size,catalog.length);
const {sections,patientTabs}=nizaAccessMap();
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
lines.push('','## Esquemas de sesión','',
 'Se indican los parámetros de primer nivel. El asterisco marca los obligatorios. Los parámetros anidados y sus restricciones se consultan en clinicalFunctions. Las opciones pueden variar por cuenta.',
 '', '| Función | Motores | Parámetros | Acciones declaradas |','|---|---|---|---|');
for(const {name,parameters:p} of catalog.sort((a,b)=>a.name.localeCompare(b.name))){
 const props=p.properties||{};
 const engines=NIZA_ENGINES.filter(e=>inEngine(name,e));
 const options=['action','operation','mode','destination'].flatMap(k=>props[k]?.enum||[]);
 lines.push('| `'+name+'` | '+(engines.length===3?'todos':engines.join(', '))+' | '+Object.keys(props).map(k=>k+(p.required?.includes(k)?'∗':'')).join(', ')+' | '+options.join(', ')+' |');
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
 'La prueba de navegador monta Home y el panel React en Chromium. Los turnos escritos usan el chat. La voz usa eventos de transcripción y herramientas simulados. Se interceptan todas las solicitudes. Se prueban la lectura de anamnesis sin navegar, la preparación sin ventanas, la corrección de precio y la separación de fichas en ambos tamaños. En móvil se muestra el borrador por petición. En escritorio se comprueban guardado único, relectura y correo con confirmación. Los formularios repetidos se prueban con HTML de prueba.',
 '', 'Siguen pendientes la voz acústica, la selección de llamadas por el modelo real, los permisos de cada cuenta en producción, la entrega externa y el recorrido interactivo de cada control. WhatsApp prepara el mensaje. El dispositivo debe autorizar los archivos e impresoras. Los módulos que necesitan una ficha visible pueden pedir al profesional que la abra.',
 '', 'Para regenerar, ejecutar `node --experimental-strip-types scripts/niza-coverage.mjs`. Para navegador, compilar primero y ejecutar `node scripts/test-niza-browser.mjs` con esbuild, playwright-core y CHROMIUM configurado.');
writeFileSync('docs/NIZA_COVERAGE.md',lines.join('\n')+'\n');
