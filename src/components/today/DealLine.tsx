import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { lineStops, monthDay } from "@/lib/today";
import type { DealStopState, DealTimeline, DealTimelineStop } from "../../../shared/deals";

const DOT: Record<DealStopState, string> = {
  done: "border-transparent bg-[var(--mark-done)]",
  overdue: "border-transparent bg-[var(--mark-overdue)]",
  today: "border-transparent bg-[var(--mark-due)]",
  ahead: "border-ink-tertiary bg-app",
};

function stopLabel(stop: DealTimelineStop): string {
  if (stop.label) return stop.label;
  return t(stop.kind === "contract" ? "today.line.contract" : "today.line.closing");
}

const STATE_WORD = { done: "today.line.done", overdue: "today.line.overdue", today: "today.line.today", ahead: "today.line.ahead" } as const;

/** A deal as a line from its contract to closing, one stop per date. Reads left to right, or top to bottom when narrow. */
export function DealLine({ timeline, locale }: { timeline: DealTimeline; locale: string }) {
  const stops = lineStops(timeline.stops);
  return (
    <ol data-deal-line={timeline.dealId} aria-label={t("today.line.label", { address: timeline.address })} className="flex flex-col sm:flex-row">
      {stops.map((stop, index) => {
        const label = stopLabel(stop);
        const reached = index + 1 < stops.length && stops[index + 1]!.state !== "ahead";
        const last = index === stops.length - 1;
        return (
          <li key={stop.id} data-stop={stop.state} title={label} className={cn("relative flex min-w-0 items-start gap-3 pb-4 sm:block sm:pb-0", last ? "sm:shrink-0" : "sm:flex-1")}>
            {!last && <span aria-hidden="true" className={cn("absolute bottom-[-6px] start-[5px] top-[6px] w-0.5 sm:bottom-auto sm:end-0 sm:start-0 sm:top-[33px] sm:h-0.5 sm:w-full", reached ? "bg-ink" : "bg-hairline")} />}
            <span aria-hidden="true" className={cn("relative mt-1 size-3 shrink-0 rounded-full border-2 sm:absolute sm:top-7 sm:mt-0", DOT[stop.state])} />
            <span className="flex min-w-0 flex-1 gap-3 sm:block">
              <time dateTime={stop.date} className={cn("block w-16 shrink-0 text-[13px] leading-5 tabular-nums sm:w-auto", stop.state === "overdue" ? "font-medium text-danger" : stop.state === "today" ? "font-medium text-ink" : "text-ink-secondary")}>
                {stop.state === "today" ? t("today.line.today") : monthDay(stop.date, locale)}
              </time>
              <span dir="auto" className="line-clamp-2 text-[13px] leading-[18px] text-ink-secondary sm:mt-[26px] sm:max-w-[104px] sm:pe-2">{label}</span>
            </span>
            <span className="sr-only">{t(STATE_WORD[stop.state])}</span>
          </li>
        );
      })}
    </ol>
  );
}
