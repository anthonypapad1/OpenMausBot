// What an app call will do, in lines a person can check before they allow it (server/outbound-requests.ts puts them on
// the card): who it goes to and its subject first, then its short details, then each message in full. The person approves
// what they read here, so anything left out is counted, never dropped in silence.

/** The most characters shown of one message; server/outbound-requests.ts gives each call of a batch a smaller share. */
export const TEXT_SHOWN_MAX = 8_000;
const FIELD_SHOWN_MAX = 400;
const NESTED_MAX = 5;

const isRecord = (value: unknown): value is Record<string, unknown> => Boolean(value) && typeof value === "object" && !Array.isArray(value);

/** The fields that say who gets it and what it is about, under one name whichever app they come from. */
const FIRST: ReadonlyArray<readonly [name: string, keys: readonly string[]]> = [
  ["From", ["from", "from_email", "from_address"]],
  ["To", ["to", "recipient_email", "to_email", "to_emails", "to_address", "recipient", "recipients", "to_recipients"]],
  ["Also to", ["extra_recipients"]],
  ["Cc", ["cc", "cc_emails", "cc_recipients"]],
  ["Bcc", ["bcc", "bcc_emails", "bcc_recipients"]],
  ["Subject", ["subject", "email_subject"]],
];
/** The fields that are the message itself. */
const MESSAGE = new Set(["body", "message_body", "message", "text", "markdown_text", "comment", "additional_text", "content", "html", "html_body", "body_html"]);
const IS_HTML = new Set(["is_html", "ishtml"]);
/** Bytes written as text (an inline picture): nobody reads these, and they push what matters off the card. */
const DATA = /^[A-Za-z0-9+/_-]{1000,}={0,2}$/;
export const dataNote = (text: string): string | null => (DATA.test(text) ? `(${text.length.toLocaleString("en-US")} characters of data)` : null);
/** Characters that reorder or hide what is shown. */
// eslint-disable-next-line no-control-regex
const TRICKS = /[\u0000-\u0008\u000b-\u001f\u007f\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/g;

const snake = (key: string) => key.replace(/([a-z0-9])([A-Z])/g, "$1_$2").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, "_").replace(/^_+|_+$/g, "");
const named = (key: string) => { const words = snake(key).replace(/_/g, " "); return words ? words[0]!.toUpperCase() + words.slice(1) : key; };
const oneLine = (text: string) => text.replace(/\s+/g, " ").trim();

export function cut(text: string, max: number): string {
  if (text.length <= max) return text;
  return `${text.slice(0, max).trimEnd()}… (${(text.length - max).toLocaleString("en-US")} more characters not shown)`;
}

/** Text as one line of the card, with nothing in it that hides or reorders the rest. */
export const shownLine = (text: string): string => cut(oneLine(text.replace(TRICKS, "")), FIELD_SHOWN_MAX);

function plain(value: unknown, depth = 0): string {
  if (value === null || value === undefined || value === "") return "(empty)";
  if (typeof value === "boolean") return value ? "Yes" : "No";
  if (typeof value === "string") return dataNote(value) ?? value;
  if (typeof value !== "object") return String(value);
  if (depth === NESTED_MAX) return JSON.stringify(value);
  const list = Array.isArray(value) ? value.map((one) => plain(one, depth + 1)) : Object.entries(value).map(([key, one]) => `${named(key)}: ${plain(one, depth + 1)}`);
  return list.length ? list.join(Array.isArray(value) && value.some((one) => typeof one === "object") ? "; " : ", ") : "(empty)";
}

const ENTITIES: Record<string, string> = {
  amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", mdash: "\u2014", ndash: "\u2013", hellip: "\u2026", bull: "\u2022",
  lsquo: "\u2018", rsquo: "\u2019", ldquo: "\u201c", rdquo: "\u201d", copy: "\u00a9", reg: "\u00ae", trade: "\u2122", middot: "\u00b7",
};
const decoded = (text: string) => text.replace(/&(?:#(\d{1,7})|#[xX]([0-9a-fA-F]{1,6})|([a-zA-Z]{2,8}));/g, (all, decimal?: string, hex?: string, name?: string) => {
  if (name) return ENTITIES[name] ?? all;
  const code = decimal ? Number(decimal) : Number.parseInt(hex!, 16);
  return code > 0 && code <= 0x10ffff && !(code >= 0xd800 && code <= 0xdfff) ? String.fromCodePoint(code) : all;
});

/** Parts of an HTML message no mail app shows as text. */
const UNREAD_TAGS = new Set(["style", "script", "title"]);
const BREAKS: Record<string, string> = { br: "\n", p: "\n\n", div: "\n", tr: "\n", table: "\n", ul: "\n", ol: "\n", blockquote: "\n", h1: "\n\n", h2: "\n\n", h3: "\n\n", h4: "\n\n", h5: "\n\n", h6: "\n\n", td: " ", th: " " };

