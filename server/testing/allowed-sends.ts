import type { EmailHostDeps } from "../email/host.ts";

/** What an Email host needs to send, with a person who says yes to every send at once. */
export const allowedSends: Pick<EmailHostDeps, "outbound" | "sendsFreely"> = {
  outbound: () => ({ hold: async () => ({ ok: true, approved: true }), beforeDispatch: () => {} }),
  sendsFreely: () => false,
};
/** A bot's own fields as the Email host reads them. */
export const mailBot = { id: "b1", name: "Ada", color: "blue", notifications: true } as const;
