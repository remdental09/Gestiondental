/**
 * Países con su gentilicio en español, para «Nacionalidad». Chile, los vecinos, el resto de Latinoamérica
 * y Europa van primero; después, el resto del mundo. El gentilicio se guarda en forma neutra («Peruano/a»).
 */
export type Pais = { pais: string; gentilicio: string };

const p = (pais: string, gentilicio: string): Pais => ({ pais, gentilicio });

/** Orden pensado para una clínica en Chile: Chile, vecinos, Latinoamérica y el Caribe, Europa, resto. */
export const PAISES: readonly Pais[] = [
  p("Chile", "Chileno/a"),
  p("Perú", "Peruano/a"), p("Bolivia", "Boliviano/a"), p("Argentina", "Argentino/a"),
  p("Venezuela", "Venezolano/a"), p("Colombia", "Colombiano/a"), p("Haití", "Haitiano/a"), p("Ecuador", "Ecuatoriano/a"), p("Brasil", "Brasileño/a"), p("Uruguay", "Uruguayo/a"), p("Paraguay", "Paraguayo/a"),
  p("México", "Mexicano/a"), p("Cuba", "Cubano/a"), p("República Dominicana", "Dominicano/a"), p("Panamá", "Panameño/a"), p("Costa Rica", "Costarricense"), p("Nicaragua", "Nicaragüense"), p("Honduras", "Hondureño/a"), p("El Salvador", "Salvadoreño/a"), p("Guatemala", "Guatemalteco/a"), p("Puerto Rico", "Puertorriqueño/a"), p("Belice", "Beliceño/a"), p("Guyana", "Guyanés/a"), p("Surinam", "Surinamés/a"), p("Jamaica", "Jamaiquino/a"), p("Trinidad y Tobago", "Trinitense"), p("Bahamas", "Bahameño/a"), p("Barbados", "Barbadense"), p("Granada", "Granadino/a"), p("Santa Lucía", "Santalucense"), p("San Vicente y las Granadinas", "Sanvicentino/a"), p("Dominica", "Dominiqués/a"), p("Antigua y Barbuda", "Antiguano/a"), p("San Cristóbal y Nieves", "Sancristobaleño/a"),
  p("España", "Español/a"), p("Italia", "Italiano/a"), p("Alemania", "Alemán/a"), p("Francia", "Francés/a"), p("Reino Unido", "Británico/a"), p("Portugal", "Portugués/a"), p("Suiza", "Suizo/a"), p("Países Bajos", "Neerlandés/a"), p("Bélgica", "Belga"), p("Austria", "Austriaco/a"), p("Irlanda", "Irlandés/a"), p("Suecia", "Sueco/a"), p("Noruega", "Noruego/a"), p("Dinamarca", "Danés/a"), p("Finlandia", "Finlandés/a"), p("Islandia", "Islandés/a"), p("Polonia", "Polaco/a"), p("Rusia", "Ruso/a"), p("Ucrania", "Ucraniano/a"), p("Rumania", "Rumano/a"), p("Bulgaria", "Búlgaro/a"), p("Grecia", "Griego/a"), p("Croacia", "Croata"), p("Serbia", "Serbio/a"), p("Hungría", "Húngaro/a"), p("República Checa", "Checo/a"), p("Eslovaquia", "Eslovaco/a"), p("Eslovenia", "Esloveno/a"), p("Bosnia y Herzegovina", "Bosnio/a"), p("Montenegro", "Montenegrino/a"), p("Macedonia del Norte", "Macedonio/a"), p("Albania", "Albanés/a"), p("Kosovo", "Kosovar"), p("Moldavia", "Moldavo/a"), p("Bielorrusia", "Bielorruso/a"), p("Lituania", "Lituano/a"), p("Letonia", "Letón/a"), p("Estonia", "Estonio/a"), p("Luxemburgo", "Luxemburgués/a"), p("Malta", "Maltés/a"), p("Chipre", "Chipriota"), p("Andorra", "Andorrano/a"), p("Mónaco", "Monegasco/a"), p("Liechtenstein", "Liechtensteiniano/a"), p("San Marino", "Sanmarinense"), p("Ciudad del Vaticano", "Vaticano/a"),
  p("Estados Unidos", "Estadounidense"), p("Canadá", "Canadiense"),
  p("China", "Chino/a"), p("Japón", "Japonés/a"), p("Corea del Sur", "Surcoreano/a"), p("Corea del Norte", "Norcoreano/a"), p("India", "Indio/a"), p("Pakistán", "Pakistaní"), p("Bangladés", "Bangladesí"), p("Sri Lanka", "Esrilanqués/a"), p("Nepal", "Nepalí"), p("Filipinas", "Filipino/a"), p("Indonesia", "Indonesio/a"), p("Malasia", "Malasio/a"), p("Singapur", "Singapurense"), p("Tailandia", "Tailandés/a"), p("Vietnam", "Vietnamita"), p("Camboya", "Camboyano/a"), p("Laos", "Laosiano/a"), p("Birmania", "Birmano/a"), p("Mongolia", "Mongol/a"), p("Taiwán", "Taiwanés/a"), p("Afganistán", "Afgano/a"), p("Irán", "Iraní"), p("Irak", "Iraquí"), p("Siria", "Sirio/a"), p("Líbano", "Libanés/a"), p("Jordania", "Jordano/a"), p("Israel", "Israelí"), p("Palestina", "Palestino/a"), p("Arabia Saudita", "Saudí"), p("Emiratos Árabes Unidos", "Emiratí"), p("Catar", "Catarí"), p("Kuwait", "Kuwaití"), p("Baréin", "Bareiní"), p("Omán", "Omaní"), p("Yemen", "Yemení"), p("Turquía", "Turco/a"), p("Georgia", "Georgiano/a"), p("Armenia", "Armenio/a"), p("Azerbaiyán", "Azerbaiyano/a"), p("Kazajistán", "Kazajo/a"), p("Uzbekistán", "Uzbeko/a"), p("Turkmenistán", "Turcomano/a"), p("Kirguistán", "Kirguís/a"), p("Tayikistán", "Tayiko/a"),
  p("Egipto", "Egipcio/a"), p("Marruecos", "Marroquí"), p("Argelia", "Argelino/a"), p("Túnez", "Tunecino/a"), p("Libia", "Libio/a"), p("Sudán", "Sudanés/a"), p("Sudán del Sur", "Sursudanés/a"), p("Etiopía", "Etíope"), p("Eritrea", "Eritreo/a"), p("Somalia", "Somalí"), p("Kenia", "Keniano/a"), p("Tanzania", "Tanzano/a"), p("Uganda", "Ugandés/a"), p("Ruanda", "Ruandés/a"), p("Burundi", "Burundés/a"), p("República Democrática del Congo", "Congoleño/a"), p("República del Congo", "Congoleño/a"), p("Angola", "Angoleño/a"), p("Mozambique", "Mozambiqueño/a"), p("Zambia", "Zambiano/a"), p("Zimbabue", "Zimbabuense"), p("Malaui", "Malauí"), p("Namibia", "Namibio/a"), p("Botsuana", "Botsuano/a"), p("Sudáfrica", "Sudafricano/a"), p("Lesoto", "Lesotense"), p("Esuatini", "Esuatiniano/a"), p("Madagascar", "Malgache"), p("Mauricio", "Mauriciano/a"), p("Nigeria", "Nigeriano/a"), p("Ghana", "Ghanés/a"), p("Costa de Marfil", "Marfileño/a"), p("Senegal", "Senegalés/a"), p("Malí", "Maliense"), p("Níger", "Nigerino/a"), p("Chad", "Chadiano/a"), p("Camerún", "Camerunés/a"), p("Gabón", "Gabonés/a"), p("Guinea", "Guineano/a"), p("Guinea Ecuatorial", "Ecuatoguineano/a"), p("Guinea-Bisáu", "Bisauguineano/a"), p("Sierra Leona", "Sierraleonés/a"), p("Liberia", "Liberiano/a"), p("Togo", "Togolés/a"), p("Benín", "Beninés/a"), p("Burkina Faso", "Burkinés/a"), p("Mauritania", "Mauritano/a"), p("Gambia", "Gambiano/a"), p("Cabo Verde", "Caboverdiano/a"), p("Santo Tomé y Príncipe", "Santotomense"), p("República Centroafricana", "Centroafricano/a"), p("Yibuti", "Yibutiano/a"), p("Comoras", "Comorense"), p("Seychelles", "Seychellense"),
  p("Australia", "Australiano/a"), p("Nueva Zelanda", "Neozelandés/a"), p("Papúa Nueva Guinea", "Papú"), p("Fiyi", "Fiyiano/a"), p("Samoa", "Samoano/a"), p("Tonga", "Tongano/a"), p("Vanuatu", "Vanuatuense"), p("Islas Salomón", "Salomonense"), p("Kiribati", "Kiribatiano/a"), p("Tuvalu", "Tuvaluano/a"), p("Nauru", "Nauruano/a"), p("Palaos", "Palauano/a"), p("Micronesia", "Micronesio/a"), p("Islas Marshall", "Marshalés/a"),
  p("Bután", "Butanés/a"), p("Brunéi", "Bruneano/a"), p("Maldivas", "Maldivo/a"), p("Timor Oriental", "Timorense"),
];