/** An HTML message as a person would read it, with each link's address beside its words and each picture marked. Text the
 * HTML hides from view is shown too. One pass, so a long or broken message costs no more than its length. */
export function htmlText(html: string): string {
  const lower = html.toLowerCase();
  let out = "";
  let link: { to: string; from: number } | null = null;
  const closeLink = () => {
    if (!link) return;
    const said = oneLine(out.slice(link.from));
    const { to } = link;
    link = null;
    if (to && said !== to && `mailto:${said}` !== to && `tel:${said}` !== to) out += ` (${to})`;
  };
  for (let at = 0; at < html.length;) {
    const open = html.indexOf("<", at);
    out += decoded(html.slice(at, open < 0 ? undefined : open)).replace(/\s+/g, " ");
    if (open < 0) break;
    if (html.startsWith("<!--", open)) {
      const end = html.indexOf("-->", open + 4);
      at = end < 0 ? html.length : end + 3;
      continue;
    }
    const close = html.indexOf(">", open);
    const tag = close < 0 ? null : /^<(\/?)([a-z][a-z0-9]*)/.exec(lower.slice(open, open + 24));
    if (close < 0 || (!tag && html[open + 1] !== "!" && html[open + 1] !== "/")) {
      // A bare "<" is text ("under < 30 days").
      out += "<";
      at = open + 1;
      continue;
    }
    at = close + 1;
    if (!tag) continue;
    const [, ends, name] = tag as unknown as [string, string, string];
    if (UNREAD_TAGS.has(name) && !ends) {
      const end = lower.indexOf(`</${name}`, at);
      const after = end < 0 ? -1 : html.indexOf(">", end);
      at = after < 0 ? html.length : after + 1;
    } else if (name === "a") {
      closeLink();
      const to = ends ? null : /\shref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'>]+))/i.exec(html.slice(open, close));
      if (to) link = { to: decoded(to[1] ?? to[2] ?? to[3] ?? "").trim(), from: out.length };
    } else if (name === "img") out += "[picture]";
    else if (name === "li" && !ends) out += "\n- ";
    else if (Object.hasOwn(BREAKS, name) && (ends || name === "br")) out += BREAKS[name];
  }
  closeLink();
  return out.split("\n").map((line) => line.replace(/ {2,}/g, " ").trim()).join("\n").replace(/\n{3,}/g, "\n\n").trim();
}

/** The call's arguments as those lines. `code`: the arguments of a code run, shown exactly as they are. */
export function callFields(args: unknown, options: { textMax?: number; code?: boolean } = {}): string {
  if (args === undefined) return "";
  const textMax = options.textMax ?? TEXT_SHOWN_MAX;
  if (!isRecord(args)) return cut(plain(args), textMax);
  const left = new Map(Object.entries(args).filter(([, value]) => value !== undefined));
  const html = [...left].some(([key, value]) => IS_HTML.has(snake(key)) && value === true);
  const lines: string[] = [];
  const messages: Array<{ name: string; text: string; html: boolean }> = [];
  const line = (name: string, value: string) => lines.push(`${name}: ${shownLine(value)}`);

  if (!options.code) {
    for (const [name, keys] of FIRST) {
      for (const [key, value] of left) {
        if (!keys.includes(snake(key))) continue;
        left.delete(key);
        const said = plain(value);
        if (said !== "(empty)") line(name, said);
      }
    }
    for (const [key, value] of left) if (IS_HTML.has(snake(key)) || (snake(key) === "user_id" && value === "me")) left.delete(key);
  }
  for (const [key, value] of left) {
    const isMessage = !options.code && MESSAGE.has(snake(key));
    if (typeof value === "string" && value && (options.code || isMessage || ((value.length > FIELD_SHOWN_MAX || value.includes("\n")) && !DATA.test(value)))) {
      const rich = !options.code && isMessage && (html || snake(key).includes("html"));
      messages.push({ name: isMessage ? "" : named(key), text: (options.code ? value : (rich ? htmlText(value) : value).replace(TRICKS, "")).trim(), html: rich });
    } else line(named(key), plain(value));
  }
  // A rich copy of a message that says the same as its plain one is shown once.
  const same = new Set<string>();
  const texts = messages.flatMap(({ name, text, html: rich }) => {
    const said = oneLine(text);
    if (rich && same.has(said)) return [];
    same.add(said);
    const heading = name || (messages.some((one) => !one.html && one.name === "") && rich ? "Formatted copy" : "");
    return [`${heading ? `${heading}:\n` : ""}${cut(text || "(empty)", textMax)}`];
  });
  return [lines.join("\n"), ...texts].filter(Boolean).join("\n\n");
}
