import { HOUSE_BODY, HouseAvatar } from "@/components/HouseAvatar";
import type { DeskColor } from "@/lib/desk-marks";
import { t } from "@/lib/i18n";
import type { BeatId } from "@/lib/onboarding";
import type { LocaleKey } from "@/locales";

const COLORS: Partial<Record<BeatId, DeskColor>> = { meet: "plum", ai: "indigo", here: "sky", away: "coral", access: "graphite", about: "stone", voice: "sky", firstJob: "coral", done: "indigo" };

export const stepName = (beat: BeatId) => t(`moveIn.step.${beat}` as LocaleKey);

/** The first run's progress as a street being moved into: a house for every screen done, the one that waits for the person
 * lit and looking up, and an empty lot for each still to come. Purely a picture: the line under it says the same. */
export function StreetProgress({ beats, beat }: { beats: readonly BeatId[]; beat: BeatId }) {
  const at = beats.indexOf(beat);
  return (
    <div aria-hidden="true" data-street-progress={at + 1} className="street flex items-end justify-between border-b border-ink px-1">
      {beats.map((one, index) => (
        <span key={one} data-lot={index < at ? "home" : index === at ? "now" : "empty"} className="street-lot flex shrink-0 items-end">
          {index <= at ? (
            <span key={index === at ? "now" : "home"} className={index === at ? "house-moves-in flex" : "flex"}>
              <HouseAvatar color={`var(--desk-${COLORS[one] ?? "plum"})`} size={34} mood={index === at && one !== "done" ? "waiting" : "awake"} label="" still={index !== at} />
            </span>
          ) : (
            <svg viewBox="0 0 100 100" width={34} height={34} className="block">
              <path d={HOUSE_BODY} className="street-plot" />
            </svg>
          )}
        </span>
      ))}
    </div>
  );
}
