import { botInitialsColor } from "@/lib/bot-initials";
import type { MausColor } from "@/lib/mascot";

/** A Desk's one colour, a --desk-* token of src/styles.css, the same in every place it appears. */
export type DeskColor = "indigo" | "sky" | "coral" | "graphite" | "stone" | "plum";

const COLORS: Record<string, DeskColor> = {
  "corso": "plum",
  "deal desk": "indigo",
  "listing desk": "sky",
  "marketing desk": "coral",
  "inbox desk": "graphite",
  "compliance desk": "stone",
  "office compliance desk": "stone",
  "lease desk": "sky",
  "maintenance desk": "coral",
  "owner desk": "indigo",
  "my move desk": "indigo",
};

export function deskColor(name: string | undefined): DeskColor | null {
  return COLORS[(name ?? "").trim().toLowerCase()] ?? null;
}

/** The colour of a bot's house: its Desk's, or the one it was given. */
export function houseColor(name: string | undefined, color: MausColor): string {
  const desk = deskColor(name);
  return desk ? `var(--desk-${desk})` : `var(--identity-${botInitialsColor(color)})`;
}

interface HouseBot { busy?: boolean; activity?: string }

const NIGHT_FROM = 20, MORNING_FROM = 6;

/** Asleep at night, when it has nothing to do. */
export function houseMood(bot: HouseBot, hour = new Date().getHours()): "asleep" | "awake" | "working" | "waiting" {
  if (bot.activity === "waiting-on-you") return "waiting";
  if (bot.busy || bot.activity === "working") return "working";
  return hour >= NIGHT_FROM || hour < MORNING_FROM ? "asleep" : "awake";
}
