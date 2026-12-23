// Outbound actions: calls that reach a person outside the app or move money, and
// (heldCallsIn) every other change a bot makes in a connected app. They wait on
// the person's OK at every access level, Full included, unless the bot's own rule
// says not to ask. A read-and-draft routine run never reaches them: the relay
// refuses every send there. Shared by the harness (which enforces it) and the app.
// Sends through a service the person added themselves are told apart in
// shared/service-sends.ts, which builds on the words here.
import { isConnectedAppsServer } from "./own-apps.ts";

/** ask: every send and every change in a connected app waits for a tap. allow: they go out without asking. limit: they go
 * out without asking until `perDay` people and changes are counted that day, then ask (server/send-limit.ts). */
export type OutboundPolicy = { policy: "ask" | "allow" } | { policy: "limit"; perDay: number };

export const SEND_LIMIT_MAX = 500;
export const SEND_LIMIT_DEFAULT = 10;

/** What GET /api/bots/:id/sends-today says. `used` is null when today's count can't be told, so everything asks.
 * `clockBehind`: the last count was for a later date than today's, so it carries on until that date has passed. */
export interface SendsToday {
  used: number | null;
  clockBehind?: true;
}

/** Why a send under a daily limit asks after all, on its card. */
export type SendLimitReason = "reached" | "short" | "always" | "unknown" | "unreadable";

/** Tools whose action is one of these words send something somewhere. */
export const SEND_VERBS: ReadonlySet<string> = new Set([
  "SEND",
  "SENDS",
  "REPLY",
  "RESPOND",
  "FORWARD",
  "POST",
  "PUBLISH",
  "TWEET",
  "RETWEET",
  "BROADCAST",
  "INVITE",
  "SHARE",
  "REFUND",
  "CHARGE",
  "PAY",
  "PAYOUT",
  "TRANSFER",
  "BUY",
  "PURCHASE",
  "DIAL",
]);

/** Creating one of these is sending it: a created comment is a comment
 * someone reads, a created invoice is one someone receives, a created call rings someone. */
export const CREATE_VERBS: ReadonlySet<string> = new Set(["CREATE", "CREATION", "ADD", "NEW", "MAKE"]);
export const SENT_NOUNS: ReadonlySet<string> = new Set(["MESSAGE", "COMMENT", "POST", "EMAIL", "MAIL", "INVOICE", "PAYMENT", "REFUND", "REPLY", "TWEET", "DM", "CALL"]);

/** Telnyx's hosted server reaches its whole API through one tool, so any call of it may ring, text or buy. */
const RAW_API_ACTION = /^mcp__.+__invoke_api_endpoint$/;

/** A read verb first means the rest of the name is what is being read:
 * REDDIT_GET_POST fetches a post, it does not post. */
const READ_VERBS = new Set(["GET", "LIST", "FETCH", "SEARCH", "READ", "FIND", "RETRIEVE", "LOOKUP", "DOWNLOAD", "VIEW", "CHECK", "COUNT"]);

/** Composio reads known by slug, since some put the noun first (GOOGLECALENDAR_EVENTS_LIST lists events). */
export const KNOWN_READ_SLUGS: ReadonlySet<string> = new Set([
  "GMAIL_FETCH_EMAILS",
  "GMAIL_GET_PROFILE",
  "GMAIL_FETCH_MESSAGE_BY_MESSAGE_ID",
  "GMAIL_FETCH_MESSAGE_BY_THREAD_ID",
  "GOOGLECALENDAR_EVENTS_LIST",
  "GOOGLECALENDAR_EVENTS_GET",
  "GOOGLECALENDAR_FIND_EVENT",
  "GOOGLECALENDAR_LIST_CALENDARS",
]);

/** The action part of a tool name, as upper-case word tokens. Composio's
 * TOOLKIT_ACTION drops its toolkit; an MCP server's mcp__server__action
 * drops its server; a bare built-in like Bash stays as it is. */
function actionTokens(name: string): string[] {
  let action = name;
  if (name.startsWith("mcp__")) {
    const [, server = "", ...rest] = name.split("__");
    action = rest.join("_");
    if (isConnectedAppsServer(server)) return actionTokens(action);
  } else if (/^(?:[A-Z][A-Z0-9]*|_[A-Z0-9]+)_[A-Z0-9_]+$/.test(name)) {
    const start = name.startsWith("_") ? 1 : 0;
    action = name.slice(name.indexOf("_", start) + 1);
  }
  return action
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toUpperCase()
    .split(/[^A-Z0-9]+/)
    .filter(Boolean);
}

/** Does the tool name describe a read-only action? This is deliberately
 * narrower than "not outbound": updates, deletes and other writes do not
 * become reads merely because they send nothing to another person. */
