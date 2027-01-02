import type { OdontogramSurface, SurfaceFinding } from "../app/clinical-data";

export const molarPath = "/dientes/16/";
export type Model16 = 1 | 2 | 3 | 4 | 5 | 6;
export type Layer16 = {
  face: OdontogramSurface;
  mask: "inc" | "cav" | "rest" | "sell";
  finding: SurfaceFinding;
};
export type Molar16State = { model: Model16; layers: Layer16[] };
const faces: OdontogramSurface[] = ["O", "V", "M", "D", "P"];

// Use the same dated snapshot for the grid and the dialog. Never infer a
// material, depth or an additional face to fit one of the studio examples.
export function molar16State(
  fdi: number,
  status: string,
  surfaces: Partial<Record<OdontogramSurface, SurfaceFinding>>,
  hasOtherLayers: boolean,
): Molar16State | null {
  if (fdi !== 16 || status !== "Sin hallazgos" || hasOtherLayers) return null;
  const layers: Layer16[] = [];
  for (const face of faces) {
    const finding = surfaces[face];
    if (!finding || finding.condition === "sound" || finding.condition === "not_examined") continue;
    const mask = finding.condition === "sealant" ? "sell"
      : finding.condition === "caries" ? (finding.depth === "esmalte" || (!finding.depth && finding.icdas && finding.icdas <= 2) ? "inc" : "cav")
      : "rest";
    layers.push({face, mask, finding});
  }
  const matches = (material: string) => layers.every(({finding}) =>
    finding.condition === "restored" && finding.restorationMaterial === material && finding.restorationStage !== "provisional");
  if (layers.length === 1) {
    const { face, finding } = layers[0];
    if (finding.condition === "caries") {
      if (face === "O" && finding.depth === "pulpar") return {model: 6, layers: []};
      if (face === "O" && (finding.depth === "dentina_superficial" || finding.depth === "dentina_profunda")) return {model: 2, layers: []};
      if (face === "M" && finding.depth === "dentina_profunda") return {model: 3, layers: []};
    }
    if (face === "O" && matches("Amalgama")) return {model: 5, layers: []};
  }
  if (layers.map(x => x.face).join("") === "OMD" && matches("Resina compuesta")) return {model: 4, layers: []};
  return {model: 1, layers};
}

export function readMesh(buffer: ArrayBuffer) {
  if (buffer.byteLength < 8) throw new Error("Falta la cabecera de la malla");
  const [vertices, triangles] = new Uint32Array(buffer, 0, 2);
  if (!vertices || vertices > 65536 || !triangles || buffer.byteLength !== 8 + vertices * 16 + triangles * 6)
    throw new Error("Malla dental incompleta");
  const indices = new Uint16Array(buffer, 8 + vertices * 16);
  for (const index of indices) if (index >= vertices) throw new Error("Índice de malla inválido");
  return new Uint8Array(buffer);
}

// Centers and radii in the Blender reference frame, in mm. These are only
// surface annotations, not a computed lesion volume or a patient scan.
const masks: Record<OdontogramSurface, number[]> = {
  O: [.4,.48,5.05,1.83,1.62,1.66],
  V: [.2,5.37,3.24,1.50,.96,1.27],
  M: [4.94,.66,3.53,1.12,1.84,1.44],
  D: [-5.06,-.45,3.47,1.15,1.82,1.42],
  P: [-.60,-5.03,3.41,1.44,.96,1.34],
};
export function markFaces(base: Uint8Array, layers: Layer16[]) {
  const result = base.slice();
  const n = new Uint32Array(result.buffer,0,1)[0];
  const xyz = new Int16Array(result.buffer,8,n*8);
  for (const {face,mask,finding} of layers) {
    const [cx,cy,cz,rx,ry,rz] = masks[face];
    const metal = mask === "rest" && finding.restorationMaterial === "Amalgama";
    const target = mask === "inc" ? [255,250,227,175,0] : mask === "cav" ? [82,45,25,170,0]
      : mask === "sell" ? [180,224,235,82,0] : metal ? [121,130,142,85,246]
      : finding.restorationStage === "provisional" ? [228,191,136,122,0] : [203,194,177,53,0];
    for (let i=0; i<n; i++) {
      const x=xyz[8*i]/2000, y=xyz[8*i+1]/2000, z=xyz[8*i+2]/2000;
      const distance = Math.sqrt(((x-cx)/rx)**2 + ((y-cy)/ry)**2 + ((z-cz)/rz)**2);
      if (distance > 1.14) continue;
      const d = distance + .08*Math.sin(9*x+7*y)*Math.cos(12*z-4*y);
      const t = Math.min(1, Math.max(0, (1.05-d)/.2));
      const mix = t*t*(3-2*t), start = 8 + i*16;
      for (let c=0;c<5;c++) result[start+9+c] = Math.round(result[start+9+c]*(1-mix)+target[c]*mix);
      result[start+15] = Math.round(255*mix);
    }
  }
  return result;
}
