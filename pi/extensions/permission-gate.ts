/**
 * Permission Gate
 *
 * Prompts for confirmation before running potentially dangerous bash
 * commands. Since pi runs with the user's own permissions (no OS-level jail),
 * this is the safety net for destructive operations:
 *   - rm -rf / rm --recursive on non-trivial paths
 *   - sudo (system-modifying commands)
 *   - chmod/chown 777-style permission flips
 *   - filesystem/disk destruction (mkfs, dd to block devices, fdisk/parted)
 *   - git force operations (push --force, reset --hard, checkout --force)
 *
 * In non-interactive modes (print/json/rpc) the command is blocked by default.
 */

import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";

const dangerousPatterns: RegExp[] = [
  /\brm\s+(-[a-z]*r[a-z]*f[a-z]*|--recursive)/i,
  /\bsudo\b/,
  /\b(chmod|chown)\b.*\b(777|666|a\+rwx|a\+x)\b/i,
  /\bmkfs\.?\w*\b/,
  /\bdd\b.*\bof=\/dev\//,
  /\b(fdisk|parted|sfdisk)\b/,
  /\bgit\s+push\b.*(--force|-f)/i,
  /\bgit\s+reset\b.*(--hard)/i,
  /\bgit\s+checkout\b.*(--force|-f)/i,
];

export default function (pi: ExtensionAPI) {
  pi.on("tool_call", async (event, ctx) => {
    if (event.toolName !== "bash") return undefined;

    const command = event.input.command as string;
    const isDangerous = dangerousPatterns.some((p) => p.test(command));
    if (!isDangerous) return undefined;

    if (!ctx.hasUI) {
      // Non-interactive: block by default.
      return { block: true, reason: `permission-gate: dangerous command blocked (no UI for confirmation): ${command}` };
    }

    const choice = await ctx.ui.select(`⚠️ Dangerous command:\n\n  ${command}\n\nAllow?`, ["Yes", "No"]);
    if (choice !== "Yes") {
      return { block: true, reason: "permission-gate: blocked by user" };
    }

    return undefined;
  });
}
