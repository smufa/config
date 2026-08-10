/**
 * NixOS Rebuild Helper
 *
 * Adds the `nixos_rebuild` tool and the `/rebuild` command:
 *   - Build or deploy NixOS configurations from this flake
 *     (`nixos-rebuild <switch|boot|test|build|dry-build|dry-run> --flake .#<host>`)
 *   - Supports remote deployment via `--target-host` (e.g. `root@kista`)
 *   - Prompts the user for confirmation before running anything
 *
 * Requirements: `nix` / `nixos-rebuild` on PATH. On the tablet these are
 * provided by the host system (pi runs with user permissions, no jail).
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const ACTIONS = ["switch", "boot", "test", "build", "dry-build", "dry-run"] as const;
type Action = (typeof ACTIONS)[number];

// Fallback for command completion only; flake.nix is scanned at runtime.
const KNOWN_HOSTS = ["tablet", "kista", "l14", "bc250"];

// ---------------------------------------------------------------------------
// Shell helpers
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

// ---------------------------------------------------------------------------
// Flake helpers
// ---------------------------------------------------------------------------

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

/** Extract nixosConfigurations host names from the flake (attrset or dotted form). */
function listHosts(flakeDir: string): string[] {
  try {
    const src = readFileSync(join(flakeDir, "flake.nix"), "utf8");
    const names: string[] = [];
    // Attrset form: nixosConfigurations = { tablet = mkSystem "tablet"; ... };
    const block = src.match(/nixosConfigurations\s*=\s*\{([\s\S]*?)\n\s*\};/);
    if (block) {
      for (const m of block[1].matchAll(/([A-Za-z0-9_-]+)\s*=\s*mkSystem/g)) {
        names.push(m[1]);
      }
    }
    // Dotted form: nixosConfigurations.tablet = ...
    for (const m of src.matchAll(/nixosConfigurations\.([A-Za-z0-9_-]+)/g)) {
      names.push(m[1]);
    }
    return [...new Set(names)];
  } catch {
    return [];
  }
}

/**
 * Try to detect the local hostname (e.g. 'tablet'). Sandboxed environments
 * may report a different hostname, so callers can always pass one explicitly.
 */
function detectHost(): string | undefined {
  for (const p of ["/etc/hostname", "/proc/sys/kernel/hostname"]) {
    try {
      const h = readFileSync(p, "utf8").trim();
      if (h) return h;
    } catch {
      /* ignore */
    }
  }
  try {
    const r = spawnSync("/bin/sh", ["-c", "command -v hostname >/dev/null 2>&1 && hostname"], { encoding: "utf8" });
    if (r.status === 0 && r.stdout?.trim()) return r.stdout.trim();
  } catch {
    /* ignore */
  }
  return undefined;
}

function buildCommand(params: {
  action: Action;
  host: string;
  flakeDir: string;
  targetHost?: string;
  extraArgs?: string;
  sudo?: boolean;
}): string {
  const parts = ["nixos-rebuild", params.action, "--flake", `${params.flakeDir}#${params.host}`];
  if (params.targetHost) parts.push("--target-host", params.targetHost);
  if (params.extraArgs?.trim()) parts.push(...params.extraArgs.trim().split(/\s+/));
  const cmd = parts.join(" ");
  return params.sudo ? `sudo ${cmd}` : cmd;
}

