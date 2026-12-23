// @vitest-environment happy-dom
// The first run: the welcome, connecting an AI, what other AIs know, the Mac's permissions, Corso's questions and the end;
// the order, what may be skipped, what it saves, where it lands, and what a reload or a replay does.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { botCountSettled, introStaged, stageIntro, useChiefStepOpen } from "@/lib/default-bot";
import { EMPTY_INTAKE, type IntakeAnswers } from "@/lib/corso-intake";
import { pathDesks } from "@/lib/desks/path-desks";
import { setLocale } from "@/lib/i18n";
import { clearSetupImport } from "@/lib/setup-import-run";
import { WHATS_NEW_NOTICE } from "@/lib/notices";
import { EMPTY_ONBOARDING, MET_CHIEF_HINT, WELCOME_VERSION } from "@/lib/onboarding";
import { saveWelcomeDraft } from "@/lib/welcome-draft";
import type { InstanceInfo } from "@/state/store";

const f = vi.hoisted(() => ({ state: {} as Record<string, unknown>, dispatch: vi.fn(), api: vi.fn(), landed: vi.fn(), onDone: vi.fn(),
  checks: [] as string[], draft: vi.fn(), desks: vi.fn() }));
vi.mock("@/state/store", () => ({ useStore: () => ({ state: f.state, dispatch: f.dispatch }), api: f.api }));
vi.mock("@/state/api", async (original) => ({ ...(await original<typeof import("@/state/api")>()), api: f.api }));
vi.mock("@/state/deals-today", () => ({ refreshDealsToday: vi.fn() }));
vi.mock("@/lib/drafts", () => ({ appendComposerDraft: f.draft }));
vi.mock("@/lib/first-run-desks", () => ({ createFirstRunDesks: f.desks }));
vi.mock("@/lib/analytics", () => ({ track: vi.fn(), setEmailGateDone: vi.fn() }));
vi.mock("@/components/Avatar", () => ({ BotAvatar: () => null, MausAvatar: () => null }));
vi.mock("@/components/mascot-clock", () => ({ usePrefersReducedMotion: () => true }));
vi.mock("@/components/EngineSetup", async (original) => {
  const { createElement: h } = await import("react");
  return { ...(await original<typeof import("@/components/EngineSetup")>()),
    EngineSetup: ({ instance }: { instance: InstanceInfo }) => h("div", { "data-engine-setup": instance.instanceId }) };
});
vi.mock("@/lib/default-bot", async (original) => ({ ...(await original<typeof import("@/lib/default-bot")>()), useViewerEmail: () => null }));
vi.mock("@/lib/mausbot-landing", () => ({ FLIGHT_MS: 700, landInSidebar: (input: { botId: string; commit: () => void }) => { f.landed(input.botId); input.commit(); } }));
const { WelcomeFlow } = await import("./WelcomeFlow");
const { CHIEF_FADE_MS, CHIEF_GUARD_MS } = await import("./ChiefIntro");

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
const claude = (ready: boolean, aiTest?: InstanceInfo["aiTest"]): InstanceInfo => ({
  instanceId: "claude", driverKind: "claudeAgent", displayName: "Claude", install: { docsUrl: "https://example.test" },
  snapshot: { state: ready ? "available" : "unavailable", authenticated: ready }, models: { default: "m", options: [] }, ...(aiTest ? { aiTest } : {}),
});
const freeOpenCode: InstanceInfo = {
  instanceId: "opencodeGo", driverKind: "opencodeGo", displayName: "OpenCode", install: { docsUrl: "https://example.test" },
  snapshot: { state: "available", authenticated: true, freeFallback: true }, models: { default: "opencode/big-pickle", options: [] }, aiTest: "passed",
};
const notInstalledOpenCode = { ...freeOpenCode, snapshot: { state: "unavailable" }, aiTest: undefined,
  install: { docsUrl: "https://example.test", server: { standalone: { version: "1", downloadBytes: 1 } } } } as InstanceInfo;
const signIn = (): InstanceInfo => ({ ...claude(false), snapshot: { state: "available", authenticated: false }, authentication: { method: "paste-code" } } as InstanceInfo);
const maus = { id: "maus", threadId: "t", name: "Corso", title: "", description: "", notifications: true, color: "chrome", unread: false,
  modelSelection: { instanceId: "claude", model: "m" }, messages: [], defaultBot: {}, chiefOfStaff: true };

