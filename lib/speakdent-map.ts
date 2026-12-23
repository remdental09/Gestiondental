/**
 * Mapa de pantallas de SpeakDent: fuente única de las secciones del menú y las pestañas de la ficha.
 *
 * SpeakDent no tiene rutas web por pantalla: es una sola página que cambia de sección. Este mapa hace de «tabla de
 * rutas»: el menú (app/page.tsx), las pestañas de la ficha, las funciones de navegación de Niza (lib/live-navigation.ts)
 * y su manual salen de aquí, así que agregar o renombrar una pantalla en un solo lugar mantiene todo alineado.
 * Niza solo puede ir a un destino de esta lista; si pide otro, la app le responde con los destinos válidos.
 *
 * Para agregar una pantalla: súmala aquí (id tal como se ve, para qué sirve y cómo la suele pedir el profesional),
 * dale un ícono en el menú de app/page.tsx y corre `npm run check`.
 */

export type SpeakdentScreen = {
  /** Nombre visible en el menú, o valor interno de la pestaña de la ficha. */
  id: string;
  /** Texto visible (en las secciones coincide con id). */
  label: string;
  /** Para qué sirve, en una frase corta. */
  purpose: string;
  /** Otras formas de pedirla (sin tildes da igual). */
  aliases: string[];
  /** Ruta en la barra del navegador (`/?seccion=…`), si la pantalla tiene una; la usa lib/app-url.ts. */
  slug?: string;
};

const section = (id: string, purpose: string, aliases: string[] = [], slug?: string, label = id): SpeakdentScreen => ({ id, label, purpose, aliases, ...(slug ? { slug } : {}) });
const tab = (id: string, label: string, purpose: string, aliases: string[] = [], slug?: string): SpeakdentScreen => ({ id, label, purpose, aliases, ...(slug ? { slug } : {}) });

/** Secciones del menú, en el orden en que se ven. */
export const SPEAKDENT_SECTIONS = [
  section("Inicio", "citas del día, dictado rápido y avisos", ["portada", "principal", "home", "pantalla principal"]),
  section("Resumen", "cifras rápidas de la sesión: pacientes, citas y evoluciones", [], "resumen"),
  section("Dashboard", "gráficos de producción, confirmaciones y citas", ["estadisticas", "graficos", "panel"], "dashboard"),
  section("Pacientes", "buscar y abrir fichas, «Nuevo paciente» y «Preingreso»", ["lista de pacientes", "fichas", "buscador"], "pacientes"),
  section("Agenda", "citas por día y box o por semana; agendar, mover y confirmar", ["calendario", "citas", "horas"], "agenda"),
  section("Controles", "controles y seguimientos programados de pacientes", ["seguimientos", "reevaluaciones"], "controles"),
  section("Presupuestos", "presupuestos de todos los pacientes (revisión humana)", ["planes de tratamiento", "cotizaciones"], "presupuestos"),
  section("Caja", "apertura, cierre, arqueo y gastos del día", ["arqueo"], "caja"),
  section("Finanzas y Auditoría", "informe financiero, cartera, ingresos y gastos, conciliación y registro de actividad", ["finanzas","auditoria general","auditoria financiera","rentabilidad","liquidaciones","conciliacion bancaria"], "finanzas"),
  section("Pagos", "abonos y pagos registrados; enlaces de cobro", ["abonos", "cobros"]),
  section("Imagenología recibida", "radiografías e informes recibidos por correo, pendientes de asignar", ["imagenes recibidas", "radiografias recibidas", "bandeja de imagenes"]),
  // Nombre visible pedido por Luis (22-dic-2026). El id interno sigue igual.
  section("Exámenes y pases", "exámenes médicos, pases y dispositivos médicos recibidos, pendientes de asignar", ["dispositivos medicos", "examenes", "pases", "interconsultas", "examenes medicos"], undefined, "Exámenes, pases y dispositivos médicos"),
  section("Aranceles", "precios y prestaciones propias", ["precios", "prestaciones", "valores"]),
  section("Configuración", "clínica, equipo, perfil, conexiones y consumo de Niza", ["ajustes", "configuracion", "perfil"], "configuracion"),
  // En el menú se llama «Últimos documentos emitidos» (17-dic-2026, Luis): es lo que muestra sin paciente elegido. El id interno sigue igual.
  section("Documentación", "últimos documentos emitidos y crear recetas, órdenes, certificados y consentimientos", ["documentos", "recetas", "certificados", "consentimientos"], "documentos", "Últimos documentos emitidos"),
  section("Inventario", "insumos y stock de la clínica", ["stock", "insumos"]),
] as const satisfies readonly SpeakdentScreen[];

