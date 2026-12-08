// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { setLocale } from "@/lib/i18n";
import { bundledCorsoSkills, sha256Hex } from "@/lib/corso-skill-updates";

const f = vi.hoisted(() => ({ state: { bots: [{ id: "deal", name: "Deal Desk" }, { id: "listing", name: "Listing Desk" }] } }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: f.state, dispatch: () => {} }), api: async () => { throw new Error("unused"); } }));

const { SkillUpdates } = await import("./SkillUpdates");

const OLD = "---\nname: ctm-econtracts\ndescription: Works deals in CTM.\n---\n\n# Old\n";
let root: Root | null = null;
let host: HTMLElement;
let sent: Array<{ path: string; body: unknown }>;
let request: (path: string, init?: { method?: string; body?: string }) => Promise<unknown>;

beforeEach(async () => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  setLocale("en");
  localStorage.clear();
  host = document.createElement("div");
  document.body.append(host);
  sent = [];
  const old = await sha256Hex(OLD);
  request = async (path, init) => {
    if (init?.method === "POST") { sent.push({ path, body: JSON.parse(init.body!) }); return {}; }
    if (path.endsWith("/corso-skills")) return { skills: [{ name: "ctm-econtracts", sha256: old }] };
    if (path.endsWith("/skills/ctm-econtracts")) return { text: OLD };
    throw new Error(`unexpected ${path}`);
  };
});
afterEach(async () => {
  await act(async () => root?.unmount());
  root = null;
  host.remove();
});

const render = async () => {
  root = createRoot(host);
  await act(async () => root!.render(createElement(SkillUpdates, { request: request as never })));
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
};
const button = (label: string) => [...host.querySelectorAll("button")].find((one) => one.textContent === label)!;

it("offers the improved skill once for every Desk that has it, shows what changed, and updates them all", async () => {
  await render();
  expect(host.textContent).toContain("Corso improved a skill your Desks use");

  await act(async () => button("See what changed").click());
  await act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
  expect(host.querySelector('[data-skill-update="ctm-econtracts"]')?.textContent).toContain("Deal Desk, Listing Desk");
  expect(host.querySelector("pre")?.textContent).toContain("-# Old");

  await act(async () => button("Update").click());
  const text = bundledCorsoSkills().get("ctm-econtracts");
  expect(sent).toEqual([
    { path: "/api/bots/deal/corso-skills/ctm-econtracts", body: { text, from: await sha256Hex(OLD) } },
    { path: "/api/bots/listing/corso-skills/ctm-econtracts", body: { text, from: await sha256Hex(OLD) } },
  ]);
  expect(host.textContent).toContain("Updated 2 skills");
});

it("stays away after Not now until a build ships something new", async () => {
  await render();
  await act(async () => button("Not now").click());
  expect(host.querySelector("[data-skill-updates]")).toBeNull();
  await act(async () => root!.unmount());
  await render();
  expect(host.querySelector("[data-skill-updates]")).toBeNull();
});
