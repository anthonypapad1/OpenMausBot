import { deskMark } from "@/lib/desk-marks";
import { deskInitials } from "@/lib/today";
import type { Bot } from "@/state/store";
import { BotAvatar } from "../Avatar";
import { DeskTile } from "../DeskTile";

/** A Desk's own tile. Any other bot shows its own avatar, or its initials when it isn't here. */
export function DeskAvatar({ name, bot, size }: { name: string; bot?: Bot; size: number }) {
  const mark = deskMark(name);
  if (mark) return <span title={name} data-desk-avatar={deskInitials(name)} className="flex shrink-0"><DeskTile mark={mark} size={size} label={name} /></span>;
  if (bot) return <BotAvatar bot={bot} size={size} label={name} />;
  return (
    <span role="img" aria-label={name} title={name} data-desk-avatar={deskInitials(name)} style={{ width: size, height: size, fontSize: Math.round(size * 0.36) }}
      className="flex shrink-0 items-center justify-center rounded-lg bg-raised font-medium text-ink-secondary">
      <span aria-hidden="true">{deskInitials(name)}</span>
    </span>
  );
}
