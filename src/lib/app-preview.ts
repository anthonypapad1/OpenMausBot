import { useSyncExternalStore } from "react";

/** The published app shown beside the chat. Renderer-only: nothing about it is stored or sent anywhere. */
export interface AppPreview {
  url: string;
  title: string;
  /** The site asked for a login when last checked, so a frame would only show a sign-in it refuses to draw. */
  loginOnly?: boolean;
}

/** A file from a message shown beside the chat, in the same place: only one of the two is open at a time. */
export interface FilePreview {
  path: string;
  name: string;
  kind: "html" | "markdown";
  message: { threadId: string; messageId: string };
  /** What opened it, which gets the focus back. */
  opener?: HTMLElement | null;
}

type Beside = { app: AppPreview } | { file: FilePreview };

let current: Beside | null = null;
const listeners = new Set<() => void>();

function set(next: Beside | null): void {
  if (next === current) return;
  current = next;
  for (const listener of listeners) listener();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
const app = () => (current && "app" in current ? current.app : null);
const file = () => (current && "file" in current ? current.file : null);

export const openAppPreview = (preview: AppPreview): void => set({ app: { ...preview } });
export const openFilePreview = (preview: FilePreview): void => set({ file: preview });
export const closeAppPreview = (): void => { if (app()) set(null); };
export const closeFilePreview = (): void => { if (file()) set(null); };

export const useAppPreview = (): AppPreview | null => useSyncExternalStore(subscribe, app, () => null);
export const useFilePreview = (): FilePreview | null => useSyncExternalStore(subscribe, file, () => null);
