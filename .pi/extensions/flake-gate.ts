/**
 * Flake validation gate
 *
 * - Blocks `edit`/`write` tool calls on files inside a flake when the file
 *   does not pass `nix fmt --check` (fast, per-file).
 * - Full validation is available on demand via the `flake_check` tool and the
 *   `/flake-check` command: `nix fmt --check .` + `nix flake check`, plus an
 *   optional host toplevel build to prove a configuration evaluates/builds.
 * - When nix is unavailable, the gate stays inactive and reports it once
 *   instead of blocking edits.
 *
 * Requirements: `nix` on PATH and a `formatter` output in flake.nix.
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { isEditToolResult, isToolCallEventType, isWriteToolResult } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

// ---------------------------------------------------------------------------
// Shell helpers (kept local so each extension file stays self-contained)
// ---------------------------------------------------------------------------

interface RunResult {
  exitCode: number;
  output: string;
}

/**
 * Env for nix invocations: force the nix-daemon and enable the flake/
 * experimental commands (matters in sandboxed environments that hide the
 * client config, e.g. /etc/nix or HOME caches).
 */
function nixEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (!env.NIX_REMOTE) env.NIX_REMOTE = "daemon";
  if (!env.NIX_CONFIG?.includes("experimental-features")) {
    env.NIX_CONFIG = [env.NIX_CONFIG, "experimental-features = nix-command flakes"]
      .filter(Boolean)
      .join("\n");
  }
  return env;
}

function run(
  cmd: string,
  cwd: string,
  opts: { signal?: AbortSignal; timeoutMs?: number; onData?: (chunk: string) => void } = {},
): Promise<RunResult> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn("/bin/sh", ["-c", cmd], { cwd, env: nixEnv(), stdio: ["ignore", "pipe", "pipe"] });
    let output = "";
    let settled = false;
    const onChunk = (data: Buffer) => {
      const s = data.toString();
      output += s;
      opts.onData?.(s);
    };
    child.stdout.on("data", onChunk);
    child.stderr.on("data", onChunk);
    const onAbort = () => child.kill("SIGKILL");
    if (opts.signal) {
      if (opts.signal.aborted) child.kill("SIGKILL");
      else opts.signal.addEventListener("abort", onAbort, { once: true });
    }
    const timer = opts.timeoutMs ? setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs) : undefined;
    child.on("error", (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      rejectRun(err);
    });
    child.on("close", (code) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolveRun({ exitCode: code ?? 1, output });
    });
    function cleanup() {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    }
  });
}

function commandExists(cmd: string): boolean {
  const r = spawnSync("/bin/sh", ["-c", `command -v "${cmd}"`], { stdio: "ignore" });
  return r.status === 0;
}

let nixAvailable: boolean | null = null;
async function hasNix(): Promise<boolean> {
  if (nixAvailable === null) nixAvailable = commandExists("nix");
  return nixAvailable;
}

