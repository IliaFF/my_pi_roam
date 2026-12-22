import { useEffect, useRef, useState } from "react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
  CodeIcon,
  ErrorLine,
  thingPage,
  type ThingViewProps,
  useAction,
} from "@earendil-works/pi-roam/v1/web";
import { MapKind, View, messages } from "./contract.ts";
import { mount } from "./viewer.ts";
import { styles } from "./styles.ts";

export default defineFacet((_host, self) => {
  thingPage(self, MapKind, {
    title: messages.message("title"),
    icon: CodeIcon,
    views: [
      {
        id: View,
        title: messages.message("view"),
        area: "main",
        component: Explorer,
        read: ["snapshot"],
        keepMounted: true,
      },
    ],
  });
  self.contribute(Translations, messages.translations);
});

function Explorer({ held }: ThingViewProps<typeof MapKind, ["snapshot"]>) {
  const host = useRef<HTMLDivElement>(null);
  const snapshot = held.data.snapshot;
  const [draft, setDraft] = useState<string>();
  const [sent, setSent] = useState(false);
  const action = useAction(held);
  const read = held.can.read;
  useEffect(() => {
    setDraft(undefined);
    setSent(false);
    const element = host.current!;
    const shadow = element.shadowRoot ?? element.attachShadow({ mode: "open" });
    const style = document.createElement("style");
    style.textContent = styles;
    const root = document.createElement("div");
    root.style.cssText = "height:100%;width:100%;min-height:0;overflow:hidden";
    shadow.replaceChildren(style, root);
    if (!snapshot) return;
    const dispose = mount(root, JSON.parse(snapshot), (message) => {
      setDraft(message.slice(0, 4000));
      setSent(false);
    });
    return () => {
      dispose();
      shadow.replaceChildren();
    };
  }, [snapshot]);
  return (
    <div
      style={{
        height: "100%",
        width: "100%",
        display: "flex",
        flexDirection: "column",
        minHeight: 0,
        position: "relative",
      }}
    >
      <div ref={host} style={{ flex: 1, minHeight: 0, overflow: "hidden" }} />
      {draft !== undefined && (
        <form
          style={{ padding: 12, borderTop: "1px solid #8886" }}
          onSubmit={async (event) => {
            event.preventDefault();
            if (!read || !draft.trim()) return;
            const requestId = Array.from(
              crypto.getRandomValues(new Uint32Array(4)),
            ).join("-");
            const result = await action.run((ctx) =>
              read.ask({ text: draft, requestId }, ctx),
            );
            if (result.kind === "done") {
              setDraft(undefined);
              setSent(true);
            }
          }}
        >
          <label>
            Вопрос агенту этой сессии
            <textarea
              autoFocus
              style={{
                display: "block",
                width: "100%",
                padding: 6,
                marginBlock: 6,
                boxSizing: "border-box",
                border: "1px solid #8888",
                borderRadius: 6,
              }}
              rows={4}
              maxLength={4000}
              value={draft}
              disabled={action.pending}
              onChange={(event) => setDraft(event.currentTarget.value)}
            />
          </label>
          <button
            type="submit"
            disabled={!read || action.pending || !draft.trim()}
            style={{
              background: "#116756",
              color: "white",
              padding: "6px 12px",
              borderRadius: 6,
              cursor: "pointer",
            }}
          >
            Отправить
          </button>
          <button
            type="button"
            disabled={action.pending}
            style={{ marginLeft: 16, cursor: "pointer" }}
            onClick={() => setDraft(undefined)}
          >
            Отмена
          </button>
          <ErrorLine text={action.error} />
        </form>
      )}
      {sent && (
        <button
          type="button"
          role="status"
          onClick={() => setSent(false)}
          style={{ padding: 6, cursor: "pointer" }}
        >
          Вопрос отправлен в чат · Закрыть
        </button>
      )}
    </div>
  );
}
