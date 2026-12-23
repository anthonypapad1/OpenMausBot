import { Sunrise } from "lucide-react";

import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import type { Bot } from "@/state/store";
import { FRESH_STARTS, type FreshStart } from "../../../shared/fresh-start";
import { ColRow, RowIcon, RowText } from "../bot-panel/rows";
import { Select } from "../Select";

const LABELS: Record<FreshStart, LocaleKey> = {
  morning: "freshStart.morning",
  idle6: "freshStart.idle6",
  idle24: "freshStart.idle24",
};

type Change = (value: FreshStart | null) => void;

function FreshStartSelect({ bot, onChange, simple = false }: { bot: Bot; onChange: Change; simple?: boolean }) {
  return (
    <Select size="sm" variant={simple ? "quiet" : "field"} className={simple ? "w-full" : "shrink-0"} aria-label={t("freshStart.title")} data-fresh-start value={bot.freshStart ?? ""}
      onChange={(event) => onChange((event.target.value || null) as FreshStart | null)}>
      <option value="">{t("freshStart.never")}</option>
      {FRESH_STARTS.map((value) => <option key={value} value={value}>{t(LABELS[value])}</option>)}
    </Select>
  );
}

/** Advanced mode's card. */
export function FreshStartControl({ bot, onChange }: { bot: Bot; onChange: Change }) {
  return (
    <div className="rounded-xl bg-card p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 text-[15px] font-medium text-ink">{t("freshStart.title")}</div>
        <FreshStartSelect bot={bot} onChange={onChange} />
      </div>
      <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">{t("freshStart.help")}</p>
      {bot.freshStart && <p className="mt-1 text-[13px] leading-relaxed text-ink-secondary">{t("freshStart.waits")}</p>}
    </div>
  );
}

/** The same choice as a row of the bot's own Settings page. */
export function FreshStartRow({ bot, onChange }: { bot: Bot; onChange: Change }) {
  return (
    <ColRow data-panel-row="fresh-start">
      <div className="flex items-center gap-2.5">
        <RowIcon icon={Sunrise} />
        <RowText title={t("freshStart.title")} />
      </div>
      <div className="flex flex-col gap-2 ps-[38px] text-[13px] leading-[1.35] text-ink-secondary">
        <FreshStartSelect bot={bot} onChange={onChange} simple />
        <p>{t("freshStart.help")}</p>
        {bot.freshStart && <p>{t("freshStart.waits")}</p>}
      </div>
    </ColRow>
  );
}
