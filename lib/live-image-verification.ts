/** Comprueba la selección real del visor, no solo la orden de navegación. No afirma analizar el contenido. */
export async function verifyVoiceImage(kind:"patient"|"received",id:number,root:ParentNode=document,wait=(ms:number)=>new Promise<void>(resolve=>setTimeout(resolve,ms))):Promise<{shown:boolean;contentLoaded:boolean|null;message:string}> {
  const selector=kind==="patient"?'[data-testid="image-lienzo"] [data-voice-image-id]':'[data-testid="received-file-preview"][data-voice-image-id]';
  for(let i=0;i<30;i++){
    const node=Array.from(root.querySelectorAll(selector)).find(el=>el.getAttribute("data-voice-image-id")===String(id));
    if(node){
      const image=node.querySelector("img");
      if(!image)return {shown:true,contentLoaded:null,message:"El visor del archivo seleccionado está abierto; no puedo certificar la renderización del PDF ni interpretar su contenido."};
      if(image.complete&&image.naturalWidth>0)return {shown:true,contentLoaded:true,message:"La imagen seleccionada está abierta y cargada en el visor."};
      if(image.complete&&image.naturalWidth===0)return {shown:false,contentLoaded:false,message:"El visor seleccionó el archivo, pero la imagen no se pudo cargar."};
    }
    await wait(100);
  }
  return {shown:false,contentLoaded:false,message:"No pude comprobar que el archivo exacto esté abierto y cargado. Revisa la bandeja o la ficha; no afirmes que se mostró."};
}
