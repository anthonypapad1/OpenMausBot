import { useEffect, useRef, useState } from "react";

import { closeFilePreview, useFilePreview, type FilePreview } from "@/lib/app-preview";
import { fileNow, filePanelMounted, openConversation } from "@/lib/file-beside";
import { t } from "@/lib/i18n";
import { useStore, type Bot, type Group } from "@/state/store";
import { FileContent } from "./HtmlFilePreview";
import { SidePreviewShell } from "./published-apps/SidePreviewShell";

/** Several steps can finish at once; the file is read again when they pause. */
const SETTLE_MS = 600;

/** An HTML or Markdown file from the open conversation, beside it, kept current while the bot works on it. It gives way
 * when another panel takes that side, and is out of sight while another conversation is open. */
export function FilePreviewPanel() {
  const preview = useFilePreview();
  const { state } = useStore();
  useEffect(filePanelMounted, []);
  const otherPanel = state.computerOpen || state.settingsOpen || state.inspectorOpen || state.activityOpen;
  const hadOtherPanel = useRef(otherPanel);
  useEffect(() => {
    if (otherPanel && !hadOtherPanel.current) closeFilePreview();
    hadOtherPanel.current = otherPanel;
  }, [otherPanel]);
  const chat = preview ? openConversation(state, preview.message.threadId) : undefined;
  if (!preview || !chat || otherPanel || state.activeView !== "chat") return null;
  return <Panel key={`${preview.message.threadId}:${preview.message.messageId}:${preview.path}`} preview={preview} chat={chat} />;
}

function Panel({ preview, chat }: { preview: FilePreview; chat: Bot | Group }) {
  const now = fileNow(preview, chat.messages, "busy" in chat && chat.busy === true);
  const [shown, setShown] = useState(now);
  const { path, messageId, revision } = now;
  useEffect(() => {
    const timer = setTimeout(() => setShown({ path, messageId, revision }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [path, messageId, revision]);
  const close = () => {
    closeFilePreview();
    if (preview.opener?.isConnected) preview.opener.focus();
  };
  return (
    <SidePreviewShell title={preview.name} data-file-preview={shown.path} onClose={close}
      subtitle={<p className="truncate text-[12px] text-ink-secondary">{t("filePreview.follows")}</p>}>
      <div className="flex min-h-0 flex-1 flex-col px-3 pb-3">
        <FileContent kind={preview.kind} path={shown.path} name={preview.name} revision={shown.revision} fill
          message={{ threadId: preview.message.threadId, messageId: shown.messageId }} />
      </div>
    </SidePreviewShell>
  );
}
