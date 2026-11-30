// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ANSWER_WAIT_KEY, readAnswerWait, stopWaitingForAnswer } from "@/lib/answer-wait";
import { setLocale } from "@/lib/i18n";
import type { SetupAnswerClient } from "@/lib/setup-answer";
import { answerPrompt, type AnswerWatch, type FoundAnswer } from "../../../shared/setup-answer";

const f = vi.hoisted(() => ({ opened: vi.fn(), copied: "copied" as string, refresh: vi.fn(), state: { config: {} } as Record<string, unknown> }));
vi.mock("@/lib/app-links", () => ({ openExternalLink: async (url: string) => { f.opened(url); } }));
vi.mock("@/lib/copy-text", () => ({ copyText: async (text: string) => { f.opened(`copy ${text.length}`); return f.copied; } }));
vi.mock("@/state/deals-today", () => ({ refreshDealsToday: f.refresh }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: f.state, dispatch: vi.fn() }) }));
const { AnswerPanel } = await import("./AnswerPanel");
const { AnswerReminder } = await import("./AnswerReminder");
const { useAnswer } = await import("./use-answer");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TEXT = `# Corso answer v1
## About me
- I cover <img src=x onerror="window.hacked=1"> Denver.
- My MLS password: hunter22x
## Deals
### 123 Main Street, Denver
- Side: buyer
- Closing date: 2026-12-15
- Deadline: Loan | soon
## Regular tasks
### Inbox
- When: sometimes
- Do: Read my inbox.
`;
let host: HTMLDivElement, root: Root;
let watched: string[], found: FoundAnswer[], saves: unknown[], fails = false;
const client: SetupAnswerClient = {
  save: async (input) => { saves.push(input); if (fails) throw new Error("down"); return { saved: { about: 1, notes: 0, templates: 0, deals: 1, routines: 0 }, already: 0, failed: ["routines"] }; },
  watch: async (method): Promise<AnswerWatch> => { watched.push(method); return { watching: method !== "DELETE", until: 1, found: method === "GET" ? found : [] }; },
};
function Holder() {
  return createElement(AnswerPanel, { answer: useAnswer(client), canWatch: true });
}
const $ = <T extends HTMLElement>(selector: string) => host.querySelector<T>(selector);
const click = async (selector: string) => { await act(async () => { $(selector)!.click(); }); };
const paste = async (value: string) => {
  const area = $<HTMLTextAreaElement>("[data-answer-paste]")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, value);
    area.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const drop = async (file: File, types = ["Files"]) => {
  const event = new Event("drop", { bubbles: true, cancelable: true });
  Object.assign(event, { dataTransfer: { types, files: [file] } });
  await act(async () => { document.body.dispatchEvent(event); await file.text(); });
  return event;
};

beforeEach(async () => {
  setLocale("en");
  vi.useFakeTimers({ toFake: ["setInterval", "clearInterval"] });
  watched = []; found = []; saves = []; fails = false;
  f.opened.mockReset(); f.refresh.mockReset(); f.copied = "copied";
  localStorage.clear();
  stopWaitingForAnswer();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
  await act(async () => { root.render(createElement(Holder)); });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.useRealTimers();
});

describe("asking an online AI", () => {
  it("copies the message, opens that site, and remembers it is waiting", async () => {
    await click('[data-ask-ai="gemini"]');
    expect(f.opened.mock.calls.flat()).toEqual([`copy ${answerPrompt().length}`, "https://gemini.google.com/app"]);
    expect(readAnswerWait()?.ai).toBe("gemini");
    expect(localStorage.getItem(ANSWER_WAIT_KEY)).not.toContain("Corso answer");
    expect(host.textContent).toContain("Message copied. Paste it into Gemini and send it.");
  });

  it("shows the message to copy by hand when copying fails", async () => {
    f.copied = "failed";
    await click('[data-ask-ai="grok"]');
    expect($<HTMLTextAreaElement>("textarea[readonly]")!.value).toBe(answerPrompt());
  });
});

