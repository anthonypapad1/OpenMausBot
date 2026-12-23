// The Today page: what needs the person, what each bot on their team is doing, their deals and what got done. It reads the
// shared deal list and the report of every bot's work. People who aren't technical land here every morning, so it reads
// larger than the rest of the app.
import { useCallback, useState, type ReactNode } from "react";
import { activeLocale, intlLocale, t } from "@/lib/i18n";
import { cn } from "@/lib/cn";
import { localizedRelativeTime } from "@/lib/relative-time";
import { useShowThreads } from "@/lib/thread-preferences";
import { botForDesk, comingUpTitle, dayBlock, deskForDeadline, doneItems, greetingFor, headlineKey, hourIn, longDate, needBot, nextWhen, streetOf, teamNeeds, teamRows, todayCards, type DoneItem, type TeamNeed, type TeamRow, type TodayCard } from "@/lib/today";
import type { Routine } from "@/lib/routines";
import { refreshDealsToday, refreshTeamToday, useDealsToday, useTeamToday } from "@/state/deals-today";
import { openBot, openThread, useStore, type Bot } from "@/state/store";
import type { DealComingUp, DealTimeline, DealTodayView } from "../../../shared/deals";
import type { TodayReport } from "../../../shared/today";
import { engineReady } from "../EngineLibrary";
import { ConnectAiDialog } from "../onboarding/ConnectAi";
import { ConnectAiPlaceContext } from "@/lib/connect-ai-events";
import { WindowDragStrip } from "../DesktopCapabilities";
import { AnswerReminder } from "../setup-answer/AnswerReminder";
import { SkillUpdates } from "./SkillUpdates";
import { DealLine } from "./DealLine";
import { DeskAvatar } from "./DeskAvatar";
import { TodaySky } from "./street/TodaySky";

const DONE_SHOWN = 8;
const SECTION = "border-t border-ink pt-3";
const SECTION_TITLE = "text-[17px] font-medium leading-6 tracking-[-0.01em] text-ink";
const QUIET_LINE = "text-[15px] leading-[22px] text-ink-secondary";

export interface TodayPageProps {
  view: DealTodayView | null;
  report: TodayReport | null;
  failed: boolean;
  bots: readonly Bot[];
  routines: readonly Routine[];
  now: number;
  onOpenBot: (bot: Bot) => void;
  onOpenNeed: (item: TeamNeed) => void;
  onRetry: () => void;
  reminder?: ReactNode;
  /** No AI works yet, and this person can connect one here. */
  noAi?: boolean;
}

export function TodayView() {
  const { state, dispatch } = useStore();
  const { view, failed } = useDealsToday();
  const report = useTeamToday().view;
  const showThreads = useShowThreads();
  const onOpenBot = useCallback((bot: Bot) => openBot(dispatch, bot, showThreads), [dispatch, showThreads]);
  const onOpenNeed = (item: TeamNeed) => {
    const bot = state.bots.find((candidate) => candidate.id === needBot(item));
    if (item.threadId) openThread(dispatch, { botId: needBot(item), threadId: item.threadId }, state, showThreads);
    else if (bot) onOpenBot(bot);
  };
  // An organization's shared server brings its own AI, so only this computer or the person's own Cloud asks for one.
  const mine = window.ogb?.remoteClient?.active === false || (state.config?.cloudHome === true && !state.config.team);
  const noAi = mine && state.instances.length > 0 && !state.instances.some(engineReady);
  return <TodayPage noAi={noAi} view={view} report={report} failed={failed} bots={state.bots} routines={state.routines} now={Date.now()} onOpenBot={onOpenBot} onOpenNeed={onOpenNeed} reminder={<><AnswerReminder /><SkillUpdates /></>}
    onRetry={() => { void refreshDealsToday(); void refreshTeamToday(); }} />;
}

