import { spawn, type ChildProcess } from "node:child_process";
import { fileURLToPath } from "node:url";
import { afterAll, expect, it } from "vitest";
import { runControlOmb } from "../control-omb.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { ENABLE_ADVANCED_UI } from "./control-omb-ui.ts";

let child: ChildProcess | undefined;
afterAll(() => waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }));

(process.env.OMB_UI_E2E === "1" ? it : it.skip)("Run now shows pending, its exact result, and retryable request errors", async () => {
  const root = fileURLToPath(new URL("../..", import.meta.url));
  let output = "";
  child = spawn(process.execPath, ["--experimental-strip-types", "scripts/control-omb.ts", "ui", "launch"], { cwd: root, env: process.env, stdio: ["ignore", "pipe", "pipe"] });
  child.stdout!.on("data", chunk => { output += chunk; });
  let fixture: { ui: string; url: string; botId: string };
  await expect.poll(() => {
    try { fixture = JSON.parse(output); return Boolean(fixture.ui); } catch { return false; }
  }, { timeout: 120_000 }).toBe(true);
  const ui = (verb: string, ...args: string[]) => runControlOmb(["ui", verb, "--ui", fixture.ui, ...args]) as Promise<any>;
  const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
  const click = (name: string) => ui("click", "--name", name);
  const response = await fetch(`${fixture!.url}/api/routines`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: "Feedback fixture", prompt: "Reply with the fixture response.", botId: fixture!.botId, enabled: false, schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 } }) });
  expect(response.ok).toBe(true);
  const { routine } = await response.json();
  await evaluate(ENABLE_ADVANCED_UI);
  await click("Automations");
  const openAutomation = async () => {
    await expect.poll(() => evaluate(`Boolean(document.querySelector('[data-automation="${routine.id}"] button'))`)).toBe(true);
    await evaluate(`document.querySelector('[data-automation="${routine.id}"] button').click()`);
  };
  await openAutomation();
  // Delay only this fixture's run POST; two queued clicks must still send once.
  await evaluate(`window.fixtureFetch = window.fetch; window.runPosts = 0; window.fetch = async (...args) => { if (String(args[0]).endsWith('/${routine.id}/run')) { window.runPosts++; await new Promise(resolve => window.releaseRun = resolve); } return window.fixtureFetch(...args); }; const button = [...document.querySelectorAll('aside[aria-label=Automation] button')].find(b => b.textContent.trim() === 'Run now'); button.click(); button.click();`);
  const panel = () => evaluate('document.querySelector("aside[aria-label=Automation]")?.innerText ?? ""');
  /** The panel's recent runs, newest first: when, a mark, and the result. */
  const runRows = () => evaluate('[...document.querySelectorAll("aside[aria-label=Automation] li button")].map(row => row.innerText.replace(/\\n/g, " "))') as Promise<string[]>;
  const result = expect.stringMatching(/ ✓ .*hello from fake claude/);
  await expect.poll(panel).toContain("Starting…");
  await expect.poll(() => evaluate('window.runPosts')).toBe(1);
  await evaluate('window.releaseRun()');
  await expect.poll(runRows, { timeout: 30_000 }).toEqual([result]);
  expect(await panel()).not.toContain("Starting…");
  expect(await evaluate('window.runPosts')).toBe(1);
  const { runs } = await fetch(`${fixture!.url}/api/routines`).then(r => r.json());
  expect(runs.filter((run: any) => run.routineId === routine.id)).toHaveLength(1);
  // A newer run of the same routine must not replace the run we started here.
  const changed = await fetch(`${fixture!.url}/api/routines/${routine.id}`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ prompt: "A different competing run." }) });
  expect(changed.ok).toBe(true);
  const competing = await fetch(`${fixture!.url}/api/routines/${routine.id}/run`, { method: "POST" });
  expect(competing.ok).toBe(true);
  const { run: competingRun } = await competing.json();
  await expect.poll(async () => {
    const snapshot = await fetch(`${fixture!.url}/api/routines`).then(r => r.json());
    return snapshot.runs.find((run: any) => run.id === competingRun.id)?.status;
  }, { timeout: 30_000 }).toBe("completed");
  await expect.poll(runRows).toEqual([result, result]);
  // Each row opens its own run's conversation: ours still holds what it was asked, not the newer run's words.
  await evaluate('[...document.querySelectorAll("aside[aria-label=Automation] li button")].at(-1).click()');
  const page = () => evaluate('document.querySelector("main")?.innerText ?? ""');
  await expect.poll(page, { timeout: 15_000 }).toContain("Reply with the fixture response.");
  expect(await page()).not.toContain("A different competing run.");
  await click("Automations");
  await openAutomation();
  // An unsuccessful new attempt must show its error, and no result of its own.
  await evaluate(`window.fetch = (...args) => String(args[0]).endsWith('/${routine.id}/run') ? Promise.resolve(new Response(JSON.stringify({error:'Fixture run rejected'}), {status:409, headers:{'Content-Type':'application/json'}})) : window.fixtureFetch(...args)`);
  await click("Run now");
  const alert = () => evaluate('document.querySelector("aside[aria-label=Automation] [role=alert]")?.innerText ?? ""');
  await expect.poll(alert).toContain("Fixture run rejected");
  expect(await runRows()).toEqual([result, result]);
  await evaluate('window.fetch = window.fixtureFetch');
  await click("Run now");
  await expect.poll(runRows, { timeout: 30_000 }).toEqual([result, result, result]);
  expect(await alert()).toBe("");
  await evaluate('document.querySelector("aside[aria-label=Automation] li button").click()');
  await expect.poll(page, { timeout: 15_000 }).toContain("A different competing run.");
  if (process.env.OMB_RUN_FEEDBACK_SCREENSHOT) await ui("screenshot", "--out", process.env.OMB_RUN_FEEDBACK_SCREENSHOT);
}, 180_000);
