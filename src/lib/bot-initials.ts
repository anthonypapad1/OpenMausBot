import type { MausColor } from "@/lib/mascot";

/** Greys too pale to read as text on their own tint. */
const PALE: readonly MausColor[] = ["chrome", "silver"];

/** DD for Deal Desk: the first letters of the first two words; a one-word name gives its first two letters. */
export function botInitials(name: string | undefined): string {
  const words = (name ?? "").trim().split(/\s+/).filter(Boolean);
  if (words.length === 0) return "?";
  const letters = words.length === 1 ? [...words[0]!].slice(0, 2) : words.slice(0, 2).map((word) => [...word][0]!);
  return letters.join("").toUpperCase();
}

/** The bot's colour; a pale grey bot reads in blue. */
export function botInitialsColor(color: MausColor): MausColor {
  return PALE.includes(color) ? "blue" : color;
}
