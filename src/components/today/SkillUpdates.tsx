import { useEffect, useRef, useState } from "react";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/cn";
import { applySkillUpdate, findSkillUpdates, updatesKey, type SkillUpdate } from "@/lib/corso-skill-updates";
import { t } from "@/lib/i18n";
import { api, useStore } from "@/state/store";
import { lineDiff, MAX_DIFF_LINES } from "../../../shared/line-diff";

const NOT_NOW_KEY = "corso.skillUpdates.notNow";
const CONTEXT = 2;

const notNow = (): string | null => { try { return localStorage.getItem(NOT_NOW_KEY); } catch { return null; } };
const rememberNotNow = (key: string) => { try { localStorage.setItem(NOT_NOW_KEY, key); } catch {} };

/** The changed lines of a diff with a little of what surrounds them; long unchanged runs fold to one "…". */
export function changedLines(before: string, after: string): string[] {
  const diff = lineDiff(before, after);
  if (diff.length > MAX_DIFF_LINES) return after.split("\n").map((line) => `+${line}`);
  const near = (index: number) => diff.slice(Math.max(0, index - CONTEXT), index + CONTEXT + 1).some((line) => line[0] !== " ");
  const out: string[] = [];
  diff.forEach((line, index) => {
    if (line[0] !== " " || near(index)) out.push(line);
    else if (out[out.length - 1] !== "…") out.push("…");
  });
  return out;
}

/** Skills Corso shipped newer than the ones the person's Desks have, offered on Today the way an update is: see what
 * changed, update them all, or not now. Nothing changes without the person's OK. */
export function SkillUpdates({ request = api }: { request?: typeof api }) {
  const { state } = useStore();
  const bots = useRef(state.bots);
  bots.current = state.bots;
  const botKey = state.bots.map((bot) => bot.id).join(",");
  const [updates, setUpdates] = useState<SkillUpdate[]>([]);
  const [before, setBefore] = useState<Record<string, string>>({});
  const [open, setOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string[]>([]);
  const [done, setDone] = useState(0);

  useEffect(() => {
    let live = true;
    void findSkillUpdates(bots.current, request).then((found) => {
      if (live) setUpdates(found.length && updatesKey(found) !== notNow() ? found : []);
    });
    return () => { live = false; };
  }, [botKey, request]);

  const names = [...new Set(updates.map((update) => update.name))];
  useEffect(() => {
    if (!open) return;
    for (const name of new Set(updates.map((update) => update.name))) {
      if (before[name] !== undefined) continue;
      const first = updates.find((update) => update.name === name)!;
      void request<{ text: string }>(`/api/bots/${encodeURIComponent(first.botId)}/skills/${encodeURIComponent(name)}`)
        .then(({ text }) => setBefore((current) => ({ ...current, [name]: text })), () => setBefore((current) => ({ ...current, [name]: "" })));
    }
  }, [open, updates, before, request]);

  if (done > 0 && !updates.length) {
    return <p role="status" data-skill-updates="done" className="mt-6 border-y border-hairline py-2.5 text-[15px] leading-[22px] text-ink-secondary">{t(done === 1 ? "today.skillUpdates.done.one" : "today.skillUpdates.done.other", { count: done })}</p>;
  }
  if (!updates.length) return null;

  const update = async () => {
    setBusy(true);
    setFailed([]);
    const results = await Promise.all(updates.map((one) => applySkillUpdate(one, request).then(() => null, () => one)));
    const left = results.filter((one): one is SkillUpdate => one !== null);
    setDone(updates.length - left.length);
    setFailed([...new Set(left.map((one) => one.name))]);
    setUpdates(left);
    setBusy(false);
  };
  const desks = (name: string) => updates.filter((one) => one.name === name).map((one) => one.botName).join(", ");

  return (
    <aside data-skill-updates={updates.length} aria-labelledby="skill-updates-title" className="mt-6 border-y border-hairline py-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="min-w-[220px] flex-1">
          <p id="skill-updates-title" className="text-[15px] font-medium leading-[22px] text-ink">{t(names.length === 1 ? "today.skillUpdates.title.one" : "today.skillUpdates.title.other", { count: names.length })}</p>
          <p className="text-[13px] leading-[18px] text-ink-secondary">{t("today.skillUpdates.body")}</p>
        </div>
        <span className="flex flex-wrap gap-2">
          <button type="button" disabled={busy} onClick={() => { rememberNotNow(updatesKey(updates)); setUpdates([]); }} className="ui-button">{t("today.skillUpdates.notNow")}</button>
          <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className="ui-button">{t(open ? "today.skillUpdates.hide" : "today.skillUpdates.see")}</button>
          <button type="button" data-skill-updates-apply="" disabled={busy} onClick={() => void update()} className="ui-button ui-button-primary">
            {busy && <LoaderCircle size={13} aria-hidden="true" className="animate-spin motion-reduce:animate-none" />}{t("today.skillUpdates.update")}
          </button>
        </span>
      </div>
      {failed.length > 0 && <p role="alert" className="mt-2 text-[13px] leading-[18px] text-danger">{t("today.skillUpdates.failed", { names: failed.join(", ") })}</p>}
      {open && (
        <ul className="mt-3 flex flex-col gap-4">
          {names.map((name) => (
            <li key={name} data-skill-update={name}>
              <p className="text-[13px] leading-[18px] text-ink"><span className="font-medium">{name}</span><span className="text-ink-secondary"> · {desks(name)}</span></p>
              {before[name] === undefined
                ? <p className="mt-1 text-[13px] text-ink-secondary">{t("common.checking")}</p>
                : (
                  <pre className="mt-1.5 max-h-72 overflow-auto whitespace-pre-wrap break-words rounded-2xl bg-inset px-4 py-3 font-mono text-[13px] leading-relaxed text-ink">
                    {changedLines(before[name]!, updates.find((one) => one.name === name)!.text).map((line, index) => (
                      <span key={index} className={cn("block", line[0] === "+" && "text-success", line[0] === "-" && "text-danger line-through", line === "…" && "text-ink-tertiary")}>{line}</span>
                    ))}
                  </pre>
                )}
            </li>
          ))}
        </ul>
      )}
    </aside>
  );
}
