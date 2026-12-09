"use client";
import { Input } from "@/components/ui/input";
import { COUNTRIES } from "@/lib/clinician-profile";
import { DOCUMENT_LABEL, asDocumentType, documentInvalidMessage, displayDocument, isForeignType, isValidDocument, type DocumentType } from "@/lib/patient-document";

const PLACEHOLDER: Record<DocumentType, string> = {
  rut: "12.345.678-5",
  pasaporte: "Ej. AB1234567",
  extranjero: "Ej. 1-0234-0567 (Costa Rica), 8-123-456 (Panamá)…",
};
const NUMBER_LABEL: Record<DocumentType, string> = { rut: "RUN / RUT", pasaporte: "Número de pasaporte", extranjero: "Número de documento" };
const FOREIGN_COUNTRIES = COUNTRIES.filter(country => country !== "Chile" && country !== "Otro país");

/**
 * Tipo de documento + número. Chile: RUN/RUT con dígito verificador. Paciente extranjero sin RUT: pasaporte u otro
 * documento de su país (sin dígito verificador). Con `onCountryChange` se pide también el país que lo emitió.
 */
export function PatientDocumentField({ value, docType, onChange, inputRef, testId = "patient-document", country, onCountryChange }: { value: string; docType: DocumentType; onChange: (value: string, docType: DocumentType) => void; inputRef?: React.Ref<HTMLInputElement>; testId?: string; country?: string; onCountryChange?: (country: string) => void }) {
  const invalid = Boolean(value.trim()) && !isValidDocument(value, docType);
  return <div className="space-y-2">
    <label className="block space-y-1.5 text-sm font-medium">Tipo de documento
      <select value={docType} onChange={(event) => onChange(value, asDocumentType(event.target.value))} className="block h-12 w-full rounded-md border border-input bg-white px-3 text-base" data-testid={`${testId}-type`}>
        <option value="rut">{DOCUMENT_LABEL.rut}</option>
        <option value="pasaporte">{DOCUMENT_LABEL.pasaporte}</option>
        <option value="extranjero">{DOCUMENT_LABEL.extranjero}</option>
      </select>
    </label>
    <label className="block space-y-1.5 text-sm font-medium">{NUMBER_LABEL[docType]}
      <Input ref={inputRef} inputMode="text" autoCapitalize="characters" autoComplete="off" value={value} maxLength={isForeignType(docType) ? 30 : 14} onChange={(event) => onChange(event.target.value, docType)} onBlur={() => { if (value.trim() && isValidDocument(value, docType)) { const next = displayDocument(value, docType); if (next !== value) onChange(next, docType); } }} placeholder={PLACEHOLDER[docType]} aria-invalid={invalid} data-testid={testId} />
    </label>
    {invalid && <p className="text-sm text-[#a43542]" role="alert">{documentInvalidMessage(docType)}</p>}
    {isForeignType(docType) && onCountryChange && <label className="block space-y-1.5 text-sm font-medium">{docType === "pasaporte" ? "País del pasaporte" : "País del documento"}
      <Input value={country ?? ""} maxLength={60} list={`${testId}-countries`} autoComplete="off" onChange={(event) => onCountryChange(event.target.value)} placeholder="Ej. Perú, Venezuela, Haití…" data-testid={`${testId}-country`} />
      <datalist id={`${testId}-countries`}>{FOREIGN_COUNTRIES.map(item => <option key={item} value={item} />)}</datalist>
    </label>}
  </div>;
}
