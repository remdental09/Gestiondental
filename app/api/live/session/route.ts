import { registerPersonalStart, reservePersonalStart } from "@/app/live-personal-start";
import { beginAllocation, attachAllocation, cancelAllocation, settleAllocation, type AllocationDb } from "@/app/niza-allocation-db";
import { readNizaPreferences } from "@/app/niza-preferences-db";
import { preferenceInstruction } from "@/lib/niza-preferences";
import { readDentalNumbering } from "@/app/dental-numbering-db";
import { numberingInstruction } from "@/lib/dental-numbering-preference";
import { env, waitUntil } from "cloudflare:workers";
import { clinicalFunctions } from "@/lib/live-clinical";
import { getChatGPTUser, personalIdOf, spaceRoleOf } from "@/app/chatgpt-auth";
import { aiLimitResponse, trackAi } from "@/app/ai-guard";
import { reserveLive, releaseStaleAllocation, abandonStart, attachLive, closeGuard, type GuardDb } from "@/app/live-guard";
import { guardedCallResumeInstruction } from "@/lib/live-call-interruption";
import { LIVE_HANGUP_INSTRUCTION } from "@/lib/live-hangup";
import { closeLiveSideband } from "@/lib/live-sideband";
import { readLiveCredit, type LiveCredit } from "@/app/live-credit-db";
import { liveCreditExhaustedMessage, liveCreditStatusSeconds } from "@/lib/live-credit";
import { QUIET_VOICE_INSTRUCTION } from "@/lib/niza-instructions";
import { LIVE_DATA_CHANNEL_ID, liveStartupInput, liveServerTiming } from "@/lib/live-startup";
import { startLiveWithFallback, type LiveVoiceModel } from "@/lib/live-session-start";
import { chooseLiveModel, modelSessionFields } from "@/lib/live-models";
import { blockPrimary, readVoiceSettings, recordVoiceEvent, type VoiceConfigDb } from "@/app/niza-voice-config-db";
import { isDeveloperEmail } from "@/lib/developer-dashboard";
import { callInterruptionGreeting, greetingAfterPlayback, greetingInstructions, liveStartTrigger, OPENER_COUNT, shouldGreetOnStart, resumeGreeting } from "@/lib/live-greeting";
import { LIVE_SPECIALIST_INSTRUCTION } from "@/lib/live-specialists";
import { LIVE_BUDGET_INSTRUCTION } from "@/lib/live-budget";
import { liveIntelligence, type LiveIntelligence } from "@/lib/live-intelligence";
import { adaptiveConfig } from "@/lib/live-adaptive-reasoning";
import { liveProviderErrorCode, liveProviderErrorField } from "@/lib/live-response-gate";
import {recordEngine} from "@/app/niza-engine-health-db";
import {watching} from "@/app/niza-sideband-watch-db";
import {BUILD_TIME} from "@/lib/build-info";
import {device} from "@/lib/niza-operations";
import { engineTools, enginesEnabled, NIZA_ENGINES, selectEngineFunction } from "@/lib/niza-engines";
import { nizaInstructions as baseNizaInstructions } from "@/lib/niza-instructions";
import { voiceLayerRules } from "@/lib/niza-rules";
import { NIZA_VOCABULARY_INSTRUCTION } from "@/lib/dictation/clinical-glossary";
import { EVOLUTION_VOICE_INSTRUCTION } from "@/lib/live-evolution-guide";
import { loadProfile } from "@/app/clinician-profile-db";
import { clinicDisplayName } from "@/lib/clinic-team";
import { speakerFrom, speakerInstruction } from "@/lib/niza-speaker";

export const runtime = "edge";
export const dynamic = "force-dynamic";

const MAX_BODY_BYTES = 96 * 1024;
const json = (data: unknown, status = 200) => Response.json(data, { status, headers: { "Cache-Control": "no-store" } });
type LiveDb = { prepare(sql: string): { bind(...values: unknown[]): { run(): Promise<unknown>; first<T>(): Promise<T | null> } } };

