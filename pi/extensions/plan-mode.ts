/**
 * Plan Mode — read-only planning/discussion mode.
 *
 * Toggle with `/plan` (or Ctrl+Alt+P). While active:
 *   - `edit`/`write` and other state-changing tools are removed from the
 *     active tool set (and blocked at the tool_call level as a backstop).
 *   - `bash` is restricted to an allowlist of read-only/informational
 *     commands (cat, rg, git status/log/diff, nix flake check, …).
 *   - The system prompt is annotated so the model plans and discusses
 *     instead of modifying anything.
 *
 * Exiting plan mode restores the previous tool set.
 */

import type { ExtensionAPI, ExtensionContext } from "@earendil-works/pi-coding-agent";
import { Key } from "@earendil-works/pi-tui";

/** Tools that change state — never allowed in plan mode. */
const STATE_CHANGING_TOOLS = new Set(["edit", "write", "nixos_rebuild"]);

interface PlanModeState {
	enabled: boolean;
	toolsBefore?: string[];
}

// ---------------------------------------------------------------------------
// Bash command allowlist (read-only commands only)
// ---------------------------------------------------------------------------

const DESTRUCTIVE_PATTERNS = [
	/\brm\b/i,
	/\brmdir\b/i,
	/\bmv\b/i,
	/\bcp\b/i,
	/\bmkdir\b/i,
	/\btouch\b/i,
	/\bchmod\b/i,
	/\bchown\b/i,
	/\bchgrp\b/i,
	/\bln\b/i,
	/\btee\b/i,
	/\btruncate\b/i,
	/\bdd\b/i,
	/\bshred\b/i,
	/(^|[^<])>(?!>)/,
	/>>/,
	/\bnpm\s+(install|uninstall|update|ci|link|publish)/i,
	/\byarn\s+(add|remove|install|publish)/i,
	/\bpnpm\s+(add|remove|install|publish)/i,
	/\bpip\s+(install|uninstall)/i,
	/\bapt(-get)?\s+(install|remove|purge|update|upgrade)/i,
	/\bbrew\s+(install|uninstall|upgrade)/i,
	/\bgit\s+(add|commit|push|pull|merge|rebase|reset|checkout|branch\s+-[dD]|stash|cherry-pick|revert|tag|init|clone)/i,
	/\bsudo\b/i,
	/\bsu\b/i,
	/\bkill\b/i,
	/\bpkill\b/i,
	/\bkillall\b/i,
	/\breboot\b/i,
	/\bshutdown\b/i,
	/\bsystemctl\s+(start|stop|restart|enable|disable)/i,
	/\bservice\s+\S+\s+(start|stop|restart)/i,
	/\b(vim?|nano|emacs|code|subl)\b/i,
	/\bnix\s+build\b/i,
	/\bnixos-rebuild\s+(?!dry-run\b|dry-build\b)/i,
	/\bnix\s+fmt\b(?!\s*--\s*--check)/i,
];

const SAFE_PATTERNS = [
	/^\s*cat\b/,
	/^\s*head\b/,
	/^\s*tail\b/,
	/^\s*less\b/,
	/^\s*more\b/,
	/^\s*grep\b/,
	/^\s*find\b/,
	/^\s*ls\b/,
	/^\s*pwd\b/,
	/^\s*echo\b/,
	/^\s*printf\b/,
	/^\s*wc\b/,
	/^\s*sort\b/,
	/^\s*uniq\b/,
	/^\s*diff\b/,
	/^\s*file\b/,
	/^\s*stat\b/,
	/^\s*du\b/,
	/^\s*df\b/,
	/^\s*tree\b/,
	/^\s*which\b/,
	/^\s*whereis\b/,
	/^\s*type\b/,
	/^\s*env\b/,
	/^\s*printenv\b/,
	/^\s*uname\b/,
	/^\s*whoami\b/,
	/^\s*id\b/,
	/^\s*date\b/,
	/^\s*cal\b/,
	/^\s*uptime\b/,
	/^\s*ps\b/,
	/^\s*top\b/,
	/^\s*htop\b/,
	/^\s*free\b/,
	/^\s*git\s+(status|log|diff|show|branch|remote|config\s+--get)/i,
	/^\s*git\s+ls-/i,
	/^\s*npm\s+(list|ls|view|info|search|outdated|audit)/i,
	/^\s*yarn\s+(list|info|why|audit)/i,
	/^\s*node\s+--version/i,
	/^\s*python\s+--version/i,
	/^\s*curl\s/i,
	/^\s*wget\s+-O\s*-/i,
	/^\s*jq\b/,
	/^\s*sed\s+-n/i,
	/^\s*awk\b/,
	/^\s*rg\b/,
	/^\s*fd\b/,
	/^\s*bat\b/,
	/^\s*eza\b/,
	// Informational nix commands (read-only; no store/repo writes)
	/^\s*nix\s+flake\s+(check|show|metadata|info|list-inputs|lock)\b/,
	/^\s*nix\s+(eval|search|store|path-info|why-depends|config|registry)\b/,
	/^\s*nix\s+--version\b/,
	/^\s*nixos-rebuild\s+(dry-run|dry-build)\b/i,
];

