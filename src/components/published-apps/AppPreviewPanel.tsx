import { useEffect, useRef, useState } from "react";
import { ExternalLink, RotateCw } from "lucide-react";

import { openExternalLink } from "@/lib/app-links";
import { closeAppPreview, useAppPreview } from "@/lib/app-preview";
import { t } from "@/lib/i18n";
import { useStore } from "@/state/store";
import { SidePreviewShell } from "./SidePreviewShell";
import { SiteFrame } from "./SiteFrame";

/** The published app a card's Preview or a link in a message opened, beside the conversation where the Computer panel
 * sits. One panel has that side at a time: it gives way when another one opens. */
export function AppPreviewPanel() {
  const preview = useAppPreview();
  const { state } = useStore();
  const otherPanel = state.computerOpen || state.settingsOpen || state.inspectorOpen || state.activityOpen;
  const hadOtherPanel = useRef(otherPanel);
  useEffect(() => {
    if (otherPanel && !hadOtherPanel.current) closeAppPreview();
    hadOtherPanel.current = otherPanel;
  }, [otherPanel]);
  if (!preview || otherPanel || state.activeView !== "chat") return null;
  return <PreviewPanel key={preview.url} url={preview.url} title={preview.title} loginOnly={preview.loginOnly === true} />;
}

function PreviewPanel({ url, title, loginOnly }: { url: string; title: string; loginOnly: boolean }) {
  const [attempt, setAttempt] = useState(0);
  return (
    <SidePreviewShell title={title} data-app-preview={url} onClose={closeAppPreview}
      subtitle={<p dir="ltr" className="truncate text-[12px] text-ink-secondary" title={url}>{new URL(url).host}</p>}
      actions={<>
        <button type="button" className="ui-icon-button shrink-0" aria-label={t("webPanels.page.reload")} title={t("webPanels.page.reload")} onClick={() => setAttempt((n) => n + 1)}><RotateCw size={16} /></button>
        <button type="button" className="ui-icon-button shrink-0" aria-label={t("webPanels.page.openInBrowser")} title={t("webPanels.page.openInBrowser")} onClick={() => void openExternalLink(url).catch(() => undefined)}><ExternalLink size={16} /></button>
      </>}>
      <SiteFrame url={url} title={title} loginOnly={loginOnly} attempt={attempt} />
    </SidePreviewShell>
  );
}
