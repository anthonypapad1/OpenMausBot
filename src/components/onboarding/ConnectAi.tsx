import { useCallback, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Check, ChevronDown, LoaderCircle, RefreshCw, X } from "lucide-react";
import { cantRunOnCloud, EngineSetup } from "@/components/EngineSetup";
import { engineReady } from "@/components/EngineLibrary";
import { InstanceProviderMark } from "@/components/ProviderIcons";
import { ModelgoOption } from "@/components/ModelgoOffer";
import { accountName } from "@/lib/ai-names";
import { cn } from "@/lib/cn";
import { useConnectAiPlace, useConnectAiSteps, useDialogOpened } from "@/lib/connect-ai-events";
import { t } from "@/lib/i18n";
import { engineDisplayName } from "@/lib/engine-name";
import { modelgoOfferable } from "@/lib/modelgo-offer";
import { aiChoices, aiWorks, firstAis, organisationSignIn, signInFollows } from "@/lib/onboarding";
import { askInstances } from "@/state/instance-reads";
import { api, useStore, type InstanceInfo } from "@/state/store";
import { freeFallback } from "../../../shared/ai-ranking";
import { OrganisationRow } from "./beats/OrganisationRow";
import { pillWay, SignInPill, useSignInPill } from "./SignInPill";
import type { WelcomeAiNow } from "./welcome-ai";

/** A local-model setup and a step finished in Terminal keep their own words; every other sign-in says the same plain line
 * instead of the setup's technical one. */
function setupFor(instance: InstanceInfo) {
  if (instance.access === "custom") return { intent: "inject" as const };
  return signInFollows(instance)
    ? { intent: "cloud" as const, description: t("onboarding.engines.signInHint", { name: accountName(instance.driverKind) ?? engineDisplayName(instance) }) }
    : { intent: "cloud" as const };
}

function OtherWay({ instance, open, onToggle, onChoose }: { instance: InstanceInfo; open: boolean; onToggle: () => void; onChoose?: () => void }) {
  return (
    <div>
      <button
        type="button"
        onClick={onToggle}
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-4 py-2.5 text-left transition-colors hover:bg-ink/[0.04] focus-visible:outline-offset-[-2px]"
      >
        <span className="flex size-[18px] shrink-0 items-center justify-center">
          <InstanceProviderMark instance={instance} size={18} />
        </span>
        <span className="min-w-0 flex-1 truncate text-[14px] text-ink">{engineDisplayName(instance)}</span>
        <ChevronDown size={14} className={cn("shrink-0 text-ink-secondary transition-transform duration-200", open && "rotate-180")} />
      </button>
      {open && <div onClickCapture={onChoose}><EngineSetup quiet instance={instance} {...setupFor(instance)} className="mx-4 mb-3.5 border-0 bg-inset" /></div>}
    </div>
  );
}

/** One of the first AIs as the welcome offers it: one button that installs it and signs in. Its whole setup, with every
 * other way and what to do when it doesn't work, is one click under it. */
function QuickWay({ instance, first, onDetails, onChoose }: { instance: InstanceInfo; first: boolean; onDetails: () => void; onChoose?: () => void }) {
  const pill = useSignInPill(instance, useConnectAiPlace());
  return (
    <div data-ai-recommended={instance.instanceId} className="animate-rise flex w-full flex-col items-stretch gap-1.5 [&>:first-child]:w-full">
      <SignInPill pill={pill} instance={instance} name={accountName(instance.driverKind) ?? engineDisplayName(instance)} quiet={!first} waiting={false} onDialog={onDetails} onPick={onChoose} />
      {pill.error && <p role="alert" className="text-[13px] leading-[18px] text-danger">{pill.error}</p>}
      <button type="button" data-ai-details={instance.instanceId} onClick={onDetails} className="self-center rounded px-1 text-[13px] leading-[18px] text-ink-secondary hover:text-ink hover:underline">{t("engineSetup.trouble")}</button>
    </div>
  );
}

const FEW_AIS = 5;

/** Every way to connect an AI, until one has answered a test message (`tested`, from useWelcomeAi): Claude's,
 * ChatGPT's and Gemini's own setups first (else the recommended one's), then the organization and every other AI, OpenCode among them. One that
 * didn't answer says why, with Check again; OpenCode's free model is only a backup until the person picks it
 * (`onChoose`). `lead` is the one the person already picked: its setup comes before the rest. */
