import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import {
  Compartment,
  EditorState,
  RangeSetBuilder,
  StateEffect,
  StateField,
} from "@codemirror/state";
import {
  Decoration,
  type DecorationSet,
  EditorView,
  drawSelection,
  dropCursor,
  keymap,
  placeholder,
} from "@codemirror/view";
import { parse as parseCode } from "gpu-lexer";
import { defaultKeymap, indentWithTab } from "@codemirror/commands";
import {
  yCollab,
  ySyncAnnotation,
  yUndoManagerKeymap,
} from "y-codemirror.next";
import {
  DOCUMENT_NAME,
  MAX_DOCUMENT_BYTES,
  TEXT_FIELD,
} from "../shared/limits";
import "./style.css";

const NAME_KEY = "scratchpad.name";
const COLOR_KEY = "scratchpad.color";

const SYNTAX_CLASSES: Record<string, string> = {
  comment: "cm-syn-comment",
  string: "cm-syn-string",
  number: "cm-syn-number",
  keyword: "cm-syn-keyword",
  type: "cm-syn-type",
  function: "cm-syn-function",
  constant: "cm-syn-constant",
  operator: "cm-syn-operator",
  tag: "cm-syn-tag",
  property: "cm-syn-property",
};

// gpu-lexer reports confidence in sixteenths; leave uncertain spans plain so
// the probabilistic labels do not add visual noise.
const MIN_HIGHLIGHT_CONFIDENCE = 4 / 16;

interface HighlightSpan {
  type: string;
  start: number;
  end: number;
  confidence?: number;
}

interface AwarenessState {
  clientId: number;
  user?: unknown;
  pointer?: unknown;
}

interface RemotePointer {
  anchor: number;
  nonce: unknown;
  name: string;
  color: string;
  element: HTMLDivElement;
  label: HTMLSpanElement;
  idleTimer: number | undefined;
  removeTimer: number | undefined;
}

const POINTER_UPDATE_INTERVAL_MS = 40;
const POINTER_IDLE_MS = 3000;

const highlightEffect = StateEffect.define<DecorationSet>();
const highlightField = StateField.define<DecorationSet>({
  create: () => Decoration.none,
  update(highlights, transaction) {
    highlights = highlights.map(transaction.changes);
    for (const effect of transaction.effects) {
      if (effect.is(highlightEffect)) highlights = effect.value;
    }
    return highlights;
  },
  provide: (field) => EditorView.decorations.from(field),
});
const COLORS = [
  "#2f6f4e",
  "#2563eb",
  "#b45309",
  "#9f1239",
  "#7c3aed",
  "#0e7490",
  "#4d7c0f",
  "#c2410c",
];
const ADJECTIVES = [
  "amber",
  "brisk",
  "calm",
  "clever",
  "coral",
  "dusty",
  "eager",
  "fuzzy",
  "gentle",
  "lucky",
  "mellow",
  "nimble",
  "quiet",
  "rapid",
  "silver",
  "sunny",
];
const ANIMALS = [
  "badger",
  "crane",
  "dolphin",
  "falcon",
  "fox",
  "gecko",
  "heron",
  "koala",
  "lemur",
  "otter",
  "panda",
  "raven",
  "seal",
  "sparrow",
  "tiger",
  "wren",
];

type Identity = { name: string; color: string };

function element<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing #${id}`);
  return node as T;
}

function storageGet(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function storageSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Private browsing or blocked storage: keep the identity in memory only.
  }
}

function randomName() {
  const adjective = ADJECTIVES[Math.floor(Math.random() * ADJECTIVES.length)];
  const animal = ANIMALS[Math.floor(Math.random() * ANIMALS.length)];
  return `${adjective}-${animal}`;
}

function loadIdentity(): Identity {
  let name = storageGet(NAME_KEY);
  if (!name) {
    name = randomName();
    storageSet(NAME_KEY, name);
  }
  let color = storageGet(COLOR_KEY);
  if (!color || !/^#[0-9a-fA-F]{6}$/.test(color)) {
    color = COLORS[Math.floor(Math.random() * COLORS.length)];
    storageSet(COLOR_KEY, color);
  }
  return { name, color };
}

const encoder = new TextEncoder();

function utf8Bytes(text: string) {
  return encoder.encode(text).byteLength;
}

