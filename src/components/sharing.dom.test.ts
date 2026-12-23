// @vitest-environment happy-dom
import { act, createElement, type ReactNode } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SharedEntry, SharingState } from "../../electron/sharing.mjs";

import { setLocale } from "@/lib/i18n";

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const BODY = '{"app":{"version":"1.0.3"},"events":[{"name":"app_open"},{"name":"message_sent"},{"name":"message_sent"}]}';
let host: HTMLDivElement;
let root: Root;
let state: SharingState;
let shared: SharedEntry[];
let act_: ReturnType<typeof vi.fn>;

function install(over: Partial<SharingState> = {}) {
  state = { sends: true, noticed: false, usage: true, notes: false, askNotes: false, deleting: false, ...over };
  shared = [{ id: "e1", kind: "usage", at: Date.parse("2027-01-11T15:00:00Z"), body: BODY, arrived: true }];
  let listener = (_state: SharingState) => {};
  act_ = vi.fn(async (action: string, value?: boolean) => {
    state = action === "usage" ? { ...state, usage: value!, noticed: true } : action === "notes" ? { ...state, notes: value!, askNotes: false } : action === "notesAsked" ? { ...state, askNotes: false } : { ...state, deleting: true };
    if (action === "deleteAll") shared = [];
    listener(state);
    return state;
  });
  (window as { ogb?: unknown }).ogb = { sharing: { state: async () => state, shared: async () => shared, act: act_, report: vi.fn(), onChange: (next: typeof listener) => { listener = next; return () => {}; } } };
}

beforeEach(() => {
  vi.resetModules();
  setLocale("en");
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  delete (window as { ogb?: unknown }).ogb;
});
const render = (node: ReactNode) => act(async () => root.render(node));
const click = (element: Element | null | undefined) => act(async () => (element as HTMLElement).click());
const button = (text: string) => [...document.querySelectorAll("button")].find((each) => each.textContent === text);
const switches = () => [...document.querySelectorAll<HTMLElement>('[role="switch"]')];

describe("the first screen's line", () => {
  const welcome = async (hosted = false) => {
    const { WelcomeStep } = await import("./onboarding/WelcomeStep");
    const onNext = vi.fn();
    await render(createElement(WelcomeStep, { hosted, beat: "meet", beats: ["meet", "ai", "done"], onNext }));
    return onNext;
  };

  it("shows the switch, and only going on answers it", async () => {
    install();
    const onNext = await welcome();
    expect(switches()[0]!.getAttribute("aria-checked")).toBe("true");
    await click(switches()[0]);
    expect(act_).not.toHaveBeenCalled();
    await click(document.querySelector("[data-primary]"));
    expect(act_.mock.calls).toEqual([["usage", false]]);
    expect(onNext).toHaveBeenCalledOnce();
    expect(localStorage.getItem("omb-analytics-opt-out")).toBe("1");
  });

  it("starts off where the region asks first, and is left out once answered, on a hosted place and in a browser", async () => {
    install({ usage: false });
    await welcome();
    expect(switches()[0]!.getAttribute("aria-checked")).toBe("false");
    vi.resetModules(); install({ noticed: true });
    await welcome();
    expect(switches()).toEqual([]);
    vi.resetModules(); install();
    await welcome(true);
    expect(switches()).toEqual([]);
    vi.resetModules(); delete (window as { ogb?: unknown }).ogb;
    await welcome();
    expect(switches()).toEqual([]);
  });
});

describe("the cards", () => {
  it("an existing install is told once, and closing the card keeps what its switch shows", async () => {
    install();
    const { SharingNotice } = await import("./SharingNotices");
    await render(createElement(SharingNotice, { usage: true }));
    expect(document.body.textContent).toContain("Nothing is sent until you close this.");
    expect(act_).not.toHaveBeenCalled();
    await click(switches()[0]);
    await click(document.querySelector('[aria-label="Close"]'));
    expect(act_.mock.calls).toEqual([["usage", false]]);
  });

  it("the summaries question is marked asked as it appears; only a yes turns them on", async () => {
    install({ noticed: true, askNotes: true });
    const { NotesQuestion } = await import("./SharingNotices");
    const onDone = vi.fn();
    await render(createElement(NotesQuestion, { onDone }));
    expect(act_.mock.calls).toEqual([["notesAsked", undefined]]);
    await click(button("No thanks"));
    expect(act_).toHaveBeenCalledTimes(1);
    await click(button("Share summaries"));
    expect(act_.mock.calls[1]).toEqual(["notes", true]);
    expect(onDone).toHaveBeenCalledTimes(2);
  });
});

