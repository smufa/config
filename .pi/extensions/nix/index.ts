/**
 * nix — validation and deployment tools for this flake.
 *
 * Two tools, both scoped to the flake discovered from the working directory:
 *
 *   nix_check   — targeted validation. `nix fmt` on the files that changed,
 *                 then evaluate (and optionally build) only the affected
 *                 components instead of the whole flake.
 *   nix_rebuild — build/activate a system or home-manager configuration
 *                 (`nixos-rebuild` / `home-manager`), with a TUI confirmation
 *                 before anything runs and root escalation through `run0`.
 *
 * Plus `nixfmt` on every .nix file the agent edits, so the tree stays formatted
 * without a blocking gate. Commands: /check and /switch.
 *
 * Requirements: `nix` on PATH (and `nixos-rebuild` / `home-manager` for
 * nix_rebuild), `formatter` output in flake.nix for `nix fmt`.
 */

import { existsSync, readFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { StringEnum } from "@earendil-works/pi-ai";
import { Type } from "typebox";
import { isEditToolResult, isWriteToolResult } from "@earendil-works/pi-coding-agent";
import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import {
  changedFiles,
  commandExists,
  detectHost,
  escalate,
  findFlakeRoot,
  flakeAttrs,
  hasNix,
  rel,
  run,
  shq,
  summarize,
} from "./lib.ts";

const SYSTEM_ACTIONS = ["switch", "boot", "test", "build", "dry-build", "dry-run"] as const;
const HOME_ACTIONS = ["switch", "build"] as const;
type SystemAction = (typeof SYSTEM_ACTIONS)[number];
type HomeAction = (typeof HOME_ACTIONS)[number];

interface Plan {
  hosts: string[];
  homes: string[];
}

/** How many `nix eval` processes run at once. */
const EVAL_JOBS = 4;

/** Map over `items` with at most `limit` concurrent tasks, keeping input order. */
async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      out[i] = await fn(items[i]);
    }
  });
  await Promise.all(workers);
  return out;
}

/** Map changed repository paths onto the components they can affect. */
function planFromChanges(changed: string[], hosts: string[], homes: string[]): Plan {
  const plan: Plan = { hosts: [], homes: [] };
  const addHosts = (xs: string[]) => xs.forEach((h) => !plan.hosts.includes(h) && plan.hosts.push(h));
  const addHomes = (xs: string[]) => xs.forEach((u) => !plan.homes.includes(u) && plan.homes.push(u));

  for (const file of changed) {
    if (file === "flake.nix" || file === "flake.lock") {
      addHosts(hosts);
      addHomes(homes);
    } else if (file.startsWith("modules/")) {
      addHosts(hosts);
    } else if (file.startsWith("nodes/")) {
      const host = file.split("/")[1];
      if (hosts.includes(host)) addHosts([host]);
    } else if (file.startsWith("home/")) {
      addHomes(homes);
    } else if (file.endsWith(".nix")) {
      // Shared helper at the repo root: assume it is imported by hosts.
      addHosts(hosts);
    }
  }
  return plan;
}

/** Nix files worth formatting for the given scope. */
async function fmtTargets(root: string, scope: string, changed: string[]): Promise<string[]> {
  if (scope !== "all") return changed.filter((f) => f.endsWith(".nix") && existsSync(resolve(root, f)));
  const r = await run("git ls-files '*.nix'", root, { timeoutMs: 30_000 });
  if (r.exitCode !== 0) return changed.filter((f) => f.endsWith(".nix"));
  return r.stdout.split("\n").map((l) => l.trim()).filter(Boolean);
}

/** Which home profile belongs to this machine: hosts with a GUI get *-gui. */
async function defaultHomeConfig(root: string, host: string | undefined, homes: string[]): Promise<string | undefined> {
  if (homes.length === 1) return homes[0];
  if (!host) return undefined;
  const r = await run(`nix eval --json .#nixosConfigurations.${shq(host)}.config.services.xserver.enable`, root, {
    timeoutMs: 120_000,
  });
  if (r.exitCode !== 0) return undefined;
  const desktop = r.output.trim() === "true";
  const wanted = desktop ? /-gui$/ : /-headless$/;
  return homes.find((u) => wanted.test(u)) ?? homes.find((u) => (desktop ? /gui/ : /headless/).test(u));
}

