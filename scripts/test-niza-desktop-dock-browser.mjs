// Reproduce el problema de imagenología en la página real, con servicios interceptados y sin fichas ni credenciales de producción.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const postcss = createRequire(require.resolve('@tailwindcss/postcss'))('postcss');
const tailwind = require('@tailwindcss/postcss');
const { outputFiles: [bundle] } = await build({ stdin: { contents: `
  import Home from './app/page'; import {createRoot} from 'react-dom/client';
  createRoot(document.querySelector('#app')).render(<Home/>);`, loader: 'tsx', resolveDir: process.cwd() },
  write:false,bundle:true,jsx:'automatic',define:{'process.env':'{}','process.env.NODE_ENV':'"production"',__BUILD_TIME__:'"2026-12-29T12:00:00Z"'},
  plugins:[{name:'wasm',setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:'test',namespace:'wasm'}));b.onLoad({filter:/.*/,namespace:'wasm'},()=>({contents:'export default ""'}));}}] });
const { css } = await postcss([tailwind({base:process.cwd()})]).process(readFileSync('app/globals.css','utf8'),{from:'app/globals.css'});
const browser = await chromium.launch({ executablePath:process.env.CHROMIUM || '/usr/bin/chromium',args:['--no-sandbox','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'] });
const profiles = [{name:'PC 1600',width:1600,height:900},{name:'PC 1280',width:1280,height:800},{name:'PC 1024',width:1024,height:768},{name:'Android',width:390,height:844,userAgent:'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36'},{name:'iPhone',width:390,height:844,userAgent:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1'}];
try {
 for (const profile of profiles) {
  const page=await browser.newPage({ viewport:{width:profile.width,height:profile.height},...(profile.userAgent?{userAgent:profile.userAgent,isMobile:true,hasTouch:true}:{}) });
  const errors=[];page.on('pageerror',e=>{errors.push(e.message);console.error(e.stack)});page.setDefaultTimeout(15000);
  let sessionStarts=0;
  const clinical={viewer:{registered:true,email:'prueba@example.test',name:'Prueba visual',spaceRole:'titular',budgetCreationScope:'a'.repeat(64)},patients:[{id:1,name:'Ficha de prueba visual',phone:'',rut:'',birthDate:'',history:'',reason:'',allergies:'',status:''}],trash:[],notes:[],appointments:[],clinicalImages:[],periodontalExams:{},toothStatuses:{},budgets:[],payments:[]};
  const items=Array.from({length:16},(_,i)=>({id:i+1,name:`archivo-${i+1}.pdf`,contentType:'application/pdf',size:1000,subject:'Prueba de interfaz',receivedOn:'2026-12-29',readStatus:'leido',docKind:'informe',patientName:'Ficha de prueba visual',center:'Centro de prueba',radiologist:'',reportDate:'2026-12-29',examDate:'',exam:'Archivo de prueba'}));
  await page.route('**/*',async route=>{
   const url=new URL(route.request().url());
   if(url.pathname==='/')return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1"><div id="app"></div>'});
   if(url.pathname==='/api/clinical')return route.fulfill({json:clinical});
   if(url.pathname==='/api/inbox')return route.fulfill({json:{items}});
   if(url.pathname==='/api/equipo')return route.fulfill({json:{entry:'personal',profileComplete:true,hasClinics:false,supportOnly:false,link:null,space:{name:'Prueba visual',role:'titular',roleLabel:'Titular',inClinic:false,manage:true},spaces:[],invitations:[],team:{titular:'',members:[]}}});
   if(url.pathname==='/api/live/session')sessionStarts++;
   if(url.pathname==='/api/live/usage')return route.fulfill({json:{appEstimate:{sessions:0,seconds:0,amountUsd:0}}});
   return route.fulfill({status:404,json:{error:"Servicio no simulado"}});
  });
  await page.goto('http://localhost/');await page.addStyleTag({content:css});await page.addScriptTag({content:bundle.text});
  if(profile.userAgent){
   await page.getByTestId('niza-launcher-skip').click();
   await page.getByTestId('niza-phone-hands-free').waitFor();
   assert.equal(await page.getByTestId('niza-desktop-expand').count(),0);
   assert.equal(sessionStarts,0);
  }else{
   const trigger=page.getByTestId('niza-desktop-expand'),menu=page.getByTestId('niza-desktop-options');
   await trigger.waitFor();assert.equal(await trigger.getAttribute('aria-expanded'),'false');assert.equal(await menu.isVisible(),false);
   assert.equal(await trigger.evaluate(el=>!!el.closest('header')),false);
   const anchor=await trigger.boundingBox(),help=await page.getByTestId('help-open').boundingBox();
   assert.ok(anchor.y>profile.height-115 && anchor.x+anchor.width>=profile.width-20,'abajo a la derecha');
   assert.ok(anchor.y+anchor.height<=help.y,'sin tapar Ayuda');
   await page.getByRole('button',{name:/Imagenología recibida/}).first().click();
   const inbox=page.getByTestId('received-imaging');await inbox.waitFor();
   const action=inbox.getByRole('button',{name:'Abrir la ficha del paciente'}).last();
   await action.scrollIntoViewIfNeeded();
   assert.equal(await action.evaluate(el=>{const b=el.getBoundingClientRect();return el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));}),true,'el acceso no tapa la columna de acciones');
   if(process.env.PREVIEW_DIR&&profile.name==='PC 1600') await page.screenshot({path:process.env.PREVIEW_DIR+'/Niza-abajo-sin-modo-silencioso.png'});
   await trigger.click();assert.equal(await menu.isVisible(),true);
   // El foco restaurado por otro diálogo no equivale a un clic fuera.
   await page.getByTestId('help-open').focus();
   assert.equal(await menu.isVisible(),true,'la restauración automática del foco no pliega el acceso');
   assert.ok((await menu.boundingBox()).y+(await menu.boundingBox()).height<=anchor.y,'menú hacia arriba');
   if(process.env.PREVIEW_DIR&&profile.name==='PC 1600') await page.screenshot({path:process.env.PREVIEW_DIR+'/Niza-menu-sin-modo-silencioso.png'});
   for(const id of ['niza-zoom','gpt-live-floating-start','niza-mode-toggle','niza-wake-toggle','niza-wake-phrase-toggle'])assert.equal(await menu.getByTestId(id).isVisible(),true,id);
   assert.equal(await menu.getByRole('button',{name:'Escribir a Niza'}).isVisible(),true);
   assert.equal(await page.getByTestId('gpt-live-desktop-task').count(),0,'piloto silencioso no visible ni activable');
   await menu.getByTestId('niza-wake-toggle').click();
   await page.waitForFunction(()=>document.querySelector('[data-testid="niza-wake-toggle"]')?.getAttribute('aria-pressed')==='true');
   await page.keyboard.press('Escape');assert.equal(await menu.isVisible(),false);assert.equal(await trigger.evaluate(el=>el===document.activeElement),true);
   await trigger.click();assert.equal(await menu.getByTestId('niza-wake-toggle').getAttribute('aria-pressed'),'true','minimizar no desarma la escucha');
   await menu.getByTestId('niza-wake-toggle').click();
   // El clic en una fila visible fuera del menú lo cierra y abre la ficha en el mismo clic.
   const allActions=inbox.getByRole('button',{name:'Abrir la ficha del paciente'});
   const visibleIndex=await allActions.evaluateAll(els=>els.findIndex(el=>{const b=el.getBoundingClientRect();return b.width>0&&b.height>0&&el.contains(document.elementFromPoint(b.x+b.width/2,b.y+b.height/2));}));
   assert.ok(visibleIndex>=0,'hay acciones libres incluso con el menú desplegado');
   await allActions.nth(visibleIndex).click();assert.equal(await menu.isVisible(),false);await page.getByTestId('patient-tabs').waitFor();
   assert.equal(sessionStarts,0);
   assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true,'sin scroll horizontal');
  }
  assert.deepEqual(errors,[]);console.log('OK',profile.name,'acceso compacto, acciones accesibles y sin llamadas de voz');await page.close();
 }
}finally{await browser.close();}
