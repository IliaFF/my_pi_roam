import assert from "node:assert/strict";
import { registerHooks } from "node:module";
import { test } from "node:test";

// Run the actual hook with only the browser/host boundary stubbed. No React or
// Roam install is needed by the plugin's node --test suite.
const modules = new Map([
  ["react", "export function useLayoutEffect(effect) { globalThis.cleanup = effect() }"],
  ["./plugin.ts", "export const contextFold = { messages: () => ({message: () => ''}) }"],
  ["@earendil-works/pi-roam/v1/web", `export const useKeyMatch = ({id}) => event => id === 'pi.transcript.' + event.key`],
]);
const hooks = registerHooks({ resolve(name, context, next) {
  const source = modules.get(name);
  return source ? { shortCircuit: true, url: `data:text/javascript,${encodeURIComponent(source)}` } : next(name, context);
} });
const { useCacheGuard } = await import("../guard.ts");
hooks.deregister();

class Gesture {
  blocked = false;
  stopped = false;
  type!: string;
  target?: El;
  key?: string;
  button?: number;
  constructor(type: string, init: object) { Object.assign(this, init, { type, blocked: false, stopped: false }); }
  preventDefault() { this.blocked = true; }
  stopImmediatePropagation() { this.stopped = true; }
}
class Key extends Gesture {}
class El {
  popup = false;
  mode?: string;
  children: El[] = [];
  returnValue: string | undefined;
  onclose!: () => void;
  onclick!: () => void;
  listeners = new Map<string, (event: Gesture) => void>();
  isConnected = true;
  style = {};
  matches(selector: string) { return selector === "[data-composer]"; }
  contains(target: El) { return this === target || this === panel; }
  closest(selector: string) { return selector === "[data-composer-below]" ? { previousElementSibling: panel } : this; }
  hasAttribute() { return this.popup; }
  getAttribute() { return this.mode; }
  querySelector(selector: string) { return selector.includes("chat-mode") ? this : button; }
  addEventListener(type: string, handler: (event: Gesture) => void) { this.listeners.set(type, handler); }
  removeEventListener(type: string) { this.listeners.delete(type); }
  dispatchEvent(event: Gesture) {
    event.target = this;
    panel.listeners.get(event.type)?.(event);
    if (!event.stopped) delivered.push(event.key ?? event.type);
    return event;
  }
  setAttribute() {}
  append(...children: El[]) { this.children = children; }
  showModal() { dialog = this; }
  close(value?: string) { this.returnValue = value; this.onclose(); }
  remove() { dialog = undefined; }
}
const panel = new El(), field = new El(), button = new El();
let dialog: El | undefined;
const cleanup = () => (globalThis as typeof globalThis & { cleanup: () => void }).cleanup();
const delivered: string[] = [];
Object.assign(globalThis, {
  Element: El, HTMLElement: El, KeyboardEvent: Key, MouseEvent: Gesture, matchMedia: () => ({ matches: false }),
  document: { documentElement: { lang: "en" }, createElement: () => new El(), body: new El() },
});
const mount = () => useCacheGuard({ current: new El() as unknown as HTMLElement }, "Cold");
const key = (key = "send", init = {}) => field.dispatchEvent(new Key("keydown", { key, ...init }));
const click = () => button.dispatchEvent(new Gesture("click", { button: 0 }));

test("keep, Escape and model switch consume the gesture; approval delivers exactly once", () => {
  mount();
  assert.ok(key().blocked);
  dialog!.children[1]!.onclick();
  assert.ok(click().blocked);
  dialog!.close();
  assert.ok(key().blocked);
  const stale = dialog!;
  cleanup();
  stale.children[2]!.onclick();
  assert.deepEqual(delivered, []);
  mount();
  click();
  dialog!.children[2]!.onclick();
  key("queue");
  dialog!.children[2]!.onclick();
  assert.deepEqual(delivered, ["click", "queue"]);
  cleanup();
});

test("leaves composition, suggestions, unrelated keys and messages to people alone", () => {
  mount();
  assert.ok(!key("send", { isComposing: true }).blocked);
  field.popup = true;
  assert.ok(!key().blocked);
  field.popup = false;
  assert.ok(!key("newline").blocked);
  panel.mode = "on";
  assert.ok(!key().blocked);
  assert.ok(!click().blocked);
  assert.ok(key("send-other").blocked);
  cleanup();
});

test("unsupported modal leaves the original send alone", () => {
  const show = El.prototype.showModal;
  El.prototype.showModal = () => { throw new Error("unsupported"); };
  panel.mode = "off";
  mount();
  try {
    assert.equal(click().stopped, false);
    assert.equal(dialog, undefined);
  } finally {
    cleanup();
    El.prototype.showModal = show;
  }
});