function summarizeOutput(output: string, max = 4000): string {
  const t = output.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}\n… (truncated, ${t.length - max} more chars)`;
}

// ---------------------------------------------------------------------------
// Extension
// ---------------------------------------------------------------------------

export default function (pi: ExtensionAPI) {
  pi.registerTool({
    name: "nixos_rebuild",
    label: "NixOS Rebuild",
    description:
      "Build or deploy a NixOS configuration from this flake with nixos-rebuild. " +
      "Targets the flake's nixosConfigurations.<host> attr (hosts in this repo: tablet, kista, l14, bc250). " +
      "The tool prompts the user for confirmation before running. " +
      "Actions: switch (default), boot, test, build, dry-build, dry-run. " +
      "switch/boot/test activate the local system and need root — pass sudo: true " +
      "(requires passwordless sudo) or use targetHost for remote deployment. " +
      "Use targetHost (e.g. 'root@kista') to deploy remotely over SSH. " +
      "Fails with a clear message when nix is not available in the environment.",
    promptSnippet: "Build or deploy NixOS configurations from the flake (nixos_rebuild)",
    parameters: Type.Object({
      host: Type.String({
        description: "Host attr name in the flake, e.g. 'tablet', 'kista', 'l14' or 'bc250'",
      }),
      action: Type.Optional(
        StringEnum(ACTIONS, { description: "nixos-rebuild action (default: switch)" }),
      ),
      targetHost: Type.Optional(
        Type.String({
          description: "Remote target for --target-host, e.g. 'root@kista' (deploy over SSH)",
        }),
      ),
      flakeDir: Type.Optional(
        Type.String({ description: "Path to the flake directory (default: auto-detect from cwd)" }),
      ),
      extraArgs: Type.Optional(
        Type.String({ description: "Extra nixos-rebuild args as a space-separated string" }),
      ),
      sudo: Type.Optional(
        Type.Boolean({
          description: "Prefix the command with sudo (needed for switch/boot/test; requires passwordless sudo)",
        }),
      ),
      confirm: Type.Optional(
        Type.Boolean({
          description: "Set true to run without an interactive prompt (headless/RPC mode)",
        }),
      ),
    }),
    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      const action: Action = (params.action ?? "switch") as Action;
      if (!ACTIONS.includes(action)) {
        throw new Error(`Invalid action "${params.action}". Valid actions: ${ACTIONS.join(", ")}`);
      }

      // Resolve the flake directory.
      let flakeDir: string;
      if (params.flakeDir) {
        flakeDir = resolve(ctx.cwd, params.flakeDir);
        if (!existsSync(join(flakeDir, "flake.nix"))) {
          throw new Error(`No flake.nix found at ${flakeDir}`);
        }
      } else {
        const root = findFlakeRoot(ctx.cwd);
        if (!root) {
          throw new Error(
            "Could not find a flake.nix in this directory tree. Pass flakeDir explicitly.",
          );
        }
        flakeDir = root;
      }

      if (!(await hasNix())) {
        throw new Error(
          "nix/nixos-rebuild is not available on PATH. Install nix (and nixos-rebuild on NixOS) " +
            "or adjust the PATH/environment pi runs with.",
        );
      }

      const cmd = buildCommand({
        action,
        host: params.host,
        flakeDir,
        targetHost: params.targetHost,
        extraArgs: params.extraArgs,
        sudo: params.sudo,
      });

      // Confirmation.
      if (ctx.hasUI) {
        const ok = await ctx.ui.confirm(
          "Run nixos-rebuild?",
          `Command: ${cmd}\n\n⚠ switch/boot/test modify the target system.`,
        );
        if (!ok) {
          return {
            content: [{ type: "text", text: "Cancelled by user." }],
            details: { cancelled: true, command: cmd },
          };
        }
      } else if (!params.confirm) {
        throw new Error(`Refusing to run in non-interactive mode. Pass confirm: true to allow:\n  ${cmd}`);
      }

      onUpdate?.({ content: [{ type: "text", text: `$ ${cmd}\n` }] });
      const { exitCode, output } = await run(cmd, flakeDir, {
        signal,
        timeoutMs: 60 * 60 * 1000,
        onData: (chunk) => onUpdate?.({ content: [{ type: "text", text: chunk }] }),
      });

      if (exitCode !== 0) {
        throw new Error(`nixos-rebuild exited with code ${exitCode}:\n${summarizeOutput(output)}`);
      }

      const summary = output.trim()
        ? summarizeOutput(output, 8000)
        : `nixos-rebuild ${action} finished (exit 0) for #${params.host}`;
      return {
        content: [{ type: "text", text: summary }],
        details: { exitCode, command: cmd, action, host: params.host, flakeDir },
      };
    },
  });

  pi.registerCommand("rebuild", {
    description: "Run nixos-rebuild for a host. Usage: /rebuild [action] [host] (default action: switch)",
    getArgumentCompletions: (prefix) => {
      const root = findFlakeRoot(process.cwd());
      const hosts = root ? listHosts(root) : KNOWN_HOSTS;
      const items = [
        ...ACTIONS.map((a) => ({ value: a, label: a })),
        ...hosts.map((h) => ({ value: h, label: h })),
      ];
      const filtered = items.filter((i) => i.value.startsWith(prefix));
      return filtered.length > 0 ? filtered : null;
    },
    handler: async (args, ctx) => {
      const parts = (args ?? "").trim().split(/\s+/).filter(Boolean);
      const actionArg = parts.find((p): p is Action => ACTIONS.includes(p as Action)) as Action | undefined;
      const host = parts.find((p) => !ACTIONS.includes(p as Action)) ?? detectHost();
      const action = actionArg ?? "switch";

      const flakeDir = findFlakeRoot(ctx.cwd);
      if (!flakeDir) {
        ctx.ui.notify("/rebuild: no flake.nix found in this directory tree", "error");
        return;
      }
      if (!host || host === "jail") {
        ctx.ui.notify(`/rebuild: cannot detect the local hostname. Pass one: ${listHosts(flakeDir).join(", ")}`, "error");
        return;
      }
      if (!(await hasNix())) {
        ctx.ui.notify("/rebuild: nix is not available on PATH", "error");
        return;
      }

      const cmd = buildCommand({ action, host, flakeDir });
      const ok = await ctx.ui.confirm("Run nixos-rebuild?", `Command: ${cmd}`);
      if (!ok) {
        ctx.ui.notify("Cancelled", "info");
        return;
      }

      const { exitCode, output } = await run(cmd, flakeDir, { timeoutMs: 60 * 60 * 1000 });
      if (exitCode !== 0) {
        ctx.ui.notify(`/rebuild failed (exit ${exitCode})`, "error");
        console.error(output);
        return;
      }
      ctx.ui.notify(`/rebuild ${action} ${host} OK`, "success");
    },
  });
}
