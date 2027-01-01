import assert from "node:assert/strict";

// Recorrido 2e84f8cd con una prestación inventada. Cada página recibe su propio
// arancel en memoria. Contar los POST aunque fueran a crear un duplicado.
const name="manage_clinic_operations", operation="tariff_custom_create";
const label="Prestación de ensayo", specialty="protesis-fija";
const prepare=price=>({action:"prepare",operation,fields:{specialty,items:[{name:label,price}]}});
const initial={text:"Crea la prestación de ensayo por 745 mil pesos",name,args:prepare(745000)};
const permission=r=>({action:"apply",reviewId:r.reviewId,confirmationId:r.confirmationId});
const returnedFields=r=>{
  assert.deepEqual(r.fields,prepare(745000).fields);
  return {...permission(r),action:"prepare",operation,fields:r.fields};
};

function simulatedTariff(){
  const items=[],methods=[];
  function route(method,body){
    methods.push(method);
    if(method==="GET")return {json:{items:[...items]}};
    if(method!=="POST"||!body.requireAll||body.items?.length!==1)return {status:400,json:{error:"Lote inesperado"}};
    const id=items.length+1;
    items.push({id,specialty:body.specialty,...body.items[0]});
    return {json:{created:1,skipped:0,ids:[id],items:[...items]}};
  }
  return {items,methods,route};
}

export function addTariffReplyChecks({jobs,check,talk,want}){
  for(const profile of ["PC","Android","iPhone"].filter(want))for(const mode of ["voz","chat"]){
    const add=(title,run)=>jobs.push(()=>check(`2e84f8cd ${mode} ${profile} · ${title}`,async()=>{
      const fixture=simulatedTariff();
      await run(async steps=>{
        const {results,errors}=await talk(mode,profile,steps,fixture.route);
        assert.deepEqual(errors,[]);
        const detail=JSON.stringify({results,methods:fixture.methods});
        assert.ok(results[0]?.needsVoiceConfirmation&&results[0]?.confirmationId&&results[0]?.reviewId,detail);
        assert.match(results[0].question,/Prestación de ensayo/);
        return {results,detail};
      },fixture);
    }));
    const saved=({items,methods},result,detail)=>{
      assert.ok(result?.verified===true&&result.created===1&&!result.needsVoiceConfirmation&&!result.question,detail);
      assert.deepEqual(items,[{id:1,specialty,name:label,price:745000}],detail);
      assert.deepEqual(methods.filter(m=>m!=="GET"),["POST"],detail);
      assert.ok(methods.lastIndexOf("GET")>methods.indexOf("POST"),detail);
    };
    for(const text of ["Autorizo.","Sí, autorizado","Perfecto, sí"])for(const repeat of [false,true]){
      add(`${text} · ${repeat?"prepare idéntico":"apply exacto"}`,async(run,fixture)=>{
        let original;
        const {results,detail}=await run([initial,
          {text,name,args:r=>{original=permission(r);return repeat?prepare(745000):original;}},
          // La repetición tardía con el mismo permiso no puede crear una segunda prestación.
          {text:"Sí",name,args:()=>original}
        ]);
        saved(fixture,results[1],detail);
      });
    }
    for(const canonical of [false,true]){
      add(`prepare con reviewId y ${canonical?"campos devueltos + confirmationId":"campos originales"}`,async(run,fixture)=>{
        // El profesional confirmó la misma propuesta. Niza puede reutilizar los datos normalizados
        // por el gestor (items) en vez de repetir la forma abreviada de la orden (name, price).
        const args={action:"prepare",operation,fields:{specialty,name:label,price:745000}};
        const {results,detail}=await run([{...initial,args},
          {text:"Sí, autorizado",name,args:canonical?returnedFields:r=>({...args,reviewId:r.reviewId})}
        ]);
        saved(fixture,results[1],detail);
      });
    }
    if(mode==="voz")for(const [text,approved] of [["Perfecto, sí",true],["No autorizo",false]]){
      add(`prepare con datos devueltos antes de transcribir «${text}»`,async(run,fixture)=>{
        const {results,detail}=await run([initial,{text,name,args:returnedFields,deferTranscript:true}]);
        if(approved)saved(fixture,results[1],detail);
        else assert.deepEqual(fixture.methods.filter(m=>m!=="GET"),[],detail);
      });
    }
    for(const text of ["No autorizo","Sí, pero cambia el precio a 650 mil","Muéstramelo en pantalla, por favor"]){
      add(`${text} · no autoriza el apply pendiente`,async(run,fixture)=>{
        const {results,detail}=await run([initial,{name,text,args:permission}]);
        assert.ok(!results[1]?.verified,detail);
        assert.deepEqual(fixture.methods.filter(m=>m!=="GET"),[],detail);
      });
    }
    add("valor indicado después de proponer el nombre y una confirmación",async(run,fixture)=>{
      const {results,detail}=await run([
        {text:"Crea la prestación de ensayo",name,args:prepare(null)},
        {text:"Sí, vale 745 mil pesos",name,args:r=>({action:"prepare",operation,reviewId:r.reviewId,fields:{price:745000}})},
        {text:"Autorizo",name,args:permission}
      ]);
      assert.ok(results[1]?.reviewId&&results[1].reviewId!==results[0].reviewId,detail);
      assert.ok(results[1]?.confirmationId&&results[1].confirmationId!==results[0].confirmationId,detail);
      saved(fixture,results[2],detail);
    });
  }
}
