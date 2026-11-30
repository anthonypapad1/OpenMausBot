// "Bring what you already use": the skills and MCP servers of a person's other AI tools that the welcome flow finds
// on this computer and brings in.

export type SetupSource = "claudeCode" | "claudeDesktop" | "cursor" | "codex" | "gemini";
export type SkillSource = Extract<SetupSource, "claudeCode" | "codex">;

export type NotesSource = Extract<SetupSource, "claudeCode" | "codex" | "gemini">;
export const SETUP_SOURCES: readonly SetupSource[] = ["claudeCode", "claudeDesktop", "codex", "gemini", "cursor"];

/** Names and counts only, never a file's contents or an env or header value. Everything listed is new here. */
export interface SetupDetection {
  skills: Array<{ name: string; source: SkillSource }>;
  tools: Array<{ name: string; source: SetupSource }>;
  /** Files of standing instructions, and of memory notes, with something new in them. */
  notes: Array<{ source: NotesSource; standing: number; memories: number }>;
}

export interface SetupImportRequest {
  skills?: boolean;
  tools?: boolean;
  notes?: boolean;
  /** Only from these AIs; absent means every one found. */
  sources?: SetupSource[];
}

export function asksFor(request: Pick<SetupImportRequest, "sources">, source: SetupSource): boolean {
  return !request.sources || request.sources.includes(source);
}

export type SkillSkip = "conflict" | "failed";
/** "conflict": a different server already has that name here; "failed": it could not be saved. */
export type ToolSkip = "limit" | "policy" | "busy" | "conflict" | "failed";

/** Names and counts only. `review`: skills added switched off, because the scan flagged them, until a person reads them. */
export interface SetupImportResult {
  skills?: { added: string[]; present: string[]; skipped: Array<{ name: string; reason: SkillSkip }>; filesLeftOut: number; review: string[] };
  tools?: { added: string[]; present: string[]; skipped: Array<{ name: string; reason: ToolSkip }> };
  /** Lines of notes. `secrets` were taken out and `access` left out: lines that asked for more than notes may give. */
  notes?: { added: number; present: number; leftOut: number; secrets: number; access: number; failed: NotesSource[] };
}

export function detectionCount(detection: SetupDetection | null | undefined): number {
  return detection ? detection.skills.length + detection.tools.length + detection.notes.length : 0;
}

/** What each AI on this computer has that is new here, in SETUP_SOURCES order. */
export function detectionBySource(detection: SetupDetection): Array<{ source: SetupSource; skills: number; tools: number; standing: number; memories: number }> {
  return SETUP_SOURCES.map((source) => {
    const notes = detection.notes.find((one) => one.source === source);
    return {
      source,
      skills: detection.skills.filter((one) => one.source === source).length,
      tools: detection.tools.filter((one) => one.source === source).length,
      standing: notes?.standing ?? 0,
      memories: notes?.memories ?? 0,
    };
  }).filter((one) => one.skills + one.tools + one.standing + one.memories > 0);
}

/** Each source once, in the order first found. */
export function detectionSources<Source extends SetupSource>(items: ReadonlyArray<{ source: Source }>): Source[] {
  return [...new Set(items.map((item) => item.source))];
}
