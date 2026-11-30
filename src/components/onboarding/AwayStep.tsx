import { AnswerPanel, answerTitle, saveLabel } from "@/components/setup-answer/AnswerPanel";
import { useAnswer } from "@/components/setup-answer/use-answer";
import { t } from "@/lib/i18n";
import type { SetupAnswerClient } from "@/lib/setup-answer";
import { StepFrame, type StepNav } from "./StepFrame";

/** What an online AI knows: ask it, bring its answer back, check it, or leave it for later. */
export function AwayStep({ beat, beats, onNext, onBack, onSkip, client }: StepNav & { client: SetupAnswerClient }) {
  const answer = useAnswer(client);
  const { title, lede } = answerTitle(answer);
  const saved = answer.stage.at === "saved";
  return (
    <StepFrame beat={beat} beats={beats} part={answer.stage.at} title={title} lede={lede}
      onBack={answer.stage.at === "preview" ? answer.startOver : onBack}
      onSkip={saved ? undefined : onSkip} skipLabel={answer.wait ? t("moveIn.away.later") : undefined}
      primary={saved ? { label: t("onboarding.intake.continue"), onClick: onNext }
        : answer.stage.at === "preview" ? { label: saveLabel(answer), onClick: () => void answer.save(), disabled: answer.stage.saving || !answer.keep.length } : null}>
      <AnswerPanel answer={answer} canWatch actionsOutside />
    </StepFrame>
  );
}