const fold = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-zñ0-9]+/g, " ").trim();

/** Variantes de un gentilicio neutro: «Peruano/a» → peruano, peruana; «Chileno/a» → chileno, chilena; «Estadounidense» → estadounidense. */
function variants(gentilicio: string): string[] {
  const m = /^(.*?)([oaeé])\/a$/.exec(gentilicio);
  if (m) return [gentilicio.replace(/\/a$/, ""), `${m[1]}a`];
  const m2 = /^(.*?)(és|án|ín|ón|ol|ur)\/a$/.exec(gentilicio);
  if (m2) return [`${m2[1]}${m2[2]}`, `${m2[1]}${m2[2].replace("és", "esa").replace("án", "ana").replace("ín", "ina").replace("ón", "ona").replace("ol", "ola").replace("ur", "ura")}`];
  return [gentilicio];
}

const INDEX = new Map<string, string>();
for (const { pais, gentilicio } of PAISES) {
  if (!INDEX.has(fold(pais))) INDEX.set(fold(pais), gentilicio);
  for (const v of variants(gentilicio)) { const key = fold(v); if (!INDEX.has(key)) INDEX.set(key, gentilicio); }
  INDEX.set(fold(gentilicio), gentilicio);
}
INDEX.set("eeuu", "Estadounidense"); INDEX.set("usa", "Estadounidense"); INDEX.set("norteamericano", "Estadounidense"); INDEX.set("norteamericana", "Estadounidense");

/**
 * Lleva lo escrito o dictado a la forma de la lista («peruana» → «Peruano/a», «Perú» → «Peruano/a»).
 * Si no coincide con nada se devuelve tal cual (texto libre): nunca se rechaza un valor.
 */
export function normalizeNationality(value: string): string {
  const text = value.replace(/\s+/g, " ").trim();
  return INDEX.get(fold(text)) ?? text;
}
