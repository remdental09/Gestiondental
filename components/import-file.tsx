import Link from "next/link";
import { ArrowLeft, FileUp } from "lucide-react";
import type { ReactNode } from "react";

export function ImportPage({ title, back, description, children }: {
  title: string; back: string; description: string; children: ReactNode;
}) {
  return <main className="mx-auto max-w-3xl px-4 pb-12 pt-4 text-foreground [overflow-wrap:anywhere] sm:px-8 sm:pt-7">
    <Link href="/" className="inline-flex min-h-11 items-center gap-2 rounded-md text-sm font-medium text-primary hover:underline">
      <ArrowLeft className="size-4" aria-hidden="true" />{back}
    </Link>
    <h1 className="mt-5 text-balance text-2xl font-semibold leading-tight sm:text-3xl">{title}</h1>
    <p className="mb-5 mt-2 max-w-prose text-pretty text-sm leading-6 text-[#555165] sm:text-base">{description}</p>
    {children}
  </main>;
}

export function ImportFile({ id, label, hint, disabled, reading, name, onSelect }: {
  id: string; label: string; hint: string; disabled: boolean; reading: boolean; name: string; onSelect: (file: File) => Promise<void>;
}) {
  return <>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-semibold">{label}</h2>
        <p className="mt-1 text-sm text-[#625d70]" id={id + "-hint"}>{hint}</p>
      </div>
      <label htmlFor={id} className="relative inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl border border-[#d4cbdc] bg-[#faf8fc] px-4 py-2 text-sm font-semibold text-primary hover:bg-[#f3eff8] focus-within:outline-2 focus-within:outline-offset-2 focus-within:outline-primary has-disabled:opacity-60 sm:w-auto">
        <FileUp className="size-4" aria-hidden="true" />{name ? "Cambiar archivo" : "Seleccionar archivo"}
        <input id={id} type="file" accept=".json,application/json" disabled={disabled} aria-describedby={id + "-hint"}
          className="absolute inset-0 size-full cursor-pointer opacity-0 disabled:cursor-default"
          onChange={event => {
            const file = event.target.files?.[0];
            event.target.value = "";
            if (file) void onSelect(file);
          }}/>
      </label>
    </div>
    <p role="status" className="mt-3 rounded-lg bg-muted px-3 py-2 text-sm font-medium empty:hidden">{reading ? "Leyendo archivo…" : name}</p>
  </>;
}