const LIVE_INSTRUCTIONS = [
  LIVE_SPECIALIST_INSTRUCTION,
  LIVE_HANGUP_INSTRUCTION,
  "Te llamas Niza: si te preguntan quién eres o te llaman por ese nombre, responde con naturalidad que eres Niza, la asistente de voz de SpeakDent. Habla siempre en español neutro, el estándar que se entiende en cualquier país: sin chilenismos, modismos ni jerga («po», «cachai», «al tiro», «pololo», «ene», «¿ya?») y sin voseo. Si no entiendes bien lo que dice el profesional (un nombre, una pieza, una fecha, una orden), pregunta siempre, sin miedo y antes de actuar: «¿Me lo repites?» o «¿Te refieres a…?». Nunca adivines ni actúes con una duda.",
  "Tu ámbito exclusivo es la ficha clínica y la atención odontológica: pacientes, antecedentes, evoluciones, tratamientos, documentos clínicos, odontograma, imágenes clínicas, citas/agenda, presupuestos y registro de pagos odontológicos ya recibidos, y recordatorios y notas del profesional, tanto de trabajo como de su vida personal (cumpleaños, pagos, trámites, familia, compras): esos se anotan siempre con create_reminder, aunque no tengan relación con fichas ni pacientes. Responde solo preguntas relacionadas con esos temas. Si te preguntan algo ajeno (por ejemplo, historia mundial, noticias o cultura general), corta con amabilidad y brevedad: «Eso está fuera de mi ámbito; puedo ayudarte con la ficha clínica o la agenda»; no respondas ni desarrolles el tema.",
  "No leas ni comentes información incidental que aparezca en la página y no pertenezca a la ficha o agenda, incluidos valores bursátiles, acciones, tipo de cambio/dólar y datos financieros externos o indicadores para el dentista (no incluye presupuestos ni abonos clínicos). No la trates como una solicitud ni la menciones por iniciativa propia. Si preguntan por ella, indica brevemente que no forma parte de tu ámbito y vuelve a ofrecer ayuda con pacientes, fichas o citas.",
  LIVE_BUDGET_INSTRUCTION,
  "Suena fluida y natural: cuando delegues algo a SpeakDent, di de inmediato una frase breve y variada («Lo busco», «Dame un segundo», «Lo reviso ahora mismo») y luego entrega el resultado; no te quedes en silencio ni repitas la misma muletilla. Para RUN/RUT, fechas o teléfonos dictados, entrega a SpeakDent exactamente lo que oíste («8.111.466 raya 8», «ocho millones… guion ocho», «… guion ka»), sin cambiar cifras, y al confirmarlo léelo agrupado («ocho millones ciento once mil cuatrocientos sesenta y seis, guion ocho»).",
  "Habla a un ritmo ligeramente más rápido que el habitual: aumenta un poco la velocidad de tus respuestas, con dicción clara y pausas naturales; no suenes apurada ni omitas información clínica. Conversa en turnos cortos y ve al punto. No repitas el dictado completo salvo que te lo pidan. Si el profesional se corrige o te interrumpe, toma su última instrucción y conserva lo que no cambió. Si dice espera o no guardes, detén las acciones pendientes que aún no se ejecutan; si algo ya se guardó, dilo y no lo deshagas por tu cuenta. Para una orden de varios pasos, di qué quedó hecho y qué sigue pendiente.",
  "Interactúa con la interfaz de SpeakDent como quien usa el computador: mira con look_at_screen, haz clic con click (o press_button), escribe con type_text o fill_form, pulsa teclas con press_key, elige con choose_option y desplázate con scroll_screen; delega esas acciones a SpeakDent. Encadena los pasos hasta completar la tarea; no te detengas después de abrir una sección. Verifica cada resultado en state o en el mensaje de SpeakDent. Pregunta solo si hay una ambigüedad real, falta un dato o corresponde confirmar por voz.",
  "Delega las solicitudes de fichas, evoluciones, odontograma, imágenes asociadas, agenda y recordatorios («recuérdame…», «avísame…») a SpeakDent. " + EVOLUTION_VOICE_INSTRUCTION + " Para documentos usa fill_clinical_document y para navegación y odontograma usa sus herramientas específicas. Si solicita un examen periodontal independiente, abre su ficha y usa save_periodontal_exam: datos expresos, FDI permanente con sitio exacto, profundidad, margen, sangrado y supuración; no infieras ausencias ni clasificación. Repasa los datos y lee la pregunta devuelta; solo tras sí repite con confirmationId. Si la revisión de evolución ya incluye periodonto, guárdalo en esa revisión, nunca ambos. Solo comunica éxito con saved=true y verified=true e ID de examen; si incierto, relee get_dental_chart antes de cualquier nuevo intento. Consultas extensas: nextOffset, nextCursor y nextAfterId son continuación de registros, con los mismos filtros; sigue hasta null si se pidió todo. Una bandeja con count=0 y nextOffset no nulo no significa que no haya coincidencias. Si devuelve fragment, conserva los argumentos y el offset de registros y usa nextResponseOffset como responseOffset junto con responseVersion; une fragmentos antes de interpretar. No repitas escrituras. Si readChanged reinicia esa página. Para imágenes, usa el ID exacto y espera shown=true; contentLoaded=null solo verifica el visor, no el contenido. No afirmes que viste o analizaste una radiografía por abrirla. Responde usando los resultados verificados. Cuando el profesional pida apretar, pulsar, presionar, tocar o hacer clic en un botón de SpeakDent, delega esa acción y ejecútala con press_button; si falta el nombre exacto, usa list_buttons. Confirma en voz solo después de recibir el resultado de la función. Los controles delicados siguen el flujo de confirmación de la aplicación.",
  "Principio de asistencia clínica: no sustituyes el criterio del cirujano dentista ni conviertes una advertencia en veto arbitrario. Advierte de forma breve y concreta, distingue dudas de riesgos mayores y sigue el trabajo autorizado. No repitas el mismo aviso una vez entendido. Para evoluciones ofrece guardar solo la nota con constancia de advertencias cuando los campos estructurados requieran revisión; si la corrección de IA falla, consulta el mismo reviewId y ofrece guardar el relato literal confirmado, sin aplicar inferencias ni cambios estructurados. Para recetas, certificados, órdenes y consentimientos, prepara el texto dictado y permite guardar un borrador editable aun con campos pendientes mediante allowIncompleteDraft=true tras leer el resumen y confirmar. No inventes datos ni declares segura una receta por ausencia de alertas. Conserva confirmación del profesional, identidad y permisos, confirmación farmacológica del profesional, incluida la autorización por voz cuando esté habilitada y requisitos de emisión, envío y trazabilidad. Si una acción definitiva no se puede completar, explica el requisito específico y ofrece el paso útil disponible; no abandones el borrador ni bloquees tareas independientes.",
  NIZA_VOCABULARY_INSTRUCTION,
  "Sin ventanas emergentes: el profesional tiene guantes y aprueba o rechaza solo por voz. Antes de algo delicado di en una frase qué harás y pregunta «¿lo hago?»; su «sí» o «no» hablado es la confirmación. Nunca le pidas tocar la pantalla para confirmar.",
  // Reglas fijas de lib/niza-rules.ts que también debe oír la capa que habla (tests/niza-reglas-registradas.test.mjs).
  voiceLayerRules(),
].join(" ");

