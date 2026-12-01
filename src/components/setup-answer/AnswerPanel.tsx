import { useEffect, useId, useRef } from "react";
import { ArrowUpRight, Check, FileUp, FolderSearch } from "lucide-react";
import { ClaudeMark, CodexMark, GrokMark, PresetProviderMark } from "@/components/ProviderIcons";
import { productName } from "@/lib/brand";
import { t } from "@/lib/i18n";
import type { LocaleKey } from "@/locales";
import { savedLines } from "@/lib/setup-answer";
import { answerPrompt, ONLINE_AIS, type OnlineAi } from "../../../shared/setup-answer";
import { AnswerPreview } from "./AnswerPreview";
import { useFileDrop, type useAnswer } from "./use-answer";

export type Answer = ReturnType<typeof useAnswer>;
const nameOf = (ai: OnlineAi | null) => ONLINE_AIS.find((one) => one.id === ai)?.name ?? "";
const LINE = "text-[13px] leading-[18px] text-ink-secondary";
const TITLE = "text-[15px] font-medium leading-[22px] text-ink";

export function OnlineAiMark({ ai, size }: { ai: OnlineAi; size: number }) {
  switch (ai) {
    case "chatgpt": return <CodexMark size={size} />;
    case "claude": return <ClaudeMark size={size} />;
    case "gemini": return <PresetProviderMark preset="google" size={size} />;
    case "grok": return <GrokMark size={size} />;
  }
}

function AskList({ answer }: { answer: Answer }) {
  return (
    <section aria-labelledby="answer-ask">
      <h2 id="answer-ask" className={TITLE}>{t("moveIn.answer.ask")}</h2>
      <p className={LINE}>{t("moveIn.answer.askHint")}</p>
      <ul className="mt-2 border-t border-ink">
        {ONLINE_AIS.map(({ id, name }) => (
          <li key={id} className="flex min-h-[48px] items-center gap-4 border-b border-hairline py-1.5">
            <span className="flex size-6 shrink-0 items-center justify-center" aria-hidden="true"><OnlineAiMark ai={id} size={18} /></span>
            <span className="min-w-0 flex-1 truncate text-[15px] leading-[22px] text-ink">{name}</span>
            {answer.ai === id && answer.copied === "copied" && <Check size={16} aria-hidden="true" className="shrink-0 text-success" />}
            <button type="button" data-ask-ai={id} aria-label={t("moveIn.answer.open", { name })} onClick={() => void answer.ask(id)} className="ui-button ui-button-lg shrink-0">
              {t("moveIn.answer.openShort")}<ArrowUpRight size={14} aria-hidden="true" className="rtl:-scale-x-100" />
            </button>
          </li>
        ))}
      </ul>
      <div role="status" className="mt-2 min-h-[18px]">
        {answer.copied === "copied" && <p className="text-[13px] leading-[18px] text-success">{t("moveIn.answer.copied", { name: nameOf(answer.ai) })}</p>}
        {answer.copied === "failed" && <p className="text-[13px] leading-[18px] text-danger">{t("moveIn.answer.copyFailed")}</p>}
      </div>
      {answer.copied === "failed" && (
        <textarea readOnly rows={5} aria-label={t("moveIn.answer.message")} value={answerPrompt()} onFocus={(event) => event.target.select()}
          className="mt-1 w-full resize-y rounded-lg border border-hairline bg-inset px-3 py-2 text-[13px] leading-[18px] text-ink focus:outline-none" />
      )}
    </section>
  );
}

