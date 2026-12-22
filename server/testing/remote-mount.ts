/** The service a turn's connector (server/mcp-remote-proxy.ts) reaches and the headers it sends there, read from the entry
 * an engine was given for it. */
export function remoteMount(entry: { args?: string[]; env?: Record<string, string> } | undefined): { type: string; url: string; headers?: Record<string, string> } {
  if (!entry?.args?.at(-1)?.includes("mcp-remote-proxy")) throw new Error(`not reached through Corso's connector: ${JSON.stringify(entry)}`);
  return JSON.parse(entry.env?.OMB_REMOTE_MCP_SERVER ?? "null");
}
