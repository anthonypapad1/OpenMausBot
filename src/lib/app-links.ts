export const APP_NAME = "Corso";
export const APP_REPOSITORY = "https://github.com/runcorso/corso";
/** The public website, for the people who use Corso. The repository's docs are for the people who build it. */
export const SITE_URL = "https://runcorso.ai";
export const DOCS_URL = `${SITE_URL}/docs`;
/** The website decides which page answers this address (corso/next.config.ts in its repo), so installed copies keep
 * opening the right one when help moves. */
export const HELP_CENTER_URL = `${SITE_URL}/support`;
export const APPROVAL_LEVELS_URL = `${SITE_URL}/docs/approvals`;
/** Where feedback goes by hand: in a browser, on a server's page, and when sending it from the app didn't work. */
export const FEEDBACK_URL = HELP_CENTER_URL;
export const RELEASES_URL = `${SITE_URL}/changelog`;
export const PRICING_URL = `${SITE_URL}/cloud`;
export const TEAM_PLANS_URL = `${PRICING_URL}#plans`;
export const CLOUD_PLAN_URL = `${SITE_URL}/account`;
/** The website's page for a team: people, seats and roles are managed there, never in the app. `invite` opens its
 * invite box (Owner and Admins); `seats` its seats (the Owner, whose card pays). */
export const TEAM_PEOPLE_PAGES = { invite: "?do=invite", seats: "?do=seats" } as const;
/** `cloudPage`: the account pages of the website this team's Cloud came from (`<admin origin>/account`), sent by the server. */
export function teamPeoplePage(team: { id: string; cloudPage?: string } | null | undefined, open: keyof typeof TEAM_PEOPLE_PAGES = "invite"): string | null {
  return team?.cloudPage ? `${team.cloudPage}/team/${encodeURIComponent(team.id)}${TEAM_PEOPLE_PAGES[open]}` : null;
}
/** Where the website starts paying for a plan, after its own sign-in. */
export const planCheckoutUrl = (team: boolean, site = SITE_URL) => `${site}/account/start?plan=${team ? "team" : "cloud"}&from=app`;
export function withSource(url: string, source: string): string {
  const target = new URL(url);
  target.searchParams.set("src", source);
  return target.href;
}
export const LICENSE_URL = `${APP_REPOSITORY}/blob/main/LICENSE`;

export function appVersion(): string {
  return typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
}

export function desktopAppVersion(): string {
  return (typeof window !== "undefined" && window.ogb?.app?.version) || appVersion();
}

const PLATFORM_NAMES: Record<string, string> = {
  darwin: "macOS",
  win32: "Windows",
  linux: "Linux",
};

export function platformLabel(platform?: string): string | null {
  return (platform && PLATFORM_NAMES[platform]) ?? null;
}

export async function openExternalLink(url: string): Promise<void> {
  if (window.ogb?.openExternal) {
    await window.ogb.openExternal(url);
    return;
  }
  window.open(url, "_blank", "noopener,noreferrer");
}

/** A browser hands a mailto: link to its own mail app; the desktop app's window may not navigate to one, so main opens it. */
export async function openEmailDraft(url: string): Promise<void> {
  if (window.ogb) return openExternalLink(url);
  window.location.href = url;
}
