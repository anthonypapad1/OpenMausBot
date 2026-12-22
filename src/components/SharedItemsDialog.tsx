import { useEffect, useState } from "react";
import { intlLocale, t } from "@/lib/i18n";
import { deleteShared, sharedItems, useSharing, type SharedEntry } from "@/lib/sharing";
import type { LocaleKey } from "@/locales";
import { SettingsEmptyRow, SettingsFoldRow, SettingsLook, SettingsRows } from "./SettingsPrimitives";
import { SettingsDialog } from "./settings/SettingsDialog";

interface SharedBody {
  events?: { name: string }[];
  crashes?: { type: string; message: string }[];
  notes?: { text: string }[];
}

/** One entry in a few plain words; its exact contents are under it. */
function summary({ body }: SharedEntry): string {
  const sent = JSON.parse(body) as SharedBody;
  if (sent.notes) return sent.notes.map((note) => note.text).join(" ");
  if (sent.crashes) return sent.crashes.map((crash) => `${crash.type}: ${crash.message}`).join(" · ");
  const counts = new Map<string, number>();
  for (const { name } of sent.events ?? []) counts.set(name, (counts.get(name) ?? 0) + 1);
  return [...counts].map(([name, count]) => `${t(`sharing.event.${name}` as LocaleKey)}${count > 1 ? ` × ${count}` : ""}`).join(" · ");
}

export function SharedItemsDialog({ onClose }: { onClose: () => void }) {
  const sharing = useSharing();
  const [items, setItems] = useState<SharedEntry[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  // Read again whenever main reports a change: a batch arrived, or everything was deleted.
  useEffect(() => {
    let active = true;
    sharedItems().then((next) => { if (active) { setItems(next); setFailed(false); } }, () => { if (active) setFailed(true); });
    return () => { active = false; };
  }, [sharing]);
  const when = new Intl.DateTimeFormat(intlLocale(), { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
  const deleteAll = () => {
    setAsking(false);
    void deleteShared().catch(() => setFailed(true));
  };
  return (
    <SettingsLook.Provider value={true}>
      <SettingsDialog wide title={t("sharing.items.title")} onClose={onClose} footer={asking ? <>
        <p className="mr-auto text-[13px] leading-[18px] text-ink">{t("sharing.items.confirm")}</p>
        <button type="button" className="ui-button" onClick={() => setAsking(false)}>{t("sharing.items.keep")}</button>
        <button type="button" className="ui-button border-transparent bg-danger text-white hover:brightness-110" data-shared-delete="" onClick={deleteAll}>{t("sharing.items.deleteAll")}</button>
      </> : items?.length ? <button type="button" className="ui-button" data-shared-ask="" onClick={() => setAsking(true)}>{t("sharing.items.deleteAll")}</button> : undefined}>
        <p className="text-[13px] leading-[18px] text-ink-secondary">{t("sharing.items.body")}</p>
        {sharing?.deleting && <p role="status" className="text-[13px] leading-[18px] text-ink-secondary">{t("settings.privacy.deleting")}</p>}
        {failed && <p role="alert" className="text-[13px] leading-[18px] text-danger">{t("sharing.items.failed")}</p>}
        <SettingsRows>
          {items?.length === 0 && <SettingsEmptyRow>{t("sharing.items.empty")}</SettingsEmptyRow>}
          {items?.map((item) => (
            <SettingsFoldRow key={item.id} id={item.id} title={t(`sharing.items.${item.kind}`)}
              subtitle={<>
                <span className="block break-words">{summary(item)}</span>
                <span className="mt-0.5 block text-[12px] leading-4">{t(item.arrived ? "sharing.items.sent" : "sharing.items.unconfirmed", { when: when.format(item.at) })}</span>
              </>}
              open={open === item.id} onToggle={() => setOpen(open === item.id ? null : item.id)}>
              <pre data-shared-body="" tabIndex={0} aria-label={t("sharing.items.exact")}
                className="max-h-72 overflow-auto whitespace-pre-wrap break-words px-4 py-3 font-mono text-[12px] leading-4 text-ink-secondary focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-focus">{item.body}</pre>
            </SettingsFoldRow>
          ))}
        </SettingsRows>
      </SettingsDialog>
    </SettingsLook.Provider>
  );
}