export function ConnectAi({ hosted = false, tested, lead, onChoose }: { hosted?: boolean; tested: WelcomeAiNow | null; lead?: string; onChoose?: (instanceId: string) => void }) {
  const { state, dispatch } = useStore();
  const organisation = organisationSignIn(window.ogb, { hosted });
  const [failed, setFailed] = useState(false);
  const [checking, setChecking] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [detailed, setDetailed] = useState<readonly string[]>([]);
  const latestRequest = useRef(0);
  const place = useConnectAiPlace(), step = useConnectAiSteps(place);
  // The welcome offered the one-click ways itself, so its dialog has the whole setups.
  const isQuick = (instance: InstanceInfo) => place !== "meet" && pillWay(instance) !== "dialog" && !detailed.includes(instance.instanceId);

  const refresh = useCallback(async (fresh = true) => {
    const request = ++latestRequest.current;
    setChecking(true);
    const asked = askInstances();
    try {
      const d = await api(fresh ? "/api/instances?fresh=1" : "/api/instances", { signal: AbortSignal.timeout(10_000) });
      if (request !== latestRequest.current) return;
      dispatch({ type: "instances", instances: d.instances ?? [], asked });
      setFailed(false);
    } catch {
      if (request === latestRequest.current) setFailed(true);
    } finally {
      if (request === latestRequest.current) setChecking(false);
    }
  }, [dispatch]);

  useEffect(() => {
    void refresh(false);
    return () => {
      latestRequest.current++;
    };
  }, [refresh]);

  const connected = tested && aiWorks(tested) ? tested.instance : undefined;
  const backup = state.instances.find((instance) => engineReady(instance) && freeFallback(instance));
  const cloudHome = state.config?.cloudHome === true;
  const offered = state.instances.filter((instance) => instance.install && !engineReady(instance) && !(cloudHome && cantRunOnCloud(instance)));
  const first = firstAis(state.instances, engineReady).map(({ instance }) => instance).filter((instance) => offered.includes(instance))
    .sort((a, b) => Number(b.instanceId === lead) - Number(a.instanceId === lead));
  const { recommended } = aiChoices(offered);
  const leading = first.length ? first : recommended ? [recommended] : [];
  const others = offered.filter((instance) => !leading.includes(instance));
  const modelgoReady = state.instances.some((instance) => instance.driverKind === "modelgo" && engineReady(instance));
  // Hosted: the organization provides the AI and refuses a key of the person's own.
  const showModelgo = !hosted && !modelgoReady && modelgoOfferable(state.config?.managedPolicy);
  const modelgo = others.find((instance) => instance.driverKind === "modelgo");
  const otherRows = others.filter((instance) => !(showModelgo && instance === modelgo));

  // Two dozen names under the ones most people have only make the choice look hard: they wait behind one row.
  const folded = !more && leading.length > 0 && otherRows.length > FEW_AIS;

  return (
    <div className="flex w-full flex-col">
      {connected ? (
        <p role="status" data-ai-connected className="animate-rise flex items-center gap-2 text-[14px] text-success">
          <Check size={15} strokeWidth={2.5} aria-hidden="true" />
          {/* An AI with no way to send a test message keeps the line it always had. */}
          {t(tested?.state === "passed" ? "onboarding.engines.answered" : "onboarding.engines.connected", { name: engineDisplayName(connected) })}
        </p>
      ) : tested?.state === "testing" ? (
        <p role="status" data-ai-checking className="animate-rise flex items-center gap-2 text-[14px] text-ink-secondary">
          <LoaderCircle size={15} aria-hidden="true" className="shrink-0 animate-spin" />
          {t("onboarding.engines.checkingAnswer", { name: engineDisplayName(tested.instance) })}
        </p>
      ) : (
        <>
          {tested?.state === "failed" && (
            <div role="alert" data-ai-silent className="animate-rise mb-3 w-full rounded-2xl bg-warning/10 px-4 py-3 text-left text-[13px] leading-relaxed text-ink">
              {/* The check's own plain reason (signed out, a used-up limit…) when it gave one. */}
              <p data-ai-reason>{tested.error ?? t("onboarding.engines.noAnswer", { name: engineDisplayName(tested.instance) })}</p>
              {tested.error && <p className="mt-1 text-ink-secondary">{t("onboarding.engines.orAnother")}</p>}
              <button
                type="button"
                onClick={tested.retry}
                className="-mx-2 mt-1.5 flex items-center gap-1.5 rounded-full px-2 py-1 text-[13px] font-medium text-ink transition-colors hover:bg-ink/[0.06]"
              >
                <RefreshCw size={12} aria-hidden="true" />
                {t("common.checkAgain")}
              </button>
            </div>
          )}
          {!tested && backup && (
            <p data-ai-backup className="animate-rise mb-3 text-[13px] text-ink-secondary">
              {t("onboarding.engines.freeBackup", { name: engineDisplayName(backup) })}
            </p>
          )}
          {leading.length ? (
            <div className="flex w-full flex-col gap-3">
              {leading.map((instance, index) => isQuick(instance) ? (
                <QuickWay key={instance.instanceId} instance={instance} first={index === 0} onDetails={() => setDetailed((current) => [...current, instance.instanceId])} onChoose={() => onChoose?.(instance.instanceId)} />
              ) : (
                <div key={instance.instanceId} data-ai-recommended={instance.instanceId} className="animate-rise w-full rounded-2xl bg-card p-4 text-left"
                  onClickCapture={() => { step("chosen", { driverKind: instance.driverKind }); onChoose?.(instance.instanceId); }}>
                  <EngineSetup quiet instance={instance} {...setupFor(instance)} className="border-0 bg-transparent p-0" />
                </div>
              ))}
            </div>
          ) : !tested && !backup && !failed ? (
            <p className="text-[13px] text-ink-secondary" aria-live="polite">{t("common.checking")}</p>
          ) : null}
        </>
      )}
      {failed && <p role="alert" className="mt-2 text-[13px] text-danger">{t("onboarding.engines.error")}</p>}

      {(organisation || otherRows.length > 0 || showModelgo) && (
        <div className="mt-3 w-full divide-y divide-hairline/40 overflow-hidden rounded-2xl bg-card text-left">
          {organisation && (
            <OrganisationRow
              bridge={organisation}
              onOpenSettings={() => dispatch({ type: "toggleAppSettings", open: true, section: "organization" })}
              onConnected={() => void refresh()}
            />
          )}
          {folded && <button type="button" data-more-ais="" onClick={() => setMore(true)}
            className="flex w-full items-center gap-3 px-4 py-2.5 text-left text-[14px] text-ink transition-colors hover:bg-ink/[0.04] focus-visible:outline-offset-[-2px]">
            <span className="min-w-0 flex-1 truncate">{t("onboarding.meet.moreAis", { count: otherRows.length + (showModelgo ? 1 : 0) })}</span>
            <ChevronDown size={14} aria-hidden="true" className="shrink-0 text-ink-secondary" />
          </button>}
          {!folded && showModelgo && <ModelgoOption open={open === "modelgo"} onToggle={() => {
            if (open !== "modelgo") step("chosen", { driverKind: "modelgo" });
            setOpen(open === "modelgo" ? null : "modelgo");
          }}>
            {modelgo && <EngineSetup instance={modelgo} {...setupFor(modelgo)} className="mx-4 mb-3.5 border-0 bg-inset" />}
          </ModelgoOption>}
          {!folded && otherRows.map((instance) => (
            <OtherWay key={instance.instanceId} instance={instance} open={open === instance.instanceId} onChoose={() => onChoose?.(instance.instanceId)}
              onToggle={() => {
                if (open !== instance.instanceId) step("chosen", { driverKind: instance.driverKind });
                setOpen(open === instance.instanceId ? null : instance.instanceId);
              }} />
          ))}
          <button
            type="button"
            onClick={() => void refresh()}
            disabled={checking}
            className="flex w-full items-center gap-1.5 px-4 py-2.5 text-left text-[12px] text-ink-secondary transition-colors hover:bg-ink/[0.04] hover:text-ink focus-visible:outline-offset-[-2px] disabled:opacity-50"
          >
            <RefreshCw size={12} className={checking ? "animate-spin" : ""} />
            {checking ? t("common.checking") : t("common.checkAgain")}
          </button>
        </div>
      )}
    </div>
  );
}

