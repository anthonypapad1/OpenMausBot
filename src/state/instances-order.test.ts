import { describe, expect, it } from "vitest";

import { askInstances } from "./instance-reads";
import { initialState, reducer, type InstanceInfo } from "./store";

const ai = (instanceId: string, authenticated: boolean) =>
  ({ instanceId, snapshot: { state: "available", authenticated } }) as unknown as InstanceInfo;

describe("AI list answers that arrive out of order", () => {
  it("keeps the list from the newer read when an older read answers last", () => {
    const older = askInstances();
    const newer = askInstances();
    const signedIn = reducer(initialState, { type: "instances", instances: [ai("claude", true)], asked: newer });
    const stale = reducer(signedIn, { type: "instances", instances: [ai("claude", false)], asked: older });
    expect(stale).toBe(signedIn);
    expect(stale.instances[0]!.snapshot.authenticated).toBe(true);
  });

  it("takes reads in the order they started", () => {
    const first = askInstances();
    const second = askInstances();
    const once = reducer(initialState, { type: "instances", instances: [ai("claude", false)], asked: first });
    const twice = reducer(once, { type: "instances", instances: [ai("claude", true)], asked: second });
    expect(twice.instances[0]!.snapshot.authenticated).toBe(true);
  });

  it("always takes a list a change sent back without a read number", () => {
    const shown = reducer(initialState, { type: "instances", instances: [ai("claude", true)], asked: askInstances() });
    const changed = reducer(shown, { type: "instances", instances: [ai("codex", true)] });
    expect(changed.instances.map((one) => one.instanceId)).toEqual(["codex"]);
  });
});
