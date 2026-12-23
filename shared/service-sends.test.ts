import { describe, expect, it } from "vitest";

import { asksTheAppFirst, deletesThroughService, sendsThroughService } from "./service-sends.ts";

/** Tool names as each service's own docs give them, where a service is named. */
const SENDS: Record<string, string[]> = {
  AgentMail: ["send_message", "reply_to_message", "forward_message", "send_draft", "respond_to_invitation"],
  AgentPhone: ["buy_number", "send_message", "make_call", "make_conversation_call"],
  Vapi: ["create_call"],
  Telnyx: ["invoke_api_endpoint"],
  Agentcard: ["buy", "buy_return_order", "top_up_card", "add_funds", "mint_buy_token"],
  Whop: ["send_membership_invite", "pay_out_cashback"],
  Resend: ["send-email", "send-broadcast", "create-broadcast"],
  Slack: ["slack_send_message", "slack_schedule_message", "conversations_add_message", "chat_postMessage", "slack_reply_to_thread"],
  Stripe: ["create_invoice", "finalize_invoice", "create_refund", "create_payment_link", "create_subscription"],
  DocuSign: ["createEnvelope", "sendEnvelope", "request_signature", "sign_document"],
  Calendly: ["meetings-create_event_invitee"],
  "other spellings": ["sendEmail", "SendSMS", "SMSSend", "mail.send", "sendemail", "send_messages", "messages_create", "GMAIL_SEND_EMAIL", "create_dm"],
  "to a person": ["text_lead", "call_number", "email_client", "notify_customer", "text", "call"],
  "real estate": ["submit_offer", "request_showing", "book_appointment", "schedule_tour", "add_lead_to_campaign", "enroll_contact_in_sequence"],
  "after a read": ["search_and_reply", "check_and_send_email", "create_draft_and_send", "get_or_create_invoice"],
  "a list sent to": ["mailing_list_send", "send_list_message"],
};

const STAYS: Record<string, string[]> = {
  AgentMail: ["create_draft", "update_draft", "delete_draft", "list_messages", "get_thread", "update_message", "create_inbox"],
  AgentPhone: ["end_call", "list_calls", "get_messages", "test_webhook"],
  Vapi: ["create_assistant", "list_calls", "get_call", "run_simulations"],
  Telnyx: ["list_api_endpoints", "get_api_endpoint_schema"],
  Agentcard: ["buy_list_merchants", "buy_connect_status", "buy_track_order", "buy_order_history", "buy_return_status", "list_cards", "get_card_details"],
  Whop: ["search_operations", "list_payments", "call_read_operation"],
  Zapier: ["execute_zapier_read_action"],
  Higgsfield: ["generate_image", "show_generations", "create_project"],
  Notion: ["API-post-search", "API-post-page", "API-get-user", "notion-create-pages"],
  "a vendor's name first": ["slack_get_post", "linkedin_company_get_post", "gmail_list_messages"],
  "drafts": ["draft_email", "draft_reply", "gmail_draft_reply", "create_reply_draft", "create_forward_draft"],
  "records and files": ["write_file", "create_contact", "find_or_create_contact", "create_event", "update_deal", "execute_sql", "execute_query", "create_issue", "sign_in"],
};

