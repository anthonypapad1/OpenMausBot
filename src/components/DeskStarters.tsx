// Under a new Desk's hello: what it does and a few things to ask it, from the catalog the first run and the gallery make
// it from (lib/ready-bots.ts, lib/desks/path-desks.ts). A pick waits in the message box, since most name an example
// address to change first; it goes with the first message. A Desk renamed or given another job by its person has none.
import { useCanWriteIn } from "@/lib/cloud-guest";
import { appendComposerDraft } from "@/lib/drafts";
import { catalogDesk } from "@/lib/desks/path-desks";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { returnFocusToComposer } from "./AskCard";

export function DeskStarters({ botId, threadId }: { botId: string; threadId: string }) {
  const { state } = useStore();
  const bot = state.bots.find((candidate) => candidate.id === botId);
  const canWrite = useCanWriteIn(threadId, bot?.yourAccess) !== false;
  const desk = bot && canWrite ? catalogDesk(bot) : undefined;
  if (!desk) return null;
  const pick = (ask: string) => {
    appendComposerDraft(`bot:${botId}:${threadId}`, ask);
    returnFocusToComposer();
  };
  return (
    <section data-desk-starters={desk.id} aria-label={t("chat.deskStarters.heading")}
      className="w-full max-w-[min(var(--chat-bubble-max),var(--chat-bubble-pct))] rounded-[18px] bg-composer px-2 pb-2 pt-3 ring-[0.5px] ring-ink/10">
      <p dir="auto" className="px-3 text-[14px] leading-5 text-ink">{desk.description}</p>
      <h3 className="px-3 pt-3 text-[13px] leading-[18px] text-ink-secondary">{t("chat.deskStarters.heading")}</h3>
      <div className="mt-1 flex flex-col">
        {desk.tryAsking.map((ask) => (
          <button key={ask} type="button" data-desk-starter="" onClick={() => pick(ask)}
            className="flex min-h-10 items-center rounded-lg px-3 py-2 text-start text-[14px] leading-5 text-ink hover:bg-ink/[0.05]">
            <span dir="auto" className="min-w-0 break-words">{ask}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
