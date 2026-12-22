// The app's one call for product events. What may be shared is a short list (docs/analytics.md): `track` turns the app's
// own events into those and drops the rest, and the desktop app's main process, which holds the switch, checks them again
// and sends them. A page without that bridge (a browser, a Cloud's or another server's page) shares nothing.
type Props = Record<string, unknown>;
type SharedEvent = { name: string; props: Props };

const bridge = () => globalThis.window?.ogb?.sharing;

const FROM_APP: Record<string, (props: Props) => SharedEvent | null> = {
  onboarding_step: ({ step, replay }) => replay ? null : { name: "setup_step", props: { step: step === "firstJob" ? "first_job" : step } },
  onboarding_completed: ({ replay }) => replay ? null : { name: "setup_done", props: {} },
  engine_signed_in: ({ engine }) => ({ name: "ai_connected", props: { engine, result: "signed_in" } }),
  connect_ai: ({ step, engine, reason }) => step === "test_ok" ? { name: "ai_connected", props: { engine, result: "ok" } }
    : step === "test_failed" ? { name: "ai_connected", props: { engine, result: reason } } : null,
  bot_created: ({ source }) => ({ name: "desk_created", props: { source } }),
  message_sent: ({ driver }) => ({ name: "message_sent", props: { engine: driver ?? "other" } }),
  connector_connect: ({ app, result }) => ({ name: "app_connected", props: { app, result } }),
  app_load: ({ stage }) => stage === "ready" ? null : { name: "page_failed", props: { reason: stage } },
  cloud_signin: ({ step }) => step === "signed_in" ? { name: "cloud_signed_in", props: {} } : null,
};

export function track(event: string, props: Props = {}): void {
  const shared = Object.hasOwn(FROM_APP, event) ? FROM_APP[event]!(props) : null;
  if (shared) bridge()?.report("event", shared);
}

export function analyticsSurface(): "local" | "server" {
  return globalThis.window?.ogb?.environments ? "local" : "server";
}

const GATE_KEY = "omb-email-gate";
export function emailGateDone(): boolean {
  return Boolean(localStorage.getItem(GATE_KEY));
}
export function setEmailGateDone(status: "submitted" | "skipped") {
  localStorage.setItem(GATE_KEY, status);
}
