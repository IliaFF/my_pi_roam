import {
  editor,
  viewer,
  type IdOf,
  method,
  nul,
  obj,
  str,
} from "@earendil-works/pi-roam/v1";
import { algo } from "./plugin.ts";

export const messages = algo.messages({
  en: {
    title: "Algo Visualizer",
    view: "Algorithm map",
    read: "Read source and graph",
    write: "Replace snapshot",
    bad: "Invalid algorithm snapshot. Check the analysis and rebuild with pack.mjs.",
    session: "Open this map in its own session to send a question to Pi.",
  },
});
export const View = algo.view("explore");
export const Question = algo.entry<{ map: string; text: string }>("question");
export const Payload = str({ min: 1, max: 4 * 1024 * 1024 });
export const MapKind = algo.thing("map", {
  version: 1,
  make: { atLeast: editor },
  input: obj({ base64: Payload }),
  state: { snapshot: str() },
  methods: {
    replace: method(obj({ base64: Payload }), nul()),
    ask: method(
      obj({
        text: str({ min: 1, max: 4000 }),
        requestId: str({ min: 1, max: 100 }),
      }),
      nul(),
    ),
    getSnapshot: method(obj({}), obj({ snapshot: str() })),
  },
  ticks: {
    read: {
      label: messages.message("read"),
      gives: ["snapshot", "ask", "getSnapshot"],
      atLeast: viewer,
    },
    write: {
      label: messages.message("write"),
      gives: ["read", "replace"],
      atLeast: editor,
    },
  },
});
export const MapId = str<IdOf<typeof MapKind>>();