function formatBytes(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MiB`;
}

function safeColor(value: unknown) {
  return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value)
    ? value
    : COLORS[0];
}

const identity = loadIdentity();

const peersEl = element("peers");
const workspaceEl = element("workspace");
const pointerLayerEl = element("remote-pointers");
const identityButton = element<HTMLButtonElement>("identity");
const statusEl = element("status");
const statusText = element("status-text");
const banner = element("banner");
const editorParent = element("editor");
const loadingEl = element("loading");
const loadingText = element("loading-text");
const counterEl = element("counter");

const ydoc = new Y.Doc();
const ytext = ydoc.getText(TEXT_FIELD);
const editable = new Compartment();

let view: EditorView | undefined;
let provider: HocuspocusProvider;
let awareness: NonNullable<HocuspocusProvider["awareness"]>;
let connectionStatus = "connecting";
let syncedOnce = false;
let editorEnabled = false;
let blockedAtLimit = false;
let statsFrame = 0;
let highlightTimer: number | undefined;
let highlightRevision = 0;
let highlightParsing = false;
let highlightRerun = false;
let highlighterUnavailable = false;
let useCpuHighlighter = false;
let fallbackWorker: Worker | undefined;
let fallbackRequestId = 0;
const fallbackPending = new Map<
  number,
  {
    resolve: (spans: HighlightSpan[]) => void;
    reject: (error: Error) => void;
  }
>();

function parseWithCpuFallback(text: string): Promise<HighlightSpan[]> {
  if (!fallbackWorker) {
    fallbackWorker = new Worker(new URL("./inkling/worker.ts", import.meta.url), {
      type: "module",
    });
    fallbackWorker.onmessage = (
      event: MessageEvent<{
        id: number;
        spans?: HighlightSpan[];
        error?: string;
      }>,
    ) => {
      const pending = fallbackPending.get(event.data.id);
      if (!pending) return;
      fallbackPending.delete(event.data.id);
      if (event.data.spans) pending.resolve(event.data.spans);
      else pending.reject(new Error(event.data.error ?? "CPU highlighter failed"));
    };
    fallbackWorker.onerror = (event) => {
      const error = new Error(event.message || "CPU highlighter worker error");
      for (const pending of fallbackPending.values()) pending.reject(error);
      fallbackPending.clear();
    };
  }

  const id = ++fallbackRequestId;
  return new Promise((resolve, reject) => {
    fallbackPending.set(id, { resolve, reject });
    fallbackWorker!.postMessage({ id, text });
  });
}

async function parseHighlights(currentView: EditorView, revision: number) {
  if (highlightParsing) {
    highlightRerun = true;
    return;
  }
  highlightParsing = true;

  try {
    const text = currentView.state.doc.toString();
    if (text.trim().length === 0) {
      if (revision === highlightRevision) {
        currentView.dispatch({ effects: highlightEffect.of(Decoration.none) });
      }
      return;
    }

    let spans: HighlightSpan[];
    if (!useCpuHighlighter) {
      try {
        spans = await parseCode(text);
      } catch (error) {
        useCpuHighlighter = true;
        console.info(
          "WebGPU neural highlighter unavailable; using the CPU fallback.",
          error,
        );
        spans = await parseWithCpuFallback(text);
      }
    } else {
      spans = await parseWithCpuFallback(text);
    }
    if (revision !== highlightRevision) return;

    const builder = new RangeSetBuilder<Decoration>();
    for (const span of spans) {
      if (
        span.confidence !== undefined &&
        span.confidence < MIN_HIGHLIGHT_CONFIDENCE
      ) {
        continue;
      }
      const className = SYNTAX_CLASSES[span.type];
      if (!className) continue;
      const from = Math.max(0, Math.min(span.start, text.length));
      const to = Math.max(from, Math.min(span.end, text.length));
      if (to > from) {
        builder.add(from, to, Decoration.mark({ class: className }));
      }
    }
    currentView.dispatch({
      effects: highlightEffect.of(builder.finish()),
    });
  } catch (error) {
    highlighterUnavailable = true;
    window.clearTimeout(highlightTimer);
    console.info(
      "Neural syntax highlighting is unavailable; showing plain text.",
      error,
    );
    currentView.dispatch({ effects: highlightEffect.of(Decoration.none) });
  } finally {
    highlightParsing = false;
    if (highlightRerun) {
      highlightRerun = false;
      scheduleHighlight(currentView, 0);
    }
  }
}

function scheduleHighlight(currentView: EditorView, delay = 120) {
  if (highlighterUnavailable) return;
  const revision = ++highlightRevision;
  window.clearTimeout(highlightTimer);
  highlightTimer = window.setTimeout(() => {
    void parseHighlights(currentView, revision);
  }, delay);
}

function updateIdentityButton() {
  identityButton.textContent = `You: ${identity.name}`;
}

function renderStatus() {
  statusEl.dataset.state = connectionStatus;
  if (connectionStatus === "connected") {
    statusText.textContent = syncedOnce ? "Live" : "Loading";
  } else if (connectionStatus === "connecting") {
    statusText.textContent = syncedOnce ? "Reconnecting…" : "Connecting";
  } else {
    statusText.textContent = syncedOnce ? "Offline — retrying" : "Offline";
  }
}

function showLimit(active: boolean) {
  banner.hidden = !active;
  banner.textContent = active
    ? "This scratchpad has reached its 1 MiB limit. Delete some text to make room."
    : "";
}

function refreshStats() {
  statsFrame = 0;
  const bytes = utf8Bytes(ytext.toString());
  counterEl.textContent = `${formatBytes(bytes)} / 1 MiB`;
  counterEl.classList.toggle("warn", bytes >= MAX_DOCUMENT_BYTES * 0.9);
  if (bytes < MAX_DOCUMENT_BYTES) blockedAtLimit = false;
  showLimit(bytes >= MAX_DOCUMENT_BYTES || blockedAtLimit);
}

function scheduleStats() {
  if (statsFrame === 0) statsFrame = requestAnimationFrame(refreshStats);
}

let audioContext: AudioContext | null = null;

function unlockAudio() {
  if (!audioContext) {
    try {
      audioContext = new AudioContext();
    } catch {
      return;
    }
  }
  if (audioContext.state === "suspended") void audioContext.resume();
}

function playJoinSound() {
  const context = audioContext;
  if (!context || context.state !== "running") return;

  const now = context.currentTime;
  const chime = (
    frequency: number,
    start: number,
    duration: number,
    peak: number,
  ) => {
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = "sine";
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.onended = () => {
      oscillator.disconnect();
      gain.disconnect();
    };
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  };

  chime(659.25, now, 0.11, 0.08);
  chime(987.77, now + 0.075, 0.16, 0.065);
}

window.addEventListener("pointerdown", unlockAudio, { passive: true });
window.addEventListener("keydown", unlockAudio);

const knownRemotePeers = new Set<number>();
let peerBaselineUntil = 0;

function startPeerBaseline() {
  peerBaselineUntil = performance.now() + 1000;
  const states = awareness?.getStates();
  if (!states) return;
  for (const [clientId, state] of states) {
    if (
      clientId !== awareness.clientID &&
      (state as { user?: unknown } | undefined)?.user
    ) {
      knownRemotePeers.add(clientId);
    }
  }
}

function handleAwarenessChange(states: AwarenessState[]) {
  const localId = awareness?.clientID;
  const remote = states.filter(
    (state) => state.clientId !== localId && state.user,
  );

  if (!syncedOnce || performance.now() < peerBaselineUntil) {
    for (const peer of remote) knownRemotePeers.add(peer.clientId);
  } else {
    let joined = false;
    for (const peer of remote) {
      if (!knownRemotePeers.has(peer.clientId)) {
        knownRemotePeers.add(peer.clientId);
        joined = true;
      }
    }
    if (joined) playJoinSound();
  }

  updateRemotePointers(states);
  renderPeers(states);
}

const remotePointers = new Map<number, RemotePointer>();
let pointerLayerFrame = 0;
let localPointerNonce = 0;
let localPointerActive = false;
let pendingPointer: { x: number; y: number } | null = null;
let pointerSendTimer: number | undefined;
let localPointerIdleTimer: number | undefined;
let lastPointerSentAt = 0;

function readRemotePointer(state: AwarenessState) {
  if (!state.pointer || typeof state.pointer !== "object") return null;
  const pointer = state.pointer as { anchor?: unknown; nonce?: unknown };
  if (
    typeof pointer.anchor !== "number" ||
    !Number.isFinite(pointer.anchor) ||
    pointer.anchor < 0
  ) {
    return null;
  }
  return { anchor: Math.floor(pointer.anchor), nonce: pointer.nonce };
}

function remotePointerIdentity(state: AwarenessState) {
  const user = state.user as { name?: unknown; color?: unknown } | undefined;
  return {
    name:
      typeof user?.name === "string" && user.name
        ? user.name.slice(0, 32)
        : "guest",
    color: safeColor(user?.color),
  };
}

function createRemotePointerElement(name: string, color: string) {
  const element = document.createElement("div");
  element.className = "remote-pointer is-offscreen";
  element.style.setProperty("--pointer-color", color);

  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 18 22");
  svg.setAttribute("class", "remote-pointer-arrow");
  svg.setAttribute("aria-hidden", "true");
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path");
  path.setAttribute(
    "d",
    "M2 2 L2 17 L6.4 13.1 L9.1 19.6 L11.7 18.4 L8.9 12 L14.4 12 Z",
  );
  svg.append(path);

  const label = document.createElement("span");
  label.className = "remote-pointer-label";
  label.textContent = name;

  element.append(svg, label);
  return { element, label };
}

function armRemotePointerIdle(entry: RemotePointer) {
  if (entry.idleTimer !== undefined) {
    window.clearTimeout(entry.idleTimer);
  }
  entry.idleTimer = window.setTimeout(() => {
    entry.idleTimer = undefined;
    entry.element.classList.add("is-idle");
  }, POINTER_IDLE_MS);
}

function fadeOutRemotePointer(clientId: number) {
  const entry = remotePointers.get(clientId);
  if (!entry || entry.removeTimer !== undefined) return;
  if (entry.idleTimer !== undefined) {
    window.clearTimeout(entry.idleTimer);
    entry.idleTimer = undefined;
  }
  entry.element.classList.add("is-idle");
  entry.removeTimer = window.setTimeout(() => {
    if (remotePointers.get(clientId) === entry) {
      entry.element.remove();
      remotePointers.delete(clientId);
    }
  }, 220);
}

function cancelRemotePointerRemoval(entry: RemotePointer) {
  if (entry.removeTimer !== undefined) {
    window.clearTimeout(entry.removeTimer);
    entry.removeTimer = undefined;
  }
}

function updateRemotePointerMeta(entry: RemotePointer, name: string, color: string) {
  if (entry.name === name && entry.color === color) return;
  entry.name = name;
  entry.color = color;
  entry.label.textContent = name;
  entry.element.style.setProperty("--pointer-color", color);
}

function updateRemotePointers(states: AwarenessState[]) {
  const localId = awareness?.clientID;
  const present = new Set<number>();

  for (const state of states) {
    if (state.clientId === localId) continue;
    const pointer = readRemotePointer(state);
    if (!pointer) continue;

    present.add(state.clientId);
    const { name, color } = remotePointerIdentity(state);
    let entry = remotePointers.get(state.clientId);

    if (!entry) {
      const { element, label } = createRemotePointerElement(name, color);
      pointerLayerEl.append(element);
      entry = {
        anchor: pointer.anchor,
        nonce: pointer.nonce,
        name,
        color,
        element,
        label,
        idleTimer: undefined,
        removeTimer: undefined,
      };
      remotePointers.set(state.clientId, entry);
      armRemotePointerIdle(entry);
    } else {
      cancelRemotePointerRemoval(entry);
      if (entry.anchor !== pointer.anchor || entry.nonce !== pointer.nonce) {
        entry.anchor = pointer.anchor;
        entry.nonce = pointer.nonce;
        entry.element.classList.remove("is-idle");
        armRemotePointerIdle(entry);
      }
    }
    updateRemotePointerMeta(entry, name, color);
  }

  for (const clientId of remotePointers.keys()) {
    if (!present.has(clientId)) fadeOutRemotePointer(clientId);
  }
  scheduleRemotePointerPositions();
}

function positionRemotePointer(entry: RemotePointer) {
  if (!view) return;
  const anchor = Math.max(0, Math.min(entry.anchor, view.state.doc.length));
  const coords = view.coordsAtPos(anchor);
  if (!coords) {
    entry.element.classList.add("is-offscreen");
    return;
  }
  const workspaceRect = workspaceEl.getBoundingClientRect();
  const x = coords.left - workspaceRect.left;
  const y = (coords.top + coords.bottom) / 2 - workspaceRect.top;

  if (x < 0 || y < 0 || x > workspaceRect.width || y > workspaceRect.height) {
    entry.element.classList.add("is-offscreen");
    return;
  }

  entry.element.classList.remove("is-offscreen");
  entry.element.style.transform = `translate(${Math.round(x) - 2}px, ${Math.round(y) - 2}px)`;
}

function scheduleRemotePointerPositions() {
  if (pointerLayerFrame !== 0) return;
  pointerLayerFrame = requestAnimationFrame(() => {
    pointerLayerFrame = 0;
    for (const entry of remotePointers.values()) positionRemotePointer(entry);
  });
}

function clearLocalPointer() {
  if (pointerSendTimer !== undefined) {
    window.clearTimeout(pointerSendTimer);
    pointerSendTimer = undefined;
  }
  if (localPointerIdleTimer !== undefined) {
    window.clearTimeout(localPointerIdleTimer);
    localPointerIdleTimer = undefined;
  }
  pendingPointer = null;
  if (!localPointerActive) return;
  localPointerActive = false;
  provider?.setAwarenessField("pointer", null);
}

function flushLocalPointer() {
  if (!view || !pendingPointer) return;
  const coords = pendingPointer;
  pendingPointer = null;
  const anchor = view.posAtCoords({ x: coords.x, y: coords.y });
  if (anchor === null) return;

  lastPointerSentAt = performance.now();
  localPointerActive = true;
  localPointerNonce += 1;
  provider?.setAwarenessField("pointer", {
    anchor,
    nonce: localPointerNonce,
  });

  if (localPointerIdleTimer !== undefined) {
    window.clearTimeout(localPointerIdleTimer);
  }
  localPointerIdleTimer = window.setTimeout(clearLocalPointer, POINTER_IDLE_MS);
}

function handleLocalPointerMove(event: PointerEvent) {
  if (event.pointerType !== "mouse") return;
  pendingPointer = { x: event.clientX, y: event.clientY };

  const elapsed = performance.now() - lastPointerSentAt;
  if (elapsed >= POINTER_UPDATE_INTERVAL_MS) {
    flushLocalPointer();
  } else if (pointerSendTimer === undefined) {
    pointerSendTimer = window.setTimeout(() => {
      pointerSendTimer = undefined;
      flushLocalPointer();
    }, POINTER_UPDATE_INTERVAL_MS - elapsed);
  }
}

function renderPeers(states: AwarenessState[]) {
  if (!awareness) return;
  const others = states.filter(
    (state) => state.clientId !== awareness.clientID && state.user,
  );
  peersEl.replaceChildren();

  for (const peer of others.slice(0, 5)) {
    const user = peer.user as { name?: unknown; color?: unknown };
    if (typeof user.name !== "string") continue;
    const chip = document.createElement("span");
    chip.className = "peer";
    const dot = document.createElement("span");
    dot.className = "peer-dot";
    dot.style.backgroundColor = safeColor(user.color);
    const name = document.createElement("span");
    name.textContent = user.name.slice(0, 32);
    chip.title = user.name.slice(0, 64);
    chip.append(dot, name);
    peersEl.append(chip);
  }

  if (others.length > 5) {
    const more = document.createElement("span");
    more.className = "peer-more";
    more.textContent = `+${others.length - 5}`;
    peersEl.append(more);
  }
}

function activate() {
  syncedOnce = true;
  startPeerBaseline();
  loadingEl.hidden = true;
  renderStatus();
  refreshStats();
  if (view && !editorEnabled) {
    editorEnabled = true;
    view.dispatch({
      effects: editable.reconfigure(EditorView.editable.of(true)),
    });
  }
}

function limitFilter() {
  return EditorState.transactionFilter.of((transaction) => {
    if (!transaction.docChanged) return transaction;
    // Remote updates are applied to the editor by the Yjs binding and have
    // already passed the server's authoritative limit check.
    if (transaction.annotation(ySyncAnnotation)) return transaction;
    // A UTF-16 code unit expands to at most 3 UTF-8 bytes, so this is a safe
    // fast path for edits well below the limit without encoding the document.
    if (transaction.newDoc.length * 3 <= MAX_DOCUMENT_BYTES) return transaction;

    const nextBytes = utf8Bytes(transaction.newDoc.toString());
    const currentBytes = utf8Bytes(transaction.startState.doc.toString());
    if (nextBytes > MAX_DOCUMENT_BYTES && nextBytes > currentBytes) {
      blockedAtLimit = true;
      showLimit(true);
      return [];
    }
    return transaction;
  });
}

identityButton.addEventListener("click", () => {
  const answer = window.prompt("Display name", identity.name);
  if (answer === null) return;
  const name = answer.trim().slice(0, 32);
  if (!name) return;
  identity.name = name;
  storageSet(NAME_KEY, name);
  updateIdentityButton();
  provider?.setAwarenessField("user", identity);
});

provider = new HocuspocusProvider({
  url: `${window.location.protocol === "https:" ? "wss:" : "ws:"}//${window.location.host}/collab`,
  name: DOCUMENT_NAME,
  document: ydoc,
  token: null,
  onStatus: ({ status }) => {
    connectionStatus = status;
    if (!syncedOnce && status !== "connected") {
      loadingText.textContent =
        status === "disconnected"
          ? "Can’t reach scratchpad. Retrying…"
          : "Connecting to scratchpad…";
    }
    renderStatus();
  },
  onSynced: ({ state }) => {
    if (state) activate();
  },
  onStateless: ({ payload }) => {
    try {
      const message = JSON.parse(payload) as { type?: unknown };
      if (message.type === "document-full") {
        blockedAtLimit = true;
        showLimit(true);
      }
    } catch {
      // Ignore unknown stateless messages.
    }
  },
  onAwarenessChange: ({ states }) => {
    handleAwarenessChange(states);
  },
});

