// Prueba de la bandeja real con pilotaje explícito y sin ningún correo, credencial o API de producción.
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const require = createRequire(import.meta.url);
const { chromium } = require('playwright-core');
const { build } = createRequire(require.resolve('vite/package.json'))('esbuild');
const postcss = createRequire(require.resolve('@tailwindcss/postcss'))('postcss');
const tailwind = require('@tailwindcss/postcss');
const { outputFiles: [bundle] } = await build({
  stdin: { contents: `
    import { ReceivedImagingSection } from './components/received-imaging';
    import { createRoot } from 'react-dom/client';
    const mode = location.pathname.includes('medico') ? 'medico' : 'imagen';
    createRoot(document.querySelector('#app')).render(<ReceivedImagingSection mode={mode} gmailPilot={location.search === '?piloto'} patients={[]} onSaved={()=>{throw Error('No debe guardar')}} onOpenPatient={()=>{throw Error('No debe abrir ficha')}} onInboxChanged={()=>{}}/>);
  `, loader:'tsx',resolveDir:process.cwd()},
  write:false,bundle:true,jsx:'automatic',define:{'process.env.NODE_ENV':'"production"'},
  plugins:[{name:'wasm',setup(b){b.onResolve({filter:/wasm\?url$/},()=>({path:'test',namespace:'wasm'}));b.onLoad({filter:/.*/,namespace:'wasm'},()=>({contents:'export default ""'}));}}]
});
const {css}=await postcss([tailwind({base:process.cwd()})]).process(readFileSync('app/globals.css','utf8'),{from:'app/globals.css'});
const browser=await chromium.launch({executablePath:process.env.CHROMIUM||'/usr/bin/chromium',args:['--no-sandbox']});
try {
  for (const [name,width,height] of [['PC',1280,900],['Android',390,844],['iPhone',375,812]]) {
    const mobile = name !== 'PC';
    const userAgent = name === 'Android' ? 'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131 Mobile Safari/537.36' : 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1';
    const page=await browser.newPage({viewport:{width,height},...(mobile?{userAgent,isMobile:true,hasTouch:true}:{})});
    const errors=[], forbidden=[];
    page.on('pageerror',e=>errors.push(e.message));
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if (url.origin==='http://localhost' && /^\/(imagen|medico)$/.test(url.pathname) && req.method()==='GET') return route.fulfill({contentType:'text/html',body:'<meta name="viewport" content="width=device-width,initial-scale=1"><main id="app"></main>'});
      if (url.origin==='http://localhost' && ['/api/inbox','/api/inbox/remitentes'].includes(url.pathname) && req.method()==='GET') return route.fulfill({json:{items:[],senders:[]}});
      if (url.origin==='http://localhost' && url.pathname==='/favicon.ico') return route.fulfill({status:404,body:''});
      forbidden.push(req.method()+' '+url.pathname); return route.abort();
    });
    for (const mode of ['imagen','medico']) {
      // La app normal no muestra el piloto; la prueba activa el prop de manera explícita.
      await page.goto('http://localhost/'+mode);
      await page.addScriptTag({content:bundle.text});
      await page.getByTestId(mode==='imagen'?'received-imaging':'received-medical').waitFor();
      assert.equal(await page.getByTestId('gmail-report-pilot').count(),0);
      await page.goto('http://localhost/'+mode+'?piloto');
      await page.addStyleTag({content:css});
      await page.addScriptTag({content:bundle.text});
      await page.getByRole('button',{name:'Conectar correo (piloto)'}).click();
      await page.getByTestId('gmail-report-consent-preview').waitFor();
      await page.getByRole('button',{name:'Probar con correos de demostración'}).click();
      await page.getByText('2 informes detectados para revisar.').waitFor();
      assert.equal(await page.getByText('Imagenología: 1. Exámenes y pases: 1. Tipo pendiente: 0.').isVisible(),true);
      assert.equal(await page.getByText('3 mensajes descartados. 1 enlace sin adjunto pendiente.').isVisible(),true);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),true);
      if(process.env.PREVIEW_DIR&&mode==='imagen') await page.screenshot({path:process.env.PREVIEW_DIR+'/gmail-piloto-'+name+'.png',fullPage:true});
    }
    assert.deepEqual(errors,[]);
    assert.deepEqual(forbidden,[]);
    console.log('OK',name,'ambas bandejas; sin peticiones nuevas, escrituras ni correo real');
    await page.close();
  }
} finally { await browser.close(); }