let host: HTMLDivElement, root: Root;
let chiefStep = false;
function Watch() {
  chiefStep = useChiefStepOpen();
  return null;
}
const text = () => host.textContent ?? "";
// The Connect an AI dialog is drawn on the page itself, outside the welcome.
const button = (label: string) => [...document.body.querySelectorAll("button")].find((node) => node.textContent === label);
const press = async (label: string) => { await act(async () => { button(label)!.click(); }); };
const tick = async (ms: number) => { await act(async () => { vi.advanceTimersByTime(ms); }); };
const key = async (name: string) => {
  const screen = host.querySelector<HTMLElement>("[data-welcome]")!;
  await act(async () => { screen.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true })); });
};
const show = async (extra: Record<string, unknown> = {}) => {
  await act(async () => { root.render([createElement(Watch, { key: "w" }), createElement(WelcomeFlow, { key: "f", onDone: f.onDone, ...extra })]); });
};
/** The way on from one screen, and its 100 ms fade. */
const on = async (label = "Continue") => {
  await press(label);
  await tick(100);
};
/** Corso's three questions, each passed with Continue (or Skip for now). */
const throughQuestions = async (label = "Continue") => {
  for (let i = 0; i < 3; i++) await on(label);
};
/** Past the welcome and the AI, to Corso's questions (a browser is offered nothing that needs this Mac). */
const toQuestions = async (ai = "Continue") => {
  await on("Get started");
  await on(ai);
};
/** To the end of the questions, then the last screen's way on. */
const toEnd = async (ai = "Continue") => {
  await toQuestions(ai);
  await throughQuestions();
};
const beatNow = () => host.querySelector("[data-welcome]")?.getAttribute("data-welcome");
const own = { id: "research", threadId: "r", name: "Research", modelSelection: { instanceId: "claude", model: "m" }, messages: [], title: "", description: "", color: "teal" };
const title = () => host.querySelector("h1")?.textContent;
const pick = async (label: string) => { await act(async () => { [...host.querySelectorAll("button")].find((node) => node.textContent?.includes(label))!.click(); }); };
const type = async (label: string, value: string) => {
  const input = [...host.querySelectorAll("label")].find((node) => node.textContent?.startsWith(label))!.querySelector("input")!;
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
};
const saved = () => f.api.mock.calls.filter(([path, init]) => path === "/api/config" && init?.method === "PUT").map(([, init]) => JSON.parse(init.body));
const memoryStorage = () => {
  const values = new Map<string, string>();
  return { getItem: (k: string) => values.get(k) ?? null, setItem: (k: string, v: string) => void values.set(k, String(v)), removeItem: (k: string) => void values.delete(k), clear: () => values.clear() };
};

