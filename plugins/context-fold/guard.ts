import { useKeyMatch } from "@earendil-works/pi-roam/v1/web";
import { type RefObject, useLayoutEffect } from "react";
import { contextFold } from "./plugin.ts";

// useKeyMatch looks up the registered command by id, including personal rebindings.
// These references are not registered again.
const title = contextFold.messages({ en: { send: "Send" } }, "guard").message("send");
const send = { id: "pi.transcript.send", title };
const queue = { id: "pi.transcript.queue", title };
const other = { id: "pi.transcript.send-other", title };
const toggle = { id: "pi.transcript.chat-mode", title };

/** ComposerButtonProps has no before-submit hook. Guard only this built-in panel:
 * the below slot is its next sibling, not a descendant. Never read or replace
 * the editor value: Roam owns the chips, pending uploads and submission route. */
export function useCacheGuard(ref: RefObject<HTMLElement | null>, notice: string | undefined) {
  const isSend = useKeyMatch(send);
  const isQueue = useKeyMatch(queue);
  const isOther = useKeyMatch(other);
  const isToggle = useKeyMatch(toggle);
  useLayoutEffect(() => {
    if (!notice) return;
    const below = ref.current?.closest("[data-composer-below]");
    const panel = below?.previousElementSibling;
    if (!(panel instanceof HTMLElement) || !panel.matches("[data-composer]")) return;
    const chat = () => panel.querySelector("[data-composer-chat-mode]")?.getAttribute("data-composer-chat-mode");
    let pending: HTMLDialogElement | undefined;
    let replay: Event | undefined;
    const intercept = (event: KeyboardEvent | MouseEvent) => {
      if (event === replay || event.defaultPrevented || !(event.target instanceof Element)) return;
      try {
        const button = panel.querySelector<HTMLButtonElement>("[data-composer-send]:enabled");
        if (!button) return;
        const mode = chat();
        const target = event.target;
        if (event instanceof KeyboardEvent) {
          const field = target.closest("[data-message]");
          if (!field || field.hasAttribute("data-popup-open") || event.isComposing) return;
          if (isQueue(event) || (!matchMedia("(pointer: coarse)").matches && isSend(event))) {
            if (mode === "on") return;
          } else if (mode !== "on" || isToggle(event) || !isOther(event)) return;
        } else if (!button.contains(target) || mode === "on" || event.button !== 0) return;

        if (!pending) {
          pending = ask(notice, () => {
            if (!pending) return; // Cleanup (including a model switch) revokes approval.
            pending = undefined;
            if (!button.isConnected || button.disabled || !panel.contains(target) || mode !== chat()) return;
            // Replay only this gesture, preserving queue vs steer and Send Other.
            replay = event instanceof KeyboardEvent ? new KeyboardEvent("keydown", event) : new MouseEvent("click", event);
            try { target.dispatchEvent(replay); } finally { replay = undefined; }
          }, () => { pending = undefined; });
        }
        event.preventDefault();
        event.stopImmediatePropagation();
      } catch { /* Missing selectors or unsupported dialog: let the original send through. */ }
    };
    // The menu lives in a portal. Its trigger stays in this composer and Base UI
    // marks that exact trigger while open. Confirm synchronously so menu focus
    // management cannot unmount the item before its original click is handled.
    const menuClick = (event: MouseEvent) => {
      if (event.defaultPrevented || !(event.target instanceof Element)) return;
      const item = event.target.closest("[data-composer-send-as], [data-composer-send-to]");
      if (!item?.closest("[data-composer-send-menu]:not([data-closed])")) return;
      const button = panel.querySelector("[data-composer-send]:enabled");
      if (!button?.parentElement?.hasAttribute("data-popup-open")) return;
      const route = item.getAttribute("data-composer-send-to");
      if (route !== "agent" && (route !== null || chat() === "on")) return;
      if (!pending && window.confirm(notice)) return;
      event.preventDefault();
      event.stopImmediatePropagation();
    };
    panel.ownerDocument?.addEventListener("click", menuClick, true);
    panel.addEventListener("keydown", intercept, true);
    panel.addEventListener("click", intercept, true);
    return () => {
      panel.ownerDocument?.removeEventListener("click", menuClick, true);
      panel.removeEventListener("keydown", intercept, true);
      panel.removeEventListener("click", intercept, true);
      pending?.remove();
      pending = undefined;
    };
  }, [ref, notice, isSend, isQueue, isOther, isToggle]);
}

function ask(notice: string, approve: () => void, cancel: () => void) {
  const ru = /^ru\b/i.test(document.documentElement.lang || navigator.language);
  const dialog = document.createElement("dialog");
  dialog.setAttribute("aria-label", notice);
  dialog.style.cssText = "margin:auto;padding:1.25rem;border:1px solid GrayText;border-radius:1rem;max-width:min(28rem,90vw);background:Canvas;color:CanvasText";
  const text = document.createElement("p");
  text.textContent = notice;
  const keep = document.createElement("button");
  const proceed = document.createElement("button");
  for (const button of [keep, proceed]) {
    button.type = "button";
    button.style.cssText = "margin:1rem .5rem 0 0;padding:.4rem .7rem;border:1px solid;border-radius:.5rem;cursor:pointer";
  }
  keep.autofocus = true;
  keep.textContent = ru ? "Оставить черновик" : "Keep draft";
  proceed.textContent = ru ? "Всё равно отправить" : "Send anyway";
  keep.onclick = () => dialog.close();
  proceed.onclick = () => dialog.close("send");
  dialog.onclose = () => {
    dialog.remove();
    if (dialog.returnValue === "send") approve(); else cancel();
  };
  dialog.append(text, keep, proceed);
  document.body.append(dialog);
  try { dialog.showModal(); } catch (error) { dialog.remove(); throw error; }
  return dialog;
}
