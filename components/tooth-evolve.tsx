"use client";
import { useEffect, useRef, useState } from "react";
import { Mic, MicOff } from "lucide-react";
import { LivePreviewText, useLivePreview } from "@/components/live-preview-text";
import { createAudioTranscription } from "@/lib/dictation/audio-transcription";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { APICAL_STATUSES, ENDO_STATUSES, FRACTURE_STATUSES } from "@/lib/tooth-status";
import {
  BRIDGE_ROLES,
  CROWN_MATERIALS,
  DESTARTRAJE_SCOPES,
  EVOLVE_MATERIALS,
  EVOLVE_PRESETS,
  INLAY_MATERIALS,
  INLAY_SUBTYPES,
  KIND_LABEL,
  ORTHO_ACTIONS,
  POST_SUBTYPES,
  REMOVABLE_KINDS,
  REMOVABLE_STAGES,
  VENEER_SUBTYPES,
  evolveProblem,
  canEvolveZone,
  evolveDestination,
  suggestEvolveTarget,
  type EvolveInput,
  type EvolvePreset,
  type EvolveSpecialty,
  type EvolveTarget,
} from "@/lib/tooth-evolve";
import { zoneOptions, zoneValue } from "@/lib/treatment-zones";
import { faceName } from "@/lib/tooth-story";
import { formatFdi, type OdontogramSurface, type SurfaceFinding } from "@/app/clinical-data";

const FACES: OdontogramSurface[] = ["V", "P", "M", "D", "O"];
const SPECIALTIES: readonly ("Todas" | EvolveSpecialty)[] = [
  "Todas",
  "Básicas",
  "Operatoria",
  "Prótesis fija",
  "Prótesis removible",
  "Conductos",
  "Cirugía / Implantes",
  "Perio / Orto",
];

const sameFaces = (a: OdontogramSurface[], b: OdontogramSurface[]) => a.length === b.length && b.every(face => a.includes(face));
const surfacePresets = (tooth: number): Array<{ id: string; label: string; faces: OdontogramSurface[] }> => {
  const quadrant = Math.floor(tooth / 10);
  const innerLabel = quadrant === 3 || quadrant === 4 || quadrant === 7 || quadrant === 8 ? "L" : "P";
  return [
    { id: "O", label: "O", faces: ["O"] },
    { id: "O-M", label: "O-M", faces: ["O", "M"] },
    { id: "O-D", label: "O-D", faces: ["O", "D"] },
    { id: "M-O-D", label: "M-O-D", faces: ["M", "O", "D"] },
    { id: "V", label: "V", faces: ["V"] },
    { id: innerLabel, label: innerLabel, faces: ["P"] },
    { id: "todas", label: "Todas", faces: ["V", "P", "M", "D", "O"] },
    { id: "limpiar", label: "Limpiar", faces: [] },
  ];
};
const fieldClass = "mt-1 block h-10 w-full rounded-lg border border-[#e5dad1] bg-white px-3 text-sm";