function isSafeCommand(command: string): boolean {
	return !DESTRUCTIVE_PATTERNS.some((p) => p.test(command)) && SAFE_PATTERNS.some((p) => p.test(command));
}

// ---------------------------------------------------------------------------
// Extension
// ---------------------------------------------------------------------------

export default function (pi: ExtensionAPI) {
	let planModeEnabled = false;
	let toolsBeforePlanMode: string[] | undefined;

	pi.registerFlag("plan", {
		description: "Start in plan mode (read-only exploration)",
		type: "boolean",
		default: false,
	});

	function updateStatus(ctx: ExtensionContext): void {
		if (planModeEnabled) {
			ctx.ui.setStatus("plan-mode", ctx.ui.theme.fg("warning", "⏸ plan mode"));
		} else {
			ctx.ui.setStatus("plan-mode", undefined);
		}
	}

	function persistState(): void {
		pi.appendEntry<PlanModeState>("plan-mode", {
			enabled: planModeEnabled,
			toolsBefore: toolsBeforePlanMode,
		});
	}

	function enablePlanMode(ctx: ExtensionContext): void {
		if (toolsBeforePlanMode === undefined) {
			toolsBeforePlanMode = pi.getActiveTools();
		}
		const next = [...new Set(toolsBeforePlanMode.filter((name) => !STATE_CHANGING_TOOLS.has(name)))];
		pi.setActiveTools(next);
		planModeEnabled = true;
		ctx.ui.notify("Plan mode enabled — read-only. Use /plan to exit.");
	}

	function disablePlanMode(ctx: ExtensionContext): void {
		pi.setActiveTools(toolsBeforePlanMode ?? pi.getActiveTools());
		toolsBeforePlanMode = undefined;
		planModeEnabled = false;
		ctx.ui.notify("Plan mode disabled — full access restored.");
	}

	function togglePlanMode(ctx: ExtensionContext): void {
		if (planModeEnabled) disablePlanMode(ctx);
		else enablePlanMode(ctx);
		updateStatus(ctx);
		persistState();
	}

	pi.registerCommand("plan", {
		description: "Toggle plan mode (read-only exploration)",
		handler: async (_args, ctx) => togglePlanMode(ctx),
	});

	pi.registerShortcut(Key.ctrlAlt("p"), {
		description: "Toggle plan mode",
		handler: async (ctx) => togglePlanMode(ctx),
	});

	// Backstop: block state-changing tools and non-allowlisted bash in plan mode.
	pi.on("tool_call", async (event, ctx) => {
		if (!planModeEnabled) return;

		if (STATE_CHANGING_TOOLS.has(event.toolName)) {
			return {
				block: true,
				reason: `Plan mode: tool '${event.toolName}' is state-changing and not allowed. Use /plan to exit plan mode first.`,
			};
		}

		if (event.toolName === "bash") {
			const command = event.input.command as string;
			if (!isSafeCommand(command)) {
				return {
					block: true,
					reason: `Plan mode: command not on the read-only allowlist.\nCommand: ${command}\nUse /plan to exit plan mode first.`,
				};
			}
		}
	});

	// Annotate the system prompt while in plan mode.
	pi.on("before_agent_start", async () => {
		if (!planModeEnabled) return;
		return {
			message: {
				customType: "plan-mode-context",
				content: `[PLAN MODE ACTIVE]

You are in plan mode — a read-only exploration/discussion mode.

Restrictions:
- The edit and write tools are disabled.
- Bash is restricted to an allowlist of read-only, informational commands.
- Do not attempt to modify files, run state-changing commands, or install anything.

What to do:
- Explore the codebase/configuration using read-only tools.
- Discuss options, tradeoffs and open questions.
- Produce a concrete plan (numbered steps) when asked.
- Wait for the user to exit plan mode before making any changes.`,
				display: false,
			},
		};
	});

	// Drop stale plan-mode context when it is no longer active.
	pi.on("context", async (event) => {
		if (planModeEnabled) return;
		return {
			messages: event.messages.filter((m) => {
				const msg = m as { customType?: string };
				return msg.customType !== "plan-mode-context";
			}),
		};
	});

	// Restore state on session start / branch navigation.
	pi.on("session_start", async (_event, ctx) => {
		if (pi.getFlag("plan") === true) planModeEnabled = true;

		for (const entry of ctx.sessionManager.getEntries()) {
			if (entry.type === "custom" && entry.customType === "plan-mode") {
				const data = entry.data as PlanModeState | undefined;
				if (data) {
					planModeEnabled = data.enabled;
					toolsBeforePlanMode = data.toolsBefore;
				}
			}
		}

		if (planModeEnabled) {
			if (toolsBeforePlanMode === undefined) toolsBeforePlanMode = pi.getActiveTools();
			pi.setActiveTools([...new Set(toolsBeforePlanMode.filter((name) => !STATE_CHANGING_TOOLS.has(name)))]);
		}
		updateStatus(ctx);
	});

	pi.on("session_tree", async (_event, ctx) => {
		updateStatus(ctx);
	});
}
