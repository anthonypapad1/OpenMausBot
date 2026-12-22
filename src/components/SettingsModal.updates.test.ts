import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, expect, it, vi } from "vitest";
import type { UpdaterState } from "@/lib/updater";

const fixture = vi.hoisted(() => ({ state: null as UpdaterState | null }));
vi.mock("@/lib/updater", async (original) => ({ ...(await original<typeof import("@/lib/updater")>()), useUpdaterState: () => fixture.state }));
import { UpdatesRow } from "./AppSettingsRows";

afterEach(() => vi.unstubAllGlobals());
function render(state: UpdaterState | null) {
  fixture.state = state;
  vi.stubGlobal("window", { ogb: { updater: { check: vi.fn(), install: vi.fn(), onState: vi.fn() } } });
  return renderToStaticMarkup(createElement(UpdatesRow));
}

it("says nothing about updates on a page the desktop app doesn't answer, such as another server's", () => {
  expect(render(null)).toBe("");
});

it("shows this app's update where the desktop app answers, with no Download step", () => {
  expect(render({ status: "idle" })).toContain("Check for updates");
  const downloading = render({ status: "downloading", version: "0.2.0", percent: 40 });
  expect(downloading).toContain("Downloading 40%");
  expect(downloading).toContain("disabled");
  const ready = render({ status: "downloaded", version: "0.2.0" });
  expect(ready).toContain("Corso 0.2.0 is ready. Restart the app to apply it.");
  expect(ready).toContain("Restart and install");
  expect(render({ status: "downloaded", version: "0.2.0", installMode: "handoff" })).toContain("Corso 0.2.0 is ready. Install it in a terminal.");
});

it("offers the download where the app can't replace itself, and says plainly when it couldn't check", () => {
  const offered = render({ status: "available", version: "0.2.0", installMode: "download" });
  expect(offered).toContain("Corso 0.2.0 is available");
  expect(offered).toMatch(/Download<\/button>/);
  const failed = render({ status: "error", installMode: "download", messageKey: "native.update.checkOffline", message: "Couldn't check for updates. Check your connection and try again." });
  expect(failed).toContain("Check your connection and try again.");
  expect(failed).not.toContain("Update failed");
  expect(failed).toContain("Check for updates</button>");
});
