// The app's side of a send through a service the person added (AgentMail, Vapi, an MCP server of their own). Corso's
// pass-through in front of the service asks here before it hands a send on (server/mcp-send-hold.ts), and the person
// answers on the same card, under the same Sending on your behalf setting, as for a connected app
// (server/outbound-hold.ts). shared/service-sends.ts says which calls ask.
import type { ServerResponse } from "node:http";

import type { HeldRefusal } from "../held-refusal.ts";
import { sendsThroughService } from "../../shared/service-sends.ts";
import { SERVICE_SEND_PATH } from "../mcp-send-hold.ts";
import type { OutboundHold, OutboundHoldBot } from "../outbound-hold.ts";
import { PASS } from "../routes/table.ts";

interface Turn { botId: string; threadId: string; generation: string }

export interface ServiceSendsDeps<Grant extends Turn> {
  /** This app's own address, as the engines on this computer reach it. */
  harnessUrl: string;
  /** The turn's bearer for this route alone. */
  mint(turn: Turn): string;
  bot(id: string): OutboundHoldBot | null | undefined;
  /** The turn runs at Full access. */
  sendsFreely(botId: string, threadId: string): boolean;
  active(turn: Grant): boolean;
  /** Aborts once the pass-through hangs up or the turn ends. */
  signal(turn: Grant, res: ServerResponse): AbortSignal;
  outbound(): Pick<OutboundHold, "hold" | "beforeDispatch">;
}

export interface ServiceSendContext<Grant extends Turn> {
  method: string;
  path: string;
  res: ServerResponse;
  json(res: ServerResponse, status: number, body: unknown): void;
  turn: Grant;
  readBody(): Promise<unknown>;
}

const NAME_MAX = 200;
const named = (value: unknown): value is string => typeof value === "string" && value.trim() !== "" && value.length <= NAME_MAX;

export function createServiceSendsHost<Grant extends Turn>(deps: ServiceSendsDeps<Grant>) {
  async function answer(server: string, name: string, args: unknown, turn: Grant, signal: AbortSignal): Promise<{ ok: true } | ({ ok: false } & HeldRefusal)> {
    const { botId, threadId } = turn;
    const refused = (text: string) => ({ ok: false as const, text });
    const bot = deps.bot(botId);
    if (!bot) return refused("This Desk no longer exists.");
    const tool = `mcp__${server}__${name}`;
    const deletes = !sendsThroughService(name, args ?? {});
    // A service's other changes follow the bot's approval level; only a daily limit promises that deleting asks.
    if (deletes && bot.outbound?.policy !== "limit") return { ok: true };
    const calls = [{ slug: tool, arguments: args ?? {}, service: true as const, ...(deletes ? { deletes: true as const } : {}) }];
    const fullAccess = deps.sendsFreely(botId, threadId);
    const held = await deps.outbound().hold({ bot, threadId, tool, calls, opaque: false, fullAccess, active: () => deps.active(turn), signal });
    if (!held.ok) return held;
    // The person may have taken minutes: the turn and the bot are read again as they are now.
    const fresh = deps.bot(botId);
    if (!fresh || signal.aborted || !deps.active(turn)) return refused("Corso did not send this: this turn has ended.");
    try {
      deps.outbound().beforeDispatch({ bot: fresh, threadId, tool, calls, opaque: false, fullAccess: fullAccess && deps.sendsFreely(botId, threadId), approved: held.approved, counted: held.counted });
    } catch (error) {
      return refused(error instanceof Error ? error.message : String(error));
    }
    return { ok: true };
  }

  return {
    /** What a turn's services are given to ask with. */
    mount: (turn: Turn) => ({ harnessUrl: deps.harnessUrl, token: deps.mint(turn) }),
    async route({ method, path, res, json, turn, readBody }: ServiceSendContext<Grant>): Promise<typeof PASS | void> {
      if (path !== SERVICE_SEND_PATH) return PASS;
      if (method !== "POST") { res.writeHead(405, { allow: "POST" }).end(); return; }
      const signal = deps.signal(turn, res);
      const body = await readBody() as { server?: unknown; tool?: unknown; arguments?: unknown } | null;
      if (!named(body?.server) || !named(body.tool)) return json(res, 400, { error: "Name the service and its tool." });
      json(res, 200, await answer(body.server, body.tool, body.arguments, turn, signal));
    },
  };
}
