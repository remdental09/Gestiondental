/* eslint-disable @next/next/no-img-element -- Son vistas previas en memoria, aún sin guardar. */
import { RECOGNITION_EDGE, judgeCapture, judgeRadiograph, type Recognition, type Verdict } from "@/lib/radiograph-recognition";
import { decideUpload, imageTraits, type Decision, type Traits } from "@/lib/image-rules";
import type { ImageTooth, PatientImageView } from "@/lib/patient-image-view";
import { fitWithin } from "@/lib/image-compress";
import { formatFdi } from "@/app/clinical-data";

export const VERIFY_STORAGE_KEY = "speakdent.verificar-radiografia";

/** Copia reducida en JPEG: es lo único que sale hacia la IA. Las características (proporción y color) se calculan aquí y no salen. */
async function reducedCopy(file: File): Promise<{ blob: Blob; traits: Traits }> {
  const bitmap = await createImageBitmap(file);
  try {
    const { width, height } = fitWithin(bitmap.width, bitmap.height, RECOGNITION_EDGE);
    const canvas = Object.assign(document.createElement("canvas"), { width, height });
    const context = canvas.getContext("2d", { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0, width, height);
    const traits = imageTraits(context.getImageData(0, 0, width, height), bitmap.width, bitmap.height);
    const blob = await new Promise<Blob>((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(new Error("sin copia")), "image/jpeg", 0.8));
    return { blob, traits };
  } finally { bitmap.close(); }
}

/** Nunca lanza: si algo falla, no hay resultado y la imagen no se pierde. */
async function recognize(file: File): Promise<{ result: Recognition | null; notice: string; traits: Traits | null }> {
  let traits: Traits | null = null;
  try {
    const data = new FormData();
    const copy = await reducedCopy(file);
    traits = copy.traits;
    data.set("image", copy.blob, "copia.jpg");
    const response = await fetch("/api/images/tipo", { method: "POST", body: data, signal: AbortSignal.timeout(25_000) });
    const answer = await response.json() as { result?: Recognition; notice?: string; error?: string };
    if (!response.ok || !answer.result) return { result: null, notice: answer.notice || answer.error || "No se pudo verificar con IA.", traits };
    return { result: answer.result, notice: "", traits };
  } catch { return { result: null, notice: "No se pudo verificar con IA.", traits }; }
}

export async function verifyRadiograph(file: File, requested: string | null): Promise<Verdict> {
  const { result, notice } = await recognize(file);
  return result ? judgeRadiograph(requested, result) : { state: "sin-verificar", message: notice };
}

/** Modo automático: la IA propone el tipo y las reglas simples lo contrastan; con duda, pregunta. */
export async function identifyImage(file: File): Promise<Decision> {
  const { result, traits } = await recognize(file);
  return decideUpload(result, traits);
}

/** Para lo marcado como «Captura CBCT» que no era una ventana de Blue Sky: avisa si en realidad es una radiografía 2D. */
export async function verifyCapture(file: File): Promise<Verdict> {
  const { result, notice } = await recognize(file);
  return result ? judgeCapture(result) : { state: "sin-verificar", message: notice };
}

export type RadiographHold = { id: number; file: File; url: string; tooth: ImageTooth | null; note: string; requested: string | null; /** Vista marcada como captura CBCT cuando la imagen se subió así; null si se subió como radiografía. */ from?: PatientImageView; /** Modo automático con duda: el profesional elige cómo guardarla. */ ask?: boolean; verdict: Extract<Verdict, { state: "no-coincide" }> };

const button = "inline-flex min-h-11 items-center rounded-xl border border-[#c9c4da] bg-white px-4 text-sm font-semibold text-[#473a6d] disabled:opacity-60";

/** Lo que no coincide queda aquí, sin guardar, hasta que el profesional decida. */
export function RadiographReview({ item, busy, onKeep, onRelabel, onCbct, onDiscard }: { item: RadiographHold; busy: boolean; onKeep: () => void; onRelabel: () => void; onCbct: () => void; onDiscard: () => void }) {
  const { found } = item.verdict;
  return <div role="alert" className="space-y-2 rounded-xl border border-amber-300 bg-amber-50 p-3 text-amber-900" data-testid="radiograph-review">
    <p className="text-sm font-semibold">{item.ask ? "Elige cómo guardarla" : "Revisa antes de guardar"}: {item.verdict.message}</p>
    <img src={item.url} alt="Imagen sin guardar" className="max-h-64 w-full rounded-lg bg-[#1f1b30] object-contain"/>
    <div className="flex flex-wrap gap-2">
      {found !== "otra" && <button type="button" className={button} disabled={busy} onClick={onRelabel} data-testid="radiograph-relabel">Guardar como {found === "tomografia" ? "captura CBCT" : found.label}</button>}
      {item.ask && found !== "tomografia" && <button type="button" className={button} disabled={busy} onClick={onCbct} data-testid="radiograph-cbct">Guardar como captura CBCT</button>}
      <button type="button" className={button} disabled={busy} onClick={onKeep} data-testid="radiograph-keep">Guardar como {item.ask ? "radiografía" : item.from ? "captura CBCT" : item.requested ?? "Radiografía"}</button>
      <button type="button" className={button} disabled={busy} onClick={onDiscard}>Descartar</button>
    </div>
    <p className="text-xs">{item.tooth === null ? "Imagen general" : `Pieza FDI ${formatFdi(item.tooth)}`}. La IA puede equivocarse: decides tú. Si cambias de pestaña o de paciente, se descarta.</p>
  </div>;
}
