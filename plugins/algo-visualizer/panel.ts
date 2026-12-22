import { styles } from "./styles.ts";

// Roam's style-src 'self' disallows inline <style>, even in a shadow tree.
export function panelRoot(host: HTMLElement) {
  const shadow = host.shadowRoot ?? host.attachShadow({ mode: "open" });
  const sheet = new CSSStyleSheet();
  sheet.replaceSync(styles);
  shadow.adoptedStyleSheets = [sheet];
  const root = host.ownerDocument.createElement("div");
  Object.assign(root.style, {
    height: "100%",
    width: "100%",
    minHeight: "0",
    overflow: "hidden",
  });
  shadow.replaceChildren(root);
  return root;
}

// A dock can be taller than the browser window. Measure its visible rectangle
// in viewport pixels, then convert back to the host's local CSS coordinates.
export function trackPanel(root: HTMLElement) {
  const host = (root.getRootNode() as ShadowRoot).host as HTMLElement;
  const win = host.ownerDocument.defaultView!;
  const viewport = win.visualViewport;
  const ancestors: HTMLElement[] = [];
  for (let p = host.parentElement; p; p = p.parentElement) ancestors.push(p);
  function measure() {
    const box = host.getBoundingClientRect();
    if (!box.width || !box.height) return;
    const x = box.width / host.offsetWidth,
      y = box.height / host.offsetHeight;
    let left = viewport?.offsetLeft ?? 0,
      top = viewport?.offsetTop ?? 0;
    let right = left + (viewport?.width ?? win.innerWidth);
    let bottom = top + (viewport?.height ?? win.innerHeight);
    for (const p of ancestors) {
      const css = win.getComputedStyle(p);
      if (css.overflowX === "visible" && css.overflowY === "visible") continue;
      const r = p.getBoundingClientRect();
      if (css.overflowX !== "visible") {
        left = Math.max(left, r.left);
        right = Math.min(right, r.right);
      }
      if (css.overflowY !== "visible") {
        top = Math.max(top, r.top);
        bottom = Math.min(bottom, r.bottom);
      }
    }
    left = Math.max(left, box.left);
    top = Math.max(top, box.top);
    const width = Math.floor((Math.min(right, box.right) - left) / x);
    const height = Math.floor((Math.min(bottom, box.bottom) - top) / y);
    if (width <= 0 || height <= 0) return;
    Object.assign(root.style, {
      position: "relative",
      left: `${(left - box.left) / x}px`,
      top: `${(top - box.top) / y}px`,
      width: `min(100%, ${width}px)`,
      height: `min(100%, ${height}px)`,
    });
  }
  const observer = new ResizeObserver(measure);
  for (const element of [host, ...ancestors]) observer.observe(element);
  const controller = new AbortController();
  const options = { signal: controller.signal, passive: true };
  win.addEventListener("resize", measure, options);
  win.addEventListener("scroll", measure, options);
  for (const p of ancestors) p.addEventListener("scroll", measure, options);
  viewport?.addEventListener("resize", measure, options);
  viewport?.addEventListener("scroll", measure, options);
  measure();
  return () => {
    observer.disconnect();
    controller.abort();
  };
}

export const frameStyle = {
  height: "100%",
  width: "100%",
  display: "flex",
  flexDirection: "column",
  minHeight: 0,
  minWidth: 0,
  overflow: "hidden",
  position: "relative",
} as const;
export const hostStyle = {
  // Nonzero basis when Roam mounts the view in an auto-height tab.
  flex: "1 1 100dvh",
  minHeight: 0,
  minWidth: 0,
  overflow: "hidden",
} as const;
