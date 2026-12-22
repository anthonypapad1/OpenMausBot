// What the cleaning on this computer lets through: crash messages, stack lines and session summaries, with the kind of
// names, addresses and prices a real estate agent's day is full of.
import assert from "node:assert/strict";
import test from "node:test";
import { SHARED_EVENTS, sharedEvent } from "./sharing-events.mjs";
import { filterNoteText, shareableNote } from "./sharing-note.mjs";
import { crashFrom, scrubCrash, scrubFrames, scrubMessage, scrubType } from "./sharing-scrub.mjs";

test("a crash message keeps technical words and nothing a person wrote", () => {
  for (const [message, clean] of [
    ["Maximum update depth exceeded.", "Maximum update depth exceeded"],
    ["request failed with status 503", "request failed with status 503"],
    ["ENOENT: no such file or directory, open '/Users/jane/Offers/Smith.pdf'", "ENOENT no such file or directory open …"],
    ["Hernandez is not a function", "… is not a function"],
    ["Couldn't email Maria Lopez at 12 Oak St", "… at …"],
    ["Unexpected token 'D', \"Dear John,\"... is not valid JSON", "Unexpected token … is not valid JSON"],
    ["303-555-0123 jane@example.com $450,000 MLS 1234567", "…"],
    ["Will Page called Grace Price", "… called …"],
    [undefined, ""], [{ toString: () => "Maria" }, ""],
  ]) assert.equal(scrubMessage(message), clean);
});

test("a stack names only Corso's own files, with nothing of the folders they or others are in", () => {
  assert.deepEqual(scrubFrames([
    "Error: Maria Lopez",
    "    at Foo.bar (/Users/jane/Applications/Corso.app/Contents/Resources/app.asar/electron/main.mjs:12:3)",
    "    at async go (file:///Applications/Corso.app/Contents/Resources/server/index.js:9:1)",
    "    at http://127.0.0.1:8787/assets/App-x1.js:2:33",
    "    at x (/Users/jane/Smith Offer/run.js:1:1)",
    "    at y (/Users/jane/12 Oak St/skill.mjs:1:1)",
    "    at z (node:internal/process/task_queues:105:5)",
    "    at John Smith (12 Oak St)",
    "    at up (/Applications/Corso.app/Contents/Resources/server/../../../jane/smith.js:1:1)",
  ].join("\n")), ["Foo.bar electron/main.mjs:12:3", "async go server/index.js:9:1", "assets/App-x1.js:2:33", "outside", "z node:internal/process/task_queues:105:5", "outside"]);
  assert.equal(scrubFrames("    at f (node:fs:1:1)\n".repeat(200)).length, 20);
});

test("anything can be thrown, and a crash report is still whole", () => {
  const hostile = new Proxy({}, { get() { throw new Error("no"); }, has: () => true });
  for (const thrown of ["Maria called", null, undefined, 7, hostile, Object.assign(new Error("x"), { name: "Maria" })]) {
    const crash = scrubCrash({ where: "kitchen", ...crashFrom(thrown) });
    assert.equal(crash.type, "Error"); assert.equal(crash.where, "window");
    assert.doesNotMatch(JSON.stringify(crash), /maria/i);
  }
  assert.equal(scrubType("TypeError"), "TypeError");
});

test("an event carries only its own properties, each a word from its list", () => {
  assert.equal(sharedEvent("deal_closed", { client: "Maria" }), null);
  for (const name of ["constructor", "__proto__", "toString", 7, null]) assert.equal(sharedEvent(name), null);
  for (const name of Object.keys(SHARED_EVENTS)) {
    const everything = Object.fromEntries(["step", "engine", "result", "source", "reason", "app", "to", "from", "seconds", "client"].map(key => [key, "Maria Lopez, 12 Oak St"]));
    const { props } = sharedEvent(name, everything);
    assert.deepEqual(Object.keys(props), Object.keys(SHARED_EVENTS[name]));
    for (const value of Object.values(props)) assert.ok(value === "other" || value === 0, `${name}: ${value}`);
  }
  assert.deepEqual(sharedEvent("update_seen", { to: "1.0.4" }).props, { to: "1.0.4" });
  assert.deepEqual(sharedEvent("reply_done", { seconds: 3.6e9 }).props, { seconds: 86_400 });
});

const PLAIN = [
  "the person asked for a reply to a buyer about a showing time. the draft was good after one change.",
  "asked to pull the deadlines out of a contract. it missed two dates at first and the person had to correct it.",
  "tried to connect a calendar but the sign in kept failing, so the task was not finished.",
  "The assistant looked for unread emails and sorted them. It stopped because the mail app was not connected.",
  "helped plan social posts for a new listing. it took three tries to get the tone right.",
  "compared inspection reports and listed repair items. some items were repeated.",
  "updated a spreadsheet of expenses. the totals were wrong and had to be fixed by hand.",
];
test("a plain report on how it went passes as it was written", () => {
  for (const text of PLAIN) assert.equal(filterNoteText(text), text);
});

test("what it recognises is taken out", () => {
  for (const [text, names, clean] of [
    ["emailed bob@example.com about the draft and it worked fine", [], "emailed [removed] about the draft and it worked fine"],
    ["the total of $450,000 was wrong and the person fixed it", [], "the total of [removed] was wrong and the person fixed it"],
    ["the listing for 123 Main St was short and it worked", [], "the listing for [removed] was short and it worked"],
    ["the draft in offer-smith.pdf was good and the person was happy", [], "the draft in [removed] was good and the person was happy"],
    ["the number 303-555-0123 was wrong and the person fixed it", [], "the number [removed] was wrong and the person fixed it"],
    ["mls 1234567 was wrong and the person fixed it", [], "[removed] was wrong and the person fixed it"],
    ["the page at https://example.com/maria did not open for it", [], "the page at [removed] did not open for it"],
    ["Deal Desk did the work and it went well", ["Deal Desk"], "[removed] did the work and it went well"],
    ["the email to maria lopez was sent and it worked", ["Maria Lopez"], "the email to [removed] was sent and it worked"],
  ]) assert.equal(filterNoteText(text, names), clean);
});

test("when it isn't sure, the whole report is dropped", () => {
  for (const text of [
    "helped maria with her offer on the house", "The assistant emailed Will about the closing.", "the person asked Grace to sign the form",
    "sent the counter offer to hernandez for review", "wrote a listing for a home on oak street near the park", "asked about the smith deal and it worked",
    "drafted a letter to jim and pam about the price", "the buyer Price asked for a new date and it was sent", "the code for the lockbox is 4471 and it was sent",
    "helped will with the counter offer and it worked", "met at the Hill place to look at the house", "el agente escribió un correo para la compradora", "worked", "", "good ".repeat(200), null, 7,
    "emailed a@example.com and b@example.com and c@example.com and d@example.com about it",
  ]) assert.equal(filterNoteText(text), null, String(text));
});

test("a summary carries only its fixed words and its checked text", () => {
  assert.equal(shareableNote({ outcome: "Maria was happy", job: "email", text: PLAIN[0] }), null);
  assert.deepEqual(shareableNote({ engine: "Maria's AI", outcome: "worked", job: "Maria's closing", text: PLAIN[0], client: "Maria" }), { engine: "other", outcome: "worked", job: "other", text: PLAIN[0] });
  assert.equal(shareableNote(undefined), null);
});
