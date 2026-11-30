import { useContext, useState } from "react";
import { SettingRow, SettingsLook } from "@/components/SettingsPrimitives";
import { t } from "@/lib/i18n";
import { setupAnswerApi } from "@/lib/setup-answer";
import { AnswerPanel, answerTitle } from "./AnswerPanel";
import { useAnswer } from "./use-answer";

/** Asking an online AI, opened in place. */
export function OnlineAiSection({ local }: { local: boolean }) {
  const [open, setOpen] = useState(false);
  const settings = useContext(SettingsLook);
  if (!local) return null;
  const panel = open && <div className="px-4 pb-4"><OnlineAnswer /></div>;
  const button = <button type="button" className="ui-button" data-answer-open="" aria-expanded={open} onClick={() => setOpen(!open)}>{t(open ? "common.close" : "settings.import.moveAction")}</button>;
  if (settings) {
    return (
      <div data-import-section="online" className="flex flex-col">
        <SettingRow title={t("moveIn.settings.title")} subtitle={t("moveIn.settings.line")}>{button}</SettingRow>
        {panel}
      </div>
    );
  }
  return (
    <section data-import-section="online" className="rounded-xl bg-card p-4">
      <div className="text-[14px] font-medium leading-5 text-ink">{t("moveIn.settings.title")}</div>
      <div className="mb-3 mt-0.5 text-[13px] leading-[18px] text-ink-secondary">{t("moveIn.settings.line")}</div>
      {button}
      {open && <div className="mt-4"><OnlineAnswer /></div>}
    </section>
  );
}

function OnlineAnswer() {
  const answer = useAnswer(setupAnswerApi);
  const { title, lede } = answerTitle(answer);
  return (
    <>
      {answer.stage.at !== "ask" && <div className="mb-2"><h2 className="text-[14px] font-medium leading-5 text-ink">{title}</h2>{lede && <p className="text-[13px] leading-[18px] text-ink-secondary">{lede}</p>}</div>}
      <AnswerPanel answer={answer} canWatch />
    </>
  );
}
