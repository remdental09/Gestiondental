import { formatFdiTooth, isFdiTooth } from "./tooth-numbering.ts";
import { hasNoSurfaces, isLesionStatus } from "./tooth-status.ts";
import { androidTooth } from "./android-clinical.ts";
import { planToothMarks, type ToothAction } from "./live-chart.ts";

type Row = Record<string,unknown>;
const row = (v:unknown):Row => v && typeof v === "object" && !Array.isArray(v) ? v as Row : {};
const surfaceNames:Record<string,string> = {M:"mesial",O:"oclusal",D:"distal",V:"vestibular",P:"palatina o lingual"};

export function chartProblem(actions:ToothAction[]) {
  const targets = new Set<string>();
  const closed = new Set<number>();
  const faces = new Set<number>();
  for (const {name,args} of actions) {
    const tooth = Number(args.toothFDI);
    if (!isFdiTooth(tooth)) return "Aclara la pieza en FDI o numeración chilena.";
    const label = formatFdiTooth(tooth);
    const face = name === "set_tooth_surface";
    const target = tooth + ":" + (face ? args.surface : "estado");
    if (targets.has(target)) return "Hay dos cambios en el mismo sitio de " + label + ". ¿Cuál dejo?";
    targets.add(target);
    if (face) {
      faces.add(tooth);
      const f = row(args.finding);
      if (f.condition === "caries" && !f.depth) return "¿Qué profundidad tiene la caries en " + label + "?";
      if (f.condition !== "restored" && (f.restorationMaterial || f.restorationStage))
        return "Para registrar material y etapa en " + label + ", ¿corresponde una obturación?";
    } else if (!args.remove && hasNoSurfaces(String(args.status))) closed.add(tooth);
    if (faces.has(tooth) && closed.has(tooth)) return "El estado de " + label + " no admite superficies. ¿Qué debo registrar?";
  }
  return "";
}

export function androidMarks(args:Row) {
  const plan = planToothMarks(args);
  const changes = Array.isArray(args.changes) ? args.changes : [];
  if (changes.length > 32) plan.questions.push("Divide la orden en grupos de hasta 32 cambios.");
  for (const change of changes) {
    const c = row(change);
    const teeth = Array.isArray(c.teeth) && c.teeth.length ? c.teeth : [c.tooth];
    if (teeth.length > 52 || teeth.some(t => !androidTooth(t,c.numbering))) {
      if (!plan.questions.length) plan.questions.push("Aclara la pieza y la numeración antes de marcar.");
    }
    if ((c.restorationMaterial || c.restorationStage) && c.condition !== "restored")
      plan.questions.push("¿Es una obturación? Otra restauración no admite material ni etapa.");
  }
  const problem = chartProblem(plan.actions);
  if (!plan.questions.length && problem) plan.questions.push(problem);
  return plan;
}

function matches(chart:Row, {name,args}:ToothAction) {
  const tooth = String(args.toothFDI);
  const status = row(chart.teeth)[tooth] ?? chart[tooth];
  if (name === "set_tooth_surface") {
    const actual = row(row(row(chart.surfaces)[tooth])[String(args.surface)]);
    const wanted = row(args.finding);
    return !!wanted.condition && !hasNoSurfaces(String(status)) &&
      ["condition","depth","restorationStage","restorationMaterial"].every(key => wanted[key] == null || wanted[key] === actual[key]);
  }
  const extra = row(chart.extras)[tooth];
  const present = status === args.status || (isLesionStatus(String(args.status)) && Array.isArray(extra) && extra.includes(args.status));
  if (args.remove === true) return !present;
  const crown = row(row(chart.crowns)[tooth]);
  return present && (!args.crownMaterial || crown.material === args.crownMaterial) &&
    (!args.crownShade || crown.shade === args.crownShade) &&
    (!args.missingReason || row(chart.missingReason)[tooth] === args.missingReason);
}

type ChartIO = {
  current:()=>boolean;
  read:(patientId:number)=>Promise<unknown>;
  write:(action:ToothAction)=>Promise<unknown>;
};
const unavailable = () => ({saved:false,verified:false,uncertain:true, message:"No pude comprobar el odontograma completo. Relee la ficha antes de repetir cambios."});

/** Un solo sí. Tras una respuesta perdida solo se reintenta el destino ausente
 * si la versión de partida sigue intacta. El servidor comprueba esa versión y hace CAS. */
export async function applyAndroidChart(actions:ToothAction[], io:ChartIO) {
  const id = Number(actions[0]?.args.patientId);
  const problem = chartProblem(actions);
  if (!Number.isSafeInteger(id) || id <= 0 || actions.some(a => a.args.patientId !== id) || problem)
    return {saved:false,verified:false,blocked:true,message:problem || "Verifica la ficha."};
  const read = async () => {
    if (!io.current()) return null;
    const data = row(await io.read(id).catch(()=>null));
    if (!io.current() || data.found !== true || row(data.patient).id !== id ||
        !(data.odontogramUpdatedAt === null || typeof data.odontogramUpdatedAt === "string") ||
        !data.odontogram || typeof data.odontogram !== "object" || Array.isArray(data.odontogram)) return null;
    return {chart:row(data.odontogram),version:data.odontogramUpdatedAt};
  };
  const before = await read();
  if (!before) return unavailable();
  let version = before.version;
  let snapshot:Row | undefined = before.chart;
  let reason = "";
  let stop = false;
  let written = 0;
  for (const action of actions) {
    if (stop || !io.current()) break;
    if (snapshot && matches(snapshot,action)) continue;
    for (let attempt=0; attempt<2 && io.current(); attempt++) {
      const answer = row(await io.write({name:action.name,args:{...action.args,expectedChartVersion:version}}).catch(()=>null));
      if (answer.saved === true && answer.verified === true && answer.patientId === id && typeof answer.chartVersion === "string") {
        version = answer.chartVersion;
        written++;
        snapshot = undefined;
        break;
      }
      if (answer.saved === false || answer.error || answer.concurrentChange) {
        reason = String(answer.message || answer.error || "Cambio rechazado por el servidor.");
        stop = true;
        break;
      }
      const fresh = await read();
      if (!fresh) return unavailable();
      snapshot = fresh.chart;
      if (fresh.version !== version) {
        // Puede ser nuestra respuesta perdida o una edición de otro profesional.
        // Sin acuse exacto no se adopta una versión ajena para seguir escribiendo.
        stop = true;
        reason = "Cambió la versión. Revisa solo lo pendiente.";
        break;
      }
      if (matches(snapshot,action)) break;
      if (attempt === 1) { stop=true; reason="No se confirmó la escritura."; }
    }
  }
  const final = await read();
  if (!final) return unavailable();
  const failed = actions.filter(a=>!matches(final.chart,a)).map(({args})=>({
    tooth:formatFdiTooth(Number(args.toothFDI)), ...(args.surface ? {surface:surfaceNames[String(args.surface)]} : {}),
    message:reason || "El estado final no coincide con lo confirmado."
  }));
  const applied = actions.length - failed.length;
  const verified = failed.length === 0;
  const locations = failed.map(f=>[f.tooth,f.surface].filter(Boolean).join(" ")).join(", ");
  return {patientId:id, saved:verified, verified, partial:!verified && applied>0, applied, failed,
    message:verified ? (written ? "Odontograma actualizado y releído." : "Todos los cambios constan en el odontograma releído.") :
      "Verifiqué " + applied + " de " + actions.length + ". Pendiente: " + locations + ". " + reason + " No repitas el grupo completo."};
}
