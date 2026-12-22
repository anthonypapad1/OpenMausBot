export declare function createCloudOffered(options: {
  origin: string;
  saved: { read(): unknown; write(value: { offered: boolean }): void };
  signedIn?: () => boolean;
  fetch?: typeof globalThis.fetch;
  waitMs?: number;
}): { ready(): Promise<void>; offered(): boolean };
