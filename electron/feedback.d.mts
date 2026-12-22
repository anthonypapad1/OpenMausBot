export interface FeedbackAbout { version: string; os: string; arch: string }
export interface FeedbackWritten {
  message: string;
  /** Only one the person typed, or chose with a button. */
  email?: string;
  /** The finished PNG or JPEG: what was covered is already black in it. */
  image?: Uint8Array;
}
/** `no_answer`: Corso wasn't reached, or didn't confirm in time. `test_copy`: a development build, which never sends. */
export type FeedbackOutcome = "sent" | "refused" | "too_big" | "too_often" | "unavailable" | "no_answer" | "test_copy";
/** This computer's page, and My Cloud's own page once it is the person's home. */
export interface FeedbackBridge {
  /** What goes with the words: shown to the person before they send. */
  about(): Promise<FeedbackAbout>;
  /** This page as it looks now, as a PNG. Nothing else on the screen is in it, and nothing is sent. */
  picture(): Promise<Uint8Array>;
  /** One request, for the person's own press of Send. */
  send(written: FeedbackWritten): Promise<FeedbackOutcome>;
}
export const LIMITS: Readonly<{ message: number; email: number; image: number }>;
export function feedbackRequest(written: FeedbackWritten, app: FeedbackAbout): { message: string; email?: string; app: FeedbackAbout; image?: string } | null;
