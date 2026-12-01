import { useEffect, useId, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { followPointer } from "@/lib/follow-pointer";

/** What the bot in the house is up to. */
export type HouseMood = "asleep" | "awake" | "working" | "waiting";

/** The outline of every house, for a lot with nobody in it yet. */
export const HOUSE_BODY = "M50 4.5c2.6 0 4.6 1 6.6 2.6l31 25.4c3.4 2.8 5.4 6 5.4 10.6V80c0 6.4-4.6 11-11 11H18c-6.4 0-11-4.6-11-11V43.1c0-4.6 2-7.8 5.4-10.6l31-25.4c2-1.6 4-2.6 6.6-2.6Z";
const WINDOW = "M27 66.5V49c0-8.6 5.4-14 14-14h18c8.6 0 14 5.4 14 14v17.5Z";
const FRAME = "M22.5 68V48.4C22.5 37.6 29.6 30.5 40.4 30.5h19.2c10.8 0 17.9 7.1 17.9 17.9V68Z";
/** Below this the face is too small for the eyes' movement to show. */
const FOLLOWS_FROM = 26;

/** Each house blinks in its own time. */
const blinkOffset = (id: string) => ([...id].reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % 520, 7) / 100).toFixed(2);

/** A bot as a little house with someone peeking out of its window. The light is on while it works, and it looks up when
 * it needs the person. Purely a picture: the words beside it say the same. */
export function HouseAvatar({ color, size, mood, label, still = false, ...marks }: { color: string; size: number; mood: HouseMood; label: string; still?: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const id = useId().replace(/[^a-zA-Z0-9]/g, "");
  const before = useRef(mood);
  const [cheer, setCheer] = useState(false);
  const follows = !still && size >= FOLLOWS_FROM;

  useEffect(() => (follows && ref.current ? followPointer(ref.current) : undefined), [follows]);
  useEffect(() => {
    if (before.current === "working" && mood !== "working" && !still) setCheer(true);
    before.current = mood;
  }, [mood, still]);

  return (
    <span {...marks} ref={ref} role="img" aria-label={label} data-house={mood} data-still={still || undefined}
      className={cn("house-avatar relative block shrink-0 select-none", cheer && "house-cheer")}
      style={{ width: size, height: size, "--house": color, "--blink": `${-blinkOffset(id)}s` } as React.CSSProperties}
      onAnimationEnd={(event) => { if (event.animationName === "house-cheer") setCheer(false); }}>
      <svg viewBox="0 0 100 100" width={size} height={size} className="block overflow-visible" aria-hidden="true">
        <defs>
          <linearGradient id={`${id}s`} x1="0.2" y1="0" x2="0.75" y2="1">
            <stop offset="0" stopColor="#fff" stopOpacity="0.24" />
            <stop offset="0.5" stopColor="#fff" stopOpacity="0" />
            <stop offset="1" stopColor="#000" stopOpacity="0.2" />
          </linearGradient>
          <linearGradient id={`${id}r`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#000" stopOpacity="0.2" />
            <stop offset="0.45" stopColor="#000" stopOpacity="0" />
          </linearGradient>
          <radialGradient id={`${id}l`} cx="0.5" cy="0.55" r="0.75">
            <stop offset="0" stopColor="#ffe9b0" />
            <stop offset="0.6" stopColor="#ffd071" />
            <stop offset="1" stopColor="#f6b64c" />
          </radialGradient>
          <clipPath id={`${id}c`}><path d={WINDOW} /></clipPath>
        </defs>
        <g className="house-shape">
          <path d="M24 84h16v6.5a8 8 0 0 1-16 0ZM60 84h16v6.5a8 8 0 0 1-16 0Z" fill="var(--house)" style={{ filter: "brightness(0.82)" }} />
          <path d={HOUSE_BODY} fill="var(--house)" />
          <path d={HOUSE_BODY} fill={`url(#${id}s)`} />
          <path d={FRAME} fill="color-mix(in srgb, var(--house) 86%, #fff)" />
          <path d={WINDOW} className="house-room" />
          <path d={WINDOW} className="house-light" fill={`url(#${id}l)`} />
          <path d={WINDOW} fill={`url(#${id}r)`} />
          <g clipPath={`url(#${id}c)`}>
            <g className="house-look">
              {mood === "asleep" ? (
                <g fill="none" stroke="#1f1e1c" strokeWidth="2.6" strokeLinecap="round">
                  <path d="M34.5 57.5c1.6 3 6.4 3 8 0M57.5 57.5c1.6 3 6.4 3 8 0" />
                </g>
              ) : (
                <g className="house-eyes" fill="#1f1e1c">
                  <ellipse cx="38.5" cy="57" rx="4.6" ry="6.2" /><circle cx="40" cy="54.8" r="1.5" fill="#fff" />
                  <ellipse cx="61.5" cy="57" rx="4.6" ry="6.2" /><circle cx="63" cy="54.8" r="1.5" fill="#fff" />
                </g>
              )}
            </g>
          </g>
          <rect x="18" y="68" width="64" height="7.6" rx="3.8" fill="color-mix(in srgb, var(--house) 88%, #fff)" />
          <rect x="20" y="75.4" width="60" height="3" rx="1.5" fill="#000" opacity="0.16" />
        </g>
      </svg>
    </span>
  );
}
