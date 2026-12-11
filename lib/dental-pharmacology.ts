/**
 * Núcleo farmacológico odontológico ampliado para Chile, calculadoras deterministas por peso
 * (suspensiones pediátricas y tubos de anestesia local de 1,8 mL) y guía por escenario clínico.
 *
 * Regla fundamental: Niza nunca calcula dosis de memoria ni prescribe por su cuenta.
 * Toda sugerencia incluye su fuente clínica verificable y se cruza con evaluateDrugSafety().
 */
import { evaluateDrugSafety, type PatientSafetyInput, type SafetyAlert } from "./drug-safety.ts";
import type { DoseBand, NucleoDrug } from "./vademecum.ts";

const fold = (value: string) =>
  value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[^a-z0-9+%.\s/-]/g, " ").replace(/\s+/g, " ").trim();

/**
 * Fármacos esenciales de práctica odontológica diaria en Chile que complementan las 15 fichas SDCEP.
 * Cada entrada declara su fuente oficial (MINSAL Chile, AHA, SDCEP, ADA/FDA).
 */
export const EXTENDED_DENTAL_DRUGS: NucleoDrug[] = [
  {
    id: "amoxicilina-clavulanico-oral",
    principio: "Amoxicilina + ácido clavulánico",
    via: "oral",
    forma: "comprimidos 875/125 mg o 500/125 mg; suspensión pediátrica 400/57 mg en 5 mL o 250/62,5 mg en 5 mL",
    indicacion: "Infección odontogénica moderada a severa, fracaso a amoxicilina sola o sospecha de productores de betalactamasa",
    adulto: {
      dosis: "875 mg / 125 mg (o 500 mg / 125 mg cada 8 h)",
      frecuencia: "cada 12 horas (régimen 875/125 mg)",
      duracion: "5 a 7 días (revaluar a las 48–72 h)",
      cantidad: "10 a 14 comprimidos",
      maximo24h: "1.750 mg de amoxicilina / 250 mg de ácido clavulánico (en formulación 875/125)",
    },
    pediatrico: [
      { edad: "3 meses–11 años", dosis: "25 a 45 mg/kg/día (calculado sobre amoxicilina)", frecuencia: "dividido cada 12 horas (suspensión 400/57 mg por 5 mL)" },
      { edad: "12–17 años (≥ 40 kg)", dosis: "875/125 mg o 500/125 mg", frecuencia: "cada 12 h (875/125) o cada 8 h (500/125)" },
    ],
    grave: "En celulitis odontogénica o compromiso sistémico sin control local: hasta 45 mg/kg/día en niños (máx. dosis de adulto) y derivación si hay compromiso de espacios profundos.",
    contraindicaciones: [
      "Alergia a penicilinas o betalactámicos",
      "Antecedente de ictericia o disfunción hepática asociada a amoxicilina-clavulánico",
    ],
    precauciones: [
      "Tomar al inicio de las comidas para mejorar tolerancia digestiva y absorción del clavulanato",
      "Mayor incidencia de diarrea que amoxicilina sola; precaución en hepatopatía",
    ],
    fuente: {
      titulo: "Guía Clínica GES Urgencias Odontológicas Ambulatorias (MINSAL Chile) / ADA Antibiotic Guideline",
      url: "https://diprece.minsal.cl/le-informamos/auge/acceso-guias-clinicas/guias-clinicas-desarrolladas-utilizando-manual-metodologico/",
    },
  },
  {
    id: "azitromicina-oral",
    principio: "Azitromicina",
    via: "oral",
    forma: "comprimidos 500 mg; suspensión oral 200 mg/5 mL",
    indicacion: "Infección odontogénica en pacientes alérgicos a penicilinas (sin interacción CYP3A4 con estatinas/warfarina que sí tiene claritromicina)",
    adulto: {
      dosis: "500 mg",
      frecuencia: "1 vez al día (cada 24 horas)",
      duracion: "3 días (o 500 mg día 1 seguido de 250 mg días 2 a 5 según guía ADA)",
      cantidad: "3 comprimidos de 500 mg",
      maximo24h: "500 mg",
    },
    pediatrico: [
      { edad: "6 meses–17 años", dosis: "10 mg/kg una vez al día (máx. 500 mg/día)", frecuencia: "cada 24 horas por 3 días" },
    ],
    contraindicaciones: [
      "Hipersensibilidad a azitromicina, eritromicina u otros macrólidos",
    ],
    precauciones: [
      "Precaución en prolongación conocida del intervalo QT o arritmias",
      "A diferencia de claritromicina, no inhibe significativamente CYP3A4",
    ],
    fuente: {
      titulo: "ADA Guideline on Antibiotic Use for Dental Pain and Intra-Oral Swelling / MINSAL Chile",
      url: "https://www.ada.org/resources/research/science-and-research-institute/evidence-based-dental-research/antibiotics-for-dental-pain-and-swelling",
    },
  },
  {
    id: "cefadroxilo-oral",
    principio: "Cefadroxilo",
    via: "oral",
    forma: "cápsulas o comprimidos 500 mg; suspensión oral 250 mg/5 mL",
    indicacion: "Alternativa en infección odontogénica cuando hay intolerancia no anafiláctica a otros esquemas (evitar si hubo anafilaxia a penicilina)",
    adulto: {
      dosis: "500 mg (hasta 1 g en infecciones más extensas)",
      frecuencia: "cada 12 horas",
      duracion: "5 a 7 días",
      cantidad: "10 a 14 cápsulas",
      maximo24h: "2 g",
    },
    pediatrico: [
      { edad: "1–17 años", dosis: "30 mg/kg/día (máx. 1 g/día)", frecuencia: "dividido cada 12 horas" },
    ],
    contraindicaciones: [
      "Alergia a cefalosporinas",
      "Antecedente de anafilaxia, angioedema o urticaria inmediata por penicilinas (comparte cadena lateral con amoxicilina)",
    ],
    precauciones: [
      "Ajustar intervalo en insuficiencia renal moderada a severa",
    ],
    fuente: {
      titulo: "Formulario Nacional de Medicamentos / Guía MINSAL Chile",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "profilaxis-endocarditis-aha",
    principio: "Profilaxis de endocarditis infecciosa",
    via: "oral",
    forma: "dosis única 30 a 60 minutos antes del procedimiento dental invasivo",
    indicacion: "Solo pacientes de alto riesgo cardíaco (válvula protésica, endocarditis previa, cardiopatía congénita cianótica no reparada) ante manipulación gingival/periapical o perforación de mucosa",
    adulto: {
      dosis: "Estándar: Amoxicilina 2 g VO. Alérgico a penicilina: Azitromicina 500 mg o Claritromicina 500 mg VO (o Cefalexina 2 g si no hubo anafilaxia/angioedema)",
      frecuencia: "dosis única 30 a 60 minutos antes de la atención",
      duracion: "1 sola toma",
      cantidad: "4 cápsulas de amoxicilina 500 mg (o 1 comprimido de azitromicina 500 mg)",
    },
    pediatrico: [
      { edad: "menores de 18 años", dosis: "Estándar: Amoxicilina 50 mg/kg VO (máx. 2 g). Alérgico a penicilina: Azitromicina o Claritromicina 15 mg/kg VO (máx. 500 mg)", frecuencia: "dosis única 30–60 min antes" },
    ],
    contraindicaciones: [
      "Nota AHA 2021: Clindamicina YA NO se recomienda para profilaxis de endocarditis por riesgo de reacciones graves e infección por Clostridioides difficile",
    ],
    precauciones: [
      "Si el paciente ya está tomando amoxicilina crónica, elegir un agente de otra clase (azitromicina o claritromicina) en lugar de subir la dosis de amoxicilina",
    ],
    fuente: {
      titulo: "AHA 2021 Scientific Statement: Prevention of Viridans Group Streptococcal Infective Endocarditis",
      url: "https://www.ada.org/resources/research/science-and-research-institute/oral-health-topics/antibiotic-prophylaxis",
    },
  },
  {
    id: "ketoprofeno-oral",
    principio: "Ketoprofeno",
    via: "oral",
    forma: "cápsulas o comprimidos 50 mg; comprimidos 100 mg",
    indicacion: "Dolor odontogénico e inflamación posoperatoria moderada a severa (adultos)",
    adulto: {
      dosis: "50 mg cada 8 horas (o 100 mg cada 12 horas)",
      frecuencia: "cada 8 horas (50 mg) o cada 12 horas (100 mg), con alimentos",
      duracion: "3 a 5 días",
      cantidad: "10 a 15 cápsulas",
      maximo24h: "200 mg (máx. absoluto 300 mg bajo supervisión estricta)",
    },
    pediatrico: [],
    contraindicaciones: [
      "Alergia a AINEs o ácido acetilsalicílico",
      "Úlcera péptica activa o hemorragia digestiva",
      "Embarazo (especialmente tercer trimestre), insuficiencia renal o cardíaca severa",
    ],
    precauciones: [
      "Evitar en pacientes anticoagulados o en tratamiento con litio o metotrexato",
      "No combinar con otro AINE simultáneamente (sí puede alternarse o asociarse con paracetamol)",
    ],
    fuente: {
      titulo: "Guía Clínica Urgencias Odontológicas Ambulatorias (MINSAL Chile)",
      url: "https://diprece.minsal.cl/le-informamos/auge/acceso-guias-clinicas/guias-clinicas-desarrolladas-utilizando-manual-metodologico/",
    },
  },
  {
    id: "naproxeno-oral",
    principio: "Naproxeno",
    via: "oral",
    forma: "comprimidos de naproxeno sódico 550 mg o 275 mg (550 mg sódico ≈ 500 mg base)",
    indicacion: "Dolor odontogénico o posquirúrgico moderado a severo de mayor duración por su vida media prolongada",
    adulto: {
      dosis: "550 mg (o 275–550 mg según intensidad)",
      frecuencia: "cada 12 horas, después de alimentos",
      duracion: "3 a 5 días",
      cantidad: "6 a 10 comprimidos",
      maximo24h: "1.100 mg de naproxeno sódico (1.375 mg el primer día si hay dosis de carga)",
    },
    pediatrico: [],
    contraindicaciones: [
      "Alergia a AINEs o aspirina, úlcera péptica activa, embarazo, insuficiencia renal severa",
    ],
    precauciones: [
      "Evitar con anticoagulantes, litio o metotrexato; no asociar con otro AINE",
    ],
    fuente: {
      titulo: "ADA Acute Dental Pain Management Guideline (2024)",
      url: "https://www.ada.org/resources/research/science-and-research-institute/evidence-based-dental-research/pain-management",
    },
  },
  {
    id: "ketorolaco-oral",
    principio: "Ketorolaco",
    via: "oral / sublingual",
    forma: "comprimidos orales 10 mg; comprimidos sublinguales 10 mg o 30 mg",
    indicacion: "Dolor odontogénico agudo severo o posquirúrgico inmediato (uso estrictamente corto, solo adultos)",
    adulto: {
      dosis: "10 mg vía oral cada 6 a 8 horas (en presentación sublingual de rescate agudo: según concentración registrada, sin superar el tope diario)",
      frecuencia: "cada 6 a 8 horas",
      duracion: "máximo estricto 5 días (ideal 2 a 3 días y pasar a analgésico estándar)",
      cantidad: "10 comprimidos",
      maximo24h: "40 mg vía oral en adultos (reducir en mayores de 65 años o menos de 50 kg)",
    },
    pediatrico: [],
    contraindicaciones: [
      "Úlcera péptica activa o antecedente de sangrado digestivo, insuficiencia renal, embarazo y lactancia",
      "Anticoagulantes, trastornos de coagulación o alto riesgo hemorrágico quirúrgico",
      "Alergia a AINEs o aspirina; prohibido combinar con otros AINEs",
    ],
    precauciones: [
      "Mayor riesgo gastrolesivo y renal que ibuprofeno si se supera la dosis o los 5 días",
    ],
    fuente: {
      titulo: "Ficha técnica ISP Chile / DailyMed Ketorolac Tromethamine",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "celecoxib-oral",
    principio: "Celecoxib",
    via: "oral",
    forma: "cápsulas 200 mg",
    indicacion: "Dolor dental inflamatorio o posoperatorio en adultos con mayor riesgo gastrointestinal (menor inhibición plaquetaria que AINEs no selectivos)",
    adulto: {
      dosis: "200 mg (en dolor agudo puede iniciarse con 400 mg el primer día si no hay riesgo cardiovascular)",
      frecuencia: "cada 12 a 24 horas",
      duracion: "3 a 5 días",
      cantidad: "6 a 10 cápsulas",
      maximo24h: "400 mg",
    },
    pediatrico: [],
    contraindicaciones: [
      "Cardiopatía isquémica, enfermedad cerebrovascular, insuficiencia cardíaca",
      "Alergia a sulfonamidas, aspirina o AINEs; embarazo; insuficiencia renal severa",
    ],
    precauciones: [
      "Precaución en hipertensión y pacientes anticoagulados",
    ],
    fuente: {
      titulo: "ISP Chile / FDA Prescribing Information (Celecoxib)",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "etoricoxib-oral",
    principio: "Etoricoxib",
    via: "oral",
    forma: "comprimidos recubiertos 60 mg, 90 mg o 120 mg",
    indicacion: "Dolor agudo moderado a severo poscirugía dental en adultos (pauta corta)",
    adulto: {
      dosis: "90 mg (en dolor posquirúrgico dental agudo hasta 90–120 mg)",
      frecuencia: "1 vez al día (cada 24 horas)",
      duracion: "máximo 3 días para dosis de dolor agudo (90–120 mg)",
      cantidad: "3 a 5 comprimidos",
      maximo24h: "90 mg (120 mg solo en dolor agudo máximo 3 días)",
    },
    pediatrico: [],
    contraindicaciones: [
      "Hipertensión arterial no controlada, cardiopatía isquémica, ACV, insuficiencia cardíaca",
      "Embarazo, lactancia, insuficiencia renal severa, alergia a AINEs",
    ],
    precauciones: [
      "No combinar con ningún otro AINE; controlar presión arterial",
    ],
    fuente: {
      titulo: "Registro sanitario ISP Chile / EMA Arcoxia Summary of Product Characteristics",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "metamizol-oral",
    principio: "Metamizol",
    via: "oral",
    forma: "comprimidos 300 mg o 500 mg; supositorios; gotas orales",
    indicacion: "Dolor odontogénico agudo moderado a severo cuando AINEs están contraindicados o como segunda línea corta en adultos",
    adulto: {
      dosis: "500 mg (hasta 575–1.000 mg en dolor severo)",
      frecuencia: "cada 6 a 8 horas",
      duracion: "3 a 5 días",
      cantidad: "10 a 15 comprimidos",
      maximo24h: "3 a 4 g",
    },
    pediatrico: [],
    contraindicaciones: [
      "Alergia a pirazolonas (metamizol/dipirona) o asma inducida por analgésicos",
      "Discrasias sanguíneas / neutropenia, porfiria, embarazo y lactancia",
    ],
    precauciones: [
      "Riesgo raro pero grave de agranulocitosis: advertir suspender y consultar si aparece fiebre, odinofagia o úlceras mucosas",
    ],
    fuente: {
      titulo: "Registro sanitario ISP Chile / Guía MINSAL",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "clonixinato-lisina-oral",
    principio: "Clonixinato de lisina",
    via: "oral",
    forma: "comprimidos recubiertos 125 mg",
    indicacion: "Dolor odontogénico agudo leve a moderado o posprocedimiento dental en adultos",
    adulto: {
      dosis: "125 mg (1 a 2 comprimidos según intensidad en dolor agudo)",
      frecuencia: "cada 6 a 8 horas",
      duracion: "3 a 5 días",
      cantidad: "10 a 15 comprimidos",
      maximo24h: "750 mg (6 comprimidos de 125 mg)",
    },
    pediatrico: [],
    contraindicaciones: [
      "Alergia a clonixinato de lisina, ácido acetilsalicílico u otros AINEs",
      "Úlcera péptica activa o hemorragia gastroduodenal, embarazo, lactancia e insuficiencia renal severa",
    ],
    precauciones: [
      "Evitar en pacientes anticoagulados o combinando con otro AINE simultáneamente",
    ],
    fuente: {
      titulo: "Registro sanitario ISP Chile (Clonixinato de lisina)",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "tramadol-oral",
    principio: "Tramadol",
    via: "oral",
    forma: "comprimidos combinados Tramadol 37,5 mg + Paracetamol 325 mg; gotas 100 mg/mL o cápsulas 50 mg",
    indicacion: "Rescate de dolor odontogénico severo refractario a paracetamol + AINE, o cuando AINEs están contraindicados (pauta muy corta)",
    adulto: {
      dosis: "37,5 mg / 325 mg (1 a 2 comprimidos combinados) o 50 mg de tramadol solo",
      frecuencia: "cada 6 a 8 horas según dolor intenso (SOS)",
      duracion: "2 a 3 días (máximo 5 días)",
      cantidad: "6 a 10 comprimidos",
      maximo24h: "300 mg de tramadol en combinación (sin superar 4 g totales de paracetamol) o 400 mg tramadol solo",
    },
    pediatrico: [],
    contraindicaciones: [
      "Epilepsia no controlada, uso de IMAO, intoxicación alcohólica/hipnóticos",
      "Menores de 12 años (y evitar tras cirugía oral pediátrica); embarazo y lactancia",
    ],
    precauciones: [
      "Interacción mayor con antidepresivos ISRS/IRSN/tricíclicos (riesgo de síndrome serotoninérgico y convulsiones)",
      "Produce mareo, somnolencia y náuseas (advertir no conducir); revisar condición de venta en catálogo ISP",
    ],
    fuente: {
      titulo: "ADA Acute Dental Pain Guideline / ISP Chile",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "dexametasona-oral",
    principio: "Dexametasona",
    via: "oral",
    forma: "comprimidos 4 mg o 0,5 mg",
    indicacion: "Prevención y control de edema y trismus severo en cirugía oral compleja (p. ej. terceros molares incluidos)",
    adulto: {
      dosis: "4 mg (hasta 8 mg preoperatorio en cirugía compleja)",
      frecuencia: "dosis única preoperatoria o cada 24 horas en la mañana",
      duracion: "1 a 3 días (esquema corto no requiere reducción gradual)",
      cantidad: "1 a 3 comprimidos de 4 mg",
      maximo24h: "8 mg en cirugía oral ambulatoria",
    },
    pediatrico: [],
    contraindicaciones: [
      "Infección fúngica sistémica o infección bacteriana no controlada sin tratamiento causal",
      "Úlcera péptica activa",
    ],
    precauciones: [
      "Eleva la glucemia en pacientes con diabetes; precaución en hipertensión severa y glaucoma",
      "Administrar en la mañana para respetar ritmo circadiano y evitar insomnio",
    ],
    fuente: {
      titulo: "Literatura quirúrgica maxilofacial / ISP Chile",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "prednisona-oral",
    principio: "Prednisona",
    via: "oral",
    forma: "comprimidos 5 mg o 20 mg",
    indicacion: "Cuadros inflamatorios orales agudos seleccionados o edema posquirúrgico (pauta corta)",
    adulto: {
      dosis: "20 a 40 mg",
      frecuencia: "1 vez al día en la mañana, con alimentos",
      duracion: "3 a 5 días (pautas ≤ 5 días no requieren destete progresivo)",
      cantidad: "3 a 10 comprimidos de 20 mg",
      maximo24h: "40 a 60 mg",
    },
    pediatrico: [],
    contraindicaciones: [
      "Infección activa sin cobertura causal, herpes simple ocular, úlcera péptica activa",
    ],
    precauciones: [
      "Hiperglucemia en diabéticos; no combinar con AINEs sin gastroprotección en pacientes de riesgo",
    ],
    fuente: {
      titulo: "Formulario Nacional de Medicamentos / ISP Chile",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "clorhexidina-colutorio",
    principio: "Clorhexidina",
    via: "enjuague bucal (tópica)",
    forma: "colutorio digluconato de clorhexidina 0,12 % (sin alcohol idealmente); gel tópico 0,2 %",
    indicacion: "Control químico de biofilm poscirugía oral/periodontal, gingivitis ulcero-necrotizante o imposibilidad temporal de cepillado mecánico",
    adulto: {
      dosis: "15 mL sin diluir (enjuagar durante 30 a 60 segundos y escupir; no tragar)",
      frecuencia: "cada 12 horas (2 veces al día)",
      duracion: "7 a 14 días",
      cantidad: "1 frasco (250 a 500 mL)",
    },
    pediatrico: [
      { edad: "6–17 años (capaces de enjuagar sin tragar)", dosis: "10 a 15 mL sin tragar", frecuencia: "cada 12 horas por 7 a 14 días" },
    ],
    contraindicaciones: [
      "Antecedente de alergia a clorhexidina (riesgo de anafilaxia)",
      "Niños pequeños que no controlan el reflejo de deglución (usar aplicación tópica con gasa si se requiere)",
    ],
    precauciones: [
      "Separar al menos 30 minutos del cepillado con pastas que contengan lauril sulfato de sodio (inactiva la clorhexidina)",
      "Uso mayor a 2 semanas produce tinción extrínseca reversible, aumento de cálculo y disgeusia transitoria",
      "En alvéolo pos-exodoncia reciente las primeras 24 h: no hacer buches vigorosos para no desalojar el coágulo",
    ],
    fuente: {
      titulo: "SDCEP Oral Hygiene / Orientaciones Periodontales MINSAL Chile",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "bencidamina-topica",
    principio: "Bencidamina",
    via: "bucal / tópica",
    forma: "colutorio o solución para pulverización bucal 0,15 % (1,5 mg/mL)",
    indicacion: "Alivio sintomático local de dolor e irritación de mucosa oral y orofaríngea (aftas, mucositis, posprocedimientos)",
    adulto: {
      dosis: "15 mL en enjuague por 30 s (escupir) o 4 a 8 pulverizaciones locales",
      frecuencia: "cada 3 a 6 horas según molestia",
      duracion: "hasta 7 días",
      cantidad: "1 frasco o spray",
    },
    pediatrico: [
      { edad: "6–11 años", dosis: "4 pulverizaciones locales", frecuencia: "cada 3 a 6 horas" },
      { edad: "12–17 años", dosis: "igual que adultos", frecuencia: "cada 3 a 6 horas" },
    ],
    contraindicaciones: [
      "Hipersensibilidad a bencidamina, ácido acetilsalicílico u otros AINEs",
    ],
    precauciones: [
      "Puede causar adormecimiento pasajero de la mucosa oral; evitar comer muy caliente inmediatamente después",
    ],
    fuente: {
      titulo: "SDCEP Mucosal Ulceration / ISP Chile",
      url: "https://www.ispch.gob.cl/",
    },
  },
  {
    id: "fluoruro-sodio-5000",
    principio: "Fluoruro de sodio 5000 ppm",
    via: "tópica dental",
    forma: "pasta dental con fluoruro de sodio 1,1 % (5.000 ppm de ión flúor)",
    indicacion: "Prevención y arresto de lesiones de caries coronarias o radiculares en pacientes de alto riesgo cariogénico",
    adulto: {
      dosis: "cepillado con 1 a 2 cm de pasta durante 2 minutos; escupir la espuma SIN enjuagar con agua",
      frecuencia: "1 a 2 veces al día (preferente en la noche antes de dormir)",
      duracion: "3 a 6 meses y revaluar riesgo cariogénico",
      cantidad: "1 pomo",
    },
    pediatrico: [
      { edad: "10–17 años de alto riesgo cariogénico", dosis: "1 cm de pasta en cepillado nocturno; escupir sin enjuagar", frecuencia: "1 a 2 veces al día" },
    ],
    contraindicaciones: [
      "Menores de 6 años (riesgo de fluorosis e ingestión); entre 6 y 9 años reservar solo bajo indicación estricta",
    ],
    precauciones: [
      "No tragar; no comer ni beber durante 30 minutos tras el cepillado",
    ],
    fuente: {
      titulo: "Norma de Uso de Fluoruros en la Prevención Odontológica (MINSAL Chile)",
      url: "https://diprece.minsal.cl/",
    },
  },
];

// ── Calculadora determinista de anestésicos locales (tubos / carpules 1,8 mL) ──

export type LocalAnestheticSpec = {
  id: string;
  nombre: string;
  concentracionPct: number;
  mgPorMl: number;
  mgPorTubo1_8mL: number;
  maxMgPorKg: number;
  topeAbsolutoMg: number;
  vasoconstrictor?: { nombre: string; dilucion: string; mgPorTubo1_8mL: number };
  edadMinimaAnos: number;
  notas: string[];
  fuente: string;
};

export const LOCAL_ANESTHETICS: LocalAnestheticSpec[] = [
  {
    id: "lidocaina-2-epi-100k",
    nombre: "Lidocaína 2 % con epinefrina 1:100.000",
    concentracionPct: 2,
    mgPorMl: 20,
    mgPorTubo1_8mL: 36,
    maxMgPorKg: 4.4, // Límite conservador FDA/AAPD (7 mg/kg máx. fabricante con epinefrina; 4,4 mg/kg unificado seguro AAPD)
    topeAbsolutoMg: 300,
    vasoconstrictor: { nombre: "Epinefrina", dilucion: "1:100.000", mgPorTubo1_8mL: 0.018 },
    edadMinimaAnos: 0.5,
    notas: [
      "Criterio conservador AAPD/ADA: 4,4 mg/kg (tope 300 mg ≈ 8 tubos en adulto sano; algunas fichas aceptan hasta 7 mg/kg / 500 mg con vasoconstrictor en adultos sanos).",
      "En cardiopatía significativa o hipertensión estadio 2, el límite lo impone la epinefrina: máx. 0,04 mg (2 tubos al 1:100.000).",
    ],
    fuente: "AAPD Use of Local Anesthesia for Pediatric Dental Patients / ADA & Malamed",
  },
  {
    id: "articaina-4-epi-100k",
    nombre: "Articaína 4 % con epinefrina 1:100.000 (o 1:200.000)",
    concentracionPct: 4,
    mgPorMl: 40,
    mgPorTubo1_8mL: 72,
    maxMgPorKg: 7.0,
    topeAbsolutoMg: 500,
    vasoconstrictor: { nombre: "Epinefrina", dilucion: "1:100.000", mgPorTubo1_8mL: 0.018 },
    edadMinimaAnos: 4,
    notas: [
      "Cada tubo de 1,8 mL contiene 72 mg de articaína (el doble que lidocaína 2 %): cuidar el conteo en niños.",
      "No recomendada en menores de 4 años. Con epinefrina 1:200.000 (0,009 mg/tubo) permite hasta 4 tubos dentro del tope cardíaco de 0,04 mg de epinefrina.",
    ],
    fuente: "FDA Septocaine Prescribing Information / AAPD Guideline",
  },
  {
    id: "mepivacaina-3-simple",
    nombre: "Mepivacaína 3 % sin vasoconstrictor",
    concentracionPct: 3,
    mgPorMl: 30,
    mgPorTubo1_8mL: 54,
    maxMgPorKg: 4.4,
    topeAbsolutoMg: 300,
    edadMinimaAnos: 0.5,
    notas: [
      "Elección cuando el vasoconstrictor adrenérgico o los sulfitos están contraindicados.",
      "Menor duración anestésica pulpar (~20–40 min) y sin hemostasia por vasoconstrictor.",
    ],
    fuente: "AAPD / Malamed Handbook of Local Anesthesia",
  },
  {
    id: "bupivacaina-05-epi-200k",
    nombre: "Bupivacaína 0,5 % con epinefrina 1:200.000",
    concentracionPct: 0.5,
    mgPorMl: 5,
    mgPorTubo1_8mL: 9,
    maxMgPorKg: 1.3,
    topeAbsolutoMg: 90,
    vasoconstrictor: { nombre: "Epinefrina", dilucion: "1:200.000", mgPorTubo1_8mL: 0.009 },
    edadMinimaAnos: 12,
    notas: [
      "Anestesia prolongada para control de dolor posquirúrgico en adultos; no recomendada en menores de 12 años por riesgo de mordedura labial.",
    ],
    fuente: "FDA Marcaine Dental / Malamed",
  },
];

export type AnestheticCalculation = {
  anestesico: string;
  pesoKg: number;
  mgPorTubo1_8mL: number;
  mgMaximosAnestesico: number;
  tubosMaximosPorPeso: number;
  tubosMaximosPorVasoconstrictor: number | null;
  /** Máximo recomendado (mínimo entre peso, tope absoluto y tope cardíaco), redondeado hacia abajo a incrementos de 0,5 tubos. */
  tubosMaximosSeguros: number;
  contraindicadoPorEdad: boolean;
  notas: string[];
  fuente: string;
};

const floorHalf = (n: number) => Math.max(0, Math.floor(n * 2 + 1e-9) / 2);

/** Calcula de forma exacta los mg y tubos máximos de 1,8 mL para uno o todos los anestésicos locales. */
export function calculateLocalAnesthetics(
  query: string,
  weightKg: number | null,
  options: { cardiacRisk?: boolean; ageYears?: number | null } = {},
): AnestheticCalculation[] | { necesitaPeso: true; mensaje: string; referenciaAdulto70kg: AnestheticCalculation[] } {
  const q = fold(query);
  const matched = LOCAL_ANESTHETICS.filter(spec => {
    if (!q || /anestesi\w*|tubos?|carpul\w*/.test(q) && !/lidocain|articain|mepivacain|bupivacain/.test(q)) return true;
    return (
      (/lidocain/.test(q) && spec.id.startsWith("lidocaina")) ||
      (/articain/.test(q) && spec.id.startsWith("articaina")) ||
      (/mepivacain/.test(q) && spec.id.startsWith("mepivacaina")) ||
      (/bupivacain/.test(q) && spec.id.startsWith("bupivacaina"))
    );
  });
  const specs = matched.length ? matched : LOCAL_ANESTHETICS;

  const computeFor = (kg: number): AnestheticCalculation[] =>
    specs.map(spec => {
      const mgMax = Math.round(Math.min(kg * spec.maxMgPorKg, spec.topeAbsolutoMg) * 10) / 10;
      const byWeight = Math.round((mgMax / spec.mgPorTubo1_8mL) * 10) / 10;
      const byVaso = options.cardiacRisk && spec.vasoconstrictor
        ? Math.round((0.04 / spec.vasoconstrictor.mgPorTubo1_8mL) * 10) / 10
        : null;
      const rawSafe = byVaso !== null ? Math.min(byWeight, byVaso) : byWeight;
      const ageBlocked = typeof options.ageYears === "number" && options.ageYears < spec.edadMinimaAnos;
      return {
        anestesico: spec.nombre,
        pesoKg: kg,
        mgPorTubo1_8mL: spec.mgPorTubo1_8mL,
        mgMaximosAnestesico: ageBlocked ? 0 : mgMax,
        tubosMaximosPorPeso: ageBlocked ? 0 : byWeight,
        tubosMaximosPorVasoconstrictor: byVaso,
        tubosMaximosSeguros: ageBlocked ? 0 : floorHalf(rawSafe),
        contraindicadoPorEdad: ageBlocked,
        notas: spec.notas,
        fuente: spec.fuente,
      };
    });

  if (!weightKg || weightKg <= 0) {
    return {
      necesitaPeso: true,
      mensaje: "Pregunta el peso del paciente en kg para calcular el máximo exacto de tubos de 1,8 mL (se incluye referencia orientativa para adulto de 70 kg).",
      referenciaAdulto70kg: computeFor(70),
    };
  }
  return computeFor(weightKg);
}

// ── Calculadora determinista pediátrica por peso (mg/kg → mL de suspensión) ──

export type PediatricWeightCalc = {
  principio: string;
  pesoKg: number;
  pauta: string;
  mgPorToma: number;
  tomasAlDia: number;
  mgDiaTotal: number;
  presentacionesLiquidasChile: Array<{ concentracion: string; mlPorToma: number }>;
  nota: string;
};

type PedRule = {
  match: RegExp;
  principio: string;
  minAgeYears: number;
  mgKgPerDose: number;
  dosesPerDay: number;
  maxMgPerDose: number;
  maxMgPerDay: number;
  pauta: string;
  suspensions: Array<{ label: string; mgPerMl: number }>;
  nota: string;
};

const PEDIATRIC_RULES: PedRule[] = [
  {
    match: /^amoxicilina$/,
    principio: "Amoxicilina",
    minAgeYears: 0.25,
    mgKgPerDose: 40 / 3, // ~40 mg/kg/día estándar dividido c/8 h (rango habitual 25–50 mg/kg/día; hasta 80–90 en infección severa)
    dosesPerDay: 3,
    maxMgPerDose: 500,
    maxMgPerDay: 1500,
    pauta: "~40 mg/kg/día dividido cada 8 horas (rango habitual 25–50 mg/kg/día; tope estándar 500 mg c/8 h)",
    suspensions: [
      { label: "Suspensión 250 mg / 5 mL", mgPerMl: 50 },
      { label: "Suspensión 500 mg / 5 mL", mgPerMl: 100 },
    ],
    nota: "En infección severa puede duplicarse hasta 80–90 mg/kg/día (máx. 1 g c/8 h). Confirmar concentración del frasco antes de indicar mL.",
  },
  {
    match: /amoxicilina.*clavulan/,
    principio: "Amoxicilina + ácido clavulánico (formulación 7:1 cada 12 h)",
    minAgeYears: 0.25,
    mgKgPerDose: 35 / 2, // ~35 mg/kg/día (rango 25–45 mg/kg/día) dividido c/12 h
    dosesPerDay: 2,
    maxMgPerDose: 875,
    maxMgPerDay: 1750,
    pauta: "~35 mg/kg/día (rango 25–45 mg/kg/día base amoxicilina) dividido cada 12 horas",
    suspensions: [
      { label: "Suspensión 400 mg / 57 mg en 5 mL", mgPerMl: 80 },
      { label: "Suspensión 250 mg / 62,5 mg en 5 mL (preferir c/8 h)", mgPerMl: 50 },
    ],
    nota: "Para pauta cada 12 h preferir presentación 400/57 mg en 5 mL (menor proporción de clavulanato y menos diarrea).",
  },
  {
    match: /^azitromicina$/,
    principio: "Azitromicina",
    minAgeYears: 0.5,
    mgKgPerDose: 10,
    dosesPerDay: 1,
    maxMgPerDose: 500,
    maxMgPerDay: 500,
    pauta: "10 mg/kg una vez al día por 3 días (máx. 500 mg/día)",
    suspensions: [{ label: "Suspensión 200 mg / 5 mL", mgPerMl: 40 }],
    nota: "1 sola toma diaria durante 3 días.",
  },
  {
    match: /^claritromicina$/,
    principio: "Claritromicina",
    minAgeYears: 0.5,
    mgKgPerDose: 7.5,
    dosesPerDay: 2,
    maxMgPerDose: 500,
    maxMgPerDay: 1000,
    pauta: "7,5 mg/kg cada 12 horas (15 mg/kg/día) por 5 días",
    suspensions: [
      { label: "Suspensión 125 mg / 5 mL", mgPerMl: 25 },
      { label: "Suspensión 250 mg / 5 mL", mgPerMl: 50 },
    ],
    nota: "Revisar interacciones CYP3A4 si el paciente toma otros medicamentos.",
  },
  {
    match: /^cefadroxilo$/,
    principio: "Cefadroxilo",
    minAgeYears: 1,
    mgKgPerDose: 15,
    dosesPerDay: 2,
    maxMgPerDose: 500,
    maxMgPerDay: 1000,
    pauta: "15 mg/kg cada 12 horas (30 mg/kg/día, máx. 1 g/día)",
    suspensions: [{ label: "Suspensión 250 mg / 5 mL", mgPerMl: 50 }],
    nota: "Evitar si hubo alergia anafiláctica a penicilina.",
  },
  {
    match: /^paracetamol$/,
    principio: "Paracetamol",
    minAgeYears: 0.25,
    mgKgPerDose: 15,
    dosesPerDay: 4,
    maxMgPerDose: 1000,
    maxMgPerDay: 4000,
    pauta: "15 mg/kg por toma cada 6 a 8 horas (rango 10–15 mg/kg/dosis; máx. 60 mg/kg/día sin superar 4 g)",
    suspensions: [
      { label: "Jarabe / suspensión 120 mg / 5 mL", mgPerMl: 24 },
      { label: "Suspensión 160 mg / 5 mL", mgPerMl: 32 },
      { label: "Gotas orales 100 mg / mL", mgPerMl: 100 },
    ],
    nota: "No superar 4 tomas ni 60 mg/kg en 24 horas. Verificar siempre los mg/5 mL del envase comercial.",
  },
  {
    match: /^ibuprofeno$/,
    principio: "Ibuprofeno",
    minAgeYears: 0.5,
    mgKgPerDose: 10,
    dosesPerDay: 3,
    maxMgPerDose: 400,
    maxMgPerDay: 1200,
    pauta: "10 mg/kg por toma cada 8 horas con alimentos (rango 5–10 mg/kg/dosis; máx. 30 mg/kg/día)",
    suspensions: [
      { label: "Suspensión 100 mg / 5 mL", mgPerMl: 20 },
      { label: "Suspensión forte 200 mg / 5 mL", mgPerMl: 40 },
    ],
    nota: "En Chile coexisten suspensiones de 100 mg/5 mL y 200 mg/5 mL (forte, mitad de volumen): especificar siempre la concentración en la receta.",
  },
];

export function calculatePediatricSuspension(
  drugName: string,
  weightKg: number | null,
  ageYears: number | null,
): PediatricWeightCalc | null {
  if (!weightKg || weightKg <= 0) return null;
  if (ageYears !== null && ageYears >= 18) return null;
  const key = fold(drugName);
  const rule = PEDIATRIC_RULES.find(r => r.match.test(key));
  if (!rule) return null;
  if (ageYears !== null && ageYears < rule.minAgeYears) return null;

  const rawDose = Math.min(weightKg * rule.mgKgPerDose, rule.maxMgPerDose);
  const cappedByDay = Math.min(rawDose, rule.maxMgPerDay / rule.dosesPerDay);
  const mgPorToma = Math.round(cappedByDay);
  return {
    principio: rule.principio,
    pesoKg: weightKg,
    pauta: rule.pauta,
    mgPorToma,
    tomasAlDia: rule.dosesPerDay,
    mgDiaTotal: mgPorToma * rule.dosesPerDay,
    presentacionesLiquidasChile: rule.suspensions.map(s => ({
      concentracion: s.label,
      mlPorToma: Math.round((mgPorToma / s.mgPerMl) * 10) / 10,
    })),
    nota: rule.nota,
  };
}

/** Evalúa bandas pediátricas que incluyen rango de peso («1–11 años, 12–19 kg»). */
export function filterBandsByWeight(bands: DoseBand[], weightKg: number | null): DoseBand[] {
  if (!weightKg || weightKg <= 0) return [];
  return bands.filter(band => {
    const text = band.edad.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[–—]/g, "-");
    const m = text.match(/(\d+(?:[.,]\d+)?)\s*-\s*(\d+(?:[.,]\d+)?)\s*kg/);
    if (!m) return false;
    const low = Number(m[1].replace(",", "."));
    const high = Number(m[2].replace(",", "."));
    return weightKg >= low && weightKg <= high;
  });
}

// ── Guía por escenario clínico («¿qué opciones sugiere la guía para…?» ) ─────

export type ScenarioOption = {
  linea: "1a_linea" | "2a_linea" | "coadyuvante";
  principio: string;
  esquemaAdulto: string;
  notaClinica: string;
  fuente: string;
  aptoParaEstePaciente: boolean;
  alertasPaciente: SafetyAlert[];
};

export type ScenarioRecommendation = {
  escenario: string;
  titulo: string;
  principioGeneral: string;
  opciones: ScenarioOption[];
  fuenteGuia: string;
};

type ScenarioTemplate = {
  id: string;
  keywords: RegExp;
  titulo: string;
  principioGeneral: string;
  fuenteGuia: string;
  options: Array<{ linea: ScenarioOption["linea"]; principio: string; esquemaAdulto: string; notaClinica: string; fuente: string }>;
};

const SCENARIOS: ScenarioTemplate[] = [
  {
    id: "dolor_agudo",
    keywords: /\b(dolor|analgesi\w*|odontalgia|posoperatori\w*|postoperatori\w*|exodoncia|pulpitis|inflamaci\w*)\b/,
    titulo: "Dolor odontogénico agudo / posoperatorio",
    principioGeneral: "La guía ADA 2024 y MINSAL priorizan el control local de la causa dental; cuando se requiere analgesia farmacológica, los AINEs solos o combinados con paracetamol superan a los opioides en eficacia y seguridad (si el paciente no tiene contraindicaciones para AINEs).",
    fuenteGuia: "ADA Guideline for Management of Acute Dental Pain (2024) / Guía Urgencias Odontológicas MINSAL Chile",
    options: [
      { linea: "1a_linea", principio: "Ibuprofeno", esquemaAdulto: "400 mg VO cada 6–8 h con alimentos por 3–5 días (puede asociarse o alternarse con Paracetamol 500 mg–1 g si el dolor es severo)", notaClinica: "Antiinflamatorio y analgésico de primera elección en pacientes sin riesgo gastrointestinal, renal, cardiovascular ni anticoagulación.", fuente: "SDCEP / ADA 2024" },
      { linea: "1a_linea", principio: "Paracetamol", esquemaAdulto: "500 mg a 1 g VO cada 6–8 h (máx. 4 g/24 h; máx. 2 g/24 h en hepatopatía)", notaClinica: "Primera elección en embarazo, anticoagulados, alergia a AINEs, enfermedad renal o úlcera péptica.", fuente: "SDCEP / MINSAL Chile" },
      { linea: "2a_linea", principio: "Naproxeno", esquemaAdulto: "Naproxeno sódico 550 mg VO cada 12 h por 3–5 días", notaClinica: "Útil cuando se prefiere dosificación cada 12 horas; no combinar con otro AINE.", fuente: "ADA 2024" },
      { linea: "2a_linea", principio: "Ketoprofeno", esquemaAdulto: "50 mg VO cada 8 h (o 100 mg c/12 h) por 3–5 días", notaClinica: "Alternativa antiinflamatoria habitual en Chile; no combinar con otro AINE.", fuente: "MINSAL Chile" },
      { linea: "2a_linea", principio: "Celecoxib", esquemaAdulto: "200 mg VO cada 12–24 h por 3–5 días", notaClinica: "Alternativa en adultos con antecedente gástrico sin cardiopatía isquémica ni alergia a sulfas.", fuente: "ISP / FDA" },
      { linea: "2a_linea", principio: "Metamizol", esquemaAdulto: "500 mg VO cada 6–8 h por 3 días", notaClinica: "Alternativa corta en adultos cuando los AINEs clásicos no pueden usarse y no hay embarazo/lactancia.", fuente: "ISP / MINSAL" },
    ],
  },
  {
    id: "infeccion_odontogenica",
    keywords: /\b(infecci\w*|absceso|celulitis|flegmon|antibiotic\w*|pericoronaritis|gun|gingivitis ulcero)\b/,
    titulo: "Infección odontogénica bacteriana",
    principioGeneral: "El tratamiento primario es siempre el drenaje, desbridamiento o tratamiento endodóntico/quirúrgico local. Los antibióticos solo están indicados si hay compromiso sistémico (fiebre, malestar, linfadenopatía), diseminación (celulitis, trismus) o inmunosupresión.",
    fuenteGuia: "Guía GES Urgencias Odontológicas MINSAL Chile / SDCEP / ADA Antibiotic Guideline",
    options: [
      { linea: "1a_linea", principio: "Amoxicilina", esquemaAdulto: "500 mg VO cada 8 h (o 875 mg–1 g c/12 h según criterio clínico) por 5 días, revaluando a las 48–72 h", notaClinica: "Primera elección en pacientes sin alergia a betalactámicos.", fuente: "SDCEP / ADA / MINSAL" },
      { linea: "2a_linea", principio: "Amoxicilina + ácido clavulánico", esquemaAdulto: "875/125 mg VO cada 12 h por 5–7 días", notaClinica: "Si no hubo respuesta a amoxicilina a las 48–72 h o en infecciones moderadas-severas seleccionadas.", fuente: "MINSAL / ADA" },
      { linea: "1a_linea", principio: "Azitromicina", esquemaAdulto: "500 mg VO cada 24 h por 3 días", notaClinica: "Opción principal en alérgicos a penicilina (sin las interacciones CYP3A4 de claritromicina con warfarina o estatinas).", fuente: "ADA Antibiotic Guideline" },
      { linea: "1a_linea", principio: "Metronidazol", esquemaAdulto: "400–500 mg VO cada 8 h por 5 días (3 días en pericoronaritis o GUN)", notaClinica: "Excelente cobertura anaerobia (solo o sumado a amoxicilina en infección grave; primera línea en GUN). Contraindicado con warfarina/acenocumarol y alcohol.", fuente: "SDCEP / MINSAL" },
      { linea: "2a_linea", principio: "Clindamicina", esquemaAdulto: "300 mg VO cada 6–8 h por 5 días", notaClinica: "Reservar como segunda línea cuando otras opciones no son viables; advertir suspender de inmediato ante diarrea (riesgo de colitis por C. difficile).", fuente: "SDCEP" },
    ],
  },
  {
    id: "profilaxis_endocarditis",
    keywords: /\b(profilaxis|endocarditis|valvul\w* protesic\w*|cardiopatia congenita)\b/,
    titulo: "Profilaxis antibiótica de endocarditis infecciosa",
    principioGeneral: "Indicada solo en pacientes de alto riesgo cardíaco (válvula protésica/reparada con material protésico, endocarditis previa, cardiopatía congénita cianótica) frente a procedimientos que manipulen encía, región periapical o perforen mucosa oral.",
    fuenteGuia: "AHA 2021 Scientific Statement / ADA Antibiotic Prophylaxis",
    options: [
      { linea: "1a_linea", principio: "Amoxicilina", esquemaAdulto: "2 g VO en dosis única 30 a 60 min antes (niños: 50 mg/kg VO, máx. 2 g)", notaClinica: "Esquema estándar sin alergia a penicilinas.", fuente: "AHA 2021" },
      { linea: "1a_linea", principio: "Azitromicina", esquemaAdulto: "500 mg VO en dosis única 30 a 60 min antes (niños: 15 mg/kg VO, máx. 500 mg)", notaClinica: "Alternativa recomendada por AHA 2021 en alérgicos a penicilina (clindamicina ya no se recomienda en profilaxis).", fuente: "AHA 2021" },
      { linea: "2a_linea", principio: "Claritromicina", esquemaAdulto: "500 mg VO en dosis única 30 a 60 min antes (niños: 15 mg/kg VO, máx. 500 mg)", notaClinica: "Alternativa en alérgicos a penicilina si no usa estatinas CYP3A4 ni cumarínicos.", fuente: "AHA 2021" },
    ],
  },
  {
    id: "candidiasis_oral",
    keywords: /\b(candidiasi\w*|candida|algorra|hongos|micosis|estomatitis subprotesica|queilitis angular)\b/,
    titulo: "Candidiasis oral",
    principioGeneral: "Asociar siempre higiene rigurosa de prótesis removibles (retirar de noche y desinfectar) y corrección de factores locales (xerostomía, inhaladores corticoides).",
    fuenteGuia: "SDCEP Fungal Infections",
    options: [
      { linea: "1a_linea", principio: "Nistatina", esquemaAdulto: "Suspensión oral 100.000 UI/mL: 1 mL (o según pauta clínica hasta 4–5 mL en colutorio) 4 veces al día por 7–14 días", notaClinica: "Segura sin absorción sistémica: de elección si el paciente toma warfarina/acenocumarol o estatinas.", fuente: "SDCEP" },
      { linea: "1a_linea", principio: "Miconazol", esquemaAdulto: "Gel oromucoso 20 mg/g: aplicar 4 veces al día tras comidas por 7 días y 7 días más tras resolver", notaClinica: "Eficaz en lesiones localizadas y queilitis angular, pero CONTRAINDICADO con warfarina/acenocumarol o estatinas.", fuente: "SDCEP" },
      { linea: "2a_linea", principio: "Fluconazol", esquemaAdulto: "Cápsulas 50–100 mg: 200 mg día 1, luego 100 mg/día por 7–14 días", notaClinica: "Para candidiasis extensa o inmunodeprimidos; contraindicado con warfarina/estatinas.", fuente: "SDCEP" },
    ],
  },
  {
    id: "herpes_oral",
    keywords: /\b(herpes|gingivoestomatitis|labial|fuego labial|zoster)\b/,
    titulo: "Infección herpética oral / labial",
    principioGeneral: "El tratamiento antiviral es más útil cuando se inicia en fase prodrómica o dentro de las primeras 48–72 horas.",
    fuenteGuia: "SDCEP Viral Infections",
    options: [
      { linea: "1a_linea", principio: "Aciclovir", esquemaAdulto: "Herpes labial: crema 5 % 5 veces al día por 5 días. Gingivoestomatitis herpética: 200 mg VO 5 veces al día por 5 días", notaClinica: "Ajustar hidratación y función renal en pautas sistémicas altas.", fuente: "SDCEP" },
    ],
  },
  {
    id: "edema_cirugia_colutorio",
    keywords: /\b(edema|trismus|tercer\w* molar\w*|cirugia compleja|colutorio|enjuague|antiseptic\w*|periodont\w*|aftas?|mucositis)\b/,
    titulo: "Coadyuvantes posquirúrgicos, periodontales y mucosos",
    principioGeneral: "Uso acotado en el tiempo como apoyo al control mecánico o quirúrgico.",
    fuenteGuia: "MINSAL Chile / SDCEP",
    options: [
      { linea: "1a_linea", principio: "Clorhexidina", esquemaAdulto: "Colutorio 0,12 %: 15 mL por 30–60 s cada 12 h por 7–14 días (sin buches fuertes las primeras 24 h pos-exodoncia)", notaClinica: "Separar 30 min del dentífrico con lauril sulfato.", fuente: "MINSAL / SDCEP" },
      { linea: "coadyuvante", principio: "Dexametasona", esquemaAdulto: "4 mg VO preoperatorio o cada 24 h en la mañana por 1–3 días", notaClinica: "Para reducir edema y trismus en cirugía de terceros molares complejos; vigilar glucemia en diabéticos.", fuente: "Literatura quirúrgica / ISP" },
      { linea: "coadyuvante", principio: "Bencidamina", esquemaAdulto: "Colutorio o spray 0,15 % cada 3–6 h hasta 7 días", notaClinica: "Alivio tópico en aftas o mucositis dolorosa.", fuente: "SDCEP / ISP" },
    ],
  },
];

/** Recomienda opciones terapéuticas según escenario clínico, prefiltradas y anotadas contra la seguridad del paciente. */
export function consultClinicalScenario(
  scenarioQuery: string,
  safetyInput: PatientSafetyInput = {},
): ScenarioRecommendation | null {
  const q = fold(scenarioQuery);
  if (!q) return null;
  const matched = SCENARIOS.find(s => s.id === q || s.keywords.test(q));
  if (!matched) return null;

  const evaluated: ScenarioOption[] = matched.options.map(opt => {
    const check = evaluateDrugSafety(opt.principio, safetyInput);
    const actionableAlerts = check.alertas.filter(a => a.nivel !== "aviso_registro");
    return {
      linea: opt.linea,
      principio: opt.principio,
      esquemaAdulto: opt.esquemaAdulto,
      notaClinica: opt.notaClinica,
      fuente: opt.fuente,
      aptoParaEstePaciente: check.aptoSinAlertasMayores,
      alertasPaciente: actionableAlerts,
    };
  });

  // Ordenar poniendo primero las opciones aptas para este paciente, conservando su línea clínica.
  const sorted = [
    ...evaluated.filter(o => o.aptoParaEstePaciente),
    ...evaluated.filter(o => !o.aptoParaEstePaciente),
  ];

  return {
    escenario: matched.id,
    titulo: matched.titulo,
    principioGeneral: matched.principioGeneral,
    opciones: sorted,
    fuenteGuia: matched.fuenteGuia,
  };
}
