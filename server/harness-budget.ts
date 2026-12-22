import { OWN_APPS_SERVER } from "../shared/own-apps.ts";

/** How long the agent's stdio proxy waits for the harness to answer one browser, computer or data call. */
export const HARNESS_PROXY_TIMEOUT_MS = 130_000;
/** Everything the harness does for one call fits in this, so its answer reaches the proxy before the proxy gives up. */
export const HARNESS_CALL_BUDGET_MS = 120_000;

/** One device call: the send hold waiting on the person (OUTBOUND_HOLD_MS, 9 min) + the send's phone job
 * (PHONE_SEND_TIMEOUT_MS, 120 s) + the phone's reconnect window (PHONE_RECONNECT_WAIT_MS, 15 s) + a 30 s margin = 705 s.
 * Written out rather than imported, so the stdio proxy that reads this file loads neither the hold nor zod;
 * harness-mcp-proxy.test.ts holds it to the sum of the real constants. */
export const DEVICE_PROXY_TIMEOUT_MS = 9 * 60_000 + 120_000 + 15_000 + 30_000;
/** One Email call: a send's card waiting on the person (OUTBOUND_HOLD_MS, 9 min), then the send itself, which gets the
 * same time as any other call. Written out for the same reason, and held to the real constant by the same test. */
export const EMAIL_PROXY_TIMEOUT_MS = 9 * 60_000 + HARNESS_PROXY_TIMEOUT_MS;
/** A cloud computer file copy streams up to 2 GiB, so it gets longer than other calls, still under the chat engine's
 * 10-minute limit on one tool call. */
export const COMPUTER_COPY_BUDGET_MS = 9 * 60_000;
/** Outwaits the longest cloud computer call; Codex, which ends a tool call itself, waits a little longer still. */
export const COMPUTER_PROXY_TIMEOUT_MS = COMPUTER_COPY_BUDGET_MS + 10_000;
export const HARNESS_PROXY_TIMEOUTS_MS: Partial<Record<"browser" | "computer" | "data" | "email" | "device", number>> = {
  device: DEVICE_PROXY_TIMEOUT_MS, computer: COMPUTER_PROXY_TIMEOUT_MS, email: EMAIL_PROXY_TIMEOUT_MS,
};
/** The longest the connected-apps relay waits on one call: its card and the app's own work (server/connector-proxy.ts). */
export const CONNECTOR_PROXY_TIMEOUT_MS = 10 * 60_000;
/** How long Codex waits on one call to each of Corso's own servers: a little longer than the server's proxy does. Codex ends a
 * call after 60 s unless told otherwise, while a send waits up to nine minutes on the person's card: a call it gave up on
 * would still go out when they said yes, and the model, told it had failed, would send it again. */
export const codexToolTimeoutSeconds = (server: string): number | undefined => {
  const proxyMs = server === "composio" || server === OWN_APPS_SERVER ? CONNECTOR_PROXY_TIMEOUT_MS
    : server === "browser" || server === "computer" || server === "data" || server === "email" || server === "device" ? HARNESS_PROXY_TIMEOUTS_MS[server] ?? HARNESS_PROXY_TIMEOUT_MS : undefined;
  return proxyMs === undefined ? undefined : proxyMs / 1_000 + 10;
};
