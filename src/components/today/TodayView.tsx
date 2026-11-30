// The Today page: what needs the person today, the deadlines of the next seven days and what their team did, read from the
// shared deal list. People who aren't technical land here every morning, so it reads larger than the rest of the app.
import { useCallback } from "react";
import { activeLocale, intlLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { localizedRelativeTime } from "@/lib/relative-time";
import { useShowThreads } from "@/lib/thread-preferences";
import { activityBot, botForDesk, comingUpTitle, dayBlock, deskForDeadline, greetingFor, headlineKey, hourIn, longDate, streetOf, todayDeals, type TodayCard, type TodayDeal } from "@/lib/today";
import { refreshDealsToday, useDealsToday } from "@/state/deals-today";
import { openBot, useStore, type Bot } from "@/state/store";
import type { DealActivityItem, DealComingUp, DealTodayView } from "../../../shared/deals";
import { WindowDragStrip } from "../DesktopCapabilities";
import { DealLine } from "./DealLine";
import { DeskAvatar } from "./DeskAvatar";

const ACTIVITY_SHOWN = 6;
const SECTION_TITLE = "text-[17px] font-medium leading-6 tracking-[-0.01em] text-ink";
const QUIET_LINE = "text-[15px] leading-[22px] text-ink-secondary";

export interface TodayPageProps {
  view: DealTodayView | null;
  failed: boolean;
  bots: readonly Bot[];
  now: number;
  onOpenBot: (bot: Bot) => void;
  onRetry: () => void;
}

export function TodayView() {
  const { state, dispatch } = useStore();
  const { view, failed } = useDealsToday();
  const showThreads = useShowThreads();
  const onOpenBot = useCallback((bot: Bot) => openBot(dispatch, bot, showThreads), [dispatch, showThreads]);
  return <TodayPage view={view} failed={failed} bots={state.bots} now={Date.now()} onOpenBot={onOpenBot} onRetry={() => void refreshDealsToday()} />;
}

export function TodayPage({ view, failed, bots, now, onOpenBot, onRetry }: TodayPageProps) {
  const locale = intlLocale();
  const deals = view ? todayDeals(view, locale) : [];
  const needing = deals.filter((deal) => deal.cards.length > 0);
  const onTrack = deals.filter((deal) => deal.cards.length === 0);
  const count = needing.reduce((sum, deal) => sum + deal.cards.length, 0);
  const today = view?.today ?? localDay(now);
  const greeting = t(greetingFor(hourIn(view?.timeZone, now)));
  return (
    <main aria-label={t("today.title")} data-today-view={view ? count : "loading"} className="relative flex h-full min-w-0 flex-1 flex-col bg-app text-ink">
      <WindowDragStrip />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <div className="mx-auto w-full max-w-[1120px] px-4 pb-16 pt-16 sm:px-8 md:pt-11 lg:px-14">
          <header>
            <p className="text-[15px] leading-[22px] text-ink-secondary">{view ? `${greeting} ${longDate(today, locale)}` : longDate(today, locale)}</p>
            <h1 className="mt-1 text-balance text-[44px] font-normal leading-[48px] tracking-[-0.03em] text-ink [word-spacing:0.06em]">{view ? t(headlineKey(count), { count }) : greeting}</h1>
          </header>
          {failed && <LoadProblem shown={view !== null} onRetry={onRetry} />}
          {view && (
            <div className="mt-10 flex flex-col gap-12 xl:flex-row xl:items-start xl:gap-14">
              <div className="flex min-w-0 flex-1 flex-col gap-12">
                {needing.length > 0 && <NeedsYou deals={needing} locale={locale} bots={bots} onOpenBot={onOpenBot} />}
                {onTrack.length > 0 && <OnTrack deals={onTrack} locale={locale} />}
                <ComingUp rows={view.comingUp} locale={locale} bots={bots} />
              </div>
              <TeamActivity items={view.recentActivity.slice(0, ACTIVITY_SHOWN)} bots={bots} now={now} />
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

function LoadProblem({ shown, onRetry }: { shown: boolean; onRetry: () => void }) {
  return (
    <div role="status" className="mt-6 flex flex-wrap items-center gap-3">
      <p className={QUIET_LINE}>{t(shown ? "today.error.stale" : "today.error.load")}</p>
      <button type="button" onClick={onRetry} className="ui-button ui-button-pill">{t("today.error.retry")}</button>
    </div>
  );
}

function NeedsYou({ deals, locale, bots, onOpenBot }: { deals: TodayDeal[]; locale: string; bots: readonly Bot[]; onOpenBot: (bot: Bot) => void }) {
  return (
    <section aria-labelledby="today-needs-you">
      <h2 id="today-needs-you" className="sr-only">{t("today.needsYou")}</h2>
      <ul className="flex flex-col gap-11">
        {deals.map((deal) => (
          <li key={deal.dealId} data-today-deal={deal.dealId}>
            <DealHead deal={deal} locale={locale} />
            <ul className={cn(deal.timeline ? "mt-5" : "mt-3")}>
              {deal.cards.map((card) => <NeedRow key={card.key} card={card} locale={locale} bot={botForDesk(bots, card.desk)} onOpenBot={onOpenBot} />)}
            </ul>
          </li>
        ))}
      </ul>
    </section>
  );
}

function DealHead({ deal, locale }: { deal: TodayDeal; locale: string }) {
  return (
    <div className="border-t border-ink pt-3">
      <h3 dir="auto" title={deal.address} className={SECTION_TITLE}>{streetOf(deal.address)}</h3>
      {deal.timeline && <div className="mt-4"><DealLine timeline={deal.timeline} locale={locale} /></div>}
    </div>
  );
}

function OnTrack({ deals, locale }: { deals: TodayDeal[]; locale: string }) {
  return (
    <section aria-labelledby="today-on-track">
      <h2 id="today-on-track" className="mb-4 text-[15px] leading-[22px] text-ink-secondary">{t("today.onTrack")}</h2>
      <ul className="flex flex-col gap-9">
        {deals.map((deal) => <li key={deal.dealId} data-today-deal={deal.dealId}><DealHead deal={deal} locale={locale} /></li>)}
      </ul>
    </section>
  );
}

const CARD_MARK: Record<TodayCard["state"], string> = {
  overdue: "bg-[var(--mark-overdue)]",
  today: "bg-[var(--mark-due)]",
  sign: "bg-transparent border border-ink-secondary",
};

function NeedRow({ card, locale, bot, onOpenBot }: { card: TodayCard; locale: string; bot?: Bot; onOpenBot: (bot: Bot) => void }) {
  return (
    <li data-today-card={card.key} data-urgent={card.urgent || undefined} className="flex flex-col gap-3 border-t border-hairline py-4 sm:flex-row sm:items-center sm:gap-5">
      <div className="flex min-w-0 flex-1 items-center gap-5">
        <span className="flex w-14 shrink-0 items-center">
          {card.date
            ? <time dateTime={card.date} className="text-[38px] font-normal leading-10 tracking-[-0.04em] tabular-nums">{dayBlock(card.date, locale).date}</time>
            : <DeskAvatar name={card.desk} bot={bot} size={36} />}
        </span>
        <div className="min-w-0 flex-1">
          <p className={cn("flex items-center gap-1.5 text-[13px] font-medium leading-5", card.state === "overdue" ? "text-danger" : "text-ink")}>
            <span aria-hidden="true" className={cn("size-2 shrink-0 rounded-full", CARD_MARK[card.state])} />
            {t(card.tag.key, { when: card.tag.when })}
          </p>
          <p dir="auto" title={card.title} className="truncate text-[17px] font-medium leading-6 text-ink">{card.title}</p>
        </div>
      </div>
      {bot && (
        <button type="button" onClick={() => onOpenBot(bot)} className={cn("ui-button ui-button-lg ui-button-pill shrink-0 self-start ms-[76px] sm:ms-0 sm:self-auto", card.urgent && "ui-button-primary")}>
          {t("today.card.ask", { desk: bot.name })}
        </button>
      )}
    </li>
  );
}

function ComingUp({ rows, locale, bots }: { rows: DealComingUp[]; locale: string; bots: readonly Bot[] }) {
  return (
    <section aria-labelledby="today-coming-up">
      <h2 id="today-coming-up" className={cn(SECTION_TITLE, "flex items-baseline gap-2.5")}>
        {t("today.comingUp")}
        <span className="text-[15px] font-normal text-ink-secondary">{t("today.comingUp.window")}</span>
      </h2>
      {rows.length === 0 ? <p className={cn(QUIET_LINE, "mt-3")}>{t("today.comingUp.empty")}</p> : (
        <ol className="mt-3">
          {rows.map((row) => {
            const day = dayBlock(row.deadline.dueDate, locale);
            const title = comingUpTitle(row, locale);
            const desk = deskForDeadline(row);
            return (
              <li key={row.deadline.id} data-today-deadline={row.deadline.id} className="flex items-center gap-5 border-t border-hairline py-4 text-[15px] leading-6">
                <time dateTime={row.deadline.dueDate} className="w-14 shrink-0">
                  <span className="block text-[13px] leading-4 text-ink-secondary">{day.weekday}</span>
                  <span className="block text-[26px] font-normal leading-8 tracking-[-0.03em] tabular-nums text-ink">{day.date}</span>
                </time>
                <span dir="auto" title={title} className="min-w-0 flex-1 truncate font-medium text-ink">{title}</span>
                <span dir="auto" title={row.address} className="hidden w-[200px] shrink-0 truncate text-ink-secondary sm:block">{streetOf(row.address)}</span>
                <DeskAvatar name={desk} bot={botForDesk(bots, desk)} size={30} />
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

function TeamActivity({ items, bots, now }: { items: DealActivityItem[]; bots: readonly Bot[]; now: number }) {
  return (
    <aside aria-labelledby="today-team" className="w-full shrink-0 border-t border-ink pt-3 xl:w-[300px]">
      <h2 id="today-team" className={SECTION_TITLE}>{t("today.team")}</h2>
      {items.length === 0 ? <p className={cn(QUIET_LINE, "mt-3")}>{t("today.team.empty")}</p> : (
        <ul className="mt-1.5">
          {items.map((item) => {
            const name = activityBot(item);
            return (
              <li key={item.activity.id} data-today-activity={item.activity.id} className="flex gap-3.5 border-hairline py-3.5 [&:not(:first-child)]:border-t">
                <DeskAvatar name={name} bot={botForDesk(bots, name)} size={28} />
                <div className="min-w-0 flex-1">
                  <p dir="auto" className="text-[15px] leading-[22px] text-ink">{item.activity.summary}</p>
                  <p dir="auto" className="mt-0.5 text-[13px] leading-5 text-ink-secondary">
                    {streetOf(item.address)} · <time dateTime={new Date(item.activity.at).toISOString()}>{localizedRelativeTime(item.activity.at, activeLocale(), now)}</time>
                  </p>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </aside>
  );
}

/** This computer's calendar day, for the date line before the first read answers. */
function localDay(now: number): string {
  const date = new Date(now);
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}
