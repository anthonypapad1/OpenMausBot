import { useState } from "react";
import { stopWaitingForAnswer, useAnswerWait } from "@/lib/answer-wait";
import { t } from "@/lib/i18n";
import { localSetupImport } from "@/lib/setup-import";
import { useStore } from "@/state/store";
import { ONLINE_AIS } from "../../../shared/setup-answer";
import { AnswerDialog } from "./AnswerDialog";
import { OnlineAiMark } from "./AnswerPanel";

/** One quiet line while an answer the person asked for has not come back, with the way to finish it. */
export function AnswerReminder() {
  const { state } = useStore();
  const wait = useAnswerWait();
  const [open, setOpen] = useState(false);
  if (!localSetupImport(state.config?.cloudHome === true)) return null;
  const name = ONLINE_AIS.find((one) => one.id === wait?.ai)?.name;
  return (
    <>
      {wait && name && (
        <aside data-answer-reminder={wait.ai} className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-2 border-y border-hairline py-2.5">
          <span aria-hidden="true" className="flex shrink-0"><OnlineAiMark ai={wait.ai} size={16} /></span>
          <p className="min-w-[200px] flex-1 text-[15px] leading-[22px] text-ink">{t("moveIn.reminder.waiting", { name })}</p>
          <span className="flex gap-2">
            <button type="button" onClick={stopWaitingForAnswer} className="ui-button">{t("moveIn.reminder.dismiss")}</button>
            <button type="button" data-answer-reminder-open="" onClick={() => setOpen(true)} className="ui-button">{t("moveIn.reminder.add")}</button>
          </span>
        </aside>
      )}
      {open && <AnswerDialog onClose={() => setOpen(false)} />}
    </>
  );
}
