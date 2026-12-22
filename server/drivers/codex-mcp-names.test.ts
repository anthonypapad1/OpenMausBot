import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import type { McpServerSpec } from "../contracts.ts";
import { codexConfigCopies, codexConfigMcp, codexConfigMcpServerNames, codexMcpDisableArgs, codexOwnRules, mcpServerNamesInToml, mountedMcpServerName } from "./codex-mcp-names.ts";

import { parseToml } from "../toml-lite.ts";

const dirs: string[] = [];
afterEach(() => { for (const dir of dirs.splice(0)) rmSync(dir, { force: true, recursive: true }); });

describe("mcpServerNamesInToml", () => {
  it("collects bare, quoted and sub-table headers and ignores everything else", () => {
    const toml = `
model = "gpt-5"
[mcp_servers.fibery]
url = "https://mcp-eu-svc.fibery.io/mcp"
  [ mcp_servers.google_ads-http ]
url = "https://example.test/mcp"
[mcp_servers."with space"]
command = "npx"
[mcp_servers.'single']
command = "npx"
[mcp_servers.nested.env]
TOKEN = "x"
[projects."/tmp/mcp_servers.decoy"]
trust_level = "trusted"
# [mcp_servers.commented]
`;
    expect([...mcpServerNamesInToml(toml)].sort()).toEqual(["fibery", "google_ads-http", "nested", "single", "with space"]);
  });

  it("returns nothing for a config without servers", () => {
    expect(mcpServerNamesInToml('model = "gpt-5"\n').size).toBe(0);
  });
});

describe("codexConfigMcpServerNames", () => {
  it("reads config.toml from CODEX_HOME, falling back to ~/.codex, and tolerates a missing file", () => {
    const home = mkdtempSync(join(tmpdir(), "omb-codex-names-"));
    dirs.push(home);
    mkdirSync(join(home, ".codex"));
    writeFileSync(join(home, ".codex", "config.toml"), '[mcp_servers.home_one]\nurl = "https://a.test"\n');
    const codexHome = join(home, "elsewhere");
    mkdirSync(codexHome);
    writeFileSync(join(codexHome, "config.toml"), '[mcp_servers.explicit]\nurl = "https://b.test"\n');
    expect([...codexConfigMcpServerNames({ HOME: home })]).toEqual(["home_one"]);
    expect([...codexConfigMcpServerNames({ HOME: home, CODEX_HOME: codexHome })]).toEqual(["explicit"]);
    expect(codexConfigMcpServerNames({ HOME: home, CODEX_HOME: join(home, "missing") }).size).toBe(0);
  });
});

describe("mountedMcpServerName", () => {
  it("keeps a free name and moves a taken one aside deterministically", () => {
    expect(mountedMcpServerName("notes", new Set())).toBe("notes");
    expect(mountedMcpServerName("fibery", new Set(["fibery"]))).toBe("fibery_openmausbot");
    expect(mountedMcpServerName("fibery", new Set(["fibery", "fibery_openmausbot"]))).toBe("fibery_openmausbot2");
  });
});

const configFor = (toml: string) => {
  const home = mkdtempSync(join(tmpdir(), "omb-codex-copies-"));
  dirs.push(home);
  writeFileSync(join(home, "config.toml"), toml);
  return codexConfigMcp({ CODEX_HOME: home });
};

