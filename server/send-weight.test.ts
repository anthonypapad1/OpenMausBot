import { describe, expect, it } from "vitest";

import type { CardCall } from "./outbound-requests.ts";
import { sendWeight } from "./send-weight.ts";

const weigh = (slug: string, args?: unknown, extra: Partial<CardCall> = {}) => sendWeight([{ slug, arguments: args, ...extra }], false);

describe("what a send counts for", () => {
  it.each([
    ["GMAIL_SEND_EMAIL", { recipient_email: "Ana <ana@example.com>", subject: "S", body: "Write to lee@example.com" }, 1],
    ["GMAIL_SEND_EMAIL", { recipient_email: "ana@example.com", cc: ["b@example.com"], bcc: ["c@example.com", "d@example.com"] }, 4],
    ["EMAIL_SEND_MESSAGE", { to: "a@example.com, b@example.com; c@example.com", subject: "S", text: "Hi" }, 3],
    ["OUTLOOK_SEND_EMAIL", { to_recipients: [{ emailAddress: { address: "a@example.com" } }, { emailAddress: { address: "b@example.com" } }] }, 2],
    ["TWILIO_SEND_SMS", { to: "+1 303 555 0100", body: "Hi" }, 1],
    ["GOOGLECALENDAR_CREATE_EVENT", { summary: "Showing", attendees: ["a@example.com", "b@example.com"] }, 2],
    ["GOOGLECALENDAR_CREATE_EVENT", { summary: "Hold" }, 1],
    ["LINKEDIN_CREATE_POST", { text: "Just listed" }, 1],
    ["GOOGLESHEETS_UPDATE_ROW", { row: 2, values: ["a@example.com"] }, 1],
    ["HUBSPOT_CREATE_CONTACT", { email: "a@example.com", name: "Ana" }, 1],
  ])("%s %j is %i", (slug, args, count) => {
    expect(weigh(slug, args)).toEqual({ count });
  });

  it("adds a batch up", () => {
    const one = { slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "a@example.com" } };
    expect(sendWeight([one, one, { slug: "GOOGLESHEETS_UPDATE_ROW", arguments: { row: 1 } }], false)).toEqual({ count: 3 });
  });
});

describe("what always asks", () => {
  it.each([
    ["STRIPE_CREATE_PAYMENT_LINK", {}],
    ["SQUARE_CREATE_INVOICE", {}],
    ["PAYPAL_SEND_MONEY", { to: "a@example.com" }],
    ["DOCUSIGN_SEND_ENVELOPE", { email: "a@example.com" }],
    ["DROPBOX_SIGN_SEND_SIGNATURE_REQUEST", {}],
    ["GMAIL_DELETE_MESSAGE", { id: "1" }],
    ["GMAIL_MOVE_TO_TRASH", { id: "1" }],
    ["GOOGLECALENDAR_DELETE_EVENT", { id: "1" }],
    ["GOOGLEDRIVE_EDIT_FILE", { id: "1", trashed: true }],
    ["GMAIL_ADD_LABEL_TO_EMAIL", { message_id: "1", add_label_ids: ["TRASH"] }],
  ])("%s %j", (slug, args) => {
    expect(weigh(slug, args)).toEqual({ asks: "always" });
  });

  it("a batch with one payment in it", () => {
    expect(sendWeight([{ slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "a@example.com" } }, { slug: "STRIPE_CREATE_REFUND", arguments: {} }], false)).toEqual({ asks: "always" });
  });

  it("a deletion through a service the person added", () => {
    expect(weigh("mcp__crm__delete_contact", { id: "1" }, { service: true, deletes: true })).toEqual({ asks: "always" });
  });
});

describe("what asks because its reach can't be told", () => {
  it.each([
    ["GMAIL_SEND_EMAIL", { recipient_email: "my sphere", body: "Hi" }],
    ["GMAIL_SEND_EMAIL", { body: "Hi" }],
    ["GMAIL_SEND_EMAIL", { recipient_email: "a@example.com", extra_people: "b@example.com" }],
    ["GMAIL_SEND_EMAIL", { recipient_email: "a@example.com\nBcc: b@example.com" }],
    ["GMAIL_SEND_DRAFT", { draft_id: "r1" }],
    ["GMAIL_REPLY_TO_THREAD", { thread_id: "t1", message_body: "Hi" }],
    ["MAILCHIMP_SEND_CAMPAIGN", { campaign_id: "1" }],
    ["SLACK_SEND_MESSAGE", { channel: "C1", text: "Hi" }],
    ["TWILIO_SEND_SMS", { to: "+13035550100", list_id: "l1" }],
    ["GOOGLECALENDAR_UPDATE_EVENT", { event_id: "1", start: "x" }],
    ["GOOGLEDRIVE_CREATE_PERMISSION", { file_id: "1", type: "anyone" }],
    ["TELNYX_INVOKE_API_ENDPOINT", { endpoint: "messages" }],
    ["GOOGLESHEETS_BATCH_UPDATE", { values: [] }],
  ])("%s %j", (slug, args) => {
    expect(weigh(slug, args)).toEqual({ asks: "unknown" });
  });

  it("a call nobody can look into, and none at all", () => {
    expect(sendWeight([{ slug: "GMAIL_SEND_EMAIL", arguments: { recipient_email: "a@example.com" } }], true)).toEqual({ asks: "unknown" });
    expect(sendWeight([], false)).toEqual({ asks: "unknown" });
  });
});
