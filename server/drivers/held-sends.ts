// An AI's own question about a send that Corso's card asks about anyway (server/mcp-send-hold.ts) is answered yes at once,
// so the person is asked one time. The driver tells a send from the same words as the pass-through in front of the
// service does (shared/service-sends.ts), so a call waved on here is one the pass-through stops.
import { sendsThroughService } from "../../shared/service-sends.ts";

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Codex's question about a tool of a held server; `runs` is the one a tool search was told to run. A call whose arguments
 * Codex leaves out is never waved on: they may be what says it sends. */
export function codexAsksAboutHeldSend(tool: string | undefined, runs: string | undefined, given: unknown): boolean {
  if (!isRecord(given)) return false;
  return runs !== undefined ? sendsThroughService(runs, given.arguments) : tool !== undefined && sendsThroughService(tool, given);
}

/** Claude's question names a tool mcp__<server>__<tool>. Should the name fit two servers, both must be held and send. */
export function claudeAsksAboutHeldSend(tool: unknown, input: unknown, mounted: readonly string[], held: ReadonlySet<string>): boolean {
  if (typeof tool !== "string") return false;
  const servers = mounted.filter((server) => tool.startsWith(`mcp__${server}__`));
  return servers.length > 0 && servers.every((server) => held.has(server) && sendsThroughService(tool.slice(`mcp__${server}__`.length), input));
}
