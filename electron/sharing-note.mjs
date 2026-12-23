// What a session note may hold when it leaves this computer. Security: chats hold clients' details and an AI wrote the
// note, so the filter fails closed. It takes out what it recognises (names this app knows, emails, phones, links, prices,
// addresses, files, numbers); then every word left must be on a list of plain words, or the whole note is dropped.
import { noteWord } from "./sharing-words.mjs";
import { sharedEngine } from "./sharing-events.mjs";

export const NOTE_OUTCOMES = Object.freeze(["worked", "partly", "stuck"]);
export const NOTE_JOBS = Object.freeze([
  "email", "calendar", "listing", "contract", "deadlines", "marketing", "research", "documents", "spreadsheet", "browser", "setup", "planning", "other",
]);
const MAX_TEXT = 600;
const MIN_WORDS = 4;
/** A note with more taken out than this was about a client, not about how the session went. */
const MAX_REMOVED = 3;
const REMOVED = "[removed]";

const STREET = "(?:street|st|avenue|ave|road|rd|drive|dr|lane|ln|court|ct|circle|cir|boulevard|blvd|way|place|pl|terrace|ter|trail|trl|parkway|pkwy|highway|hwy|loop|row|square|sq)";
const PATTERNS = [
  /\b(?:https?:\/\/|www\.)\S+/gi,
  /\S+@\S+/g,
  /\b[\w-]+(?:\.[\w-]+)*\.(?:com|net|org|io|ai|co|us|realtor|homes|house|info|biz|dev|app)\b(?:\/\S*)?/gi,
  /(?:~|\b[A-Z]:)?[\\/](?:[\w .-]+[\\/])+[\w.-]*/gi,
  /\b[\w-]+(?:\.[\w-]+)*\.(?:pdf|docx?|xlsx?|csv|txt|png|jpe?g|heic|zip|pages|numbers|key|pptx?|eml|html?|md|json)\b/gi,
  new RegExp(String.raw`\b\d{1,6}[a-z]?\s+(?:[nsew]\.?\s+|north\s+|south\s+|east\s+|west\s+)?(?:[\w'.-]+\s+){1,4}?${STREET}\b\.?(?:\s*(?:#|apt|unit|suite|ste)\.?\s*[\w-]+)?`, "gi"),
  /(?:[$€£]|\busd\s?)\s?\d(?:[\d,.]*\d)?(?:\s?(?:k|m|mm|thousand|million))?\b/gi,
  /\b\d[\d,.]*\s?(?:k|dollars|thousand|million)\b/gi,
  /(?:\+?\d{1,3}[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/g,
  /\b(?:mls|file|case|order|loan|escrow|transaction|contract|invoice|parcel)\s*(?:#|no\.?|number|id)?\s*:?\s*#?\s*[a-z]{0,4}-?\d[\w-]*/gi,
  /#\s?\w+/g,
  /\b\d{1,2}[/.-]\d{1,2}(?:[/.-]\d{2,4})?\b/g,
  /\b\d{1,2}:\d{2}\s?(?:am|pm)?\b/gi,
];

const escaped = text => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** The text with what it recognised taken out, or null when anything it does not know is left. */
export function filterNoteText(text, names = []) {
  if (typeof text !== "string") return null;
  let left = text.normalize("NFKC").replace(/[\u2018\u2019]/g, "'").replace(/[\u2013\u2014]/g, ", ").replace(/\s+/g, " ").trim();
  if (!left || left.length > MAX_TEXT) return null;
  const known = [...new Set(names.filter(name => typeof name === "string").map(name => name.trim()).filter(name => name.length >= 2))]
    .sort((a, b) => b.length - a.length).slice(0, 2_000);
  for (const name of known) {
    left = left.replace(new RegExp(String.raw`(?<![\p{L}\p{N}])${escaped(name)}(?:'s)?(?![\p{L}\p{N}])`, "giu"), REMOVED);
  }
  for (const pattern of PATTERNS) left = left.replace(pattern, REMOVED);
  const words = left.split(REMOVED).join(" \u0000 ").split(/[\s/,;:.!?()"-]+/).filter(Boolean);
  if (words.filter(word => word === "\u0000").length > MAX_REMOVED) return null;
  if (words.length < MIN_WORDS) return null;
  let sentenceStart = true;
  for (const part of left.split(REMOVED).join(" \u0000 ").split(/\s+/).filter(Boolean)) {
    const starts = sentenceStart;
    sentenceStart = /[.!?]["')]?$/.test(part);
    for (const word of part.split(/[/,;:.!?()"-]+/).filter(Boolean)) {
      if (word === "\u0000" || /^\d{1,2}$/.test(word)) continue;
      const lower = word.toLowerCase();
      if (!noteWord(lower)) return null;
      const plain = word === lower || word === "I" || word === "AI" || word === "PDF" || (starts && word.slice(1) === lower.slice(1));
      if (!plain) return null;
    }
  }
  return left;
}

/** A note ready to share, or null when it must be dropped. `names`: every name this app knows (Desks, people, files, deals). */
export function shareableNote({ engine, outcome, job, text } = {}, names = []) {
  if (!NOTE_OUTCOMES.includes(outcome)) return null;
  const filtered = filterNoteText(text, names);
  if (!filtered) return null;
  return { engine: sharedEngine(engine), outcome, job: NOTE_JOBS.includes(job) ? job : "other", text: filtered };
}
