// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { FeedbackBridge, FeedbackOutcome } from "../../../electron/feedback.mjs";
import { LIMITS } from "../../../electron/feedback.mjs";
import { boxBetween, boxPixels, changeDraft, clearDraft, FEEDBACK_LIMITS, moveBox, sizeBox } from "@/lib/feedback";
import { setLocale } from "@/lib/i18n";
import { FeedbackDialog } from "./FeedbackDialog";

let root: Root, onClose: ReturnType<typeof vi.fn<() => void>>;
const send = vi.fn<FeedbackBridge["send"]>();
const find = <T extends HTMLElement>(selector: string) => document.querySelector<T>(selector);
const press = (selector: string) => act(async () => { find(selector)!.click(); });
const type = (selector: string, value: string) => act(async () => {
  const field = find<HTMLInputElement | HTMLTextAreaElement>(selector)!;
  Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), "value")!.set!.call(field, value);
  field.dispatchEvent(new Event("input", { bubbles: true }));
});
const open = () => act(async () => {
  root = createRoot(document.body.appendChild(document.createElement("div")));
  root.render(createElement(FeedbackDialog, { knownEmail: "dana@example.com", onClose }));
});

beforeEach(async () => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  setLocale("en");
  onClose = vi.fn();
  send.mockReset();
  clearDraft();
  (window as { ogb?: unknown }).ogb = { feedback: { about: async () => ({ version: "1.0.4", os: "macOS 15.2", arch: "arm64" }), picture: async () => new Uint8Array(), send } };
  await open();
});
afterEach(async () => { await act(async () => root.unmount()); document.body.replaceChildren(); delete (window as { ogb?: unknown }).ogb; });

it("offers the account's email and sends it only once it is pressed", async () => {
  expect(find<HTMLInputElement>("[name=feedback-email]")!.value).toBe("");
  await type("[name=feedback]", "It broke.");
  send.mockResolvedValue("unavailable");
  await press("[data-feedback-send]");
  expect(send).toHaveBeenLastCalledWith({ message: "It broke." });
  await press("[data-feedback-use-email]");
  await press("[data-feedback-send]");
  expect(send).toHaveBeenLastCalledWith({ message: "It broke.", email: "dana@example.com" });
});

it("lists what goes, with the version and the computer", () => {
  const list = find("[data-feedback-goes]")!.textContent!;
  for (const part of ["Corso 1.0.4", "macOS 15.2, arm64", "Email", "Screenshot"]) expect(list).toContain(part);
});

it("keeps everything when sending fails, says so, and doesn't try again", async () => {
  const shot = { bytes: new Uint8Array([1]), url: "blob:kept", width: 2, height: 1 };
  await type("[name=feedback]", "It broke.");
  await act(async () => changeDraft({ shot }));
  for (const outcome of ["no_answer", "unavailable", "too_often", "too_big", "refused", "test_copy"] satisfies FeedbackOutcome[]) {
    send.mockClear().mockResolvedValue(outcome);
    await press("[data-feedback-send]");
    expect(find("[data-feedback-problem]")!.dataset.feedbackProblem).toBe(outcome);
    expect(find("[data-feedback-problem]")!.textContent).not.toContain("feedback.");
    expect(find<HTMLTextAreaElement>("[name=feedback]")!.value).toBe("It broke.");
    expect(find("img")!.getAttribute("src")).toBe("blob:kept");
    expect(send).toHaveBeenCalledTimes(1);
  }
  await act(async () => root.unmount());
  await open();
  expect(find<HTMLTextAreaElement>("[name=feedback]")!.value).toBe("It broke.");
});

it("stops a wrong email before it goes", async () => {
  await type("[name=feedback]", "It broke.");
  await type("[name=feedback-email]", "dana@");
  await press("[data-feedback-send]");
  expect(send).not.toHaveBeenCalled();
  expect(find("[role=alert]")).not.toBeNull();
});

it("thanks the person and starts afresh once it is sent", async () => {
  await type("[name=feedback]", "It broke.");
  send.mockResolvedValue("sent");
  await press("[data-feedback-send]");
  expect(find("[role=status]")!.textContent).toContain("We got your feedback");
  await press("[data-autofocus]");
  expect(onClose).toHaveBeenCalledOnce();
  expect(find<HTMLTextAreaElement>("[name=feedback]")!.value).toBe("");
});

it("covers whole pixels, never a part of one less", () => {
  expect(boxPixels({ x: 0.101, y: 0.101, w: 0.1, h: 0.1 }, 100, 50)).toEqual([10, 5, 11, 6]);
  expect(boxPixels({ x: 0, y: 0, w: 1, h: 1 }, 1361, 849)).toEqual([0, 0, 1361, 849]);
});

it("keeps a box inside the picture whichever way it is drawn, moved or sized", () => {
  expect(boxBetween({ x: 1.2, y: 0.5 }, { x: 0.5, y: -1 })).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.5 });
  expect(moveBox({ x: 0.5, y: 0.5, w: 0.5, h: 0.25 }, 0.3, -0.9)).toEqual({ x: 0.5, y: 0, w: 0.5, h: 0.25 });
  expect(sizeBox({ x: 0.5, y: 0.5, w: 0.1, h: 0.1 }, 9, -9)).toEqual({ x: 0.5, y: 0.5, w: 0.5, h: 0.01 });
});

it("has the sender's own limits", () => expect(FEEDBACK_LIMITS).toEqual(LIMITS));
