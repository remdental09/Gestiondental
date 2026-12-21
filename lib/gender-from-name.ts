// Género deducido del primer nombre (21-dic-2026, pedido de un usuario de Niza: «por nombres masculinos o femeninos
// evidentes que se salte esa pregunta; salvo que sea un nombre muy raro, que pregunte»).
// Solo nombres evidentes: listas de nombres comunes en Chile y terminaciones claras (-a femenino, -o masculino) con sus
// excepciones conocidas. Un nombre ambiguo (Ariel, Alex, Cruz…) o desconocido sin terminación clara devuelve null y
// Niza pregunta. El profesional siempre puede corregirlo («es masculino»).

export type InferredGender = "Femenino" | "Masculino";

const fold = (value: string) => value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^a-z\s-]/g, " ").replace(/\s+/g, " ").trim();
const set = (names: string) => new Set(names.split(/\s+/).filter(Boolean));

const FEMALE = set(`
  ada adela adriana agustina aida alejandra alicia alma amanda amelia ana andrea angela angelica anita antonella antonia
  araceli ariadna aurora barbara beatriz belen benjamina berta blanca camila carla carmen carolina catalina cecilia celia
  constanza claudia clara cristina daniela debora delia diana dolores dominga elena elisa eliana elizabeth elsa emilia emma
  erika esperanza estela ester esther eugenia eva fabiola fernanda filomena florencia francisca gabriela gladys gloria graciela
  hilda ignacia ines ingrid irene iris isabel isidora ivonne jacqueline jael javiera jimena josefa josefina juana julia juliana
  karen karina katherine laura leonor leticia lidia lilian liliana lorena lucia luisa luz macarena magdalena maite manuela
  marcela margarita maria mariana maribel maricel marisol marta martina matilde mercedes mia micaela milagros mireya monica
  nancy natalia nicole noemi nora norma olga olivia pamela patricia paula paulina pia priscila raquel rebeca rocio romina rosa
  rosario rosalia ruth sandra sara silvia sofia soledad sonia susana tamara teresa trinidad valentina valeria vanessa veronica
  victoria violeta viviana ximena yasna yolanda yessica jessica zoe consuelo amparo socorro carmela fresia hortensia
  edith judith ruth miriam maribel beatriz ines isabel raquel abigail allison ashley ivette lisette mabel marlene maite noelia
  ester raquel loreto pilar paz mercedes dafne denisse denise solange scarlett yanet janet jeannette jenny
`);

const MALE = set(`
  abel abraham adolfo adrian agustin alan alberto alejandro alfonso alfredo alonso alvaro amador andres angel anibal antonio
  armando arturo augusto bastian benjamin bernardo braulio bruno camilo carlos cesar cristian cristobal clemente damian daniel
  dario david diego eduardo elias emilio enrique ernesto esteban eugenio fabian federico felipe fernando francisco gabriel
  gaspar gerardo german gonzalo gregorio guillermo gustavo hector hernan horacio hugo ignacio isaac ismael ivan jaime javier
  jesus joaquin jorge jose juan julian julio leandro leonardo leon lucas luciano luis manuel marcelo marcos mario martin mateo
  matias mauricio maximiliano miguel moises nelson nicolas oscar osvaldo pablo patricio pedro rafael ramon raul renato ricardo
  roberto rodrigo rodolfo rolando ruben samuel santiago sebastian sergio simon tomas ulises vicente victor waldo walter william
  ximeno agustin alexis benjamin bautista borja luca joshua nicola garcilaso josue elias tobias jonas thiago dylan kevin brian
  bryan jhon john jean marco franco gino aldo hernaldo reinaldo ronaldo osvaldo heriberto norberto fidel manuel abel isaias
  jeremias zacarias matias tobias lisandro leopoldo segundo primo octavio
`);

// Nombres que en Chile se usan para ambos o cuyo género no es evidente: se pregunta.
const AMBIGUOUS = set(`
  ariel alex alexis sasha sacha noa noah cruz guadalupe dominique dominic yael darcy isis jordan cameron andy francis
  ali eli gael elian ainhoa nicol trini maxi pau jean-pierre jesse jamie kim robin morgan
`);

// Terminación clara con excepciones: «Bautista», «Luca» (-a masculinos) y «Rosario», «Consuelo» (-o femeninos).
const MALE_IN_A = set(`bautista luca nicola joshua borja garcilaso elias josua sacha sasha jonas mustafa`);
const FEMALE_IN_O = set(`rosario consuelo amparo socorro rocio pilar sol`);

/** Primer nombre de pila de «María José Pérez» → «maria»; «Juan Pablo» → «juan». */
export function firstGivenName(fullName: string): string {
  return fold(fullName).split(" ").find(word => word.length > 1 && !["dr", "dra", "don", "dona", "sr", "sra", "srta"].includes(word)) ?? "";
}

/** Género evidente por el primer nombre, o null si es raro o ambiguo (entonces se pregunta). */
export function inferGenderFromName(fullName: string): InferredGender | null {
  const name = firstGivenName(fullName);
  if (name.length < 2 || AMBIGUOUS.has(name)) return null;
  const female = FEMALE.has(name), male = MALE.has(name);
  if (female !== male) return female ? "Femenino" : "Masculino";
  if (female && male) return null;
  if (MALE_IN_A.has(name)) return "Masculino";
  if (FEMALE_IN_O.has(name)) return "Femenino";
  // Nombres poco comunes con terminación clara: «Edelmira», «Clotilde», «Rigoberto». Desde 4 letras, para no adivinar con «Ka».
  if (name.length >= 4 && name.endsWith("a")) return "Femenino";
  if (name.length >= 4 && name.endsWith("o")) return "Masculino";
  return null;
}
