import { useEffect, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { SourceMark } from "@/components/SourceMark";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { sourceSummary, type SetupImportClient } from "@/lib/setup-import";
import { startSetupImport, useSetupImportRun } from "@/lib/setup-import-run";
import { detectionBySource, type SetupDetection, type SetupSource } from "../../../shared/setup-import";
import { StepFrame, type StepNav } from "./StepFrame";

/** What other AIs keep on this Mac, one row each. Bringing it in starts in the background and the person carries on. */
export function HereStep({ beat, beats, onNext, onBack, onSkip, client }: StepNav & { client: SetupImportClient }) {
  const [detection, setDetection] = useState<SetupDetection | null | undefined>(undefined);
  const [off, setOff] = useState<ReadonlySet<SetupSource>>(new Set());
  const [look, setLook] = useState(0);
  const run = useSetupImportRun();
  useEffect(() => {
    // A look while bringing in is under way would offer again what is on its way in.
    if (run.status === "working") return;
    const controller = new AbortController();
    setDetection(undefined);
    client.detect(controller.signal).then(setDetection, () => { if (!controller.signal.aborted) setDetection(null); });
    return () => controller.abort();
  }, [client, look, run.status]);

  const found = detection ? detectionBySource(detection) : [];
  const chosen = found.filter(({ source }) => !off.has(source)).map(({ source }) => source);
  const bring = () => {
    void startSetupImport(client, { skills: true, tools: true, notes: true, sources: chosen });
    onNext();
  };
  const toggle = (source: SetupSource) => setOff((now) => {
    const next = new Set(now);
    if (!next.delete(source)) next.add(source);
    return next;
  });
  return (
    <StepFrame beat={beat} beats={beats} onBack={onBack} onSkip={found.length ? onSkip : undefined} title={t("moveIn.here.title")} lede={detection === undefined || found.length ? t("moveIn.here.lede") : undefined}
      primary={found.length ? { label: t("moveIn.here.bring"), onClick: bring, disabled: !chosen.length } : { label: t("onboarding.intake.continue"), onClick: onNext }}>
      {detection === undefined ? (
        <p role="status" className="flex items-center gap-2 text-[15px] leading-[22px] text-ink-secondary"><LoaderCircle size={15} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />{t("moveIn.here.looking")}</p>
      ) : detection === null ? (
        <p role="alert" className="text-[15px] leading-[22px] text-ink-secondary">{t("moveIn.here.failed")}{" "}
          <button type="button" onClick={() => setLook((count) => count + 1)} className="rounded text-accent-text hover:underline">{t("common.tryAgain")}</button></p>
      ) : !found.length ? (
        <p role="status" data-here-nothing="" className="text-[15px] leading-[22px] text-ink-secondary">{t("moveIn.here.nothing")}</p>
      ) : (
        <>
          <ul className="border-t border-ink">
            {found.map((one) => (
              <li key={one.source} className="border-b border-hairline">
                <label data-here-source={one.source} className="flex min-h-[60px] cursor-pointer items-center gap-4 py-2.5">
                  <input type="checkbox" checked={!off.has(one.source)} onChange={() => toggle(one.source)} className="size-4 shrink-0 accent-[var(--color-accent)]" />
                  <span className="flex size-6 shrink-0 items-center justify-center" aria-hidden="true"><SourceMark source={one.source} size={20} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-medium leading-[22px] text-ink">{t(`onboarding.import.source.${one.source}` as LocaleKey)}</span>
                    <span className="block text-[13px] leading-[18px] text-ink-secondary">{sourceSummary(one)}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
          <p className="mt-3 text-[13px] leading-[18px] text-ink-secondary">{t("moveIn.here.private")}</p>
        </>
      )}
    </StepFrame>
  );
}
