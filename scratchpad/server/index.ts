import { IncomingMessage, MessageType, Server } from "@hocuspocus/server";
import * as Y from "yjs";
import { promises as fs } from "node:fs";
import path from "node:path";
import process from "node:process";
import {
  DOCUMENT_NAME,
  MAX_DOCUMENT_BYTES,
  TEXT_FIELD,
} from "../shared/limits";

const dataDir = path.resolve(process.env.DATA_DIR ?? "/var/lib/scratchpad");
const statePath = path.join(dataDir, "current.yjs");
const textPath = path.join(dataDir, "current.txt");
const snapshotsDir = path.join(dataDir, "snapshots");
const loadOrigin = Symbol("scratchpad-load");

let tempCounter = 0;

async function atomicWrite(
  file: string,
  data: string | Uint8Array,
  mode = 0o600,
) {
  const tmp = `${file}.tmp-${process.pid}-${tempCounter++}`;
  const handle = await fs.open(tmp, "w", mode);
  try {
    await handle.writeFile(data);
    await handle.sync();
  } finally {
    await handle.close();
  }
  try {
    await fs.rename(tmp, file);
  } catch (error) {
    await fs.rm(tmp, { force: true });
    throw error;
  }
}

async function loadDocument(document: Y.Doc) {
  try {
    const state = await fs.readFile(statePath);
    if (state.byteLength > 0) {
      Y.applyUpdate(document, new Uint8Array(state), loadOrigin);
    }
    return;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  // Fallback for a text-only data directory (for example after a manual copy).
  try {
    const text = await fs.readFile(textPath, "utf8");
    if (text.length > 0) document.getText(TEXT_FIELD).insert(0, text);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }
}

let storeChain: Promise<void> = Promise.resolve();

function persistDocument(document: Y.Doc): Promise<void> {
  const state = Y.encodeStateAsUpdate(document);
  const text = document.getText(TEXT_FIELD).toString();

  const run = storeChain.then(async () => {
    await fs.mkdir(dataDir, { recursive: true });
    await atomicWrite(statePath, state);
    // Readable by the Caddy group so plain `curl` can serve the text file.
    await atomicWrite(textPath, text, 0o640);
  });
  storeChain = run.catch((error) => {
    console.error("Failed to persist scratchpad:", error);
  });
  return run;
}

function textBytes(document: Y.Doc) {
  return Buffer.byteLength(document.getText(TEXT_FIELD).toString(), "utf8");
}

/**
 * Rebuild the plain-text mirror from the Yjs state on startup so the curl
 * endpoint is correct even after an unclean shutdown, and make sure the file
 * exists (empty) before the first edit.
 */
async function prepareDataDir() {
  await fs.mkdir(snapshotsDir, { recursive: true });

  try {
    const state = await fs.readFile(statePath);
    const document = new Y.Doc();
    if (state.byteLength > 0) {
      Y.applyUpdate(document, new Uint8Array(state), loadOrigin);
    }
    const text = document.getText(TEXT_FIELD).toString();
    document.destroy();
    await atomicWrite(textPath, text, 0o640);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
    try {
      await fs.chmod(textPath, 0o640);
    } catch (textError) {
      if ((textError as NodeJS.ErrnoException).code !== "ENOENT") throw textError;
      await atomicWrite(textPath, "", 0o640);
    }
  }
}

/**
 * The Hocuspocus beforeHandleMessage hook receives the whole websocket
 * message. Extract the Yjs update from sync step 2 / update messages, and
 * return null for sync step 1, awareness and other control messages.
 */
function extractYjsUpdate(rawMessage: Uint8Array): Uint8Array | null {
  try {
    const message = new IncomingMessage(rawMessage);
    message.readVarString(); // document name / address
    const messageType = message.readVarUint();

    if (
      messageType !== MessageType.Sync &&
      messageType !== MessageType.SyncReply
    ) {
      return null;
    }

    const syncType = message.readVarUint();
    // 0 = sync step 1 (state vector), 1 = sync step 2, 2 = update
    if (syncType !== 1 && syncType !== 2) return null;
    return message.readVarUint8Array();
  } catch {
    return null;
  }
}

async function startServer() {
  await prepareDataDir();

  const server = new Server({
    name: "scratchpad",
    port: Number(process.env.PORT ?? 8091),
    address: process.env.HOST ?? "127.0.0.1",
    debounce: 2000,
    maxDebounce: 10000,
    quiet: true,
    stopOnSignals: true,
    websocketOptions: {
      // The semantic document check below is authoritative; this only bounds
      // how much a single client message can make the process buffer.
      maxPayload: 2 * 1024 * 1024,
    },

    async onConnect({ documentName }) {
      if (documentName !== DOCUMENT_NAME) {
        throw new Error("Unknown document");
      }
    },

    async onLoadDocument({ document }) {
      await loadDocument(document);
    },

    async onStoreDocument({ document }) {
      await persistDocument(document);
    },

    async beforeHandleMessage({ document, update, connection }) {
      const yjsUpdate = extractYjsUpdate(update);
      if (!yjsUpdate) return;

      const currentBytes = textBytes(document);

      // A Yjs update cannot add more UTF-8 text bytes than its own payload is
      // large, so this fast path is safe and avoids cloning the document for
      // every keystroke.
      if (currentBytes + yjsUpdate.byteLength <= MAX_DOCUMENT_BYTES) return;

      const candidate = new Y.Doc();
      try {
        Y.applyUpdate(candidate, Y.encodeStateAsUpdate(document));
        Y.applyUpdate(candidate, yjsUpdate);
        const nextBytes = textBytes(candidate);
        if (nextBytes > MAX_DOCUMENT_BYTES && nextBytes > currentBytes) {
          connection.sendStateless(
            JSON.stringify({ type: "document-full", limit: MAX_DOCUMENT_BYTES }),
          );
          throw new Error("Document size limit exceeded");
        }
      } finally {
        candidate.destroy();
      }
    },
  });

  await server.listen();
  console.log(`scratchpad collaboration server listening on ${server.URL}`);
}

async function restoreFromSnapshot(date: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("Usage: server.mjs --restore YYYY-MM-DD");
  }

  const source = path.join(snapshotsDir, `${date}.txt`);
  const text = await fs.readFile(source, "utf8");
  const bytes = Buffer.byteLength(text, "utf8");
  if (bytes > MAX_DOCUMENT_BYTES) {
    throw new Error(
      `Snapshot ${date} is ${bytes} bytes, above the ${MAX_DOCUMENT_BYTES} byte limit`,
    );
  }

  await fs.mkdir(snapshotsDir, { recursive: true });

  // Keep the text that is about to be replaced, outside the dated retention.
  try {
    const current = await fs.readFile(textPath, "utf8");
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    await atomicWrite(
      path.join(snapshotsDir, `pre-restore-${stamp}.txt`),
      current,
    );
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
  }

  const document = new Y.Doc();
  document.getText(TEXT_FIELD).insert(0, text);
  const state = Y.encodeStateAsUpdate(document);
  document.destroy();

  await atomicWrite(statePath, state);
  await atomicWrite(textPath, text, 0o640);
  console.log(`Restored scratchpad from snapshot ${date} (${bytes} bytes)`);
}

async function main() {
  if (process.argv[2] === "--restore") {
    await restoreFromSnapshot(process.argv[3] ?? "");
    return;
  }
  await startServer();
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
