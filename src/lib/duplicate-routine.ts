import type { Routine, RoutineInput } from "@/lib/routines";

const DAY_MS = 24 * 60 * 60_000;

/** A once-only time that has passed is refused by the server, so the copy takes the same time on the next day to come. */
function comingTime(at: number, now: number): number {
  const next = new Date(at);
  if (at > now) return at;
  next.setDate(next.getDate() + Math.floor((now - at) / DAY_MS));
  while (next.getTime() <= now) next.setDate(next.getDate() + 1);
  return next.getTime();
}

function copiedSchedule(schedule: Routine["schedule"], now: number): RoutineInput["schedule"] {
  if (schedule.type === "once") return { type: "once", at: comingTime(schedule.at, now) };
  if (schedule.type === "limit_reset") return { type: "limit_reset", engine: schedule.engine, repeat: schedule.repeat };
  // An end date already behind the copy would leave it with nothing to run.
  if (schedule.type === "interval" && schedule.endsAt !== undefined && schedule.endsAt <= now) {
    const { endsAt: _past, ...open } = schedule;
    return open;
  }
  return schedule;
}

/** What makes a paused copy of a routine: everything the person set, nothing of its runs. Every setting must be named
 * here: one left out (`access` above all) would make a copy that may do more than the original. */
export function routineCopy(routine: Routine, name: string, now = Date.now()): RoutineInput {
  // The app's own editor does not offer this one, so its type leaves it out; a routine set up in chat can have it.
  const { sameConversation } = routine as Routine & { sameConversation?: boolean };
  return {
    name: name.slice(0, 80),
    prompt: routine.prompt,
    target: routine.target,
    botId: routine.botId,
    groupId: routine.groupId ?? null,
    runOn: routine.runOn,
    enabled: false,
    schedule: copiedSchedule(routine.schedule, now),
    durationMinutes: routine.durationMinutes,
    timeoutMinutes: routine.timeoutMinutes ?? null,
    attachments: routine.attachments ?? [],
    ...(routine.overlap ? { overlap: routine.overlap } : {}),
    ...(routine.continuity ? { continuity: true } : {}),
    ...(sameConversation ? { sameConversation: true } : {}),
    ...(routine.modelSelection ? { modelSelection: routine.modelSelection } : {}),
    ...(routine.runOnStartup ? { runOnStartup: true } : {}),
    ...(routine.checks?.length ? { checks: routine.checks } : {}),
    ...(routine.access ? { access: routine.access } : {}),
    ...(routine.deliver ? { deliver: routine.deliver } : {}),
    ...(routine.target !== "room-goal" && routine.resultsThreadId ? { resultsThreadId: routine.resultsThreadId } : {}),
  };
}
