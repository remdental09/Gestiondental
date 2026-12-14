import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {createServer} from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/postcss";
const modulePath=process.env.BUDGET_PLAYWRIGHT_MODULE;
const {chromium}=modulePath?await import(pathToFileURL(modulePath).href):await import("playwright");
const server=await createServer({configFile:false,plugins:[react()],css:{postcss:{plugins:[tailwindcss()]}},resolve:{alias:{"@":process.cwd()}},server:{host:"127.0.0.1",port:5179,strictPort:true}});
const origin="http://127.0.0.1:5179";
const out=resolve("artifacts/smart-budget-browser");
let browser;
try{
  await server.listen();await mkdir(out,{recursive:true});browser=await chromium.launch();
  for(const [name,width,height,mobile] of [["desktop",1280,850,false],["mobile",390,844,true]]){
    const context=await browser.newContext({viewport:{width,height},isMobile:mobile,hasTouch:mobile});
    const page=await context.newPage();page.setDefaultTimeout(20000);
    const errors=[];page.on("pageerror",e=>errors.push(e.message));
    let partialReceipt=false;
    const preferences={"catalog:5001005":{favorite:true,unit:"pieza"}};
    const customs=[{id:42,name:"Corona ficticia de prueba",price:120000,specialty:"protesis-fija"}];
    await page.route("**/*",async route=>{
      const url=new URL(route.request().url());
      if(url.origin!==origin)return route.abort();
      if(url.pathname==="/api/aranceles/custom")return route.fulfill({json:{items:customs}});
      if(url.pathname==="/api/aranceles"){
        if(route.request().method()==="POST"){
          const {tariffKey,...patch}=route.request().postDataJSON();
          preferences[tariffKey]={favorite:false,unit:null,...preferences[tariffKey],...patch};
          return route.fulfill({json:{tariffKey,preference:preferences[tariffKey]}});
        }
        return route.fulfill({json:{prices:{"5001005":25000},hidden:[],names:{},preferences}});
      }
      if(url.pathname==="/api/payment-receipts"){
        if(route.request().postData()?.includes("failed.pdf"))return route.fulfill({status:422,json:{error:"No se pudo leer el nuevo comprobante."}});
        if(partialReceipt)return route.fulfill({json:{requestId:"voucher-"+"b".repeat(64),draftId:100,amount:50000,method:"transferencia",date:null,provider:"Banco ficticio",operation:"TEST456",possibleDuplicate:false,reviewRequired:true}});
        return route.fulfill({json:{requestId:"voucher-"+"a".repeat(64),draftId:99,amount:50000,method:"debito",date:"2026-01-01",provider:"Transbank",operation:"TEST123",possibleDuplicate:true}});
      }
      if(url.pathname==="/api/presupuesto/protocolos")return route.fulfill({json:{items:[]}});
      if(url.pathname.startsWith("/api/"))return route.fulfill({status:403,json:{error:"No corresponde al fixture"}});
      return route.continue();
    });
    const rows=async()=>JSON.parse(await page.getByTestId("items").textContent());
    await page.goto(origin+"/tests/browser/smart-budget.html");
    const search=page.getByRole("combobox",{name:/Prestación/}).first();
    await page.getByRole("combobox").first().fill("Corona ficticia");
    await page.getByRole("button",{name:/Corona ficticia de prueba/}).click();
    assert.equal((await rows())[0].amount,120000);
    assert.equal((await rows())[0].customTariffId,42);
    await page.getByLabel("Cantidad",{exact:true}).fill("1,5");
    await page.getByLabel("Precio unitario CLP",{exact:true}).fill("100.000,50");
    await page.getByLabel("Precio unitario CLP",{exact:true}).blur();
    assert.equal((await rows())[0].amount,150001);
    await page.getByRole("button",{name:"Monto fijo",exact:true}).click();
    await page.getByLabel("Descuento CLP",{exact:true}).fill("1.000");
    await page.getByLabel("Descuento CLP",{exact:true}).blur();
    assert.equal((await rows())[0].discountAmount,1000);
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"sin scroll lateral");
    await page.screenshot({path:resolve(out,name+"-editor.png"),fullPage:true});
    if(await page.getByRole("button",{name:/Protocolos y plantillas/}).count()){
      await page.getByRole("button",{name:/Protocolos y plantillas/}).click();
      await page.getByRole("button",{name:"Implantología unitaria",exact:true}).click();
      await page.getByRole("button",{name:"Agregar al presupuesto",exact:true}).click();
      assert.equal((await rows()).length,5);
      assert.equal((await rows())[0].customTariffId,42);
      assert.ok((await rows()).slice(1).every(row=>row.amount===0&&!row.teeth&&!row.doneOn));
      await page.screenshot({path:resolve(out,name+"-protocolos.png"),fullPage:true});
    }
    await page.getByRole("button",{name:"Aranceles de prueba",exact:true}).click();
    await page.getByTestId("aranceles-search").fill("Corona ficticia");
    const favorite=page.getByRole("button",{name:"Favorito: Corona ficticia de prueba",exact:true}).first();
    await favorite.click();
    await page.waitForFunction(()=>Array.from(document.querySelectorAll("button")).some(b=>b.getAttribute("aria-label")==="Favorito: Corona ficticia de prueba"&&b.getAttribute("aria-pressed")==="true"));
    await page.getByRole("checkbox",{name:"Solo favoritos"}).check();
    await page.getByRole("combobox",{name:"Unidad de cobro: Corona ficticia de prueba"}).first().selectOption("arcada");
    await page.waitForFunction(()=>Array.from(document.querySelectorAll("select")).some(s=>s.getAttribute("aria-label")==="Unidad de cobro: Corona ficticia de prueba"&&s.value==="arcada"));
    assert.equal(preferences["custom:42"].unit,"arcada");
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),"arancel sin scroll lateral");
    await page.screenshot({path:resolve(out,name+"-arancel.png"),fullPage:true});
    await page.getByRole("button",{name:"Pago de prueba",exact:true}).click();
    const dialog=page.getByRole("dialog");
    await dialog.locator('input[type="file"]').last().setInputFiles({name:"voucher.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4\n%synthetic test fixture")});
    await dialog.getByText("Comprobante leído.",{exact:false}).waitFor();
    assert.equal(await dialog.getByLabel("Monto del pago (CLP)").inputValue(),"50000");
    assert.equal(await page.getByTestId("saved-payment").textContent(),"null");
    await dialog.locator('input[type="file"]').last().setInputFiles({name:"failed.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4")});
    await dialog.getByText("No se pudo leer el nuevo comprobante.",{exact:true}).waitFor();
    assert.equal(await dialog.getByLabel("Monto del pago (CLP)").inputValue(),"");
    assert.equal(await dialog.getByRole("button",{name:"Confirmar y registrar"}).isDisabled(),true);
    await dialog.locator('input[type="file"]').last().setInputFiles({name:"voucher.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4")});
    await dialog.getByText("Comprobante leído.",{exact:false}).waitFor();
    assert.equal(await dialog.getByRole("button",{name:"Confirmar y registrar"}).isDisabled(),true);
    // Paste a real PNG from a synthetic clipboard event, not a file picker.
    const pasteImage=async()=>page.evaluate(async()=>{
      const canvas=document.createElement("canvas");canvas.width=120;canvas.height=80;
      const ctx=canvas.getContext("2d");ctx.fillStyle="white";ctx.fillRect(0,0,120,80);ctx.fillStyle="black";ctx.fillText("LAB $50000",10,30);
      const blob=await new Promise(resolve=>canvas.toBlob(resolve,"image/png"));
      const data=new DataTransfer();data.items.add(new File([blob],"captura.png",{type:"image/png"}));
      const target=document.querySelector('[role="dialog"] input[type="number"]');
      return !target.dispatchEvent(new ClipboardEvent("paste",{clipboardData:data,bubbles:true,cancelable:true}));
    });
    const pasteRequest=page.waitForRequest(req=>req.url().endsWith("/api/payment-receipts")&&req.method()==="POST");
    assert.equal(await pasteImage(),true);
    assert.ok((await pasteRequest).postData().includes("captura-comprobante.png"));
    await dialog.getByText("Comprobante leído.",{exact:false}).waitFor();
    assert.equal(await dialog.getByLabel("Monto del pago (CLP)").inputValue(),"50000");
    assert.equal(await page.getByTestId("saved-payment").textContent(),"null");
    assert.equal(await dialog.getByRole("button",{name:"Confirmar y registrar"}).isDisabled(),true);
    // A permission-denied browser must offer a real native paste target and preserve the existing receipt.
    await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{read:()=>Promise.reject(new DOMException("Denied","NotAllowedError"))}}));
    await dialog.getByRole("button",{name:"Pegar captura",exact:true}).click();
    await dialog.getByLabel("Pegar imagen del comprobante").waitFor();
    assert.equal(await dialog.getByLabel("Monto del pago (CLP)").inputValue(),"50000");
    const textNotIntercepted=await page.evaluate(()=>{const d=new DataTransfer();d.setData("text/plain","texto");return document.querySelector('[role="dialog"] input[maxlength="240"]').dispatchEvent(new ClipboardEvent("paste",{clipboardData:d,bubbles:true,cancelable:true}));});
    assert.equal(textNotIntercepted,true);
    // A clipboard read granted from the button also follows the same scanner.
    await page.evaluate(()=>Object.defineProperty(navigator,"clipboard",{configurable:true,value:{read:async()=>{const c=document.createElement("canvas");c.width=80;c.height=80;const b=await new Promise(resolve=>c.toBlob(resolve,"image/png"));return [{types:["image/png"],getType:async()=>b}];}}}));
    const buttonRequest=page.waitForRequest(req=>req.url().endsWith("/api/payment-receipts")&&req.method()==="POST");
    await dialog.getByRole("button",{name:"Pegar captura",exact:true}).click();
    assert.ok((await buttonRequest).postData().includes("captura-comprobante.png"));
    await dialog.getByText("Comprobante leído.",{exact:false}).waitFor();
    assert.equal(await dialog.getByRole("button",{name:"Confirmar y registrar"}).isDisabled(),true);
    assert.equal(await page.getByTestId("saved-payment").textContent(),"null");
    // Partial transfer keeps the image, leaves only the missing date editable, requires both confirmations.
    partialReceipt=true;
    await dialog.getByRole("button",{name:"Pegar captura",exact:true}).click();
    await dialog.getByText("Comprobante recibido.",{exact:false}).waitFor();
    assert.equal(await dialog.getByLabel("Monto del pago (CLP)").inputValue(),"50000");
    assert.equal(await dialog.getByLabel("Fecha del pago").inputValue(),"");
    await dialog.getByLabel("Fecha del pago").fill("2026-01-01");
    assert.equal(await dialog.getByRole("button",{name:"Confirmar y registrar"}).isDisabled(),true);
    await dialog.getByRole("checkbox",{name:/Verifiqué que el pago/}).check();
    assert.equal(await dialog.getByRole("button",{name:"Confirmar y registrar"}).isDisabled(),true);
    await dialog.getByRole("checkbox",{name:/Revisé la cartola/}).check();
    assert.equal(await dialog.getByRole("button",{name:"Confirmar y registrar"}).isDisabled(),false);
    assert.equal(await page.getByTestId("saved-payment").textContent(),"null");
    partialReceipt=false;
    await dialog.locator('input[type="file"]').last().setInputFiles({name:"voucher.pdf",mimeType:"application/pdf",buffer:Buffer.from("%PDF-1.4")});
    await dialog.getByText("Comprobante leído.",{exact:false}).waitFor();
    await dialog.getByRole("checkbox",{name:/Ya existe un abono/}).check();
    await dialog.getByRole("button",{name:"Confirmar y registrar"}).click();
    await page.waitForFunction(()=>document.querySelector('[data-testid="saved-payment"]')?.textContent!=="null");
    const payment=JSON.parse(await page.getByTestId("saved-payment").textContent());
    assert.equal(payment.amount,50000);assert.equal(payment.budgetId,901);assert.equal(payment.receiptDraftId,99);assert.equal(payment.receiptDuplicateAcknowledged,true);
    assert.deepEqual(errors,[]);
    console.log(name+": selección, decimales, descuento, favoritos, unidades y ancho correctos");
    await context.close();
  }
}finally{await browser?.close();await server.close();}
