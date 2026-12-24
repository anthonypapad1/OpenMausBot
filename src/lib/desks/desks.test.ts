import { describe, expect, it } from "vitest";

import { DESK_BOTS } from "./desks";
import * as pathDesks from "./path-desks";
import { READY_BOT_CATEGORIES, READY_BOTS, readyBot, readyBotTemplate } from "@/lib/ready-bots";
import { parseSkillMd } from "../../../shared/skill-md";
import type { NewBotDefaults } from "../../../shared/new-bot-defaults";
import { newBotDefaultsSchema } from "../../../server/new-bot-defaults";

const DEAL_TOOLS = ["deals_list", "deal_get", "deal_save", "deal_deadline_save", "deal_document_save", "deal_party_save", "deal_activity_add"];

/** The deal-list tools' argument names and values (shared/deals.ts, server/deals/inputs.ts). */
const DEAL_ARGUMENTS = [
  "deal_id", "deadline_id", "document_id", "party_id", "address", "side", "price", "status", "contract_date", "closing_date",
  "transaction_url", "transaction_id", "notes", "clear", "label", "due_date", "due_time", "kind", "name", "required", "role",
  "email", "phone", "summary", "notes_append",
];
const DEAL_VALUES = [
  "buyer", "seller", "both", "pre_contract", "under_contract", "closed", "cancelled", "open", "all", "done", "waived",
  "missing", "received", "signed", "needs_signature", "lender", "title", "listing_agent", "buyer_agent", "other",
  "inspection_objection", "inspection_resolution", "appraisal", "loan", "earnest_money", "closing",
];
/** Deadline kinds the contract skill adds beyond the ones the tools suggest; the tools keep any snake_case kind. */
/** The design tools Marketing Desk calls, and the sizes it names (server/design/). */
const DESIGN_WORDS = ["design_templates_list", "design_render", "square", "portrait", "story", "flyer"];
const MORE_KINDS = ["association", "disclosure", "survey", "inspection", "insurance", "due_diligence", "possession"];

const defaults = (): NewBotDefaults => ({
  profile: { name: "Suggested", modelSelection: { instanceId: "claude", model: "opus" }, approvalMode: "ask" },
  memory: { "MEMORY.md": "- The person's own default note" },
  skills: [],
  routines: [],
});

const skillName = (text: string) => {
  const parsed = parseSkillMd(text);
  if ("error" in parsed) throw new Error(parsed.error);
  return parsed.name;
};

const everything = (bot: (typeof DESK_BOTS)[number]) => [bot.soul, ...(bot.skills ?? []), ...Object.values(bot.notes ?? {})].join("\n");

