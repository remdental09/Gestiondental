import { useState, type ReactNode } from "react";
import { molarPath, type Molar16State } from "@/lib/molar16";

export function Molar16Thumbnail({ state, children }: { state: Molar16State | null; children: ReactNode }) {
  const [failed, setFailed] = useState(false);
  if (!state || failed) return children;
  const files = ["thumb" + state.model, ...state.layers.map(({mask, face}) => mask + "-" + face)];
  return <span data-testid="molar16-thumb" data-model={state.model} className="absolute inset-0 block" aria-hidden="true">
    {files.map(file => <img key={file} src={molarPath + file + ".webp"} width={420} height={576} alt="" draggable={false}
      className="absolute inset-0 size-full object-cover" onError={() => setFailed(true)} />)}
  </span>;
}
