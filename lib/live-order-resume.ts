/**
 * Orden nueva tras «detente» o tras tomar el control con el mouse o el teclado (21-dic-2026, captura de Luis: Niza quedó
 * diciendo «Dale una orden nueva para seguir» y rechazó tres veces abrir el presupuesto).
 *
 * La pausa solo se levantaba con la transcripción FINAL de la frase o con el aviso de fin de voz. GPT-Live puede entregar
 * la frase solo por trozos (deltas), sin ninguno de los dos: la orden nueva nunca contaba y Niza seguía detenida hasta
 * cerrar la conversación. Aquí se arma la frase con los trozos: cuenta como nueva si empezó después de la pausa y no es
 * la continuación de lo que se venía diciendo.
 */
import { isStopUiOrder } from "./live-scroll-control.ts";

import { normalizeHangUp } from "./live-hangup.ts";
import { directDraftView } from "./live-show-phrase.ts";
import { declinesClinicalWrite, voiceWithdrawal } from "./live-voice-confirm.ts";
import { retractsOrder } from "./niza-order-stop.ts";
import { onlyCourtesy } from "./niza-order-hold.ts";

/** Tras un clic o una tecla (29-dic-2026: seis órdenes seguidas rechazadas en el PC por no traer un verbo de la lista):
 * si Niza ya convirtió la frase nueva en una llamada, solo se comprueba que la frase no pida lo contrario. */
export function holdsBack(text: string): boolean {
  const s = normalizeHangUp(text);
  return s.split(" ").filter(Boolean).length < 2 || isStopUiOrder(text) || onlyCourtesy(text) || declinesClinicalWrite(text) ||
    voiceWithdrawal("click", "effect", text) || /^(?:niza |oye )*(?:no|espera\w*|detente|alto)\b(?! \w+[aei](?:me|l[ao]s?)\b)/.test(s) ||
    /\b(?:no|espera|detente|despues|mas tarde|todavia)$/.test(s);
}

// Se evalúa la petición completa en ambos canales. La pausa no decide qué
// herramienta usar ni autoriza sus efectos. Eso sigue en el coordinador.
function directRequest(s:string){
  // Las peticiones explícitas funcionan también para operaciones nuevas, sin
  // exigir el nombre de un módulo ("¿puedes exportarlo?", "quiero que lo dupliques").
  const request=s.match(/^(?:(?:me )?(?:puedes|podrias)|te pido) (?:que )?(?:(?:me|lo|la|le|los|las) )?(.+)$/);
  if(request && /^(?!saber\b|decir si\b|ser\b|estar\b|tener\b|hacerlo\b)\w{2,}(?:ar|er|ir)(?:me|le)?(?:l[ao]s?)?\b/.test(request[1]))return true;
  if(/^(?:quiero|necesito|te pido) que (?:(?:me|lo|la|le|los|las) )*\w{3,}[ae]s\b/.test(s))return true;

  // Un imperativo con su destino basta. Puede ser un día, un nombre, un
  // importe, una pieza o una referencia, sin repetir "agenda", "paciente", etc.
  const command=s.replace(/^(?:quiero |necesito |me )/,"").replace(/^(\w+a)(?:r|s)\b/,"$1");
  const verb=/^(?:aplica|valida|ajusta|ejecuta|evalua|estructura|gestiona|asigna|clasifica|vincula|archiva|restaura|renombra|bloquea|desbloquea|libera|habilita|agenda|reagenda|programa|reserva|reprograma|cancela|mueve|abre|busca|encuentra|muestra|ensena|consulta|revisa|lista|lee|imprime|descarga|exporta|importa|prepara|crea|genera|redacta|evoluciona|registra|anota|marca|pinta|agrega|anade|incluye|incorpora|edita|modifica|cambia|corrige|actualiza|selecciona|pulsa|presiona|escribe|ingresa|completa|guarda|descarta|elimina|borra|quita|anula|cobra|abona|envia|reenvia|firma|emite|adjunta|amplia|reduce|ordena|filtra|configura|activa|desactiva|sincroniza|recupera|duplica|cierra)(?:me|le)?(l[ao]s?)?(?: (.+))?$/;
  const action=verb.exec(command);
  if(!action)return false;
  if(!action[2])return !!action[1];
  if(/^(?:la boca|los ojos|la puerta|el espejo|la mandibula|la mano|la cabeza)\b/.test(action[2]))return false;
  return !/^(?:el|la|los|las|un|una|mi|su|al|a|de|del|en|para|con|que|por|mas tarde)$/.test(action[2]);
}

