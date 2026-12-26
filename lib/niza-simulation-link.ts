import {isClinicalDocumentKind} from "./clinical-documents.ts";
import type {Tool} from "./niza-operations.ts";
import type {Scope} from "./niza-simulation.ts";
export function simulationScope(tool:Tool,kind?:string):Scope|undefined{
 if(["document_save","document_issue","document_email","fill_clinical_document"].includes(tool))
   return isClinicalDocumentKind(kind)?kind:"all";
 if(["save_clinical_review","save_reviewed_evolution","revise_existing_evolution"].includes(tool))return "evolution";
 if(["save_budget_draft","send_budget_email","make_budget","prepare_budget_email"].includes(tool))return "budget";
}
