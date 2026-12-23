import { useState, type ComponentProps } from "react";
import { ConnectAiPlaceContext } from "@/lib/connect-ai-events";
import { t } from "@/lib/i18n";
import { currentTaskBot, type Bot } from "@/state/store";
import { Composer } from "./Composer";
import { ConnectAiDialog } from "./onboarding/ConnectAi";
import { useNoAi } from "./today/no-ai";

/** The message box of a Desk's chat. While the Desk has no AI, a line over it says why it can't answer, and both that
 * line's button and Send open the way to connect one; what the person typed stays in the box. */
export function DeskComposer({ bot, ...props }: Omit<ComponentProps<typeof Composer>, "bot" | "onNeedsAi"> & { bot: Bot }) {
  const noAi = useNoAi(), needsAi = noAi && !currentTaskBot(bot).modelSelection?.instanceId;
  const [connecting, setConnecting] = useState(false);
  const connect = () => setConnecting(true);
  return <>
    {needsAi && (
      <div data-needs-ai="" className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-3 gap-y-1.5 bg-app px-5 py-2 text-[13px] leading-5 text-ink-secondary">
        <span dir="auto">{t("chat.needsAi", { bot: bot.name })}</span>
        <button type="button" onClick={connect} className="ui-button ui-button-pill">{t("onboarding.meet.connectAi")}</button>
        {connecting && <ConnectAiPlaceContext.Provider value="chat"><ConnectAiDialog tested={null} onClose={() => setConnecting(false)} /></ConnectAiPlaceContext.Provider>}
      </div>
    )}
    <Composer {...props} bot={bot} onNeedsAi={needsAi ? connect : undefined} />
  </>;
}
