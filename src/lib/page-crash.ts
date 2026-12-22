/** An error's type, words and stack for main, which scrubs them before anything is kept or shared. */
function crashFrom(error: unknown): { type: string; message: string; stack: string } {
  if (error instanceof Error) return { type: error.name, message: error.message, stack: error.stack ?? "" };
  return { type: "Error", message: typeof error === "string" ? error : "", stack: "" };
}

export function reportCrash(error: unknown): void {
  globalThis.window?.ogb?.sharing?.report("crash", crashFrom(error));
}

/** Not failures of the app: Chromium's notice that a resize will be handled next frame, and work the app cancelled. */
const harmless = (error: unknown, message = "") => message.startsWith("ResizeObserver loop") || (error instanceof Error && error.name === "AbortError");

export function watchPageCrashes(target: Window = window): void {
  target.addEventListener("error", (event) => {
    if (!harmless(event.error, event.message)) reportCrash(event.error ?? event.message);
  });
  target.addEventListener("unhandledrejection", (event) => {
    if (!harmless(event.reason)) reportCrash(event.reason);
  });
}
