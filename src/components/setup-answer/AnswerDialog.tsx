import { useRef } from "react";
import { X } from "lucide-react";
import { useModalDialog } from "@/hooks/use-modal-dialog";
import { t } from "@/lib/i18n";
import { setupAnswerApi, type SetupAnswerClient } from "@/lib/setup-answer";
import { AnswerPanel, answerTitle } from "./AnswerPanel";
import { useAnswer } from "./use-answer";

/** The same panel over the app, for finishing an answer later. */
export function AnswerDialog({ client = setupAnswerApi, onClose }: { client?: SetupAnswerClient; onClose: () => void }) {
  const dialog = useRef<HTMLDivElement>(null);
  useModalDialog(dialog, onClose);
  const answer = useAnswer(client);
  const { title, lede } = answerTitle(answer);
  return (
    <div className="ui-scrim fixed inset-0 z-[60] flex items-center justify-center p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
      <div ref={dialog} role="dialog" aria-modal="true" aria-labelledby="answer-dialog-title" tabIndex={-1} data-answer-dialog=""
        className="ui-modal animate-pop-in flex max-h-[min(720px,calc(100vh-32px))] w-[580px] max-w-full flex-col overflow-hidden outline-none motion-reduce:animate-none">
        <div className="flex shrink-0 items-start justify-between gap-3 px-5 pt-4">
          <div className="min-w-0">
            <h1 id="answer-dialog-title" className="text-[20px] font-medium leading-7 tracking-[-0.01em] text-ink">{title}</h1>
            {lede && <p className="mt-1 text-[13px] leading-[18px] text-ink-secondary">{lede}</p>}
          </div>
          <button type="button" onClick={onClose} aria-label={t("common.close")} title={t("common.close")} className="ui-icon-button shrink-0 rounded-lg hover:bg-ink/[0.06] hover:text-ink"><X size={16} aria-hidden="true" /></button>
        </div>
        <div key={answer.stage.at} className="min-h-0 overflow-y-auto px-5 pb-5 pt-4 [scrollbar-width:thin]"><AnswerPanel answer={answer} canWatch /></div>
      </div>
    </div>
  );
}
