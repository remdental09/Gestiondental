import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {serveGuides} from "../app/niza-guides-store.ts";

const first="a".repeat(64),second="b".repeat(64);
const steps=[{from:"Inicio",dialog:"",control:"Nuevo presupuesto",expect:"Ventana de presupuesto abierta"}];
const other=[{from:"Inicio",dialog:"",control:"Agenda",expect:"Agenda"}];
const approve=(revision="",values=steps)=>({revision,op:"approve",steps:values});

class Bucket {
  items=new Map();
  puts=0;
  async get(key){
    const item=this.items.get(key);
    if(!item)return null;
    return {etag:item.etag,size:Buffer.byteLength(item.body),json:async()=>JSON.parse(item.body)};
  }
  async put(key,body,{onlyIf,httpMetadata}){
    assert.match(key,/^private\/niza-guides\/v1\/[a-f0-9]{64}\.json$/);
    assert.equal(httpMetadata.cacheControl,"private, no-store");
    const prev=this.items.get(key);
    if(onlyIf.etagDoesNotMatch==="*" ? prev : !prev||prev.etag!==onlyIf.etagMatches)return null;
    const etag=String(++this.puts);
    this.items.set(key,{etag,body});
    return {etag};
  }
}

async function call(bucket,change,status=200,scope=first){
  const request=new Request("https://test.invalid/api/live/guides",change===undefined?{}:{
    method:"POST",body:JSON.stringify({scope,...change}),headers:{"Content-Type":"application/json; charset=utf-8"},
  });
  const res=await serveGuides(request,bucket,scope);
  assert.equal(res.status,status);
  assert.equal(res.headers.get("cache-control"),"private, no-store");
  const data=await res.json();
  if(status===200){
    assert.equal(data.scope,scope);
    assert.equal(typeof data.revision,"string");
    assert.ok(Array.isArray(data.guides));
  }else assert.deepEqual(Object.keys(data),["error"]);
  return data;
}

test("Aprobación persistente, identidad canónica y control independiente por guía y por espacio",async()=>{
  const bucket=new Bucket();
  assert.deepEqual(await call(bucket),{scope:first,revision:"",guides:[]});
  const before=Date.now();
  const one=await call(bucket,approve());
  const id=createHash("sha256").update(JSON.stringify(steps)).digest("hex");
  assert.ok(one.guides[0].approvedAt>=before&&one.guides[0].approvedAt<=Date.now());
  assert.deepEqual(one.guides,[{id,enabled:true,approvedAt:one.guides[0].approvedAt,steps}]);
  assert.deepEqual(await call(bucket),one);
  const reversed=[Object.fromEntries(Object.entries(steps[0]).reverse())];
  assert.deepEqual(await call(bucket,approve(one.revision,reversed)),one);
  assert.equal(bucket.puts,1);
  assert.deepEqual((await call(bucket,undefined,200,second)).guides,[]);
  const separate=await call(bucket,approve("",other),200,second);
  const two=await call(bucket,approve(one.revision,other));
  assert.deepEqual(two.guides[0],one.guides[0]);
  assert.deepEqual(two.guides[1].steps,other);
  const off=await call(bucket,{revision:two.revision,op:"disable",id});
  assert.deepEqual(off.guides,[{...one.guides[0],enabled:false},two.guides[1]]);
  const on=await call(bucket,{revision:off.revision,op:"enable",id});
  assert.deepEqual(on.guides,two.guides);
  assert.notEqual(on.revision,two.revision);
  await call(bucket,{revision:two.revision,op:"remove",id},409);
  const next=await call(bucket,{revision:on.revision,op:"remove",id});
  assert.deepEqual(next.guides,[two.guides[1]]);
  assert.deepEqual(await call(bucket),next);
  await call(bucket,{revision:next.revision,op:"enable",id},404);
  assert.deepEqual(await call(bucket,undefined,200,second),separate);
  assert.equal(bucket.items.size,2);
  assert.ok(![...bucket.items.values()].some(v=>v.body.includes(id)));
});

test("Un escritor concurrente no puede sobrescribir la creación ni la actualización de otra guía",async()=>{
  const bucket=new Bucket();
  // Pausar el primer put justo antes de la comparación atómica del ETag.
  const original=bucket.put.bind(bucket);
  const overlap=async(change,winner)=>{
    let saved;
    bucket.put=async(...args)=>{
      bucket.put=original;
      saved=await call(bucket,winner);
      return original(...args);
    };
    await call(bucket,change,409);
    assert.deepEqual(await call(bucket),saved);
    return saved;
  };
  const one=await overlap(approve("",other),approve());
  const off=await overlap(approve(one.revision,other),{revision:one.revision,op:"disable",id:one.guides[0].id});
  assert.equal(off.guides[0].enabled,false);
  const on=await call(bucket,approve(off.revision));
  assert.equal(on.guides.length,1);
  assert.equal(on.guides[0].id,one.guides[0].id);
  assert.equal(on.guides[0].enabled,true);
});

test("Rechazar campos libres, validaciones ambiguas, cuerpos grandes y ámbitos ajenos antes de persistir",async()=>{
  const bucket=new Bucket();
  for(const bad of [
    {...approve(),approvedAt:1},{...approve(),revision:1},approve("",[]),approve("",[...steps,...steps]),
    approve("",[{...steps[0],ref:"e1"}]),approve("",[{...steps[0],control:"Guardar"}]),
    approve("",[{...steps[0],expect:"Texto libre"}]),{revision:"",op:"remove",id:[first]},
    {revision:"",op:"remove",id:first,steps},{revision:"",op:"edit",id:first},
  ])await call(bucket,bad,400);
  await call(bucket,{...approve(),scope:second},403);
  await call(bucket,{...approve(),extra:"x".repeat(33000)},413);
  assert.equal(bucket.puts,0);
});

test("Un acuse del depósito sin relectura válida no confirma la aprobación ni reemplaza datos dañados",async()=>{
  const bucket=new Bucket();
  const put=bucket.put.bind(bucket);
  bucket.put=async(...args)=>{
    const ack=await put(...args);
    const item=bucket.items.get(args[0]);
    const data=JSON.parse(item.body);
    data.guides[0].enabled=false;
    item.body=JSON.stringify(data);
    return ack;
  };
  await call(bucket,approve(),503);
  const item=[...bucket.items.values()][0];
  item.body="{}";
  await call(bucket,undefined,503);
  await call(bucket,approve(),503);
  assert.equal(bucket.puts,1);
});