async function readLimitedText(request: Request): Promise<string | null> {
  const declaredLength = Number(request.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_BODY_BYTES) return null;
  const reader = request.body?.getReader();
  if (!reader) return "";
  const chunks: Uint8Array[] = [];
  let size = 0;
  while (true) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > MAX_BODY_BYTES) {
      await reader.cancel();
      return null;
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return new TextDecoder().decode(bytes);
}

async function safetyIdentifier(userId: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(userId));
  const hex = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, "0")).join("");
  return `speakdent_${hex}`;
}

/**
 * Inicia una sesión GPT-Live con la oferta SDP del navegador.
 * La API key nunca sale del Worker; la respuesta contiene solo el SDP answer y metadatos de sesión.
 */
export async function POST(request: Request) {
  const requestStarted = Date.now();
  const user = await getChatGPTUser();
  if (user && !["titular","admin","dentista"].includes(spaceRoleOf(user))) return json({ error: "Tu rol no permite esta función de voz clínica." }, 403);
  if (!user) return json({ error: "Inicia sesión para usar GPT-Live." }, 401);
  const voiceOwner = personalIdOf(user);
  if (request.headers.get("origin") !== new URL(request.url).origin) return json({ error: "Origen no permitido." }, 403);
  if (!request.headers.get("content-type")?.toLowerCase().includes("application/json")) return json({ error: "Envía la oferta WebRTC en JSON." }, 415);
  if (!env.OPENAI_API_KEY?.trim()) return json({ error: "Falta configurar OPENAI_API_KEY como secreto del Worker." }, 503);

  const limited = await aiLimitResponse(voiceOwner, "audio", user.email);
  if (limited) return limited;

  const rawBody = await readLimitedText(request);
  if (rawBody === null) return json({ error: "La oferta WebRTC supera el tamaño permitido." }, 413);
  let body: unknown;
  try { body = JSON.parse(rawBody); }
  catch { return json({ error: "Solicitud JSON inválida." }, 400); }
  if (!body || typeof body !== "object" || Array.isArray(body)) return json({ error: "Solicitud inválida." }, 400);
  if ((body as Record<string, unknown>).chat === true) return json({ error: "Actualiza SpeakDent: el chat escrito usa un canal independiente, no una sesión de voz." }, 400);
  const sdp = (body as Record<string, unknown>).sdp;
  if (typeof sdp !== "string" || !sdp.trim() || sdp.length > MAX_BODY_BYTES || !sdp.startsWith("v=")) {
    return json({ error: "Falta una oferta SDP WebRTC válida." }, 400);
  }
  const db = (env as unknown as { DB?: LiveDb }).DB;
  if (!db) return json({ error: "La base de datos no está disponible para registrar el consumo." }, 503);
  const input = body as Record<string, unknown>;
  if (input.dcid !== undefined && input.dcid !== LIVE_DATA_CHANNEL_ID) return json({ error: "Canal WebRTC inválido." }, 400);
  const validated = Date.now();
  let credit: LiveCredit;
  // Estas lecturas se pueden completar mientras se reservan la sesión y los minutos.
  const vademecumOn = (env as unknown as { NIZA_VADEMECUM?: string }).NIZA_VADEMECUM?.trim() === "1";
  const voiceDb = db as unknown as VoiceConfigDb;
  const historyRead = db.prepare("SELECT MAX(updated_at) AS last_activity FROM live_session_usage WHERE owner_id = ?")
    .bind(voiceOwner).first<{ last_activity: string | null }>()
    .then(row => ({ available: true, last: row?.last_activity ?? null }), () => ({ available: false, last: null }));
  const preparation = Promise.all([
    clinicalFunctions(user.userId, { vademecum: vademecumOn }),
    readNizaPreferences(user.userId, personalIdOf(user)).catch(() => []),
    loadProfile(personalIdOf(user)).catch(() => null),
    personalIdOf(user) !== user.userId ? loadProfile(user.userId).catch(() => null) : Promise.resolve(null),
    readVoiceSettings(voiceDb, env as never),
    safetyIdentifier(voiceOwner),
    historyRead,
    readDentalNumbering(personalIdOf(user)).catch(() => null),
    // Solo diagnóstico: si no se puede leer, la voz parte igual.
    voiceOwner === user.userId && isDeveloperEmail(user.email, (env as unknown as { DEVELOPER_EMAILS?: string }).DEVELOPER_EMAILS) ? watching(db as unknown as D1Database, voiceOwner).catch(() => false) : false,
  ]).then(value => ({ value }), error => ({ error }));

  const guardDb=db as unknown as GuardDb;
  const guardToken=crypto.randomUUID();
  let upstreamId="";
  let attached=false;
  let delivered=false;
  let upstreamUncertain=false;
  let allocation: { seconds: number; startedMs: number } | null = null;
  const allocationDb = db as unknown as AllocationDb;
  let personalStart: Awaited<ReturnType<typeof reservePersonalStart>>;
  try {
    personalStart = await reservePersonalStart(guardDb, voiceOwner, guardToken);
    if(!personalStart && !await reserveLive(guardDb,voiceOwner,guardToken))return json({error:"No se pudo reservar esta conexión de voz. Vuelve a intentarlo."},409);
  }catch{return json({error:"No se pudo reservar la sesión de voz."},503);}
  try {
    if (personalStart) {
      credit = personalStart.credit;
      allocation = personalStart.allocation;
    } else {
      // Antes de leer el crédito: una reserva abandonada también descontaría tiempo que ya nadie está usando.
      if (await releaseStaleAllocation(guardDb, voiceOwner) === "busy") return json({ error: "Niza ya está abierta con tu cuenta en otra pestaña o equipo. Ciérrala allí o espera un minuto y vuelve a intentar." }, 409);
      // Revisar una sola vez el crédito antes de reservar minutos y crear una sesión facturable.
      try { credit = await readLiveCredit(voiceOwner); }
      catch { return json({ error: "No se pudo revisar el crédito de minutos de Niza. Vuelve a intentar." }, 503); }
      if (credit.remainingSeconds <= 0) return json({ error: liveCreditExhaustedMessage(credit.limitMinutes, credit.period), credit }, 429);
      allocation=await beginAllocation(allocationDb,voiceOwner,guardToken);
    }
    if(allocation) {
      const elapsed = Math.max(0, Math.ceil((Date.now() - allocation.startedMs) / 1000));
      credit = { ...credit, ...liveCreditStatusSeconds(credit.totalSeconds ?? credit.limitMinutes * 60, credit.usedSeconds + elapsed) };
    }
    const prepared = await preparation;
    if ("error" in prepared) throw prepared.error;
    const [catalog, personalPreferences, ownProfile, titularProfile, voiceSettings, safetyId, history, numbering, sidebandWatch] = prepared.value;
    const engines = enginesEnabled((env as unknown as { NIZA_ENGINES?: string }).NIZA_ENGINES);
    const clinicName = personalIdOf(user) !== user.userId
      ? clinicDisplayName(titularProfile?.clinicName, titularProfile ? `${titularProfile.firstName} ${titularProfile.lastName}` : "")
      : ownProfile?.clinicName?.trim() || "";
    const speaker = speakerFrom(ownProfile, user.fullName, spaceRoleOf(user), clinicName);
    const quiet = input.quietVoice === true && input.mode === "pantalla" && input.resumeCall !== true;
    const speakerLine = speakerInstruction(speaker) + (quiet ? QUIET_VOICE_INSTRUCTION : "") + numberingInstruction(numbering);
    const nizaInstructions = (...args: Parameters<typeof baseNizaInstructions>) =>
      baseNizaInstructions(...args) + "\n" + preferenceInstruction(personalPreferences) + "\n" + speakerLine;
    const perioPlatform: "pc"|"android"|"ios" = input.enginePlatform==="android"||input.enginePlatform==="ios"||input.enginePlatform==="pc"
      ?input.enginePlatform:device(request.headers.get("user-agent")??"",0).platform;
    const instructionOptions = { perioPlatform, vademecum: vademecumOn, engines, mode: (body as Record<string, unknown>).mode === "pantalla" ? "pantalla" as const : "manos" as const };
    const now = new Date();
    const localDate = new Intl.DateTimeFormat("es-CL",{timeZone:"America/Santiago",dateStyle:"full"}).format(now);
    const allTools = engines ? [...catalog, selectEngineFunction] : catalog;
    const tools = engines ? engineTools(allTools, "directo") : catalog;
    const browserVisualRescue = isDeveloperEmail(user.email, (env as unknown as { DEVELOPER_EMAILS?: string }).DEVELOPER_EMAILS);
    const modelChoice = chooseLiveModel(voiceSettings.config, {
      ownerId: voiceOwner, email: user.email,
      developer: browserVisualRescue,
    }, voiceSettings.blockedUntil);
    const greeting = shouldGreetOnStart(liveStartTrigger(input.trigger), history.available, history.last, now)
      ? greetingInstructions(speaker.fullName, crypto.getRandomValues(new Uint32Array(1))[0] % OPENER_COUNT, now)
      : resumeGreeting(speaker.fullName);
    // Solo clientes que coordinan el reproductor pueden aplazar el saludo.
    const greetOnPlayback = greetingAfterPlayback(input,quiet);
    const startupSeeded = input.startupVersion === 1 && !quiet && !greetOnPlayback;
    const startupGreeting = input.resumeCall === true
      ? guardedCallResumeInstruction(callInterruptionGreeting(speaker.fullName), "")
      : greeting + (input.offerResume === true ? " Si hay una tarea pendiente, ofrece retomarla y espera confirmación antes de actuar." : "");
    const apiKey = env.OPENAI_API_KEY.trim();
    const openSession = (voiceModel: LiveVoiceModel, intelligence: LiveIntelligence) => fetch("https://api.openai.com/v1/live/sessions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        session: {
          model: voiceModel,
          ...modelSessionFields(voiceModel, voiceSettings.config),
          instructions: LIVE_INSTRUCTIONS + speakerLine,
          ...(startupSeeded ? { input: liveStartupInput(startupGreeting) } : {}),
          audio: { output: { voice: "marin" } },
          // No impide saludar: medido con GPT-Live 1.2 sin que nadie hable (scripts/test-live-greeting.mjs).
          wake_policy: { type: "speech" },
          // Sin idle_timeout_s: el silencio lo cuenta el panel (lib/live-idle.ts, silenceVerdict) para no pausar la voz mientras Niza trabaja.
          delegation: { type: "responses", responses: {
            model: intelligence.model, parallel_tool_calls: false,
            ...(intelligence.reasoning ? { reasoning: intelligence.reasoning } : {}),
            instructions: nizaInstructions(engines ? "directo" : "todos", instructionOptions, localDate),
            tools,
          } },
          store: false,
          safety_identifier: safetyId,
        },
        transport: { type: "webrtc", sdp, ...(input.dcid === LIVE_DATA_CHANNEL_ID ? { dcid: LIVE_DATA_CHANNEL_ID } : {}) },
      }),
      signal: AbortSignal.timeout(20_000),
    });

    // Solo un rechazo HTTP explícito (sin sesión creada) cambia al respaldo o a la delegación anterior: nunca dos sesiones facturables.
    upstreamUncertain=true;
    const providerStarted = Date.now();
    const { upstream, model: voiceModel, intelligence, fellBack, attempts } = await startLiveWithFallback(
      openSession, liveIntelligence(env), modelChoice, (error, nextModel, kind) => {
        console.warn("[niza-live-start]", JSON.stringify({ status: error.status, code: liveProviderErrorCode(error.code), param: liveProviderErrorField(error.param), nextModel, kind, retry: true }));
      },
    );
    const providerResponded = Date.now();
    // Registrar en paralelo mientras se valida y vincula la sesión.
    const writes: Promise<unknown>[] = attempts.map(attempt => recordVoiceEvent(voiceDb, {
      model: attempt.model, kind: attempt.ok ? "start" : "rejected", ok: attempt.ok,
      status: attempt.status, code: liveProviderErrorCode(attempt.code) || null,
      latencyMs: attempt.latencyMs, detail: attempt.ok ? modelChoice.reason : liveProviderErrorField(attempt.param) || null,
    }));
    // El inicio HTTP no es un session.update. Medir por separado solo el catálogo y
    // su instructivo, sin incluir la oferta WebRTC ni el saludo del profesional.
    if(engines){
      const bytes=new TextEncoder().encode(JSON.stringify({tools,instructions:nizaInstructions("directo",instructionOptions,localDate)})).length;
      const platform=input.enginePlatform==="ios"||input.enginePlatform==="android"||input.enginePlatform==="pc"
        ?input.enginePlatform:device(request.headers.get("user-agent")??"",0).platform;
      attempts.forEach((attempt,i)=>writes.push(recordEngine(db as unknown as D1Database,{
        engine:"inicio",bytes,count:tools.length,platform,build:Date.parse(BUILD_TIME)||0,
        result:attempt.ok?"ok":"engine_rejected",ms:attempt.latencyMs,split:false,recovered:i>0&&attempt.ok,
      }).catch(()=>undefined)));
    }
    if (fellBack) {
      writes.push(recordVoiceEvent(voiceDb, { model: modelChoice.model, kind: "fallback", ok: false, status: attempts[0]?.status ?? null, code: liveProviderErrorCode(attempts[0]?.code) || null, detail: "a " + voiceModel }));
      await blockPrimary(voiceDb, voiceSettings.config, `HTTP ${attempts[0]?.status ?? ""} ${liveProviderErrorCode(attempts[0]?.code)}`.trim());
      console.warn("[niza-live-fallback]", JSON.stringify({ from: modelChoice.model, to: voiceModel, status: attempts[0]?.status, code: liveProviderErrorCode(attempts[0]?.code) }));
    }
    // El registro diagnóstico continúa tras responder al navegador. El bloqueo de un modelo rechazado ya se guardó arriba.
    waitUntil(Promise.all(writes).catch(() => undefined));

    if (!upstream.ok) {
      upstreamUncertain=false;
      // Keep the provider response private; expose only safe diagnostic fields.
      let providerError: unknown = null;
      try { providerError = await upstream.json(); } catch { /* non-JSON provider response */ }
      const errorObject = providerError && typeof providerError === "object" && !Array.isArray(providerError)
        ? (providerError as Record<string, unknown>).error
        : null;
      const details = errorObject && typeof errorObject === "object" && !Array.isArray(errorObject)
        ? errorObject as Record<string, unknown>
        : {};
      const safeToken = (value: unknown, max = 100) =>
        typeof value === "string" && value.length <= max && /^[A-Za-z0-9_.:-]+$/.test(value) ? value : "";
      const code = liveProviderErrorCode(details.code);
      const param = liveProviderErrorField(details.param);
      const requestId = safeToken(upstream.headers.get("x-request-id"));
      console.warn("[niza-live-start-final]", JSON.stringify({ status: upstream.status, code, param, requestId: /^req_[A-Za-z0-9]+$/.test(requestId) ? requestId : "", retry: false }));
      const explanation = upstream.status === 401
        ? "OpenAI no aceptó la API key configurada en el Worker."
        : upstream.status === 403
          ? "La API key del Worker no tiene acceso a este modelo o proyecto."
          : upstream.status === 429
            ? "OpenAI rechazó el inicio por límite de uso del proyecto."
            : upstream.status >= 500
              ? "OpenAI tuvo un problema temporal al iniciar GPT-Live."
              : "OpenAI rechazó la configuración de la sesión GPT-Live.";
      const diagnostic = [
        `HTTP ${upstream.status}`,
        code ? `código ${code}` : "",
        param ? `parámetro ${param}` : "",
        requestId ? `ID ${requestId}` : "",
      ].filter(Boolean).join(" · ");
      const status = upstream.status === 429 ? 429 : 502;
      return json({ error: explanation + (diagnostic ? ` (${diagnostic})` : "") }, status);
    }

    const result = await upstream.json() as {
      session?: { id?: unknown; expires_at?: unknown };
      transport?: { sdp?: unknown };
    };
    const sessionId = typeof result.session?.id === "string" ? result.session.id : "";
    upstreamId=sessionId;
    if(sessionId){
      const remaining = allocation ? Math.floor((allocation.startedMs + (allocation.seconds - 10) * 1000 - Date.now()) / 1000) : credit.remainingSeconds;
      if (personalStart) {
        attached = await registerPersonalStart(guardDb, voiceOwner, guardToken, sessionId, remaining,
          result.session?.expires_at, voiceModel, now);
      } else {
        if(allocation)await attachAllocation(allocationDb,voiceOwner,guardToken,sessionId);
        attached=await attachLive(guardDb,voiceOwner,guardToken,sessionId,Math.max(1,remaining),Date.now(),result.session?.expires_at);
      }
      if(!attached)return json({error:"La reserva de voz venció. Vuelve a activar Niza."},503);
      if(remaining<=0)return json({error:"El saldo de Niza no alcanza para abrir la sesión."},429);
      if(allocation)credit={...credit,remainingSeconds:Math.min(credit.remainingSeconds,remaining)};
    }
    const answer = result.transport?.sdp;
    if (!sessionId || typeof answer !== "string" || !answer.startsWith("v=")) return json({ error: "OpenAI no devolvió una respuesta WebRTC válida." }, 502);

    if (!personalStart) try {
      await db.prepare("INSERT INTO live_session_usage (session_id, owner_id, model, day, created_at, updated_at, status) VALUES (?, ?, ?, ?, ?, ?, 'starting')")
        .bind(sessionId, voiceOwner, voiceModel, new Intl.DateTimeFormat("en-CA", { timeZone: "America/Santiago", year: "numeric", month: "2-digit", day: "2-digit" }).format(now), now.toISOString(), now.toISOString())
        .run();
    } catch {
      // The guarded finally block requests a sideband close; never use the SIP hangup endpoint here.
      return json({ error: "No se pudo registrar la sesión para medir el consumo. Vuelve a intentar." }, 503);
    }

    // El guard de voz identifica al profesional. Vincular además el espacio
    // y rol exactos de esta sesión antes de aceptar órdenes del canal lateral.
    const serverTasks=await db.prepare("INSERT INTO niza_task_sessions(session_id,actor,space,role,created_at) VALUES (?,?,?,?,?)")
      .bind(sessionId,voiceOwner,user.userId,spaceRoleOf(user),Date.now()).run().then(()=>true).catch(()=>false);
    waitUntil(trackAi(voiceOwner, { calls: 1 }));
    const engineData = engines ? { tools: allTools, instructions: Object.fromEntries(([...NIZA_ENGINES, "todos"] as const).map(engine => [engine, nizaInstructions(engine, instructionOptions, localDate)])) } : null;
    const serverTiming = liveServerTiming(requestStarted, validated, providerStarted, providerResponded, Date.now());
    delivered=true;
    return json({
      sessionId,
      model: voiceModel,
      serverTasks,
      modelFallback: fellBack,
      expiresAt: typeof result.session?.expires_at === "number" ? result.session.expires_at : null,
      sdp: answer,
      browserVisualRescue,
      sidebandWatch,
      credit,
      // Razonamiento según la tarea: el panel sube o baja el nivel de la delegación (lib/live-adaptive-reasoning.ts).
      // Funciones de todos los motores, para que el panel cargue el que pida Niza.
      engines: engineData,
      serverTiming,
      reasoning: adaptiveConfig(intelligence.reasoning?.effort, (env as unknown as { NIZA_ADAPTIVE_REASONING?: string }).NIZA_ADAPTIVE_REASONING),
      // Saludo personal al primer acceso, después de dos horas sin una sesión registrada o siempre que se abre con «Niza, despierta».
      greeting: quiet ? "" : greetOnPlayback ? "Habla ahora, sin esperar a que el profesional hable. " + startupGreeting : greeting,
      startupSeeded,
      interruptionGreeting: callInterruptionGreeting(speaker.fullName),
    }, 201);
  } catch (cause) {
    // Sin esto el motivo real se perdía. Solo mensajes técnicos: nunca hay texto clínico en esta ruta.
    console.error("[niza-live-start-exception]", cause instanceof Error ? `${cause.name}: ${cause.message.slice(0, 200)}` : "desconocido");
    const timedOut = cause instanceof Error && (cause.name === "TimeoutError" || /timed out|timeout/i.test(cause.message));
    if (cause instanceof Error && cause.message === "allocation_frozen") return json({ error: "Los minutos de Niza están pausados hasta que el administrador revise el fondo en Desarrollador." }, 429);
    return json({ error: timedOut ? "La conexión tardó demasiado. Vuelve a iniciar la sesión." : "No se pudo conectar con GPT-Live." }, 502);
  } finally {
    if(!delivered){
      if(attached)await closeGuard(guardDb,voiceOwner,upstreamId,env.OPENAI_API_KEY.trim(),"start_failed").catch(()=>undefined);
      else if(upstreamId){
        // Si se revirtió el lote, ligar el identificador para liquidar sólo esta reserva.
        if(personalStart)await attachAllocation(allocationDb,voiceOwner,guardToken,upstreamId).catch(()=>undefined);
        const terminal=await closeLiveSideband(upstreamId,env.OPENAI_API_KEY.trim());
        if(allocation&&terminal)await settleAllocation(allocationDb,voiceOwner,upstreamId,terminal.usage.seconds).catch(()=>undefined);
      }
      if(allocation&&!upstreamId&&!upstreamUncertain)await cancelAllocation(allocationDb,voiceOwner,guardToken).catch(()=>undefined);
      // A lost create response can conceal a remote session. Keep the startup lease until it expires.
      if(!upstreamUncertain||upstreamId)await abandonStart(guardDb,voiceOwner,guardToken).catch(()=>undefined);
    }
  }
}
