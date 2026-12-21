import * as Y from "yjs";
import { HocuspocusProvider } from "@hocuspocus/provider";
import { Compartment, EditorState, type Extension } from "@codemirror/state";
import {
  HighlightStyle,
  StreamLanguage,
  syntaxHighlighting,
} from "@codemirror/language";
import { tags } from "@lezer/highlight";
import {
  EditorView,
  drawSelection,
  dropCursor,
  keymap,
  placeholder,
} from "@codemirror/view";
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
const LANGUAGE_KEY = "scratchpad.language";

type LanguageId =
  | "plain"
  | "javascript"
  | "typescript"
  | "python"
  | "json"
  | "markdown"
  | "html"
  | "css"
  | "sql"
  | "cpp"
  | "rust"
  | "go"
  | "bash"
  | "nix"
  | "yaml";

const LANGUAGE_IDS = new Set<string>([
  "plain",
  "javascript",
  "typescript",
  "python",
  "json",
  "markdown",
  "html",
  "css",
  "sql",
  "cpp",
  "rust",
  "go",
  "bash",
  "nix",
  "yaml",
]);

const languageLoaders: Record<
  Exclude<LanguageId, "plain">,
  () => Promise<Extension>
> = {
  javascript: async () =>
    (await import("@codemirror/lang-javascript")).javascript({ jsx: true }),
  typescript: async () =>
    (await import("@codemirror/lang-javascript")).javascript({
      jsx: true,
      typescript: true,
    }),
  python: async () => (await import("@codemirror/lang-python")).python(),
  json: async () => (await import("@codemirror/lang-json")).json(),
  markdown: async () => (await import("@codemirror/lang-markdown")).markdown(),
  html: async () => (await import("@codemirror/lang-html")).html(),
  css: async () => (await import("@codemirror/lang-css")).css(),
  sql: async () => (await import("@codemirror/lang-sql")).sql(),
  cpp: async () => (await import("@codemirror/lang-cpp")).cpp(),
  rust: async () => (await import("@codemirror/lang-rust")).rust(),
  go: async () => (await import("@codemirror/lang-go")).go(),
  bash: async () => {
    const { shell } = await import("@codemirror/legacy-modes/mode/shell");
    return StreamLanguage.define(shell);
  },
  nix: async () => (await import("@replit/codemirror-lang-nix")).nix(),
  yaml: async () => {
    const { yaml } = await import("@codemirror/legacy-modes/mode/yaml");
    return StreamLanguage.define(yaml);
  },
};

const highlightStyle = HighlightStyle.define([
  {
    tag: [tags.keyword, tags.operatorKeyword, tags.modifier],
    color: "var(--syn-keyword)",
  },
  {
    tag: [tags.string, tags.special(tags.string), tags.regexp, tags.character],
    color: "var(--syn-string)",
  },
  {
    tag: [tags.number, tags.bool, tags.null, tags.atom, tags.constant(tags.name)],
    color: "var(--syn-number)",
  },
  {
    tag: [tags.comment, tags.meta],
    color: "var(--syn-comment)",
    fontStyle: "italic",
  },
  {
    tag: [tags.function(tags.variableName), tags.labelName, tags.attributeName],
    color: "var(--syn-function)",
  },
  {
    tag: [tags.typeName, tags.className, tags.namespace],
    color: "var(--syn-type)",
  },
  { tag: [tags.propertyName], color: "var(--syn-property)" },
  { tag: [tags.operator, tags.separator], color: "var(--syn-operator)" },
  { tag: [tags.tagName], color: "var(--syn-keyword)" },
  {
    tag: [tags.link, tags.url],
    color: "var(--syn-link)",
    textDecoration: "underline",
  },
  { tag: [tags.invalid], color: "var(--syn-invalid)" },
  { tag: tags.heading, fontWeight: "700" },
  { tag: tags.strong, fontWeight: "700" },
  { tag: tags.emphasis, fontStyle: "italic" },
]);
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
const languageSelect = element<HTMLSelectElement>("language");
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
const languageCompartment = new Compartment();

let view: EditorView | undefined;
let provider: HocuspocusProvider;
let awareness: NonNullable<HocuspocusProvider["awareness"]>;
let connectionStatus = "connecting";
let syncedOnce = false;
let editorEnabled = false;
let blockedAtLimit = false;
let statsFrame = 0;
let languageRequest = 0;

function savedLanguage(): LanguageId {
  const saved = storageGet(LANGUAGE_KEY);
  if (saved && LANGUAGE_IDS.has(saved)) return saved as LanguageId;
  return "plain";
}

async function applyLanguage(id: LanguageId) {
  languageSelect.value = id;
  const request = ++languageRequest;
  if (id === "plain") {
    view?.dispatch({ effects: languageCompartment.reconfigure([]) });
    return;
  }

  try {
    const extension = await languageLoaders[id]();
    if (request !== languageRequest || !view) return;
    view.dispatch({
      effects: languageCompartment.reconfigure(extension),
    });
  } catch (error) {
    console.error("Failed to load syntax highlighting:", error);
  }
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

function renderPeers(states: Array<{ clientId: number; user?: unknown }>) {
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

languageSelect.addEventListener("change", () => {
  const value = languageSelect.value;
  if (!LANGUAGE_IDS.has(value)) return;
  storageSet(LANGUAGE_KEY, value);
  void applyLanguage(value as LanguageId);
});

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
    renderPeers(states);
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
      languageCompartment.of([]),
      syntaxHighlighting(highlightStyle),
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
void applyLanguage(savedLanguage());

if (provider.isSynced) activate();