beforeEach(() => {
  vi.useFakeTimers();
  HTMLElement.prototype.animate = vi.fn(() => ({ onfinish: null, oncancel: null, cancel() {} }) as unknown as Animation);
  setLocale("en");
  vi.stubGlobal("localStorage", memoryStorage());
  vi.stubGlobal("sessionStorage", memoryStorage());
  f.dispatch.mockReset();
  f.landed.mockReset();
  f.onDone.mockReset();
  f.draft.mockReset();
  f.desks.mockReset();
  f.api.mockReset();
  f.checks = [];
  f.api.mockImplementation(async (path: string, init?: { body?: string }) => {
    if (path.endsWith("/check")) { f.checks.push(path); return { ok: true }; }
    return path === "/api/instances" ? { instances: f.state.instances } : JSON.parse(init?.body ?? "{}");
  });
  f.state = { instances: [claude(true)], config: { onboarding: EMPTY_ONBOARDING, profile: { name: "" } }, bots: [maus], cloudAdd: null };
  stageIntro(null);
  clearSetupImport();
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("a new install's first run", () => {
  it("with an AI already working: each screen in turn, then Corso leads and Today opens", async () => {
    await show();
    expect(title()).toBe("Welcome to Corso");
    expect(text()).toContain("Your real estate business, fully staffed.");
    expect(text()).toContain("Step 1 of 6: Welcome");
    expect(button("Back"), "nothing before the first screen").toBeUndefined();
    await on("Get started");
    expect(title()).toBe("Connect your AI");
    expect(button("Back")).toBeDefined();
    await act(async () => {});
    expect(host.querySelector('[data-ready-ai="claude"]')?.textContent).toContain("Ready. Corso uses this one.");
    expect(button("Set up later"), "an AI works").toBeUndefined();
    await press("Continue");
    expect(beatNow(), "the screen fades out first").toBe("ai");
    await tick(100);
    expect(title()).toBe("Tell us about your business");
    await throughQuestions();
    expect(title()).toBe("Your team has moved in");
    expect(text()).toContain("Step 6 of 6: Done");
    await on("Open Today");
    await act(async () => {});
    expect(f.dispatch).toHaveBeenCalledWith({ type: "updateBot", botId: "maus", patch: { welcomed: true } });
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith("maus");
    expect(introStaged("maus"), "its first messages arrive one at a time").toBe(true);
    expect(f.draft, "no first job picked").not.toHaveBeenCalled();
    expect(saved(), "no answers, so About me stays as it was").toEqual([{ onboarding: expect.objectContaining({ version: WELCOME_VERSION, hintsSeen: [MET_CHIEF_HINT] }) }]);
  });

  it("counts an AI once it answered one tiny test message, and never before", async () => {
    await show();
    expect(f.checks, "nothing is sent before the person gets there").toEqual([]);
    await on("Get started");
    expect(f.checks).toEqual(["/api/instances/claude/check"]);
    await act(async () => {});
    expect(button("Continue")!.disabled).toBe(false);
    expect(host.querySelector("[data-sign-in]"), "a ready AI is never asked to sign in").toBeNull();
  });

  it("moves the focus to each new heading, and goes back through every screen", async () => {
    await show();
    await toEnd();
    for (const heading of ["Your team has moved in", "What should your team do first?", "How should your team talk?", "Tell us about your business", "Connect your AI", "Welcome to Corso"]) {
      expect(title()).toBe(heading);
      expect(document.activeElement?.textContent).toBe(heading);
      if (button("Back")) await on("Back");
    }
    expect(button("Back")).toBeUndefined();
  });

  it("comes back to the same screen and answers after a reload", async () => {
    saveWelcomeDraft({ beat: "voice", answers: { ...EMPTY_INTAKE, brokerage: "Kentwood" } });
    await show();
    expect(title()).toBe("How should your team talk?");
    await on("Back");
    expect(host.querySelector("input")!.value).toBe("Kentwood");
  });

  it("starts at the welcome when the saved screen is not offered here", async () => {
    saveWelcomeDraft({ beat: "access" });
    await show();
    expect(title()).toBe("Welcome to Corso");
  });
});

describe("on the desktop app's own Mac", () => {
  const status = { accessibility: "off", screen: "off" } as MacPermissions;
  let bridge: Record<string, ReturnType<typeof vi.fn> | unknown>;
  beforeEach(() => {
    status.accessibility = status.screen = "off";
    bridge = { platform: "darwin", remoteClient: { active: false }, permComputer: vi.fn(async () => ({ ...status })), relaunch: vi.fn(async () => true),
      permComputerRequest: vi.fn(async (pane: string) => { if (pane === "screen") status.screen = "restart"; else status.accessibility = "on"; return { ...status }; }) };
    vi.stubGlobal("ogb", bridge);
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => {
      if (path.endsWith("/check")) return { ok: true };
      if (path === "/api/setup-import" && init?.method === "POST") return { notes: { added: 4, present: 0, leftOut: 0, secrets: 0, access: 0, failed: [] }, skills: { added: ["cma"], present: [], skipped: [], filesLeftOut: 0, review: [] } };
      if (path === "/api/setup-import") return { skills: [{ name: "cma", source: "claudeCode" }], tools: [{ name: "notion", source: "cursor" }], notes: [{ source: "claudeCode", standing: 1, memories: 3 }, { source: "codex", standing: 1, memories: 0 }] };
      return path === "/api/instances" ? { instances: f.state.instances } : JSON.parse(init?.body ?? "{}");
    });
  });
  const toHere = async () => {
    await show();
    await toQuestions();
    await act(async () => {});
  };

  it("offers what this Mac and the online AIs know, then the permissions, each of which may be skipped", async () => {
    await toHere();
    expect(text()).toContain("Step 3 of 9: From this Mac");
    for (const heading of ["Bring in what's on this Mac", "Bring in what your online AIs know", "Let your Desks use apps on this Mac"]) {
      expect(title()).toBe(heading);
      await on("Skip for now");
    }
    expect(title()).toBe("Tell us about your business");
    expect(f.api.mock.calls.filter(([path, init]) => String(path).startsWith("/api/setup-import") && init?.method !== undefined), "skipping brings in and watches nothing").toEqual([]);
    expect(bridge.permComputerRequest).not.toHaveBeenCalled();
  });

  it("leaves out bringing things in from this Mac when there is nothing to bring", async () => {
    const answer = f.api.getMockImplementation()!;
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => path === "/api/setup-import" ? { skills: [], tools: [], notes: [] } : answer(path, init));
    await toHere();
    expect(text()).toContain("Step 3 of 8");
    expect(title()).toBe("Bring in what your online AIs know");
    await on("Back");
    expect(title()).toBe("Connect your AI");
  });

  it("brings in the AIs left ticked while the person carries on, and says how it went", async () => {
    await toHere();
    expect(host.querySelector('[data-here-source="claudeCode"]')?.textContent).toContain("Standing instructions, 3 memory notes, and 1 skill");
    await act(async () => { host.querySelector<HTMLInputElement>('[data-here-source="codex"] input')!.click(); });
    await press("Bring in");
    const post = f.api.mock.calls.find(([path, init]) => path === "/api/setup-import" && init?.method === "POST");
    expect(JSON.parse(post![1].body)).toEqual({ skills: true, tools: true, notes: true, sources: ["claudeCode", "cursor"] });
    await tick(100);
    expect(title()).toBe("Bring in what your online AIs know");
    await act(async () => {});
    expect(host.querySelector("[data-import-status]")?.textContent).toBe("Added 4 lines of notes and 1 skill.");
  });

  it("shows each permission live, opens its pane, and offers the restart macOS may need", async () => {
    saveWelcomeDraft({ beat: "access" });
    await show();
    await act(async () => {});
    const state = (pane: string) => host.querySelector(`[data-permission="${pane}"]`)?.getAttribute("data-permission-state");
    expect([state("accessibility"), state("screen")]).toEqual(["off", "off"]);
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-permission="accessibility"] button')!.click(); });
    expect([state("accessibility"), state("screen")]).toEqual(["on", "off"]);
    await act(async () => { host.querySelector<HTMLButtonElement>('[data-permission="screen"] button')!.click(); });
    expect(bridge.permComputerRequest).toHaveBeenLastCalledWith("screen");
    await press("Restart Corso");
    expect(bridge.relaunch).toHaveBeenCalledOnce();
    status.screen = "on";
    await tick(1_500);
    await act(async () => {});
    expect(state("screen")).toBe("on");
    expect(button("Skip for now")).toBeUndefined();
    await on();
    expect(title()).toBe("Tell us about your business");
  });

  it("leaves the permissions out where there are none to give", async () => {
    vi.stubGlobal("ogb", { ...bridge, platform: "win32" });
    await toHere();
    expect(text()).toContain("of 8");
    await on("Skip for now");
    await on("Skip for now");
    expect(title()).toBe("Tell us about your business");
  });
});

