import type { McpServerSpec, SendTurnInput, StdioMcpSpec } from "../contracts.ts";
import { BOX_NO_PROXY_ENV, BOX_PROXY_ENV, botBox } from "../bot-box/box.ts";
import { sendsMountFor } from "../mcp-gate-config.ts";
import { SERVICE_SEND_WAIT_MS, type SendsMount } from "../mcp-send-hold.ts";
import { codexOwnRules } from "./codex-mcp-names.ts";
import { tomlInlineTable } from "./codex-process.ts";
import { ownMcpHttpEnabled, withLoopbackNoProxy } from "./own-mcp-http.ts";
import { ownMcpOverHttp } from "./turn-mcp.ts";

/** Codex's default for one MCP server's tools (openai/codex#17843): "auto"
 * runs without asking only tools the server marks read-only, "approve" runs
 * every tool without asking, "prompt" asks for each call. */
export type McpApprovalMode = "approve" | "auto" | "prompt";

export function mountMcpServer(
  appServerArgs: string[],
  env: Record<string, string | undefined>,
  name: string,
  server: StdioMcpSpec,
  approval: McpApprovalMode = "auto",
  /** Written into the mount's own `env` table: its process gets them, Codex's command shell does not. */
  literalEnv: Record<string, string> = {},
  written: Set<string> = new Set(),
  /** More names Codex hands the server from its own environment; a name it does not have is skipped. */
  forward: readonly string[] = [],
): void {
  const prefix = `mcp_servers.${name}`;
  if (mountOwnOverHttp(appServerArgs, env, prefix, server, approval, written)) return;
  Object.assign(env, server.env);
  for (const name of Object.keys(server.env)) written.add(name);
  appServerArgs.push(
    "-c", `${prefix}.command=${JSON.stringify(server.command)}`,
    "-c", `${prefix}.args=${JSON.stringify(server.args)}`,
    // argv carries names only, so credentials never appear in process listings.
    "-c", `${prefix}.env_vars=${JSON.stringify([...new Set([...Object.keys(server.env), ...forward])])}`,
  );
  if (Object.keys(literalEnv).length) appServerArgs.push("-c", `${prefix}.env=${tomlInlineTable(literalEnv)}`);
  if (approval !== "prompt") appServerArgs.push("-c", `${prefix}.default_tools_approval_mode="${approval}"`);
}

/** How long Codex waits on a server's tool when nothing sets it: DEFAULT_TOOL_TIMEOUT in codex-rs/codex-mcp, codex-cli
 * 0.154.0. Its docs say 60 s. */
const CODEX_TOOL_SECONDS = 300;
const DAY_SECONDS = 24 * 60 * 60;

/** How a server the person added is mounted: what its sends ask with, and its settings as `-c` arguments. Codex ends a call
 * itself, and one it gave up on would still go out once the person said yes to its card, so it waits longer than the card
 * does; the pass-through then ends a call after the time Codex would have given the server (`callMs`). `own` is the person's
 * own table for it in config.toml, which this mount replaces (codexConfigCopies). */
export function codexServiceMount(name: string, mountName: string, turn: Pick<SendTurnInput, "integrations">,
  own?: ReadonlyMap<string, Record<string, unknown>>): { sends?: SendsMount; args: string[] } {
  const rules = codexOwnRules(mountName, own);
  const seconds = Math.min(rules.callSeconds ?? CODEX_TOOL_SECONDS, DAY_SECONDS);
  const sends = sendsMountFor(name, turn, seconds * 1_000);
  const waits = sends ? Math.ceil(SERVICE_SEND_WAIT_MS / 1_000 + seconds) + 10 : rules.callSeconds;
  return { ...(sends ? { sends } : {}), args: [...rules.args, ...(waits === undefined ? [] : ["-c", `mcp_servers.${mountName}.tool_timeout_sec=${waits}`])] };
}

/** In the bot box the network is reached only through the box's proxy (bot-box/box.ts), and Codex starts an MCP server with
 * just a few env names plus env_vars: a person's own stdio server would otherwise look hosts up itself and fail. */
export function boxProxyEnvNames(boxed: boolean = botBox.enabled()): string[] {
  return boxed ? [...BOX_PROXY_ENV, ...BOX_NO_PROXY_ENV] : [];
}

/** A person's own stdio server mounted as configured gets its env only through Codex's own environment (env_vars),
 * which the bot box would otherwise cut down to its allow-list: the app-server spawn lets those names through. */
export function customServerEnvBox(
  custom: Record<string, McpServerSpec> | undefined,
  mounted: ReadonlyMap<string, StdioMcpSpec>,
): { box?: { allowEnv: string[] } } {
  const configured = new Set<McpServerSpec>(Object.values(custom ?? {}));
  const names = [...new Set([...mounted.values()].filter((server) => configured.has(server)).flatMap((server) => Object.keys(server.env)))];
  return names.length ? { box: { allowEnv: names } } : {};
}

/** The custom env names the box admits into Codex: none with the box off, where its shell keeps what it inherited anyway. */
export function boxAdmittedEnv(custom: { box?: { allowEnv: string[] } }): Set<string> {
  return new Set(botBox.enabled() ? custom.box?.allowEnv : []);
}

/** One of Corso's own stdio proxies as Codex's streamable HTTP server, where that setting is on (own-mcp-http.ts):
 * no proxy process. The token stays in Codex's environment under the name the proxy read it from, and argv names it only
 * (`bearer_token_env_var`); the other headers (the agents server's settings, a tool limit) go as `http_headers`. Checked
 * on codex-cli 0.50.0, 0.80.0, 0.117.0, 0.146.0 and 0.169.0. */
function mountOwnOverHttp(appServerArgs: string[], env: Record<string, string | undefined>, prefix: string, server: StdioMcpSpec,
  approval: McpApprovalMode, written: Set<string>): boolean {
  const http = ownMcpHttpEnabled() ? ownMcpOverHttp({ name: prefix, command: server.command, args: server.args, env: server.env }) : null;
  const tokenName = http && Object.keys(server.env).find((key) => http.headers.authorization === `Bearer ${server.env[key]}`);
  if (!http || !tokenName) return false;
  env[tokenName] = server.env[tokenName];
  withLoopbackNoProxy(env);
  written.add(tokenName);
  const { authorization: _token, ...headers } = http.headers;
  appServerArgs.push("-c", `${prefix}.url=${JSON.stringify(http.url)}`, "-c", `${prefix}.bearer_token_env_var=${JSON.stringify(tokenName)}`);
  if (Object.keys(headers).length) appServerArgs.push("-c", `${prefix}.http_headers=${tomlInlineTable(headers)}`);
  if (approval !== "prompt") appServerArgs.push("-c", `${prefix}.default_tools_approval_mode="${approval}"`);
  return true;
}
