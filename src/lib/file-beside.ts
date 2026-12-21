// A file from a message, shown beside the conversation and kept current while the Desk works on it.
import type { Bot, Group, Message } from "@/state/store";
import type { StoreRef } from "@/state/store-ref-context";
import { openFilePreview, type FilePreview } from "./app-preview";

/** Below this the panel would cover the chat, so the file opens in its dialog. */
const BESIDE_FITS = "(min-width: 1024px)";

let panels = 0;
/** Only the main window draws the panel; a chat shown anywhere else keeps the dialog. */
export function filePanelMounted(): () => void {
  panels += 1;
  return () => { panels -= 1; };
}

interface OpenChat { selectedId: string | null; bots: readonly Bot[]; groups: readonly Group[] }

/** The conversation on screen when it is this thread, else undefined. */
export function openConversation(state: OpenChat, threadId: string): Bot | Group | undefined {
  const chat = state.bots.find((bot) => bot.id === state.selectedId) ?? state.groups.find((group) => group.id === state.selectedId);
  return chat?.threadId === threadId ? chat : undefined;
}

/** False when there is no room or no panel for it: the caller shows its dialog. */
export function showFileBesideChat(store: StoreRef | null, preview: FilePreview): boolean {
  if (!store || panels === 0 || !window.matchMedia(BESIDE_FITS).matches) return false;
  const state = store.state();
  if (state.activeView !== "chat" || !openConversation(state, preview.message.threadId)) return false;
  for (const type of ["toggleComputer", "toggleSettings", "toggleInspector", "toggleActivity"] as const) store.dispatch({ type, open: false });
  openFilePreview(preview);
  return true;
}

export interface FileNow { path: string; messageId: string; revision: string }

const sentFile = (message: Message, path: string) =>
  message.attachments?.find((file): file is Extract<typeof file, { kind: "file" }> => file.kind === "file" && file.path === path);

/** Where the file stands now. One a bot attached is a copy made when it was sent, so its newest copy is the last one
 * sent in this conversation from the same original (by name when the original is not known). One a message only links is
 * read where it lies, so it is read again after each step the bot finishes: `revision` changes then. */
export function fileNow(preview: Pick<FilePreview, "path" | "message">, messages: readonly Message[], busy: boolean): FileNow {
  const at = messages.findIndex((message) => message.id === preview.message.messageId);
  const opened = at < 0 ? undefined : sentFile(messages[at]!, preview.path);
  if (opened) {
    for (let index = messages.length - 1; index > at; index -= 1) {
      const message = messages[index]!;
      if (message.role !== "bot" || message.kind !== "text" || message.from?.botId !== messages[at]!.from?.botId) continue;
      const newer = message.attachments?.findLast((file): file is typeof opened => file.kind === "file"
        && (opened.source && file.source ? file.source === opened.source : file.name === opened.name));
      if (newer) return { path: newer.path, messageId: message.id, revision: message.id };
    }
    return { path: preview.path, messageId: preview.message.messageId, revision: preview.message.messageId };
  }
  const steps = messages.reduce((count, message) => count + (message.tool?.ok === undefined ? 0 : 1), 0);
  return { path: preview.path, messageId: preview.message.messageId, revision: `${steps}:${busy ? "working" : "idle"}` };
}