/** Confirm an action in the TUI; requires `confirm: true` when there is no UI. */
async function confirmOrThrow(
  ctx: ExtensionContext & { hasUI: boolean },
  title: string,
  message: string,
  confirm: boolean | undefined,
): Promise<void> {
  if (ctx.hasUI) {
    if (await ctx.ui.confirm(title, message)) return;
    throw new Error("Cancelled by user.");
  }
  if (confirm) return;
  throw new Error(`Refusing to run without confirmation in a non-interactive session. Pass confirm: true.\n\n${message}`);
}

export default function (pi: ExtensionAPI) {
  // ---------------------------------------------------------------- nix_check
  pi.registerTool({
    name: "nix_check",
    label: "Nix Check",
    description:
      "Validate this flake without checking everything: formats/format-checks only the .nix files that changed and " +
      "then evaluates only the affected components (per host: nixosConfigurations.<host>.toplevel; per home profile: " +
      "homeConfigurations.<user>.activationPackage). " +
      "scope='auto' (default) derives the components from `git status`; 'all' covers every host and home profile; " +
      "'host' and 'home' take the host/user param. Evaluation catches option/type errors and instantiates the " +
      "affected targets in parallel (~15 s for one host, ~20 s for all four, vs ~35 s for `nix flake check`); " +
      "set build=true to also build the targets (real derivations — slow, and prompted in the TUI). " +
      "Use this after editing any .nix file, instead of a full `nix flake check`.",
    promptSnippet: "Validate only the changed flake components (nix_check)",
    annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true },
    parameters: Type.Object({
      scope: Type.Optional(
        StringEnum(["auto", "all", "host", "home"], {
          description: "'auto' (changed components, default), 'all', 'host' or 'home'",
        }),
      ),
      host: Type.Optional(Type.String({ description: "Host attr to check when scope='host', e.g. 'tablet'" })),
      user: Type.Optional(Type.String({ description: "homeConfigurations attr to check when scope='home'" })),
      build: Type.Optional(
        Type.Boolean({
          description: "Also build the affected targets (slow; asks for confirmation in the TUI)",
        }),
      ),
      confirm: Type.Optional(
        Type.Boolean({ description: "Skip the build confirmation (required in non-interactive sessions)" }),
      ),
    }),
    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      const root = findFlakeRoot(ctx.cwd);
      if (!root) throw new Error("nix_check: no flake.nix found in this directory tree.");
      if (!(await hasNix())) throw new Error("nix_check: `nix` is not available on PATH.");

      const [hosts, homes] = await Promise.all([
        flakeAttrs(root, "nixosConfigurations"),
        flakeAttrs(root, "homeConfigurations"),
      ]);
      const scope = params.scope ?? "auto";
      const changed = await changedFiles(root);

      let plan: Plan;
      if (scope === "auto") {
        plan = planFromChanges(changed, hosts, homes);
      } else if (scope === "all") {
        plan = { hosts, homes };
      } else if (scope === "host") {
        if (!params.host) throw new Error(`nix_check: scope='host' needs a host. Known hosts: ${hosts.join(", ")}`);
        if (!hosts.includes(params.host)) {
          throw new Error(`nix_check: unknown host '${params.host}'. Known hosts: ${hosts.join(", ")}`);
        }
        plan = { hosts: [params.host], homes: [] };
      } else {
        const user = params.user;
        if (!user) throw new Error(`nix_check: scope='home' needs a user. Known home profiles: ${homes.join(", ")}`);
        if (!homes.includes(user)) {
          throw new Error(`nix_check: unknown home profile '${user}'. Known: ${homes.join(", ")}`);
        }
        plan = { hosts: [], homes: [user] };
      }

      const results: Array<{ label: string; exitCode: number }> = [];
      const outputs: string[] = [];
      const stream = (text: string) => onUpdate?.({ content: [{ type: "text", text }] });

      const step = async (label: string, cmd: string, timeoutMs: number) => {
        stream(`▶ ${label}: ${cmd}\n`);
        const r = await run(cmd, root, {
          signal,
          timeoutMs,
          onData: (chunk) => stream(chunk),
        });
        results.push({ label, exitCode: r.exitCode });
        outputs.push(`=== ${label} (exit ${r.exitCode}) ===\n${r.output.trim()}`);
        return r;
      };

      // 1. Formatting: only files that changed (or every tracked file for 'all').
      const files = await fmtTargets(root, scope, changed);
      if (files.length > 0) {
        await step(`nix fmt --check (${files.length} file(s))`, `nix fmt -- --check ${files.map(shq).join(" ")}`, 600_000);
      }

      // 2. Evaluation: one attribute per affected component. Each one is a full
      // nixpkgs instantiation (~15 s), so run them in parallel: evaluating the
      // four hosts takes ~20 s in parallel vs ~60 s sequentially.
      const targets = [
        ...plan.hosts.map((h) => ({
          label: `eval nixosConfigurations.${h}`,
          attr: `nixosConfigurations.${h}.config.system.build.toplevel`,
        })),
        ...plan.homes.map((u) => ({
          label: `eval homeConfigurations.${u}`,
          attr: `homeConfigurations.${u}.activationPackage`,
        })),
      ];

      if (targets.length === 0) {
        const text =
          `nix_check: no flake component is affected by the current changes` +
          ` (${changed.length} changed file(s)).\n` +
          (outputs.length ? `\n${summarize(outputs.join("\n\n"), 2000)}` : "");
        const failed = results.filter((r) => r.exitCode !== 0);
        if (failed.length) throw new Error(`nix_check FAILED (${failed.map((f) => f.label).join(", ")}):\n${text}`);
        return { content: [{ type: "text", text }], details: { results, targets: [], changed } };
      }

      stream(`▶ evaluating ${targets.length} component(s) in parallel: ${targets.map((t) => t.attr).join(", ")}\n`);
      const evaluated = await mapLimit(targets, EVAL_JOBS, async (target) => {
        const r = await run(`nix eval --raw .#${target.attr}.drvPath`, root, {
          signal,
          timeoutMs: 900_000,
        });
        return { target, r };
      });
      for (const { target, r } of evaluated) {
        results.push({ label: target.label, exitCode: r.exitCode });
        outputs.push(`=== ${target.label} (exit ${r.exitCode}) ===\n${r.output.trim()}`);
        stream(`${r.exitCode === 0 ? "✓" : "✗"} ${target.label}\n`);
      }

      // 3. Optional real build, behind a confirmation.
      const evalFailed = results.filter((r) => r.exitCode !== 0);
      if (params.build && evalFailed.length === 0) {
        const list = targets.map((t) => `  • ${t.label}`).join("\n");
        await confirmOrThrow(
          ctx,
          "Build these flake components?",
          `Building runs the real derivations (can take a long time):\n${list}`,
          params.confirm,
        );
        for (const target of targets) {
          await step(`build ${target.label.replace(/^eval /, "")}`, `nix build --no-link .#${target.attr}`, 3600_000);
        }
      }

      const failed = results.filter((r) => r.exitCode !== 0);
      const text = outputs.join("\n\n") || "(no output)";
      if (failed.length) {
        throw new Error(`nix_check FAILED (${failed.map((f) => f.label).join(", ")}):\n${summarize(text, 6000)}`);
      }

      const checked = targets.map((t) => t.label.replace(/^eval /, "")).join(", ");
      return {
        content: [
          {
            type: "text",
            text:
              `nix_check passed: ${results.map((r) => r.label).join(", ")}.\n` +
              `Components validated: ${checked}` +
              (params.build ? " (evaluated and built)." : " (evaluated only; no build requested).") +
              `\n\n${summarize(text, 2000)}`,
          },
        ],
        details: { results, targets: targets.map((t) => t.attr), changed },
      };
    },
  });

  // -------------------------------------------------------------- nix_rebuild
  pi.registerTool({
    name: "nix_rebuild",
    label: "Nix Rebuild",
    description:
      "Build or activate a configuration from this flake. target='system' runs " +
      "`nixos-rebuild <action> --flake .#<host>`; target='home' runs `home-manager <action> --flake .#<user>`. " +
      "System actions: switch, boot, test, build, dry-build, dry-run. Home actions: switch, build " +
      "(pass extraArgs '-n' for a home-manager dry run). " +
      "Every call asks for confirmation in the TUI first. " +
      "switch/boot/test on the local system need root: the command is run through `run0` (polkit prompt) or `sudo`. " +
      "Pass targetHost (e.g. 'enei@kista') to deploy remotely over SSH instead; that needs no local root.",
    promptSnippet: "Build or activate a system/home-manager configuration (nix_rebuild)",
    annotations: { readOnlyHint: false, destructiveHint: true, idempotentHint: false },
    parameters: Type.Object({
      target: Type.Optional(
        StringEnum(["system", "home"], { description: "'system' (nixos-rebuild, default) or 'home' (home-manager)" }),
      ),
      action: Type.Optional(
        Type.String({
          description:
            "system: switch (default), boot, test, build, dry-build, dry-run — home: switch (default), build",
        }),
      ),
      host: Type.Optional(Type.String({ description: "Host attr for target='system' (default: this machine's hostname)" })),
      user: Type.Optional(Type.String({ description: "homeConfigurations attr for target='home' (default: this host's profile)" })),
      targetHost: Type.Optional(
        Type.String({ description: "Deploy to a remote machine over SSH, e.g. 'enei@kista' (system target only)" }),
      ),
      extraArgs: Type.Optional(Type.String({ description: "Extra arguments, appended verbatim" })),
      confirm: Type.Optional(
        Type.Boolean({ description: "Skip the confirmation prompt (required in non-interactive sessions)" }),
      ),
    }),
    async execute(_toolCallId, params, signal, onUpdate, ctx) {
      const root = findFlakeRoot(ctx.cwd);
      if (!root) throw new Error("nix_rebuild: no flake.nix found in this directory tree.");
      if (!(await hasNix())) throw new Error("nix_rebuild: `nix` is not available on PATH.");

      const target = params.target ?? "system";
      const action = params.action ?? "switch";
      const extra = params.extraArgs?.trim() ? ` ${params.extraArgs.trim()}` : "";

      let cmd: string;
      let needsRoot = false;
      let details: Record<string, unknown>;

      if (target === "system") {
        if (!SYSTEM_ACTIONS.includes(action as SystemAction)) {
          throw new Error(`nix_rebuild: invalid system action '${action}'. Use: ${SYSTEM_ACTIONS.join(", ")}`);
        }
        const hosts = await flakeAttrs(root, "nixosConfigurations");
        const host = params.host ?? detectHost();
        if (!host) throw new Error(`nix_rebuild: cannot detect this machine's hostname; pass host (${hosts.join(", ")})`);
        if (hosts.length > 0 && !hosts.includes(host)) {
          throw new Error(`nix_rebuild: unknown host '${host}'. Known hosts: ${hosts.join(", ")}`);
        }

        let remote = params.targetHost?.trim();
        cmd = `nixos-rebuild ${action} --flake ${shq(`${root}#${host}`)}`;
        if (remote) {
          cmd += ` --target-host ${shq(remote)}`;
          if (!remote.startsWith("root@")) cmd += " --use-remote-sudo";
        } else {
          needsRoot = action === "switch" || action === "boot" || action === "test";
        }
        cmd += extra;
        details = { target, action, host, targetHost: remote, root };
      } else {
        if (!HOME_ACTIONS.includes(action as HomeAction)) {
          throw new Error(`nix_rebuild: invalid home action '${action}'. Use: ${HOME_ACTIONS.join(", ")}`);
        }
        if (params.targetHost) throw new Error("nix_rebuild: targetHost only applies to target='system'.");

        const homes = await flakeAttrs(root, "homeConfigurations");
        const user = params.user ?? (await defaultHomeConfig(root, detectHost(), homes));
        if (!user) {
          throw new Error(`nix_rebuild: cannot pick a home profile for this host; pass user (${homes.join(", ")})`);
        }
        if (homes.length > 0 && !homes.includes(user)) {
          throw new Error(`nix_rebuild: unknown home profile '${user}'. Known: ${homes.join(", ")}`);
        }

        if (!commandExists("home-manager")) {
          throw new Error(
            "nix_rebuild: `home-manager` is not on PATH. On these hosts it comes from the system profile " +
              "(environment.systemPackages in modules/common.nix), so run a system rebuild or nix-shell -p home-manager.",
          );
        }
        cmd = `home-manager ${action} --flake ${shq(`${root}#${user}`)}${extra}`;
        details = { target, action, user, root };
      }

      let escalation = "none";
      if (needsRoot) {
        const esc = escalate(cmd);
        cmd = esc.cmd;
        escalation = esc.via;
        if (esc.via === "none") {
          throw new Error(
            `nix_rebuild: '${action}' needs root, but neither run0 nor sudo is on PATH. ` +
              `Run it yourself: nixos-rebuild ${action} --flake ${root}#${details.host}`,
          );
        }
      }

      await confirmOrThrow(
        ctx,
        needsRoot ? "Run this with root privileges?" : "Run this?",
        `Command: ${cmd}\n\n` +
          (needsRoot
            ? `Root is granted via ${escalation}; authentication happens in the ${escalation === "run0" ? "polkit dialog" : "sudo prompt"}.\n`
            : "") +
          (action === "switch" || action === "boot" || action === "test"
            ? "⚠ This activates configuration on the target system."
            : "This only builds; nothing is activated."),
        params.confirm,
      );

      onUpdate?.({ content: [{ type: "text", text: `$ ${cmd}\n` }] });
      const { exitCode, output } = await run(cmd, root, {
        signal,
        timeoutMs: 60 * 60 * 1000,
        onData: (chunk) => onUpdate?.({ content: [{ type: "text", text: chunk }] }),
      });

      if (exitCode !== 0) {
        throw new Error(`nix_rebuild failed (exit ${exitCode}):\n${summarize(output, 6000)}`);
      }

      const text = output.trim() ? summarize(output, 8000) : `Done (exit 0): ${cmd}`;
      return {
        content: [{ type: "text", text }],
        details: { ...details, exitCode, command: cmd, escalation },
      };
    },
  });

  // ---------------------------------------------------------------- commands
  pi.registerCommand("check", {
    description: "Validate the flake (changed components): /check [auto|all|host|home] [host|user]",
    getArgumentCompletions: (prefix) => {
      const root = findFlakeRoot(process.cwd());
      const items = ["auto", "all", "host", "home"].map((v) => ({ value: v, label: v }));
      if (!root) return items.filter((i) => i.value.startsWith(prefix));
      return items.filter((i) => i.value.startsWith(prefix));
    },
    handler: async (args, ctx) => {
      const root = findFlakeRoot(ctx.cwd);
      if (!root) {
        ctx.ui.notify("/check: no flake.nix found in this directory tree", "error");
        return;
      }
      const [scopeArg, nameArg] = (args ?? "").trim().split(/\s+/).filter(Boolean);
      const scope = (["auto", "all", "host", "home"].includes(scopeArg) ? scopeArg : "auto") as
        | "auto"
        | "all"
        | "host"
        | "home";
      const params: Record<string, unknown> = { scope };
      if (scope === "host" && nameArg) params.host = nameArg;
      if (scope === "home" && nameArg) params.user = nameArg;

      const result = await ctx.executeTool("nix_check", params, { signal: ctx.signal });
      const text = result.content
        .map((c) => (c.type === "text" ? c.text : ""))
        .join("")
        .trim();
      ctx.ui.notify(
        result.isError ? `/check failed:\n${summarize(text, 1200)}` : summarize(text, 1200),
        result.isError ? "error" : "success",
      );
    },
  });

  pi.registerCommand("switch", {
    description: "Rebuild/activate: /switch [system|home] [switch|boot|test|build|dry-build|dry-run]",
    getArgumentCompletions: (prefix) => {
      const items = [
        { value: "system", label: "system" },
        { value: "home", label: "home" },
        ...SYSTEM_ACTIONS.map((a) => ({ value: a, label: a })),
      ];
      return items.filter((i) => i.value.startsWith(prefix));
    },
    handler: async (args, ctx) => {
      const parts = (args ?? "").trim().split(/\s+/).filter(Boolean);
      const target = parts.includes("home") ? "home" : "system";
      const action = parts.find((p) => (SYSTEM_ACTIONS as readonly string[]).includes(p));
      const params: Record<string, unknown> = { target };
      if (action) params.action = action;

      const result = await ctx.executeTool("nix_rebuild", params, { signal: ctx.signal });
      const text = result.content
        .map((c) => (c.type === "text" ? c.text : ""))
        .join("")
        .trim();
      ctx.ui.notify(
        result.isError ? `/switch failed:\n${summarize(text, 1200)}` : summarize(text, 1200),
        result.isError ? "error" : "success",
      );
    },
  });

  // ------------------------------------------------------- auto-format edits
  // Keeps .nix files formatted without blocking the edit: the file is formatted
  // after the write lands, and the tool result tells the model what happened.
  pi.on("tool_result", async (event, ctx) => {
    if (event.isError) return;
    if (!isEditToolResult(event) && !isWriteToolResult(event)) return;
    const path = event.input.path;
    if (typeof path !== "string" || !path.endsWith(".nix")) return;

    const abs = resolve(ctx.cwd, path);
    if (!existsSync(abs)) return;
    const root = findFlakeRoot(dirname(abs));
    if (!root || !(await hasNix())) return;

    const before = readFileSync(abs, "utf8");
    const r = await run(`nix fmt -- ${shq(rel(root, abs))}`, root, { timeoutMs: 600_000 });
    const after = readFileSync(abs, "utf8");

    if (r.exitCode !== 0) {
      return {
        content: [
          ...event.content,
          {
            type: "text" as const,
            text: `\n[nix] nixfmt failed on ${rel(root, abs)} — fix the formatting manually:\n${summarize(r.output, 1500)}`,
          },
        ],
        isError: false,
      };
    }
    if (after !== before) {
      return {
        content: [
          ...event.content,
          { type: "text" as const, text: `\n[nix] reformatted ${rel(root, abs)} with nixfmt.` },
        ],
      };
    }
    return;
  });
}