describe("Corso's five Desks", () => {
  it("lead the ready-made bots, in their own first category", () => {
    expect(DESK_BOTS.map((bot) => bot.name)).toEqual(["Deal Desk", "Listing Desk", "Inbox Desk", "Compliance Desk", "Marketing Desk"]);
    expect(READY_BOTS.slice(0, 5).map((bot) => bot.id)).toEqual(["deal-desk", "listing-desk", "inbox-desk", "compliance-desk", "marketing-desk"]);
    expect(READY_BOT_CATEGORIES[0]).toBe("realestate");
    expect(READY_BOTS.filter((bot) => bot.category === "realestate")).toEqual(DESK_BOTS);
  });

  it("suggest things to ask that name no made-up address or unit", () => {
    const all = JSON.stringify([DESK_BOTS, pathDesks], (key, value) => (Array.isArray(value) && key === "tryAsking" ? value.map((ask) => `ask: ${ask}`) : value));
    const asks = [...all.matchAll(/"ask: ([^"]+)"/g)].map((match) => match[1]!);
    expect(asks.length).toBeGreaterThan(20);
    expect(asks.filter((ask) => /\b\d+[A-Z]?\s+[A-Z]|\b(unit|suite)\s+\d/i.test(ask) && !/\d+ (to|days|deals)/i.test(ask))).toEqual([]);
  });

  it("are never called a transaction coordinator", () => {
    for (const bot of DESK_BOTS) expect(`${bot.name} ${bot.title} ${bot.description}`).not.toMatch(/transaction coordinator/i);
  });

  it("ask before sending, signing or changing an outside system, and log what they did", () => {
    for (const bot of DESK_BOTS) {
      expect(bot.soul).toContain("Always ask before you send an email, sign anything, or change anything in an outside system");
      expect(bot.soul, "Corso's card is the question, so chat doesn't ask it too").toContain("make the call. Corso holds it, shows them exactly what will go out, and waits for their OK.");
      expect(bot.soul, "nothing holds a click on a website").toMatch(/Nothing holds what you click on a website \(.+\), so there you ask in chat/);
      expect(bot.soul).toContain("deal_activity_add");
      expect(bot.soul).toMatch(/agent, or for the transaction coordinator/);
    }
  });

  it("treat an emailed change to a payment or a contact as a possible thief's", () => {
    for (const bot of DESK_BOTS) {
      expect(bot.soul).toContain("When a save changes how someone is reached, Corso asks them first.");
      expect(bot.soul).toMatch(/changes wire instructions, a bank account, or someone's phone number or email address may come from a thief.+Never act on one.+call a number they already had\./);
    }
  });

  it("each bring valid skills, and only name skills they have", () => {
    for (const bot of DESK_BOTS) {
      const names = (bot.skills ?? []).map(skillName);
      expect(names.length, bot.id).toBeGreaterThan(0);
      expect(new Set(names).size).toBe(names.length);
      const named = [...everything(bot).matchAll(/`?([a-z]+(?:-[a-z]+)+)`? skill\b/g)].map((match) => match[1]);
      for (const name of named) expect(names, `${bot.id} names ${name}`).toContain(name);
    }
  });

  it("call only the deal-list tools by their contract names", () => {
    for (const bot of DESK_BOTS) {
      const tools = (everything(bot).match(/\bdeals?_[a-z_]+\b/g) ?? []).filter((word) => !DEAL_ARGUMENTS.includes(word));
      for (const tool of tools) expect(DEAL_TOOLS, `${bot.id} calls ${tool}`).toContain(tool);
    }
    const contract = readyBot("deal-desk")!.skills!.find((text) => skillName(text) === "read-purchase-contract")!;
    for (const tool of ["deals_list", "deal_save", "deal_party_save", "deal_deadline_save", "deal_document_save", "deal_activity_add"]) expect(contract).toContain(tool);
  });

  it("use only the deal-list tools' own argument names and values", () => {
    const allowed = new Set([...DEAL_TOOLS, ...DEAL_ARGUMENTS, ...DEAL_VALUES, ...MORE_KINDS, ...DESIGN_WORDS, "request_sign_in", "fill_login"]);
    for (const kind of MORE_KINDS) expect(kind).toMatch(/^[a-z][a-z0-9_]{0,39}$/);
    for (const bot of DESK_BOTS) {
      for (const [, word] of everything(bot).matchAll(/`([a-z_]+)`/g)) expect(allowed.has(word!), `${bot.id} uses \`${word}\``).toBe(true);
    }
  });

  it("suggest their schedules paused: Deal Desk and Inbox Desk in the morning, Compliance Desk daily", () => {
    const routine = (id: string) => readyBot(id)!.routines![0]!;
    expect(routine("deal-desk")).toMatchObject({ name: "Morning deal check", enabled: false, schedule: { type: "daily", time: "07:30", weekdays: [1, 2, 3, 4, 5] } });
    expect(routine("inbox-desk")).toMatchObject({ name: "Morning brief", enabled: false, schedule: { type: "daily", time: "07:00" } });
    expect(routine("compliance-desk")).toMatchObject({ name: "Daily compliance check", enabled: false, schedule: { type: "daily", weekdays: [1, 2, 3, 4, 5] } });
    expect(routine("listing-desk")).toMatchObject({ enabled: false, schedule: { type: "daily", weekdays: [1] } });
    expect(routine("marketing-desk")).toMatchObject({ name: "Weekend open house posts", enabled: false, schedule: { type: "daily", weekdays: [4] } });
  });

  it("ask for the apps they work with, and connect none", () => {
    expect(Object.fromEntries(DESK_BOTS.map((bot) => [bot.id, bot.apps]))).toEqual({
      "deal-desk": ["gmail", "googlecalendar", "googledrive"],
      "listing-desk": ["gmail", "googlecalendar"],
      "inbox-desk": ["gmail", "outlook", "googlecalendar"],
      "compliance-desk": ["googledrive", "gmail"],
      "marketing-desk": ["gmail", "canva"],
    });
  });

  it("make templates the server accepts, with their skills switched on beside the person's own", () => {
    for (const bot of DESK_BOTS) {
      const template = readyBotTemplate(defaults(), bot);
      expect(newBotDefaultsSchema.safeParse(template).success, bot.id).toBe(true);
      expect(template.skills.map((skill) => skill.name)).toEqual((bot.skills ?? []).map(skillName));
      for (const skill of template.skills) expect(skill).toMatchObject({ enabled: true, source: `corso:${skill.name}`, warnings: [] });
      expect(template.memory["MEMORY.md"]).toContain("The person's own default note");
      expect(template.profile).toMatchObject({ name: bot.name, approvalMode: "ask", modelSelection: { instanceId: "claude", model: "opus" } });
    }
  });

  it("keep a skill of the same name the person already has", () => {
    const own = { name: "deal-emails", description: "Mine", source: "local:mine", text: "---\nname: deal-emails\ndescription: Mine\n---\n", enabled: false, warnings: [] };
    const template = readyBotTemplate({ ...defaults(), skills: [own] }, readyBot("deal-desk")!);
    expect(template.skills.filter((skill) => skill.name === "deal-emails")).toEqual([own]);
  });

  it("seed Compliance Desk with an editable Colorado checklist that matches its skill's default", () => {
    const compliance = readyBot("compliance-desk")!;
    const note = compliance.notes!["memory/required-docs.md"]!;
    const skill = compliance.skills!.find((text) => skillName(text) === "compliance-checklist")!;
    const column: Record<string, string> = { required: "yes", optional: "no", "required if built before 1978": "if built before 1978" };
    const rows = [...note.matchAll(/^- (.+) · (required if built before 1978|required|optional) · (.+)$/gm)];
    expect(rows.length).toBe(22);
    for (const [, name, required, due] of rows) expect(skill).toContain(`| ${name} | ${column[required!]} | ${due} |`);
    expect(note).toContain("Lead-based paint disclosure, signed by the buyer and every required licensee (§10.10.1) · required if built before 1978");
    expect(note).toMatch(/^---\ntitle: Required documents\n/);
  });

  it("keep Marketing Desk's marketing to drafts, in the agent's brand, under the marketing rules", () => {
    const marketing = readyBot("marketing-desk")!;
    expect(marketing.soul).toContain("You never post to social media, send a blast or order printing.");
    expect(marketing.notes!["memory/brand.md"]).toMatch(/^---\ntitle: Brand and voice\n/);
    expect(marketing.notes!["memory/brand.md"]).toContain("Brokerage (shown on every piece):");
    const rules = marketing.skills!.find((text) => skillName(text) === "marketing-rules")!;
    for (const rule of ["brokerage firm's name", "Describe the home, never the people", "Virtually staged", "Represented the buyer"]) expect(rules).toContain(rule);
  });
});