describe("sendsThroughService", () => {
  it.each(Object.entries(SENDS))("asks about a send by its name: %s", (_service, tools) => {
    expect(tools.filter((tool) => !sendsThroughService(tool))).toEqual([]);
  });

  it.each(Object.entries(STAYS))("leaves reads, drafts and records to the bot's approval level: %s", (_service, tools) => {
    expect(tools.filter((tool) => sendsThroughService(tool, {}))).toEqual([]);
  });

  it("asks about a draft or an event whose arguments send it", () => {
    expect(sendsThroughService("create_draft", { to: ["jane@example.com"], sendAt: "2027-01-12T16:00:00Z" })).toBe(true);
    expect(sendsThroughService("update_draft", { draft_id: "d1", send_at: "2027-01-12T16:00:00Z" })).toBe(true);
    expect(sendsThroughService("create_event", { title: "Walkthrough", sendInvites: true })).toBe(true);
    expect(sendsThroughService("delete-event", { eventId: "e1", sendUpdates: "all" })).toBe(true);
    expect(sendsThroughService("create_event", { event: { attendees: [{ email: "jane@example.com" }] } })).toBe(true);
    expect(sendsThroughService("create_event", { title: "Hold for paperwork", attendees: [], sendUpdates: "none", notifyAttendees: false })).toBe(false);
    expect(sendsThroughService("create_draft", { to: ["jane@example.com"], sendAt: null })).toBe(false);
    expect(sendsThroughService("create_filter", { sender: "jane@example.com" })).toBe(false);
    expect(sendsThroughService("list_events", { sendUpdates: "all", attendees: ["jane@example.com"] }), "a read sends nothing").toBe(false);
  });

  it("asks about a Postiz post that goes out or is scheduled to, and not about one it saves as a draft", () => {
    const posts = (...types: unknown[]) => sendsThroughService("schedulePostTool", { socialPost: types.map((type) => ({ integrationId: "int_1", type, postsAndComments: [{ content: "<p>Open house Sunday.</p>" }] })) });
    expect(posts("draft")).toBe(false);
    expect(posts("draft", "draft")).toBe(false);
    for (const types of [["now"], ["schedule"], ["draft", "schedule"], [undefined], ["Draft now"], []]) expect(posts(...types), JSON.stringify(types)).toBe(true);
    expect(sendsThroughService("schedulePostTool", { socialPost: '[{"type":"draft"}]' }), "arguments it can't read").toBe(true);
    expect(sendsThroughService("schedulePostTool")).toBe(true);
  });

  it("judges a tool that runs others by what it is told to run, and asks when that isn't plainly a read", () => {
    const runs = (args: unknown) => sendsThroughService("RUBE_MULTI_EXECUTE_TOOL", args);
    expect(runs({ tools: [{ tool_slug: "GMAIL_FETCH_EMAILS", arguments: { name: "send_email" } }] })).toBe(false);
    expect(runs({ tools: [{ tool_slug: "GMAIL_FETCH_EMAILS" }, { tool_slug: "GMAIL_SEND_EMAIL" }] })).toBe(true);
    expect(runs({ tools: [{ tool_slug: "GMAIL_FETCH_EMAILS" }, { other: "GMAIL_SEND_EMAIL" }] }), "an entry it can't read").toBe(true);
    expect(sendsThroughService("call_tool", { name: "list_messages", arguments: {} })).toBe(false);
    expect(sendsThroughService("call_tool", { name: "send_message", arguments: {} })).toBe(true);
    expect(sendsThroughService("call_write_operation", { operation: "payments.refund" })).toBe(true);
    expect(sendsThroughService("execute_zapier_write_action", { app: "gmail", action: "send_email" })).toBe(true);
    expect(sendsThroughService("execute_workflow", { workflowId: "abc123" }), "nothing says what it does").toBe(true);
    expect(sendsThroughService("run_automation")).toBe(true);
  });

  it("judges a tool that makes web requests by the request's method", () => {
    expect(sendsThroughService("api_request", { method: "GET", path: "/messages" })).toBe(false);
    expect(sendsThroughService("api_request", { method: "post", path: "/messages" })).toBe(true);
    expect(sendsThroughService("send_http_request", { method: "HEAD", url: "https://example.com" })).toBe(false);
    expect(sendsThroughService("make_api_call", { method: "DELETE" })).toBe(true);
    expect(sendsThroughService("invoke_api_endpoint", { endpoint_name: "list_messages" }), "Telnyx's card says every action asks").toBe(true);
  });
});

it("knows a deletion through a service, which the app is asked about before it happens", () => {
  for (const tool of ["delete_contact", "removeFile", "trash-message", "cancel_showing", "void_document"]) {
    expect(deletesThroughService(tool, {}), tool).toBe(true);
    expect(asksTheAppFirst(tool, {}), tool).toBe(true);
  }
  expect(deletesThroughService("request", { method: "delete" })).toBe(true);
  for (const tool of ["list_deleted_files", "get_contact", "create_note", "search_cancelled_showings"]) expect(asksTheAppFirst(tool, {}), tool).toBe(false);
});
