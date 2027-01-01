// El canal controla el ciclo de vida del lector. Una consulta nunca autoriza una escritura.
type Data=Record<string,unknown>;
export type StatusContext={turn:number;order:string;patient:unknown;visible:unknown;attempted:boolean};
export function createBudgetStatusReader(){
  return async function status(context:StatusContext,read:()=>Promise<Data>):Promise<Data>{
    const result=await read();
    if(result.ok!==true)return result;
    return {...result,guidance:"Solo lectura. No repitas esta consulta. Si te ordenaron guardar, llama save_budget_draft con el borrador identificado. Si hay varios, pregunta cuál. Solo confirma con recibo verificado."};
  };
}
