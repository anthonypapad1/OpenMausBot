// "Send feedback": one request to Corso's own website, made only when the person presses Send and never tried again by
// itself. The website refuses any other field (feedbackBody in src/lib/app-sharing/contract.ts in its repository), so the
// two change together, and with them the list people read ("Send feedback" in docs/analytics.md).
import { sharingAllowed } from "./sharing-main.mjs";

export const FEEDBACK_ENDPOINT = "https://runcorso.ai/api/app/feedback";
/** The website's own limits. Its host refuses a request over 4.5 MB, and base64 makes the picture a third bigger. */
export const LIMITS = Object.freeze({ message: 4000, email: 254, image: 1_500_000 });
/** Long enough for the largest picture on a slow connection. */
export const SEND_TIMEOUT_MS = 45_000;

const SYSTEMS = { darwin: "macOS", win32: "Windows", linux: "Linux" };
export const systemName = (platform, version) => [SYSTEMS[platform] ?? platform, version].filter(Boolean).join(" ").replace(/[^A-Za-z0-9 ._()-]/g, "").slice(0, 40);

const OUTCOMES = { 400: "refused", 413: "too_big", 429: "too_often" };
const outcomeOf = status => (status >= 200 && status < 300 ? "sent" : OUTCOMES[status] ?? "unavailable");

/** What goes over the wire, or null when the page handed over something the panel can't have made. */
export function feedbackRequest({ message, email, image } = {}, app) {
  const words = typeof message === "string" ? message.trim() : "";
  if (!words || words.length > LIMITS.message) return null;
  if (email !== undefined && (typeof email !== "string" || !email || email.length > LIMITS.email)) return null;
  if (image !== undefined && !(image instanceof Uint8Array)) return null;
  return { message: words, ...(email === undefined ? {} : { email }), app, ...(image === undefined ? {} : { image: Buffer.from(image).toString("base64") }) };
}

/** `fetch`: the app's own, sent without cookies. `allowed`: false in development builds and tests, which never send. */
export function createFeedback({ fetch, allowed, app, timeoutMs = SEND_TIMEOUT_MS }) {
  return {
    about: () => app,
    async send(written) {
      const request = feedbackRequest(written, app);
      if (!request) return "refused";
      if (written.image?.byteLength > LIMITS.image) return "too_big";
      if (!allowed) return "test_copy";
      try {
        const response = await fetch(FEEDBACK_ENDPOINT, {
          method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(request),
          credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer", signal: AbortSignal.timeout(timeoutMs),
        });
        return outcomeOf(response.status);
      } catch {
        return "no_answer";
      }
    },
  };
}

/** `guard(channel, handler)`: only this computer's own page, and My Cloud's once it is the person's home, get through. */
export function installFeedback({ ipcMain, guard, app, fetch, env = process.env, system = process }) {
  const feedback = createFeedback({
    fetch, allowed: sharingAllowed({ packaged: app.isPackaged, env }),
    app: { version: app.getVersion(), os: systemName(system.platform, system.getSystemVersion?.()), arch: system.arch },
  });
  const handle = (channel, handler) => ipcMain.handle(channel, guard(channel, handler));
  handle("feedback:about", () => feedback.about());
  handle("feedback:send", (_event, written) => feedback.send(written));
  // The asking page draws itself, so macOS needs no screen-recording permission and nothing else on the screen is in it.
  handle("feedback:picture", async event => {
    const picture = await event.sender.capturePage();
    if (picture.isEmpty()) throw new Error("The window could not be drawn");
    return picture.toPNG();
  });
}