export function TodayPage({ view, report, failed, bots, routines, now, onOpenBot, onOpenNeed, onRetry, reminder, noAi = false }: TodayPageProps) {
  const locale = intlLocale();
  const cards = view ? todayCards(view, locale) : [];
  const needs = teamNeeds(report, bots);
  const count = cards.length + needs.length;
  const waiting = new Set(needs.map(needBot));
  const timelines = view?.timelines ?? [];
  const today = view?.today ?? localDay(now);
  const greeting = t(greetingFor(hourIn(view?.timeZone, now)));
  const done = doneItems(view?.recentActivity ?? [], report, (botId) => bots.find((bot) => bot.id === botId)?.name);
  const team = teamRows(bots, report, done, routines, now);
  return (
    <main aria-label={t("today.title")} data-today-view={view ? count : "loading"} className="relative flex h-full min-w-0 flex-1 flex-col bg-app text-ink">
      <WindowDragStrip />
      <div className="min-h-0 flex-1 overflow-y-auto">
        <TodaySky bots={bots} waitingIds={waiting} onOpenBot={onOpenBot}>
          <header>
            <p className="text-[15px] leading-[22px]">{view ? `${greeting} ${longDate(today, locale)}` : longDate(today, locale)}</p>
            <h1 className="mt-1 text-balance text-[44px] font-normal leading-[48px] tracking-[-0.03em] [word-spacing:0.06em]">{view ? t(noAi && count === 0 ? "today.headline.noAi" : headlineKey(count), { count }) : greeting}</h1>
          </header>
        </TodaySky>
        <div className="mx-auto w-full max-w-[1120px] px-4 pb-16 sm:px-8 lg:px-14">
          {failed && <LoadProblem shown={view !== null} onRetry={onRetry} />}
          {noAi && <NoAi />}
          {reminder}
          {view && (
            <div className="mt-8 flex flex-col gap-12 xl:flex-row xl:items-start xl:gap-14">
              <div className="flex min-w-0 flex-1 flex-col gap-12">
                {count > 0 && <NeedsYou cards={cards} needs={needs} locale={locale} bots={bots} onOpenBot={onOpenBot} onOpenNeed={onOpenNeed} />}
                {team.length > 0 && <YourTeam rows={team} now={now} locale={locale} onOpenBot={onOpenBot} />}
                {timelines.length > 0 && <Deals timelines={timelines} locale={locale} />}
                {(timelines.length > 0 || view.comingUp.length > 0) && <ComingUp rows={view.comingUp} locale={locale} bots={bots} />}
              </div>
              <Done items={done.slice(0, DONE_SHOWN)} bots={bots} now={now} />
            </div>
          )}
        </div>
      </div>
    </main>
  );
}

