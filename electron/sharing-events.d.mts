export declare const SHARED_ENGINES: readonly string[];
export declare const SHARED_APPS: readonly string[];
export declare const AI_FAILURES: readonly string[];
export declare const SHARED_EVENTS: Readonly<Record<string, Readonly<Record<string, (value: unknown) => string | number>>>>;
export declare function sharedEvent(name: unknown, props?: unknown): { name: string; props: Record<string, string | number> } | null;
export declare function sharedEngine(value: unknown): string;
