import { HouseAvatar } from "@/components/HouseAvatar";
import { houseColor } from "@/lib/desk-marks";
import { t } from "@/lib/i18n";
import type { MausColor } from "@/lib/mascot";
import { StepFrame, type StepNav } from "./StepFrame";

/** The last screen: the street with everyone in it, and what is waiting. */
export function DoneStep({ beat, beats, onNext, onBack, lead, desks, firstJob, hasAi }: StepNav & { lead: { name: string; color: MausColor }; desks: readonly string[]; firstJob: boolean; hasAi: boolean }) {
  const street = [lead.name, ...desks.filter((name) => name !== lead.name)];
  return (
    <StepFrame beat={beat} beats={beats} onBack={onBack} title={t("moveIn.done.title")} lede={t("moveIn.done.lede", { app: lead.name })}
      primary={{ label: t("moveIn.done.open"), onClick: onNext }}>
      <ul data-done-street="" className="flex flex-wrap items-start gap-x-3 gap-y-4">
        {street.map((name, index) => (
          <li key={name} className="flex w-[82px] flex-col items-center gap-1.5">
            <span className="house-moves-in flex h-[68px] items-end" style={{ animationDelay: `${index * 90}ms` }} aria-hidden="true">
              <HouseAvatar color={houseColor(name, lead.color)} size={index === 0 ? 68 : 56} mood="awake" label="" />
            </span>
            <span className="w-full text-balance text-center text-[13px] leading-[16px] text-ink">{name}</span>
          </li>
        ))}
      </ul>
      {firstJob && <p className="mt-6 text-[15px] leading-[22px] text-ink">{t("moveIn.done.job", { app: lead.name })}</p>}
      {!hasAi && <p className="mt-6 text-[15px] leading-[22px] text-ink-secondary">{t("moveIn.done.noAi")}</p>}
    </StepFrame>
  );
}