export function isReadOnlyTool(name: string): boolean {
  if (KNOWN_READ_SLUGS.has(name.replace(/^mcp__(?:composio|own_apps)__/, ""))) return true;
  const tokens = actionTokens(name);
  return tokens.length > 0 && READ_VERBS.has(tokens[0]);
}

/** Writing a draft: nobody sees it until it is sent, so it is not a send whatever else its name says (a reply or
 * forward draft). Sending, publishing or deleting one is not writing it. */
const DRAFT_VERBS = new Set(["CREATE", "UPDATE", "SAVE", "ADD", "NEW", "MAKE", "EDIT", "PATCH", "WRITE"]);
export function writesDraft(tokens: readonly string[]): boolean {
  return DRAFT_VERBS.has(tokens[0] ?? "") && tokens.some((token) => token === "DRAFT" || token === "DRAFTS")
    && !tokens.some((token) => token === "SEND" || token === "PUBLISH" || token === "SUBMIT" || token === "SCHEDULE");
}

/** The built-in agents server's X research tools only read X: x_post reads a post, it does not post one. */
const AGENTS_X_READS = /^(?:mcp__agents__|agents__|agents_)?x_(?:search|user_posts|post|profile)$/;

/** Does this tool send something to someone, or move money? */
export function isOutboundTool(name: string): boolean {
  // A raw API call from the workbench can do anything an app tool can, and
  // nothing here can read which; it is treated as a send.
  if (name === "COMPOSIO_PROXY_EXECUTE" || RAW_API_ACTION.test(name)) return true;
  if (AGENTS_X_READS.test(name)) return false;
  const tokens = actionTokens(name);
  if (tokens.length === 0) return false;
  if (isReadOnlyTool(name) || writesDraft(tokens)) return false;
  if (tokens.some((token) => SEND_VERBS.has(token))) return true;
  if (tokens.includes("DRAFT")) return false;
  return tokens.some((token) => CREATE_VERBS.has(token)) && tokens.some((token) => SENT_NOUNS.has(token));
}

/** The stored shape, or null when the value is not one. Any other field is dropped. */
export function normalizeOutboundPolicy(value: unknown): OutboundPolicy | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const { policy, perDay } = value as { policy?: unknown; perDay?: unknown };
  if (policy === "limit") {
    return typeof perDay === "number" && Number.isInteger(perDay) && perDay >= 1 && perDay <= SEND_LIMIT_MAX ? { policy, perDay } : null;
  }
  return policy === "ask" || policy === "allow" ? { policy } : null;
}

/** What a bot without a stored policy does: ask, every time. */
export const DEFAULT_OUTBOUND_POLICY: OutboundPolicy = { policy: "ask" };

/** Drops from a stored bot's rule what `normalizeOutboundPolicy` drops, so every copy of one rule reads the same; true
 * when it changed. A rule that is not one is left as it is, and asks. */
export function trimOutboundPolicy(bot: { outbound?: OutboundPolicy }): boolean {
  const kept = bot.outbound && normalizeOutboundPolicy(bot.outbound);
  if (!kept || Object.keys(bot.outbound!).length === Object.keys(kept).length) return false;
  bot.outbound = kept;
  return true;
}

/** One app tool a connector request would run, with its arguments when the
 * request carries them. */
