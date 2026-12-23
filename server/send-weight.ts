// What a send or a change counts for under a daily limit (server/send-limit.ts): one for each address or number a message,
// call or invitation goes to, one for a post, one for any other change in an app. Security: only what the call itself
// spells out is counted. A payment, a signature or a deletion always asks, and so does anything whose reach can't be told
// from the call: a list, a group, a channel, a saved draft, or a field these rules don't know. The person is asked once
// too often rather than surprised.
import { deletesThroughService } from "../shared/service-sends.ts";
import { isOutboundTool } from "../shared/outbound.ts";
import type { CardCall } from "./outbound-requests.ts";
import { sendsDraft } from "./draft-on-card.ts";

export type SendWeight = { count: number } | { asks: "always" | "unknown" };

const words = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, "$1_$2").replace(/([A-Z])([A-Z][a-z])/g, "$1_$2").toUpperCase().split(/[^A-Z0-9]+/).filter(Boolean);
const key = (name: string) => words(name).join("_").toLowerCase();
const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

const MONEY = /^(?:PAY|PAYS|PAYMENT|PAYMENTS|PAYOUT|PAYOUTS|PAID|PAYPAL|REFUND|REFUNDS|CHARGE|CHARGES|TRANSFER|TRANSFERS|BUY|PURCHASE|PURCHASES|INVOICE|INVOICES|ORDER|ORDERS|CHECKOUT|WITHDRAW|WITHDRAWAL|DEPOSIT|WIRE|DONATE|DONATION|FUND|FUNDS|TOPUP|SUBSCRIPTION|SUBSCRIPTIONS|BID|BIDS|OFFER|OFFERS|BILL|BILLS|ESCROW|STRIPE|SQUARE|VENMO|ZELLE|PLAID|COINBASE|AGENTCARD|TRANSACTION|TRANSACTIONS)$/;
const SIGNING = /^(?:SIGN|SIGNS|ESIGN|SIGNATURE|SIGNATURES|SIGNER|SIGNERS|ENVELOPE|ENVELOPES|DOCUSIGN|HELLOSIGN|PANDADOC|SIGNNOW|SIGNWELL|SIGNATURELY|SIGNREQUEST|BOLDSIGN|DOTLOOP|SKYSLOPE|AUTHENTISIGN|NOTARIZE)$/;
const DELETION = /^(?:DELETE|DELETES|DELETED|DELETION|REMOVE|REMOVES|TRASH|PURGE|ERASE|WIPE|DESTROY|DISCARD|DROP|EMPTY|CLEAR|VOID|CANCEL|REVOKE|UNSHARE)$/;
/** Runs, or reaches, whatever its arguments say, or many at once. */
const OPEN_ENDED = /^(?:BATCH|BULK|MASS|ALL|EVERYONE|MANY|MULTIPLE|MULTI|BROADCAST|BROADCASTS|CAMPAIGN|CAMPAIGNS|NEWSLETTER|SEQUENCE|SEQUENCES|AUDIENCE|EXECUTE|RUN|INVOKE|DISPATCH|TRIGGER|PERFORM|API|HTTP|ENDPOINT|WORKFLOW|WEBHOOK|TOOL|FUNCTION|PROXY)$/;
const POSTS = /^(?:POST|POSTS|PUBLISH|TWEET|RETWEET|COMMENT|COMMENTS|REEL|STORY)$/;
const MESSAGES = /^(?:MESSAGE|MESSAGES|CHAT|DM|EMAIL|EMAILS|MAIL|SMS|MMS|TEXT|CALL|CALLS|VOICEMAIL|FAX|LETTER|INVITE|INVITES|INVITATION|THREAD)$/;
const EVENTS = /^(?:EVENT|EVENTS|MEETING|MEETINGS|APPOINTMENT|APPOINTMENTS|SHOWING|SHOWINGS|TOUR|TOURS|BOOKING|BOOKINGS)$/;
const SHARES = /^(?:SHARE|SHARES|SHARING|PERMISSION|PERMISSIONS|ACL|MEMBER|MEMBERS|GUEST|GUESTS|ATTENDEE|ATTENDEES)$/;
const EVENT_CHANGES = /^(?:UPDATE|PATCH|EDIT|MODIFY|MOVE|RESCHEDULE|CHANGE)$/;