describe("the notice on a first run", () => {
  it("waits behind the first screen's dialog and comes up once that closes", async () => {
    vi.useFakeTimers();
    vi.doMock("@/state/store", async (original) => ({ ...(await original<object>()), useStore: () => ({ state: {} }) }));
    vi.doMock("./AppNotices", () => ({ AppNotices: () => null }));
    vi.doMock("@/lib/corner-popup", async (original) => ({ ...(await original<object>()), cornerPopupWaits: () => false }));
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    dialog.checkVisibility = () => true;
    try {
      install();
      document.body.append(dialog);
      const { SharingNotices } = await import("./SharingNotices");
      await render(createElement(SharingNotices, { quiet: false, viewer: null }));
      await act(async () => vi.advanceTimersByTime(1_100));
      expect(document.body.textContent).not.toContain("Nothing is sent until you close this.");
      dialog.remove();
      await act(async () => vi.advanceTimersByTime(1_100));
      expect(document.body.textContent).toContain("Nothing is sent until you close this.");
    } finally {
      dialog.remove();
      vi.doUnmock("@/state/store"); vi.doUnmock("./AppNotices"); vi.doUnmock("@/lib/corner-popup");
      vi.useRealTimers();
    }
  });
});

describe("what's been shared", () => {
  it("shows each request in plain words and, opened, exactly as it was sent", async () => {
    install({ noticed: true });
    const { SharedItemsDialog } = await import("./SharedItemsDialog");
    await render(createElement(SharedItemsDialog, { onClose: () => {} }));
    expect(document.body.textContent).toContain("Opened Corso · Sent a message × 2");
    expect(document.querySelector("[data-shared-body]")).toBeNull();
    await click(document.querySelector('[data-settings-disclosure="e1"] button'));
    expect(document.querySelector("[data-shared-body]")!.textContent).toBe(BODY);
  });

  it("deletes all of it after a second click, and says Corso's copy is still to go", async () => {
    install({ noticed: true });
    const { SharedItemsDialog } = await import("./SharedItemsDialog");
    await render(createElement(SharedItemsDialog, { onClose: () => {} }));
    await click(document.querySelector("[data-shared-ask]"));
    expect(act_).not.toHaveBeenCalled();
    await click(document.querySelector("[data-shared-delete]"));
    expect(act_.mock.calls).toEqual([["deleteAll", undefined]]);
    expect(document.body.textContent).toContain("Nothing has been shared in the last 30 days.");
    expect(document.body.textContent).toContain("Corso's copy isn't deleted yet.");
  });
});

it("an opt-out kept only in this page's storage reaches the app as soon as the page starts", async () => {
  install();
  localStorage.setItem("omb-analytics-opt-out", "1");
  (await import("@/lib/sharing")).startSharing();
  expect(act_.mock.calls[0]![0]).toBe("keepOptOut");
});

it("a Desk can turn sharing off, and on only after the notice was answered", async () => {
  install();
  const { setUsageSharingFor, startSharing } = await import("@/lib/sharing");
  startSharing();
  await act(async () => {});
  await setUsageSharingFor(true);
  expect(act_).not.toHaveBeenCalled();
  await setUsageSharingFor(false); await setUsageSharingFor(true);
  expect(act_.mock.calls).toEqual([["usage", false], ["usage", true]]);
});

it("an uncaught error or rejection of the page is reported once, harmless ones are not", async () => {
  install();
  const { watchPageCrashes } = await import("@/lib/page-crash");
  const target = new EventTarget() as unknown as Window;
  watchPageCrashes(target);
  const report = window.ogb!.sharing!.report as ReturnType<typeof vi.fn>;
  target.dispatchEvent(Object.assign(new Event("error"), { error: new TypeError("x is not a function"), message: "x" }));
  target.dispatchEvent(Object.assign(new Event("error"), { message: "ResizeObserver loop completed" }));
  target.dispatchEvent(Object.assign(new Event("unhandledrejection"), { reason: Object.assign(new Error("a"), { name: "AbortError" }) }));
  expect(report.mock.calls.map(([kind, crash]) => [kind, crash.type, crash.message])).toEqual([["crash", "TypeError", "x is not a function"]]);
});