/** Después de una pausa hace falta una instrucción, no solo nueva actividad de micrófono. */
export function resumesWork(text: string): boolean {
  const s = normalizeHangUp(text).replace(/^(?:(?:niza|nisa|nizza|nissa|oye|ahora si|ahora|ya|ok|por favor|porfa|entonces|dale) )+/, "");
  if (!s || isStopUiOrder(text) || retractsOrder(text) || declinesClinicalWrite(text) ||
      /\b(?:no|espera|detente|pausa|alto|todavia|despues|nunca|quizas|tal vez|mas tarde|mejor espera|si|cuando|en caso de|por ahora no)\b/.test(s.replace(/\b(?:sala|lista) de espera\b/g,""))) return false;
  // Una petición breve puede referirse a la ficha que se acaba de identificar.
  // Solo admite la frase completa. El destino sigue sujeto a la validación de identidad.
  const request = s.replace(/ (?:por favor|porfa)$/, "").replace(/ en pantalla$/, "");
  if (/^(?:abrela|abremela|muestramela|ensenamela|(?:me )?(?:puedes|podrias) (?:abrirla|abrirmela|mostrarmela|ensenarmela)|(?:quiero|necesito) que (?:me )?(?:abras|muestres|ensenes) (?:la|su|esa|esta) ficha(?: clinica)?)$/.test(request)) return true;
  if (/^(?:leeme|lee|consulta|busca|lista|muestrame|dime|revisa) (?:mis |los |las )?(?:aranceles|prestaciones|precios)(?: propios| propias| del catalogo)?$/.test(request)) return true;
  if (/^(?:anade|incluye|suma|incorpora) .{1,90} (?:al|en el) presupuesto$/.test(request)&&!/\b(?:si|cuando|quizas)\b/.test(request)) return true;
  if (directDraftView(s)) return true;
  // La pausa caduca ante un mandato completo. No recuperar la llamada anterior.
  if (/^(?:vuelve a |retoma y |continua y |sigue y )(?:mostrarme|mostrar|abrir|preparar|hacer|muestrame|abre|prepara|hazme|arma)(?: de nuevo)? (?:el |mi |este |ese |un )?(?:presupuesto|borrador|odontograma|periodontograma|registro|documento)(?: actual| en curso)?$/.test(request)) return true;
  if (/^(?:armame|confeccioname|hazme|generame|preparame|creame|haz|arma|confecciona) (?:un |el |este |otro )?(?:nuevo )?(?:presupuesto|borrador|documento|informe)$/.test(request)) return true;
  // Mandatos de pantalla breves. No aceptar una mera mención ni una frase condicional.
  const move=request.replace(/^(?:puedes|podrias) /,"");
  if (/^(?:vuelve a moverte|muevete|continua moviendote|sigue moviendote|reanuda el control|retoma el control|vuelve a funcionar|puedes continuar|continuar|seguir|retomar|reanudar)$/.test(move)) return true;
  if (/^(?:(?:sigue|continua) (?:bajando|subiendo|desplazandote)|(?:vuelve a )?(?:baja|sube|bajar|subir|desplazate|desplazarte|muevete|moverte|haz scroll|scroll))(?: (?:un poco|mas|otro poco|hacia|para|hasta|al|el|arriba|abajo|la derecha|la izquierda|final|inicio|fondo|de la pagina|de la pantalla))*$/.test(move)) return true;
  if (/^(?:abre|abrir|abreme|muestrame|ve|ir|anda|vuelve|regresa|entra|llevame|sal|cierra|revisa|vamos|pasemos)(?: (?:a|al|la|el|de|del|los|las|centro|modulo|seccion|bandeja|panel|principal|otra vez|por favor))* (?:imaginologia|imagenologia|diagnostico|diagnosticos|imagenes|inicio|agenda|documentos medicos|atras)$/.test(move)) return true;
  if (/^(?:reanuda|continua|retoma|sigue)(?: (?:con |desde |donde |lo |el |la |por |aqui|adelante).*)?$/.test(request)) return true;
  if (/^(?:guardalo|guardala|muestramelo|ensenamelo|abrel[oa]|vuelve|sube|baja|acercate|alejate|cierra la ventana)$/.test(s)) return true;
  if(directRequest(request))return true;
  // Un destino de SpeakDent permite reconocer nuevas formas de pedir la acción
  // sin añadir cada verbo a la lista de imperativos (por ejemplo, "digitaliza la receta").

  const command = s.replace(/^(?:(?:me )?(?:puedes|podrias)|quiero que|necesito que) /, "");
  return /^(?:\w{3,}(?:iza|ifica|ciona)(?:me|le|lo|la)?|abrir|buscar|editar|agregar|guardar|preparar|crear|haz|hazme|ve|vuelve|baja|sube|mira|quiero|necesito)\b/.test(command)
    && /\b(?:caja|inventario|finanzas|aranceles|imaginologia|configuracion|pagos|cartola|presupuestos?|borrador|cotizacion|pacientes?|fichas?|datos|rut|run|nombre|agenda|horas?|citas?|box|controles?|pagos?|saldo|historial|documentos?|recetas?|certificado|orden|odontograma|periodontograma|evolucion|evoluciones|anamnesis|radiografia|imagenes|pieza|diente|corona|resina|ventana|pantalla|boton|formulario|menu|pestana|seccion|clic|click|scroll|calendario|correo|telefono|direccion|tratamiento|implante|prestacion|material|arancel|examenes|inicio)\b/.test(command);
}

