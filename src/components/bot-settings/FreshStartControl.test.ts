// @vitest-environment happy-dom
import { createElement } from "react";
import { flushSync } from "react-dom";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { t } from "@/lib/i18n";
import type { Bot } from "@/state/store";
import { FreshStartControl, FreshStartRow } from "./FreshStartControl";

const bot = { id: "pepper", name: "Pepper" } as Bot;
let host: HTMLDivElement;
let root: Root;
beforeEach(() => { host = document.createElement("div"); document.body.append(host); root = createRoot(host); });
afterEach(() => { flushSync(() => root.unmount()); host.remove(); });

describe.each([["Advanced", FreshStartControl], ["Simple", FreshStartRow]])("Fresh start in %s mode", (_mode, Control) => {
  it("is Never until the person picks a time, and says rooms and memory are left alone", () => {
    const onChange = vi.fn();
    flushSync(() => root.render(createElement(Control, { bot, onChange })));
    const select = host.querySelector("select")!;
    expect(select.getAttribute("aria-label")).toBe("Fresh start");
    expect([...select.options].map((option) => option.textContent)).toEqual(["Never", "Every morning", "After 6 hours unused", "After 24 hours unused"]);
    expect(select.selectedOptions[0]?.textContent).toBe("Never");
    expect(host.textContent).toContain(t("freshStart.help"));
    expect(host.textContent).not.toContain(t("freshStart.waits"));
    select.value = "morning";
    flushSync(() => select.dispatchEvent(new Event("change", { bubbles: true })));
    expect(onChange).toHaveBeenLastCalledWith("morning");
  });

  it("clears it with Never", () => {
    const onChange = vi.fn();
    flushSync(() => root.render(createElement(Control, { bot: { ...bot, freshStart: "idle24" }, onChange })));
    const select = host.querySelector("select")!;
    expect(select.value).toBe("idle24");
    expect(host.textContent).toContain(t("freshStart.waits"));
    select.value = "";
    flushSync(() => select.dispatchEvent(new Event("change", { bubbles: true })));
    expect(onChange).toHaveBeenLastCalledWith(null);
  });
});
