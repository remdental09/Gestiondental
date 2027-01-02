// Una aceptación de procesamiento (202), un HTML de acceso o la liberación
// de la reserva por sí sola no demuestran que el servidor cerró la sesión.
export async function confirmedLiveClose(response:Response):Promise<boolean>{
  if(response.status!==200)return false;
  try{
    const data:unknown=await response.json();
    return typeof data==="object"&&data!==null&&"closed" in data&&data.closed===true;
  }catch{return false;}
}

// Un único cuerpo para ambos intentos, aun si ya empezó otra conversación.
export async function requestLiveClose(sessionId: string, metrics: unknown, fetcher: typeof fetch = fetch) {
  const body = JSON.stringify({ action: "close", sessionId, metrics });
  for (let attempt = 0; ; attempt++) {
    try {
      const response = await fetcher("/api/live/guard", {
        method: "POST", credentials: "same-origin", keepalive: true,
        headers: { "Content-Type": "application/json" }, body,
        signal: AbortSignal.timeout(22000),
      });
      if (attempt || response.status < 500) return response;
    } catch (error) {
      if (attempt) throw error;
    }
    await new Promise(resolve => setTimeout(resolve, 350));
  }
}
