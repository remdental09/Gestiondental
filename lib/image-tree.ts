import type { ClinicalImage } from "../app/clinical-data.ts";
import { isDocumentType } from "./word-report.ts";
import { RADIOGRAPH_TYPES } from "./patient-image-view.ts";
import { isReportNote } from "./report-reading.ts";

/** Árbol ordenado de las imágenes de un paciente: rama → hoja → imágenes. */
export type ImageLeaf = { id: string; label: string; images: ClinicalImage[] };
export type ImageBranch = { id: "radiografias" | "tomografia" | "medicos" | "documentos" | "otras"; label: string; count: number; leaves: ImageLeaf[] };

const plain = (text: string) => text.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
/** Word, LibreOffice, RTF o texto guardados tal como llegaron. */
export const isDocumentImage = (image: Pick<ClinicalImage, "contentType">) => isDocumentType(image.contentType);
export const isPdfImage = (image: Pick<ClinicalImage, "contentType" | "name">) => image.contentType === "application/pdf" || image.name.toLowerCase().endsWith(".pdf");

/** Orden importa: «serie periapical» contiene «periapical» y «telerradiografía lateral» no debe caer en otra hoja. */
const RADIOGRAPH_RULES: ReadonlyArray<readonly [string, RegExp]> = [
  ["serie", /serie/], ["lateral", /telerradiografia lateral|cefalometri/], ["frontal", /telerradiografia frontal/],
  ["bitewing", /bite-?\s?wing|aleta/], ["oclusal", /oclusal/], ["panoramica", /panoramica/], ["carpal", /carpal/],
  ["atm", /\batm\b|articulacion temporomandibular/], ["periapical", /periapical/],
];
export const CUT_LEAVES = ["Panorámica", "Transversal", "Axial", "Vista 3D"] as const;
const CUT_RULES: ReadonlyArray<readonly [string, RegExp]> = [["Panorámica", /panoramica/], ["Transversal", /transversal/], ["Axial", /axial/], ["Vista 3D", /vista 3d|3d/]];

/** Hoja de una radiografía según el texto que se guardó al clasificarla. */
export function radiographLeaf(text: string): string {
  const clean = plain(text);
  const id = RADIOGRAPH_RULES.find(([, rule]) => rule.test(clean))?.[0];
  return RADIOGRAPH_TYPES.find(type => type.id === id)?.label ?? "Sin tipo";
}
export function cutLeaf(text: string): string {
  const clean = plain(text);
  return CUT_RULES.find(([, rule]) => rule.test(clean))?.[0] ?? "Sin vista";
}

const branchOf = (image: ClinicalImage): { branch: ImageBranch["id"]; leaf: string } => {
  if (image.kind === "Examen médico") return { branch: "medicos", leaf: "Exámenes médicos" };
  if (image.kind === "Pase médico") return { branch: "medicos", leaf: "Pases médicos" };
  if (image.kind === "Producto biomédico") return { branch: "medicos", leaf: "Dispositivos médicos" };
  if (isReportNote(image.note)) return { branch: "documentos", leaf: "Informes" };
  if (isPdfImage(image)) return { branch: "documentos", leaf: "PDF" };
  if (isDocumentImage(image)) return { branch: "documentos", leaf: "Word y otros" };
  if (image.kind === "Radiografía") return { branch: "radiografias", leaf: radiographLeaf(`${image.note} ${image.name}`) };
  if (image.kind === "Captura CBCT") return { branch: "tomografia", leaf: cutLeaf(image.note) };
  return { branch: "otras", leaf: String(image.kind) };
};

const BRANCHES: ReadonlyArray<{ id: ImageBranch["id"]; label: string; leaves: readonly string[] }> = [
  { id: "radiografias", label: "Radiografías", leaves: [...RADIOGRAPH_TYPES.map(type => type.label), "Sin tipo"] },
  { id: "tomografia", label: "Tomografía", leaves: [...CUT_LEAVES, "Sin vista"] },
  { id: "medicos", label: "Exámenes, pases y dispositivos", leaves: ["Exámenes médicos", "Pases médicos", "Dispositivos médicos"] },
  { id: "documentos", label: "Documentos", leaves: ["Informes", "PDF"] },
  { id: "otras", label: "Otras imágenes", leaves: [] },
];

/** Agrupa y ordena; las ramas y hojas vacías no aparecen. Dentro de una hoja, lo más reciente primero. */
export function buildImageTree(images: readonly ClinicalImage[]): ImageBranch[] {
  const placed = images.map(image => ({ image, ...branchOf(image) }));
  return BRANCHES.flatMap(branch => {
    const mine = placed.filter(item => item.branch === branch.id);
    const labels = [...branch.leaves, ...[...new Set(mine.map(item => item.leaf))].filter(leaf => !branch.leaves.includes(leaf))];
    const leaves = labels.map(label => ({ id: `${branch.id}:${label}`, label, images: mine.filter(item => item.leaf === label).map(item => item.image).sort((a, b) => b.id - a.id) })).filter(leaf => leaf.images.length);
    return leaves.length ? [{ id: branch.id, label: branch.label, count: mine.length, leaves }] : [];
  });
}

/** Imágenes en el mismo orden en que se ven en el árbol, para pasar a la anterior o siguiente. */
export const flattenImageTree = (tree: readonly ImageBranch[]): ClinicalImage[] => tree.flatMap(branch => branch.leaves.flatMap(leaf => leaf.images));

/** Solo abre archivos que ya pertenecen a la ficha visible; nunca interpreta un ID ajeno como imagen local. */
export function imageForVoice(images: readonly ClinicalImage[], imageId: number): ClinicalImage | null {
  return images.find(image => image.id === imageId) ?? null;
}