awareness = provider.awareness!;
provider.setAwarenessField("user", identity);
updateIdentityButton();

view = new EditorView({
  parent: editorParent,
  state: EditorState.create({
    doc: ytext.toString(),
    extensions: [
      editable.of(EditorView.editable.of(false)),
      EditorView.lineWrapping,
      drawSelection(),
      dropCursor(),
      EditorState.allowMultipleSelections.of(true),
      placeholder("Start typing…"),
      EditorView.contentAttributes.of({
        "aria-label": "Shared scratchpad",
        spellcheck: "true",
      }),
      keymap.of([...yUndoManagerKeymap, ...defaultKeymap, indentWithTab]),
      yCollab(ytext, awareness),
      limitFilter(),
      highlightField,
      EditorView.updateListener.of((update) => {
        if (update.docChanged) scheduleHighlight(update.view);
        if (update.docChanged || update.geometryChanged) {
          scheduleRemotePointerPositions();
        }
      }),
      EditorView.theme({
        "&": {
          height: "100%",
          fontSize: "15px",
          backgroundColor: "transparent",
          color: "var(--text)",
        },
        ".cm-scroller": {
          fontFamily: "var(--font-mono)",
          lineHeight: "1.45",
          overflow: "auto",
        },
        ".cm-content": {
          maxWidth: "860px",
          margin: "0 auto",
          padding: "48px 0 120px",
          caretColor: "var(--text)",
        },
        ".cm-line": {
          padding: "0 24px",
        },
        ".cm-cursor, .cm-dropCursor": {
          borderLeftColor: "var(--text)",
        },
        "&.cm-focused": {
          outline: "none",
        },
        "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection":
          {
            backgroundColor: "var(--selection)",
          },
        ".cm-selectionBackground": {
          backgroundColor: "var(--selection)",
        },
        ".cm-placeholder": {
          color: "var(--muted)",
        },
      }),
    ],
  }),
});

ytext.observe(scheduleStats);
refreshStats();
renderStatus();
scheduleHighlight(view);
scheduleRemotePointerPositions();

view.contentDOM.addEventListener("pointermove", handleLocalPointerMove);
view.contentDOM.addEventListener("pointerleave", clearLocalPointer);
view.scrollDOM.addEventListener("scroll", scheduleRemotePointerPositions, {
  passive: true,
});
window.addEventListener("blur", clearLocalPointer);
window.addEventListener("resize", scheduleRemotePointerPositions, {
  passive: true,
});
new ResizeObserver(scheduleRemotePointerPositions).observe(workspaceEl);

if (provider.isSynced) activate();
