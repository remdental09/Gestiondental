import { normalizeLabel } from "./live-labels.ts";

/**
 * Mapa de formularios de SpeakDent para Niza (21-dic-2026, Luis: «le cuesta reconocer los formularios… hay que darle la
 * estructura antes»). Complementa el mapa de pantallas (lib/speakdent-map.ts) con lo que hay dentro de cada ventana:
 *
 * 1. FIELD_NAMES: cómo le dice una persona a cada caja. En pantalla dice «Calle y número» y el profesional dice «dirección»;
 *    antes esa caja no se encontraba y, peor, el texto se pegaba en la caja anterior.
 * 2. NIZA_FORMS: qué cajas tiene cada formulario, con qué botón se abre y con cuál se guarda. Llega a Niza con la orden,
 *    antes de abrirlo (lib/niza-order-guide.ts).
 * 3. FormOutlineGate: al abrirse cualquier formulario, conocido o no, Niza recibe una sola vez sus cajas y botones reales
 *    (state.form), sin tener que mirar la pantalla.
 *
 * tests/niza-mapa-formularios.test.mjs comprueba los nombres contra el código y scripts/test-niza-form-map-browser.mjs
 * contra los formularios abiertos: si alguien renombra una caja, avisa.
 */

type FieldName = { box: RegExp; said: string[] };
/** `box` se compara con la etiqueta visible normalizada; `said` son otras formas de nombrarla, sin tildes.
 * El RUT no va aquí: «carnet» o «documento» saltarían la verificación de RUT dictado (lib/live-rut-guard.ts). */
export const FIELD_NAMES: FieldName[] = [
  { box: /^(numero de telefono|telefono( celular| movil)?|celular)$/, said: ["telefono celular", "numero de telefono", "numero de celular", "telefono", "celular", "movil", "fono", "whatsapp"] },
  { box: /^pais y codigo telefonico$/, said: ["codigo de pais", "codigo telefonico"] },
  { box: /^(correo( electronico)?|e ?mail)$/, said: ["correo electronico", "correo", "email", "e mail", "mail"] },
  { box: /^(calle y numero|direccion)$/, said: ["direccion", "domicilio", "calle"] },
  { box: /^block departamento u oficina$/, said: ["departamento", "depto", "dpto", "oficina", "block"] },
  { box: /^fecha de nacimiento$/, said: ["fecha de nacimiento", "nacimiento", "cumpleanos"] },
  { box: /^nombre( y apellidos?| del paciente)?$/, said: ["nombre completo", "nombre y apellido", "nombre"] },
  { box: /^genero$/, said: ["sexo"] },
  { box: /^nivel educacional$/, said: ["nivel de estudios", "estudios", "educacion", "escolaridad"] },
  { box: /^profesion u ocupacion$/, said: ["profesion", "ocupacion", "oficio"] },
  { box: /^prevision$/, said: ["prevision de salud", "sistema de salud", "isapre"] },
  { box: /^aseguradora$/, said: ["seguro complementario", "seguro dental", "seguro"] },
  { box: /^tratante$/, said: ["dentista tratante", "profesional tratante", "doctor tratante", "doctora tratante"] },
  { box: /^medicamentos de uso habitual$/, said: ["remedios", "medicinas"] },
  { box: /^cirugias previas$/, said: ["operaciones"] },
  { box: /^lugar de atencion$/, said: ["box", "sillon"] },
  { box: /^cantidad disponible$/, said: ["cantidad", "stock"] },
  { box: /^avisarme al llegar a$/, said: ["stock minimo", "cantidad minima", "minimo"] },
  { box: /^vencimiento del lote$/, said: ["fecha de vencimiento", "vencimiento", "caducidad"] },
];

const boxKey = (label: string) => normalizeLabel(label.replace(/\([^()]*\)/g, " "));
const saidKey = (name: string) => normalizeLabel(name).replace(/^(?:en )?(?:el |la |su )?(?:(?:campo|caja|casilla) (?:de |del )?(?:la |el )?)?/, "");

/** Busca por el nombre hablado cuando el visible no calzó: «celular» → «Número de teléfono». */
export function pickByFieldName<T extends { label: string }>(name: string, items: T[]): { match?: T; ambiguous?: string[] } {
  const said = saidKey(name);
  const group = FIELD_NAMES.find(item => item.said.includes(said));
  if (!group) return {};
  const hits = items.filter(item => group.box.test(boxKey(item.label)));
  return hits.length === 1 ? { match: hits[0] } : hits.length ? { ambiguous: hits.map(item => item.label) } : {};
}

/** Otros nombres con que se puede dictar una caja dentro de su formulario, sin pisar el título de otra caja. */
export function otherFieldNames(label: string, labels: string[]): string[] {
  const group = FIELD_NAMES.find(item => item.box.test(boxKey(label)));
  if (!group || labels.filter(other => group.box.test(boxKey(other))).length !== 1) return [];
  const others = labels.filter(other => other !== label).map(boxKey);
  return group.said.filter(said => said !== boxKey(label) && !others.some(other => other === said || other.startsWith(said + " ")));
}

export type NizaForm = {
  id: string;
  /** Título de la ventana, tal como se ve. */
  title: string;
  /** Raíces sin tildes de la orden que piden este formulario. */
  orden: string[];
  /** Botón que lo abre y dónde está. */
  button: string;
  where: string;
  /** Ventana previa que se abre primero en el celular y el botón con que se pasa al formulario. */
  via?: { title: string; button: string };
  /** Cajas en el orden de la pantalla, con su nombre visible. */
  fields: string[];
  save: string;
  /** Archivos donde viven esos nombres (los comprueba la prueba). */
  files: string[];
};

