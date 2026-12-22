// The one setting that fixes a failed turn, on its row: the bot's model picker when its AI is out of credits, limited,
// overloaded or cannot run the model. Sign-in has its own control on the row already (EngineSetup).
import type { ReactNode } from "react";

import { t } from "@/lib/i18n";
import { PHONE_LAYOUT, useMediaQuery } from "@/lib/use-media-query";
import type { Message } from "@/state/store";
import { useStoreSelector } from "@/state/store-select";
import { settingFix } from "../../shared/setting-fixes";
import { ModelPicker } from "./ModelPicker";

/** The control the row shows below Retry. The model picker needs the bot's own conversation (`threadId`); a room's row
 * and the phone layout, whose header has no picker either, leave it out. */
export function useFailedTurnFix(tool: NonNullable<Message["tool"]>, botId: string | undefined, threadId: string | undefined): ReactNode {
  const bot = useStoreSelector((state) => (botId ? state.bots.find((candidate) => candidate.id === botId) : undefined));
  const phone = useMediaQuery(PHONE_LAYOUT);
  const fix = settingFix(tool);
  if (fix === "model" && bot && threadId && !phone) {
    return <div data-failed-turn-fix="model" className="mt-1.5"><ModelPicker bot={bot} threadId={threadId} contained size="sm" label={<span className="text-[13px] text-ink-secondary">{t("chat.error.switchModel")}</span>} /></div>;
  }
  return null;
}
