// Stands in for the app where a pass-through asks about a send (server/host/service-sends-host.ts): it keeps each question
// until the test answers it.
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

import { SERVICE_SEND_PATH, type SendsMount } from "../mcp-send-hold.ts";

export interface AskedSend {
  body: { server: string; tool: string; arguments: Record<string, unknown> };
  token: string | undefined;
  /** Settles once whoever asked stopped waiting. */
  hungUp: Promise<void>;
  answer(body: unknown, status?: number): void;
}

export async function startFakeSendApproval() {
  const asks: AskedSend[] = [];
  const waiting: Array<(ask: AskedSend) => void> = [];
  let asked = 0;
  const server = createServer((req, res) => {
    let text = "";
    req.setEncoding("utf8");
    req.on("data", (chunk: string) => { text += chunk; });
    req.on("end", () => {
      if (req.method !== "POST" || req.url !== SERVICE_SEND_PATH) return res.writeHead(404).end();
      asked += 1;
      const ask: AskedSend = {
        body: JSON.parse(text), token: req.headers.authorization,
        hungUp: new Promise((resolve) => { res.once("close", () => { if (!res.writableFinished) resolve(); }); }),
        answer: (body, status = 200) => { res.writeHead(status, { "content-type": "application/json" }).end(typeof body === "string" ? body : JSON.stringify(body)); },
      };
      const next = waiting.shift();
      if (next) next(ask);
      else asks.push(ask);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const harnessUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  return {
    mount: (name: string, callMs?: number): SendsMount => ({ server: name, harnessUrl, token: "sends-fixture-token", ...(callMs === undefined ? {} : { callMs }) }),
    /** How many sends were asked about so far. */
    count: () => asked,
    next: (): Promise<AskedSend> => {
      const ready = asks.shift();
      return ready ? Promise.resolve(ready) : new Promise((resolve, reject) => {
        const timer = setTimeout(() => reject(new Error("nobody asked about a send")), 10_000);
        waiting.push((ask) => { clearTimeout(timer); resolve(ask); });
      });
    },
    close: () => new Promise<void>((resolve) => { server.closeAllConnections(); server.close(() => resolve()); }),
  };
}

export type FakeSendApproval = Awaited<ReturnType<typeof startFakeSendApproval>>;
