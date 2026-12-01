import { TodaySky, type SkyBot } from "@/components/today/street/TodaySky";
import { brand, productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { StepFrame, type StepNav } from "./StepFrame";

/** The houses that are about to move in. Their names give them their colours (src/lib/desk-marks.ts). */
const STREET: readonly SkyBot[] = ["Deal Desk", "Listing Desk", "Marketing Desk", "Corso", "Inbox Desk", "Compliance Desk"]
  .map((name) => ({ id: name, name, color: "blue" }));
const NOBODY: ReadonlySet<string> = new Set();

/** The first screen. On a hosted place it is the only one, and says whose place it is. */
export function WelcomeStep({ hosted, beat, beats, onNext }: Pick<StepNav, "beat" | "beats" | "onNext"> & { hosted: boolean }) {
  const logo = brand().logo;
  return (
    <StepFrame beat={beat} beats={beats} title={t("moveIn.welcome.title", { app: productName() })}
      lede={hosted ? t("onboarding.hosted.intro") : t("moveIn.welcome.lede")}
      primary={{ label: t("moveIn.welcome.start"), onClick: onNext }}
      sky={logo ? undefined : (heading) => (
        <div data-welcome-street="" className="flex min-h-[360px] flex-1 flex-col [&>*]:flex-1">
          <TodaySky welcome bots={STREET} waitingIds={NOBODY} onOpenBot={() => {}}>{heading}</TodaySky>
        </div>
      )}>
      {logo && <img src={logo} alt="" className="size-[72px] object-contain" />}
    </StepFrame>
  );
}
