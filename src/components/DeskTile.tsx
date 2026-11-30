import type { DeskMark } from "@/lib/desk-marks";

/** A Desk's avatar: its glyph on a solid square of its own colour. */
export function DeskTile({ mark, size, label, ...marks }: { mark: DeskMark; size: number; label: string }) {
  const { Glyph, color } = mark;
  return (
    <span {...marks} role="img" aria-label={label} data-desk-tile={color}
      className="flex shrink-0 select-none items-center justify-center text-[var(--desk-glyph)]"
      style={{ width: size, height: size, borderRadius: Math.round(size * 0.22), background: `var(--desk-${color})` }}>
      <Glyph size={Math.round(size * 0.5)} strokeWidth={2} aria-hidden="true" />
    </span>
  );
}
