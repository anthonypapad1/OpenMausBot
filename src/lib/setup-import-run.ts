// Bringing in what is on this Mac, in the background: the run outlives the screen that started it, so the person carries
// on and a later screen says how it went.
import { useSyncExternalStore } from "react";
import { track } from "@/lib/analytics";
import type { SetupImportRequest, SetupImportResult } from "../../shared/setup-import";
import type { SetupImportClient } from "./setup-import";

export type SetupImportRun = { status: "idle" } | { status: "working" } | { status: "failed" } | { status: "done"; result: SetupImportResult };

let run: SetupImportRun = { status: "idle" };
const listeners = new Set<() => void>();
const set = (next: SetupImportRun) => { run = next; for (const listener of listeners) listener(); };

/** One at a time; a second start while one is under way does nothing. */
export async function startSetupImport(client: Pick<SetupImportClient, "apply">, request: SetupImportRequest): Promise<void> {
  if (run.status === "working") return;
  set({ status: "working" });
  try {
    const result = await client.apply(request);
    track("setup_import_applied", { skills: result.skills?.added.length ?? 0, tools: result.tools?.added.length ?? 0 });
    set({ status: "done", result });
  } catch {
    set({ status: "failed" });
  }
}

export function clearSetupImport(): void {
  if (run.status !== "working") set({ status: "idle" });
}

export function useSetupImportRun(): SetupImportRun {
  return useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, () => run, () => run);
}
