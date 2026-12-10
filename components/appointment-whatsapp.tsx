"use client";

import { useState } from "react";
import { confirmationLink, confirmationText } from "@/lib/confirmacion-whatsapp";
import { answerLink, answerTokenFor, LINK_FAILED, registerAnswerLink, type AppointmentRef } from "@/lib/enlace-confirmacion";

/** Logo de WhatsApp (burbuja con auricular) para reconocer el botón de un vistazo. */
const Logo = () => <svg viewBox="0 0 24 24" className="size-4 shrink-0" aria-hidden="true"><path fill="#25d366" d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Z"/><path fill="#fff" d="M16.9 14.3c-.2-.1-1.4-.7-1.6-.8s-.4-.1-.5.1-.6.8-.8.9-.3.2-.5.1a6.6 6.6 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.1 0-.3 0-.4l-.7-1.7c-.2-.4-.4-.4-.5-.4h-.5a.9.9 0 0 0-.7.3 2.8 2.8 0 0 0-.9 2.1 4.9 4.9 0 0 0 1 2.6 11.2 11.2 0 0 0 4.3 3.8c1.6.7 2.2.7 3 .6a2.5 2.5 0 0 0 1.7-1.2 2 2 0 0 0 .1-1.2c-.1-.1-.2-.2-.5-.3Z"/></svg>;

/**
 * «Enviar hora por WhatsApp»: abre el chat del paciente con el día y la hora ya escritos; la persona toca «enviar».
 * Sin un celular utilizable en la ficha, WhatsApp abre el mismo mensaje para elegir el chat a mano.
 */
export function AppointmentWhatsApp({ phone, patientName, day, start, clinicName, onOpen, compact, sent, appointment, confirmed }: {
  phone: string | null | undefined;
  patientName: string;
  /** AAAA-MM-DD */
  day: string;
  /** HH:MM */
  start: string;
  clinicName?: string;
  onOpen?: () => void;
  /** Tamaño chico para las tarjetas de la agenda semanal. */
  compact?: boolean;
  /** La cita ya figura «Notificada por WhatsApp». */
  sent?: boolean;
  /** Con la cita identificada, el mensaje lleva el enlace «Confirmar / Anular» (no para roles que no pueden avisar). */
  appointment?: AppointmentRef;
  /** La cita ya está confirmada (por correo, WhatsApp o a mano): el botón sigue para recordarle la hora, con el mismo enlace por si necesita anular; el estado solo cambia si el paciente responde. */
  confirmed?: boolean;
}) {
  const [failed, setFailed] = useState(false);
  const target = appointment ? { ...appointment, day, start } : null;
  const input = { patientName, day, start, clinicName, confirmed, link: target ? answerLink(answerTokenFor(target)) : undefined };
  const open = () => { onOpen?.(); if (target) void registerAnswerLink(target).then(ok => setFailed(!ok)); };
  const direct = confirmationLink(phone, input);
  const label = compact ? (!direct ? "Sin celular: elegir chat" : confirmed ? "Recordar hora por WhatsApp" : sent ? "Reenviar WhatsApp" : "Confirmar por WhatsApp") : "Enviar hora por WhatsApp";
  const size = compact ? "mt-1 min-h-9 gap-1 rounded px-1 text-[12px] sm:min-h-7 sm:text-[11px]" : "min-h-9 gap-2 rounded-lg px-3 text-sm";
  return <><a href={direct ?? `https://wa.me/?text=${encodeURIComponent(confirmationText(input))}`} target="_blank" rel="noopener noreferrer" onClick={open} title={direct ? "Abre el chat del paciente con el mensaje listo" : "Sin celular del paciente: elige el chat en WhatsApp"} data-testid={compact ? "agenda-semanal-whatsapp" : "ficha-cita-whatsapp"} className={`inline-flex w-full items-center justify-center border border-[#25a244]/50 bg-[#f1fbf4] text-center font-semibold leading-tight text-[#1d6b30] hover:bg-[#e3f6e9] ${size}`}>
    <Logo/><span>{label}{direct || compact ? "" : " (elegir chat)"}</span>
  </a>{failed && <p role="alert" className="mt-1 text-[11px] font-medium text-[#a43542]">{LINK_FAILED}</p>}</>;
}
