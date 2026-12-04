"use client";

import { useEffect, useState } from "react";
import { Camera } from "lucide-react";
import { isAndroid } from "@/lib/android-back";

/**
 * «Tomar foto», solo en Android: ahí «Subir imagen» puede abrir únicamente la galería.
 * En iPhone el selector ya ofrece la cámara y en computador no hace falta.
 */
export function CameraButton({ className, disabled, onPick, label = "Tomar foto", ariaLabel, testId }: {
  className: string; disabled?: boolean; onPick: (file: File) => void; label?: string; ariaLabel?: string; testId?: string;
}) {
  const [android, setAndroid] = useState(false);
  useEffect(() => { setAndroid(isAndroid()); }, []);
  if (!android) return null;
  return <label className={`${className} cursor-pointer ${disabled ? "pointer-events-none opacity-50" : ""}`}>
    <Camera className="size-4" aria-hidden="true"/>{label}
    <input type="file" accept="image/*" capture="environment" className="sr-only" disabled={disabled} aria-label={ariaLabel ?? label} data-testid={testId}
      onChange={event => { const file = event.target.files?.[0]; event.target.value = ""; if (file) onPick(file); }}/>
  </label>;
}
