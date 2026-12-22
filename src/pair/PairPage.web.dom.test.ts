// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

vi.mock("../lib/session", async original => ({ ...await original<typeof import("../lib/session")>(), readSessionState: vi.fn().mockResolvedValue({ kind: "unauthenticated", error: "" }) }));
vi.mock("../components/DesktopWorkspaceSwitcher", () => ({ DesktopWorkspaceSwitcher: () => null }));
import { PairPage } from "./PairPage";

let root: Root;
let host: HTMLElement;
const show = async (initialCode: string | null = null) => {
  await act(async () => { root.render(createElement(PairPage, { initialCode })); });
};
const signIn = () => host.querySelector<HTMLAnchorElement>("[data-web-sign-in] a");

beforeEach(() => {
  (globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue({ ok: true, json: async () => ({ environmentId: "e", label: "My Cloud", platform: "linux", version: "1", capabilities: { remoteSessions: true, cloudHome: true } }) }));
  host = document.body.appendChild(document.createElement("div"));
  root = createRoot(host);
});
afterEach(async () => { await act(async () => { root.unmount(); }); host.remove(); vi.unstubAllGlobals(); delete (window as { ogb?: unknown }).ogb; });

it("sends a browser that isn't signed in to a Cloud to the account page, with the code form one click away", async () => {
  await show();
  expect(signIn()?.href).toBe("https://runcorso.ai/account");
  expect(host.querySelector("form")).toBeNull();
  await act(async () => { host.querySelector<HTMLButtonElement>("[data-web-sign-in] button")!.click(); });
  expect(signIn()).toBeNull();
  expect(host.querySelector("#pair-code")).not.toBeNull();
});

it("keeps the code form for a link that carried a code, and for the desktop app", async () => {
  await show("ABCD-EFGH-JK23");
  expect(signIn()).toBeNull();
  expect(host.querySelector("#pair-code")).not.toBeNull();
  await act(async () => { root.unmount(); });
  root = createRoot(host);
  (window as { ogb?: unknown }).ogb = {};
  await show();
  expect(signIn()).toBeNull();
});
