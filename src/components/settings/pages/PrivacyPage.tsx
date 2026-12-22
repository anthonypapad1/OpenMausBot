import { useState } from "react";
import { t } from "@/lib/i18n";
import { chooseNoteSharing, chooseUsageSharing, sharesFromHere, useSharing } from "@/lib/sharing";
import { LearnMore, SettingRow, SettingsEmptyRow, SettingsGroup, SettingsLinkRow, SettingsRows, Switch } from "../../SettingsPrimitives";
import { SharedItemsDialog } from "../../SharedItemsDialog";
import { InertRow } from "../inert";
import { useSettingsShell } from "../settings-shell";

export const SHARING_DOC_URL = "https://github.com/runcorso/corso/blob/corso/rebrand/docs/analytics.md";

export function PrivacyPage() {
  const { ctx } = useSettingsShell();
  const sharing = useSharing();
  const [open, setOpen] = useState(false);
  const help = t("settings.privacy.help.title"), notes = t("settings.privacy.notes.title"), shared = t("settings.privacy.shared.title");
  if (!sharesFromHere()) {
    return <SettingsGroup block="help-improve">
      <SettingsRows>
        {ctx.desktop
          ? [help, notes].map((title) => <InertRow key={title} title={title} control={<Switch checked={false} tabIndex={-1} aria-label={title} />} />)
          : <SettingsEmptyRow>{t("settings.privacy.browser")}</SettingsEmptyRow>}
      </SettingsRows>
    </SettingsGroup>;
  }
  return <>
    <SettingsGroup block="help-improve" footnote={<>{t("settings.privacy.off")}{" "}<LearnMore href={SHARING_DOC_URL} /></>}>
      <SettingsRows>
        <SettingRow title={help} subtitle={t("settings.privacy.help.hint")}
          message={sharing && !sharing.sends ? t("settings.privacy.test") : undefined}>
          <Switch checked={sharing?.usage === true} disabled={!sharing} aria-label={help} onClick={() => void chooseUsageSharing(!sharing?.usage).catch(() => {})} />
        </SettingRow>
        <div data-settings-block="session-summaries" className="contents">
          <SettingRow title={notes} subtitle={t("settings.privacy.notes.hint")}>
            <Switch checked={sharing?.notes === true} disabled={!sharing} aria-label={notes} onClick={() => void chooseNoteSharing(!sharing?.notes).catch(() => {})} />
          </SettingRow>
        </div>
      </SettingsRows>
    </SettingsGroup>
    <SettingsGroup block="shared-items" footnote={sharing?.deleting ? <span role="status">{t("settings.privacy.deleting")}</span> : undefined}>
      <SettingsRows>
        <SettingsLinkRow title={shared} subtitle={t("settings.privacy.shared.hint")} onClick={() => setOpen(true)} data={{ "data-shared-items": "" }} />
      </SettingsRows>
    </SettingsGroup>
    {open && <SharedItemsDialog onClose={() => setOpen(false)} />}
  </>;
}
