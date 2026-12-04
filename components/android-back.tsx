"use client";

import { useEffect } from "react";
import { BACK_TARGETS, createBackController, isAndroid, topTarget, type Watcher } from "@/lib/android-back";

/** Se monta una vez en la raíz; solo actúa en Android. */
export function AndroidBack() {
  useEffect(() => {
    const CloseWatcherClass = (window as unknown as { CloseWatcher?: new () => Watcher }).CloseWatcher;
    if (!isAndroid() || !CloseWatcherClass) return;
    let frame = 0;
    const controller = createBackController({
      top: () => topTarget(document.querySelectorAll<HTMLElement>(BACK_TARGETS)),
      watcher: () => new CloseWatcherClass(),
      escape: () => { (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", code: "Escape", bubbles: true, cancelable: true })); },
      later: run => { window.setTimeout(run, 60); },
    });
    const schedule = () => { if (!frame) frame = window.requestAnimationFrame(() => { frame = 0; controller.sync(); }); };
    const observer = new MutationObserver(schedule);
    observer.observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-state", "data-back", "aria-modal"] });
    schedule();
    return () => { observer.disconnect(); if (frame) window.cancelAnimationFrame(frame); controller.stop(); };
  }, []);
  return null;
}