describe("bringing the answer back", () => {
  it("shows what was found as plain text, saves only what is left ticked, and nothing before that", async () => {
    await click('[data-ask-ai="chatgpt"]');
    await paste(TEXT);
    await click("[data-answer-read]");
    expect(saves).toEqual([]);
    expect([...host.querySelectorAll("[data-answer-group]")].map((node) => node.getAttribute("data-answer-group"))).toEqual(["about", "deals", "routines"]);
    expect(host.querySelector("img"), "never rendered").toBeNull();
    expect(host.textContent).not.toContain("hunter22x");
    expect(host.textContent).toContain("1 value that looked like a password, code or account number was taken out.");
    expect(host.textContent).toContain("This answer may be cut off.");
    expect(host.textContent).toContain("Not added, because the date isn't clear: Deadline: Loan | soon");
    expect(host.textContent).toContain("(we picked this, change it later)");
    expect(host.textContent).toContain("They can read and draft, not send.");
    await click('[data-answer-item="about-1"]');
    await click('[data-answer-group="routines"] input');
    expect($("[data-answer-save]")!.textContent).toBe("Save 2");
    await click("[data-answer-save]");
    expect(saves).toEqual([{ text: TEXT, ai: "chatgpt", keep: ["about-0", "deals-0"] }]);
    expect(host.textContent).toContain("Added 1 line about you and 1 deal.");
    expect(host.textContent).toContain("Couldn't add Routines.");
    expect(readAnswerWait(), "no longer waited for").toBeNull();
    expect(f.refresh).toHaveBeenCalled();
  });

  it("keeps the answer when saving fails, to try again", async () => {
    fails = true;
    await paste(TEXT);
    await click("[data-answer-read]");
    await click("[data-answer-save]");
    expect(host.textContent).toContain("Couldn't save. Nothing was lost; try again.");
    fails = false;
    await click("[data-answer-save]");
    expect($("[data-answer-saved]")).not.toBeNull();
  });

  it("says plainly why something is not an answer", async () => {
    await paste("just some words");
    await click("[data-answer-read]");
    expect($("[role=alert]")!.textContent).toContain("That doesn't look like the answer.");
    expect($("[data-answer-paste]")!.getAttribute("aria-invalid")).toBe("true");
  });

  it("takes a dropped file before the chat box behind can, and reads only text ones", async () => {
    const behind = vi.fn();
    document.body.addEventListener("drop", behind);
    const event = await drop(new File([TEXT], "corso-answer.md"));
    expect(event.defaultPrevented).toBe(true);
    expect(behind).not.toHaveBeenCalled();
    expect($("[data-answer-preview]")).not.toBeNull();
    document.body.removeEventListener("drop", behind);
    await act(async () => { [...host.querySelectorAll("button")].find((node) => node.textContent === "Use a different answer")!.click(); });
    await drop(new File(["x"], "contract.pdf"));
    expect($("[role=alert]")!.textContent).toBe("Choose a text or Markdown file.");
    await drop(new File(["x".repeat(400_001)], "big.md"));
    expect($("[role=alert]")!.textContent).toContain("too big");
  });

  it("looks in Downloads only once asked, and stops when it leaves the screen", async () => {
    await act(async () => { vi.advanceTimersByTime(10_000); });
    expect(watched).toEqual([]);
    await click("[data-answer-watch]");
    expect(watched).toEqual(["POST", "GET"]);
    found = [{ name: "corso-answer (1).md", modifiedAt: 5, text: TEXT }];
    await act(async () => { vi.advanceTimersByTime(3_000); });
    expect($("[data-answer-found]")!.textContent).toContain("corso-answer (1).md");
    expect($("[data-answer-preview]"), "found, not used until pressed").toBeNull();
    await click("[data-answer-found] button");
    expect($("[data-answer-preview]")).not.toBeNull();
    await act(async () => { root.render(null); });
    expect(watched.at(-1)).toBe("DELETE");
  });
});

describe("the reminder", () => {
  const show = async () => { await act(async () => { root.render(createElement(AnswerReminder)); }); };
  it("shows only while an answer is waited for, on the desktop app, and can be put away", async () => {
    vi.stubGlobal("ogb", { remoteClient: { active: false } });
    await show();
    expect($("[data-answer-reminder]")).toBeNull();
    await act(async () => { localStorage.setItem(ANSWER_WAIT_KEY, JSON.stringify({ ai: "claude", at: Date.now() })); });
    await show();
    expect($("[data-answer-reminder]")!.textContent).toContain("Waiting for your answer from Claude");
    await act(async () => { [...host.querySelectorAll("button")].find((node) => node.textContent === "Not now")!.click(); });
    expect($("[data-answer-reminder]")).toBeNull();
    vi.unstubAllGlobals();
  });

  it("forgets a wait that is old or not one of ours", () => {
    for (const value of ["nonsense", JSON.stringify({ ai: "evil", at: Date.now() }), JSON.stringify({ ai: "grok", at: Date.now() - 15 * 86_400_000 })]) {
      localStorage.setItem(ANSWER_WAIT_KEY, value);
      expect(readAnswerWait(), value).toBeNull();
    }
  });
});
