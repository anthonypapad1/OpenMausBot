import { HouseAvatar } from "@/components/HouseAvatar";
import { brand, productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { StepFrame, type StepNav } from "./StepFrame";

const STREET = [["plum", 92], ["indigo", 76], ["sky", 68], ["coral", 72], ["graphite", 64]] as const;

/** The houses that are about to move in, on the line the screen ends with: decoration. */
function Street() {
  return (
    <div aria-hidden="true" data-welcome-street="" className="flex items-end gap-4 max-sm:gap-2 max-sm:[&>:last-child]:hidden">
      {STREET.map(([color, size], index) => (
        <span key={color} className="house-moves-in flex" style={{ animationDelay: `${index * 90}ms` }}>
          <HouseAvatar color={`var(--desk-${color})`} size={size} mood="awake" label="" />
        </span>
      ))}
    </div>
  );
}

/** The first screen. On a hosted place it is the only one, and says whose place it is. */
export function WelcomeStep({ hosted, beat, beats, onNext }: Pick<StepNav, "beat" | "beats" | "onNext"> & { hosted: boolean }) {
  const logo = brand().logo;
  return (
    <StepFrame beat={beat} beats={beats} title={t("moveIn.welcome.title", { app: productName() })}
      lede={hosted ? t("onboarding.hosted.intro") : t("moveIn.welcome.lede")}
      primary={{ label: t("moveIn.welcome.start"), onClick: onNext }}>
      {logo ? <img src={logo} alt="" className="size-[72px] object-contain" /> : <Street />}
    </StepFrame>
  );
}
