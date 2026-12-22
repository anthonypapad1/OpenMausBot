// Every usage event Corso can share and every word it can carry. Main checks each event against these lists, whoever
// reported it, so a name, an address or any other text a person or a server chose can only ever become "other".
export const SHARED_ENGINES = Object.freeze([
  "claude", "codex", "gemini", "cursor", "opencode", "qwen", "hermes", "cline", "custom_acp", "pi", "openai_compat", "grok",
  "grok_api", "kimi", "droid", "antigravity", "minimax", "mistral", "cerebras", "groq", "greenference", "modelgo", "meta", "muse_code",
  "deepseek", "copilot", "command_code", "kiro", "devin", "omp", "mistral_vibe",
]);
const ENGINE_BY_DRIVER = new Map(Object.entries({
  claudeAgent: "claude", codex: "codex", geminiAgent: "gemini", cursorAgent: "cursor", opencodeGo: "opencode",
  qwenAgent: "qwen", hermesAgent: "hermes", clineAgent: "cline", customAcp: "custom_acp", piAgent: "pi",
  "openai-compat": "openai_compat", grokAgent: "grok", grok: "grok_api", kimiAgent: "kimi", droidAgent: "droid",
  antigravityAgent: "antigravity", minimax: "minimax", mistral: "mistral", cerebras: "cerebras", groq: "groq", greenference: "greenference", modelgo: "modelgo",
  meta: "meta", museCode: "muse_code", deepseekAgent: "deepseek", copilotAgent: "copilot", commandCodeAgent: "command_code", kiroAgent: "kiro", devinAgent: "devin", ompAgent: "omp", mistralVibeAgent: "mistral_vibe",
}));
export const SHARED_APPS = Object.freeze([
  "slack", "github", "gmail", "googlecalendar", "googlesheets", "googledocs", "googledrive", "notion", "linear", "sentry",
  "posthog", "discord", "twitter", "reddit", "zapier", "hubspot", "salesforce", "jira", "asana", "trello", "dropbox",
  "airtable", "figma", "stripe",
]);
/** Why an AI could not answer: the words of shared/ai-ranking.ts's AI_TEST_REASONS. */
export const AI_FAILURES = Object.freeze([
  "signed_out", "timeout", "empty", "credits", "usage_limit", "rate_limit", "overloaded", "server", "tool_schema", "tool_count",
  "model_no_route", "refused",
]);
/** How a reply ended when the failure has no kind of its own: the drivers' stop reasons. */
const REPLY_ENDINGS = [
  "exit_before_result", "error", "auth_required", "rpc_error", "quota", "setup_required", "empty_turn", "refusal", "max_tokens", "max_turn_requests",
];
/** Why the app's own server or page did not come up: main's boot outcomes and Electron's render-process-gone reasons. */
const LAUNCH_FAILURES = [
  "timeout", "exited", "foreign-owner", "stuck-child", "load", "slow", "error",
  "abnormal-exit", "crashed", "integrity-failure", "killed", "launch-failed", "oom",
];
const SETUP_STEPS = ["meet", "ai", "here", "away", "access", "about", "voice", "first_job", "done", "chief"];

const oneOf = list => value => (typeof value === "string" && list.includes(value) ? value : "other");
const engine = oneOf(SHARED_ENGINES);
/** The engine of a driver's kind: `grok`, as a driver, is Grok's API. */
export const sharedEngine = driver => ENGINE_BY_DRIVER.get(driver) ?? "other";
const version = value => (typeof value === "string" && /^\d{1,4}\.\d{1,4}\.\d{1,4}(?:-(?:beta|rc|alpha)\.?\d{0,4})?$/.test(value) ? value : "other");
const seconds = value => (Number.isFinite(value) ? Math.min(86_400, Math.max(0, Math.round(value))) : 0);

export const SHARED_EVENTS = Object.freeze({
  install_first_open: {},
  app_open: {},
  app_active_day: {},
  setup_step: { step: oneOf(SETUP_STEPS) },
  setup_done: {},
  ai_connected: { engine, result: oneOf(["ok", "signed_in", "rejected", "unverified", "error", ...AI_FAILURES]) },
  desk_created: { source: oneOf(["blank", "template", "preset"]) },
  message_sent: { engine },
  reply_done: { engine: sharedEngine, result: oneOf(["ok", "failed", "stopped"]), reason: oneOf([...AI_FAILURES, ...REPLY_ENDINGS]), seconds },
  app_connected: { app: oneOf(SHARED_APPS), result: oneOf(["connected", "failed", "expired", "timed_out"]) },
  routine_ran: { result: oneOf(["completed", "failed", "missed"]) },
  update_seen: { to: version },
  update_installed: { from: version },
  server_failed: { reason: oneOf(LAUNCH_FAILURES) },
  page_failed: { reason: oneOf(LAUNCH_FAILURES) },
  cloud_signed_in: {},
});

/** The event with only its own props, each a word from its list; null for a name that is not on the list. */
export function sharedEvent(name, props = {}) {
  if (typeof name !== "string" || !Object.hasOwn(SHARED_EVENTS, name)) return null;
  const given = props && typeof props === "object" ? props : {};
  return {
    name,
    props: Object.fromEntries(Object.entries(SHARED_EVENTS[name]).filter(([key]) => given[key] !== undefined).map(([key, clean]) => [key, clean(given[key])])),
  };
}
