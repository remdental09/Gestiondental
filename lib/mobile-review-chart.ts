import type { ChartAction, ChartSnapshot } from "./dictation/proposal.ts";
import { stableReviewValue } from "./live-review-revision.ts";

type Snapshot = ChartSnapshot & {history?: readonly {sourceEvolutionId?: number;sourceActionId?: string}[]};

/** Solo tras fallo de transporte. Un paso registrado en el historial no se vuelve a ejecutar,
 * aunque alguien haya corregido el hallazgo a continuación. */
export function reviewRecovery(action:ChartAction, before:Snapshot, current:Snapshot) {
  if (!action.sourceActionId || !action.sourceEvolutionId) return "check";
  if (current.history?.some(event=>event.sourceEvolutionId===action.sourceEvolutionId && event.sourceActionId===action.sourceActionId)) return "received";
  const tooth = action.tooth;
  const state = (data:Snapshot)=>[data.teeth[tooth],data.crowns?.[tooth],data.missingReason?.[tooth],data.extras?.[tooth],
    action.action==="setToothSurface" ? data.surfaces[tooth]?.[action.surface] : data.surfaces[tooth]];
  if (stableReviewValue(state(before))!==stableReviewValue(state(current))) return "check";
  return "retry";
}

export function reviewDetailMatches(action:ChartAction, chart:ChartSnapshot) {
  if (action.action==="setToothMissingReason") return chart.missingReason?.[action.tooth]===action.reason;
  if (action.action!=="setToothSurface" || action.underCrown || action.finding.condition!=="restored") return true;
  const face=chart.surfaces?.[action.tooth]?.[action.surface] as {restorationMaterial?:unknown;restorationStage?:unknown}|undefined;
  return (!action.finding.restorationMaterial || face?.restorationMaterial===action.finding.restorationMaterial) &&
    (!action.finding.restorationStage || face?.restorationStage===action.finding.restorationStage);
}