function SurfacePicker({
  tooth,
  legend,
  chosenFaces,
  onChange,
}: {
  tooth: number;
  legend: string;
  chosenFaces: OdontogramSurface[];
  onChange: (next: OdontogramSurface[]) => void;
}) {
  return (
    <fieldset className="text-xs font-medium text-[#5b5769]">
      <legend>{legend}</legend>
      <div className="mt-1.5 flex flex-wrap gap-1.5" role="group" aria-label="Combinaciones rápidas de caras">
        {surfacePresets(tooth).map(preset => {
          const active = preset.faces.length > 0 && sameFaces(chosenFaces, preset.faces);
          return (
            <button
              key={preset.id}
              type="button"
              data-testid={`evolve-preset-${preset.id}`}
              aria-pressed={active}
              onClick={() => onChange([...preset.faces])}
              className={`rounded-md border px-2.5 py-1 text-xs font-semibold transition ${active ? "border-[#594775] bg-[#594775] text-white" : "border-[#e5dad1] bg-[#fcf9f6] text-[#594775] hover:bg-[#f7f1eb]"}`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {FACES.map(face => (
          <label key={face} className={`inline-flex items-center gap-1 rounded-full border px-3 py-1 ${chosenFaces.includes(face) ? "border-[#594775] bg-[#f7f1eb]" : "border-[#e9e0d8]"}`}>
            <input
              type="checkbox"
              data-evolve-face={face}
              checked={chosenFaces.includes(face)}
              onChange={e => onChange(e.target.checked ? [...chosenFaces, face] : chosenFaces.filter(item => item !== face))}
            />
            {faceName(face, tooth)}
          </label>
        ))}
      </div>
    </fieldset>
  );
}

/** Una sola propuesta clínica, con alcance y detalle manual o dictado. */
export function ToothEvolve({ tooth, surfaces, today, onEvolve, disabled }: {
  tooth: number; surfaces: Partial<Record<OdontogramSurface, SurfaceFinding>>; today: string; disabled?: boolean;
  onEvolve: (input: EvolveInput, date: string, note: string, target: EvolveTarget) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [specialty, setSpecialty] = useState<"Todas" | EvolveSpecialty>("Todas");
  const [presetSearch, setPresetSearch] = useState("");
  const [presetId, setPresetId] = useState<string>("resina");
  const [kind, setKind] = useState<EvolveInput["kind"]>("obturacion");
  const [date, setDate] = useState(today);
  const [note, setNote] = useState("");
  const [scopeValue, setScopeValue] = useState("tooth");
  const [audioStatus, setAudioStatus] = useState("idle");
  const [voiceError, setVoiceError] = useState("");
  const engine = useRef<ReturnType<typeof createAudioTranscription> | null>(null);
  if (engine.current === null) engine.current = createAudioTranscription();
  useEffect(() => () => engine.current?.abort(), []);
  const [faces, setFaces] = useState<OdontogramSurface[] | null>(null);
  const [material, setMaterial] = useState("Resina compuesta");
  const [crownMaterial, setCrownMaterial] = useState("Zirconio");
  const [inlaySubtype, setInlaySubtype] = useState<typeof INLAY_SUBTYPES[number]>("Overlay");
  const [inlayMaterial, setInlayMaterial] = useState<string>("Disilicato");
  const [inlayFaces, setInlayFaces] = useState<OdontogramSurface[]>(["O", "D"]);
  const [sealFaces, setSealFaces] = useState<OdontogramSurface[]>(["O"]);
  const [veneerSubtype, setVeneerSubtype] = useState<typeof VENEER_SUBTYPES[number]>("Indirecta cerámica / disilicato");
  const [postSubtype, setPostSubtype] = useState<typeof POST_SUBTYPES[number]>("Perno de fibra y muñón");
  const [bridgeRole, setBridgeRole] = useState<typeof BRIDGE_ROLES[number]>("Pilar de puente");
  const [removableKind, setRemovableKind] = useState<typeof REMOVABLE_KINDS[number]>("Parcial metálica");
  const [removableStage, setRemovableStage] = useState<typeof REMOVABLE_STAGES[number]>("Instalación / entrega");
  const [destartrajeScope, setDestartrajeScope] = useState<typeof DESTARTRAJE_SCOPES[number]>("supragingival y profilaxis");
  const [orthoAction, setOrthoAction] = useState<typeof ORTHO_ACTIONS[number]>("Instalación / control de bracket o aditamento");
  const [implantStatus, setImplantStatus] = useState<"Implante" | "Implante con pilar">("Implante");
  const [withCrown, setWithCrown] = useState(false);
  const [provisional, setProvisional] = useState<boolean | null>(null);
  const [reason, setReason] = useState<"caries" | "other" | "unknown">("unknown");
  const [lesion, setLesion] = useState<string>(APICAL_STATUSES[0]);
  const [endo, setEndo] = useState<string>(ENDO_STATUSES[0]);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const cariesFaces = FACES.filter(face => surfaces[face]?.condition === "caries");
  const chosenFaces = faces ?? cariesFaces;
  // Se propone marcada si la nota dice «provisoria»; decide el cirujano dentista.
  const isProvisional = provisional ?? /provisori/i.test(note);
  const temp = isProvisional ? { provisional: true } : {};
  const dentition = Math.floor(tooth / 10) >= 5 ? "temp" : "perm";
  const availableZones = zoneOptions(dentition).filter(option => option.group === "general" && option.key !== "parcial" || option.group === "cuadrante" || option.group === "sextante");
  const selectedPreset = EVOLVE_PRESETS.find(preset => preset.id === presetId && preset.kind === kind);

  const applyPreset = (preset: EvolvePreset) => {
    setPresetId(preset.id);
    setKind(preset.kind);
    const target = suggestEvolveTarget(preset, tooth);
    setScopeValue(target.kind === "zone" ? target.zone : "tooth");
    const d = preset.defaults;
    if (d?.material) setMaterial(d.material);
    if (d?.crownMaterial) setCrownMaterial(d.crownMaterial);
    if (typeof d?.provisional === "boolean") setProvisional(d.provisional);
    else setProvisional(null);
    if (d?.inlaySubtype) setInlaySubtype(d.inlaySubtype);
    if (d?.inlayMaterial) setInlayMaterial(d.inlayMaterial);
    if (d?.veneerSubtype) setVeneerSubtype(d.veneerSubtype);
    if (d?.postSubtype) setPostSubtype(d.postSubtype);
    if (d?.bridgeRole) setBridgeRole(d.bridgeRole);
    if (d?.removableKind) setRemovableKind(d.removableKind);
    if (d?.removableStage) setRemovableStage(d.removableStage);
    if (d?.destartrajeScope) setDestartrajeScope(d.destartrajeScope);
    if (d?.endoStatus) setEndo(d.endoStatus);
    if (d?.orthoAction) setOrthoAction(d.orthoAction);
    if (d?.implantStatus) setImplantStatus(d.implantStatus);
  };

  const specialtyPresets = specialty === "Todas"
    ? EVOLVE_PRESETS
    : EVOLVE_PRESETS.filter(item => item.specialty === specialty);
  const visiblePresets = specialtyPresets.filter(item => item.label.toLocaleLowerCase("es").includes(presetSearch.trim().toLocaleLowerCase("es")));

  const build = (): EvolveInput => {
    switch (kind) {
      case "obturacion": return { kind, surfaces: chosenFaces, material };
      case "sellante": return { kind, surfaces: sealFaces };
      case "destartraje": return { kind, scope: destartrajeScope };
      case "fluor": return { kind };
      case "corona": return { kind, material: crownMaterial, ...temp };
      case "incrustacion": return { kind, subtype: inlaySubtype, surfaces: inlayFaces, material: inlayMaterial, ...temp };
      case "carilla": return { kind, subtype: veneerSubtype, ...temp };
      case "perno": return { kind, subtype: postSubtype };
      case "puente": return { kind, role: bridgeRole, material: crownMaterial, ...temp };
      case "protesis_removible": return { kind, prosthesisKind: removableKind, stage: removableStage };
      case "implante": return { kind, status: implantStatus, ...(withCrown ? { crownMaterial, ...temp } : {}) };
      case "extraccion": return { kind, reason };
      case "endodoncia": return { kind, status: endo };
      case "pulido_radicular": return { kind };
      case "ortodoncia": return { kind, actionKind: orthoAction };
      case "lesion": return { kind, status: lesion };
      case "prestacion": return { kind, label: selectedPreset?.label ?? "" };
      default: return { kind: "nota" };
    }
  };

  const save = async () => {
    const input = build(), problem = evolveProblem(input, note, date, today);
    if (problem) { setMessage(problem); return; }
    if (scopeValue !== "tooth" && !canEvolveZone(input)) { setMessage("Esta prestación necesita una pieza concreta para actualizar el odontograma."); return; }
    setSaving(true); setMessage("");
    // Si el guardado queda a medias, el reintento repite las mismas caras y no crea otra evolución.
    if (input.kind === "obturacion") setFaces(input.surfaces);
    try { await onEvolve(input, date, note, scopeValue === "tooth" ? { kind: "tooth", tooth } : { kind: "zone", zone: scopeValue }); setOpen(false); setNote(""); setFaces(null); setProvisional(null); setDate(today); }
    catch (e) { setMessage(e instanceof Error ? e.message : "No se pudo guardar la evolución."); }
    finally { setSaving(false); }
  };

  const supportsProvisional =
    kind === "corona" ||
    kind === "incrustacion" ||
    kind === "carilla" ||
    kind === "puente" ||
    (kind === "implante" && withCrown);

  const livePreview = useLivePreview();
  const startDictation = () => {
    if (!engine.current?.isSupported()) { setVoiceError(engine.current?.unsupportedMessage() ?? "No está disponible el micrófono."); return; }
    setVoiceError("");
    livePreview.reset();
    engine.current.start(note, {
      onStatus: status => setAudioStatus(status),
      ...livePreview.handlers,
      onTranscript: text => setNote(text.slice(0, 300)),
      onEnd: () => setAudioStatus("idle"),
      onError: error => { setVoiceError(error); setAudioStatus("idle"); },
    });
  };

  return <>
    <div className="group relative min-w-0 max-w-full">
      <div className="flex min-w-0 flex-wrap items-center gap-2">
        <button type="button" data-testid="evolve-open" disabled={disabled} onClick={() => { setMessage(""); setOpen(true); }} title="Elige una prestación frecuente, indica la fecha y confirma antes de guardar la evolución de esta pieza." className="min-h-12 max-w-full rounded-xl border-2 border-[#594775] bg-white px-4 py-2.5 text-left text-sm font-semibold leading-5 text-[#594775] hover:bg-[#f9f4f0] focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#594775] disabled:opacity-50 sm:text-base">Evolucionar por prestaciones preconfiguradas</button>
        <button type="button" aria-label="Cómo funciona evolucionar por prestaciones preconfiguradas" aria-describedby="evolve-help" className="flex size-10 shrink-0 items-center justify-center rounded-full border border-[#a29cbb] bg-[#fbf8f5] text-sm font-bold text-[#594775] focus-visible:outline-2 focus-visible:outline-[#594775]" onClick={event => event.currentTarget.focus()}>?</button>
      </div>
      <p id="evolve-help" role="tooltip" className="mt-2 hidden max-w-md rounded-lg border border-[#e5dad1] bg-[#fbf8f5] p-3 text-sm leading-5 text-[#4b3f5e] group-hover:block group-focus-within:block">Elige una prestación frecuente para esta pieza, revisa el hallazgo y la fecha, y confirma. La app registra la evolución y actualiza el odontograma según lo que confirmes.</p>
    </div>
    <Dialog open={open} onOpenChange={next => { if (!next) { engine.current?.abort(); setAudioStatus("idle"); } setOpen(next); }}>
      <DialogContent className="max-h-[90dvh] max-w-lg overflow-y-auto bg-white" data-testid="evolve-dialog" data-evolve-tooth={tooth} data-evolve-preset={selectedPreset?.id ?? ""}>
        <DialogHeader>
          <DialogTitle>Evolución rápida · FDI {formatFdi(tooth)}</DialogTitle>
          <DialogDescription>Elige una prestación y su alcance. Puedes agregar un detalle por voz o escrito antes de confirmar.</DialogDescription>
        </DialogHeader>
        <div className="space-y-3 text-sm">
          <div>
            <p className="text-xs font-medium text-[#5b5769]">Prestaciones frecuentes por especialidad</p>
            <div className="mt-1.5 flex flex-wrap gap-1" role="group" aria-label="Filtrar prestaciones por especialidad">
              {SPECIALTIES.map(item => (
                <button
                  key={item}
                  type="button"
                  aria-pressed={specialty === item}
                  onClick={() => setSpecialty(item)}
                  className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition ${specialty === item ? "border-[#594775] bg-[#594775] text-white" : "border-[#e5dad1] bg-[#fcf9f6] text-[#594775] hover:bg-[#f7f1eb]"}`}
                >
                  {item === "Todas" ? `Todas (${EVOLVE_PRESETS.length})` : `${item} (${EVOLVE_PRESETS.filter(preset => preset.specialty === item).length})`}
                </button>
              ))}
            </div>
            <label className="mt-3 block text-xs font-semibold text-[#5b5769]">Buscar prestación
              <input type="search" value={presetSearch} onChange={event => setPresetSearch(event.target.value)} placeholder="Ej.: pulpectomía, control, prótesis" className={fieldClass} data-testid="evolve-search" />
            </label>
            <label className="mt-3 block text-xs font-semibold text-[#5b5769]">Alcance de la atención
              <select value={scopeValue} onChange={event => setScopeValue(event.target.value)} className={fieldClass} data-testid="evolve-scope">
                <option value="tooth">Pieza FDI {formatFdi(tooth)}</option>
                {canEvolveZone(build()) && <>
                  <optgroup label="Boca y arcadas">{availableZones.filter(option => option.group === "general").map(option => <option key={option.key} value={zoneValue(dentition, option.key)}>{option.label}</option>)}</optgroup>
                  <optgroup label="Cuadrantes">{availableZones.filter(option => option.group === "cuadrante").map(option => <option key={option.key} value={zoneValue(dentition, option.key)}>{option.label}</option>)}</optgroup>
                  <optgroup label="Sextantes">{availableZones.filter(option => option.group === "sextante").map(option => <option key={option.key} value={zoneValue(dentition, option.key)}>{option.label}</option>)}</optgroup>
                </>}
              </select>
              <span className="mt-1 block font-normal text-[#6e6b7b]">La app propone el alcance; puedes cambiarlo antes de guardar.</span>
            </label>
            <div className="mt-2 grid max-h-44 grid-cols-1 gap-1.5 overflow-y-auto rounded-lg border border-[#f5ede6] bg-[#fdfaf8] p-2 sm:grid-cols-2" data-testid="evolve-presets-grid">
              {visiblePresets.map(preset => {
                const selected = presetId === preset.id && kind === preset.kind;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    data-testid={`evolve-quick-${preset.id}`}
                    aria-label={preset.label}
                    aria-pressed={selected}
                    onClick={() => applyPreset(preset)}
                    className={`rounded-md border px-2.5 py-1.5 text-left text-xs font-medium transition ${selected ? "border-[#594775] bg-[#f7f1eb] font-semibold text-[#4b3f5e]" : "border-[#ece5de] bg-white text-[#42565c] hover:border-[#bbb6c9]"}`}
                  >
                    <span className="block truncate">{preset.label}</span>
                    <span className="block text-[10px] text-[#6e6b7b]">{preset.specialty}</span>
                  </button>
                );
              })}
              {visiblePresets.length === 0 && <p className="p-2 text-xs text-[#6e6b7b]">No hay prestaciones con ese nombre en esta especialidad.</p>}
            </div>
          </div>

          <label className="block text-xs font-medium text-[#5b5769]">¿Qué se hizo?
            <select
              data-testid="evolve-kind"
              value={kind}
              onChange={e => { setKind(e.target.value as EvolveInput["kind"]); setPresetId(""); setScopeValue("tooth"); }}
              className={fieldClass}
            >
              {(Object.keys(KIND_LABEL) as EvolveInput["kind"][]).filter(item => item !== "prestacion" || selectedPreset).map(item => (
                <option key={item} value={item}>{KIND_LABEL[item]}</option>
              ))}
            </select>
          </label>

          {kind === "obturacion" && <>
            <SurfacePicker
              tooth={tooth}
              legend={`Caras obturadas${cariesFaces.length ? " (marcadas las que tienen caries)" : ""}`}
              chosenFaces={chosenFaces}
              onChange={setFaces}
            />
            <label className="block text-xs font-medium text-[#5b5769]">Material
              <select value={material} onChange={e => setMaterial(e.target.value)} className={fieldClass}>
                {EVOLVE_MATERIALS.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>
          </>}

          {kind === "sellante" && (
            <SurfacePicker tooth={tooth} legend="Caras selladas" chosenFaces={sealFaces} onChange={setSealFaces} />
          )}

          {kind === "destartraje" && (
            <label className="block text-xs font-medium text-[#5b5769]">Alcance
              <select value={destartrajeScope} onChange={e => setDestartrajeScope(e.target.value as typeof destartrajeScope)} className={fieldClass}>
                {DESTARTRAJE_SCOPES.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
          )}

          {kind === "corona" && (
            <label className="block text-xs font-medium text-[#5b5769]">Material de la corona
              <select value={crownMaterial} onChange={e => setCrownMaterial(e.target.value)} className={fieldClass}>
                {CROWN_MATERIALS.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>
          )}

          {kind === "incrustacion" && <>
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block text-xs font-medium text-[#5b5769]">Tipo
                <select value={inlaySubtype} onChange={e => setInlaySubtype(e.target.value as typeof inlaySubtype)} className={fieldClass}>
                  {INLAY_SUBTYPES.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-[#5b5769]">Material
                <select value={inlayMaterial} onChange={e => setInlayMaterial(e.target.value)} className={fieldClass}>
                  {INLAY_MATERIALS.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
            </div>
            <SurfacePicker tooth={tooth} legend="Caras abarcadas (opcional)" chosenFaces={inlayFaces} onChange={setInlayFaces} />
          </>}

          {kind === "carilla" && (
            <label className="block text-xs font-medium text-[#5b5769]">Tipo de carilla (vestibular)
              <select value={veneerSubtype} onChange={e => setVeneerSubtype(e.target.value as typeof veneerSubtype)} className={fieldClass}>
                {VENEER_SUBTYPES.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
          )}

          {kind === "perno" && (
            <label className="block text-xs font-medium text-[#5b5769]">Tipo de perno / muñón
              <select value={postSubtype} onChange={e => setPostSubtype(e.target.value as typeof postSubtype)} className={fieldClass}>
                {POST_SUBTYPES.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
          )}

          {kind === "puente" && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block text-xs font-medium text-[#5b5769]">Rol en el puente
                <select value={bridgeRole} onChange={e => setBridgeRole(e.target.value as typeof bridgeRole)} className={fieldClass}>
                  {BRIDGE_ROLES.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-[#5b5769]">Material
                <select value={crownMaterial} onChange={e => setCrownMaterial(e.target.value)} className={fieldClass}>
                  {CROWN_MATERIALS.map(item => <option key={item}>{item}</option>)}
                </select>
              </label>
            </div>
          )}

          {kind === "protesis_removible" && (
            <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <label className="block text-xs font-medium text-[#5b5769]">Tipo de prótesis
                <select value={removableKind} onChange={e => setRemovableKind(e.target.value as typeof removableKind)} className={fieldClass}>
                  {REMOVABLE_KINDS.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
              <label className="block text-xs font-medium text-[#5b5769]">Etapa
                <select value={removableStage} onChange={e => setRemovableStage(e.target.value as typeof removableStage)} className={fieldClass}>
                  {REMOVABLE_STAGES.map(item => <option key={item} value={item}>{item}</option>)}
                </select>
              </label>
            </div>
          )}

          {kind === "implante" && <>
            <label className="block text-xs font-medium text-[#5b5769]">Etapa del implante
              <select value={implantStatus} onChange={e => setImplantStatus(e.target.value as "Implante" | "Implante con pilar")} className={fieldClass}>
                <option value="Implante">Implante (sumergido o con corona)</option>
                <option value="Implante con pilar">Implante con pilar, sin corona</option>
              </select>
            </label>
            <label className="flex items-center gap-2 text-xs font-medium text-[#5b5769]">
              <input type="checkbox" checked={withCrown} onChange={e => setWithCrown(e.target.checked)} />
              Ya tiene corona sobre el implante
            </label>
            {withCrown && (
              <label className="block text-xs font-medium text-[#5b5769]">Material de la corona
                <select value={crownMaterial} onChange={e => setCrownMaterial(e.target.value)} className={fieldClass}>
                  {CROWN_MATERIALS.map(item => <option key={item}>{item}</option>)}
                </select>
              </label>
            )}
          </>}

          {supportsProvisional && (
            <label className="flex items-center gap-2 text-xs font-medium text-[#5b5769]">
              <input type="checkbox" data-testid="evolve-provisional" checked={isProvisional} onChange={e => setProvisional(e.target.checked)} />
              Es provisoria / temporal (falta la definitiva)
            </label>
          )}

          {kind === "extraccion" && (
            <label className="block text-xs font-medium text-[#5b5769]">Causa de la pérdida
              <select value={reason} onChange={e => setReason(e.target.value as typeof reason)} className={fieldClass}>
                <option value="unknown">Sin registrar</option>
                <option value="caries">Caries</option>
                <option value="other">Otra causa</option>
              </select>
            </label>
          )}

          {kind === "endodoncia" && (
            <label className="block text-xs font-medium text-[#5b5769]">¿En qué quedó?
              <select data-testid="evolve-endo" value={endo} onChange={e => setEndo(e.target.value)} className={fieldClass}>
                {ENDO_STATUSES.map(item => <option key={item}>{item}</option>)}
              </select>
            </label>
          )}

          {kind === "ortodoncia" && (
            <label className="block text-xs font-medium text-[#5b5769]">Actividad de ortodoncia / plano
              <select value={orthoAction} onChange={e => setOrthoAction(e.target.value as typeof orthoAction)} className={fieldClass}>
                {ORTHO_ACTIONS.map(item => <option key={item} value={item}>{item}</option>)}
              </select>
            </label>
          )}

          {kind === "lesion" && (
            <label className="block text-xs font-medium text-[#5b5769]">Lesión
              <select value={lesion} onChange={e => setLesion(e.target.value)} className={fieldClass}>
                <optgroup label="Lesiones apicales">{APICAL_STATUSES.map(item => <option key={item}>{item}</option>)}</optgroup>
                <optgroup label="Fracturas">{FRACTURE_STATUSES.map(item => <option key={item}>{item}</option>)}</optgroup>
              </select>
            </label>
          )}

          <label className="block text-xs font-medium text-[#5b5769]">Fecha en que se hizo
            <input type="date" data-testid="evolve-date" value={date} max={today} onChange={e => setDate(e.target.value)} className={fieldClass} />
          </label>
          <LivePreviewText preview={livePreview} recording={audioStatus === "recording"} transcribing={audioStatus === "transcribing"} />
          <label className="block text-xs font-medium text-[#5b5769]">{kind === "nota" ? "Evolución" : "Nota (opcional)"}
            <textarea data-testid="evolve-note" value={note} maxLength={kind === "nota" ? 400 : 300} onChange={e => setNote(e.target.value)} rows={3} className="mt-1 block w-full rounded-lg border border-[#e5dad1] bg-white px-3 py-2 text-sm" />
          </label>
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" disabled={saving || audioStatus === "starting" || audioStatus === "transcribing"} onClick={() => audioStatus === "recording" ? engine.current?.stop() : startDictation()} className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#594775] px-3 text-sm font-semibold text-[#594775] disabled:opacity-50" data-testid="evolve-dictate-detail">{audioStatus === "recording" ? <MicOff className="size-4" /> : <Mic className="size-4" />}{audioStatus === "recording" ? "Terminar dictado" : audioStatus === "transcribing" ? "Transcribiendo…" : "Dictar detalle"}</button>
            <span className="text-xs text-[#6e6b7b]">Se añade al mismo borrador; revisa el texto antes de guardar.</span>
          </div>
          {voiceError && <p role="alert" className="text-xs text-rose-700">{voiceError}</p>}
          <div data-testid="evolve-destination" className="rounded-lg border border-[#e5dad1] bg-[#fbf8f5] p-3 text-sm text-[#4b3f5e]">
            <strong className="block">Antes de guardar</strong>
            <span className="mt-1 block">{selectedPreset?.label ?? KIND_LABEL[kind]} · {scopeValue === "tooth" ? `FDI ${formatFdi(tooth)}` : availableZones.find(option => zoneValue(dentition, option.key) === scopeValue)?.label ?? "Alcance por revisar"} · {date ? date.split("-").reverse().join("-") : "fecha pendiente"}</span>
            <span className="mt-1 block font-semibold">{scopeValue !== "tooth" || evolveDestination(tooth, build(), date) === "historial" ? "Solo evolución: no se dibuja una marca dental." : "Evolución + odontograma: se actualizará esta pieza."}</span>
          </div>
          {message && <p role="alert" data-testid="evolve-message" className="text-xs font-medium text-rose-700">{message}</p>}
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => { engine.current?.abort(); setAudioStatus("idle"); setOpen(false); }} className="h-10 rounded-lg border border-[#e5dad1] px-4 text-sm font-medium text-[#594775]">Cancelar</button>
            <button type="button" data-testid="evolve-save" disabled={saving || audioStatus !== "idle"} onClick={() => void save()} className="h-10 rounded-lg bg-[#594775] px-4 text-sm font-semibold text-white disabled:opacity-50">{saving ? "Guardando…" : "Revisar y guardar"}</button>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  </>;
}
