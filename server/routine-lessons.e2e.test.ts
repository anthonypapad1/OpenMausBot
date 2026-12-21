import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { launchVerificationServer, runControlOmb } from "../scripts/control-omb.ts";

it("tells a routine's next run what the person wrote in the last run's chat", async () => {
  const fixture = await launchVerificationServer();
  const env = { OPENMAUSBOT_URL: fixture.info.url };
  const api = async (method: string, path: string, body?: unknown) => {
    const response = await fetch(`${fixture.info.url}${path}`, {
      method, headers: { "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
    const result = await response.json();
    expect(response.ok, JSON.stringify(result)).toBe(true);
    return result as any;
  };
  try {
    const { bot } = await runControlOmb(["new-bot", "--name", "Lessons fixture"], { env }) as any;
    const { routine } = await api("POST", "/api/routines", {
      name: "Morning leads", prompt: "List today's new leads.", botId: bot.id, enabled: false,
      schedule: { type: "interval", everyMinutes: 60, anchorAt: Date.now() + 3_600_000 },
    });
    const run = async () => {
      const started = (await api("POST", `/api/routines/${routine.id}/run`)).run;
      let done: any;
      await expect.poll(async () => {
        done = (await api("GET", "/api/routines")).runs.find((item: any) => item.id === started.id);
        return done?.status;
      }, { timeout: 15_000 }).toBe("completed");
      return { threadId: done.threadId as string, prompt: JSON.stringify(JSON.parse(readFileSync(fixture.fixtureDumpPath, "utf8")).prompt) };
    };
    const first = await run();
    expect(first.prompt).not.toContain("said-after-earlier-runs");
    await api("POST", `/api/bots/${bot.id}/messages`, { text: "Leave out rentals from now on.", threadId: first.threadId, sendId: "lessons-correction-1" });
    await expect.poll(async () => readFileSync(fixture.fixtureDumpPath, "utf8").includes("Leave out rentals"), { timeout: 15_000 }).toBe(true);
    const second = await run();
    expect(second.threadId).not.toBe(first.threadId);
    expect(second.prompt).toContain("<said-after-earlier-runs>");
    expect(second.prompt).toContain("Leave out rentals from now on.");
    expect(second.prompt).not.toContain("last-run-failed");
  } finally {
    await fixture.close();
  }
}, 60_000);