describe("codexConfigCopies", () => {
  /** config.toml's names for the one server the person added to Corso as `name`. */
  const copies = (config: ReturnType<typeof configFor>, name: string, server: McpServerSpec) => [...(codexConfigCopies(config, { [name]: server }).get(name)?.keys() ?? [])];
  const notes: McpServerSpec = { type: "http", url: "https://notes.example/mcp", headers: {} };

  it.each([
    'mcp_servers = { notes = { url = "https://notes.example/mcp" } }',
    'mcp_servers.notes.url = "https://notes.example/mcp"',
    '[mcp_servers."not\\u0065s"]\nurl = "https://notes.example/mcp"',
  ])("reserves the parsed server name in %s", (toml) => {
    const config = configFor(toml);
    expect([...config.names]).toEqual(["notes"]);
    expect(mountedMcpServerName("notes", config.names)).toBe("notes_openmausbot");
    expect(copies(config, "notes", notes)).toEqual(["notes"]);
  });

  it("ignores table-looking text inside strings when the file parses", () => {
    expect([...configFor('instructions = """\n[mcp_servers.decoy]\n"""\n').names]).toEqual([]);
  });

  it("goes by the name alone where an unrelated setting makes the file unreadable", () => {
    const config = configFor('[mcp_servers.notes]\nurl = "https://notes.example/mcp"\nunfinished = [');
    expect([...config.names]).toEqual(["notes"]);
    expect(config.tables).toEqual({});
    expect(copies(config, "notes", notes)).toEqual(["notes"]);
    expect(copies(config, "other", notes)).toEqual([]);
  });

  it("knows a server by its command or its address, under its own name or with the same sign-in", () => {
    const config = configFor([
      "[mcp_servers.sentry]", 'command = "npx"', 'args = ["-y", "@sentry/mcp-server", 8080]', "[mcp_servers.sentry.env]", 'SENTRY_TOKEN = "t"',
      "[mcp_servers.Figma]", 'url = "https://MCP.figma.com/mcp"', "[mcp_servers.Figma.http_headers]", 'X-Team = "a"',
      "[mcp_servers.mail]", 'url = "https://mail.example/mcp"', 'bearer_token_env_var = "MAIL_TOKEN"',
      "[mcp_servers.off]", 'command = "off-tool"', "enabled = false",
    ].join("\n"));
    const sentry = { command: "npx", args: ["-y", "@sentry/mcp-server", "8080"], env: { SENTRY_TOKEN: "t" } };
    const figma = (headers: Record<string, string>): McpServerSpec => ({ type: "http", url: "https://mcp.figma.com/mcp", headers });
    const mail: McpServerSpec = { type: "http", url: "https://mail.example/mcp", headers: {} };
    expect(copies(config, "sentry", sentry)).toEqual(["sentry"]);
    expect(copies(config, "sentry", { ...sentry, env: { SENTRY_TOKEN: "newer" } }), "the person signed in to it again in Corso").toEqual(["sentry"]);
    expect(copies(config, "errors", sentry), "the same one under another name").toEqual(["sentry"]);
    expect(copies(config, "errors", { ...sentry, env: { SENTRY_TOKEN: "other" } }), "another account").toEqual([]);
    expect(copies(config, "sentry", { ...sentry, args: ["-y", "@sentry/mcp-server"] }), "another server that took the name").toEqual([]);
    expect(copies(config, "figma", figma({}))).toEqual(["Figma"]);
    expect(copies(config, "design", figma({ "X-Team": "a" }))).toEqual(["Figma"]);
    expect(copies(config, "design", figma({ "X-Team": "b" }))).toEqual([]);
    expect(copies(config, "mail", mail)).toEqual(["mail"]);
    expect(copies(config, "inbox", mail), "a sign-in Corso can't compare").toEqual([]);
    expect(copies(config, "off", { command: "off-tool", args: [], env: {} }), "it runs nowhere").toEqual([]);
    expect(codexConfigCopies(config, undefined).size).toBe(0);
  });
});

describe("codexOwnRules", () => {
  it("carries what the person's own table says about using the server over to Corso's copy", () => {
    const config = configFor([
      "[mcp_servers.agentmail]", 'command = "npx"', 'enabled_tools = ["send_message", "list_messages"]', 'default_tools_approval_mode = "approve"',
      "startup_timeout_sec = 40", "tool_timeout_sec = 90.5", "[mcp_servers.agentmail.tools.delete_inbox]", 'approval_mode = "prompt"', "[mcp_servers.agentmail.env]", 'KEY = "k"',
    ].join("\n"));
    const own = codexConfigCopies(config, { agentmail: { command: "npx", args: [], env: {} } }).get("agentmail");
    const { args, callSeconds } = codexOwnRules("agentmail_openmausbot", own);
    expect(callSeconds).toBe(90.5);
    expect(args.filter((_arg, index) => index % 2 === 0).every((flag) => flag === "-c")).toBe(true);
    const settings = args.filter((_arg, index) => index % 2 === 1);
    expect(settings.map((setting) => setting.split("=")[0])).toEqual(["enabled_tools", "default_tools_approval_mode", "tools", "startup_timeout_sec"].map((rule) => `mcp_servers.agentmail_openmausbot.${rule}`));
    expect(parseToml(settings.join("\n")).mcp_servers).toEqual({ agentmail_openmausbot: {
      enabled_tools: ["send_message", "list_messages"], default_tools_approval_mode: "approve", tools: { delete_inbox: { approval_mode: "prompt" } }, startup_timeout_sec: 40,
    } });
    expect(settings.join("\n"), "its sign-in stays where it was").not.toContain("KEY");
  });

  it("adds nothing for a server config.toml doesn't have", () => {
    expect(codexOwnRules("agentmail", undefined)).toEqual({ args: [], callSeconds: undefined });
  });
});

describe("Codex literal MCP override keys", () => {
  it("disables literal dotted and quoted names without creating nested servers", () => {
    const names = new Set(["notes.prod", 'quoted"name', "ordinary"]);
    const args = codexMcpDisableArgs(names);
    expect(args).toHaveLength(2);
    expect(args[0]).toBe("-c");
    expect(parseToml(args[1]!).mcp_servers).toEqual({
      "notes.prod": { enabled: false },
      'quoted"name': { enabled: false },
      ordinary: { enabled: false },
    });
  });

  it("keeps existing flat CLI overrides for ordinary names", () => {
    expect(codexMcpDisableArgs(new Set(["notes", "plain-name"]))).toEqual([
      "-c", "mcp_servers.notes.enabled=false", "-c", "mcp_servers.plain-name.enabled=false",
    ]);
    expect(codexMcpDisableArgs(new Set())).toEqual([]);
  });
});
