import { useEffect, useRef, type ReactNode } from "react";
import { ChevronLeft, LoaderCircle } from "lucide-react";
import { t } from "@/lib/i18n";
import { progressBeats, type BeatId } from "@/lib/onboarding";
import { importOutcome } from "@/lib/setup-import";
import { useSetupImportRun } from "@/lib/setup-import-run";
import { StreetProgress, stepName } from "./StreetProgress";

export interface StepNav {
  beat: BeatId;
  beats: readonly BeatId[];
  onNext: () => void;
  onBack: () => void;
  onSkip: () => void;
}

/** A screen's heading takes the focus as it appears, so a keyboard or a screen reader starts at its top. */
export function StepHeading({ title, lede, shown, onSky = false }: { title: string; lede?: ReactNode; shown: string; onSky?: boolean }) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, [shown]);
  return (
    <>
      <h1 ref={heading} id="welcome-title" tabIndex={-1} data-step-heading="" className={`scroll-mt-16 ${onSky ? "text-[44px] leading-[48px] tracking-[-0.03em]" : "text-[32px] leading-[38px] tracking-[-0.025em] text-ink"} text-balance font-normal focus-visible:outline-none!`}>{title}</h1>
      {lede && <p className={`mt-3 max-w-[54ch] text-[15px] leading-[22px] ${onSky ? "" : "text-ink-secondary"}`}>{lede}</p>}
    </>
  );
}

/** How bringing in from this Mac goes, on whatever screen the person has got to. */
function ImportStatus() {
  const run = useSetupImportRun();
  if (run.status === "idle") return null;
  return (
    <p role="status" data-import-status={run.status} className="flex min-w-0 items-center gap-1.5 text-[13px] leading-[18px] text-ink-secondary">
      {run.status === "working" && <LoaderCircle size={13} aria-hidden="true" className="shrink-0 animate-spin motion-reduce:animate-none" />}
      <span className="min-w-0">{run.status === "working" ? t("moveIn.run.working") : run.status === "done" ? importOutcome(run.result).line : t("moveIn.run.failed")}</span>
    </p>
  );
}

/** One screen of the first run: its heading, what it asks, and at its foot the street, where it is in words, and the way
 * on, back or past. */
export function StepFrame({ beat, beats, title, lede, children, onBack, onSkip, skipLabel, aside, primary, part = "", sky, note }: {
  beat: BeatId;
  beats: readonly BeatId[];
  title: string;
  lede?: ReactNode;
  children?: ReactNode;
  onBack?: () => void;
  onSkip?: () => void;
  skipLabel?: string;
  aside?: ReactNode;
  /** A screen that changes in place names its part, so the heading takes the focus again; new words alone don't. */
  part?: string;
  /** Draws the heading over a sky of its own, the width of the screen, in place of the plain one. */
  sky?: (heading: ReactNode) => ReactNode;
  primary?: { label: string; onClick: () => void; disabled?: boolean } | null;
  /** Sits at the foot, over the way on. */
  note?: ReactNode;
}) {
  const counted = progressBeats(beats);
  return (
    <div data-step={beat} className="flex min-h-full w-full flex-col">
      {sky ? sky(<StepHeading title={title} lede={lede} shown={`${beat} ${part}`} onSky />) : (
        <div className="mx-auto flex w-full max-w-[640px] flex-1 flex-col px-6 pb-8 pt-[clamp(40px,10vh,112px)] max-sm:px-4">
          <div className="animate-rise motion-reduce:animate-none">
            <StepHeading title={title} lede={lede} shown={`${beat} ${part}`} />
            {children && <div className="mt-7">{children}</div>}
          </div>
        </div>
      )}
      <footer className="sticky bottom-0 z-10 bg-app">
        <div className="mx-auto w-full max-w-[640px] px-6 pb-5 max-sm:px-4">
          {note}
          {beat === "meet" ? <div className={sky ? "" : "border-b border-ink"} /> : <StreetProgress beats={counted} beat={beat} />}
          <div className="mt-2 flex min-h-[18px] flex-wrap items-center justify-between gap-x-4 gap-y-1">
            <p data-step-count="" className="text-[13px] leading-[18px] text-ink-secondary">
              {t("moveIn.progress", { step: counted.indexOf(beat) + 1, total: counted.length, name: stepName(beat) })}
            </p>
            <ImportStatus />
          </div>
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            {onBack ? (
              <button type="button" data-step-back="" onClick={onBack} className="ui-button ui-button-lg"><ChevronLeft size={14} aria-hidden="true" className="-ms-1 rtl:-scale-x-100" />{t("onboarding.back")}</button>
            ) : <span />}
            <span className="flex flex-wrap items-center justify-end gap-2">
              {aside}
              {onSkip && <button type="button" data-step-skip="" onClick={onSkip} className="ui-button ui-button-lg">{skipLabel ?? t("onboarding.intake.skip")}</button>}
              {primary && <button type="button" data-primary="" disabled={primary.disabled} onClick={primary.onClick} className="ui-button ui-button-lg ui-button-primary">{primary.label}</button>}
            </span>
          </div>
        </div>
      </footer>
    </div>
  );
}
