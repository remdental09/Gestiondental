/**
 * Ciudades y localidades frecuentes de Chile para sugerir en «Ciudad». No es una lista cerrada:
 * se acepta cualquier texto. Las comunas también se sugieren como ciudad (ver components/predictive-input.tsx).
 */
import { COMUNAS } from "./comunas.ts";

export const CIUDADES: readonly string[] = [
  "Arica", "Iquique", "Alto Hospicio", "Pozo Almonte", "Calama", "Antofagasta", "Tocopilla", "Taltal", "San Pedro de Atacama", "Copiapó", "Caldera", "Vallenar", "Chañaral", "Diego de Almagro",
  "La Serena", "Coquimbo", "Ovalle", "Illapel", "Los Vilos", "Salamanca", "Vicuña", "Valparaíso", "Viña del Mar", "Concón", "Quilpué", "Villa Alemana", "Limache", "Olmué", "Quillota", "La Calera", "San Felipe", "Los Andes", "San Antonio", "Cartagena", "Algarrobo", "Quintero", "La Ligua", "Isla de Pascua", "Hanga Roa",
  "Santiago", "Puente Alto", "Maipú", "La Florida", "Las Condes", "San Bernardo", "Peñalolén", "Pudahuel", "Quilicura", "Ñuñoa", "Providencia", "Colina", "Melipilla", "Talagante", "Buin", "Paine", "Peñaflor", "Lampa", "Batuco", "Santiago Centro",
  "Rancagua", "Machalí", "Rengo", "San Fernando", "Santa Cruz", "Pichilemu", "San Vicente de Tagua Tagua", "Graneros", "Talca", "Curicó", "Linares", "Cauquenes", "Constitución", "Molina", "Parral", "San Javier",
  "Chillán", "Chillán Viejo", "San Carlos", "Bulnes", "Quirihue", "Concepción", "Talcahuano", "Hualpén", "San Pedro de la Paz", "Chiguayante", "Coronel", "Lota", "Penco", "Tomé", "Los Ángeles", "Lebu", "Arauco", "Cañete", "Curanilahue", "Mulchén", "Nacimiento",
  "Temuco", "Padre Las Casas", "Villarrica", "Pucón", "Angol", "Victoria", "Lautaro", "Nueva Imperial", "Traiguén", "Collipulli", "Loncoche", "Valdivia", "La Unión", "Río Bueno", "Panguipulli", "Osorno", "Puerto Montt", "Puerto Varas", "Frutillar", "Castro", "Ancud", "Quellón", "Calbuco", "Chaitén",
  "Coyhaique", "Puerto Aysén", "Chile Chico", "Cochrane", "Punta Arenas", "Puerto Natales", "Porvenir", "Puerto Williams",
];

/** Ciudades frecuentes más las 346 comunas, sin repetir. */
export const CIUDADES_Y_COMUNAS: readonly string[] = [...new Set([...CIUDADES, ...COMUNAS.map(c => c.nombre)])];
