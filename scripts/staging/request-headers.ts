import {AsyncLocalStorage} from "node:async_hooks";
// Solo para la configuración wrangler.staging.jsonc. Nunca es parte de worker.ts.
const context=new AsyncLocalStorage<Headers>();
export function withStagingHeaders<T>(value:Headers,run:()=>Promise<T>):Promise<T>{return context.run(new Headers(value),run);}
export async function headers(){return context.getStore()??new Headers();}
