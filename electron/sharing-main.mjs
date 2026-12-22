// Settings > Privacy in the main process: what the window's page, the local server and this process report, handed to the
// one place that shares it (sharing.mjs).
import path from "node:path";
import { jsonFile } from "./desktop-prefs.mjs";
import { createSharing } from "./sharing.mjs";
import { crashFrom } from "./sharing-scrub.mjs";
import { readLastRunVersion } from "./startup-cache-eviction.mjs";

/** The server's own exit codes: stopped, restarting itself, and closed after a crash it already reported. */
const EXPECTED_EXITS = new Set([0, 75]);
const REPORTED_CRASH_EXIT = 70;
const ACTIVE_CHECK_MS = 10 * 60_000;

/** Security: only an installed copy a person uses may share; never a development build, a smoke test or CI. */
export const sharingAllowed = ({ packaged, env }) => packaged === true && env.OMB_SMOKE_TEST !== "1" && !env.CI;

/** `isLocal(event)`: the message came from this computer's own page. `windows()`: this app's open windows. */
export function createDesktopSharing({ app, ipcMain, fetch, prefs, isLocal, windows, focused = () => false, env = process.env, create = createSharing }) {
  const userData = app.getPath("userData"), version = app.getVersion(), lastVersion = readLastRunVersion(userData);
  let server = null;
  let serverFailure;
  const tellServer = () => { try { server?.postMessage({ type: "openmausbot:sharing-notes", on: sharing.notesOn() }); } catch {} };
  const sharing = create({
    state: jsonFile(path.join(userData, "sharing.json")), log: jsonFile(path.join(userData, "shared-with-corso.json")),
    fetch, allowed: sharingAllowed({ packaged: app.isPackaged, env }),
    app: { version, platform: "desktop", os: process.platform, arch: process.arch },
    region: () => { try { return app.isReady() ? app.getLocaleCountryCode() : ""; } catch { return ""; } },
    optedOut: prefs.analytics() === false, keepChoice: on => prefs.setAnalytics(on),
    newInstall: lastVersion === null, updatedFrom: lastVersion !== null && lastVersion !== version ? lastVersion : null,
    onChange: view => { for (const window of windows()) if (!window.isDestroyed()) window.webContents.send("privacy:changed", view); },
    onNotes: tellServer,
  });

  const ACTIONS = {
    usage: on => sharing.chooseUsage(on === true),
    notes: on => sharing.chooseNotes(on === true),
    notesAsked: () => sharing.notesAsked(),
    keepOptOut: () => sharing.keepOptOut(),
    deleteAll: () => sharing.deleteAll(),
  };
  const local = handler => (event, ...args) => {
    if (!isLocal(event)) throw new Error("Sharing is only available on this computer's own page");
    return handler(...args);
  };
  ipcMain.handle("privacy:state", local(() => sharing.view()));
  ipcMain.handle("privacy:shared", local(() => sharing.shared()));
  ipcMain.handle("privacy:act", local((action, value) => {
    if (!Object.hasOwn(ACTIONS, action)) throw new Error("Unknown sharing action");
    ACTIONS[action](value);
    return sharing.view();
  }));
  ipcMain.on("privacy:report", (event, kind, report) => {
    try {
      if (!isLocal(event) || !report || typeof report !== "object") return;
      if (kind === "event") sharing.record(report.name, report.props);
      else if (kind === "crash") sharing.crash("window", report);
    } catch {}
  });

  let watching = null;
  return {
    /** How far this launch got. `started`: the app is ready, so its region is known. */
    stage(name, { reason } = {}) {
      if (name === "started") {
        sharing.start();
        app.on("browser-window-focus", () => sharing.active());
        watching ??= setInterval(() => { if (focused()) sharing.active(); }, ACTIVE_CHECK_MS);
        watching.unref?.();
      } else if (name === "server_failed") sharing.record("server_failed", { reason: reason ?? serverFailure ?? "error" });
      else if (name === "page_load_failed") sharing.record("page_failed", { reason: "load" });
    },
    /** The latest reason a server child did not come up; counted with `server_failed`. */
    serverFailed(outcome) { serverFailure = outcome; },
    /** A failure electron/diagnostics.mjs heard of; the process may be about to end, so it is kept at once. */
    crashed(event) {
      if (event?.kind === "main") sharing.crash("main", crashFrom(event.error));
      if (event?.kind !== "renderer" || event.surface !== "main-window" || event.reason === "clean-exit") return;
      sharing.record("page_failed", { reason: event.reason });
      sharing.crash("window", { type: "ProcessGone", message: `window process ${String(event.reason).replaceAll("-", " ")}`, stack: "" });
    },
    attachServer(proc) { server = proc; },
    /** The running server ended by itself. A crash its own guard caught was reported before it closed. */
    serverExited(code) {
      if (EXPECTED_EXITS.has(code) || code === REPORTED_CRASH_EXIT) return;
      sharing.crash("server", { type: "ServerExit", message: Number.isSafeInteger(code) ? `server exited ${code}` : "server exited", stack: "" });
    },
    /** True when the server's message was one of these. */
    receive(message) {
      if (message?.type === "openmausbot:sharing-event") sharing.record(message.name, message.props);
      else if (message?.type === "openmausbot:sharing-reply") sharing.replyDone(message);
      else if (message?.type === "openmausbot:sharing-crash") sharing.crash("server", message.crash);
      else if (message?.type === "openmausbot:sharing-note") sharing.note(message.note, message.names);
      else if (message?.type === "openmausbot:sharing-ready") tellServer();
      else return false;
      return true;
    },
    updateSeen: version => sharing.updateSeen(version),
    quit: () => { clearInterval(watching); return sharing.quit(); },
  };
}
