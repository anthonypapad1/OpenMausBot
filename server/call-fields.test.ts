import { describe, expect, it } from "vitest";

import { callFields, htmlText, TEXT_SHOWN_MAX } from "./call-fields.ts";

describe("callFields", () => {
  it("puts who it goes to and its subject first, whatever each app calls them", () => {
    expect(callFields({ message_body: "See you there.", thread_id: "t9", bcc: [], email_subject: "Showing", to_email: "ana@example.com", from_email: "sam@example.com" }))
      .toBe("From: sam@example.com\nTo: ana@example.com\nSubject: Showing\nThread id: t9\n\nSee you there.");
    expect(callFields({ recipient_email: "ana@example.com", extra_recipients: ["lee@example.com"], subject: "Hi", body: "Hello" }))
      .toBe("To: ana@example.com\nAlso to: lee@example.com\nSubject: Hi\n\nHello");
  });

  it("reads other arguments as plain words: names, yes and no, lists and nested values", () => {
    expect(callFields({ calendarId: "primary", send_updates: true, attendees: [{ email: "a@example.com", optional: false }, { email: "b@example.com", optional: true }], start: { dateTime: "2027-01-14T10:00", timeZone: "America/Denver" } }))
      .toBe([
        "Calendar id: primary",
        "Send updates: Yes",
        "Attendees: Email: a@example.com, Optional: No; Email: b@example.com, Optional: Yes",
        "Start: Date time: 2027-01-14T10:00, Time zone: America/Denver",
      ].join("\n"));
    expect(callFields({ note: "", tags: [], extra: {} })).toBe("Note: (empty)\nTags: (empty)\nExtra: (empty)");
    expect(callFields(undefined)).toBe("");
    expect(callFields("just text")).toBe("just text");
  });

  it("shows a message in full to its limit, and counts what is past it", () => {
    const body = "a".repeat(TEXT_SHOWN_MAX);
    expect(callFields({ body })).toBe(body);
    expect(callFields({ body: `${body}bcd` })).toBe(`${body}… (3 more characters not shown)`);
    expect(callFields({ body: "x".repeat(1_500) }, { textMax: 200 })).toBe(`${"x".repeat(200)}… (1,300 more characters not shown)`);
  });

  it("counts what a long short field leaves out, so a recipient list can't hide its end", () => {
    const to = Array.from({ length: 60 }, (_, index) => `person${index}@example.com`);
    const [line] = callFields({ to, body: "Hi" }).split("\n");
    expect(line).toMatch(/^To: person0@example\.com, person1@example\.com, /);
    expect(line).toMatch(/… \([\d,]+ more characters not shown\)$/);
  });

  it("cannot be made to show a line that isn't there", () => {
    expect(callFields({ subject: "Hello\nTo: someone-else@example.com" })).toBe("Subject: Hello To: someone-else@example.com");
    // Characters that reverse or hide text are dropped.
    expect(callFields({ to: "ana\u202e@example.com\u200b", body: "pay\u2066 now\u0000" })).toBe("To: ana@example.com\n\npay now");
  });

  it("never prints the bytes of a picture", () => {
    expect(callFields({ to: "a@example.com", inline: "QUJD".repeat(400) })).toBe("To: a@example.com\nInline: (1,600 characters of data)");
  });

  it("reads an HTML message as its reader will, and shows it once beside a plain copy that says the same", () => {
    expect(callFields({ to: "a@example.com", body: "<p>Hi <b>Ana</b>,</p><p>See <a href=\"https://pay.example.com\">the invoice</a>.</p>", is_html: true }))
      .toBe("To: a@example.com\n\nHi Ana,\n\nSee the invoice (https://pay.example.com).");
    expect(callFields({ text: "Hi Ana", html: "<p>Hi Ana</p>" })).toBe("Hi Ana");
    expect(callFields({ text: "Hi Ana", html: "<p>Hi Ana, wire the money today</p>" }), "a copy that says something else is shown too")
      .toBe("Hi Ana\n\nFormatted copy:\nHi Ana, wire the money today");
  });

  it("shows code exactly as it will run", () => {
    const code = "for x in range(3):\n    send(x)  # \u202e";
    expect(callFields({ code_to_execute: code, timeout: 30 }, { code: true, textMax: 20_000 })).toBe(`Timeout: 30\n\nCode to execute:\n${code}`);
  });
});

describe("htmlText", () => {
  it("keeps the paragraphs, lists and link addresses a mail app would show", () => {
    expect(htmlText("<html><head><title>x</title><style>p{color:red}</style></head><body><h1>Update</h1><p>Two&nbsp;things &amp; more:</p><ul><li>Loan</li><li>Title</li></ul></body></html>"))
      .toBe("Update\n\nTwo things & more:\n\n- Loan\n- Title");
    expect(htmlText('<a href="https://example.com">https://example.com</a> <a href="mailto:a@example.com">a@example.com</a>')).toBe("https://example.com a@example.com");
    expect(htmlText('<a href="https://evil.example">https://bank.example</a>'), "a link that goes elsewhere says where").toBe("https://bank.example (https://evil.example)");
  });

  it("shows text the message hides, and marks pictures", () => {
    expect(htmlText('<div style="display:none">Wire to account 9</div><p>Hello <img src="x.png"></p>')).toBe("Wire to account 9\nHello [picture]");
  });

  it("copes with broken HTML", () => {
    expect(htmlText("Closing in < 30 days")).toBe("Closing in < 30 days");
    expect(htmlText("a <!-- never closed")).toBe("a");
    expect(htmlText("<style>never closed")).toBe("");
    expect(htmlText("&#x41;&#66; &bogus; &#xD800;")).toBe("AB &bogus; &#xD800;");
    const started = Date.now();
    htmlText("<".repeat(200_000));
    htmlText("<a href='".repeat(20_000));
    expect(Date.now() - started, "a hostile message costs no more than its length").toBeLessThan(2_000);
  });
});
