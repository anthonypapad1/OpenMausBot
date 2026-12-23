import { ConnectAiPlaceContext } from "@/lib/connect-ai-events";
import { t } from "@/lib/i18n";
import { ConnectAiDialog } from "../onboarding/ConnectAi";

/** Over the message box of a Desk with no AI: why it can't answer, and the way to connect one. Send opens the same dialog
 * (Composer's onNeedsAi), so what the person typed stays in the box. */
export function NeedsAiLine({ name, open, onOpen, onClose }: { name: string; open: boolean; onOpen: () => void; onClose: () => void }) {
  return (
    <div data-needs-ai="" className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 bg-app px-5 pb-2 pt-2 text-[13px] leading-5 text-ink-secondary">
      <span dir="auto">{t("chat.needsAi", { bot: name })}</span>
      <button type="button" onClick={onOpen} className="ui-button ui-button-pill">{t("onboarding.meet.connectAi")}</button>
      {open && <ConnectAiPlaceContext.Provider value="chat"><ConnectAiDialog tested={null} onClose={onClose} /></ConnectAiPlaceContext.Provider>}
    </div>
  );
}
