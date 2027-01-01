/** La respuesta se interpreta completa, antes de recortar una orden para un motor.
 * No otorga permisos. Solo el coordinador conoce la pregunta, su revisión y el turno.
 * undefined deja las órdenes con objeto («guárdala», «envíalo al paciente») a su contexto. */
export type Consent="accept"|"deny"|"ambiguous";

const agreement=/\b(?:(?:yo )?(?:te )?(?:lo |la )?(?:autorizo|apruebo|confirmo)|autorizad[ao]|aprobad[ao]|confirmad[ao]|(?:(?:yo )?(?:te )?doy|tienes) mi (?:autorizacion|aprobacion|permiso)|cuenta con mi (?:autorizacion|aprobacion|permiso)|claro que si|por supuesto que si|de acuerdo|afirmativo|acepto|adelante|procede|hazlo|dale|si|ok|okey|okay)\b/g;
const courtesy=/\b(?:niza|muchas gracias|gracias|por favor|porfa|perfecto|correcto|exacto|esta bien|claro|ya)\b/g;
const refusal=/\b(?:(?:no|nunca|jamas|ni) (?:(?:yo|te|lo|la|le|se|esta|quiero|que|doy|mi|tienes|por|favor) )*(?:autoriz\w*|autoric\w*|aprueb\w*|aprobad[ao]|aprobacion|permiso|acepto|confirmo)|(?:retiro|revoco|anulo) (?:mi |la |el )?(?:autorizacion|permiso|aprobacion)|sin mi (?:autorizacion|permiso))\b/;

export function universalConsent(text:string):Consent|undefined {
  if(!text.trim())return;
  if(text.length>=600)return "ambiguous";
  const raw=text.toLowerCase().normalize("NFC");
  const said=raw.normalize("NFD").replace(/\p{M}/gu,"").replace(/[^\p{L}\p{N}]+/gu," ").trim();
  if(refusal.test(said))return "deny";
  // «autorizó» no es «autorizo». Tampoco vale citar, consultar, mirar o diferir.
  if(/(?:^|[^\p{L}])(?:autorizó|confirmó|aceptó)(?!\p{L})|["«»“”‘’']/u.test(raw)||
     /\b(?:muestr\w*|ensenam\w*|quiero ver|dejame ver|para ver|antes de|mas tarde|mas rato|otro dia|siempre que|solo si|si es que|tal vez|quizas?|no estoy segur[ao])\b/.test(said))return "ambiguous";
  // Un segundo «si» con condición no se puede recortar a un primer «sí».
  if(/\bsi\s+(?:est[aá]s?|hay|puedes|queda|corresponde|resulta|funciona|quieres|cuesta|vale|fuera|es|crees|tiene|todo|se|t[uú]|el|ella)(?!\p{L})/u.test(raw)||
     /\bsi si /.test(said)&&!/^si si (?:por favor|gracias|dale|adelante|hazlo|autorizad[ao]|autorizo)$/.test(said))return "ambiguous";
  const rest=said.replace(agreement," ");
  if(rest!==said&&!rest.replace(courtesy," ").trim()){
    if(/[¿?]/.test(raw)||/\b(?:autorizo|autorizad[ao]|apruebo|aprobad[ao]|confirmo|confirmad[ao]|acepto|permiso|autorizacion|aprobacion) si$/.test(said)&&!/\bsí\s*[.!]*$/u.test(raw))return "ambiguous";
    return "accept";
  }
  // Un consentimiento explícito con más contenido puede cambiar el objeto o el alcance.
  if(/\b(?:autoriz\w*|autoric\w*|apruebo|aprobad[ao]|mi permiso|mi aprobacion)\b/.test(said))return "ambiguous";
}
