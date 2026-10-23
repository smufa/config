/**
 * Shared helpers for the nix extensions in this repo.
 *
 * Not an extension itself: pi only loads `.ts` files directly in
 * `.pi/extensions/` and subdirectories that contain an `index.ts`/`index.js`.
 */

import { spawn, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";

export interface RunResult {
  exitCode: number;
  /** stdout and stderr interleaved, in arrival order — for humans. */
  output: string;
  /** stdout only — for parsing. */
  stdout: string;
  /** stderr only. */
  stderr: string;
}

/**
 * Env for nix invocations: force the nix-daemon and enable the flake /
 * experimental commands (matters in environments that hide the client config).
 */
export function nixEnv(): NodeJS.ProcessEnv {
  const env = { ...process.env };
  if (!env.NIX_REMOTE) env.NIX_REMOTE = "daemon";
  if (!env.NIX_CONFIG?.includes("experimental-features")) {
    env.NIX_CONFIG = [env.NIX_CONFIG, "experimental-features = nix-command flakes"]
      .filter(Boolean)
      .join("\n");
  }
  return env;
}

/** Run a shell command, streaming output through `onData`. */
export function run(
  cmd: string,
  cwd: string,
  opts: { signal?: AbortSignal; timeoutMs?: number; onData?: (chunk: string) => void } = {},
): Promise<RunResult> {
  return new Promise((resolveRun, rejectRun) => {
    const child = spawn("/bin/sh", ["-c", cmd], {
      cwd,
      env: nixEnv(),
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    let stdout = "";
    let stderr = "";
    let settled = false;
    const onChunk = (data: Buffer, stream: "stdout" | "stderr") => {
      const s = data.toString();
      output += s;
      if (stream === "stdout") stdout += s;
      else stderr += s;
      opts.onData?.(s);
    };
    child.stdout.on("data", (data: Buffer) => onChunk(data, "stdout"));
    child.stderr.on("data", (data: Buffer) => onChunk(data, "stderr"));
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
      resolveRun({ exitCode: code ?? 1, output, stdout, stderr });
    });
    function cleanup() {
      if (timer) clearTimeout(timer);
      opts.signal?.removeEventListener("abort", onAbort);
    }
  });
}

const commandCache = new Map<string, boolean>();

/** Does `cmd` exist on PATH? Cached for the process lifetime. */
export function commandExists(cmd: string): boolean {
  const cached = commandCache.get(cmd);
  if (cached !== undefined) return cached;
  const r = spawnSync("/bin/sh", ["-c", `command -v ${shq(cmd)} >/dev/null 2>&1`], { stdio: "ignore" });
  const found = r.status === 0;
  commandCache.set(cmd, found);
  return found;
}

export async function hasNix(): Promise<boolean> {
  return commandExists("nix");
}

/** Single-quote a string for /bin/sh. */
export function shq(s: string): string {
  return `'${s.replace(/'/g, `'\\''`)}'`;
}

/** Walk up from `start` until a directory containing flake.nix is found. */
export function findFlakeRoot(start: string): string | null {
  let dir = start;
  for (;;) {
    if (existsSync(join(dir, "flake.nix"))) return dir;
    const parent = dirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

export function summarize(output: string, max = 4000): string {
  const t = output.trim();
  if (t.length <= max) return t;
  return `${t.slice(0, max)}\n… (truncated, ${t.length - max} more chars)`;
}

/** Hostname of the machine pi runs on (e.g. "tablet"). */
export function detectHost(): string | undefined {
  for (const p of ["/etc/hostname", "/proc/sys/kernel/hostname"]) {
    try {
      const h = readFileSync(p, "utf8").trim();
      if (h) return h;
    } catch {
      /* ignore */
    }
  }
  return undefined;
}

/**
 * Read the attribute names of a flake output (`.#nixosConfigurations`,
 * `.#homeConfigurations`, ...) from the flake itself instead of hardcoding the
 * host list in the tool descriptions.
 */
export async function flakeAttrs(
  flakeDir: string,
  output: "nixosConfigurations" | "homeConfigurations",
): Promise<string[]> {
  const r = await run(`nix eval --json .#${output} --apply builtins.attrNames`, flakeDir, {
    timeoutMs: 60_000,
  });
  if (r.exitCode !== 0) return [];
  try {
    const parsed: unknown = JSON.parse(r.stdout.trim());
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === "string") : [];
  } catch {
    return [];
  }
}

/**
 * Files that differ from HEAD plus untracked files, as repo-relative paths.
 * Empty when git is unavailable or the directory is not a git repo.
 */
export async function changedFiles(flakeDir: string): Promise<string[]> {
  const r = await run("git status --porcelain --no-renames --untracked-files=all", flakeDir, {
    timeoutMs: 30_000,
  });
  if (r.exitCode !== 0) return [];
  return r.stdout
    .split("\n")
    .map((line) => line.slice(3).trim())
    .filter(Boolean);
}

/**
 * Prefix a command with the available privilege escalation helper.
 *
 * `run0` (systemd) is preferred: it authenticates through polkit, so the user
 * gets the desktop/session password prompt instead of a terminal prompt we
 * cannot service from a tool call. `sudo` is the fallback.
 */
export function escalate(cmd: string): { cmd: string; via: "run0" | "sudo" | "none" } {
  if (commandExists("run0")) return { cmd: `run0 --pipe ${cmd}`, via: "run0" };
  if (commandExists("sudo")) return { cmd: `sudo -n ${cmd}`, via: "sudo" };
  return { cmd, via: "none" };
}

/** Path relative to the flake root, for readable messages. */
export function rel(flakeDir: string, absPath: string): string {
  return relative(flakeDir, absPath) || ".";
}
