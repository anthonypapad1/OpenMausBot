import type { WireBot } from "./wire.ts";

/** When a bot's main chat starts fresh by itself. A bot with none never does. */
export type FreshStart = NonNullable<WireBot["freshStart"]>;
export const FRESH_STARTS = ["morning", "idle6", "idle24"] as const satisfies readonly FreshStart[];
export const isFreshStartChoice = (value: unknown): value is FreshStart => FRESH_STARTS.includes(value as FreshStart);
