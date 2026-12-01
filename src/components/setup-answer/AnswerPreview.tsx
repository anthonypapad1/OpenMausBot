import { useEffect, useRef } from "react";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { itemLines } from "@/lib/setup-answer";
import { ANSWER_GROUPS, type AnswerGroup, type AnswerItem, type ParsedAnswer } from "../../../shared/setup-answer";

function Removed({ answer }: { answer: ParsedAnswer }) {
  const { secrets, access, over } = answer.removed;
  const lines = [
    answer.complete ? null : t("moveIn.answer.cutOff"),
    secrets ? (secrets === 1 ? t("moveIn.answer.secretsOne") : t("moveIn.answer.secrets", { count: secrets })) : null,
    access ? (access === 1 ? t("moveIn.answer.accessOne") : t("moveIn.answer.access", { count: access })) : null,
    over ? t("moveIn.answer.over", { count: over }) : null,
  ].filter((line) => line !== null);
  return lines.length > 0 && <div role="status" className="flex flex-col gap-1">{lines.map((line) => <p key={line} className="text-[13px] leading-[18px] text-ink">{line}</p>)}</div>;
}

function GroupBox({ label, all, some, onChange }: { label: string; all: boolean; some: boolean; onChange: () => void }) {
  const box = useRef<HTMLInputElement>(null);
  useEffect(() => { if (box.current) box.current.indeterminate = some && !all; }, [some, all]);
  return <input ref={box} type="checkbox" aria-label={label} checked={all} onChange={onChange} className="size-4 shrink-0 accent-[var(--color-accent)]" />;
}

function Group({ group, items, off, onToggle }: { group: AnswerGroup; items: readonly AnswerItem[]; off: ReadonlySet<string>; onToggle: (keys: string[], on: boolean) => void }) {
  const name = t(`moveIn.answer.group.${group}` as LocaleKey);
  const on = items.filter((item) => !off.has(item.key)).length;
  const keys = items.map((item) => item.key);
  return (
    <section data-answer-group={group} aria-labelledby={`answer-${group}`} className="border-t border-ink pt-3">
      <div className="flex items-start gap-3">
        <span className="flex h-[22px] items-center"><GroupBox label={t("moveIn.answer.all", { group: name })} all={on === items.length} some={on > 0} onChange={() => onToggle(keys, on < items.length)} /></span>
        <span className="min-w-0 flex-1">
          <h2 id={`answer-${group}`} className="text-[15px] font-medium leading-[22px] text-ink">{name}</h2>
          <p className="text-[13px] leading-[18px] text-ink-secondary">{t(`moveIn.answer.where.${group}` as LocaleKey)}</p>
        </span>
      </div>
      <ul className="mt-2">
        {items.map((item) => {
          const { title, lines } = itemLines(item);
          return (
            <li key={item.key} className="border-t border-hairline">
              <label className="flex cursor-pointer items-start gap-3 py-2">
                <span className="flex h-[20px] items-center"><input type="checkbox" data-answer-item={item.key} checked={!off.has(item.key)} onChange={(event) => onToggle([item.key], event.target.checked)} className="size-4 shrink-0 accent-[var(--color-accent)]" /></span>
                <span dir="auto" className="min-w-0 flex-1 break-words">
                  <span className="block text-[14px] leading-5 text-ink">{title}</span>
                  {lines.length > 0 && <span className="mt-0.5 block max-h-[180px] overflow-y-auto whitespace-pre-wrap text-[13px] leading-[18px] text-ink-secondary">{lines.join("\n")}</span>}
                </span>
              </label>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

/** What came back, as plain text in groups with a box for each. Nothing is saved until the person presses Save. */
export function AnswerPreview({ answer, off, failed, onToggle }: { answer: ParsedAnswer; off: ReadonlySet<string>; failed: boolean; onToggle: (keys: string[], on: boolean) => void }) {
  return (
    <div data-answer-preview="">
      <Removed answer={answer} />
      <div className="mt-5 flex flex-col gap-6">
        {ANSWER_GROUPS.map((group) => {
          const items = answer.items.filter((item) => item.group === group);
          return items.length > 0 && <Group key={group} group={group} items={items} off={off} onToggle={onToggle} />;
        })}
      </div>
      {failed && <p role="alert" className="mt-4 text-[13px] leading-[18px] text-danger">{t("moveIn.answer.saveFailed")}</p>}
    </div>
  );
}
