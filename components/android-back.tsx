"use client";

import { useEffect } from "react";
import { BACK_TARGETS, BACK_WATCHED, createBackController, isAndroid, topTarget, type Watcher } from "@/lib/android-back";

/** Se monta una vez en la raíz; solo actúa en Android. */
export function AndroidBack() {
  useEffect(() => {
    const CloseWatcherClass = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    if (!isAndroid() || !CloseWatcherClass) return;
    let frame = 0;
    // Ventanas donde se escribió algo: antes de cerrarlas con «atrás» se pregunta (es fácil tocarlo sin querer).
    const typed = new WeakSet<Element>();
    const onInput = (event: Event) => {
      const field = event.target;
      if (!event.isTrusted || !(field instanceof HTMLElement) || !field.matches('textarea, input:not([type="search"]):not([type="checkbox"]):not([type="radio"]):not([type="file"])')) return;
      const layer = field.closest(BACK_TARGETS);
      if (layer && layer.getAttribute("data-back") !== "confirma") typed.add(layer);
    };
    document.addEventListener("input", onInput, true);
    const controller = createBackController({
      top: () => topTarget(document.querySelectorAll<HTMLElement>(BACK_WATCHED)),
      mayLose: target => !typed.has(target as unknown as Element) || window.confirm("¿Cerrar? Lo que escribiste y no guardaste se puede perder."),
      watcher: () => new CloseWatcherClass(),
      escape: () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })); },
      later: run => { window.setTimeout(run, 60); },
    });
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(() => { frame = 0; controller.sync(); }); };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state", "data-back", "aria-modal"] });
    schedule();
    return () => { document.removeEventListener("input", onInput, true); observer.disconnect(); if (frame) window.cancelAnimationFrame(frame); controller.stop(); };
  }, []);
  return null;
}
