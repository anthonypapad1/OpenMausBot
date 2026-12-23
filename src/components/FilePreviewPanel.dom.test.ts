// @vitest-environment happy-dom
import { act, createElement, Fragment } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Message } from "@/state/store";
import { closeFilePreview } from "@/lib/app-preview";

const store = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn() }));
vi.mock("@/state/store", async (importOriginal) => ({ ...await importOriginal<typeof import("@/state/store")>(), useStore: () => store }));
vi.mock("@/state/store-ref", () => ({ useStoreRef: () => ({ dispatch: store.dispatch, state: () => store.state }), useOptionalStoreRef: () => ({ dispatch: store.dispatch, state: () => store.state }) }));
const { FilePreviewPanel } = await import("./FilePreviewPanel");
const { HtmlFileButton } = await import("./HtmlFilePreview");

const line = (id: string, extra: Partial<Message> = {}): Message => ({ id, role: "bot", kind: "text", text: "See page.html", at: 1, ...extra });
const chat = (messages: Message[], extra = {}) => ({ id: "b1", threadId: "t", name: "Listing Desk", busy: true, messages, ...extra });
let host: HTMLDivElement, root: Root, wide = true, text = "one";
let requests: string[] = [], file = "page.html";

beforeEach(() => {
  file = "page.html";
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  wide = true; text = "one"; requests = [];
  vi.stubGlobal("matchMedia", (query: string) => ({ matches: wide, media: query, addEventListener() {}, removeEventListener() {} }));
  vi.stubGlobal("fetch", vi.fn(async (url: string) => { requests.push(url); return text === "gone" ? new Response(JSON.stringify({ error: "gone" }), { status: 404 }) : new Response(`<p>${text}</p>`); }));
  store.state = { activeView: "chat", selectedId: "b1", bots: [chat([line("m1")])], groups: [] };
  host = document.createElement("div"); document.body.append(host); root = createRoot(host);
});
afterEach(async () => { await act(async () => { closeFilePreview(); root.unmount(); }); document.body.innerHTML = ""; vi.unstubAllGlobals(); });

const draw = () => act(async () => root.render(createElement(Fragment, null,
  createElement(HtmlFileButton, { path: `/w/${file}`, name: file, message: { threadId: "t", messageId: "m1" } }), createElement(FilePreviewPanel))));
const settle = (ms = 30) => act(async () => { await new Promise((resolve) => setTimeout(resolve, ms)); });
/** The Markdown view is loaded the first time it is shown, which takes as long as the computer needs. */
const shown = async (ready: () => boolean) => { for (let tries = 0; tries < 200 && !ready(); tries++) await settle(50); };
const open = async () => { await draw(); await act(async () => host.querySelector<HTMLButtonElement>("button")!.click()); await settle(); };
const panel = () => document.querySelector("[data-file-preview]");
const page = () => panel()?.querySelector("iframe")?.getAttribute("srcdoc") ?? "";
const move = async (messages: Message[]) => { store.state = { ...store.state, bots: [chat(messages)] }; await draw(); };

describe("a file beside the chat", () => {
  it("opens there, in a frame that can run and fetch nothing", async () => {
    await open();
    expect(page()).toContain("one");
    expect(page()).toContain("default-src 'none'");
    expect(panel()!.querySelector("iframe")!.getAttribute("sandbox")).toBe("");
    expect(document.querySelector("[role=dialog]")).toBeNull();
  });

  it("is read again when the bot finishes a step, and shows the old text until then", async () => {
    await open();
    text = "two";
    await move([line("m1"), line("m2", { kind: "activity", tool: { name: "Edit", ok: true } })]);
    expect(page()).toContain("one");
    await settle(700);
    expect(page()).toContain("two");
    expect(requests).toHaveLength(2);
  });

  it.each(["html", "md"])("keeps what it shows when reading it again fails, and says it is from before until it can: %s", async (kind) => {
    const name = `page.${kind}`;
    const show = () => (kind === "html" ? page() : panel()!.querySelector("[data-markdown-file]")?.textContent ?? "");
    const said = () => panel()!.querySelector("p[role=status]")?.textContent;
    const edited = (count: number) => Array.from({ length: count }, (_, step) => line(`edit-${step}`, { kind: "activity", tool: { name: "Edit", ok: true } }));
    file = name;
    await open();
    await shown(() => show().includes("one"));
    expect(show()).toContain("one");
    expect(said()).toBeUndefined();
    text = "gone";
    await move([line("m1"), ...edited(1)]);
    await settle(700);
    expect(requests).toHaveLength(2);
    expect(show()).toContain("one");
    expect(panel()!.querySelector("[role=alert]")).toBeNull();
    expect(said()).toBe("This is an earlier version: the file couldn't be read again. Press Reload to try once more.");
    text = "two";
    await move([line("m1"), ...edited(2)]);
    await settle(700);
    expect(show()).toContain("two");
    expect(said()).toBeUndefined();
  });

  it("closes when another panel takes that side, and gives the focus back on Close", async () => {
    await open();
    store.state = { ...store.state, computerOpen: true }; await draw();
    expect(panel()).toBeNull();
    store.state = { ...store.state, computerOpen: false }; await draw();
    expect(panel()).toBeNull();
    await open();
    await act(async () => panel()!.querySelector<HTMLButtonElement>('button[aria-label="Close preview"]')!.click());
    expect(panel()).toBeNull();
    expect(document.activeElement).toBe(host.querySelector("button"));
  });

  it("is out of sight while another conversation is open", async () => {
    await open();
    store.state = { ...store.state, selectedId: "b2", bots: [chat([line("m1")]), chat([], { id: "b2", threadId: "t2" })] }; await draw();
    expect(panel()).toBeNull();
    store.state = { ...store.state, selectedId: "b1" }; await draw();
    expect(panel()).not.toBeNull();
  });

  it("opens in the dialog when the window is too narrow", async () => {
    wide = false;
    await open();
    expect(panel()).toBeNull();
    expect(document.querySelector("[role=dialog], dialog")).not.toBeNull();
  });
});
