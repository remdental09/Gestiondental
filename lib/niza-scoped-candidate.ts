// Funciones puras de la propuesta 1353. No se ejecutan herramientas.
export function isStopUiOrder(text: string): boolean {
  return /^(?:(?:niza|nisa|nissa|nizza|oye|por favor|porfa) )*(?:detente|para|pausa|alto|yo lo hago|yo sigo|para el scroll|pausa el scroll|deten el scroll|deten el desplazamiento|no (?:hagas nada|sigas|continues|toques nada|hagas nada mas)|espera(?:me)?(?: un (?:momento|segundo|minuto|poco))?|deja todo como esta)(?: (?:por favor|porfa|ahora|niza))?$/.test(normalizeHangUp(text));
}

import { normalizeHangUp } from "./live-hangup.ts";
import { directDraftView } from "./live-show-phrase.ts";
import { declinesClinicalWrite } from "./live-voice-confirm.ts";
import { retractsOrder } from "./niza-order-stop.ts";


import {isBudgetDisplayRequest} from "./niza-budget-presentation.ts";
const fold=(s:string)=>s.normalize("NFD").replace(/\p{M}/gu,"").toLowerCase().replace(/[^a-z0-9]+/g," ").trim();

// Redirigir solo la visualización de un único borrador, sin trasladar referencias de pantalla.
export function draftViewRoute(name:string,raw:string,text:string,patient:unknown,owner:number|null,id:string|null){
  if(!["show_budget_draft","get_budget_draft","list_budget_drafts","list_patient_budgets","open_budget_draft","resume_budget_draft","look_at_screen","list_buttons","find_ui_element","get_screen_state"].includes(name)||
    !owner||!id||patient!=null&&patient!==owner||!isBudgetDisplayRequest(text,true))return;
  const order=fold(text);
  if(!/^(?:niza )?(?:por favor )?(?:vuelve a mostrarme|vuelve a mostrar|muestra(?:me|melo|lo)?|ensena(?:me|melo|lo)?|abre(?:me|lo)?|quiero ver)(?: de nuevo| otra vez)?(?: (?:el |este |mi )?(?:borrador|presupuesto|cotizacion)(?: actual| en curso)?)?(?: en pantalla)?(?: de nuevo| otra vez)?(?: por favor)?$/.test(order))return;
  try{
    const args=JSON.parse(raw||"{}");
    if(!args||typeof args!=="object"||Array.isArray(args)||args.patientId!=null&&args.patientId!==owner||
       args.draftId!=null&&args.draftId!==id||Object.keys(args).some(k=>!["draftId","patientId","query","limit","offset"].includes(k))||
       args.offset||args.query&&!/^(?:el )?(?:borrador|presupuesto|cotizacion)(?: actual)?$/.test(fold(String(args.query))))return;
    return {name:"show_budget_draft",arguments:JSON.stringify({patientId:owner,draftId:id})};
  }catch{return;}
}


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


type Data=Record<string,unknown>;
const positive=(v:unknown)=>typeof v==="number"&&Number.isSafeInteger(v)&&v>0;
export function contradictory(v:Data){
  return !!(v.error||v.blocked||v.uncertain||v.verificationFailed||v.verificationUnavailable||
    v.partial===true||v.cancelled===true||v.pending||v.failed||v.inProgress||v.ok===false||
    v.success===false||v.done===false||v.verified===false||v.executed===false&&!v.previouslyVerified);
}
export function verifiedMark(v:Data){
  const failed=Array.isArray(v.failed)?v.failed.length>0:v.failed;
  return v.saved===true&&v.verified===true&&!contradictory({...v,failed})&&
    (v.total==null?v.applied==null||positive(v.applied):positive(v.total)&&v.total===v.applied);
}
export function pendingClinicalSpeech(name:string,final:boolean,fresh:boolean,quiet:boolean,contradicted:boolean){
  return (name==="save_clinical_review"||name==="mark_teeth")&&
    (contradicted||fresh||!final&&!quiet);
}