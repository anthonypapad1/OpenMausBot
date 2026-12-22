// What a bot gets for a send or a change that Corso held and did not let go (server/outbound-hold.ts).

/** `settled`: the person said no, or was not there to say anything, so asking again only puts the same card up. */
export interface HeldRefusal {
  text: string;
  settled?: true;
}

const SETTLED_META = "corso/settled";

/** The tool result for it. `_meta` tells Corso's own chat engine that the call is settled, so it never sends the bot back
 * to run it again (server/drivers/openai-chat.ts); a service that set it too would only stop that. The engines that run
 * as programs read the text alone. */
export const heldRefusalResult = ({ text, settled }: HeldRefusal) => ({
  content: [{ type: "text" as const, text }],
  isError: true as const,
  ...(settled ? { _meta: { [SETTLED_META]: true } } : {}),
});

export function isSettledRefusal(result: Record<string, unknown>): boolean {
  const meta = result._meta;
  return result.isError === true && meta !== null && typeof meta === "object" && (meta as Record<string, unknown>)[SETTLED_META] === true;
}
