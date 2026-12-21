import { describe, expect, it } from "vitest";
import type { Routine } from "@/lib/routines";
import { routineCopy } from "./duplicate-routine";

const NOW = new Date(2026, 11, 21, 12, 0).getTime();
const full: Routine = {
  id: "r1", name: "Morning leads", prompt: "List new leads", target: "bot", botId: "b1", runOn: "maus", enabled: true,
  schedule: { type: "daily", time: "08:00", weekdays: [1, 2] }, durationMinutes: 45, timeoutMinutes: 20, overlap: "queue", continuity: true,
  modelSelection: { instanceId: "claude", model: "sonnet" } as Routine["modelSelection"], runOnStartup: true, checks: ["mail"] as unknown as Routine["checks"],
  access: "read-and-draft", deliver: "brief", attachments: [{ kind: "file", name: "a.pdf", path: "/a.pdf" }] as Routine["attachments"], resultsThreadId: "chat",
  nextRunAt: NOW + 1, createdAt: 1, updatedAt: 2, failureStreak: 3, skippedRuns: 2, checkTrouble: "x",
};
/** Every field of a routine, by whether a copy takes it. A new field does not typecheck here until it is placed, so a
 * restriction can never be left off a copy unnoticed. */
const FIELDS: Record<keyof Routine, "copied" | "its own"> = {
  prompt: "copied", target: "copied", botId: "copied", groupId: "copied", runOn: "copied", schedule: "copied", durationMinutes: "copied",
  timeoutMinutes: "copied", overlap: "copied", continuity: "copied", modelSelection: "copied", runOnStartup: "copied", checks: "copied",
  access: "copied", deliver: "copied", attachments: "copied", resultsThreadId: "copied",
  id: "its own", name: "its own", enabled: "its own", checkedAt: "its own", checkTrouble: "its own", checkTroubleCode: "its own", wakeAt: "its own",
  skippedRuns: "its own", lastSkippedAt: "its own", failureStreak: "its own", noStartStreak: "its own", weekRuns: "its own", warning: "its own",
  heldFor: "its own", sourceThreadId: "its own", nextRunAt: "its own", createdAt: "its own", updatedAt: "its own",
};
const copies = (key: string) => FIELDS[key as keyof Routine] === "copied";

describe("routineCopy", () => {
  it("is paused and keeps every setting, and none of the original's history", () => {
    for (const [key, kind] of Object.entries(FIELDS)) if (kind === "copied" && key !== "groupId") expect(full, key).toHaveProperty(key);
    const { name, enabled, groupId, ...copied } = routineCopy({ ...full, sameConversation: true } as Routine, "Morning leads (copy)", NOW);
    expect({ name, enabled, groupId }).toEqual({ name: "Morning leads (copy)", enabled: false, groupId: null });
    expect(copied).toEqual({ ...Object.fromEntries(Object.entries(full).filter(([key]) => copies(key))), sameConversation: true });
  });

  it("moves a passed once-only time to the same time on the next day to come", () => {
    const at = new Date(2026, 11, 1, 9, 30).getTime();
    expect(routineCopy({ ...full, schedule: { type: "once", at } }, "x", NOW).schedule).toEqual({ type: "once", at: new Date(2026, 11, 22, 9, 30).getTime() });
    const later = NOW + 1000;
    expect(routineCopy({ ...full, schedule: { type: "once", at: later } }, "x", NOW).schedule).toEqual({ type: "once", at: later });
  });

  it("drops an end date that has passed and keeps one that has not", () => {
    const every = { type: "interval" as const, everyMinutes: 60, anchorAt: 1 };
    expect(routineCopy({ ...full, schedule: { ...every, endsAt: NOW - 1 } }, "x", NOW).schedule).toEqual(every);
    expect(routineCopy({ ...full, schedule: { ...every, endsAt: NOW + 1 } }, "x", NOW).schedule).toEqual({ ...every, endsAt: NOW + 1 });
  });

  it("sends a group goal without a results chat", () => {
    const copy = routineCopy({ ...full, target: "room-goal", groupId: "g1" }, "x", NOW);
    expect(copy.groupId).toBe("g1");
    expect(copy).not.toHaveProperty("resultsThreadId");
  });
});