describe("Corso's questions", () => {
  it("saves the answers into About me, keeps what was there, and leaves the first job in the Chief's message box", async () => {
    f.state = { ...f.state, config: { onboarding: EMPTY_ONBOARDING, profile: { name: "", aboutMe: "I have two kids." } } };
    await show();
    await toQuestions();
    await type("Brokerage", "Kentwood");
    await type("Where you work", "Denver");
    await pick("6-15");
    await press("Continue");
    await tick(100);
    expect(host.querySelector("h1")?.textContent).toBe("How should your team talk?");
    await pick("Straight to the point");
    await press("Continue");
    await tick(100);
    await pick("Chase the signatures");
    await press("Continue");
    await act(async () => {});
    expect(saved()[0]).toEqual({ profile: { aboutMe: "I have two kids.\nBrokerage: Kentwood\nMarket: Denver\nDeals open at a time: 6-15\nHow to talk to me: short and to the point, facts first" } });
    await tick(100);
    expect(text()).toContain("Your first job is waiting in Corso's chat, ready to send.");
    await on("Open Today");
    expect(f.draft).toHaveBeenCalledExactlyOnceWith("bot:maus:t", "Chase the signatures I'm still waiting on");
  });

  it("goes back a step, and Skip for now leaves that step's answers out", async () => {
    await show();
    await toQuestions();
    await type("Brokerage", "Kentwood");
    await press("Skip for now");
    await tick(100);
    expect(host.querySelector("h1")?.textContent).toBe("How should your team talk?");
    await press("Back");
    await tick(100);
    expect(host.querySelector("h1")?.textContent).toBe("Tell us about your business");
    expect(host.querySelector("input")!.value, "skipped, so the typed brokerage is gone").toBe("");
    await throughQuestions("Skip for now");
    await act(async () => {});
    expect(saved().filter((body) => "profile" in body), "nothing answered, nothing saved").toEqual([]);
  });
});

