// Custom MCP servers reach codex as `-c mcp_servers.<name>.…` overrides, which codex merges into a
// same-named config.toml table; a stdio command over a remote `url` is "invalid configuration" and kills
// the turn, so a colliding server mounts under a name of its own.
import { readFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";

import { importedMcpServerName } from "../../shared/mcp-name.ts";
import type { McpServerSpec } from "../contracts.ts";
import { parseToml } from "../toml-lite.ts";

const HEADER = /^[ \t]*\[[ \t]*mcp_servers[ \t]*\.[ \t]*(?:"((?:[^"\\]|\\.)*)"|'([^']*)'|([A-Za-z0-9_-]+))[ \t]*[.\]]/gm;

/** Best-effort table-header names when config.toml cannot be parsed. */
export function mcpServerNamesInToml(toml: string): Set<string> {
  const names = new Set<string>();
  for (const match of toml.matchAll(HEADER)) {
    const name = match[1] !== undefined ? match[1].replace(/\\(.)/g, "$1") : match[2] ?? match[3];
    if (name) names.add(name);
  }
  return names;
}

/** config.toml's servers: every name it declares, and each one's table where the file can be read. */
export interface CodexConfigMcp {
  names: Set<string>;
  tables: Record<string, unknown>;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === "object" && value !== null && !Array.isArray(value);

export function codexConfigMcp(env: Record<string, string | undefined>): CodexConfigMcp {
  const codexHome = env.CODEX_HOME || join(env.HOME || env.USERPROFILE || homedir(), ".codex");
  let text = "";
  try {
    text = readFileSync(join(codexHome, "config.toml"), "utf8");
  } catch {}
  let tables: Record<string, unknown> = {};
  try {
    const servers = parseToml(text).mcp_servers;
    if (isRecord(servers)) tables = servers;
    return { names: new Set(Object.keys(tables)), tables };
  } catch {}
  return { names: mcpServerNamesInToml(text), tables };
}

/** Disable literal config keys before mounting per-turn servers. Codex splits CLI paths at every dot, so a whole-table override preserves literal names; it must precede the per-mount CLI overrides. */
export function codexMcpDisableArgs(names: ReadonlySet<string>): string[] {
  if ([...names].some((name) => !/^[A-Za-z0-9_-]+$/.test(name))) {
    const tables = [...names].map((name) => `${JSON.stringify(name)} = { enabled = false }`).join(", ");
    return ["-c", `mcp_servers={ ${tables} }`];
  }
  return [...names].flatMap((name) => ["-c", `mcp_servers.${name}.enabled=false`]);
}

export function codexConfigMcpServerNames(env: Record<string, string | undefined>): Set<string> {
  return codexConfigMcp(env).names;
}

const texts = (value: unknown): Record<string, string> =>
  isRecord(value) ? Object.fromEntries(Object.entries(value).map(([key, entry]) => [key, String(entry)])) : {};
const address = (url: string) => {
  try {
    return new URL(url).href;
  } catch {
    return url.trim();
  }
};

/** Whether config.toml's `other` is the server the person added to Corso as `name`: the same address, or the same command
 * and arguments, under that name or with the same sign-in. Another account at the same address is another server. */
function sameServer(other: string, table: Record<string, unknown>, name: string, server: McpServerSpec): boolean {
  const named = importedMcpServerName(other) === name;
  if ("url" in server) {
    return typeof table.url === "string" && address(table.url) === address(server.url)
      && (named || (isDeepStrictEqual(texts(table.http_headers), server.headers) && table.bearer_token_env_var === undefined && table.env_http_headers === undefined));
  }
  const args = Array.isArray(table.args) ? table.args.map(String) : [];
  return table.command === server.command && isDeepStrictEqual(args, server.args)
    && (named || (isDeepStrictEqual(texts(table.env), server.env) && table.env_vars === undefined));
}

/** config.toml's servers that the person also added to Corso, by Corso's name for them. A turn starts Corso's copy, which
 * asks them before a send (server/mcp-send-hold.ts), and switches Codex's own off: it would run the server twice, and a
 * send through that one would ask nobody. A server whose table can't be read counts by its name. */
export function codexConfigCopies(config: CodexConfigMcp, custom: Record<string, McpServerSpec> | undefined): Map<string, Map<string, Record<string, unknown>>> {
  const copies = new Map<string, Map<string, Record<string, unknown>>>();
  for (const [name, server] of Object.entries(custom ?? {})) {
    const own = new Map<string, Record<string, unknown>>();
    for (const other of config.names) {
      const table = config.tables[other];
      if (isRecord(table) ? table.enabled !== false && sameServer(other, table, name, server) : importedMcpServerName(other) === name) own.set(other, isRecord(table) ? table : {});
    }
    if (own.size) copies.set(name, own);
  }
  return copies;
}

const toml = (value: unknown): string => Array.isArray(value) ? `[${value.map(toml).join(", ")}]`
  : isRecord(value) ? `{ ${Object.entries(value).map(([key, entry]) => `${JSON.stringify(key)} = ${toml(entry)}`).join(", ")} }` : JSON.stringify(value);
/** What a server's own table says about using it: the tools the bot gets, how they ask and how long it has to start. */
const OWN_RULES = ["enabled_tools", "disabled_tools", "default_tools_approval_mode", "tools", "startup_timeout_sec", "startup_timeout_ms"] as const;

/** Those rules for the copy Corso mounts in its place, and the seconds the person gave one of its calls. */
export function codexOwnRules(mountName: string, own: ReadonlyMap<string, Record<string, unknown>> | undefined): { args: string[]; callSeconds: number | undefined } {
  const table: Record<string, unknown> = Object.assign({}, ...(own?.values() ?? []));
  const seconds = table.tool_timeout_sec;
  return {
    args: OWN_RULES.flatMap((rule) => (table[rule] === undefined ? [] : ["-c", `mcp_servers.${mountName}.${rule}=${toml(table[rule])}`])),
    callSeconds: typeof seconds === "number" && seconds > 0 ? seconds : undefined,
  };
}

const renamedMcpServers = new Set<string>();
export function noteRenamedMcpServer(name: string, mountName: string): void {
  if (mountName === name || renamedMcpServers.has(name)) return;
  renamedMcpServers.add(name);
  console.error(`codex: MCP server ${JSON.stringify(name)} is mounted as ${JSON.stringify(mountName)} for this bot to keep its CLI configuration distinct`);
}

export function mountedMcpServerName(name: string, taken: ReadonlySet<string>): string {
  if (!taken.has(name)) return name;
  let candidate = `${name}_openmausbot`;
  for (let i = 2; taken.has(candidate); i++) candidate = `${name}_openmausbot${i}`;
  return candidate;
}
