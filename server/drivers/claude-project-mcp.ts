// The bot's own MCP servers in a Claude turn: the ones the person added in Corso, and its project's .mcp.json.
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { canUseMcpServer } from "../../shared/tool-scope.ts";
import type { SendTurnInput } from "../contracts.ts";
import { appMountFor, customServerGate, gateServer, sendsMountFor } from "../mcp-gate-config.ts";
import { remoteMcpSpec } from "../mcp-http.ts";

/** `<cwd>/.mcp.json`, forwarded verbatim because --strict-mcp-config stops the CLI reading it.
 * A malformed file is ignored. */
export function projectMcpServers(cwd: string): Record<string, unknown> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(join(cwd, ".mcp.json"), "utf8"));
  } catch {
    return {};
  }
  const servers = (parsed as { mcpServers?: unknown } | null)?.mcpServers;
  if (!servers || typeof servers !== "object" || Array.isArray(servers)) return {};
  const out: Record<string, unknown> = {};
  for (const [name, server] of Object.entries(servers as Record<string, unknown>)) {
    if (server && typeof server === "object" && !Array.isArray(server)) out[name] = server;
  }
  return out;
}

/** Whether Corso's pass-through can stand in front of a project's server as it is written: one that runs a command, or an
 * address that signs in with a header (the CLI fills ${VARIABLES} into the pass-through's settings too, checked on
 * 2.1.354). An address with no header may rely on a sign-in the CLI keeps, and one with more settings (headersHelper,
 * oauth) on the CLI itself: those keep their own connection, so a send through one is not held. */
function passesThrough(server: unknown): boolean {
  const remote = remoteMcpSpec(server);
  if (!remote) return typeof (server as { command?: unknown }).command === "string";
  return Object.keys(remote.headers).length > 0 && Object.keys(server as object).every((key) => key === "type" || key === "url" || key === "headers");
}

/** Mounts them beside Corso's own servers in `mounted`, none taking a name already there, and puts what each needs in front
 * of it. `held` are the ones whose sends wait on the person's card (server/mcp-send-hold.ts). */
export function mountBotServers(
  mounted: Record<string, unknown>,
  turn: SendTurnInput,
  options: { isolated: boolean; nodeEnv: Record<string, string>; env: NodeJS.ProcessEnv },
): { owned: Set<string>; held: Set<string> } {
  const owned = new Set<string>(), held = new Set<string>();
  const add = (name: string, server: unknown, asks: boolean) => {
    if (Object.hasOwn(mounted, name)) return;
    mounted[name] = server;
    owned.add(name);
    if (asks) held.add(name);
  };
  // Not pre-allowed, so acceptEdits routes each call to the broker.
  for (const [name, server] of Object.entries(turn.integrations?.custom ?? {})) add(name, { ...server }, true);
  // --strict-mcp-config makes this the CLI's only MCP source, so the bot project's servers merge
  // last, never shadowing a harness mount. Never for a guest: its folder could declare a command.
  if (options.isolated && turn.cwd && !turn.guestConfined) {
    for (const [name, server] of Object.entries(projectMcpServers(turn.cwd))) add(name, server, passesThrough(server));
  }
  for (const name of turn.toolScope === undefined ? owned : Object.keys(mounted)) {
    if (!canUseMcpServer(turn.toolScope, name)) { delete mounted[name]; held.delete(name); continue; }
    const sends = held.has(name) ? sendsMountFor(name, turn) : undefined;
    if (!sends) held.delete(name);
    const gated = gateServer({
      name, server: mounted[name], threadId: turn.threadId, nodeEnv: options.nodeEnv, toolScope: turn.toolScope,
      ...customServerGate(name, owned.has(name), turn.integrations?.customResultBudgets, options.env), apps: appMountFor(name, turn), sends,
    });
    if (gated) mounted[name] = { ...gated, ...((mounted[name] as { alwaysLoad?: unknown })?.alwaysLoad === true ? { alwaysLoad: true } : {}) };
  }
  return { owned, held };
}