function BringBack({ answer, canWatch }: { answer: Answer; canWatch: boolean }) {
  const picker = useRef<HTMLInputElement>(null);
  const field = useId();
  const { watch } = answer;
  const arrived = useRef<HTMLDivElement>(null);
  const foundName = watch.found?.name;
  useEffect(() => { if (foundName) arrived.current?.scrollIntoView?.({ block: "center" }); }, [foundName]);
  return (
    <section aria-labelledby="answer-back" className="mt-6">
      <h2 id="answer-back" className={TITLE}>{t("moveIn.answer.back")}</h2>
      <p className={LINE}>{t("moveIn.answer.backHint")}</p>
      <div role="status" className="empty:hidden mt-2">
        {watch.failed && <p className="text-[13px] leading-[18px] text-danger">{t("moveIn.answer.watchFailed")}</p>}
        {watch.on && !watch.found && (
          <p data-answer-watching="" className={LINE}>{t("moveIn.answer.watching")}{" "}
            <button type="button" onClick={watch.stop} className="rounded text-accent-text hover:underline">{t("moveIn.answer.watchStop")}</button></p>
        )}
        {watch.found && (
          <div ref={arrived} data-answer-found="" className="flex flex-wrap items-center justify-between gap-3 border-y border-ink py-2">
            <span className="min-w-0 break-words text-[14px] leading-5 text-ink">{t("moveIn.answer.found", { name: watch.found.name })}</span>
            <button type="button" onClick={watch.take} className="ui-button ui-button-lg ui-button-primary shrink-0">{t("moveIn.answer.use")}</button>
          </div>
        )}
      </div>
      <label htmlFor={field} className="sr-only">{t("moveIn.answer.paste")}</label>
      <textarea id={field} data-answer-paste="" rows={3} value={answer.pasted} placeholder={t("moveIn.answer.placeholder")} spellCheck={false}
        aria-invalid={answer.fault ? true : undefined} aria-describedby={answer.fault ? `${field}-fault` : undefined}
        onChange={(event) => answer.setPasted(event.target.value)}
        className="mt-2 max-h-[240px] w-full resize-y rounded-lg border border-hairline bg-inset px-3 py-2 text-[14px] leading-5 text-ink placeholder:text-ink-secondary focus:border-focus focus:outline-none" />
      {answer.fault && <p id={`${field}-fault`} role="alert" className="mt-1 text-[13px] leading-[18px] text-danger">{t(`moveIn.answer.problem.${answer.fault}` as LocaleKey, { app: productName() })}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" data-answer-read="" disabled={!answer.pasted.trim()} onClick={() => answer.read(answer.pasted)} className="ui-button ui-button-lg ui-button-primary">{t("moveIn.answer.read")}</button>
        <button type="button" onClick={() => picker.current?.click()} className="ui-button ui-button-lg"><FileUp size={14} aria-hidden="true" />{t("moveIn.answer.choose")}</button>
        {canWatch && !watch.on && <button type="button" data-answer-watch="" onClick={watch.start} className="ui-button ui-button-lg"><FolderSearch size={14} aria-hidden="true" />{t("moveIn.answer.watch")}</button>}
        <input ref={picker} type="file" accept=".md,.markdown,.txt,text/markdown,text/plain" className="hidden" tabIndex={-1} aria-hidden="true"
          onChange={(event) => { answer.readFile(event.target.files?.[0]); event.target.value = ""; }} />
      </div>
    </section>
  );
}

/** Asking an online AI, checking its answer and saving it, inside whatever holds it: the first run, a dialog or Settings.
 * The holder shows the stage's title (answerTitle) and, with `actionsOutside`, the preview's own buttons. */
export function AnswerPanel({ answer, canWatch, actionsOutside = false }: { answer: Answer; canWatch: boolean; actionsOutside?: boolean }) {
  const { stage } = answer;
  const over = useFileDrop(stage.at === "ask", answer.readFile);
  return (
    <div data-answer-stage={stage.at} className="relative text-start">
      {stage.at === "ask" && <><AskList answer={answer} /><BringBack answer={answer} canWatch={canWatch} /></>}
      {stage.at === "preview" && <AnswerPreview answer={stage.answer} off={answer.off} failed={stage.failed} onToggle={answer.toggle} />}
      {stage.at === "preview" && !actionsOutside && (
        <div className="mt-5 flex flex-wrap gap-2">
          <button type="button" data-answer-save="" disabled={stage.saving || !answer.keep.length} onClick={() => void answer.save()} className="ui-button ui-button-lg ui-button-primary">{saveLabel(answer)}</button>
          <button type="button" disabled={stage.saving} onClick={answer.startOver} className="ui-button ui-button-lg">{t("moveIn.answer.startOver")}</button>
        </div>
      )}
      {stage.at === "saved" && (
        <div data-answer-saved="" role="status" className="flex flex-col gap-1">
          {savedLines(stage.saved).map((line) => <p key={line} className="text-[15px] leading-[22px] text-ink">{line}</p>)}
          <span><button type="button" onClick={answer.startOver} className="ui-button ui-button-lg mt-3">{t("moveIn.answer.another")}</button></span>
        </div>
      )}
      {over && <div aria-hidden="true" data-answer-drop="" className="pointer-events-none fixed inset-3 z-[70] flex items-center justify-center rounded-xl border-2 border-dashed border-accent bg-app/90 text-[20px] text-ink">{t("moveIn.answer.drop")}</div>}
    </div>
  );
}

export function saveLabel(answer: Answer): string {
  return answer.stage.at === "preview" && answer.stage.saving ? t("moveIn.answer.saving") : t("moveIn.answer.save", { count: answer.keep.length });
}

export function answerTitle(answer: Answer): { title: string; lede?: string } {
  if (answer.stage.at === "preview") return { title: t("moveIn.answer.previewTitle"), lede: t("moveIn.answer.previewLede") };
  if (answer.stage.at === "saved") return { title: t("moveIn.answer.savedTitle") };
  return { title: t("moveIn.away.title"), lede: t("moveIn.away.lede", { app: productName() }) };
}
