/**
 * Glosario clínico ampliado del dictado (dic-2026): términos que el profesional dicta a diario y que el
 * transcriptor no conocía (desdentado/edéntulo, prótesis y restauradora, biomateriales, implantes,
 * instrumental de endodoncia y fármacos de uso odontológico). Solo términos y variantes, sin definiciones.
 *
 * Sirve para dos cosas: pistas del transcriptor (keywords) y vocabulario de la redacción. No agrega
 * tratamientos, dosis ni diagnósticos: la conducta clínica siempre viene de lo que dictó el profesional.
 * Para agregar un término: sumarlo al grupo que corresponda, escrito como debe quedar en la ficha.
 */
export const CLINICAL_GLOSSARY = {
  desdentado_y_reborde: [
    "edéntulo", "edéntula", "edéntulo parcial", "edéntulo total", "paciente edéntulo", "edentulismo",
    "edentulismo parcial", "edentulismo total", "desdentado", "desdentada", "desdentado parcial", "desdentado total",
    "desdentamiento", "desdentamiento parcial", "desdentamiento total", "brecha edéntula", "brecha desdentada",
    "zona edéntula", "reborde edéntulo", "reborde alveolar", "reborde residual", "reabsorción del reborde",
  ],
  restauradora_y_adhesion: [
    "vidrio ionómero", "ionómero de vidrio", "vidrio ionómero modificado con resina", "ionómero de vidrio de alta densidad",
    "resina bulk fill", "resina fluida", "resina nanohíbrida", "grabado ácido", "grabado ácido total", "autograbado",
    "ácido fosfórico", "adhesivo universal", "adhesivo autograbante", "fotopolimerización", "fotocurado",
    "dique de goma", "clamp", "matriz", "matriz seccional", "cuña", "base cavitaria", "liner",
  ],
  protesis_fija_y_removible: [
    "corona metal cerámica", "corona de zirconio", "corona de disilicato de litio", "disilicato de litio", "e.max",
    "corona libre de metal", "carillas", "carillas de porcelana", "carillas de resina", "puente de tres piezas",
    "perno muñón", "perno muñón colado", "poste de fibra", "poste de fibra de vidrio", "reconstrucción con poste",
    "provisorio", "corona provisoria", "provisorio de acrílico", "hilo retractor", "retracción gingival", "doble hilo",
    "impresión definitiva", "impresión preliminar", "silicona por adición", "silicona por condensación", "poliéter",
    "alginato", "cubeta individual", "registro de mordida", "arco facial", "prueba de metal", "prueba de bizcocho",
    "cemento de resina", "cemento resinoso dual", "cemento de ionómero", "cementación definitiva", "cementación provisoria",
    "rodetes de cera", "enfilado de dientes", "prueba de enfilado", "rebasado", "rebase", "acondicionador de tejidos",
    "retenedor", "gancho", "conector mayor", "placa base", "dimensión vertical", "relación céntrica",
  ],
  implantes_y_regeneracion: [
    "implante oseointegrado", "oseointegración", "fresado", "fresa piloto", "estabilidad primaria", "torque de inserción",
    "Newton centímetro", "ISQ", "tornillo de cobertura", "tapa de cierre", "pilar de cicatrización", "tornillo cicatrizador",
    "pilar protésico", "pilar multiunit", "transfer", "análogo", "corona atornillada", "corona cementada",
    "carga inmediata", "segunda fase", "conexión cónica", "hexágono externo", "hexágono interno", "cono morse",
    "injerto óseo", "xenoinjerto", "aloinjerto", "autoinjerto", "Bio-Oss", "membrana de colágeno", "membrana reabsorbible",
    "regeneración ósea guiada", "elevación de seno", "elevación de seno abierta", "elevación de seno cerrada",
    "preservación alveolar", "fibrina rica en plaquetas", "PRF", "periimplantitis", "mucositis periimplantaria",
  ],
  endodoncia_instrumental: [
    "MTA", "agregado trióxido mineral", "Biodentine", "biocerámico", "ProTaper", "ProTaper Gold", "ProTaper Next",
    "WaveOne Gold", "Reciproc", "limas K", "limas Hedström", "lima de pasaje", "lima apical maestra", "glide path",
    "cono maestro", "conos accesorios", "condensación lateral", "onda continua", "AH Plus", "cemento sellador biocerámico",
    "conducto mesiovestibular", "conducto distovestibular", "conducto palatino", "conducto mesiolingual", "conducto distal",
  ],
  imagenologia: [
    "cone beam", "tomografía cone beam", "scanner cone beam", "CBCT", "tomografía computarizada de haz cónico",
  ],
  farmacos_odontologicos: [
    "amoxicilina", "amoxicilina con ácido clavulánico", "clindamicina", "azitromicina", "metronidazol",
    "ibuprofeno", "ketoprofeno", "paracetamol", "naproxeno", "ketorolaco", "diclofenaco", "nimesulida",
    "dexametasona", "betametasona", "tramadol", "clorhexidina al 0,12 %", "lidocaína al 2 %", "mepivacaína",
    "prilocaína", "bupivacaína", "articaína al 4 %", "epinefrina", "vasoconstrictor", "anestesia infiltrativa",
    "anestesia troncular", "técnica intraligamentosa",
  ],
} as const;

/**
 * Formas habladas que el transcriptor puede escribir pegadas o deformadas, y cómo deben quedar en la ficha.
 * Se usan en las instrucciones (no en keywords, para no inducir la forma errónea).
 */
export const SPOKEN_FORMS: ReadonlyArray<readonly [heard: string, written: string]> = [
  ["vidrionómero / vidrio nómero / vidrionomero", "vidrio ionómero"],
  ["edentulo / edéntulo / dentulo", "edéntulo"],
  ["desdentamiento / des dentamiento", "desdentamiento"],
  ["disilicato / di silicato", "disilicato de litio"],
  ["bio dentina / biodentin", "Biodentine"],
  ["bioos / bio os", "Bio-Oss"],
  ["pro taper / protayper", "ProTaper"],
  ["wave one", "WaveOne Gold"],
  ["eimax / emax / e max", "e.max"],
  ["newton centímetro / newtons centímetro", "Ncm (Newton centímetro)"],
  ["con bim / cone bim / cono bim / con beam / cono beam / conbim / com bim / kon bim", "cone beam"],
  ["ce be ce te / se be se te / cebecete / ce be te ce", "CBCT"],
];

/**
 * Términos en inglés que se dictan tal cual y Niza debe escribir igual (dic-2026: Luis pidió «cone beam»).
 * Va en las instrucciones de la voz y de la delegación de Niza (app/api/live/session/route.ts, lib/niza-instructions.ts).
 */
export const NIZA_VOCABULARY_INSTRUCTION = "Vocabulario: «cone beam» (tomografía de haz cónico, CBCT) se dice en inglés y se escribe así, «cone beam», aunque suene «con bim», «cono bim» o «con beam»; no lo traduzcas ni lo cambies por «cono». «CBCT» se escribe en mayúsculas aunque suene «ce be ce te».";

export function spokenFormsPrompt(): string {
  return `Formas habladas frecuentes (se escuchan pegadas o deformadas): ${SPOKEN_FORMS.map(([heard, written]) => `«${heard}» = «${written}»`).join("; ")}. Escribe la forma correcta solo cuando el contexto sea odontológico. «Newtons» solos (fuerza) no son «Ncm» (torque): no agregues la unidad de torque si no se dictó «centímetro».`;
}
