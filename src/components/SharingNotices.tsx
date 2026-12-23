import { useEffect, useState } from "react";
import { MessageSquareText, ShieldCheck } from "lucide-react";
import { cornerPopupWaits } from "@/lib/corner-popup";
import { t } from "@/lib/i18n";
import type { WelcomeViewer } from "@/lib/onboarding";
import { chooseNoteSharing, chooseUsageSharing, noteQuestionShown, useSharing } from "@/lib/sharing";
import { useUpdaterState } from "@/lib/updater";
import { useStore } from "@/state/store";
import { AppNotices } from "./AppNotices";
import { NoticeCard, NotNowButton, PRIMARY_BUTTON } from "./NoticeCard";
import { useOtherDialogOpen } from "./notice-dialogs";
import { Switch } from "./SettingsPrimitives";

/** The words and the switch together: nothing is recorded or sent until the person has closed this. */
export function SharingNotice({ usage }: { usage: boolean }) {
  const [on, setOn] = useState(usage);
  const done = () => void chooseUsageSharing(on).catch(() => {});
  return (
    <NoticeCard titleId="sharing-notice-title" notice="sharing" icon={ShieldCheck} title={t("sharing.notice.title")} dismissLabel={t("common.close")} onDismiss={done}>
      <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{t("sharing.notice.body")}</p>
      <div className="my-3 flex items-center justify-between gap-3">
        <span id="sharing-notice-switch" className="text-[13px] font-medium leading-[18px]">{t("settings.privacy.help.title")}</span>
        <Switch checked={on} aria-labelledby="sharing-notice-switch" onClick={() => setOn(!on)} />
      </div>
      <p className="mb-3 text-[12px] leading-4 text-ink-secondary">{t("sharing.notice.where")}</p>
      <button type="button" className={PRIMARY_BUTTON} onClick={done}>{t("common.done")}</button>
    </NoticeCard>
  );
}

/** Asked once: main marks it asked as it appears, so closing the app without an answer means no. */
export function NotesQuestion({ onDone }: { onDone: () => void }) {
  useEffect(() => { void noteQuestionShown().catch(() => {}); }, []);
  const answer = (yes: boolean) => {
    if (yes) void chooseNoteSharing(true).catch(() => {});
    onDone();
  };
  return (
    <NoticeCard titleId="sharing-notes-title" notice="sharing-notes" icon={MessageSquareText} title={t("sharing.ask.title")} dismissLabel={t("common.close")} onDismiss={() => answer(false)}>
      <p className="mb-3 mt-1 text-[13px] leading-[18px] text-ink-secondary">{t("sharing.ask.body")}</p>
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" className={PRIMARY_BUTTON} onClick={() => answer(true)}>{t("sharing.ask.yes")}</button>
        <NotNowButton label={t("sharing.ask.no")} onClick={() => answer(false)} />
      </div>
    </NoticeCard>
  );
}

/** The two privacy cards come before the app's other notices, which stay quiet while one is up. */
export function SharingNotices({ quiet, viewer }: { quiet: boolean; viewer: WelcomeViewer | null }) {
  const { state } = useStore();
  const updater = useUpdaterState();
  const sharing = useSharing();
  const [asking, setAsking] = useState(false);
  const noticeDue = Boolean(sharing?.sends && !sharing.noticed);
  const askDue = Boolean(sharing?.askNotes);
  const blocked = useOtherDialogOpen(noticeDue || (askDue && !asking));
  const free = !blocked && !cornerPopupWaits(state, updater, { quiet, idle: true, viewer });
  useEffect(() => { if (askDue && free) setAsking(true); }, [askDue, free]);
  const card = noticeDue && free ? <SharingNotice usage={sharing!.usage} /> : asking && !quiet ? <NotesQuestion onDone={() => setAsking(false)} /> : null;
  return <>
    <AppNotices quiet={quiet || card !== null} viewer={viewer} />
    {card}
  </>;
}