/** Pestañas de la ficha clínica, en el orden en que se ven. */
export const SPEAKDENT_PATIENT_TABS = [
  tab("evoluciones", "Evoluciones", "notas de cada atención; dictar y comprimir/expandir", ["evolucion", "notas", "atenciones"], "evolucion"),
  tab("historial", "Historial", "línea de tiempo de la ficha", ["linea de tiempo", "historia"], "historial"),
  tab("odontograma", "Odontograma", "estado de cada pieza y sus caras", ["dientes", "piezas"], "odontograma"),
  tab("periodontograma", "Periodontograma", "sondaje, sangrado, movilidad y EPB", ["periodontal", "perio", "sondaje"], "periodontograma"),
  tab("imagenes", "Imagenología", "radiografías, fotos, tomografías y exámenes asociados", ["imagenologia", "radiografias", "rx", "fotos", "tomografias", "imagenes"], "imagenes"),
  tab("cadcam", "CAD/CAM", "escaneos 3D y diseños", ["cad cam", "escaneos", "stl"]),
  tab("productos", "Productos", "trazabilidad de implantes, injertos y materiales", ["trazabilidad", "lotes"]),
  tab("endodoncia", "Endodoncia", "casos de endodoncia y endograma", ["endo", "conductos"]),
  tab("implantologia", "Implantología", "implantes del paciente", ["implantes"]),
  tab("ortodoncia", "Ortodoncia", "controles y arcos de ortodoncia", ["orto", "brackets"]),
  tab("presupuestos", "Presupuestos", "presupuestos del paciente (revisión humana)", ["presupuesto", "plan de tratamiento"], "presupuesto"),
  tab("pagos", "Pagos", "abonos del paciente", ["abonos", "pago"]),
  tab("aranceles", "Aranceles", "precios aplicados a este paciente", ["arancel"]),
] as const satisfies readonly SpeakdentScreen[];

export type SpeakdentSection = (typeof SPEAKDENT_SECTIONS)[number]["id"];
export type SpeakdentPatientTab = (typeof SPEAKDENT_PATIENT_TABS)[number]["id"];

export const SECTION_IDS = SPEAKDENT_SECTIONS.map(item => item.id) as SpeakdentSection[];
export const PATIENT_TAB_IDS = SPEAKDENT_PATIENT_TABS.map(item => item.id) as SpeakdentPatientTab[];

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim();

function resolve<T extends SpeakdentScreen>(list: readonly T[], value: unknown): T["id"] | null {
  if (typeof value !== "string") return null;
  const key = plain(value.slice(0, 60));
  if (!key) return null;
  const hit = list.find(item => plain(item.id) === key || plain(item.label) === key) ?? list.find(item => item.aliases.some(alias => plain(alias) === key));
  return hit ? hit.id : null;
}

/** Sección del mapa que corresponde a lo pedido (nombre exacto, sin tildes o alias); null si no existe. */
export const resolveSection = (value: unknown): SpeakdentSection | null => resolve(SPEAKDENT_SECTIONS, value);
/** Pestaña de la ficha que corresponde a lo pedido (valor interno, nombre visible o alias); null si no existe. */
export const resolvePatientTab = (value: unknown): SpeakdentPatientTab | null => resolve(SPEAKDENT_PATIENT_TABS, value);

/** Ruta visible de cada pantalla; las que no tienen una propia se abren desde Inicio. */
export const sectionRoute = (item: SpeakdentScreen) => (item.slug ? `/?seccion=${item.slug}` : item.id === "Inicio" ? "/" : "—");
export const patientTabRoute = (item: SpeakdentScreen) => (item.slug === "evolucion" ? "/?paciente=ID" : item.slug ? `/?paciente=ID&seccion=${item.slug}` : "—");

/** Nombre visible de una sección del menú (el id interno puede ser otro). */
export const sectionLabel = (id: string) => SPEAKDENT_SECTIONS.find(item => item.id === id)?.label ?? id;

export const patientTabLabel = (id: string) => SPEAKDENT_PATIENT_TABS.find(item => item.id === id)?.label ?? id;

/** Mapa corto para las instrucciones de Niza: solo los nombres. El para qué de cada uno va en las funciones (SECTION_GUIDE). */
export const SPEAKDENT_MAP_INSTRUCTION =
  "Mapa de SpeakDent (únicos destinos). Menú, con open_section: " + SPEAKDENT_SECTIONS.map(item => item.id).join(", ") +
  ". Pestañas de la ficha, con open_patient_record y tab: " + SPEAKDENT_PATIENT_TABS.map(item => item.id).join(", ") + ".";

/** Para qué sirve cada destino, en la descripción del parámetro de la función (no infla el prompt de conversación). */
export const SECTION_GUIDE = SPEAKDENT_SECTIONS.map(item => `${item.id}: ${item.purpose}`).join(". ");
export const PATIENT_TAB_GUIDE = SPEAKDENT_PATIENT_TABS.map(item => `${item.id} (${item.label}): ${item.purpose}`).join(". ");

/** Tabla legible del mapa para docs/NIZA-MANUAL.md. */
export function speakdentMapMarkdown(): string[] {
  const cell = (text: string) => text.replace(/\|/g, "\\|");
  const lines = ["## Mapa de pantallas", "", "Generado desde `lib/speakdent-map.ts`. Niza solo puede ir a estos destinos. «—» = sin ruta propia en la barra del navegador (se abre desde el menú).", "", "### Menú (`open_section`)", "", "| Sección | Ruta | Para qué sirve | También se pide como |", "| --- | --- | --- | --- |"];
  for (const item of SPEAKDENT_SECTIONS) lines.push(`| ${item.id} | \`${sectionRoute(item)}\` | ${cell(item.purpose)} | ${item.aliases.join(", ")} |`);
  lines.push("", "### Pestañas de la ficha (`open_patient_record`, `tab`)", "", "| tab | Se ve como | Ruta | Para qué sirve | También se pide como |", "| --- | --- | --- | --- | --- |");
  for (const item of SPEAKDENT_PATIENT_TABS) lines.push(`| \`${item.id}\` | ${item.label} | \`${patientTabRoute(item)}\` | ${cell(item.purpose)} | ${item.aliases.join(", ")} |`);
  return lines;
}
