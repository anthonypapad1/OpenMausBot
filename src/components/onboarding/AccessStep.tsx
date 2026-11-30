import { useCallback, useEffect, useState } from "react";
import { Check } from "lucide-react";
import { productName } from "@/lib/brand";
import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { StepFrame, type StepNav } from "./StepFrame";

const POLL_MS = 1_500;
type Pane = "accessibility" | "screen";
const PANES: readonly Pane[] = ["accessibility", "screen"];

/** Where each permission stands, read again while the screen shows and when the person comes back from System Settings. */
export function useMacPermissions(): { status: MacPermissions | null; request: (pane: Pane) => void } {
  const [status, setStatus] = useState<MacPermissions | null>(null);
  useEffect(() => {
    let active = true;
    const look = () => void window.ogb?.permComputer?.().then((now) => { if (active) setStatus(now); }, () => {});
    look();
    const timer = setInterval(look, POLL_MS);
    window.addEventListener("focus", look);
    return () => {
      active = false;
      clearInterval(timer);
      window.removeEventListener("focus", look);
    };
  }, []);
  const request = useCallback((pane: Pane) => {
    void window.ogb?.permComputerRequest?.(pane).then((now) => setStatus(now), () => {});
  }, []);
  return { status, request };
}

/** Why a Desk might need Accessibility and Screen Recording, how each stands now, and the way to allow it. Skippable. */
export function AccessStep({ beat, beats, onNext, onBack, onSkip, onRestart }: StepNav & { onRestart: () => void }) {
  const { status, request } = useMacPermissions();
  const [opened, setOpened] = useState<Pane | null>(null);
  const done = status?.accessibility === "on" && status.screen === "on";
  const app = productName();
  return (
    <StepFrame beat={beat} beats={beats} part={PANES.filter((pane) => status?.[pane] === "on").join(" ")} onBack={onBack} onSkip={done ? undefined : onSkip} title={t("moveIn.access.title")} lede={t("moveIn.access.lede")}
      primary={done ? { label: t("onboarding.intake.continue"), onClick: onNext } : null}>
      <ul className="border-t border-ink">
        {PANES.map((pane) => {
          const at = status?.[pane];
          const name = t(`moveIn.access.${pane}`);
          return (
            <li key={pane} data-permission={pane} data-permission-state={at ?? "unknown"} className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-hairline py-3">
              <span className="min-w-[220px] flex-1">
                <span className="block text-[15px] font-medium leading-[22px] text-ink">{name}</span>
                <span className="block text-[13px] leading-[18px] text-ink-secondary">{t(`moveIn.access.${pane}Why`)}</span>
              </span>
              <span role="status" className={cn("flex items-center gap-1.5 text-[13px] leading-[18px]", at === "on" ? "text-success" : "text-ink-secondary")}>
                {at === "on" && <Check size={15} aria-hidden="true" />}
                <span className="sr-only">{name}: </span>{at ? t(`moveIn.access.${at}`) : t("moveIn.access.unknown")}
              </span>
              {at !== "on" && (
                <button type="button" aria-label={t("moveIn.access.openNamed", { name })} onClick={() => { setOpened(pane); request(pane); }} className="ui-button ui-button-lg shrink-0">
                  {t("moveIn.access.open")}
                </button>
              )}
            </li>
          );
        })}
      </ul>
      {status?.screen === "restart" ? (
        <div role="status" data-permission-restart="" className="mt-4 flex flex-wrap items-center gap-3">
          <p className="min-w-[220px] flex-1 text-[13px] leading-[18px] text-ink">{t("moveIn.access.restartHint", { app })}</p>
          {window.ogb?.relaunch && <button type="button" onClick={onRestart} className="ui-button ui-button-lg ui-button-primary shrink-0">{t("moveIn.access.restartNow", { app })}</button>}
        </div>
      ) : opened && !done ? <p role="status" className="mt-4 text-[13px] leading-[18px] text-ink">{t("moveIn.access.hint", { app })}</p> : null}
      {!done && <p className="mt-4 text-[13px] leading-[18px] text-ink-secondary">{t("moveIn.access.later")}</p>}
    </StepFrame>
  );
}
