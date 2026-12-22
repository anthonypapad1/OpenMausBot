// A save that changes how someone on a deal is reached. An email that says "our address changed" or "call me on this
// number" is how closing money gets stolen, and a bot that reads one would put it on the deal as true. So such a save waits
// on the person's card (server/routes/deals.ts), which shows what is on file beside what it would become, and the deal's
// activity keeps what was there before (server/deals/store.ts).
import type { DealParty, PartyRole } from "../../shared/deals.ts";
import { shownLine } from "../call-fields.ts";

export type DealContact = Pick<DealParty, "name" | "role" | "email" | "phone">;

export interface ContactChange {
  /** The deal's address. */
  address: string;
  /** Who is on file, or null for someone new to the deal. */
  was: DealContact | null;
  /** The same person as the save would leave them. */
  next: DealContact;
  /** Someone else on the deal whom this one could be taken for, reached another way. */
  beside: DealContact | null;
}

const FIELDS = ["email", "phone"] as const;
type Field = (typeof FIELDS)[number];
/** A closing's money goes through these two, so a new way to reach one is asked about as well as a changed one. */
const HOLDS_MONEY: ReadonlySet<PartyRole> = new Set(["title", "lender"]);
const ROLE_WORDS: Record<PartyRole, string> = {
  buyer: "buyer", seller: "seller", lender: "lender", title: "title company", listing_agent: "listing agent", buyer_agent: "buyer's agent", other: "other",
};

const nameKey = (name: string) => name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** One number however it is written: (303) 555-0142, 303.555.0142, +1 303 555 0142. */
const phoneKey = (phone: string) => phone.toLowerCase().replace(/[^\da-z]/g, "").replace(/^1(?=\d{10}(?!\d))/, "") || phone;
const KEY: Record<Field, (value: string) => string> = { email: (email) => email.toLowerCase(), phone: phoneKey };
const same = (field: Field, a: string | null, b: string | null) => (a === null || b === null ? a === b : KEY[field](a) === KEY[field](b));

/** What the person is asked about, or null for a save that needs no asking: someone new, a buyer's first phone number, or
 * the same number written another way. */
export function contactChange(address: string, was: DealContact | null, next: DealContact, others: readonly DealContact[]): ContactChange | null {
  const moved = FIELDS.filter((field) => !same(field, was?.[field] ?? null, next[field]));
  const placed = moved.length > 0 || was?.role !== next.role || nameKey(was.name) !== nameKey(next.name);
  const beside = placed && others.find((other) => (nameKey(other.name) === nameKey(next.name) || (HOLDS_MONEY.has(next.role) && other.role === next.role))
    && (other.email || other.phone) && FIELDS.some((field) => next[field] && !same(field, other[field], next[field]))) || null;
  const asks = beside || (was && moved.some((field) => was[field] || HOLDS_MONEY.has(next.role)));
  return asks ? { address, was, next, beside } : null;
}

const between = (was: string | null, next: string | null) => (was === next ? `${next} (unchanged)` : `${was ?? "none"} → ${next ?? "none"}`);

/** The card's heading and lines about it (server/outbound-requests.ts). Security: each is kept to its own line, since a
 * line break in a name or an address could pass for another of them. */
export function contactChangeCard({ address, was, next, beside }: ContactChange): { contact: string; arguments: Record<string, string> } {
  const lines: Record<string, string> = {};
  const line = (label: string, text: string) => { lines[label] = shownLine(text); };
  line("Deal", address);
  if (was && was.name !== next.name) line("Name", between(was.name, next.name));
  line("Role", was && was.role !== next.role ? between(ROLE_WORDS[was.role], ROLE_WORDS[next.role]) : ROLE_WORDS[next.role]);
  for (const [label, field] of [["Email", "email"], ["Phone", "phone"]] as const) {
    if (was?.[field] || next[field]) line(label, was ? between(was[field], next[field]) : next[field]!);
  }
  if (beside) line("Already on this deal", [`${beside.name} (${ROLE_WORDS[beside.role]})`, beside.email, beside.phone].filter(Boolean).join(", "));
  return { contact: shownLine(was ? `Change ${was.name}'s contact details` : `Add ${next.name} to this deal`), arguments: lines };
}

/** What the deal's activity keeps of it, or null where the person's email and phone stay as they were. */
export function contactChangeNote({ was, next }: ContactChange): string | null {
  if (!was) return null;
  const said = FIELDS.filter((field) => !same(field, was[field], next[field])).map((field) => {
    const old = was[field], now = next[field];
    return !now ? `removed ${was.name}'s ${field} (${old})` : old ? `changed ${was.name}'s ${field} from ${old} to ${now}` : `added ${was.name}'s ${field} (${now})`;
  }).join(", and ");
  return said ? shownLine(`${said[0]!.toUpperCase()}${said.slice(1)}.`) : null;
}
