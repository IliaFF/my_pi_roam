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
