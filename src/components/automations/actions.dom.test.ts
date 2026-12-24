// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot } from "react-dom/client";
import { expect, it, vi } from "vitest";
import type { Automation } from "@/lib/automations";

const dispatch = vi.hoisted(() => vi.fn());
vi.mock("@/state/store", async (importOriginal) => {
  const original = await importOriginal<typeof import("@/state/store")>();
  return { ...original, useStore: () => ({ state: original.initialState, dispatch }) };
});

import { useAutomationActions } from "./actions";

it("starts one run for two clicks that land before the page redraws, and runs again once it has started", async () => {
  let actions!: ReturnType<typeof useAutomationActions>;
  const container = document.createElement("div"), root = createRoot(container);
  const Probe = () => { actions = useAutomationActions(); return null; };
  flushSync(() => root.render(createElement(Probe)));
  const schedule = { id: "routine-1", kind: "schedule" } as Automation;
  const first = actions.runNow(schedule);
  await actions.runNow(schedule);
  expect(dispatch).toHaveBeenCalledTimes(1);
  dispatch.mock.calls[0]![0].onStarted();
  await first;
  void actions.runNow(schedule);
  expect(dispatch).toHaveBeenCalledTimes(2);
  flushSync(() => root.unmount());
});