describe("the kind of work the person does", () => {
  const meetChief = async () => {
    await tick(100);
    await on("Open Today");
  };
  const made = () => { const answers = f.desks.mock.calls[0]?.[0] as IntakeAnswers | undefined; return answers && pathDesks(answers); };

  it("asks a commercial broker their own questions, offers their first jobs, and makes their Desks once the Chief is in", async () => {
    await show();
    await toQuestions();
    expect(text()).toContain("What kind of work do you do?");
    await pick("Commercial real estate");
    expect(title()).toBe("Tell us about your deals");
    expect([...host.querySelectorAll("label")].map((node) => node.textContent), "no brokerage field").not.toContain("Brokerage");
    await type("Where you work", "Denver");
    await type("Property types", "industrial");
    await pick("Leasing");
    await press("Continue");
    await tick(100);
    await press("Continue");
    await tick(100);
    expect(text()).not.toContain("Chase the signatures");
    await pick("Pull the critical dates");
    await press("Continue");
    await act(async () => {});
    expect(saved()[0]).toEqual({ profile: { aboutMe: "What I do: commercial real estate\nMarket: Denver\nProperty types: industrial\nSales or leasing: leasing" } });
    expect(f.desks, "not before the Chief").not.toHaveBeenCalled();
    await meetChief();
    expect(f.draft).toHaveBeenCalledExactlyOnceWith("bot:maus:t", "Pull the critical dates out of a lease I send you");
    expect(made()!.map((desk) => desk.name)).toEqual(["Deal Desk", "Lease Desk", "Marketing Desk", "Inbox Desk"]);
  });

  it("keeps a residential agent's questions and lines, and makes their five Desks once the Chief is in", async () => {
    await show();
    await toQuestions();
    await pick("Residential agent");
    expect(title()).toBe("Tell us about your business");
    await type("Brokerage", "Kentwood");
    await pick("6-15");
    await throughQuestions();
    await act(async () => {});
    expect(saved()[0]).toEqual({ profile: { aboutMe: "Brokerage: Kentwood\nDeals open at a time: 6-15" } });
    expect(f.desks, "not before the Chief").not.toHaveBeenCalled();
    expect([...host.querySelectorAll("[data-done-street] li")].length).toBe(6);
    await on("Open Today");
    expect(made()!.map((desk) => desk.name)).toEqual(["Deal Desk", "Listing Desk", "Inbox Desk", "Compliance Desk", "Marketing Desk"]);
    let counted = false;
    void botCountSettled().then(() => { counted = true; });
    await act(async () => {});
    expect(counted, "the run hands Corso's count over to the Desks").toBe(true);
  });

  it("seeds a brokerage's Office Compliance Desk with the checklist they paste", async () => {
    await show();
    await toQuestions();
    await pick("Brokerage");
    expect(title()).toBe("Tell us about your brokerage");
    const area = host.querySelector("textarea")!;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value")!.set!.call(area, "- Listing agreement");
      area.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await pick("Maybe later");
    await throughQuestions();
    await act(async () => {});
    expect(saved()[0]).toEqual({ profile: { aboutMe: "What I do: I run a brokerage (broker, managing broker or compliance)\nPlans to offer Corso to our agents: maybe later" } });
    expect([...host.querySelectorAll("[data-done-street] li")].length).toBe(6);
    await on("Open Today");
    expect(made()!.map((desk) => desk.name)).toEqual(["Office Compliance Desk", "Inbox Desk", "Deal Desk", "Listing Desk", "Marketing Desk"]);
    expect(made()![0]!.notes!["memory/required-docs.md"]).toContain("- Listing agreement");
  });

  it("drops a first job from another path, and Skip for now drops the path", async () => {
    await show();
    await toQuestions();
    await pick("Buying or selling my own home");
    expect(title()).toBe("Tell us about your move");
    await press("Continue");
    await tick(100);
    await press("Continue");
    await tick(100);
    await pick("Explain my contract");
    await press("Back");
    await tick(100);
    await press("Back");
    await tick(100);
    await pick("Property management");
    await press("Skip for now");
    await tick(100);
    await press("Continue");
    await tick(100);
    expect(text(), "skipped, so the residential jobs").toContain("Chase the signatures");
    await press("Continue");
    await meetChief();
    expect(f.draft, "the consumer's job went with its path").not.toHaveBeenCalled();
    expect(made()!.map((desk) => desk.name), "nobody new is left with an empty street").toEqual(["Deal Desk", "Listing Desk", "Inbox Desk", "Compliance Desk", "Marketing Desk"]);
  });

  it("makes no Desks for someone who skipped the question with a team already here, and says so at the end", async () => {
    f.state = { ...f.state, bots: [maus, own] };
    await show();
    await toEnd();
    expect(host.querySelectorAll("[data-done-street] li")).toHaveLength(1);
    expect(f.desks).not.toHaveBeenCalled();
  });
});

