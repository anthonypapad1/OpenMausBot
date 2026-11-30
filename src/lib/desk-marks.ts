import { ClipboardCheck, Compass, FileText, House, Inbox, KeyRound, Megaphone, UserRound, Wrench, type LucideIcon } from "lucide-react";

/** A Desk's fixed look: one colour (a --desk-* token of src/styles.css) and one glyph, the same in every place it appears. */
export interface DeskMark {
  color: "indigo" | "sky" | "coral" | "graphite" | "stone";
  Glyph: LucideIcon;
}

const MARKS: Record<string, DeskMark> = {
  "deal desk": { color: "indigo", Glyph: FileText },
  "listing desk": { color: "sky", Glyph: House },
  "marketing desk": { color: "coral", Glyph: Megaphone },
  "inbox desk": { color: "graphite", Glyph: Inbox },
  "compliance desk": { color: "stone", Glyph: ClipboardCheck },
  "office compliance desk": { color: "stone", Glyph: ClipboardCheck },
  "lease desk": { color: "sky", Glyph: KeyRound },
  "maintenance desk": { color: "coral", Glyph: Wrench },
  "owner desk": { color: "indigo", Glyph: UserRound },
  "my move desk": { color: "indigo", Glyph: Compass },
};

export function deskMark(name: string | undefined): DeskMark | null {
  return MARKS[(name ?? "").trim().toLowerCase()] ?? null;
}