export interface ConnectorCall {
  slug: string;
  arguments?: unknown;
  /** The call runs code on Composio's servers (its sandbox). The person approves each such run, at every access level. */
  code?: true;
  /** The connected account a multi-execute item names (its id or alias). */
  account?: string;
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Composio's session exposes a handful of meta tools and runs the app
 * tools inside them: a multi-execute call carries a list of slugs with
 * arguments. Arbitrary workbench/bash code is opaque: it requires an
 * explicit unrestricted approval, never an inferred app or send count.
 * Search, schema lookup, and connection management run no app tools. */
export function connectorCallsIn(name: string, args: unknown): ConnectorCall[] {
  name = canonicalToolName(name);
  if (name === "COMPOSIO_MULTI_EXECUTE_TOOL") {
    const tools = isRecord(args) && Array.isArray(args.tools) ? args.tools
      : isRecord(args) && typeof args.tool_slug === "string" ? [args] : [];
    if (!tools.length) return [{ slug: "COMPOSIO_PROXY_EXECUTE", arguments: args }];
    const calls: ConnectorCall[] = [];
    for (const item of tools) {
      if (!isRecord(item)) return [{ slug: "COMPOSIO_PROXY_EXECUTE", arguments: args }];
      const named = [item.tool_slug, item.slug, item.name, item.tool].find((value) => typeof value === "string" && value);
      if (typeof named !== "string") return [{ slug: "COMPOSIO_PROXY_EXECUTE", arguments: args }];
      const slug = canonicalToolName(named);
      // Code tools named inside a batch are as opaque as a direct call to them.
      if (isCodeTool(slug)) return [{ slug: "COMPOSIO_PROXY_EXECUTE", arguments: args, code: true }];
      calls.push({
        slug,
        ...(item.arguments !== undefined ? { arguments: item.arguments } : {}),
        ...(typeof item.account === "string" && item.account.trim() ? { account: item.account.trim() } : {}),
      });
    }
    return calls;
  }
  if (isCodeTool(name)) {
    // Arbitrary code can compute tool names and repeat calls. Its app and
    // outbound count cannot be inferred from literals in the source.
    return [{ slug: "COMPOSIO_PROXY_EXECUTE", arguments: args, code: true }];
  }
  if (["COMPOSIO_SEARCH_TOOLS", "COMPOSIO_GET_TOOL_SCHEMAS", "COMPOSIO_MANAGE_CONNECTIONS", "COMPOSIO_WAIT_FOR_CONNECTIONS"].includes(name)) return [];
  if (name.startsWith("COMPOSIO_")) return [{ slug: "COMPOSIO_PROXY_EXECUTE", arguments: args }];
  return [{ slug: name, ...(args !== undefined ? { arguments: args } : {}) }];
}

/** Composio matches a tool's name in any letter case, so every check reads the name as Composio will: `gmail_send_email`
 * is GMAIL_SEND_EMAIL. A name that is not a plain tool name is left as it is. */
export function canonicalToolName(name: string): string {
  const trimmed = name.trim();
  return /^[A-Za-z0-9_]+$/.test(trimmed) && !/^mcp_/i.test(trimmed) ? trimmed.toUpperCase() : name;
}

/** A tool that runs code on Composio's servers: its sandbox tools and its code-interpreter toolkit (the same test as
 * shared/app-sandbox.ts, which the connection service shares). */
function isCodeTool(name: string): boolean {
  if (!/^\s*[\w.:/-]{1,200}\s*$/.test(name)) return false;
  const upper = name.trim().toUpperCase().replace(/[^A-Z0-9]+/g, "_");
  return /(?:^|_)COMPOSIO_REMOTE_(?:WORKBENCH|BASH|BASH_TOOL)$/.test(upper) || /(?:^|_)CODEINTERPRETER_[A-Z0-9_]+$/.test(upper);
}

const FILE_FETCH_READS = new Set(["GET", "FETCH", "READ", "RETRIEVE"]);

/** Does the tool, by its name, fetch a file (a download, an export, a mail attachment)? Composio answers such a call
 * with a link to a copy on its storage that opens without signing in, so the person approves each one, at every
 * access level. Names only: a tool not caught here still has its link withheld (server/connector-file-links.ts). */
export function returnsFileLink(name: string): boolean {
  const tokens = actionTokens(canonicalToolName(name));
  if (tokens.includes("DOWNLOAD") || tokens.includes("EXPORT") || (tokens.includes("TEMPORARY") && tokens.includes("LINK"))) return true;
  return FILE_FETCH_READS.has(tokens[0] ?? "") && tokens.some((token) => token === "ATTACHMENT" || token === "ATTACHMENTS");
}

// What a connected app's tool does is told from its name alone, and a name these rules cannot place counts as a change:
// the person is asked once too often rather than surprised. Checked against the read-only labels Composio publishes for
// its tools (outbound-app-tools.test.ts keeps the ones agents use most).

/** Read words no change starts with. */
export const APP_READ_VERBS: ReadonlySet<string> = new Set([...READ_VERBS, "QUERY", "WHO", "SHOW", "DESCRIBE", "INSPECT", "VALIDATE", "RETRIEVES", "SCRAPE", "CRAWL", "EXTRACT"]);
/** Read words that read wherever they stand (SETTINGS_GET_IMAP, NEARBY_SEARCH); a LIST or a VIEW can be the thing changed. */
export const PLAIN_READ_VERBS: ReadonlySet<string> = new Set(["GET", "FETCH", "RETRIEVE", "SEARCH"]);
/** Apps that only look things up: maps and web search. */
const LOOKUP_APPS = ["GOOGLE_MAPS_", "SERPAPI_", "TAVILY_", "COMPOSIO_SEARCH_"];
/** Words that change something even beside a read word (CALENDAR_LIST_DELETE, FIND_OR_CREATE_CONTACT). */
const CHANGE_VERBS = new Set([
  "ACCEPT", "ACTIVATE", "ADD", "APPEND", "APPLY", "APPROVE", "ARCHIVE", "ASSIGN", "ATTACH", "BLOCK", "CANCEL", "CHANGE", "CLEAR", "CLOSE",
  "COMPLETE", "CONFIRM", "CONVERT", "COPY", "CREATE", "DEACTIVATE", "DECLINE", "DELETE", "DISABLE", "DUPLICATE", "EDIT", "EMPTY", "ENABLE",
  "ENROLL", "EXECUTE", "GENERATE", "GRANT", "IMPORT", "INSERT", "INVITE", "MARK", "MERGE", "MODIFY", "MOVE", "PATCH", "POST", "PUBLISH",
  "PURGE", "PUT", "REFRESH", "REGISTER", "REJECT", "REMOVE", "RENAME", "REPLACE", "REPLY", "RESET", "RESTORE", "REVOKE", "ROTATE", "RUN",
  "SAVE", "SCHEDULE", "SEND", "SET", "SHARE", "START", "STOP", "SUBMIT", "SUBSCRIBE", "SYNC", "TRANSFER", "TRASH", "TRIGGER", "UNSUBSCRIBE",
  "UPDATE", "UPLOAD", "UPSERT", "VOID", "WATCH", "WRITE",
]);
/** Reads the rules below cannot place. */
const OTHER_APP_READS: ReadonlySet<string> = new Set([
  "GMAIL_SETTINGS_SEND_AS_GET",
  "GOOGLECALENDAR_ACL_LIST",
  "GOOGLECALENDAR_CALENDAR_LIST_LIST",
  "GOOGLECALENDAR_EVENTS_INSTANCES",
  "GOOGLECALENDAR_FREE_BUSY_QUERY",
  "GOOGLECALENDAR_SYNC_EVENTS",
  "GOOGLEDRIVE_PARSE_FILE",
  "GOOGLESHEETS_AGGREGATE_COLUMN_DATA",
  "ONE_DRIVE_ONEDRIVE_FIND_FILE",
  "ONE_DRIVE_ONEDRIVE_FIND_FOLDER",
  "ONE_DRIVE_ONEDRIVE_LIST_ITEMS",
]);
/** Named like reads, and not reads: the last three hand out links that sign, or open the person's signing account. */
const NOT_APP_READS: ReadonlySet<string> = new Set([
  "GOOGLESHEETS_FIND_REPLACE",
  "DOCUSIGN_GET_URLFOR_EMBEDDING_DOCUSIGN_UI",
  "DROPBOX_SIGN_GET_EMBEDDED_SIGN_URL",
  "DROPBOX_SIGN_GET_EMBEDDED_TEMPLATE_EDIT_URL",
]);

/** The action words of a connected app's tool. `toolkits` are the connected apps' own slugs, so an app whose name has
 * underscores (follow_up_boss) is not read as part of the action. */
function appActionWords(slug: string, toolkits: readonly string[]): string[] {
  const app = toolkits.map((toolkit) => `${toolkit.toUpperCase()}_`).filter((prefix) => slug.startsWith(prefix)).sort((a, b) => b.length - a.length)[0];
  return app ? slug.slice(app.length).split("_").filter(Boolean) : actionTokens(slug);
}

function readsApp(slug: string, words: readonly string[]): boolean {
  if (KNOWN_READ_SLUGS.has(slug) || OTHER_APP_READS.has(slug) || LOOKUP_APPS.some((app) => slug.startsWith(app))) return true;
  if (NOT_APP_READS.has(slug) || (words[0] === "CHECK" && (words[1] === "IN" || words[1] === "OUT"))) return false;
  if (APP_READ_VERBS.has(words[0] ?? "")) return !words.some((word, index) => CHANGE_VERBS.has(word) && (words[index - 1] === "AND" || words[index - 1] === "OR"));
  // The thing comes first (EVENTS_LIST, BATCH_GET): a read when nothing in the name changes anything.
  if (words.some((word) => CHANGE_VERBS.has(word))) return false;
  if (words.some((word) => PLAIN_READ_VERBS.has(word))) return true;
  return (words[0] === "BATCH" || /[^S]S$/.test(words[0] ?? "")) && words.some((word) => APP_READ_VERBS.has(word));
}

/** Does this connected-app tool wait on the person's OK? Everything but a read and the writing of a draft does: a send,
 * any other change in the app (an event, a contact, a file, a setting), and a tool that hands back a file link. */
export function asksInApp(slug: string, toolkits: readonly string[] = []): boolean {
  if (returnsFileLink(slug)) return true;
  const words = appActionWords(slug, toolkits);
  return !readsApp(slug, words) && !writesDraft(words);
}

/** The subset of a request's app tools that wait on the person's approval card unless a rule lets them go. */
export function heldCallsIn(name: string, args: unknown, toolkits: readonly string[] = []): ConnectorCall[] {
  return connectorCallsIn(name, args).filter((call) => asksInApp(call.slug, toolkits));
}

/** The subset of a request's app tools that would send something. */
export function outboundCallsIn(name: string, args: unknown): ConnectorCall[] {
  return connectorCallsIn(name, args).filter((call) => isOutboundTool(call.slug));
}
