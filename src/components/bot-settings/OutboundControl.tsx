import { useCallback, useEffect, useState } from "react";
import { Send } from "lucide-react";

import { cn } from "@/lib/cn";
import { t } from "@/lib/i18n";
import { api, useStore, type Bot } from "@/state/store";
import { DEFAULT_OUTBOUND_POLICY, SEND_LIMIT_DEFAULT, SEND_LIMIT_MAX, type OutboundPolicy, type SendsToday } from "../../../shared/outbound";
import { ColRow, RowIcon, RowText } from "../bot-panel/rows";
import { Select } from "../Select";
import { SETTINGS_INLINE_INPUT } from "../SettingsPrimitives";

type Change = (policy: OutboundPolicy) => void;
type Choice = OutboundPolicy["policy"];

const choices = () => [
  ["ask", t("permissions.outbound.ask"), t("permissions.outbound.askHint")],
  ["limit", t("permissions.outbound.limit"), t("permissions.outbound.limitHint")],
  ["allow", t("permissions.outbound.allow"), t("permissions.outbound.allowHint")],
] as const;
const chosen = (choice: Choice): OutboundPolicy => choice === "limit" ? { policy: "limit", perDay: SEND_LIMIT_DEFAULT } : { policy: choice };

const REFRESH_MS = 30_000;

/** The number for the daily limit, what today has used of it, and what counts. */
function DailyLimit({ bot, perDay, onChange }: { bot: Bot; perDay: number; onChange: Change }) {
  const { flushBotPatches } = useStore();
  const [draft, setDraft] = useState<string | null>(null);
  const [today, setToday] = useState<SendsToday | null>(null);
  const botId = bot.id;
  const read = useCallback(async () => {
    try {
      // The count starts when the choice is saved, so a change still on its way goes first.
      await flushBotPatches(botId);
      setToday(await api(`/api/bots/${encodeURIComponent(botId)}/sends-today`) as SendsToday);
    } catch {
      setToday(null);
    }
  }, [botId, flushBotPatches]);
  useEffect(() => {
    void read();
    const timer = setInterval(() => void read(), REFRESH_MS);
    const onFocus = () => void read();
    window.addEventListener("focus", onFocus);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [read, perDay, bot.busy]);

  const commit = () => {
    const next = Number(draft);
    if (draft !== null && draft.trim() !== "" && Number.isInteger(next) && next !== perDay) {
      onChange({ policy: "limit", perDay: Math.min(SEND_LIMIT_MAX, Math.max(1, next)) });
    }
    setDraft(null);
  };
  const countFromToday = async () => {
    onChange({ policy: "limit", perDay });
    await read();
  };

  return (
    <div data-daily-limit className="flex min-w-0 flex-col gap-2 text-[13px] leading-[1.35] text-ink-secondary">
      <label className="flex items-center justify-between gap-3 text-ink">
        {t("permissions.outbound.perDay")}
        <input
          data-daily-limit-number
          type="number"
          inputMode="numeric"
          min={1}
          max={SEND_LIMIT_MAX}
          step={1}
          value={draft ?? String(perDay)}
          onChange={(event) => setDraft(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          className={cn(SETTINGS_INLINE_INPUT, "shrink-0")}
        />
      </label>
      <p role="status" className="tabular-nums text-ink empty:hidden">
        {today && (today.used === null ? t("permissions.outbound.usedUnknown") : t("permissions.outbound.usedToday", { used: today.used, limit: perDay }))}
      </p>
      {today?.clockBehind && (
        <p>
          {t("permissions.outbound.clockBehind")}{" "}
          <button type="button" onClick={() => void countFromToday()} className="text-accent hover:underline">{t("permissions.outbound.countFromToday")}</button>
        </p>
      )}
      <p>{t("permissions.outbound.limitCounts")}</p>
      <p>{t("permissions.outbound.limitAsks")}</p>
      <p>{t("permissions.outbound.limitElsewhere")}</p>
    </div>
  );
}

/** Advanced mode's card. */
export function OutboundControl({ bot, onChange }: { bot: Bot; onChange: Change }) {
  const policy = bot.outbound ?? DEFAULT_OUTBOUND_POLICY;
  return (
    <div className="rounded-xl bg-card p-4">
      <div className="text-[15px] font-medium text-ink">{t("permissions.outbound.title")}</div>
      <div className="mt-0.5 text-[13px] text-ink-secondary">
        {t("permissions.outbound.help")}
      </div>
      <div role="group" aria-label={t("permissions.outbound.title")} className="mt-3 flex gap-1 rounded-lg bg-inset p-0.5">
        {choices().map(([value, label, hint]) => (
          <button
            key={value}
            title={hint}
            type="button"
            aria-pressed={policy.policy === value}
            onClick={() => {
              if (value !== policy.policy) onChange(chosen(value));
            }}
            className={cn(
              "flex-1 rounded-md px-2.5 py-1.5 text-[13px] font-medium",
              policy.policy === value ? "bg-raised text-ink" : "text-ink-secondary hover:text-ink",
            )}
          >
            {label}
          </button>
        ))}
      </div>
      {policy.policy === "limit" && <div className="mt-3"><DailyLimit bot={bot} perDay={policy.perDay} onChange={onChange} /></div>}
    </div>
  );
}

/** The same choice as a row of the bot's own Settings page. */
export function OutboundRow({ bot, onChange }: { bot: Bot; onChange: Change }) {
  const policy = bot.outbound ?? DEFAULT_OUTBOUND_POLICY;
  return (
    <ColRow data-panel-row="outbound">
      <div className="flex items-center gap-2.5">
        <RowIcon icon={Send} />
        <RowText title={t("permissions.outbound.title")} hint={choices().find(([value]) => value === policy.policy)?.[2]} />
      </div>
      <div className="flex min-w-0 flex-col gap-2 ps-[38px]">
        <Select size="sm" variant="quiet" className="w-full" aria-label={t("permissions.outbound.title")} value={policy.policy}
          onChange={(event) => onChange(chosen(event.target.value as Choice))}>
          {choices().map(([value, label]) => <option key={value} value={value}>{label}</option>)}
        </Select>
        {policy.policy === "limit" && <DailyLimit bot={bot} perDay={policy.perDay} onChange={onChange} />}
      </div>
    </ColRow>
  );
}
