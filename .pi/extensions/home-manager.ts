/**
 * Home Manager Helper
 *
 * Adds the `home_manager` tool and the `/home-switch` command:
 *   - Build or apply the home-manager configuration
 *     (`home-manager <switch|build|dry-build> --flake .#<user>`)
 *   - Runs unprivileged — no root needed for user-config changes
 *   - Prompts for confirmation before switching
 *
 * Requirements: the `home-manager` CLI on PATH (install once with
 * `nix profile install github:nix-community/home-manager/release-26.05`).
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const ACTIONS = ["switch", "build", "dry-build"] as const;
type Action = (typeof ACTIONS)[number];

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

let homeManagerAvailable: boolean | null = null;
async function hasHomeManager(): Promise<boolean> {
  if (homeManagerAvailable === null) homeManagerAvailable = commandExists("home-manager");
  return homeManagerAvailable;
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

/** Try to detect the local hostname (e.g. 'tablet'). */
function detectHost(): string | undefined {
  for (const p of ["/etc/hostname", "/proc/sys/kernel/hostname"]) {
    try {
      const h = require("node:fs").readFileSync(p, "utf8").trim();
      if (h) return h;
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

/** Pick the home config for this machine: headless hosts get enei-headless. */
function detectHomeConfig(): string {
  const host = detectHost();
  return host === "bc250" ? "enei-headless" : "enei-gui";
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
    name: "home_manager",
    label: "Home Manager",
    description:
      "Build or apply the home-manager configuration with `home-manager --flake .#<user>`. " +
      "Runs unprivileged (no root needed). The tool prompts the user for confirmation before switching. " +
      "Actions: switch (default), build, dry-build. " +
      "User defaults to 'enei-gui' on desktop hosts and 'enei-headless' on servers (bc250), " +
      "override with the user param. Fails with a clear message when the home-manager CLI is not installed.",
    promptSnippet: "Build or apply the home-manager configuration (home_manager)",
    parameters: Type.Object({
      user: Type.Optional(
        Type.String({ description: "homeConfigurations attr name (default: 'enei-gui' / 'enei-headless' by host)" }),
      ),
      action: Type.Optional(
        StringEnum(ACTIONS, { description: "home-manager action (default: switch)" }),
      ),
      flakeDir: Type.Optional(
        Type.String({ description: "Path to the flake directory (default: auto-detect from cwd)" }),
      ),
      extraArgs: Type.Optional(
        Type.String({ description: "Extra home-manager args as a space-separated string" }),
      ),
      confirm: Type.Optional(
        Type.Boolean({
          description: "Set true to run without an interactive prompt (headless/RPC mode)",
        }),
      ),
    }),
    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      const user = params.user ?? detectHomeConfig();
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

      if (!(await hasHomeManager())) {
        throw new Error(
          "The 'home-manager' CLI is not on PATH. Install it once with:\n" +
            "  nix profile install github:nix-community/home-manager/release-26.05\n" +
            "(or match the flake's home-manager input version).",
        );
      }

      const parts = ["home-manager", action, "--flake", `${flakeDir}#${user}`];
      if (params.extraArgs?.trim()) parts.push(...params.extraArgs.trim().split(/\s+/));
      const cmd = parts.join(" ");

      // Confirmation.
      if (ctx.hasUI) {
        const ok = await ctx.ui.confirm(
          "Run home-manager?",
          `Command: ${cmd}\n\n⚠ switch applies changes to the user profile (~/.config, packages, …).`,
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
        timeoutMs: 30 * 60 * 1000,
        onData: (chunk) => onUpdate?.({ content: [{ type: "text", text: chunk }] }),
      });

      if (exitCode !== 0) {
        throw new Error(`home-manager exited with code ${exitCode}:\n${summarizeOutput(output)}`);
      }

      const summary = output.trim()
        ? summarizeOutput(output, 8000)
        : `home-manager ${action} finished (exit 0) for #${user}`;
      return {
        content: [{ type: "text", text: summary }],
        details: { exitCode, command: cmd, action, user, flakeDir },
      };
    },
  });

  pi.registerCommand("home-switch", {
    description: "Apply the home-manager config. Usage: /home-switch [enei-gui|enei-headless] (default: detected by host)",
    handler: async (args, ctx) => {
      const user = args?.trim() || detectHomeConfig();
      const flakeDir = findFlakeRoot(ctx.cwd);
      if (!flakeDir) {
        ctx.ui.notify("/home-switch: no flake.nix found in this directory tree", "error");
        return;
      }
      if (!(await hasHomeManager())) {
        ctx.ui.notify(
          "/home-switch: the home-manager CLI is not installed. Run: nix profile install github:nix-community/home-manager/release-26.05",
          "error",
        );
        return;
      }

      const cmd = `home-manager switch --flake ${flakeDir}#${user}`;
      const ok = await ctx.ui.confirm("Run home-manager switch?", `Command: ${cmd}`);
      if (!ok) {
        ctx.ui.notify("Cancelled", "info");
        return;
      }

      const { exitCode, output } = await run(cmd, flakeDir, { timeoutMs: 30 * 60 * 1000 });
      if (exitCode !== 0) {
        ctx.ui.notify(`/home-switch failed (exit ${exitCode})`, "error");
        console.error(output);
        return;
      }
      ctx.ui.notify(`/home-switch ${user} OK`, "success");
    },
  });
}
