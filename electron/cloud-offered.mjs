import { parsePublicOffer } from "./cloud-home.mjs";

/** The same for everyone, and it says nothing of who asks: no cookie, no id, no version. */
async function askService(origin, fetcher) {
  const response = await fetcher(`${origin}/api/public/config`, { headers: { accept: "application/json" }, credentials: "omit", cache: "no-store",
    redirect: "error", signal: AbortSignal.timeout(10_000) });
  if (response.status === 404) return false;
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return parsePublicOffer(await response.json()) !== null;
}

/**
 * Whether this app offers Corso Cloud: yes once the service sells a plan, so a released app turns it on by itself.
 * Asked once at each start. The app waits at most `waitMs` for the answer, else it goes by the last one, which is no on
 * a new install. An outage keeps the last answer; only the service's own 404, or no plan on sale, turns it off, and never
 * for a customer: an app that is `signedIn` always shows its Cloud. The first `offered()` settles it for this launch, so
 * its windows and menus never disagree.
 */
export function createCloudOffered({ origin, saved, signedIn = () => false, fetch: fetcher = globalThis.fetch, waitMs = 2_000 }) {
  let last = false, settled = null, ready = null;
  try { last = saved.read()?.offered === true; } catch {}
  return {
    ready: () => ready ??= Promise.race([
      askService(origin, fetcher).then(next => {
        last = next;
        saved.write({ offered: next });
      }).catch(() => {}),
      new Promise(resolve => { setTimeout(resolve, waitMs).unref?.(); }),
    ]),
    offered: () => settled ??= last || signedIn(),
  };
}
