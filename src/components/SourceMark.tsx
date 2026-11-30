import type { SetupSource } from "../../shared/setup-import";
import { ClaudeMark, CodexMark, CursorMark, PresetProviderMark } from "./ProviderIcons";

/** The mark of an AI app on this computer. */
export function SourceMark({ source, size }: { source: SetupSource; size: number }) {
  switch (source) {
    case "codex": return <CodexMark size={size} />;
    case "cursor": return <CursorMark size={size} />;
    case "gemini": return <PresetProviderMark preset="google" size={size} />;
    default: return <ClaudeMark size={size} />;
  }
}