/** "Connect an AI": every way to connect one, over the first screen or the chat, until it is closed. */
export function ConnectAiDialog({ hosted = false, tested, lead, onChoose, onClose }: {
  hosted?: boolean; tested: WelcomeAiNow | null; lead?: string; onChoose?: (instanceId: string) => void; onClose: () => void;
}) {
  useDialogOpened(useConnectAiPlace());
  // On the page itself: inside the chat or a bar, that part's neighbours would draw over it.
  return createPortal(
    <div
      className="ui-scrim fixed inset-0 z-[60] flex items-center justify-center p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="connect-ai-title"
        data-connect-ai=""
        onKeyDown={(event) => {
          if (event.key !== "Escape") return;
          event.preventDefault();
          event.stopPropagation();
          onClose();
        }}
        className="ui-modal animate-pop-in flex max-h-[min(640px,calc(100vh-32px))] w-[440px] max-w-full flex-col overflow-hidden text-left"
      >
        <div className="flex h-[52px] shrink-0 items-center justify-between pl-4 pr-3">
          <h2 id="connect-ai-title" className="text-[14px] font-semibold leading-[22px] text-ink">{t("onboarding.meet.connectAi")}</h2>
          <button type="button" autoFocus onClick={onClose} aria-label={t("common.close")} title={t("common.close")}
            className="flex size-7 items-center justify-center rounded-full text-ink-secondary transition-colors hover:bg-ink/[0.06] hover:text-ink">
            <X size={16} />
          </button>
        </div>
        <div className="ui-modal-divider shrink-0" />
        <div className="min-h-0 overflow-y-auto p-4 [scrollbar-width:thin]">
          <ConnectAi hosted={hosted} tested={tested} lead={lead} onChoose={onChoose} />
        </div>
      </div>
    </div>,
    document.body,
  );
}
