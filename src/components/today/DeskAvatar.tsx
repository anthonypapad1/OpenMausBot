import type { Bot } from "@/state/store";
import { BotAvatar, BotHouseAvatar } from "../Avatar";

/** A Desk's house, or the bot's own picture. A Desk that isn't here keeps its house, at rest. */
export function DeskAvatar({ name, bot, size }: { name: string; bot?: Bot; size: number }) {
  return (
    <span title={name} data-desk-avatar={name} className="flex shrink-0">
      {bot ? <BotAvatar bot={bot} size={size} label={name} /> : <BotHouseAvatar bot={{ name, color: "silver" }} size={size} mood="awake" still label={name} />}
    </span>
  );
}