/** Silencio entre trozos que separa una frase de la siguiente (el mismo de lib/live-hangup.ts). */
export const NEW_ORDER_GAP_MS = 1500;
/** Sin trozos nuevos por este tiempo, la frase se da por terminada. */
export const ORDER_SETTLE_MS = 900;

export class OrderAfterStop {
  private lastAt = Number.NEGATIVE_INFINITY;
  private stopped = false;
  private fresh = false;
  private text = "";
  private startedAt = 0;
  private boundary=false;
  // Solo un turno con palabras aceptado por LiveInputTurns, nunca speech_started.
  private input?:symbol;
  beginPhrase(input=Symbol()){ if(this.stopped){this.boundary=true;this.input=input;} }
  get phraseInput(){return this.fresh?this.input:undefined;}
  get settledText(){ return this.text; }
  get hasWordsAfterStop(){return this.fresh;}
  complete(text:string,now:number){
    if(!this.stopped||!text.trim())return;
    if(this.boundary)this.heard(text,now);
    // Un final que corrige un parcial sustituye la frase antes de que venza su temporizador.
    if(this.fresh){this.text=text.slice(-600);this.lastAt=now;}
  }

  /** Niza quedó detenida: lo dicho hasta aquí ya no reanuda. */
  stop(): void { this.input=undefined; this.boundary=false; this.stopped = true; this.fresh = false; this.text = ""; }
  resume(): void { this.input=undefined; this.boundary=false; this.stopped = false; this.fresh = false; this.text = ""; }

  /** Trozo de la voz del profesional. Se llama siempre, también sin pausa, para saber cuándo habló por última vez. */
  heard(delta: string, now: number, identified=false): void {
    if (!/[\p{L}\p{N}]/u.test(delta)) { if (this.fresh) this.text += delta; return; }
    // Un fragmento de un turno identificado nunca inaugura otra orden por
    // retraso de red. Sin identificador se conserva el respaldo por silencio.
    const newPhrase = this.boundary || !identified && now - this.lastAt > NEW_ORDER_GAP_MS;
    if(this.stopped && newPhrase && !this.boundary)this.input=Symbol();
    this.boundary=false;
    this.lastAt = now;
    if (!this.stopped) return;
    if (newPhrase) { this.fresh = true; this.text = ""; this.startedAt = now; }
    if (this.fresh) this.text = (this.text + delta).slice(-600);
  }

  /** ¿La frase nueva ya terminó? Un comienzo («Niza, …») puede ser otro «detente» y no decide nada (Codex, PR 1132). */
  settled(now: number): boolean { return now - this.lastAt >= ORDER_SETTLE_MS; }

  /** ¿Ya hay una orden nueva y completa (que no es otro «detente»)? */
  ready(now: number): boolean { return this.stopped && this.fresh && this.settled(now) && resumesWork(this.text); }

  /** La llamada de Niza ya interpretó la frase nueva: tras tomar el control a mano, basta que la frase no la contradiga. */
  readyForCall(now: number, takeover: boolean): boolean {
    return this.ready(now) || takeover && this.stopped && this.fresh && this.settled(now) && !holdsBack(this.text);
  }

  /**
   * Una llamada llegó antes de dar la frase por terminada: ¿puede ser de esa frase? Solo si su respuesta empezó después de
   * la frase; la que venía de la orden detenida sigue cancelada aunque la orden nueva reanude.
   */
  mayBelong(responseStartedAt: number): boolean { return this.stopped && this.fresh && responseStartedAt >= this.startedAt; }
}

// Una orden de continuación por sí sola permite un único paso relativo.
// Nunca recuperar clics, referencias de elementos, argumentos libres ni escrituras.
export function continueMotion(text:string){
  return /^(?:(?:niza|nisa|oye|ya|ahora|por favor) )*(?:continua|sigue|reanuda|retoma)(?: (?:por favor|porfa|ahora|niza))?$/.test(normalizeHangUp(text));
}
/** Una continuación no da permiso para repetir un efecto. Tampoco confundir
 * «continúa» con una orden nueva compuesta o con una negativa. */
export function resumeTask(text:string){
  if(continueMotion(text))return true;
  const s=normalizeHangUp(text).replace(/^(?:(?:niza|por favor|ahora|ya) )+/,"");
  return /^(?:continua|sigue|reanuda|retoma) (?:donde (?:quedamos|quedaste|estabas)|desde donde (?:quedamos|quedaste)|lo (?:pendiente|anterior)|(?:con )?(?:el |la )?(?:presupuesto|borrador|tarea|operacion|evolucion|receta|agenda|ficha|proceso)(?: anterior| pendiente)?)(?: por favor)?$/.test(s);
}
export function safeChatInterruption(text:string){
  return resumeTask(text) || /^(?:niza )?(?:sube|baja|sigue bajando|sigue subiendo|muestra la agenda|lee mis aranceles|consulta mis precios)(?: por favor)?$/.test(normalizeHangUp(text));
}
export function relativeStep(args:Record<string,unknown>){
  const direction=args.direction;
  if(args.ref || !(direction==="down"||direction==="up"||direction==="left"||direction==="right"))return;
  return {direction,amount:"little"};
}
