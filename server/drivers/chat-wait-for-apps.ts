/** Connected apps that are still starting when a turn's first step is ready to go: how long that step is held for them,
 * and the tool the model waits on for the rest. chat-mcp-tools.ts mounts the servers and answers the tool. */
import type { ChatToolDefinition } from "./chat-mcp-tools.ts";

export function quotedList(names: readonly string[]): string {
  const quoted = names.map((name) => `"${name}"`);
  return quoted.length === 1 ? quoted[0]! : `${quoted.slice(0, -1).join(", ")} and ${quoted.at(-1)}`;
}

/** How long a turn's first step is held for the servers it can go on without. Most are up by then, and a model that answers
 * in one step never sees the tools of one that joins later. */
export const JOIN_GRACE_MS = 750;
/** Listed while a server is still starting past that: the model waits for it instead of saying it can't do what was asked. */
export const WAIT_FOR_APPS_TOOL = "wait_for_apps";

export function waitForAppsTool(servers: readonly string[]): ChatToolDefinition {
  return { type: "function", function: { name: WAIT_FOR_APPS_TOOL,
    description: `Still starting: ${quotedList(servers)}. If the person's request may need one of these, call this first: it waits for them, then lists their tools for your next step. Never say one of them is missing or not connected before you have called this.`,
    parameters: { type: "object", properties: {}, additionalProperties: false } } };
}

/** Resolves once every promise has (they never reject), after `ms`, or when `signal` aborts, whichever comes first. */
export function settledWithin(promises: readonly Promise<void>[], ms: number | undefined, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) { resolve(); return; }
    const done = () => { clearTimeout(timer); signal.removeEventListener("abort", done); resolve(); };
    const timer = ms === undefined ? undefined : setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
    void Promise.all(promises).then(done);
  });
}
