// Today and deals on a paired phone: what the sidecar lets through, and what the harness behind it still decides.
import { afterEach, describe, expect, it } from "vitest";

import { openDealStore, type DealStore } from "../../server/deals/store.ts";
import { requiredScope, serviceAllowed } from "../../server/request-auth.ts";
import { denyReason } from "../src/routes.ts";

const ask = (method: string, path: string, authenticated = true) => denyReason({ method, path, authenticated });

const READS = ["/api/deals", "/api/deals/today", "/api/deals/deal-0a1b2c3d4e5f", "/api/today", "/api/needs-you"];
const WRITES = ["POST", "PUT", "PATCH", "DELETE"];

let store: DealStore | undefined;
afterEach(() => { store?.close(); store = undefined; });

describe("a phone reading Today and deals", () => {
  it("reads each one once it is paired, and none before", () => {
    for (const path of READS) {
      expect(ask("GET", path), path).toBeNull();
      expect(ask("GET", path, false)?.status, path).toBe(401);
    }
  });

  it("changes none of them", () => {
    for (const path of READS) for (const method of WRITES) expect(ask(method, path)?.status, `${method} ${path}`).toBe(404);
  });

  it("opens a deal by the ids the deal store makes", () => {
    store = openDealStore(":memory:");
    for (let n = 0; n < 20; n++) {
      const { id } = store.saveDeal({ address: `${n} Larkspur Ln` });
      expect(ask("GET", `/api/deals/${id}`), id).toBeNull();
    }
  });

  it("matches nothing beside them", () => {
    for (const path of [
      "/api/deals/", "/api/deals/today/", "/api/deals/today/extra", "/api/dealsx",
      "/api/deals/deal-0a1b2c3d4e5f/parties", "/api/deals/deal-0a1b2c3d4e5", "/api/deals/deal-0a1b2c3d4e5f0", "/api/deals/deal-0A1B2C3D4E5F",
      "/api/deals/pty-0a1b2c3d4e5f", "/api/deals/..", "/api/deals/../config", "/api/deals/..%2Fconfig", "/api/deals/deal-0a1b2c3d4e5f%2F..",
      "/api/deals/today\n", "/api/internal/deals/deal_save", "/api/internal/deals/deals_list",
      "/api/today/", "/api/today/extra", "/api/todays", "/api/needs-you/", "/api/needs-you/extra", "/api/inbox",
    ]) expect(ask("GET", path)?.status, path).toBe(404);
  });
});

describe("who the harness lets read them, whatever the phone is paired with", () => {
  it("keeps deals to the admin scope, so a team Member's phone paired with the server is refused", () => {
    for (const path of READS.filter((read) => read.startsWith("/api/deals"))) expect(requiredScope("GET", path), path).toBe("admin");
  });

  it("gives any signed-in person their own Today and asks, and nobody a write", () => {
    for (const path of ["/api/today", "/api/needs-you"]) {
      expect(requiredScope("GET", path), path).toBe("client");
      for (const method of WRITES) expect(requiredScope(method, path), `${method} ${path}`).toBe("admin");
    }
  });

  it("answers no local request without a session on a shared server, a sidecar's there included", () => {
    for (const path of READS) expect(serviceAllowed("GET", path), path).toBe(false);
  });
});
