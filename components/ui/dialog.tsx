"use client"

import * as React from "react"
import { XIcon } from "lucide-react"
import { Dialog as DialogPrimitive } from "radix-ui"

import { cn } from "@/lib/utils"
import { windowOriginOffset } from "@/lib/window-origin"
import { Button } from "@/components/ui/button"

function Dialog({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Root>) {
  return <DialogPrimitive.Root data-slot="dialog" {...props} />
}

function DialogTrigger({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Trigger>) {
  return <DialogPrimitive.Trigger data-slot="dialog-trigger" {...props} />
}

function DialogPortal({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Portal>) {
  return <DialogPrimitive.Portal data-slot="dialog-portal" {...props} />
}

function DialogClose({
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Close>) {
  return <DialogPrimitive.Close data-slot="dialog-close" {...props} />
}

function DialogOverlay({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Overlay>) {
  return (
    <DialogPrimitive.Overlay
      data-slot="dialog-overlay"
      className={cn(
        "fixed inset-0 z-50 bg-[#231d36]/45 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=open]:animate-in data-[state=open]:fade-in-0",
        className
      )}
      {...props}
    />
  )
}

function DialogContent({
  className,
  // Para un diálogo que se abre sobre algo que ya está por encima de z-50 (p. ej. la ficha de implante, z-[80]):
  // se le pasa aquí la misma clase que a `className` para que el fondo oscuro también suba, y no se note el diálogo
  // como si estuviera «debajo» de lo que se supone que tapa.
  overlayClassName,
  children,
  showCloseButton = true,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Content> & {
  showCloseButton?: boolean
  overlayClassName?: string
}) {
  // El contenido se monta al abrir: en ese momento se fija el origen. La ventana sale de ahí (embudo) y vuelve al mismo punto al cerrarse.
  const setOrigin = React.useCallback((node: HTMLDivElement | null) => {
    if (!node) return
    const { dx, dy } = windowOriginOffset()
    node.style.setProperty("--genie-dx", `${dx}px`)
    node.style.setProperty("--genie-dy", `${dy}px`)
  }, [])
  return (
    <DialogPortal data-slot="dialog-portal">
      <DialogOverlay className={overlayClassName} />
      <DialogPrimitive.Content
        data-slot="dialog-content"
        data-genie=""
        ref={setOrigin}
        className={cn(
          "fixed top-[50%] left-[50%] z-50 grid w-full max-w-[calc(100%-2rem)] grid-cols-[minmax(0,1fr)] translate-x-[-50%] translate-y-[-50%] gap-5 rounded-3xl border border-[#efe7df] bg-background/95 p-6 shadow-[0_40px_90px_-30px_rgba(42,37,64,.6),0_2px_10px_rgba(42,37,64,.08)] backdrop-blur-xl outline-none sm:max-w-5xl [&_[data-slot=input]]:rounded-xl [&_[data-slot=textarea]]:rounded-xl [&_[data-slot=select-trigger]]:rounded-xl",
          className
        )}
        {...props}
        onChangeCapture={event=>{
          const field=event.target
          if(field instanceof HTMLElement && !field.matches('input[type="search"],input[type="hidden"]') &&
            field.closest('[data-slot="dialog-content"]')===event.currentTarget)
            event.currentTarget.dataset.liveEdited="true"
          props.onChangeCapture?.(event)
        }}
      >
        {showCloseButton && (
          <DialogPrimitive.Close
            data-slot="dialog-close"
            aria-label="Cerrar ventana"
            title="Cerrar ventana"
            className="sticky top-3 z-30 -mb-16 mr-[-0.75rem] inline-flex min-h-11 min-w-[6.25rem] items-center justify-center gap-2 justify-self-end rounded-full border-2 border-[#594775] bg-white px-3 text-sm font-bold text-[#4b3b62] shadow-lg transition hover:bg-[#f3edf7] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#594775]/30 focus-visible:ring-offset-2 disabled:pointer-events-none [&_svg]:pointer-events-none [&_svg]:shrink-0 [&_svg]:size-5"
          >
            <XIcon />
            <span>Cerrar</span>
          </DialogPrimitive.Close>
        )}
        {children}
      </DialogPrimitive.Content>
    </DialogPortal>
  )
}

function DialogHeader({ className, ...props }: React.ComponentProps<"div">) {
  return (
    <div
      data-slot="dialog-header"
      // Línea fina bajo el título, con un tramo corto en coral: el único adorno de la ventana.
      className={cn("relative flex flex-col gap-1.5 border-b border-current/10 pb-4 pr-28 text-left after:absolute after:-bottom-px after:left-0 after:h-0.5 after:w-10 after:rounded-full after:bg-[#ef895f] print:border-0 print:after:hidden", className)}
      {...props}
    />
  )
}

function DialogFooter({
  className,
  showCloseButton = false,
  children,
  ...props
}: React.ComponentProps<"div"> & {
  showCloseButton?: boolean
}) {
  return (
    <div
      data-slot="dialog-footer"
      className={cn(
        "flex flex-col-reverse gap-2.5 pt-1 sm:flex-row sm:justify-end [&>[data-slot=button]]:min-h-11 [&>[data-slot=button]]:rounded-xl [&>[data-slot=button]]:px-6 [&>[data-variant=outline]]:shadow-none [&>[data-variant=outline]]:border-[#e6dcd3]",
        className
      )}
      {...props}
    >
      {children}
      {showCloseButton && (
        <DialogPrimitive.Close asChild>
          <Button variant="outline">Close</Button>
        </DialogPrimitive.Close>
      )}
    </div>
  )
}

function DialogTitle({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Title>) {
  return (
    <DialogPrimitive.Title
      data-slot="dialog-title"
      className={cn("text-xl leading-snug font-semibold tracking-[-0.01em]", className)}
      {...props}
    />
  )
}

function DialogDescription({
  className,
  ...props
}: React.ComponentProps<typeof DialogPrimitive.Description>) {
  return (
    <DialogPrimitive.Description
      data-slot="dialog-description"
      className={cn("text-[13px] leading-5 text-muted-foreground", className)}
      {...props}
    />
  )
}

export {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogOverlay,
  DialogPortal,
  DialogTitle,
  DialogTrigger,
}
