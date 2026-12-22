import { useSyncExternalStore } from "react";
import type { FeedbackBridge, FeedbackOutcome } from "../../electron/feedback.mjs";

/** Coupled to LIMITS in electron/feedback.mjs, which a page can't load. */
export const FEEDBACK_LIMITS = { message: 4000, email: 254, image: 1_500_000 } as const;
const MAX_SIDE = 2000;

/** A part of the picture to black out, as shares of its width and height. */
export interface Box { x: number; y: number; w: number; h: number }
/** The picture exactly as it would be sent. `url` shows the same bytes. */
export interface Shot { bytes: Uint8Array<ArrayBuffer>; url: string; width: number; height: number }
export interface Draft { message: string; email: string; shot: Shot | null; status: "writing" | "sending" | "sent"; problem: Exclude<FeedbackOutcome, "sent"> | null }

const EMPTY: Draft = { message: "", email: "", shot: null, status: "writing", problem: null };
// Kept until it is sent, also while the panel is closed; never written to disk.
let draft = EMPTY;
const listeners = new Set<() => void>();
export function changeDraft(change: Partial<Draft>): void {
  if ("shot" in change && draft.shot && draft.shot !== change.shot) URL.revokeObjectURL(draft.shot.url);
  draft = { ...draft, ...change };
  for (const listener of listeners) listener();
}
export const clearDraft = () => changeDraft(EMPTY);
export const useDraft = (): Draft => useSyncExternalStore((listener) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}, () => draft, () => draft);

/** Missing in a browser and on a server's page, where Send feedback opens the help page. */
export const feedbackBridge = (): FeedbackBridge | undefined => globalThis.window?.ogb?.feedback;

export const looksLikeEmail = (text: string) => /^[^\s@<>"'(),:;\\[\]]+@[^\s@<>"'(),:;\\[\]]+\.[^\s@<>"'(),:;\\[\]]+$/.test(text);

/** Sends the draft once. Whatever goes wrong, the words, the email and the picture stay in it. */
export async function sendDraft(): Promise<void> {
  const bridge = feedbackBridge();
  if (!bridge || draft.status === "sending") return;
  const { message, email, shot } = draft;
  changeDraft({ status: "sending", problem: null });
  const outcome = await bridge.send({ message: message.trim(), ...(email.trim() ? { email: email.trim() } : {}), ...(shot ? { image: shot.bytes } : {}) }).catch((): FeedbackOutcome => "no_answer");
  if (outcome === "sent") changeDraft({ ...EMPTY, status: "sent" });
  else changeDraft({ status: "writing", problem: outcome });
}

/** An uncovered or covered picture on a canvas, no larger than is needed to read it. */
export async function pictureCanvas(bytes: Uint8Array<ArrayBuffer>): Promise<HTMLCanvasElement> {
  const picture = await createImageBitmap(new Blob([bytes]));
  try {
    return drawn(picture, Math.min(1, MAX_SIDE / Math.max(picture.width, picture.height)));
  } finally {
    picture.close();
  }
}

function drawn(from: HTMLCanvasElement | ImageBitmap, scale: number): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = Math.max(1, Math.round(from.width * scale));
  canvas.height = Math.max(1, Math.round(from.height * scale));
  const context = canvas.getContext("2d")!;
  context.imageSmoothingQuality = "high";
  context.drawImage(from, 0, 0, canvas.width, canvas.height);
  return canvas;
}

/** Whole pixels, rounded outward, so no edge of what a box covers shows through. */
export function boxPixels({ x, y, w, h }: Box, width: number, height: number): [number, number, number, number] {
  const left = Math.max(0, Math.floor(x * width)), top = Math.max(0, Math.floor(y * height));
  return [left, top, Math.min(width, Math.ceil((x + w) * width)) - left, Math.min(height, Math.ceil((y + h) * height)) - top];
}

/** Paints the boxes into the picture itself and only then makes the file, small enough for Corso to take. */
export async function finishShot(canvas: HTMLCanvasElement, boxes: Box[]): Promise<Shot> {
  let picture = drawn(canvas, 1);
  const context = picture.getContext("2d")!;
  context.fillStyle = "#000";
  for (const box of boxes) context.fillRect(...boxPixels(box, picture.width, picture.height));
  for (;;) {
    for (const quality of [0.9, 0.75, 0.6]) {
      const blob = await new Promise<Blob | null>((done) => picture.toBlob(done, "image/jpeg", quality));
      if (!blob) throw new Error("The picture could not be made");
      if (blob.size <= FEEDBACK_LIMITS.image) return { bytes: new Uint8Array(await blob.arrayBuffer()), url: URL.createObjectURL(blob), width: picture.width, height: picture.height };
    }
    picture = drawn(picture, 0.75);
  }
}

const clamp = (value: number, max: number) => Math.min(Math.max(value, 0), max);
/** The box between two points, kept inside the picture. */
export function boxBetween(from: { x: number; y: number }, to: { x: number; y: number }): Box {
  const [x1, x2] = [clamp(from.x, 1), clamp(to.x, 1)].sort((a, b) => a - b) as [number, number];
  const [y1, y2] = [clamp(from.y, 1), clamp(to.y, 1)].sort((a, b) => a - b) as [number, number];
  return { x: x1, y: y1, w: x2 - x1, h: y2 - y1 };
}
export const moveBox = (box: Box, dx: number, dy: number): Box => ({ ...box, x: clamp(box.x + dx, 1 - box.w), y: clamp(box.y + dy, 1 - box.h) });
const SMALLEST = 0.01;
export const sizeBox = (box: Box, dw: number, dh: number): Box => ({ ...box, w: Math.max(SMALLEST, clamp(box.w + dw, 1 - box.x)), h: Math.max(SMALLEST, clamp(box.h + dh, 1 - box.y)) });
