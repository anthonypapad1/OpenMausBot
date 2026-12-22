import { describe, expect, it } from "vitest";

import { claudeAsksAboutHeldSend, codexAsksAboutHeldSend } from "./held-sends.ts";

describe("ChatGPT's own question about a held service", () => {
  it("is answered for a send, which Corso's card asks about", () => {
    expect(codexAsksAboutHeldSend("send_message", undefined, { to: ["ana@example.com"] })).toBe(true);
    expect(codexAsksAboutHeldSend("create_draft", undefined, { sendAt: "2027-01-12T16:00:00Z" })).toBe(true);
  });

  it("stays for everything else", () => {
    expect(codexAsksAboutHeldSend("delete_inbox", undefined, { inbox: "deals" })).toBe(false);
    expect(codexAsksAboutHeldSend("create_draft", undefined, { to: ["ana@example.com"] })).toBe(false);
    expect(codexAsksAboutHeldSend(undefined, undefined, {})).toBe(false);
  });

  it("stays when ChatGPT leaves the call's arguments out", () => {
    for (const given of [undefined, null, "to: ana@example.com", ["ana@example.com"]]) expect(codexAsksAboutHeldSend("send_message", undefined, given)).toBe(false);
  });

  it("is judged by the tool a search runs, with that tool's own arguments", () => {
    expect(codexAsksAboutHeldSend("call_tool", "send_message", { name: "send_message", arguments: {} })).toBe(true);
    expect(codexAsksAboutHeldSend("call_tool", "create_draft", { name: "create_draft", arguments: { sendAt: "2027-01-12" } })).toBe(true);
    expect(codexAsksAboutHeldSend("call_tool", "create_draft", { name: "create_draft", sendAt: "2027-01-12", arguments: {} })).toBe(false);
    expect(codexAsksAboutHeldSend("call_tool", "list_messages", { name: "list_messages", arguments: {} })).toBe(false);
  });
});

describe("Claude's own question about a held service", () => {
  const mounted = ["agents", "agentmail", "files"];
  const held = new Set(["agentmail"]);

  it("is answered for a send through one, and stays for its other tools", () => {
    expect(claudeAsksAboutHeldSend("mcp__agentmail__send_message", {}, mounted, held)).toBe(true);
    expect(claudeAsksAboutHeldSend("mcp__agentmail__create_draft", { sendAt: "2027-01-12" }, mounted, held)).toBe(true);
    expect(claudeAsksAboutHeldSend("mcp__agentmail__delete_inbox", {}, mounted, held)).toBe(false);
  });

  it("stays for a service that isn't held, one Corso didn't mount and Claude's own tools", () => {
    for (const tool of ["mcp__files__send_message", "mcp__elsewhere__send_message", "send_message", "Bash", undefined, 7]) expect(claudeAsksAboutHeldSend(tool, {}, mounted, held)).toBe(false);
  });

  it("stays when the name fits a service that isn't held as well", () => {
    // mcp__mail__out__send_message: the service "mail" and its tool "out__send_message", or "mail__out" and "send_message".
    expect(claudeAsksAboutHeldSend("mcp__mail__out__send_message", {}, ["mail", "mail__out"], new Set(["mail"]))).toBe(false);
    expect(claudeAsksAboutHeldSend("mcp__mail__out__send_message", {}, ["mail", "mail__out"], new Set(["mail", "mail__out"]))).toBe(true);
  });
});
