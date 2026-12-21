import { useState, type ReactNode } from "react";
import { X } from "lucide-react";

import { useCaptionChrome } from "@/components/DesktopCapabilities";
import { t } from "@/lib/i18n";
import { PANEL_MIN_WIDTH, useComputerPanelResize } from "../computer-panel-resize";

/** The panel beside the conversation, where the Computer panel sits: its resize edge, its title row and its close
 * button, around whatever it previews. */
export function SidePreviewShell({ title, subtitle, actions, onClose, children, ...data }: {
  title: string;
  subtitle: ReactNode;
  actions?: ReactNode;
  onClose: () => void;
  children: ReactNode;
  "data-app-preview"?: string;
  "data-file-preview"?: string;
}) {
  const { dragProps } = useCaptionChrome();
  const { panelWidth, maxWidth, separatorRef, separatorWidth, onSeparatorKeyDown, onResizeStart, onResizeMove, onResizeEnd } = useComputerPanelResize();
  const [dragging, setDragging] = useState(false);
  return (
    <aside aria-label={t("publishedApps.preview.aria", { name: title })} {...data} style={{ width: panelWidth }}
      className="animate-panel-in relative flex h-full shrink-0 flex-col border-l border-hairline/40 bg-panel max-md:absolute max-md:inset-0 max-md:z-40 max-md:w-full!">
      <div
        ref={separatorRef}
        role="separator"
        aria-orientation="vertical"
        aria-label={t("computer.resizeAria")}
        aria-valuemin={PANEL_MIN_WIDTH}
        aria-valuemax={maxWidth}
        aria-valuenow={separatorWidth ?? undefined}
        tabIndex={0}
        onKeyDown={onSeparatorKeyDown}
        onPointerDown={(event) => { setDragging(true); onResizeStart(event); }}
        onPointerMove={onResizeMove}
        onPointerUp={(event) => { setDragging(false); onResizeEnd(event); }}
        onPointerCancel={(event) => { setDragging(false); onResizeEnd(event); }}
        className="absolute inset-y-0 left-0 z-10 w-1.5 cursor-col-resize hover:bg-accent/40 focus-visible:bg-accent/60 max-md:hidden"
      />
      <header {...dragProps} className="ml-1.5 flex items-center gap-1 py-2.5 pl-2.5 pr-3">
        <div className="min-w-0 flex-1">
          <h2 dir="auto" className="truncate text-[14px] font-semibold text-ink">{title}</h2>
          {subtitle}
        </div>
        {actions}
        <button type="button" className="ui-icon-button shrink-0" aria-label={t("publishedApps.preview.close")} title={t("publishedApps.preview.close")} onClick={onClose}><X size={18} /></button>
      </header>
      {/* A framed page swallows the pointer, so the resize drag would stop the moment it crossed it. */}
      <div className={dragging ? "pointer-events-none flex min-h-0 flex-1 flex-col" : "flex min-h-0 flex-1 flex-col"}>{children}</div>
    </aside>
  );
}
