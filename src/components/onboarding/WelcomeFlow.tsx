import { useCallback, useEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent } from "react";
import { setEmailGateDone, track } from "@/lib/analytics";
import { productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { EMPTY_INTAKE, intakeAnswered, mergeAboutMe, type FirstJobId, type IntakeAnswers } from "@/lib/corso-intake";
import { pathDesks, welcomeDeskAnswers } from "@/lib/desks/path-desks";
import { createFirstRunDesks } from "@/lib/first-run-desks";
import { chiefChoices, chiefFor, chiefStepFits, createChiefPatch, holdBotCount, myDefaultBot, setChiefStepOpen, stageIntro, useViewerEmail } from "@/lib/default-bot";
import { appendComposerDraft } from "@/lib/drafts";
import { t } from "@/lib/i18n";
import { beatsFor, completionPatch, firstRunPatch, markWelcomeFinished, resumeBeat, showWelcome, SKIPPABLE_BEATS, type BeatId } from "@/lib/onboarding";
import { setupAnswerApi } from "@/lib/setup-answer";
import { localSetupImport, setupImportApi } from "@/lib/setup-import";
import { detectionCount } from "../../../shared/setup-import";
import { clearSetupImport } from "@/lib/setup-import-run";
import { clearWelcomeDraft, readWelcomeDraft, saveWelcomeDraft } from "@/lib/welcome-draft";
import { api, useStore } from "@/state/store";
import { AccessStep } from "./AccessStep";
import { AwayStep } from "./AwayStep";
import { ChiefIntro } from "./ChiefIntro";
import { ConnectStep } from "./ConnectStep";
import { DoneStep } from "./DoneStep";
import { HereStep } from "./HereStep";
import { FIRST_JOB_KEYS, IntakeSteps, isIntakeBeat, withoutStep } from "./IntakeSteps";
import { WelcomeStep } from "./WelcomeStep";
import { aiRuns } from "./welcome-ai";
import { localDesktopPage } from "./WelcomeGate";

const LEAVE_MS = 100;

const FADE_MS = 150;

type Config = ReturnType<typeof useStore>["state"]["config"];

/** A genuine first run on this computer's own page names the person after its account, where their profile has none
 * (never on a Cloud, a Team Cloud or a remote page). The name stays theirs to change in Settings. */
async function nameFromComputer(config: Config, done: (config: NonNullable<Config>) => void): Promise<void> {
  const bridge = window.ogb;
  if (!config || config.onboarding?.completedAt || config.profile?.name?.trim() || config.cloudHome || config.team) return;
  if (!localDesktopPage() || bridge?.remoteClient?.active) return;
  const name = await bridge?.desktopProfile?.systemName().catch(() => null);
  if (!name) return;
  try {
    done(await api<NonNullable<Config>>("/api/config", { method: "PUT", body: JSON.stringify({ profile: { name } }), signal: AbortSignal.timeout(10_000) }));
  } catch {
  }
}

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/** Tab and Shift+Tab stay inside `root`, the way a modal dialog keeps them. */
function trapTab(event: ReactKeyboardEvent<HTMLElement>, root: HTMLElement | null): void {
  if (event.key !== "Tab" || !root) return;
  const focusable = Array.from(root.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.getClientRects().length > 0);
  if (!focusable.length) return;
  const first = focusable[0]!;
  const last = focusable[focusable.length - 1]!;
  if (event.shiftKey && document.activeElement === first) {
    event.preventDefault();
    last.focus();
  } else if (!event.shiftKey && document.activeElement === last) {
    event.preventDefault();
    first.focus();
  }
}

/** The first run, one thing on each screen, then Today: the welcome, connecting an AI, what the person's other AIs know,
 * the Mac's permissions, Corso's questions about the business, and the end. Corso leads the team unless there is another
 * bot to choose, when the Chief of Staff step asks over the app. The first job picked waits in the lead's message box. */
export function WelcomeFlow({
  onDone,
  replay = false,
  initialBeat,
  embedded = false,
  hosted = false,
}: {
  onDone: (botId: string | null) => void;
  replay?: boolean;
  initialBeat?: BeatId;
  embedded?: boolean;
  hosted?: boolean;
}) {
  const { state, dispatch } = useStore();
  const viewer = useViewerEmail();
  const maus = myDefaultBot(state.bots, viewer);
  // A first run keeps its screen in this browser, so a reload resumes it; a replay starts over. A hosted place's
  // browser may hold another person's draft.
  const keepsDraft = !replay && !embedded && !hosted;
  const local = localSetupImport(hosted || state.config?.cloudHome === true);
  const mac = local && window.ogb?.platform === "darwin" && window.ogb.permComputer !== undefined;
  // Most people have no other AI's setup on this Mac, so that screen shows only once a look, taken while they read the
  // first one, hasn't come back empty. A run already on it (a reload) keeps it.
  const [nothingHere, setNothingHere] = useState(false);
  const beats = useMemo(() => beatsFor({ hosted, local, mac, nothingHere }), [hosted, local, mac, nothingHere]);
  const [saved] = useState(() => (keepsDraft ? readWelcomeDraft() : null));
  const [beat, setBeat] = useState<BeatId>(() => resumeBeat(beats, initialBeat ?? saved?.beat));
  const beatNow = useRef(beat);
  beatNow.current = beat;
  useEffect(() => {
    if (!local) return;
    const controller = new AbortController();
    setupImportApi.detect(controller.signal).then(
      (found) => { if (!controller.signal.aborted && detectionCount(found) === 0 && beatNow.current !== "here") setNothingHere(true); },
      () => {},
    );
    return () => controller.abort();
  }, [local]);
  const root = useRef<HTMLDivElement>(null);
  const finishing = useRef(false);
  const record = useRef(state.config?.onboarding);
  record.current = state.config?.onboarding;
  const [answers, setAnswers] = useState<IntakeAnswers>(saved?.answers ?? EMPTY_INTAKE);
  const intake = useRef(answers);
  intake.current = answers;
  const [job, setJob] = useState<FirstJobId | null>(saved?.job ?? null);
  // a first job belongs to its path: picking another path drops it
  const answer = useCallback((next: IntakeAnswers) => {
    if ((next.path ?? null) !== (intake.current.path ?? null)) setJob(null);
    setAnswers(next);
  }, []);
  const firstJob = useRef<FirstJobId | null>(null);
  firstJob.current = job;
  const bots = useRef(state.bots);
  bots.current = state.bots;
  const firstRun = !replay && !embedded && !hosted;
  const empty = firstRun && !state.bots.some((bot) => !bot.hidden && bot.id !== maus?.id);
  const desksFor = useRef<IntakeAnswers | null>(null);
  desksFor.current = embedded || hosted ? null : welcomeDeskAnswers(answers, empty);
  const desksCounted = useRef<(() => void) | null>(null);
  useEffect(() => {
    if (!firstRun) return;
    const release = holdBotCount();
    desksCounted.current = release;
    return release;
  }, [firstRun]);

  useEffect(() => {
    track("onboarding_step", { step: beat, replay });
  }, [beat, replay]);
  useEffect(() => {
    if (!keepsDraft || finishing.current) return;
    const answered = intakeAnswered(answers) || Boolean(answers.checklist?.trim());
    saveWelcomeDraft({ beat, ...(answered ? { answers } : {}), ...(job ? { job } : {}) });
  }, [beat, answers, job, keepsDraft]);

  // A Cloud sheet opened over the welcome never switches the window away from it (CloudAddDialog).
  useEffect(() => (embedded ? undefined : showWelcome()), [embedded]);
  useEffect(() => {
    if (!replay && !embedded && !hosted) void nameFromComputer(state.config, (config) => dispatch({ type: "configStatus", config }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = useCallback(
    async (reason: "completed" | "skipped", botId: string | null) => {
      if (finishing.current) return;
      finishing.current = true;
      track("onboarding_completed", { reason, at: beat, replay });
      setEmailGateDone("submitted");
      if (!replay && !embedded) markWelcomeFinished();
      if (keepsDraft) clearWelcomeDraft();
      clearSetupImport();
      onDone(botId);
      // The first job waits in the chosen bot's message box, for the person to send (Composer's draft id).
      const lead = bots.current.find((bot) => bot.id === botId) ?? maus;
      if (firstJob.current && lead) appendComposerDraft(`bot:${lead.id}:${lead.threadId}`, t(FIRST_JOB_KEYS[firstJob.current]));
      // the path's Desks join the sidebar behind the Chief's chat
      if (desksFor.current) void createFirstRunDesks(desksFor.current, dispatch);
      desksCounted.current?.();
      try {
        const patch = replay ? completionPatch() : firstRunPatch(record.current, new Date());
        const config = await api("/api/config", { method: "PUT", body: JSON.stringify(patch), signal: AbortSignal.timeout(10_000) });
        dispatch({ type: "configStatus", config });
      } catch {
      }
    },
    [beat, dispatch, onDone, replay, embedded, keepsDraft, hosted, maus],
  );

  // The answers join the person's About me once the questions are behind them; a failed save leaves the run going.
  const saveIntake = useCallback(async () => {
    if (!intakeAnswered(answers)) return;
    const aboutMe = mergeAboutMe(state.config?.profile?.aboutMe ?? "", answers);
    try {
      const config = await api<NonNullable<Config>>("/api/config", { method: "PUT", body: JSON.stringify({ profile: { aboutMe } }), signal: AbortSignal.timeout(10_000) });
      dispatch({ type: "configStatus", config });
    } catch {
    }
  }, [answers, state.config?.profile?.aboutMe, dispatch]);

  // The Chief step asks only where it fits and there is another bot to choose; a new install's Corso leads without asking.
  const leads = !hosted && chiefStepFits(state.bots, maus);
  const toChief = leads && chiefChoices(state.bots, maus, viewer).length > 0;
  const leadWithCorso = useCallback((): string | null => {
    if (!leads || !maus) return null;
    if (!replay) stageIntro(maus.id);
    dispatch({ type: "updateBot", botId: maus.id, patch: createChiefPatch(maus, chiefFor(state.bots, maus)) });
    return maus.id;
  }, [leads, maus, replay, dispatch, state.bots]);

  // Each screen fades away before the next comes up; a timer moves on, since a hidden window runs no animation to its end.
  const leaving = useRef(false);
  const go = useCallback((to: BeatId) => {
    leaving.current = true;
    root.current?.animate([{ opacity: 1 }, { opacity: 0 }], { duration: LEAVE_MS, easing: "ease-in", fill: "forwards" });
    setTimeout(() => {
      root.current?.getAnimations().forEach((animation) => animation.cancel());
      leaving.current = false;
      setBeat(to);
    }, LEAVE_MS);
  }, []);
  const next = useCallback(() => {
    if (finishing.current || leaving.current) return;
    if (beat === "firstJob") void saveIntake();
    const to = beats[beats.indexOf(beat) + 1];
    if (!to || (to === "chief" && !toChief)) return void finish("completed", leadWithCorso());
    go(to);
  }, [beat, beats, toChief, finish, go, saveIntake, leadWithCorso]);
  const back = useCallback(() => {
    if (finishing.current || leaving.current) return;
    const to = beats[beats.indexOf(beat) - 1];
    if (to) go(to);
  }, [beat, beats, go]);

  const chief = beat === "chief";
  useEffect(() => {
    if (!chief || embedded) return;
    setChiefStepOpen(true);
    return () => setChiefStepOpen(false);
  }, [chief, embedded]);
  // The scrim fades with the dialog and lets clicks through while Corso lands.
  const fadeScrim = useCallback(() => {
    if (!root.current) return;
    root.current.style.pointerEvents = "none";
    root.current.animate([{ opacity: 1 }, { opacity: 0 }], { duration: FADE_MS, fill: "forwards" });
  }, []);

  const skip = useCallback(() => {
    if (isIntakeBeat(beat)) answer(withoutStep(answers, beat));
    if (beat === "firstJob") setJob(null);
    next();
  }, [beat, answers, answer, next]);
  const restart = useCallback(() => void window.ogb?.relaunch?.().catch(() => {}), []);

  // Escape passes a screen that may be skipped; Enter on the screen or its heading presses the way on while it is open.
  const onKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    if (event.defaultPrevented) return;
    if (event.key === "Escape" && SKIPPABLE_BEATS.includes(beat)) {
      event.preventDefault();
      next();
      return;
    }
    const atTop = event.target === root.current || (event.target instanceof HTMLElement && event.target.dataset.stepHeading !== undefined);
    if (!chief && event.key === "Enter" && atTop) {
      event.preventDefault();
      root.current?.querySelector<HTMLButtonElement>("[data-primary]:not([disabled])")?.click();
      return;
    }
    trapTab(event, root.current);
  };
  const nav = { beat, beats, onNext: next, onBack: back, onSkip: skip };
  const leader = chiefFor(state.bots, maus) ?? maus;
  const lead = { name: leader?.name ?? productName(), color: leader?.color ?? "purple" as const };

  return (
    <div
      ref={root}
      role={chief ? undefined : "dialog"}
      aria-modal={chief ? undefined : true}
      aria-labelledby={chief ? undefined : "welcome-title"}
      tabIndex={-1}
      onKeyDown={onKeyDown}
      data-welcome={beat}
      className={cn(
        "welcome-screen flex outline-none",
        embedded ? "relative h-full w-full" : "fixed inset-0 z-50",
        chief ? "ui-scrim items-center justify-center p-4" : "overflow-y-auto bg-app",
      )}
    >
      {chief ? (
        <ChiefIntro replay={replay} onLeave={fadeScrim} onBack={back} onDone={(botId) => void finish("completed", botId)} />
      ) : isIntakeBeat(beat) ? (
        <IntakeSteps {...nav} beat={beat} answers={answers} setAnswers={answer} job={job} setJob={setJob} />
      ) : beat === "ai" ? (
        <ConnectStep {...nav} />
      ) : beat === "here" ? (
        <HereStep {...nav} client={setupImportApi} />
      ) : beat === "away" ? (
        <AwayStep {...nav} client={setupAnswerApi} />
      ) : beat === "access" ? (
        <AccessStep {...nav} onRestart={restart} />
      ) : beat === "done" ? (
        <DoneStep {...nav} lead={lead} desks={desksFor.current ? pathDesks(desksFor.current).map((desk) => desk.name) : []}
          firstJob={job !== null} hasAi={state.instances.some(aiRuns)} />
      ) : (
        <WelcomeStep {...nav} hosted={hosted} />
      )}
    </div>
  );
}
