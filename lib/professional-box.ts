import { pickByName, saysDefaultBox, spokenBoxName, voiceBoxChoice } from "./agenda-voice-pick.ts";

type Box = { id: number; name: string; enabled: boolean };
type Pro = { id: number; name: string; active: boolean; isOwner: boolean; email: string; defaultBoxId: number | null };

/** Selección compartida por voz y chat. Una elección expresa siempre prevalece. */
export function bookingBoxChoice<T extends Box>(
  boxes: readonly T[], professionals: readonly Pro[],
  input: { box?: unknown; professional?: unknown; rememberBox?: unknown },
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
  const preferred = boxes.find(b => b.enabled && b.id === current.defaultBoxId);
  // «El predeterminado» sin número vale como no haber dicho box: se usa el guardado, o se pregunta.
  const explicit = typeof input.box === "string" && !!spokenBoxName(input.box);
  const choice = voiceBoxChoice(boxes, explicit ? input.box : preferred?.name ?? input.box, { askToRemember: !preferred });
  if (!choice.ok) return choice;
  // «El predeterminado es el 1» o rememberBox=true: ese box queda guardado como el del profesional (21-dic-2026).
  const rememberDefault = explicit && choice.box.id !== current.defaultBoxId && (input.rememberBox === true || saysDefaultBox(input.box));
  return { ok: true as const, box: choice.box, professional: current, usedDefault: !explicit && !!preferred, rememberDefault };
}

/** Al cambiar de profesional en el formulario, ofrece su box si sigue habilitado. */
export function defaultBoxFor(professional: { defaultBoxId?: number | null } | undefined, boxes: readonly Box[]): number | null {
  return boxes.some(b => b.enabled && b.id === professional?.defaultBoxId) ? professional?.defaultBoxId ?? null : null;
}
