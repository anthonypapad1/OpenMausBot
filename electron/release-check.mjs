// A Mac build signed without an Apple account can't install an update over itself, so it ships no update feed
// (electron-builder.beta.yml). It asks runcorso.ai which version is newest, and the person downloads that one: the same
// states the updater sends the window, with installMode "download".
import { updateWords } from "./update-words.mjs";
import { isNewerVersion, releaseNotesText } from "./updater-coordinator.mjs";

/** Answers `{ version, notes }`: the release its download page offers. Coupled to corso/src/app/api/app/latest/route.ts
 * in the website's repo. Asking says nothing about the person or their work. */
export const LATEST_RELEASE_URL = "https://runcorso.ai/api/app/latest";
/** Fixed, so no answer can choose where the person is sent. */
export const DOWNLOAD_PAGE_URL = "https://runcorso.ai/download";
const ANSWER_WAIT_MS = 10_000;
const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;

/** `releaseNotes` is the list the window's own release notes reader takes (src/lib/release-highlights.ts). */
export function readRelease(answer) {
  if (typeof answer?.version !== "string" || !VERSION.test(answer.version)) throw new Error("The answer names no version.");
  const lines = (Array.isArray(answer.notes) ? answer.notes : [])
    .flatMap((note) => (typeof note === "string" && note.trim() ? [`- ${note.replace(/\s+/g, " ").trim()}`] : []));
  return { version: answer.version, releaseNotes: releaseNotesText(lines.join("\n")) };
}

export async function askLatestRelease(fetch) {
  const response = await fetch(LATEST_RELEASE_URL, { credentials: "omit", cache: "no-store", signal: AbortSignal.timeout(ANSWER_WAIT_MS) });
  if (!response.ok) throw new Error(`${LATEST_RELEASE_URL} answered HTTP ${response.status}.`);
  return readRelease(await response.json());
}

/** `current`: this app's version. `ask()`: the newest release (askLatestRelease). `open(url)`: the person's browser.
 * A check nobody asked for never shows a failure: a laptop with no internet has nothing to fix here. */
export function createReleaseCheck({ current, ask, open, setState, log = () => {} }) {
  let asking = null;
  let offered = null;

  async function look(operation) {
    try {
      const release = await ask();
      if (!isNewerVersion(release.version, current)) {
        offered = null;
        setState({ status: "idle", version: undefined, releaseNotes: undefined, message: undefined });
      } else if (operation.manual || offered !== release.version) {
        offered = release.version;
        setState({ status: "available", ...release, message: undefined });
      }
    } catch (error) {
      log(error);
      if (!operation.manual) return;
      offered = null;
      setState({ status: "error", ...updateWords("native.update.checkOffline") });
    }
  }

  return {
    check(manual = false) {
      if (manual && !asking?.manual) setState({ status: "checking", message: undefined });
      if (asking) {
        asking.manual ||= manual;
        return asking.promise;
      }
      const operation = { manual, promise: null };
      asking = operation;
      operation.promise = look(operation).finally(() => { asking = null; });
      return operation.promise;
    },
    install: () => open(DOWNLOAD_PAGE_URL),
  };
}
