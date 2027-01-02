// Entradas de control de niza-agenda-voz-29, niza-audio-incident y niza-operation-center.
// No contienen audio real, una ficha ni una orden para un servidor.
export const controlTone = () => Float32Array.from({length:1024},(_,i)=>.2*Math.sin(i*i*.001));
export const controlFrame = () => new Int16Array(3200).fill(400);
export const operationEvent = (overrides={}) => ({
  id:crypto.randomUUID(),flow:crypto.randomUUID(),at:Date.now(),build:0,platform:"android",mode:"hands",browser:"chrome",
  tool:"mark_teeth",result:"verified",signal:"none",ms:1190,requested:2,confirmed:2,checked:2,
  points:[{stage:"post_read",code:"ok",ms:600}],...overrides
});