describe("the Chief step", () => {
  it("asks only where there is another bot to choose, over the app, and can be gone back from", async () => {
    f.state = { ...f.state, bots: [maus, own] };
    await show();
    await toEnd();
    await on("Open Today");
    expect(host.querySelector("[role=dialog]")?.textContent).toContain("Introducing your Chief of Staff");
    expect(host.querySelector("[data-welcome]")!.className).toContain("ui-scrim");
    expect(chiefStep, "the app behind it is the empty shell").toBe(true);
    await tick(CHIEF_GUARD_MS);
    await on("Back");
    expect(title()).toBe("Your team has moved in");
    await on("Open Today");
    await tick(CHIEF_GUARD_MS);
    await press("Create Chief of Staff");
    expect(f.landed).toHaveBeenCalledWith("maus");
    await tick(CHIEF_FADE_MS);
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith("maus");
  });

  const endsWithout = async () => {
    await show();
    await toEnd();
    await on("Open Today");
    expect(f.dispatch.mock.calls.filter(([action]) => action.type === "updateBot")).toEqual([]);
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith(null);
    expect(chiefStep).toBe(false);
  };
  it("is skipped once Corso has met the person", async () => {
    f.state = { ...f.state, bots: [{ ...maus, welcomed: true }, own] };
    await endsWithout();
  });

  it("is skipped where another bot is already the Chief", async () => {
    f.state = { ...f.state, bots: [{ ...maus, chiefOfStaff: false }, { ...own, chiefOfStaff: true }] };
    await endsWithout();
  });

  it("is skipped where there is no Corso", async () => {
    f.state = { ...f.state, bots: [] };
    await endsWithout();
  });
});

describe("What's new", () => {
  it("is left for a later launch by a first run on a desktop that sells the Cloud: everyone who installs sees it once", async () => {
    const seen = vi.fn(async () => {});
    vi.stubGlobal("ogb", { remoteClient: { active: false }, cloudAccount: { offer: vi.fn() }, desktopNotices: { seen } });
    await show();
    await toQuestions();
    await on("Skip for now");
    await throughQuestions();
    await on("Open Today");
    await act(async () => {});
    expect(seen).not.toHaveBeenCalled();
    expect(saved()[0].onboarding.hintsSeen).toEqual([MET_CHIEF_HINT]);
    expect(localStorage.getItem(WHATS_NEW_NOTICE)).toBeNull();
  });
});

