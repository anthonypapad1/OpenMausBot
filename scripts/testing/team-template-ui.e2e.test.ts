import { spawn, type ChildProcess } from "node:child_process";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { resolveAgentBrowserBinary } from "../../server/browser-engine.ts";
import { waitForExit } from "../../server/testing/cleanup.ts";
import { runControlOmb } from "../control-omb.ts";
import { request } from "../mcp-server.ts";
import { UI_TOOLS_DIR } from "./control-omb-ui.ts";

const ROOT = fileURLToPath(new URL("../..", import.meta.url));
const binary = resolveAgentBrowserBinary({ dataDir: UI_TOOLS_DIR, env: process.env });
const forced = process.env.OMB_UI_E2E === "1";
const enabled = forced || Boolean(binary);
const launchTimeout = forced && !binary ? 600_000 : 180_000;
if (!enabled) console.log("skipping template UI e2e: set OMB_UI_E2E=1 to install the pinned browser");

describe("additive template imports in the real renderer", () => {
  let child: ChildProcess | undefined;
  afterAll(async () => { await waitForExit(child, { signal: "SIGINT", graceMs: 30_000 }); });

  (enabled ? it : it.skip)("adds a ready-made Desk and folder templates as sections without losing existing chats", async () => {
    let stdout = "";
    let stderr = "";
    let info: { ui: string; url: string; botId: string; logPath: string };
    child = spawn(process.execPath, ["--experimental-strip-types", join(ROOT, "scripts/control-omb.ts"), "ui", "launch"], {
      cwd: ROOT, env: process.env, stdio: ["ignore", "pipe", "pipe"],
    });
    child.stdout!.on("data", (chunk: Buffer) => { stdout += String(chunk); });
    child.stderr!.on("data", (chunk: Buffer) => { stderr += String(chunk); });
    child.on("error", (error) => { stderr += error.message; });
    await expect.poll(() => {
      if (child!.exitCode !== null || child!.signalCode !== null) throw new Error(`UI launcher exited: ${stderr}`);
      try { info = JSON.parse(stdout); return Boolean(info.ui); } catch { return false; }
    }, { timeout: launchTimeout, interval: 250 }).toBe(true);
    const ui = (verb: string, ...args: string[]) => runControlOmb(["ui", verb, "--ui", info.ui, ...args]) as Promise<Record<string, any>>;
    const evaluate = async (js: string) => (await ui("eval", "--js", js)).result;
    const click = (name: string) => ui("click", "--name", name);
    const snapshot = async () => (await ui("snapshot")).snapshot as string;
    const api = (path: string, method = "GET", body?: unknown) => request(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) }, info.url);
    const control = (...args: string[]) => runControlOmb([...args, "--url", info.url]);
    await api(`/api/bots/${info!.botId}`, "PATCH", { section: "Existing work", chiefOfStaff: true });
    await control("new-bot", "--name", "Personal helper", "--section", "Personal");
    await control("send", "--bot", info!.botId, "--text", "Keep this original conversation after importing templates.");
    expect(await control("wait", "--bot", info!.botId, "--timeout", "30")).toMatchObject({ status: "settled" });
    const original = await api("/api/bots");
    // Viewing a chat marks it read at any moment; an import must leave everything else as it was.
    const withoutReadState = (value: unknown) => JSON.parse(JSON.stringify(value, (key, field) => key === "unread" || key === "lastReadMessageId" ? undefined : field));
    const transcript = await control("messages", "--bot", info!.botId, "--limit", "10");
    const manifest = { format: "openmaus.team", version: 2, team: { name: "Sales crew", members: [
      { key: "researcher", name: "Lead finder", appearance: { color: "cyan" } },
      { key: "writer", name: "Outreach writer", appearance: { color: "purple" } },
    ] } };
    // Import, persistence, SSE and the entire React sidebar are real and fixture-local. The community catalog answers
    // here so a request for it is seen: Corso never asks (TeamLibraryPanel's `community`).
    await evaluate(`(() => {
      window.templateFixture = ${JSON.stringify(manifest)};
      window.catalogRequests = 0;
      const originalFetch = window.fetch.bind(window);
      window.fetch = (input, init) => {
        const path = String(input);
        const reply = value => Promise.resolve(new Response(JSON.stringify(value), { headers: { 'content-type': 'application/json' } }));
        if (path === '/api/team-library/catalog') { window.catalogRequests++; return reply({ format: 'openmaus.catalog', version: 1, repositoryUrl: '', teams: [{ slug: 'sales', name: 'Sales crew', summary: 'Fixture template', category: 'Sales', members: 2, skills: [], requires: { apps: [] } }] }); }
        return originalFetch(input, init);
      };
      return true;
    })()`);
    // The Desk in charge of every department is put in charge of each new one too (server/department-grants.ts); nothing else changes.
    const inChargeOfAll = (bot: { managedSections?: string[] }) => ["Existing work", "Personal"].every((name) => bot.managedSections?.includes(name));
    expect(original.bots.filter(inChargeOfAll)).toHaveLength(1);
    const originalsUntouched = async (newDepartments: string[]) => {
      const current = await api("/api/bots");
      for (const bot of original.bots) {
        const expected = inChargeOfAll(bot) ? { ...bot, managedSections: [...bot.managedSections, ...newDepartments] } : bot;
        expect(withoutReadState(current.bots.find((value: { id: string }) => value.id === bot.id))).toEqual(withoutReadState(expected));
      }
      expect(withoutReadState(await control("messages", "--bot", info!.botId, "--limit", "10"))).toEqual(withoutReadState(transcript));
      expect(await snapshot()).toContain('button "Existing work"');
      expect(await snapshot()).toContain('button "Personal"');
      return current;
    };

    await click("New or share");
    await click("Templates");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain('button "Add Minutes, Meeting notes"');
    expect(await snapshot(), "OpenMausBot's community teams are not offered in Corso").not.toContain('button "Add Sales crew"');
    expect(await evaluate("window.catalogRequests"), "nor asked for").toBe(0);
    await click("Add Minutes, Meeting notes");
    await expect.poll(snapshot, { timeout: 10_000 }).toContain('button "Create Desk"');
    await click("Create Desk");
    await expect.poll(async () => (await api("/api/bots")).bots.filter((bot: { name: string }) => bot.name === "Minutes").length, { timeout: 10_000 }).toBe(1);
    await expect.poll(() => evaluate("Boolean(document.querySelector('[role=dialog]'))"), { timeout: 10_000 }).toBe(false);
    await originalsUntouched([]);

    const added: string[] = [];
    for (const section of ["Sales crew", "Sales crew 2"]) {
      await click("New or share");
      await click("Import…");
      // A browser chooses a folder through the input's change handler, not the OS picker; a folder holding the legacy team file.
      await evaluate(`(() => { const input = document.querySelector('[role=dialog] input[type=file]'); const transfer = new DataTransfer(); transfer.items.add(new File([JSON.stringify(window.templateFixture)], 'team.mausteam.json', { type: 'application/json' })); input.files = transfer.files; input.dispatchEvent(new Event('change', { bubbles: true })); return true; })()`);
      await expect.poll(snapshot, { timeout: 10_000 }).toContain("Outreach writer");
      expect(await evaluate("(() => { const add = document.querySelector('[role=dialog] [data-import-add]'); add?.click(); return add?.textContent.trim() ?? null; })()")).toBe("Add");
      await expect.poll(snapshot, { timeout: 10_000 }).toContain(`button "${section}"`);
      added.push(section);
      const current = await originalsUntouched(added);
      expect(current.bots.filter((bot: { section?: string }) => bot.section === section)).toHaveLength(2);
    }
    const evidence = join(ROOT, ".omb-scratch", "verify-evidence", "template-import-sections.png");
    await ui("screenshot", "--out", evidence);
    process.stdout.write(`${JSON.stringify({ fixture: info!, screenshot: evidence, readyMadeDeskAndFolderImports: true, originalConversationUnchanged: true })}\n`);
  }, launchTimeout + 120_000);
});
