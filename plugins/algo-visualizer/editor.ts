type Position = { line: number; character: number };
type Binding = { start: Position; end: Position };
type Token = { start: number; end: number; kind: string };

const keywords = new Set(`alignas as async auto await break case catch class const constexpr consteval
continue decltype default def delete do else enum except export extends extern false finally fn for
from function if implements import in inline instanceof interface is lambda let match mut namespace new
noexcept not null nullptr of operator or override pass private protected public raise return sizeof static
static_cast struct super switch template this throw true try typedef typename typeof undefined union unsigned
using var virtual volatile while with yield and None True False`.split(/\s+/));
const types = new Set(`bool boolean char double float int long number short signed size_t string void
vector map pair set array optional tuple string_view unique_ptr shared_ptr`.split(/\s+/));

// A lightweight lexer, not a parser. Match across lines for block comments and templates.
function tokenize(file: string, text: string): Token[] {
  const tokens: Token[] = [];
  if (text.length > 2_000_000) return tokens;
  const python = /\.py[iw]?$/i.test(file);
  const comment = python ? /#[^\n]*/ : /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)/;
  const other = /"(?:\\[\s\S]|[^"\\\n])*"?|'(?:\\[\s\S]|[^'\\\n])*'?|`(?:\\[\s\S]|[^`\\])*`?|#\s*\w+|0[xX][\da-fA-F_']+|\d[\d_']*(?:\.\d+)?(?:[eE][+-]?\d+)?|[\w$]+/;
  const pattern = new RegExp(`${comment.source}|${other.source}`, "g");
  for (const match of text.matchAll(pattern)) {
    const word = match[0];
    const start = match.index!;
    const end = start + word.length;
    let kind: string;
    if (word.startsWith("/") || (python && word.startsWith("#"))) kind = "comment";
    else if (/^["'`]/.test(word)) kind = "string";
    else if (/^\d/.test(word)) kind = "number";
    else if (keywords.has(word) || word.startsWith("#")) kind = "keyword";
    else if (types.has(word) || /^[A-Z]/.test(word)) kind = "type";
    else if (text[end] === "(") kind = "call";
    else continue;
    tokens.push({ start, end, kind });
    if (tokens.length > 150_000) return []; // Avoid excessive memory on generated files.
  }
  return tokens;
}

// Both textarea selection offsets and JS string offsets count UTF-16 code units.
function lowerBound(length: number, before: (index: number) => boolean): number {
  let lo = 0, hi = length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (before(mid)) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

export function createEditor(container: HTMLElement, onSelect: (line: number, character: number, keyboard: boolean) => void) {
  const doc = container.ownerDocument;
  const root = doc.createElement("div");
  root.className = "av-editor";
  const gutter = doc.createElement("div");
  gutter.className = "av-gutter";
  const mirror = doc.createElement("div");
  mirror.className = "av-mirror";
  for (const layer of [gutter, mirror]) layer.setAttribute("aria-hidden", "true");
  // Native selection, keyboard navigation, clipboard and screen reader support.
  const input = doc.createElement("textarea");
  input.readOnly = true;
  input.wrap = "off";
  input.spellcheck = false;
  input.dir = "ltr";
  root.append(gutter, mirror, input);
  container.append(root);

  const height = 22, inset = 10;
  root.style.setProperty("--av-row", `${height}px`);
  root.style.setProperty("--av-pad", `${inset}px`);
  let path: string | undefined, source = "", text = "";
  let offsets = [0], tokens: Token[] = [];
  let start = -1, end = -1, first = -1, last = -1;
  let pendingReveal = false;

  function lineEnd(line: number) {
    return line + 1 < offsets.length ? offsets[line + 1]! - 1 : text.length;
  }
  function offset(pos: Position) {
    const base = offsets[pos.line];
    if (base === undefined) return text.length;
    return Math.min(lineEnd(pos.line), base + Math.max(0, pos.character));
  }
  function lineAt(at: number) {
    return lowerBound(offsets.length, i => offsets[i]! <= at) - 1;
  }
  function cursor() {
    return input.selectionDirection === "backward" ? input.selectionStart : input.selectionEnd;
  }
  let preferredColumn: number | undefined;
  function select(keyboard = false) {
    if (!keyboard) preferredColumn = undefined;
    const at = cursor();
    const line = lineAt(at);
    paint();
    onSelect(line, at - offsets[line]!, keyboard);
  }
  input.addEventListener("click", () => select());
  input.addEventListener("focus", paint);
  // Readonly textareas scroll instead of moving a caret in some browsers.
  input.addEventListener("keydown", e => {
    if (e.altKey || !/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(e.key)) return;
    e.preventDefault();
    e.stopPropagation();
    if (!/Up|Down/.test(e.key)) preferredColumn = undefined;
    const at = cursor(), line = lineAt(at);
    const anchor = input.selectionDirection === "backward" ? input.selectionEnd : input.selectionStart;
    const forward = /Right|Down|End/.test(e.key);
    const step = forward ? 1 : -1;
    let next: number;
    if (e.key === "Home" || e.key === "End") {
      if (e.ctrlKey || e.metaKey) next = forward ? text.length : 0;
      else next = forward ? lineEnd(line) : offsets[line]!;
    } else if (/Left|Right/.test(e.key)) {
      next = !e.shiftKey && anchor !== at ? (forward ? input.selectionEnd : input.selectionStart) : at + step;
    } else {
      const jump = e.key.startsWith("Page") ? Math.max(1, Math.floor(input.clientHeight / height) - 1) : 1;
      const target = Math.max(0, Math.min(offsets.length - 1, line + step * jump));
      preferredColumn ??= at - offsets[line]!;
      next = offset({ line: target, character: preferredColumn });
    }
    if (/[\uDC00-\uDFFF]/.test(text.charAt(next))) next += step;
    next = Math.max(0, Math.min(text.length, next));
    if (e.shiftKey) input.setSelectionRange(Math.min(anchor, next), Math.max(anchor, next), next < anchor ? "backward" : "forward");
    else input.setSelectionRange(next, next);
    select(true);
    followCaret();
  });
  // Keep context on both sides of the caret even during key repeat.
  function followCaret() {
    const y = lineAt(cursor()) * height + inset;
    const room = input.clientHeight;
    const margin = Math.min(4 * height, Math.max(0, (room - height) / 3));
    const top = input.scrollTop;
    if (y < top + margin) input.scrollTop = y - margin;
    else if (y + height > top + room - margin) input.scrollTop = y + height + margin - room;
    if (input.scrollTop !== top) paint();
    revealX('.av-caret');
  }
  gutter.addEventListener("click", e => {
    const line = Number((e.target as HTMLElement).dataset.line);
    if (offsets[line] === undefined) return;
    const column = Math.max(0, text.slice(offsets[line], lineEnd(line)).search(/\S/));
    input.focus({ preventScroll: true });
    input.setSelectionRange(offsets[line]! + column, offsets[line]! + column);
    select();
    followCaret();
  });
  gutter.addEventListener("wheel", e => {
    if (e.ctrlKey) return;
    input.scrollTop += e.deltaY * (e.deltaMode === 1 ? height : 1);
    e.preventDefault();
  }, { passive: false });

  // Paint just the viewport; the mirror never handles pointer events or contains HTML from source.
  function paint() {
    const top = input.scrollTop;
    const caret = input.matches(":focus") ? cursor() : -1;
    const from = Math.max(0, Math.floor((top - inset) / height));
    const until = Math.min(offsets.length, from + Math.ceil(input.clientHeight / height) + 2);
    mirror.style.width = `${input.clientWidth}px`;
    mirror.style.height = gutter.style.height = `${input.clientHeight}px`;
    const code = doc.createDocumentFragment(), numbers = doc.createDocumentFragment();
    let index = lowerBound(tokens.length, i => tokens[i]!.end <= offsets[from]!);
    for (let line = from; line < until; line++) {
      const row = doc.createElement("div"), number = doc.createElement("div");
      row.style.top = number.style.top = `${inset + line * height - top}px`;
      row.style.left = `${inset - input.scrollLeft}px`;
      number.dataset.line = String(line);
      number.textContent = String(line + 1);
      const active = line >= first && line <= last;
      if (active) number.className = "av-active";
      let at = offsets[line]!;
      const limit = lineEnd(line);
      function marker(kind: string) {
        const span = doc.createElement("span");
        span.className = kind;
        row.append(span);
      }
      function markers() {
        if (at === caret) marker("av-caret");
        if (at === start && start === end) marker("av-point av-bound");
      }
      while (at < limit) {
        markers();
        while (tokens[index] && tokens[index]!.end <= at) index++;
        const token = limit - offsets[line]! > 24_000 ? undefined : tokens[index];
        const inside = token && token.start <= at;
        let next = Math.min(limit, token ? (inside ? token.end : token.start) : limit);
        if (at < caret) next = Math.min(next, caret);
        if (at < start) next = Math.min(next, start);
        else if (at < end) next = Math.min(next, end);
        const span = doc.createElement("span");
        if (inside) span.className = `av-${token.kind}`;
        if (at >= start && at < end) span.classList.add("av-bound");
        span.textContent = text.slice(at, next);
        row.append(span);
        at = next;
      }
      markers();
      if (active && end > limit) marker("av-bound av-newline");
      numbers.append(number);
      code.append(row);
    }
    gutter.replaceChildren(numbers);
    mirror.replaceChildren(code);
  }

  function update() {
    if (!pendingReveal || !input.clientHeight || !input.clientWidth) return paint();
    pendingReveal = false;
    const y = first * height + inset, bottom = (last + 1) * height + inset;
    const room = input.clientHeight;
    if (y < input.scrollTop || bottom > input.scrollTop + room) {
      input.scrollTop = y - Math.max(0, (room - (bottom - y)) / 2);
    }
    paint();
    revealX(".av-bound");
  }
  function revealX(selector: string) {
    const mark = mirror.querySelector<HTMLElement>(selector);
    if (mark) {
      const x = mark.getBoundingClientRect().left - mirror.getBoundingClientRect().left;
      if (x < inset || x + mark.offsetWidth + inset > input.clientWidth) {
        let target = inset;
        if (selector === ".av-caret") target = input.clientWidth * (x < inset ? 1/3 : 2/3);
        input.scrollLeft += x - target;
        paint();
      }
    }
  }
  input.addEventListener("scroll", paint);
  const resize = new ResizeObserver(() => {
    update();
    if (input.matches(":focus") && input.clientHeight) followCaret();
  });
  resize.observe(input);

  return {
    show(file: string, value: string, binding?: Binding, scroll = true) {
      if (file !== path || source !== value) {
        path = file;
        source = value;
        input.value = value;
        input.setSelectionRange(0, 0);
        input.scrollTop = input.scrollLeft = 0;
        input.setAttribute("aria-label", `Исходный код: ${file}`);
        text = input.value; // textarea normalizes CRLF and CR to LF
        offsets = [0];
        for (let i = 0; i < text.length; i++) if (text[i] === "\n") offsets.push(i + 1);
        root.style.setProperty("--av-digits", `${Math.max(2, String(offsets.length).length)}ch`);
        tokens = tokenize(file, text);
      }
      start = end = first = last = -1;
      if (binding && offsets[binding.start.line] !== undefined) {
        start = offset(binding.start);
        end = Math.max(start, offset(binding.end));
        first = binding.start.line;
        // Half-open ranges ending at column zero exclude that line.
        last = lineAt(Math.max(start, end - 1));
      }
      if (scroll) {
        preferredColumn = undefined;
        if (first >= 0) input.setSelectionRange(start, start);
      }
      pendingReveal = scroll && first >= 0;
      update();
    },
    destroy() {
      resize.disconnect();
      root.remove();
    },
  };
}