/** Formularios que fill_form abre solo (parámetro form). El paciente nuevo, las citas y las evoluciones tienen función propia. */
export const NIZA_FORMS: NizaForm[] = [
  {
    id: "editar_datos", title: "Editar datos del paciente",
    orden: ["editar datos", "edita los datos", "edita la ficha", "editar la ficha", "completa los datos", "completa la ficha", "completar la ficha", "completar los datos", "actualiza los datos", "actualiza la ficha", "llena los datos", "llenar los datos", "datos del paciente", "datos adicionales", "datos personales", "direccion", "domicilio", "comuna", "estado civil", "nacionalidad", "prevision", "fecha de nacimiento", "profesion", "ocupacion"],
    button: "Editar datos", where: "arriba de la ficha del paciente",
    fields: ["Nombre del paciente", "Fecha de nacimiento", "Tipo de documento", "RUN / RUT", "País y código telefónico", "Número de teléfono", "Correo electrónico", "Calle y número", "Block, departamento u oficina", "Comuna", "País", "Alergias", "Antecedentes", "Género", "Estado civil", "Profesión u ocupación", "Nacionalidad", "Nivel educacional", "Región", "Ciudad", "Tipo de paciente", "Institución", "Convenio", "Previsión", "Aseguradora", "Sucursal", "Tratante"],
    save: "Guardar",
    files: ["app/page.tsx", "components/patient-profile-fields.tsx", "components/country-phone-input.tsx", "components/patient-document-field.tsx"],
  },
  {
    id: "anamnesis", title: "Anamnesis médico-odontológica",
    orden: ["anamnesis"],
    button: "Anamnesis", where: "arriba de la ficha del paciente",
    via: { title: "Resumen de anamnesis", button: "Agregar antecedentes" },
    fields: ["Alergias", "Medicamentos de uso habitual", "Otras enfermedades", "Cirugías previas", "Hospitalizaciones", "Reacciones previas a anestesia", "Embarazo / lactancia", "Tabaco", "Alcohol", "Última visita al dentista", "Antecedentes odontológicos", "Observaciones"],
    save: "Guardar anamnesis",
    files: ["components/anamnesis-dialog.tsx"],
  },
  {
    id: "nuevo_material", title: "Agregar material",
    orden: ["nuevo material", "agrega un material", "agregar material", "agrega material", "al inventario"],
    button: "Nuevo material", where: "en la sección Inventario",
    fields: ["Nombre del material", "Detalle o presentación", "Categoría", "Unidad de control", "Cantidad disponible", "Avisarme al llegar a", "Vencimiento del lote", "Ubicación"],
    save: "Guardar material",
    files: ["components/inventory-panel.tsx"],
  },
];
export const NIZA_FORM_IDS = NIZA_FORMS.map(form => form.id);

export const formById = (id: unknown): NizaForm | undefined => NIZA_FORMS.find(form => form.id === id);
export const formByTitle = (title: string): NizaForm | undefined => NIZA_FORMS.find(form => normalizeLabel(form.title) === normalizeLabel(title));

/** Estructura del formulario que pide la orden, para la guía por orden. Vacío si la orden no pide ninguno. */
export function formGuideForOrder(order: string): string {
  const text = " " + normalizeLabel(order.slice(0, 400)) + " ";
  const form = NIZA_FORMS.find(item => item.orden.some(words => text.includes(" " + words + " ")));
  if (!form) return "";
  return `Formulario «${form.title}» (${form.where}): ábrelo y llénalo en una sola llamada, fill_form con form=${form.id} y lo dictado. Cajas: ${form.fields.join("; ")}. Se guarda con «${form.save}». No mires la pantalla antes.`;
}

/** Formulario abierto, tal como está en pantalla. No lleva lo escrito en las cajas, solo si están llenas y qué casillas están marcadas. */
export type FormOutline = { title: string; boxes: string[]; choices?: string[]; buttons: string[]; empty: string[]; key: string };
export type FormNews = { title: string; id?: string; boxes?: string[]; choices?: string[]; buttons?: string[]; known?: true; empty?: string[]; how?: string };

/** Entrega la estructura una vez por formulario y llamada; al volver a abrirlo solo recuerda qué cajas están vacías. */
export class FormOutlineGate {
  private seen = new Set<string>();
  private open = "";
  clear() { this.seen.clear(); this.open = ""; }
  next(outline: FormOutline | null, full = false): FormNews | undefined {
    if (!outline) { this.open = ""; return undefined; }
    const { key, title, boxes, choices, buttons, empty } = outline;
    if (!full && key === this.open) return undefined;
    const known = this.seen.has(key);
    this.open = key;
    this.seen.add(key);
    if (known && !full) return { title, known: true, empty };
    const id = formByTitle(title)?.id;
    return { title, ...(id ? { id } : {}), boxes, ...(choices?.length ? { choices } : {}), buttons, how: boxes.length ? "Estas son todas las cajas y botones, también los que están más abajo: llena con fill_form y pulsa con press_button, sin mirar ni desplazar la pantalla." : "Esta ventana no tiene cajas, solo estos botones: pulsa con press_button y ciérrala con close_window." };
  }
}
