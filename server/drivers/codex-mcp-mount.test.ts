import { describe, expect, it } from "vitest";

import { SERVICE_SEND_WAIT_MS } from "../mcp-send-hold.ts";
import { OUTBOUND_HOLD_MS } from "../outbound-hold.ts";
import { codexServiceMount } from "./codex-mcp-mount.ts";

const serviceSends = { harnessUrl: "http://127.0.0.1:8799", token: "sends-token" };
const own = (table: Record<string, unknown>) => new Map([["agentmail", table]]);
/** The seconds Codex is told to wait on one of the service's calls. */
const waits = (args: string[]) => Number(/^mcp_servers\.agentmail_openmausbot\.tool_timeout_sec=(\d+)$/.exec(args.at(-1) ?? "")?.[1]);
const mount = (table?: Record<string, unknown>) => codexServiceMount("agentmail", "agentmail_openmausbot", { integrations: { serviceSends } }, table && own(table));

describe("a service the person added, in a ChatGPT turn", () => {
  it("asks under the service's own name, whatever the mount is called", () => {
    expect(mount().sends).toEqual({ server: "agentmail", ...serviceSends, callMs: 300_000 });
  });

  it.each([["what Codex gives a call when nothing sets it", undefined, 300], ["the person's own limit", { tool_timeout_sec: 900 }, 900], ["a limit in fractions", { tool_timeout_sec: 0.5 }, 0.5]])(
    "is waited on for the person's card and then for %s, which the pass-through keeps to", (_what, table, seconds) => {
      const { sends, args } = mount(table);
      expect(sends!.callMs).toBe(seconds * 1_000);
      // A call Codex gave up on would still go out once the person said yes.
      expect(waits(args) * 1_000).toBeGreaterThan(SERVICE_SEND_WAIT_MS + seconds * 1_000);
      expect(waits(args) * 1_000).toBeGreaterThan(OUTBOUND_HOLD_MS + seconds * 1_000);
    });

  it("gives an endless limit a day", () => {
    expect(mount({ tool_timeout_sec: 10_000_000 }).sends!.callMs).toBe(24 * 60 * 60 * 1_000);
  });

  it("keeps the person's rules for it", () => {
    expect(mount({ enabled_tools: ["send_message"], tool_timeout_sec: 60 }).args).toEqual([
      "-c", 'mcp_servers.agentmail_openmausbot.enabled_tools=["send_message"]', "-c", "mcp_servers.agentmail_openmausbot.tool_timeout_sec=630",
    ]);
  });

  it("changes no limit where nothing asks", () => {
    expect(codexServiceMount("agentmail", "agentmail", {})).toEqual({ args: [] });
    expect(codexServiceMount("agentmail", "agentmail", { integrations: {} }, own({ tool_timeout_sec: 45 }))).toEqual({ args: ["-c", "mcp_servers.agentmail.tool_timeout_sec=45"] });
  });
});
