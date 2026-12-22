import { describe, expect, it, vi } from "vitest";

import { isSettledRefusal } from "../held-refusal.ts";
import type { ToolCallContext } from "./agents-call.ts";
import { callMeetingTool } from "./agents-meeting-tools.ts";

const post = async (ok: boolean, body: Record<string, unknown>) => {
  const apiResponse = vi.fn(async () => ({ ok, status: ok ? 200 : 403, body }));
  const context = { botId: "b1", threadId: "t1", client: { apiResponse } } as unknown as ToolCallContext;
  const result = await callMeetingTool("post_in_meeting_chat", { meeting_id: "m-1", text: "On our way." }, context);
  expect(apiResponse).toHaveBeenCalledWith("/api/internal/meetings/chat", { method: "POST", body: JSON.stringify({ fromBotId: "b1", fromThreadId: "t1", meeting_id: "m-1", text: "On our way." }) });
  return result;
};

describe("a message in a meeting's chat", () => {
  it("says it was posted", async () => {
    expect(await post(true, { text: "Posted in the meeting chat." })).toEqual({ text: "Posted in the meeting chat." });
  });

  it("marks the person's no, so the bot is never sent back to post it again", async () => {
    const { passthrough, ...rest } = await post(false, { error: "Corso did not send this: the user declined.", settled: true });
    expect(rest).toEqual({ text: "Corso did not send this: the user declined.", isError: true });
    expect(passthrough).toMatchObject({ content: [{ type: "text", text: "Corso did not send this: the user declined." }], isError: true });
    expect(isSettledRefusal(passthrough!)).toBe(true);
  });

  it("leaves any other failure one the bot can fix", async () => {
    expect(await post(false, { error: "You are not in that meeting." })).toEqual({ text: "You are not in that meeting.", isError: true });
  });
});
