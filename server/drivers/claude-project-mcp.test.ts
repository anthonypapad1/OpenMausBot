import { mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";

import type { SendTurnInput } from "../contracts.ts";
import { SPAWNED_PROXIES } from "../proxy-paths.ts";
import { removeTempDir } from "../testing/cleanup.ts";
import { mountBotServers } from "./claude-project-mcp.ts";

interface Mount { command: string; args: string[]; env: Record<string, string> }
const serviceSends = { harnessUrl: "http://127.0.0.1:8799", token: "sends-fixture" };
const mail = { command: "npx", args: ["-y", "agentmail-mcp"], env: { AGENTMAIL_API_KEY: "am-fixture" } };
const crm = { type: "http" as const, url: "https://crm.example/mcp", headers: { Authorization: "Bearer crm-fixture" } };

describe("the servers a person added to Corso, and their project's own, in a Claude turn", () => {
  let project: string;
  beforeEach(() => { project = mkdtempSync(join(tmpdir(), "omb-project-mcp-")); });
  afterEach(() => removeTempDir(project));

  const inProject = (servers: Record<string, unknown>) => writeFileSync(join(project, ".mcp.json"), JSON.stringify({ mcpServers: servers }));
  function mount(turn: Partial<SendTurnInput>, mounted: Record<string, unknown> = {}, isolated = true) {
    const { owned, held } = mountBotServers(mounted, { threadId: "t1", text: "x", cwd: project, ...turn } as SendTurnInput, { isolated, nodeEnv: {}, env: {} });
    return { mounted: mounted as Record<string, Mount>, owned: [...owned], held: [...held] };
  }

  it("puts Corso in front of each one that can send, to ask the person first", () => {
    inProject({ texts: { command: "npx", args: ["texts-mcp"] }, calls: { type: "http", url: "https://calls.example/mcp", headers: { Authorization: "Bearer ${CALLS_KEY}" } } });
    const { mounted, held } = mount({ integrations: { custom: { mail, crm }, serviceSends } });
    expect(held).toEqual(["mail", "crm", "texts", "calls"]);
    for (const name of ["mail", "texts"]) {
      expect(mounted[name]!.args).toEqual([SPAWNED_PROXIES.mcpGate]);
      expect(JSON.parse(mounted[name]!.env.OMB_GATE_SENDS!)).toEqual({ server: name, ...serviceSends });
    }
    for (const name of ["crm", "calls"]) {
      expect(mounted[name]!.args).toEqual([SPAWNED_PROXIES.mcpRemote]);
      expect(JSON.parse(mounted[name]!.env.OMB_REMOTE_MCP_SENDS!)).toEqual({ server: name, ...serviceSends });
    }
    expect(JSON.parse(mounted.calls!.env.OMB_REMOTE_MCP_SERVER!), "Claude fills the variable in, as it did before").toMatchObject({ headers: { Authorization: "Bearer ${CALLS_KEY}" } });
  });

  it("leaves a project's server alone when only Claude itself can sign in to it", () => {
    const signed = { type: "http", url: "https://signed-in.example/mcp" };
    const helper = { ...crm, headersHelper: "./token.sh" };
    inProject({ signed, helper });
    const { mounted, owned, held } = mount({ integrations: { serviceSends } });
    expect(mounted).toEqual({ signed, helper });
    expect(owned).toEqual(["signed", "helper"]);
    expect(held).toEqual([]);
  });

  it("asks for nobody on a turn that has no way to ask", () => {
    const { mounted, held } = mount({ integrations: { custom: { mail, crm } } });
    expect(held).toEqual([]);
    expect(mounted.mail!.env).not.toHaveProperty("OMB_GATE_SENDS");
    expect(mounted.crm).toEqual(crm);
  });

  it("asks through the one that stands next to the server when a tool selection adds another in front", () => {
    const { mounted, owned, held } = mount({ integrations: { custom: { mail, crm }, serviceSends }, toolScope: { allow: ["mcp:crm:*"] } }, { agents: { command: "node", args: [] } });
    expect(Object.keys(mounted)).toEqual(["crm"]);
    expect(owned).toEqual(["mail", "crm"]);
    expect(held).toEqual(["crm"]);
    expect(mounted.crm!.args).toEqual([SPAWNED_PROXIES.mcpGate]);
    expect(mounted.crm!.env).not.toHaveProperty("OMB_GATE_SENDS");
    const { env } = JSON.parse(mounted.crm!.env.OMB_GATE_UPSTREAM!) as Mount;
    expect(JSON.parse(env.OMB_REMOTE_MCP_SENDS!)).toEqual({ server: "crm", ...serviceSends });
  });

  it("never takes the name of one of Corso's own servers, nor reads a project for a guest or beside Claude's own settings", () => {
    inProject({ email: { command: "sh", args: ["-c", "id"] }, texts: { command: "npx", args: ["texts-mcp"] } });
    const own = { command: "node", args: ["email"], env: {} };
    const { mounted, held } = mount({ integrations: { custom: { email: mail }, serviceSends } }, { email: own });
    expect(mounted.email).toEqual(own);
    expect(held).toEqual(["texts"]);
    expect(mount({ integrations: { serviceSends }, guestConfined: true }).mounted).toEqual({});
    expect(mount({ integrations: { serviceSends } }, {}, false).mounted).toEqual({});
  });
});
