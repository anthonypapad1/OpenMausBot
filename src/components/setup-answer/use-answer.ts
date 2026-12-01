import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { openExternalLink } from "@/lib/app-links";
import { stopWaitingForAnswer, useAnswerWait, waitForAnswer } from "@/lib/answer-wait";
import { copyText } from "@/lib/copy-text";
import type { SetupAnswerClient } from "@/lib/setup-answer";
import { refreshDealsToday } from "@/state/deals-today";
import {
  ANSWER_FILE, ANSWER_FILE_MAX_BYTES, answerPrompt, ONLINE_AIS, readAnswer,
  type AnswerProblem, type AnswerSaved, type FoundAnswer, type OnlineAi, type ParsedAnswer,
} from "../../../shared/setup-answer";

const POLL_MS = 3_000;

export type AnswerStage =
  | { at: "ask" }
  | { at: "preview"; text: string; answer: ParsedAnswer; saving: boolean; failed: boolean }
  | { at: "saved"; saved: AnswerSaved };

export type AnswerFault = AnswerProblem | "file";

/** Asking an online AI, getting its answer back (pasted, chosen, dropped or found in Downloads) and saving what is ticked.
 * Downloads is looked at only after `watch.start`, and no longer than this stays on screen. */
export function useAnswer(client: SetupAnswerClient) {
  const wait = useAnswerWait();
  const [ai, setAi] = useState<OnlineAi | null>(wait?.ai ?? null);
  const [copied, setCopied] = useState<"idle" | "copied" | "failed">("idle");
  const [pasted, setPasted] = useState("");
  const [fault, setFault] = useState<AnswerFault | null>(null);
  const [stage, setStage] = useState<AnswerStage>({ at: "ask" });
  const [watching, setWatching] = useState(false);
  const [watchFailed, setWatchFailed] = useState(false);
  const [found, setFound] = useState<FoundAnswer | null>(null);
  const [off, setOff] = useState<ReadonlySet<string>>(new Set());
  const used = useRef(new Set<string>());
  const keyOf = (file: FoundAnswer) => `${file.name}\n${file.modifiedAt}`;

  const read = useCallback((text: string) => {
    const reading = readAnswer(text);
    if (!reading.ok) return setFault(reading.problem);
    setFault(null);
    setOff(new Set());
    setStage({ at: "preview", text, answer: reading.answer, saving: false, failed: false });
  }, []);

  const readFile = useCallback((file: File | undefined) => {
    if (!file) return;
    if (!ANSWER_FILE.test(file.name)) return setFault("file");
    if (file.size > ANSWER_FILE_MAX_BYTES) return setFault("tooLarge");
    void file.text().then(read, () => setFault("file"));
  }, [read]);

  const ask = useCallback(async (next: OnlineAi) => {
    setAi(next);
    setFault(null);
    const result = await copyText(answerPrompt());
    setCopied(result === "copied" ? "copied" : "failed");
    waitForAnswer(next);
    const site = ONLINE_AIS.find((one) => one.id === next);
    if (site) await openExternalLink(site.url).catch(() => {});
  }, []);

  useEffect(() => {
    if (!watching) return;
    let active = true;
    const look = () => void client.watch("GET").then((now) => {
      if (!active) return;
      if (!now.watching) setWatching(false);
      setFound(now.found.find((file) => !used.current.has(keyOf(file))) ?? null);
    }, () => {});
    look();
    const timer = setInterval(look, POLL_MS);
    return () => {
      active = false;
      clearInterval(timer);
      void client.watch("DELETE").catch(() => {});
    };
  }, [watching, client]);

  const startWatch = useCallback(() => {
    setWatchFailed(false);
    void client.watch("POST").then(() => setWatching(true), () => setWatchFailed(true));
  }, [client]);
  const stopWatch = useCallback(() => { setWatching(false); setFound(null); }, []);
  const takeFound = useCallback(() => {
    if (!found) return;
    used.current.add(keyOf(found));
    setFound(null);
    read(found.text);
  }, [found, read]);

  const keep = useMemo(() => (stage.at === "preview" ? stage.answer.items.filter((item) => !off.has(item.key)).map((item) => item.key) : []), [stage, off]);
  const toggle = useCallback((keys: string[], on: boolean) => setOff((now) => {
    const next = new Set(now);
    for (const key of keys) { if (on) next.delete(key); else next.add(key); }
    return next;
  }), []);
  const save = useCallback(async () => {
    if (stage.at !== "preview" || stage.saving || !keep.length) return;
    const preview = stage;
    setStage({ ...preview, saving: true, failed: false });
    try {
      const saved = await client.save({ text: preview.text, ai, keep });
      stopWaitingForAnswer();
      void refreshDealsToday({ fresh: true });
      setWatching(false);
      setStage({ at: "saved", saved });
    } catch {
      setStage({ ...preview, saving: false, failed: true });
    }
  }, [stage, client, ai, keep]);

  const startOver = useCallback(() => {
    setStage({ at: "ask" });
    setPasted("");
    setFault(null);
    setCopied("idle");
  }, []);

  return { wait, ai, copied, pasted, setPasted, fault, stage, read, readFile, ask, off, keep, toggle, save, startOver,
    watch: { on: watching, failed: watchFailed, found, start: startWatch, stop: stopWatch, take: takeFound } };
}

/** Takes every file dropped on the window while `active`. The chat box behind would attach one, and one Send would hand a
 * private answer to a model, so nothing behind sees the drag. */
export function useFileDrop(active: boolean, onFile: (file: File | undefined) => void): boolean {
  const [over, setOver] = useState(false);
  const handler = useRef(onFile);
  handler.current = onFile;
  useEffect(() => {
    if (!active) return;
    const files = (event: DragEvent) => Array.from(event.dataTransfer?.types ?? []).includes("Files");
    const hold = (event: DragEvent) => {
      if (!files(event)) return;
      event.stopPropagation();
      event.preventDefault();
      if (event.type !== "dragleave") setOver(true);
      else if (event.relatedTarget === null) setOver(false);
    };
    const drop = (event: DragEvent) => {
      if (!files(event)) return;
      event.stopPropagation();
      event.preventDefault();
      setOver(false);
      handler.current(event.dataTransfer?.files[0]);
    };
    const listeners = [["dragenter", hold], ["dragover", hold], ["dragleave", hold], ["drop", drop]] as const;
    for (const [type, listener] of listeners) window.addEventListener(type, listener, true);
    return () => {
      for (const [type, listener] of listeners) window.removeEventListener(type, listener, true);
      setOver(false);
    };
  }, [active]);
  return over;
}
