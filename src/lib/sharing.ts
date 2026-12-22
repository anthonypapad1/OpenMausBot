import { useEffect, useSyncExternalStore } from "react";
import type { SharedEntry, SharingAction, SharingState } from "../../electron/sharing.mjs";

export type { SharedEntry, SharingState } from "../../electron/sharing.mjs";

let state: SharingState | null = null;
let watching = false;
const listeners = new Set<() => void>();
const bridge = () => globalThis.window?.ogb?.sharing;

// The older switch, kept in this page's storage: turned off there, it stays off here.
const OPT_OUT_KEY = "omb-analytics-opt-out";
function keepStoredOptOut(): void {
  try {
    if (localStorage.getItem(OPT_OUT_KEY) === "1") void bridge()?.act("keepOptOut").then(land, () => {});
  } catch {}
}
function rememberUsageChoice(on: boolean): void {
  try {
    localStorage.setItem(OPT_OUT_KEY, on ? "0" : "1");
  } catch {}
}

function land(next: SharingState) {
  state = next;
  for (const listener of listeners) listener();
}

/** Starts following main's sharing state, once per page. */
export function startSharing(): void {
  const sharing = bridge();
  if (!sharing || watching) return;
  watching = true;
  sharing.onChange(land);
  keepStoredOptOut();
  void sharing.state().then(land, () => {});
}

/** The sharing state, or null on a page that shares nothing and until main has answered. */
export function useSharing(): SharingState | null {
  useEffect(startSharing, []);
  return useSyncExternalStore((listener) => {
    listeners.add(listener);
    return () => { listeners.delete(listener); };
  }, () => state, () => null);
}

async function act(action: SharingAction, value?: boolean): Promise<void> {
  const sharing = bridge();
  if (sharing) land(await sharing.act(action, value));
}

/** The person's own click on the switch, which its words stand beside: it answers the notice too. */
export async function chooseUsageSharing(on: boolean): Promise<void> {
  rememberUsageChoice(on);
  await act("usage", on);
}
export const chooseNoteSharing = (on: boolean) => act("notes", on);
export const noteQuestionShown = () => act("notesAsked");
export const deleteShared = () => act("deleteAll");

export const usageShared = (): boolean | undefined => state?.usage;
/** A Desk's change for the person: it can turn sharing off, but on only once the person has seen and answered the notice. */
export async function setUsageSharingFor(on: boolean): Promise<void> {
  if (!on || state?.noticed) await chooseUsageSharing(on);
}

export const sharesFromHere = (): boolean => Boolean(bridge());
/** What was sent in the last 30 days, newest first. */
export const sharedItems = async (): Promise<SharedEntry[]> => (await bridge()?.shared()) ?? [];