/** Walk up from `start` until a directory containing flake.nix is found. */
function findFlakeRoot(start: string): string | null {
  let dir = start;
  for (;;) {
    if (existsSync(join(dir, "flake.nix"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

function summarizeOutput(output: string, max = 4000): string {
  const t = output.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}\n… (truncated, ${t.length - max} more chars)`;
}

/** Single-quote a string for /bin/sh. */
function shq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

// ---------------------------------------------------------------------------
// Extension
// ---------------------------------------------------------------------------

export default function (pi: ExtensionAPI) {
  let gateWarned = false;
  const lastFmtOkAt = new Map<string, number>(); // per-file: skip re-check shortly after a passing check

  // ---- Gate: block edits/writes on files that fail `nix fmt --check` ----
  pi.on("tool_call", async (event, ctx) => {
    if (!isToolCallEventType("edit", event) && !isToolCallEventType("write", event)) return;

    const absPath = resolve(ctx.cwd, event.input.path);
    const flakeRoot = findFlakeRoot(dirname(absPath));
    if (!flakeRoot) return; // not inside a flake → nothing to gate

    // A write may be creating a brand-new file — nothing to format-check yet.
    if (!existsSync(absPath)) return;

    if (!(await hasNix())) {
      if (!gateWarned) {
        gateWarned = true;
        ctx.ui.notify(
          "flake-gate: nix is not available on PATH — edit gate inactive (install nix or adjust the environment)",
          "info",
        );
      }
      return;
    }

    // Skip if this file passed a fmt check within the last 15s.
    const lastOk = lastFmtOkAt.get(absPath) ?? 0;
    if (Date.now() - lastOk < 15_000) return;

    // nix 2.34's `nix fmt` has no --check flag; forward it to the formatter.
    const { exitCode, output } = await run(`nix fmt -- --check ${shq(relative(flakeRoot, absPath))}`, flakeRoot, {
      signal: ctx.signal,
      timeoutMs: 300_000, // first run may need to build the formatter
    });

    if (exitCode !== 0) {
      // Don't gate when the flake has no formatter configured (or nix fmt
      // itself is unusable) — warn once instead of blocking every edit.
      if (/no formatter|does not have a formatter|formatter.*not defined|unrecognised|invalid argument/i.test(output)) {
        if (!gateWarned) {
          gateWarned = true;
          ctx.ui.notify(
            "flake-gate: 'nix fmt --check' is unavailable (formatter not configured in flake.nix?) — gate inactive",
            "warning",
          );
        }
        return;
      }
      return {
        block: true,
        reason:
          `flake-gate: 'nix fmt --check' failed for ${relative(flakeRoot, absPath)} in the flake at ${flakeRoot}.\n\n` +
          `${summarizeOutput(output, 2000)}\n\n` +
          `Fix the formatting (run 'nix fmt' or use the flake_check tool) before editing.`,
      };
    }

    lastFmtOkAt.set(absPath, Date.now());
  });

  // ---- flake_check tool: full on-demand validation ----
  pi.registerTool({
    name: "flake_check",
    label: "Flake Check",
    description:
      "Validate the NixOS flake: runs 'nix fmt -- --check .' (formatting) and 'nix flake check' (evaluation). " +
      "With scope='host' and a host name it additionally builds that host's system toplevel to prove the " +
      "configuration builds. Use after editing flake files, before declaring work done.",
    promptSnippet: "Validate the flake with nix fmt and nix flake check",
    parameters: Type.Object({
      scope: Type.Optional(
        StringEnum(["all", "host"], {
          description: "'all' (default) runs fmt + flake check; 'host' also builds the host toplevel",
        }),
      ),
      host: Type.Optional(
        Type.String({ description: "Host attr name to build when scope='host', e.g. 'tablet'" }),
      ),
      checkFmt: Type.Optional(Type.Boolean({ description: "Run 'nix fmt --check .' first (default: true)" })),
    }),
    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      const flakeRoot = findFlakeRoot(ctx.cwd);
      if (!flakeRoot) throw new Error("flake_check: no flake.nix found in this directory tree");
      if (!(await hasNix())) {
        throw new Error(
          "flake_check: nix is not available on PATH. Install nix or adjust the environment pi runs with.",
        );
      }

      const commands: string[] = [];
      const outputs: string[] = [];
      const results: Array<{ label: string; exitCode: number }> = [];

      const runStep = async (label: string, cmd: string) => {
        commands.push(cmd);
        onUpdate?.({ content: [{ type: "text", text: `▶ ${label}: ${cmd}\n` }] });
        const r = await run(cmd, flakeRoot, {
          signal,
          timeoutMs: 3600_000,
          onData: (chunk) => onUpdate?.({ content: [{ type: "text", text: chunk }] }),
        });
        outputs.push(`=== ${label} (exit ${r.exitCode}) ===\n${r.output.trim()}`);
        results.push({ label, exitCode: r.exitCode });
      };

      if (params.checkFmt !== false) {
        await runStep("nix fmt --check", "nix fmt -- --check .");
      }
      await runStep("nix flake check", "nix flake check");

      if (params.scope === "host" && params.host) {
        await runStep(
          `build #${params.host}`,
          `nix build --no-link --print-out-paths .#nixosConfigurations.${params.host}.config.system.build.toplevel`,
        );
      }

      const failed = results.filter((r) => r.exitCode !== 0);
      const text = outputs.join("\n\n") || "(no output)";
      if (failed.length) {
        throw new Error(`flake_check FAILED (${failed.map((f) => f.label).join(", ")}):\n${summarizeOutput(text, 6000)}`);
      }

      return {
        content: [
          {
            type: "text",
            text: `flake_check passed: ${results.map((r) => r.label).join(", ")}.\n${summarizeOutput(text, 2000)}`,
          },
        ],
        details: { results, commands },
      };
    },
  });

  // ---- /flake-check command: user-invoked validation ----
  pi.registerCommand("flake-check", {
    description: "Validate the flake: nix fmt -- --check . + nix flake check",
    handler: async (_args, ctx) => {
      const flakeRoot = findFlakeRoot(ctx.cwd);
      if (!flakeRoot) {
        ctx.ui.notify("/flake-check: no flake.nix found in this directory tree", "error");
        return;
      }
      if (!(await hasNix())) {
        ctx.ui.notify("/flake-check: nix is not available on PATH", "error");
        return;
      }

      ctx.ui.notify("flake-check: running nix fmt -- --check . && nix flake check…", "info");
      for (const cmd of ["nix fmt -- --check .", "nix flake check"]) {
        const { exitCode, output } = await run(cmd, flakeRoot, { timeoutMs: 3600_000 });
        if (exitCode !== 0) {
          console.error(output);
          ctx.ui.notify(`flake-check: FAILED (${cmd})`, "error");
          return;
        }
      }
      ctx.ui.notify("flake-check: all checks passed", "success");
    },
  });

  // ---- Reminder after turns that edited flake files ----
  const editedNixPaths = new Set<string>();
  pi.on("tool_result", (event) => {
    if (isEditToolResult(event) || isWriteToolResult(event)) {
      if (event.input.path.endsWith(".nix")) editedNixPaths.add(event.input.path);
    }
  });

  pi.on("agent_end", async (_event, ctx) => {
    if (editedNixPaths.size === 0) return;
    const count = editedNixPaths.size;
    editedNixPaths.clear();
    if (!(await hasNix())) return;
    ctx.ui.notify(
      `flake-gate: edited ${count} .nix file(s) — run the flake_check tool or /flake-check to validate`,
      "info",
    );
  });
}
