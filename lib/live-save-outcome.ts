// Resultado de pulsar un botón de guardar en un formulario, leído de la pantalla (no de la base):
// el formulario se cerró = la app lo aceptó; sigue abierto con aviso o campos pendientes = no guardó.
// Es una señal de pantalla, no una relectura del dato: por eso no dice «verified», dice «closed».
import { normalizeLabel } from "./live-labels.ts";

const SAVE_BUTTON = /^(guardar|guardar y cerrar|guardar cambios|guardar ficha|guardar datos|crear|crear ficha|crear paciente|agendar|agendar cita|registrar|aplicar|actualizar|aceptar y guardar|confirmar cita)$/;
/** ¿El botón guarda un formulario? (por su texto; los destructivos tienen su propio flujo de confirmación) */
export const isSaveButton = (label: string): boolean => SAVE_BUTTON.test(normalizeLabel(label).replace(/[.!]+$/, ""));

export type SaveScreen = { hadDialog: boolean; stillOpen: boolean; alerts: string[]; pendingFields: string[] };
export type SaveOutcome = { submitted: true; closed: boolean; done: boolean; message: string; alerts?: string[]; pendingFields?: string[] };

/** Qué dice la pantalla tras pulsar guardar. Sin ventana (formulario en la página) no se puede saber si cerró. */
export function saveOutcome(screen: SaveScreen): SaveOutcome {
  const alerts = screen.alerts.filter(Boolean), pendingFields = screen.pendingFields.filter(Boolean);
  if (alerts.length || pendingFields.length) {
    return { submitted: true, closed: !screen.stillOpen, done: false, ...(alerts.length ? { alerts } : {}), ...(pendingFields.length ? { pendingFields } : {}),
      message: "Pulsé guardar, pero la pantalla muestra " + (alerts.length ? "un aviso: «" + alerts[0] + "»" : "campos pendientes: " + pendingFields.join(", ")) + ". No digas que quedó guardado; corrige eso y vuelve a pulsar." };
  }
  if (screen.hadDialog && !screen.stillOpen) return { submitted: true, closed: true, done: true, message: "Pulsé guardar y el formulario se cerró sin avisos. Dilo así: «lo guardé» (la pantalla lo aceptó); no digas «verificado» salvo que lo hayas releído con la función de lectura." };
  if (screen.hadDialog) return { submitted: true, closed: false, done: false, message: "Pulsé guardar, pero el formulario sigue abierto y no muestra aviso. No confirmes que guardó: revisa con get_screen_state o espera un momento y vuelve a mirar." };
  return { submitted: true, closed: false, done: false, message: "Pulsé guardar. No hay ventana que se cierre, así que no puedo comprobarlo en pantalla: relee el dato con la función de lectura antes de decir que quedó guardado." };
}