/** Fields that say who gets it, whichever app they come from. */
const RECIPIENTS = new Set([
  "to", "cc", "bcc", "recipient", "recipients", "recipient_email", "recipient_emails", "extra_recipients", "to_email", "to_emails", "to_address", "to_addresses",
  "to_recipients", "cc_recipients", "bcc_recipients", "cc_emails", "bcc_emails", "to_number", "to_phone", "to_phone_number", "phone", "phone_number", "phone_numbers",
  "email", "emails", "email_address", "attendees", "guests", "invitees", "customer", "customers", "customer_number",
]);
/** Fields that name the sender, or hold what is said. */
const NOT_RECIPIENTS = new Set([
  "from", "from_email", "from_address", "from_number", "from_name", "sender", "sender_email", "reply_to", "user_id", "account", "account_id", "inbox_id", "calendar_id", "organizer",
  "subject", "email_subject", "body", "message_body", "text", "message", "markdown_text", "comment", "content", "html", "html_body", "body_html", "additional_text",
  "title", "name", "caption", "description", "summary", "note", "notes", "location", "first_message", "url", "link", "links",
]);
const ATTACHED = new Set(["attachment", "attachments", "files", "media", "images", "inline_images", "tags"]);
/** A field that names a list, a group or a place many people read. */
const AUDIENCE = /(?:^|_)(?:list|lists|group|groups|segment|segments|audience|campaign|broadcast|distribution|everyone|all|channel|channels|chat|room|space|team|workspace|contacts?|leads?|members?)(?:_|$)/;
/** A field that tells a tool in free words what to do, or carries a whole message these rules can't read. */
const FREE = new Set(["instructions", "instruction", "prompt", "query", "raw", "mime", "eml", "script", "code", "template_data"]);
const REPEATS = /(?:^|_)(?:repeat|recurring|recurrence|cron|rrule|frequency)(?:_|$)/;
const EMAIL = /[^\s<>,;:"'()[\]]+@[^\s<>,;:"'()[\]]+/g;
const PHONE = /^\+?[\d\s().-]{7,20}$/;
const FALSE = /^(?:false|no|none|never|off|externalonly)?$/i;
const truthy = (value: unknown) => typeof value === "string" ? !FALSE.test(value.trim()) : Array.isArray(value) ? value.length > 0 : Boolean(value);

/** How many people one recipient field names, or null when that can't be told. */
function people(value: unknown): number | null {
  if (value === undefined || value === null || value === "") return 0;
  if (Array.isArray(value)) {
    let total = 0;
    for (const one of value) {
      const count = people(one);
      if (!count) return null;
      total += count;
    }
    return total;
  }
  if (typeof value === "string") {
    if (/[\r\n]/.test(value)) return null;
    const parts = value.replace(/"[^"]*"/g, "").split(/[,;]/).map((part) => part.trim());
    return parts.every((part) => PHONE.test(part) || part.match(EMAIL)?.length === 1) ? parts.length : null;
  }
  if (!isRecord(value)) return null;
  // One person as an object: {email, name}, or Outlook's {emailAddress: {address}}.
  const named = Object.entries(value).filter(([name]) => ["email", "address", "email_address", "phone", "phone_number", "number"].includes(key(name)));
  if (named.length !== 1) return null;
  const count = people(named[0]![1]);
  return count === 1 ? 1 : null;
}

interface Reach {
  /** The addresses and numbers the call names, and whether some of who it goes to can't be told. */
  people: number;
  somebody: boolean;
  /** It may do more than one thing, or open something to anyone, whatever kind of call it is. */
  more: boolean;
  deletes: boolean;
  notifies: boolean;
}

const DELETING_FIELD = /^(?:delete|deleted|remove|trash|trashed|void|voided|purge|clear|cancel|cancell?ed)(?:_|$)/;
const MOVING_FIELD = /^remove_(?:label|parent)/;

function look(args: unknown, reach: Reach, message: boolean, depth = 0): void {
  if (depth > 6) { reach.more = true; return; }
  if (Array.isArray(args)) {
    // Several records in one call are several changes.
    if (args.filter(isRecord).length > 1) reach.more = true;
    for (const one of args) if (typeof one === "object") look(one, reach, message, depth + 1);
    return;
  }
  if (!isRecord(args)) return;
  for (const [given, value] of Object.entries(args)) {
    const name = key(given);
    const said = !NOT_RECIPIENTS.has(name) && typeof value === "string" ? value.trim() : "";
    if (DELETING_FIELD.test(name) && !MOVING_FIELD.test(name) && truthy(value)) reach.deletes = true;
    if (/^(?:trash|deleted|cancell?ed|voided)$/i.test(said)) reach.deletes = true;
    if (Array.isArray(value) && name.includes("label") && !MOVING_FIELD.test(name) && value.some((one) => /^trash$/i.test(String(one)))) reach.deletes = true;
    if (RECIPIENTS.has(name)) {
      const count = people(value);
      if (count === null) reach.somebody = true;
      else reach.people += count;
      continue;
    }
    if (ATTACHED.has(name)) continue;
    if ((FREE.has(name) && truthy(value)) || /^(?:anyone|everyone|domain|public|group|channel)$/i.test(said)) reach.more = true;
    if (/^(?:send|notify)(?:_|$)/.test(name) && truthy(value)) reach.notifies = true;
    if (message && truthy(value) && (AUDIENCE.test(name) || REPEATS.test(name) || /^(?:reply_all|amount|currency|price|total)$/.test(name))) reach.somebody = true;
    if (said.match(EMAIL) || (name.endsWith("subject") && /[\r\n]/.test(String(value)))) reach.somebody = true;
    if (typeof value === "object") look(value, reach, message, depth + 1);
  }
}

function weigh(call: CardCall): SendWeight {
  const name = words(call.slug);
  const has = (set: RegExp) => name.some((word) => set.test(word));
  if (has(MONEY) || has(SIGNING) || has(DELETION)) return { asks: "always" };
  if (call.service && deletesThroughService(call.slug.split("__").slice(2).join("__"), call.arguments)) return { asks: "always" };
  const invites = has(EVENTS);
  const post = has(POSTS) && !has(MESSAGES);
  const message = !post && !invites && (has(MESSAGES) || call.service === true || isOutboundTool(call.slug));
  const reach: Reach = { people: 0, somebody: false, more: false, deletes: false, notifies: false };
  look(call.arguments, reach, message);
  if (reach.deletes) return { asks: "always" };
  if (reach.more || has(OPEN_ENDED) || sendsDraft(call) || (call.arguments !== undefined && !isRecord(call.arguments))) return { asks: "unknown" };
  // Changing an event tells everyone already invited to it, and the call doesn't say who they are.
  if (invites && has(EVENT_CHANGES) && reach.people === 0) return { asks: "unknown" };
  if (message && reach.people === 0) return { asks: "unknown" };
  // An address in a contact or a row is what the change is about, not someone it goes to.
  if (!message && !invites && !post && !reach.notifies && !has(SHARES)) return { count: 1 };
  if (reach.somebody || (reach.notifies && reach.people === 0)) return { asks: "unknown" };
  return { count: Math.max(1, reach.people) };
}

/** What a whole call counts for. A batch goes out as one, so it counts together and asks when any part of it would. */
export function sendWeight(calls: readonly CardCall[], opaque: boolean): SendWeight {
  let count = 0;
  let unknown = opaque || calls.length === 0;
  for (const call of calls) {
    const weight = weigh(call);
    if ("count" in weight) count += weight.count;
    else if (weight.asks === "always") return weight;
    else unknown = true;
  }
  return unknown ? { asks: "unknown" } : { count };
}
