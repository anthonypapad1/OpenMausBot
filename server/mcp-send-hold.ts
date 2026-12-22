// A send through a service the person added (AgentMail, Vapi, an MCP server of their own) waits on the same card as one
// through a connected app. Corso's own pass-through asks before it hands the call on: the gate (mcp-gate.ts) for a
// server that runs on this computer, the remote proxy (mcp-remote-proxy.ts) for one reached by address, whichever stands
// next to the server, so a call is asked about once whatever engine makes it. The app shows the card and answers
// (host/service-sends-host.ts); shared/service-sends.ts says which calls ask. This module runs inside spawned proxies:
// it imports nothing heavy.
import { request as httpRequest } from "node:http";
import { request as httpsRequest } from "node:https";

import { dataNote, cut } from "./call-fields.ts";
import type { HeldRefusal } from "./held-refusal.ts";

export const SERVICE_SEND_PATH = "/api/internal/service-send";
export const GATE_SENDS_ENV = "OMB_GATE_SENDS";
export const REMOTE_MCP_SENDS_ENV = "OMB_REMOTE_MCP_SENDS";
/** The card waits nine minutes (OUTBOUND_HOLD_MS, server/outbound-hold.ts), so its answer comes before this gives up.
 * Written out rather than imported, since the hold loads the whole store; mcp-send-hold.test.ts holds it to the constant. */
export const SERVICE_SEND_WAIT_MS = 9 * 60_000 + 20_000;
/** Far more of one text than the card shows (server/call-fields.ts). A request to the app holds one megabyte. */
const TEXT_ASKED_MAX = 100_000;
const BODY_MAX = 900 * 1024;

export interface SendsMount {
  /** The service's name in Corso, which the card shows. */
  server: string;
  harnessUrl: string;
  token: string;
  /** How long the service has to answer a call: set for an engine whose own limit had to outlast the card. */
  callMs?: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** Present but unreadable throws: a mount told to ask never silently stops asking. */
export function parseSendsMount(raw: string | undefined): SendsMount | undefined {
  if (raw === undefined) return undefined;
  const invalid = () => new Error("invalid send approval configuration");
  let value: unknown;
  try { value = JSON.parse(raw); } catch { throw invalid(); }
  if (!isRecord(value) || typeof value.server !== "string" || !value.server
    || typeof value.harnessUrl !== "string" || typeof value.token !== "string" || !value.token
    || (value.callMs !== undefined && !(typeof value.callMs === "number" && value.callMs > 0 && value.callMs <= 24 * 60 * 60_000))) throw invalid();
  try {
    if (!["http:", "https:"].includes(new URL(value.harnessUrl).protocol)) throw invalid();
  } catch { throw invalid(); }
  return { server: value.server, harnessUrl: value.harnessUrl, token: value.token, ...(value.callMs === undefined ? {} : { callMs: value.callMs }) };
}

const NOT_ASKED = "Corso did not send this, because it could not ask the person first. Do not try it again now. Put exactly what you would "
  + "have sent in your reply, so the person can say yes to it in this chat.";

/** The call as the app is asked about it, without what no card shows: a file or a picture written as text. */
function askBody(server: string, tool: string, args: unknown): string {
  return JSON.stringify({ server, tool, arguments: args }, (_key, value: unknown) => typeof value !== "string" ? value
    : dataNote(value) ?? cut(value.replace(/(;base64,)[A-Za-z0-9+/=]{200,}/g, "$1"), TEXT_ASKED_MAX));
}

/** Asks the app whether this call may go. Null: it may. Otherwise what the bot is told in the service's place. Security:
 * only the app's plain yes lets a call go; an answer that is missing, late or unreadable is a no. */
export function askToSend(mount: SendsMount, call: { tool: string; arguments: unknown }, signal: AbortSignal, waitMs = SERVICE_SEND_WAIT_MS): Promise<HeldRefusal | null> {
  return new Promise((resolve) => {
    const refuse = () => resolve({ text: NOT_ASKED, settled: true });
    let url: URL;
    let body: string;
    try {
      url = new URL(SERVICE_SEND_PATH, mount.harnessUrl);
      body = askBody(mount.server, call.tool, call.arguments ?? {});
    } catch { return refuse(); }
    if (Buffer.byteLength(body) > BODY_MAX) return resolve({ text: "Corso did not send this: it is too long to show the person in full, and they approve each send by reading it. Make it shorter, or send it in parts." });
    // node:http rather than fetch: the app is on loopback, and an engine's environment may switch on Node's env proxy for fetch.
    const post = url.protocol === "https:" ? httpsRequest : httpRequest;
    const request = post(url, {
      method: "POST",
      headers: { authorization: `Bearer ${mount.token}`, "content-type": "application/json", "content-length": String(Buffer.byteLength(body)) },
      timeout: waitMs, signal,
    }, (response) => {
      let text = "";
      response.setEncoding("utf8");
      response.on("data", (chunk: string) => { text += chunk; });
      response.on("error", refuse);
      response.on("end", () => {
        try {
          const answer: unknown = JSON.parse(text);
          if (response.statusCode === 200 && isRecord(answer)) {
            if (answer.ok === true) return resolve(null);
            if (typeof answer.text === "string" && answer.text) return resolve({ text: answer.text, ...(answer.settled === true ? { settled: true } : {}) });
          }
        } catch {}
        refuse();
      });
    });
    request.on("timeout", () => { request.destroy(); });
    request.on("error", refuse);
    request.end(body);
  });
}