describe("with no AI working yet", () => {
  const showAi = async () => {
    await show({ initialBeat: "ai" });
  };
  it("signs in from the screen, with other ways or later, and can't be skipped", async () => {
    f.state = { ...f.state, instances: [signIn()] };
    await showAi();
    expect(title()).toBe("Connect your AI");
    expect(button("Continue")).toBeUndefined();
    expect(button("Skip for now")).toBeUndefined();
    expect(button("Sign in with Claude")).toBeDefined();
    expect(button("Other ways to connect")).toBeDefined();
    expect(host.querySelector("[data-engine-setup]"), "no setup card on the screen itself").toBeNull();
    await on("Set up later");
    expect(title()).toBe("Tell us about your business");
    await throughQuestions();
    expect(text()).toContain("your team needs an AI before it can work");
  });

  it("offers Claude and ChatGPT as equal pills, Claude first and the one Enter presses, and leaves installing OpenCode to the other ways", async () => {
    const plan = { instanceId: "chatgpt", driverKind: "codex", displayName: "ChatGPT plan", install: { docsUrl: "https://example.test" },
      snapshot: { state: "available", authenticated: false }, authentication: { method: "browser-pkce" }, models: { default: "m", options: [] } } as InstanceInfo;
    f.state = { ...f.state, instances: [signIn(), plan, notInstalledOpenCode] };
    await showAi();
    const pills = [...host.querySelectorAll("[data-first-ais] button")].map((node) => node.textContent);
    expect(pills).toEqual(["Sign in with Claude", "Sign in with ChatGPT"]);
    expect([...host.querySelectorAll("[data-primary]")].map((node) => node.textContent), "one primary pill").toEqual(["Sign in with Claude"]);
    expect(button("Other ways to connect")).toBeDefined();
    expect(button("Set up later")).toBeDefined();
  });

  it("says Sign in while their programs aren't on this computer yet, then sets one up and goes straight on to its sign-in", async () => {
    const plan = { instanceId: "chatgpt", driverKind: "codex", displayName: "ChatGPT plan", snapshot: { state: "unavailable" },
      install: { docsUrl: "https://example.test", server: { package: "@openai/codex" } }, authentication: { method: "browser-pkce" }, models: { default: "m", options: [] } } as InstanceInfo;
    const claudeToInstall = { ...claude(false), install: { docsUrl: "https://example.test", server: { package: "@anthropic-ai/claude-code" } } } as InstanceInfo;
    f.state = { ...f.state, instances: [claudeToInstall, plan, { ...plan, instanceId: "codex", install: { docsUrl: "https://example.test" } }] };
    await showAi();
    expect([...host.querySelectorAll("[data-first-ais] button")].map((node) => node.textContent)).toEqual(["Install Claude", "Sign in with ChatGPT"]);
    const answer = f.api.getMockImplementation()!;
    f.api.mockImplementation(async (path: string, init?: { method?: string; body?: string }) => path.endsWith("/install") ? { instances: [{ ...plan, snapshot: { state: "available", authenticated: false } }] }
      : path.endsWith("/auth/start") ? { auth: { phase: "waiting", flowId: "f1", authorizationUrl: null } } : answer(path, init));
    await press("Sign in with ChatGPT");
    await act(async () => {});
    expect(f.api).toHaveBeenCalledWith("/api/instances/chatgpt/install", { method: "POST" });
    expect(f.api, "no second press").toHaveBeenCalledWith("/api/instances/chatgpt/auth/start", { method: "POST" });
    await act(async () => root.unmount());
    root = createRoot(host);
    // Without an install the app can run, it opens the dialog under the same label.
    f.state = { ...f.state, instances: [claudeToInstall, { ...plan, install: { docsUrl: "https://example.test" } }] };
    await showAi();
    await press("Set up ChatGPT");
    expect(document.querySelector("[data-connect-ai]")).not.toBeNull();
  });

  it("installs OpenCode from the other ways and counts its free model once it answered, since the person picked it", async () => {
    f.state = { ...f.state, instances: [signIn(), notInstalledOpenCode] };
    await showAi();
    await press("Other ways to connect");
    await press("OpenCode");
    await act(async () => { document.querySelector<HTMLElement>('[data-engine-setup="opencodeGo"]')!.click(); });
    await act(async () => { document.querySelector("[data-connect-ai]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    // Installed, still listing its models: its pill waits.
    f.state = { ...f.state, instances: [signIn(), { ...freeOpenCode, snapshot: { state: "available", authenticated: true }, models: { default: "", options: [] }, aiTest: undefined }] };
    await showAi();
    expect(button("Waiting for OpenCode…")).toBeDefined();
    expect(button("Continue")).toBeUndefined();
    expect(f.checks).toEqual([]);
    f.state = { ...f.state, instances: [signIn(), { ...freeOpenCode, aiTest: undefined }] };
    await showAi();
    await act(async () => {});
    expect(f.checks).toEqual(["/api/instances/opencodeGo/check"]);
    expect(host.querySelector('[data-ready-ai="opencodeGo"]')?.textContent).toContain("Ready. Corso uses this one.");
    expect(button("Continue")!.disabled).toBe(false);
  });

  it("uses an OpenCode that already works once its pill is pressed, and not before", async () => {
    f.state = { ...f.state, instances: [freeOpenCode, claude(false)] };
    await showAi();
    expect(button("Continue")).toBeUndefined();
    await press("Connect OpenCode");
    await act(async () => {});
    expect(host.querySelector('[data-ready-ai="opencodeGo"]')?.textContent).toContain("Ready. Corso uses this one.");
    expect(button("Continue")!.disabled).toBe(false);
  });

  it("opens every other way in the Connect an AI dialog, where OpenCode's free model is only a backup", async () => {
    f.state = { ...f.state, instances: [freeOpenCode, claude(false)] };
    await showAi();
    expect(button("Connect Claude"), "an AI set up in Terminal opens the dialog").toBeDefined();
    expect(f.checks).toEqual([]);
    await press("Other ways to connect");
    const dialog = document.querySelector("[data-connect-ai]")!;
    expect(dialog.textContent).toContain("Connect an AI");
    expect(dialog.textContent).toContain("OpenCode's free model is ready as a backup");
    expect(dialog.querySelector('[data-engine-setup="claude"]')).not.toBeNull();
    await act(async () => { dialog.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    expect(document.querySelector("[data-connect-ai]")).toBeNull();
    expect(title(), "Escape closed the dialog only").toBe("Connect your AI");
  });

  it("says why an AI didn't answer its test, under the pill and in the dialog with Check again", async () => {
    f.state = { ...f.state, instances: [freeOpenCode, claude(true, "failed")] };
    await showAi();
    expect(host.querySelector("[role=alert]")?.textContent).toContain("Claude");
    expect(host.querySelector('[data-ready-ai="claude"]')?.textContent).toContain("Signed in, but it didn't answer.");
    expect(button("Check again")).toBeDefined();
    await press("Other ways to connect");
    expect(document.querySelector("[data-connect-ai] [data-ai-silent]")).not.toBeNull();
  });

  it("leaves the AI out for one that answered the server's own test", async () => {
    f.state = { ...f.state, instances: [freeOpenCode, claude(true, "passed")] };
    await showAi();
    expect(button("Continue")!.disabled).toBe(false);
    expect(f.checks).toEqual([]);
  });

  it("doesn't count an AI that offers no model yet, such as OpenCode still listing its models", async () => {
    f.state = { ...f.state, instances: [{ ...freeOpenCode, snapshot: { state: "available", authenticated: true }, models: { default: "", options: [] }, aiTest: undefined }, claude(false)] };
    await showAi();
    expect(button("Continue")).toBeUndefined();
    expect(f.checks).toEqual([]);
  });

  it("opens the way on once the AI connects", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    await showAi();
    expect(button("Continue")).toBeUndefined();
    f.state = { ...f.state, instances: [claude(true)] };
    await showAi();
    await act(async () => {});
    expect(host.querySelector("[data-ai-connected]")?.textContent).toBe("Connected to Claude");
    expect(button("Continue")!.disabled).toBe(false);
    expect(button("Set up later")).toBeUndefined();
  });

  it("lists every AI signed in here, Claude first, and uses another with one click", async () => {
    const codex = { ...claude(true, "passed"), instanceId: "codex", driverKind: "codex", displayName: "Codex", models: { default: "gpt", options: [] } } as InstanceInfo;
    f.state = { ...f.state, instances: [codex, claude(true, "passed")] };
    await showAi();
    expect([...host.querySelectorAll("[data-ready-ai]")].map((node) => node.getAttribute("data-ready-ai"))).toEqual(["claude", "codex"]);
    expect(host.querySelector("[data-sign-in]")).toBeNull();
    await press("Use Codex");
    await act(async () => {});
    expect(saved()).toEqual([{ defaultModelSelection: { instanceId: "codex", model: "gpt" } }]);
    expect(f.dispatch).toHaveBeenCalledWith({ type: "setModel", botId: "maus", selection: { instanceId: "codex", model: "gpt" }, updateBotDefault: true });
    expect(host.querySelector('[data-ready-ai="codex"]')?.textContent).toContain("Ready. Corso uses this one.");
    expect(button("Use Claude")).toBeDefined();
  });

  it("stays put on Escape, and Enter presses the way on, never past an AI still to connect", async () => {
    f.state = { ...f.state, instances: [claude(false)] };
    await showAi();
    await key("Enter");
    expect(document.querySelector("[data-connect-ai]"), "Enter pressed Connect Claude").not.toBeNull();
    await act(async () => { document.querySelector("[data-connect-ai]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true })); });
    await key("Escape");
    await tick(100);
    expect(title()).toBe("Connect your AI");
  });
});

describe("other first runs", () => {
  it("gives a hosted place's admin the first screen only, then the chat", async () => {
    await show({ hosted: true });
    expect(text()).toContain("This is your team's shared Corso");
    await press("Get started");
    expect(f.onDone).toHaveBeenCalledExactlyOnceWith(null);
  });

  it("a replay from Settings records nothing about a first chat", async () => {
    f.state = { ...f.state, config: { onboarding: { ...EMPTY_ONBOARDING, completedAt: "2026-09-01T00:00:00.000Z", version: WELCOME_VERSION } } };
    await show({ replay: true });
    await toEnd();
    await on("Open Today");
    await act(async () => {});
    expect(saved()[0].onboarding).not.toHaveProperty("hintsSeen");
    expect(introStaged("maus"), "a replay lands in a chat that may be long under way").toBe(false);
  });
});
