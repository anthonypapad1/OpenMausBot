import { useEffect, useState } from "react";
import { Check, LoaderCircle } from "lucide-react";
import { engineReady } from "@/components/EngineLibrary";
import { InstanceProviderMark } from "@/components/ProviderIcons";
import { productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { ConnectAiPlaceContext, useConnectAiSteps } from "@/lib/connect-ai-events";
import { engineDisplayName } from "@/lib/engine-name";
import { t } from "@/lib/i18n";
import { aiChoices, aiWorks, firstAis, type FirstAiKind } from "@/lib/onboarding";
import { myDefaultBot, useViewerEmail } from "@/lib/default-bot";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { freeFallback, rankAis } from "../../../shared/ai-ranking";
import { ConnectAiDialog } from "./ConnectAi";
import { SignInPill, useSignInPill } from "./SignInPill";
import { StepFrame, type StepNav } from "./StepFrame";
import { aiRuns, useWelcomeAi, type WelcomeAiNow } from "./welcome-ai";

const works = (instance: InstanceInfo) => aiRuns(instance) && !freeFallback(instance);
const modelOf = (instance: InstanceInfo) => instance.models.default.trim() || instance.models.options.find((option) => option.id.trim())?.id || "";

/** Every AI already signed in, Claude first: the one in use says so, any other is one click. */
function ReadyList({ ready, tested, busy, onUse }: { ready: readonly InstanceInfo[]; tested: WelcomeAiNow | null; busy: string | null; onUse: (instance: InstanceInfo) => void }) {
  return (
    <ul aria-label={t("moveIn.ai.readyList")} data-ready-ais="" className="border-t border-ink">
      {ready.map((instance) => {
        const name = engineDisplayName(instance);
        const state = tested?.instance.instanceId === instance.instanceId ? tested.state : null;
        const using = state === "passed" || state === "untestable";
        const account = instance.snapshot.account?.email;
        return (
          <li key={instance.instanceId} data-ready-ai={instance.instanceId} className="flex min-h-[60px] items-center gap-4 border-b border-hairline py-2.5">
            <span className="flex size-6 shrink-0 items-center justify-center" aria-hidden="true"><InstanceProviderMark instance={instance} size={20} /></span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[15px] font-medium leading-[22px] text-ink">{name}</span>
              <span role={state ? "status" : undefined} className={cn("block truncate text-[13px] leading-[18px]", state === "failed" ? "text-danger" : using ? "text-success" : "text-ink-secondary")}>
                {using ? t("moveIn.ai.using", { app: productName() }) : state === "failed" ? t("moveIn.ai.silent") : state === "testing" ? t("moveIn.ai.checking") : account ? `${t("moveIn.ai.signedIn")} · ${account}` : t("moveIn.ai.signedIn")}
              </span>
            </span>
            {using ? <Check size={18} aria-hidden="true" className="me-2 shrink-0 text-success" />
              : state === "testing" || busy === instance.instanceId ? <LoaderCircle size={16} aria-hidden="true" className="me-2 shrink-0 animate-spin text-ink-secondary motion-reduce:animate-none" />
                : state === "failed" ? <button type="button" onClick={tested!.retry} className="ui-button ui-button-lg shrink-0">{t("common.checkAgain")}</button>
                  : <button type="button" data-use-ai={instance.instanceId} disabled={busy !== null} onClick={() => onUse(instance)} className="ui-button ui-button-lg shrink-0">{t("moveIn.ai.use", { name })}</button>}
          </li>
        );
      })}
    </ul>
  );
}

/** Connecting an AI. What is already signed in is listed first and never asked to sign in again; below it are the
 * sign-ins for the rest and every other way. The way on opens once an AI answered a test message, or cannot be sent one. */
export function ConnectStep({ beat, beats, onNext, onBack }: StepNav) {
  const { state, dispatch } = useStore();
  const maus = myDefaultBot(state.bots, useViewerEmail());
  const [picked, setPicked] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [failed, setFailed] = useState<string | null>(null);
  const [dialog, setDialog] = useState<{ lead?: string } | null>(null);
  const pickedWorks = state.instances.some((instance) => instance.instanceId === picked && aiRuns(instance));
  const tested = useWelcomeAi(pickedWorks ? state.instances.filter((instance) => instance.instanceId === picked) : state.instances, true, picked, "meet");
  const connected = aiWorks(tested);
  const step = useConnectAiSteps("meet");
  const known = state.instances.length > 0;
  useEffect(() => {
    if (!known || tested?.state === "testing") return;
    step("opened", { aiReady: connected, ...(tested ? { driverKind: tested.instance.driverKind } : {}), ...(tested?.state === "failed" ? { reason: tested.reason ?? "other" } : {}) });
  }, [known, connected, tested, step]);

  const ready = rankAis(state.instances.filter((instance) => works(instance) || (instance.instanceId === picked && aiRuns(instance))));
  // Picked and installed, still listing its models: its pill waits until its test message.
  const settling = (instance: InstanceInfo | undefined) => Boolean(instance && instance.instanceId === picked && engineReady(instance) && !aiRuns(instance));
  const first = firstAis(state.instances, works).filter(({ instance }) => !ready.includes(instance) && (instance.install || engineReady(instance)));
  const { recommended } = aiChoices(state.instances.filter((instance) => instance.install && !engineReady(instance)));
  const choice = (kind: FirstAiKind) => first.find((entry) => entry.kind === kind)?.instance;
  const lead = first.length || ready.length ? undefined : recommended;
  const pills = {
    claude: useSignInPill(choice("claude") ?? lead, "meet"),
    chatgpt: useSignInPill(choice("chatgpt"), "meet"),
    gemini: useSignInPill(choice("gemini"), "meet"),
    opencode: useSignInPill(choice("opencode"), "meet"),
  };
  const shown = first.length ? first : ready.length ? [] : [{ kind: "claude" as const, instance: lead }];
  const testing = tested?.state === "testing" ? tested.instance.instanceId : null;
  const failure = shown.map(({ kind }) => pills[kind].error).find(Boolean)
    ?? (failed ? t("moveIn.ai.useFailed", { name: failed }) : tested?.state === "failed" ? tested.error ?? t("onboarding.engines.noAnswer", { name: tested.instance.displayName }) : null);

  const use = async (instance: InstanceInfo) => {
    const selection = { instanceId: instance.instanceId, model: modelOf(instance) };
    step("chosen", { driverKind: instance.driverKind });
    setBusy(instance.instanceId);
    setFailed(null);
    try {
      const config = await api<NonNullable<typeof state.config>>("/api/config", { method: "PUT", body: JSON.stringify({ defaultModelSelection: selection }), timeoutMs: 10_000 });
      dispatch({ type: "configStatus", config });
      if (maus) dispatch({ type: "setModel", botId: maus.id, selection, updateBotDefault: true });
      setPicked(instance.instanceId);
    } catch {
      setFailed(engineDisplayName(instance));
    } finally {
      setBusy(null);
    }
  };

  return (
    <ConnectAiPlaceContext.Provider value="meet">
      <StepFrame beat={beat} beats={beats} onBack={onBack} title={t("moveIn.ai.title")}
        lede={ready.length === 1 ? t("moveIn.ai.readyOne", { name: engineDisplayName(ready[0]!), app: productName() }) : ready.length ? t("moveIn.ai.ready", { app: productName() }) : t("moveIn.ai.none")}
        aside={connected ? null : <button type="button" data-welcome-later="" onClick={() => { step("later"); onNext(); }} className="ui-button ui-button-lg">{t("onboarding.meet.setupLater")}</button>}
        primary={connected ? { label: t("onboarding.intake.continue"), onClick: onNext } : null}>
        {connected && <p role="status" data-ai-connected="" className="sr-only">{t("onboarding.meet.connected", { name: engineDisplayName(tested!.instance) })}</p>}
        {ready.length > 0 && <ReadyList ready={ready} tested={tested} busy={busy} onUse={(instance) => void use(instance)} />}
        {shown.length > 0 && (
          <section aria-label={ready.length ? t("moveIn.ai.another") : t("moveIn.ai.title")} className={cn(ready.length > 0 && "mt-7")}>
            {ready.length > 0 && <h2 className="mb-3 text-[13px] leading-[18px] text-ink-secondary">{t("moveIn.ai.another")}</h2>}
            <div data-first-ais="" className="flex flex-col items-start gap-2 [&>*]:w-full [&>*]:max-w-[320px]">
              {shown.map(({ kind, instance }, index) => (
                <SignInPill key={kind} pill={pills[kind]} instance={instance} quiet={index > 0 || ready.length > 0}
                  name={kind === "chatgpt" ? t("cloudSignIn.codex") : kind === "gemini" ? "Google Gemini" : undefined}
                  setUp={kind === "chatgpt" && instance?.snapshot.state !== "available"}
                  waiting={(testing !== null && instance?.instanceId === testing) || settling(instance)}
                  onDialog={() => setDialog({ lead: instance?.instanceId })} onPick={instance && (() => setPicked(instance.instanceId))} />
              ))}
            </div>
          </section>
        )}
        <button type="button" onClick={() => setDialog({})} className="mt-4 rounded text-[13px] leading-[18px] text-accent-text hover:underline">{t("onboarding.meet.otherWays")}</button>
        {failure && <p role="alert" className="mt-3 text-[13px] leading-[18px] text-danger">{failure}</p>}
      </StepFrame>
      {dialog && <ConnectAiDialog tested={tested} lead={dialog.lead} onChoose={setPicked} onClose={() => setDialog(null)} />}
    </ConnectAiPlaceContext.Provider>
  );
}
