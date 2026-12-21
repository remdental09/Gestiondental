import { pickByName, voiceBoxChoice } from "./agenda-voice-pick.ts";

type Box = { id: number; name: string; enabled: boolean };
type Pro = { id: number; name: string; active: boolean; isOwner: boolean; email: string; defaultBoxId: number | null };

/** Selección compartida por voz y chat. Una elección expresa siempre prevalece. */
export function bookingBoxChoice<T extends Box>(
  boxes: readonly T[], professionals: readonly Pro[],
  input: { box?: unknown; professional?: unknown },
  identity: { email?: string; isOwner?: boolean },
) {
  const active = professionals.filter(p => p.active);
  const spokenPro = typeof input.professional === "string" ? input.professional.trim() : "";
  const picked = spokenPro ? pickByName(active, spokenPro) : null;
  if (picked && !picked.item) return {
    ok: false as const,
    response: { created: false, needsProfessionalSelection: true, options: picked.options,
      nextQuestion: "¿Con qué profesional agendo? " + picked.options.join(", ") + "." },
  };
  const email = (identity.email ?? "").trim().toLowerCase();
  const current = picked?.item ?? (email ? active.find(p => p.email.toLowerCase() === email) : undefined)
    ?? (identity.isOwner ? active.find(p => p.isOwner) : undefined);
  if (!current) return {
    ok: false as const,
    response: { created: false, needsProfessionalSelection: true, options: active.map(p => p.name),
      nextQuestion: active.length ? "¿Con qué profesional agendo? " + active.map(p => p.name).join(", ") + "." : "No hay profesionales activos configurados." },
  };
  const explicit = typeof input.box === "string" && input.box.trim();
  const preferred = boxes.find(b => b.enabled && b.id === current.defaultBoxId);
  const choice = voiceBoxChoice(boxes, explicit ? input.box : preferred?.name);
  if (!choice.ok) return choice;
  return { ok: true as const, box: choice.box, professional: current, usedDefault: !explicit && !!preferred };
}

/** Al cambiar de profesional en el formulario, ofrece su box si sigue habilitado. */
export function defaultBoxFor(professional: { defaultBoxId?: number | null } | undefined, boxes: readonly Box[]): number | null {
  return boxes.some(b => b.enabled && b.id === professional?.defaultBoxId) ? professional?.defaultBoxId ?? null : null;
}
