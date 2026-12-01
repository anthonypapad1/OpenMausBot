import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

import type { AnswerWatch } from "../../shared/setup-answer.ts";
import { json, readBody } from "../harness/http.ts";
import type { RequestAuth } from "../request-auth.ts";
import { thisMachine } from "../setup-import.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { ANSWER_PATH, ANSWER_WATCH_PATH, createSetupAnswerRoutes } from "./setup-answer.ts";
import { dispatchRoutes } from "./table.ts";

const TEXT = "# Corso answer v1\n## About me\n- I cover Denver.\nEnd of Corso answer\n";
const AUTH: Record<string, RequestAuth> = {
  owner: { kind: "loopback", scopes: ["admin", "client"] },
  service: { kind: "loopback", scopes: ["client"], trust: "service" },
  paired: { kind: "session", via: "bearer", scopes: ["admin", "client"], session: { id: "s1" } } as unknown as RequestAuth,
};
const servers: Server[] = [], homes: string[] = [];
afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => new Promise((done) => server.close(done))));
  await Promise.all(homes.splice(0).map((home) => removeTempDir(home)));
});

async function serve(local = true) {
  const home = mkdtempSync(join(tmpdir(), "corso-answer-route-"));
  homes.push(home);
  mkdirSync(join(home, "Downloads"));
  let about = "";
  const route = createSetupAnswerRoutes({ local, machine: () => ({ ...thisMachine(), home }), host: {
    aboutMe: () => about, saveAboutMe: (text) => { about = text; }, notesBot: () => null,
    deals: { list: () => [], saveDeal: () => { throw new Error("none"); }, saveDeadline: () => { throw new Error("none"); } },
    routines: { list: () => [], create: () => ({}) }, timeZone: () => "UTC",
  } });
  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const auth = AUTH[String(req.headers["x-test-auth"] ?? "owner")]!;
    if (!await dispatchRoutes([route], { req, res, url, path: url.pathname, method: req.method ?? "GET", auth, json, readBody })) json(res, 404, {});
  });
  servers.push(server);
  await new Promise<void>((ready) => server.listen(0, "127.0.0.1", ready));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const call = (method: string, path: string, body?: unknown, auth = "owner", type = "application/json") => fetch(`${base}${path}`, {
    method, headers: { "x-test-auth": auth, ...(body === undefined ? {} : { "content-type": type }) }, ...(body === undefined ? {} : { body: JSON.stringify(body) }),
  });
  return { call, home, about: () => about };
}

describe("the setup answer routes", () => {
  it("answers only the owner's own loopback on the desktop app's server", async () => {
    const here = await serve(), elsewhere = await serve(false);
    for (const [method, path, body] of [["GET", ANSWER_WATCH_PATH, undefined], ["POST", ANSWER_WATCH_PATH, {}], ["DELETE", ANSWER_WATCH_PATH, undefined], ["POST", ANSWER_PATH, { text: TEXT, keep: ["about-0"] }]] as const) {
      for (const auth of ["paired", "service"]) expect((await here.call(method, path, body, auth)).status, `${auth} ${method} ${path}`).toBe(403);
      expect((await elsewhere.call(method, path, body)).status, `${method} ${path}`).toBe(403);
    }
    expect(here.about()).toBe("");
    expect((await here.call("PUT", ANSWER_WATCH_PATH, {})).status).toBe(405);
    expect((await here.call("GET", ANSWER_PATH)).status).toBe(405);
    expect((await here.call("POST", ANSWER_PATH, { text: TEXT, keep: ["about-0"] }, "owner", "text/plain")).status).toBe(415);
  });

  it("looks in Downloads between POST and DELETE, and saves what was ticked", async () => {
    const { call, home, about } = await serve();
    writeFileSync(join(home, "Downloads", "corso-answer.md"), TEXT);
    expect((await (await call("GET", ANSWER_WATCH_PATH)).json() as AnswerWatch).found).toEqual([]);
    expect((await (await call("POST", ANSWER_WATCH_PATH, {})).json() as AnswerWatch).watching).toBe(true);
    const found = await call("GET", ANSWER_WATCH_PATH);
    expect(found.headers.get("cache-control")).toBe("no-store");
    expect((await found.json() as AnswerWatch).found).toEqual([expect.objectContaining({ name: "corso-answer.md", text: TEXT })]);
    expect((await (await call("DELETE", ANSWER_WATCH_PATH)).json())).toEqual({ watching: false, until: 0, found: [] });

    for (const body of [{ text: TEXT }, { text: "", keep: ["about-0"] }, { text: TEXT, keep: [] }, { text: TEXT, keep: ["about-0"], aboutMe: "x" }]) expect((await call("POST", ANSWER_PATH, body)).status).toBe(400);
    expect((await call("POST", ANSWER_PATH, { text: "just words", keep: ["about-0"] })).status).toBe(400);
    expect(await (await call("POST", ANSWER_PATH, { text: TEXT, ai: "evil", keep: ["about-0"] })).json()).toMatchObject({ saved: { about: 1 } });
    expect(about()).toBe("- I cover Denver.");
  });
});