/** Nothing on the team can work before an AI is connected, so the page says so and connects one here. */
function NoAi() {
  const [open, setOpen] = useState(false);
  return (
    <div data-today-no-ai="" className="mt-6 flex flex-col items-start gap-4">
      <p className="max-w-[560px] text-[15px] leading-[22px] text-ink">{t("today.noAi")}</p>
      <button type="button" onClick={() => setOpen(true)} className="ui-button ui-button-lg ui-button-pill ui-button-primary">{t("onboarding.meet.connectAi")}</button>
      {open && <ConnectAiPlaceContext.Provider value="today"><ConnectAiDialog tested={null} onClose={() => setOpen(false)} /></ConnectAiPlaceContext.Provider>}
    </div>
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

function NeedsYou({ cards, needs, locale, bots, onOpenBot, onOpenNeed }: { cards: TodayCard[]; needs: TeamNeed[]; locale: string; bots: readonly Bot[]; onOpenBot: (bot: Bot) => void; onOpenNeed: (item: TeamNeed) => void }) {
  const urgent = cards.filter((card) => card.urgent), rest = cards.filter((card) => !card.urgent);
  const row = (card: TodayCard) => <NeedRow key={card.key} card={card} locale={locale} bot={botForDesk(bots, card.desk)} onOpenBot={onOpenBot} />;
  return (
    <section aria-labelledby="today-needs-you" className={SECTION}>
      <h2 id="today-needs-you" className={SECTION_TITLE}>{t("today.needsYou")}</h2>
      <ul className="mt-3">
        {urgent.map(row)}
        {needs.map((item) => <TeamNeedRow key={`${item.kind}:${item.id}`} item={item} bot={bots.find((bot) => bot.id === needBot(item))!} onOpen={() => onOpenNeed(item)} />)}
        {rest.map(row)}
      </ul>
    </section>
  );
}

function needWords(item: TeamNeed): string {
  switch (item.kind) {
    case "question": return item.text;
    case "signed-out": return t("today.need.signedOut");
    case "out-of-credit": return t("today.need.outOfCredit");
    case "usage-limit": return t("today.need.usageLimit");
    case "connection": return t("today.need.connection", { app: item.app });
    case "place": return t("today.need.place");
  }
}

function TeamNeedRow({ item, bot, onOpen }: { item: TeamNeed; bot: Bot; onOpen: () => void }) {
  const asks = item.kind === "question", approves = asks && item.approval === true;
  const words = needWords(item);
  return (
    <li data-today-need={item.kind} className="flex flex-col gap-3 border-t border-hairline py-4 sm:flex-row sm:items-center sm:gap-5">
      <div className="flex min-w-0 flex-1 items-center gap-5">
        <span className="flex w-14 shrink-0 items-center"><DeskAvatar name={bot.name} bot={bot} size={36} /></span>
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-medium leading-5 text-ink">{t(approves ? "today.need.approval" : asks ? "today.need.question" : "today.need.stopped", { bot: bot.name })}</p>
          <p dir="auto" title={words} className="line-clamp-3 text-[17px] font-medium leading-6 text-ink">{words}</p>
        </div>
      </div>
      <button type="button" onClick={onOpen} className="ui-button ui-button-lg ui-button-pill ui-button-primary shrink-0 self-start ms-[76px] sm:ms-0 sm:self-auto">
        {t(approves ? "today.need.review" : asks ? "today.need.answer" : "today.need.open")}
      </button>
    </li>
  );
}

function YourTeam({ rows, now, locale, onOpenBot }: { rows: TeamRow<Bot>[]; now: number; locale: string; onOpenBot: (bot: Bot) => void }) {
  return (
    <section aria-labelledby="today-your-team" className={SECTION}>
      <h2 id="today-your-team" className={SECTION_TITLE}>{t("today.yourTeam")}</h2>
      <ul className="mt-3">
        {rows.map(({ bot, state, last, next }) => {
          const words = last?.text ?? t("today.yourTeam.none");
          return (
            <li key={bot.id} data-today-bot={state} className="border-t border-hairline">
              <button type="button" onClick={() => onOpenBot(bot)} aria-label={t("today.yourTeam.open", { bot: bot.name })}
                className="flex w-full min-w-0 items-center gap-5 py-2.5 text-start outline-none hover:bg-ink/[0.03] focus-visible:ring-2 focus-visible:ring-focus">
                <span className="flex w-14 shrink-0"><DeskAvatar name={bot.name} bot={bot} size={36} /></span>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[15px] font-medium leading-[22px] text-ink">{bot.name}</span>
                  <span dir="auto" title={words} className="block truncate text-[13px] leading-5 text-ink-secondary">{words}</span>
                </span>
                <span className="max-w-[40%] shrink-0 text-end text-[13px] leading-5 text-ink-secondary">
                  {state === "idle"
                    ? next && <><span className="block text-[15px] leading-[22px] tabular-nums text-ink">{nextWhen(next.at, now, locale)}</span><span className="block truncate">{next.name}</span></>
                    : <span className="font-medium text-ink">{t(state === "waiting" ? "today.yourTeam.waiting" : "today.yourTeam.working")}</span>}
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

function Deals({ timelines, locale }: { timelines: DealTimeline[]; locale: string }) {
  return (
    <section aria-labelledby="today-deals" className={SECTION}>
      <h2 id="today-deals" className={SECTION_TITLE}>{t("today.deals")}</h2>
      <ul className="mt-3">
        {timelines.map((timeline) => (
          <li key={timeline.dealId} data-today-deal={timeline.dealId} className="border-t border-hairline pb-7 pt-4">
            <h3 dir="auto" title={timeline.address} className="text-[15px] font-medium leading-[22px] text-ink">{streetOf(timeline.address)}</h3>
            <div className="mt-3"><DealLine timeline={timeline} locale={locale} /></div>
          </li>
        ))}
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
          <p dir="auto" title={card.address} className="truncate text-[13px] leading-5 text-ink-secondary">{streetOf(card.address)}</p>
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
    <section aria-labelledby="today-coming-up" className={SECTION}>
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

function Done({ items, bots, now }: { items: DoneItem[]; bots: readonly Bot[]; now: number }) {
  return (
    <aside aria-labelledby="today-team" className={cn(SECTION, "w-full shrink-0 xl:w-[300px]")}>
      <h2 id="today-team" className={SECTION_TITLE}>{t("today.team")}</h2>
      {items.length === 0 ? <p className={cn(QUIET_LINE, "mt-3")}>{t("today.team.empty")}</p> : (
        <ul className="mt-1.5">
          {items.map((item) => (
            <li key={item.id} data-today-activity={item.id} className="flex gap-3.5 border-hairline py-3.5 [&:not(:first-child)]:border-t">
              <DeskAvatar name={item.botName} bot={bots.find((bot) => bot.id === item.botId) ?? botForDesk(bots, item.botName)} size={28} />
              <div className="min-w-0 flex-1">
                <p dir="auto" className="text-[15px] leading-[22px] text-ink">{item.text}</p>
                <p dir="auto" className="mt-0.5 text-[13px] leading-5 text-ink-secondary">
                  {item.place || item.botName} · <time dateTime={new Date(item.at).toISOString()}>{localizedRelativeTime(item.at, activeLocale(), now)}</time>
                </p>
              </div>
            </li>
          ))}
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
