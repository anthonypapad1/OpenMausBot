// docs/analytics.md is the promise of what the app shares: its Events table has a row for exactly the events the app can
// send, each with its properties, and the docs site shows the same page.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { feedbackRequest } from "../../electron/feedback.mjs";
import { SHARED_APPS, SHARED_EVENTS } from "../../electron/sharing-events.mjs";
import { NOTE_JOBS, NOTE_OUTCOMES } from "../../electron/sharing-note.mjs";

const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8").replace(/\r\n/g, "\n");
const docs = read("docs/analytics.md");

function eventRows(): Record<string, string> {
  const start = docs.indexOf("\n## Events\n");
  return Object.fromEntries(docs.slice(start, docs.indexOf("\n## ", start + 1)).split("\n")
    .filter((line) => line.startsWith("| `"))
    .map((line) => [line.split("|")[1]!.trim().replaceAll("`", ""), line.split("|")[3]!]));
}

describe("docs/analytics.md", () => {
  it("has a row for every event the app can share, and for no other", () => {
    expect(Object.keys(eventRows()).sort()).toEqual(Object.keys(SHARED_EVENTS).sort());
  });

  it("names each event's properties", () => {
    const rows = eventRows();
    for (const [name, props] of Object.entries(SHARED_EVENTS)) {
      const said = Object.keys(props);
      if (!said.length) expect(rows[name], name).toContain("none");
      for (const prop of said) expect(rows[name], name).toContain(`\`${prop}\``);
    }
  });

  it("names every app and every kind of session summary", () => {
    for (const word of [...SHARED_APPS, ...NOTE_JOBS, ...NOTE_OUTCOMES]) expect(docs).toContain(`\`${word}\``);
  });

  it("lists exactly what Send feedback sends", () => {
    const start = docs.indexOf("\n## Send feedback\n");
    const listed = [...docs.slice(start, docs.indexOf("\n## ", start + 1)).matchAll(/^\| `(\w+)`/gm)].map(([, field]) => field);
    const sent = feedbackRequest({ message: "Hi", email: "dana@example.com", image: new Uint8Array(1) }, { version: "1.0.4", os: "macOS 15.2", arch: "arm64" });
    expect(listed.sort()).toEqual(Object.keys(sent!).sort());
  });

  it("is the page the docs site shows", () => {
    const site = read("apps/docs/content/docs/security/analytics.mdx");
    expect(site.slice(site.indexOf("\n---\n", 3) + "\n---\n".length)).toBe(docs.slice(docs.indexOf("\n") + 1));
  });
});
