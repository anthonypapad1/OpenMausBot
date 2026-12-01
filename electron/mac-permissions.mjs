// Accessibility and Screen Recording, the two macOS permissions a Desk needs to use apps on this Mac: where each stands,
// asking for one, and whether the app must restart. Reading the status asks macOS nothing and shows no prompt.

const PANES = Object.freeze(["accessibility", "screen"]);

/**
 * @param {object} deps
 * @param {string} deps.platform
 * @param {{ isTrustedAccessibilityClient(prompt: boolean): boolean, getMediaAccessStatus(kind: "screen"): string }} deps.systemPreferences
 * @param {() => boolean} deps.controlReady computer control is running, which it only does with both permissions
 * @param {() => Promise<unknown>} deps.requestControl starts computer control, which asks macOS for what it lacks
 * @param {(pane: string) => unknown} deps.openSettings
 * @param {(line: string) => void} [deps.log]
 */
export function createMacPermissions({ platform, systemPreferences, controlReady, requestControl, openSettings, log = () => {} }) {
  if (platform !== "darwin") return { status: () => null, request: () => null };
  let screenOpened = false;
  let starting = false;
  let startedWhenGranted = false;

  const granted = () => {
    const accessibility = systemPreferences.isTrustedAccessibilityClient(false) === true;
    const screen = systemPreferences.getMediaAccessStatus("screen") === "granted" || controlReady();
    return { accessibility, screen };
  };

  function startControl() {
    if (starting || controlReady()) return;
    starting = true;
    void Promise.resolve().then(requestControl).catch((error) => log(`computer control: ${error?.message ?? error}`)).finally(() => { starting = false; });
  }

  /** `screen: "restart"`: the person has been to its pane. macOS may keep telling a running app the answer it had at
   * launch, so a restart is what can show a grant. */
  function status() {
    const now = granted();
    // Once, so a driver that cannot start for another reason is not started over and over by the page's polling.
    if (now.accessibility && now.screen && !startedWhenGranted) {
      startedWhenGranted = true;
      startControl();
    }
    return {
      accessibility: now.accessibility ? "on" : "off",
      screen: now.screen ? "on" : screenOpened ? "restart" : "off",
    };
  }

  /** Asks macOS, which is also what lists the app in the pane, then opens the pane. */
  function request(pane) {
    if (!PANES.includes(pane)) return status();
    const now = granted();
    if (pane === "accessibility" && !now.accessibility) systemPreferences.isTrustedAccessibilityClient(true);
    if (pane === "screen" && !now.screen) {
      screenOpened = true;
      startControl();
    }
    openSettings(pane);
    return status();
  }

  return { status, request };
}

/** The page's two channels, answered only to this app's own page. */
export function installMacPermissions(ipcMain, localOnly, deps) {
  const permissions = createMacPermissions(deps);
  ipcMain.handle("perm:computer", localOnly("perm:computer", () => permissions.status()));
  ipcMain.handle("perm:computer-request", localOnly("perm:computer-request", (_event, pane) => permissions.request(pane)));
}
