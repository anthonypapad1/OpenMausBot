import { useState } from "react";
import { Switch } from "@/components/SettingsPrimitives";
import { TodaySky, type SkyBot } from "@/components/today/street/TodaySky";
import { brand, productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import { chooseUsageSharing, useSharing } from "@/lib/sharing";
import { StepFrame, type StepNav } from "./StepFrame";

/** The houses that are about to move in. Their names give them their colours (src/lib/desk-marks.ts). */
const STREET: readonly SkyBot[] = ["Deal Desk", "Listing Desk", "Marketing Desk", "Corso", "Inbox Desk", "Compliance Desk"]
  .map((name) => ({ id: name, name, color: "blue" }));
const NOBODY: ReadonlySet<string> = new Set();

/** The first screen. On a hosted place it is the only one, and says whose place it is. */
export function WelcomeStep({ hosted, beat, beats, onNext }: Pick<StepNav, "beat" | "beats" | "onNext"> & { hosted: boolean }) {
  const logo = brand().logo;
  const sharing = useSharing();
  const [chosen, setChosen] = useState<boolean | null>(null);
  const asks = !hosted && sharing?.sends === true && !sharing.noticed;
  const shares = chosen ?? sharing?.usage === true;
  // Going on with the switch in view is the answer: nothing is recorded or sent before it.
  const next = () => {
    if (asks) void chooseUsageSharing(shares).catch(() => {});
    onNext();
  };
  return (
    <StepFrame beat={beat} beats={beats} title={t("moveIn.welcome.title", { app: productName() })}
      lede={hosted ? t("onboarding.hosted.intro") : t("moveIn.welcome.lede")}
      primary={{ label: t("moveIn.welcome.start"), onClick: next }}
      note={asks && (
        <div data-sharing-line="" className="mb-3 flex items-center justify-between gap-6 pt-3">
          <div className="min-w-0">
            <p id="welcome-sharing" className="text-[14px] leading-5 text-ink">{t("settings.privacy.help.title")}</p>
            <p id="welcome-sharing-hint" className="mt-0.5 text-[13px] leading-[18px] text-ink-secondary">{t("sharing.welcome.hint")}</p>
          </div>
          <Switch checked={shares} aria-labelledby="welcome-sharing" aria-describedby="welcome-sharing-hint" onClick={() => setChosen(!shares)} />
        </div>
      )}
      sky={logo ? undefined : (heading) => (
        <div data-welcome-street="" className="flex min-h-[360px] flex-1 flex-col [&>*]:flex-1">
          <TodaySky welcome bots={STREET} waitingIds={NOBODY} onOpenBot={() => {}}>{heading}</TodaySky>
        </div>
      )}>
      {logo && <img src={logo} alt="" className="size-[72px] object-contain" />}
    </StepFrame>
  );
}
