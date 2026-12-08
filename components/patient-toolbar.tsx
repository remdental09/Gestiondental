"use client";

import { ChevronDown, ClipboardCheck, Database, Download, FileText, FolderInput, ListChecks, Mail, QrCode } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";

const TRIGGER = "min-h-11 border-[#594775] bg-white text-[#594775] hover:bg-[#f7f1eb]";
const ITEM = "min-h-11 cursor-pointer items-start gap-3 px-3 py-2";

function Option({ title, help }: { title: string; help: string }) {
  return <span className="min-w-0"><span className="block text-sm font-medium text-[#37353e]">{title}</span><span className="block text-xs leading-5 text-[#6e6b7b]">{help}</span></span>;
}

/** Preingreso del paciente: las tres acciones en un solo botón, con el número de formularios recibidos a la vista. */
export function PreingresoMenu({ pending, onReceived, onSend, onQr, onSends }: { pending: number; onReceived: () => void; onSend: () => void; onQr: () => void; onSends: () => void }) {
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <Button type="button" variant="outline" className={TRIGGER} data-testid="preingreso-menu"><ClipboardCheck className="mr-2 size-4"/>Preingreso<span aria-label={`${pending} recibidos`} className={`ml-2 rounded-full px-2 py-0.5 text-xs font-semibold ${pending ? "bg-[#c95f35] text-white" : "bg-[#efe9e3] text-[#594775]"}`}>{pending}</span><ChevronDown className="ml-2 size-4"/></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-80 max-w-[calc(100vw-2rem)]">
      <DropdownMenuItem className={ITEM} onSelect={onReceived} data-testid="patient-intake-received"><ClipboardCheck className="mt-0.5 size-4"/><Option title={`Preingresos recibidos (${pending})`} help={pending ? "Revisa los datos enviados y crea la ficha." : "Aquí llegan los formularios que envíe el paciente."}/></DropdownMenuItem>
      <DropdownMenuItem className={ITEM} onSelect={onSends} data-testid="patient-intake-sends-open"><ListChecks className="mt-0.5 size-4"/><Option title="Listado de envíos" help="Cada formulario enviado y si el paciente ya respondió."/></DropdownMenuItem>
      <DropdownMenuSeparator/>
      <DropdownMenuItem className={ITEM} onSelect={onSend} data-testid="patient-intake-open"><Mail className="mt-0.5 size-4"/><Option title="Enviar formulario al paciente" help="Enlace o QR para que complete sus datos."/></DropdownMenuItem>
      <DropdownMenuItem className={ITEM} onSelect={onQr} data-testid="patient-intake-generic-open"><QrCode className="mt-0.5 size-4"/><Option title="QR para sala de espera" help="QR permanente para mostrar o imprimir."/></DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}

/** Exportar e importar fichas: acciones ocasionales, agrupadas para no competir con las del día. */
export function FichasMenu({ exporting, onDownload }: { exporting: boolean; onDownload: (format: "json" | "md") => void }) {
  return <DropdownMenu modal={false}>
    <DropdownMenuTrigger asChild>
      <Button type="button" variant="outline" className={TRIGGER} data-testid="fichas-menu"><Database className="mr-2 size-4"/>{exporting ? "Preparando…" : "Exportar / Importar"}<ChevronDown className="ml-2 size-4"/></Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" className="w-72 max-w-[calc(100vw-2rem)]">
      <DropdownMenuLabel>Exportar</DropdownMenuLabel>
      <DropdownMenuItem className={ITEM} disabled={exporting} onSelect={() => onDownload("json")} data-testid="download-json"><Download className="mt-0.5 size-4"/><Option title="Descargar fichas (JSON)" help="Archivo de datos completo."/></DropdownMenuItem>
      <DropdownMenuItem className={ITEM} disabled={exporting} onSelect={() => onDownload("md")} data-testid="download-md"><FileText className="mt-0.5 size-4"/><Option title="Descargar en Markdown" help="Texto para leer."/></DropdownMenuItem>
      <DropdownMenuSeparator/>
      <DropdownMenuLabel>Importar</DropdownMenuLabel>
      <DropdownMenuItem asChild className={ITEM}><a href="/importar"><FolderInput className="mt-0.5 size-4"/><Option title="Importar fichas desde Drive" help="Trae fichas guardadas en tu Drive."/></a></DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>;
}
