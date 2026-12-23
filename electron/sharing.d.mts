export interface SharingState {
  /** False in a development build, which keeps the choices but records and sends nothing. */
  sends: boolean;
  /** The person has answered the notice; nothing is recorded or sent before. */
  noticed: boolean;
  /** "Help improve Corso": the choice, or what it starts as where this computer is. */
  usage: boolean;
  /** "Session summaries". */
  notes: boolean;
  /** The one question about session summaries is due. */
  askNotes: boolean;
  /** Corso has not confirmed yet that its copy is deleted. */
  deleting: boolean;
}
export interface SharedEntry {
  id: string;
  kind: "usage" | "crash" | "note";
  at: number;
  /** The request's body, byte for byte. */
  body: string;
  /** Corso confirmed it. */
  arrived: boolean;
}
export type SharingAction = "usage" | "notes" | "notesAsked" | "keepOptOut" | "deleteAll";
/** This computer's own page only. */
export interface SharingBridge {
  state(): Promise<SharingState>;
  shared(): Promise<SharedEntry[]>;
  act(action: SharingAction, value?: boolean): Promise<SharingState>;
  /** An event or an error of the page; main decides what, if anything, may be shared of it. */
  report(kind: "event" | "crash", report: Record<string, unknown>): void;
  onChange(listener: (state: SharingState) => void): () => void;
}
