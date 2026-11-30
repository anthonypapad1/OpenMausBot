// The answer a person asked an online AI for and has not brought back yet, kept in this browser so a small reminder can
// offer to finish it. Nothing of the answer itself is kept.
import { useSyncExternalStore } from "react";
import { isOnlineAi, type OnlineAi } from "../../shared/setup-answer";

export const ANSWER_WAIT_KEY = "corso.answerWait";
/** After this the person has moved on, and Settings still offers it. */
const FORGET_AFTER_MS = 14 * 24 * 60 * 60_000;

export interface AnswerWait { ai: OnlineAi; at: number }

let remembered: string | null = null;
const listeners = new Set<() => void>();

function raw(): string | null {
  try { return localStorage.getItem(ANSWER_WAIT_KEY); } catch { return remembered; }
}

function write(value: string | null): void {
  remembered = value;
  try {
    if (value === null) localStorage.removeItem(ANSWER_WAIT_KEY);
    else localStorage.setItem(ANSWER_WAIT_KEY, value);
  } catch {
  }
  for (const listener of listeners) listener();
}

export function readAnswerWait(now = Date.now()): AnswerWait | null {
  try {
    const value = JSON.parse(raw() ?? "null") as Partial<AnswerWait> | null;
    return value && isOnlineAi(value.ai) && typeof value.at === "number" && value.at <= now + 60_000 && now - value.at < FORGET_AFTER_MS ? { ai: value.ai, at: value.at } : null;
  } catch {
    return null;
  }
}

export const waitForAnswer = (ai: OnlineAi, now = Date.now()): void => write(JSON.stringify({ ai, at: now }));
export const stopWaitingForAnswer = (): void => write(null);

export function useAnswerWait(): AnswerWait | null {
  const value = useSyncExternalStore((listener) => { listeners.add(listener); return () => listeners.delete(listener); }, raw, () => null);
  return value === null ? null : readAnswerWait();
}
