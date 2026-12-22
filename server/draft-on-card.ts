// Sending a saved draft names only its id, which tells the person nothing. The card for it shows the draft itself: who it
// goes to and what it says, read from the app just before the card, and once more after the OK (server/outbound-hold.ts),
// so what goes out is what they read.
import { gmailBodyFromData, OUTLOOK_MESSAGE_TOOL, toolData } from "./connected-reads.ts";
import { callFields } from "./call-fields.ts";
import { parseMcpResponse } from "./connector-tools-list.ts";
import type { CardCall } from "./outbound-requests.ts";

const READ_ID = "corso-draft-read";
/** Short: the read before the card and the one after the OK both come out of the relay's ten minutes (server/connector-proxy.ts). */
const READ_TIMEOUT_MS = 15_000;
const GMAIL_DRAFT_TOOL = "GMAIL_GET_DRAFT";

/** One frame through the connected-apps relay, as the bot whose call waits. */
export type DraftRelay = (frame: unknown, signal: AbortSignal) => Promise<{ status: number; bytes: Uint8Array }>;

type Fields = Record<string, unknown>;
const record = (value: unknown): Fields | undefined => (value && typeof value === "object" && !Array.isArray(value) ? value as Fields : undefined);

function gmailDraft(data: unknown): Fields {
  const top = record(data);
  const draft = record(top?.response_data) ?? top;
  const message = record(draft?.message) ?? draft;
  const headers = record(message?.payload)?.headers;
  const header = (name: string) => (Array.isArray(headers) ? headers : []).map(record).find((one) => typeof one?.name === "string" && one.name.toLowerCase() === name)?.value;
  return { to: header("to"), cc: header("cc"), bcc: header("bcc"), subject: header("subject"), ...bodyOf(gmailBodyFromData({ message })) };
}

function outlookDraft(data: unknown): Fields {
  const top = record(data);
  const message = record(top?.message) ?? record(top?.response_data) ?? top;
  const people = (list: unknown) => (Array.isArray(list) ? list : []).map((one) => record(record(one)?.emailAddress)?.address).filter((one) => typeof one === "string");
  const body = record(message?.body);
  if (typeof body?.content !== "string") throw new Error("the draft had no text to read");
  return { to: people(message?.toRecipients), cc: people(message?.ccRecipients), bcc: people(message?.bccRecipients), subject: message?.subject, body: body.content, is_html: String(body.contentType).toLowerCase() === "html" };
}

/** Gmail answers with the plain part where the draft has one, else the HTML one. */
const bodyOf = (text: string): Fields => ({ body: text, is_html: /^\s*<(?:!doctype|html|div|p|table|span|br)\b/i.test(text) });

const DRAFT_SENDS: Record<string, { app: string; key: string; read: string; args: Fields; fields: (data: unknown) => Fields }> = {
  GMAIL_SEND_DRAFT: { app: "Gmail", key: "draft_id", read: GMAIL_DRAFT_TOOL, args: { format: "full" }, fields: gmailDraft },
  OUTLOOK_SEND_DRAFT: { app: "Outlook", key: "message_id", read: OUTLOOK_MESSAGE_TOOL, args: {}, fields: outlookDraft },
};

export const sendsDraft = (call: Pick<CardCall, "slug">): boolean => Object.hasOwn(DRAFT_SENDS, call.slug);

/** `calls` with each draft send showing the draft it names, or saying plainly that it could not be read. */
export async function withDraftsShown(calls: CardCall[], relay: DraftRelay): Promise<CardCall[]> {
  return Promise.all(calls.map(async (call) => {
    const draft = DRAFT_SENDS[call.slug];
    if (!draft) return call;
    const args = record(call.arguments);
    try {
      const id = args?.[draft.key];
      if (typeof id !== "string" || !id) throw new Error("the call names no draft");
      const read = { ...draft.args, [draft.key]: id, ...(typeof args?.user_id === "string" ? { user_id: args.user_id } : {}) };
      const answer = await relay({
        jsonrpc: "2.0", id: READ_ID, method: "tools/call",
        params: { name: "COMPOSIO_MULTI_EXECUTE_TOOL", arguments: { tools: [{ tool_slug: draft.read, arguments: read, ...(call.account ? { account: call.account } : {}) }] } },
      }, AbortSignal.timeout(READ_TIMEOUT_MS));
      if (answer.status !== 200) throw new Error(`HTTP ${answer.status}`);
      return { ...call, shown: callFields(draft.fields(toolData(draft.read, parseMcpResponse(new TextDecoder().decode(answer.bytes), READ_ID)))) };
    } catch (error) {
      console.warn(`[connectors] the draft a send names could not be read for its card: ${error instanceof Error ? error.message : String(error)}`);
      return { ...call, shown: `Corso could not read this draft, so it can't show you what it says. Check it in ${draft.app} before you allow this.` };
    }
  }));
}
