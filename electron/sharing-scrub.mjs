// A crash as Corso may share it. Security: an error's own words can quote anything (a client's name, a line of an email,
// a file), and no pattern finds every name, so nothing is removed from a message: only words on this fixed list are kept,
// and the frames say where in Corso's own code it happened.
const WORDS = new Set(`
a abnormal aborted abort access active address after agent all allocation allowed already an and app arguments argument array
assertion assignment async at attempt available await bad be been before being big body boolean browser buffer but by bytes
call callback called can cannot cancelled canceled channel character child circular class clone closed code column complete
component connect connected connection constant constructor context control convert corrupt could crashed created
data database date declaration defined delete denied depth descriptor destroyed did directory disconnected disk do does
document duplicate during dynamic element empty encoding end engine ended error evaluating event exceeded exception
exec existing exists exit exited expected export extensible failed failure fetch fetching field file finished first for
format found frame from full function get given gone had handler has have header heap hook hooks host id if illegal
import imported in index infinite initialization initialized input instance instead integer integrity interrupted into
invalid invocation invoke is iterable iterator its json key killed large last launch layout length less limit line
load loaded loading lock locked long loop lost main maximum may memory message method missing mode module more
most much must native negative network new no node non not nothing null number object objects of on oom only open operation
option options or out outside overflow own packet page parameter parse parsed parsing path pending permission pipe
port position possibly present previous private process promise properties property protocol prototype provided proxy quota
range react read reached reader reading reason received recursion refused regular rejected rejection release remote
render rendered rendering replace request requested required reset resolve resource response result return returned root
running same schema script second secure send sent server service session set setting should signal size socket
space stack start started state status still stopped storage stream string style such suspended symbol syntax system
table target than that the then there this thread threw time timed timeout times to token too transaction tree tried
true false try type types unable unavailable uncaught undefined unexpected unhandled unknown unmounted unsupported
update updated updating upload url use used valid value values variable version view waiting was were when while window
with within without worker write writing wrong xml you zero
`.trim().split(/\s+/));
/** Written with a capital inside a sentence by JavaScript, Node, Chromium or React. */
const CAPITALISED = new Set([
  "JSON", "DOM", "HTTP", "HTTPS", "URL", "API", "IPC", "GPU", "ID", "UTF", "ESM", "CSS", "HTML", "SQL", "SQLite", "Node", "React", "Electron",
  "Promise", "Object", "Array", "Map", "Set", "WeakMap", "Symbol", "BigInt", "Window", "Document", "Element", "NaN", "Infinity", "Unexpected",
]);
const SYSTEM_CODE = /^(?:E[A-Z]{3,14}|ERR_[A-Z_]{3,60})$/;
const NUMBER_AFTER = new Set(["status", "code", "http", "exited"]);

const ERROR_TYPES = new Set([
  "Error", "AggregateError", "EvalError", "RangeError", "ReferenceError", "SyntaxError", "TypeError", "URIError", "SystemError",
  "AssertionError", "InternalError", "DOMException", "AbortError", "TimeoutError", "NetworkError", "NotFoundError", "NotAllowedError",
  "NotReadableError", "NotSupportedError", "InvalidStateError", "InvalidCharacterError", "InvalidAccessError", "SecurityError",
  "QuotaExceededError", "DataError", "DataCloneError", "ConstraintError", "VersionError", "UnknownError", "OperationError",
  "ChunkLoadError", "ProcessGone", "ServerExit",
]);

const MAX_MESSAGE = 300;
const MAX_FRAMES = 20;

export function scrubType(type) {
  return typeof type === "string" && ERROR_TYPES.has(type) ? type : "Error";
}

/** The words of an error's message that Corso's list knows, with "…" for each run of anything else. */
export function scrubMessage(message) {
  if (typeof message !== "string") return "";
  const kept = [];
  let before = "";
  for (const raw of message.slice(0, 2_000).split(/\s+/).filter(Boolean)) {
    const word = raw.replace(/^[("'`[{<]+|[)"'`\]}>.,;:!?]+$/g, "");
    const quoted = /^["'`]|["'`][.,;:!?)]*$/.test(raw);
    const lower = word.toLowerCase();
    const known = !quoted && (SYSTEM_CODE.test(word) || CAPITALISED.has(word)
      || (WORDS.has(lower) && (word === lower || (!kept.length && !before)))
      || (/^\d{1,3}$/.test(word) && NUMBER_AFTER.has(before)));
    if (known) kept.push(word);
    else if (kept.at(-1) !== "…") kept.push("…");
    before = lower;
  }
  return kept.join(" ").slice(0, MAX_MESSAGE);
}

// The parts of a path that are Corso's own shipped files: the packaged app, its server and its page's bundles.
const OWN_FILE = /(?:(?:^|\/)app\.asar\/((?:electron|node_modules)\/[\w@./-]{1,120}\.[cm]?js)|(?:^|\/)Resources\/(server\/[\w@./-]{1,120}\.[cm]?js)|https?:\/\/(?:127\.0\.0\.1|localhost)(?::\d{1,5})?\/(assets\/[\w.-]{1,80}\.js)|(node:(?:internal\/)?[\w/]{1,60}))(?::(\d{1,7}))?(?::(\d{1,7}))?$/;
const FUNCTION = /^(?:async |new )?[A-Za-z_$][\w$]{0,60}(?:\.(?:<anonymous>|[A-Za-z_$][\w$]{0,60})){0,3}$/;

/** One stack line as "function file:line:column" for Corso's own files, "outside" for any other, null for no frame. */
function scrubFrame(line) {
  const text = line.trim();
  if (!text.startsWith("at ")) return null;
  const parts = /^at (?:(.*?) (?:\[as [^\]]*\] )?\()?([^()]*)\)?$/.exec(text);
  const place = parts?.[2] ?? "";
  const own = OWN_FILE.exec(place.replaceAll("\\", "/").replace(/[?#][^:]*/, ""));
  if (!own || own[0].includes("..")) return "outside";
  const file = own[1] ?? own[2] ?? own[3] ?? own[4];
  const where = [file, own[5], own[6]].filter(Boolean).join(":");
  const name = parts?.[1];
  return name && FUNCTION.test(name) ? `${name} ${where}` : where;
}

export function scrubFrames(stack) {
  if (typeof stack !== "string") return [];
  const frames = [];
  for (const line of stack.slice(0, 40_000).split("\n")) {
    const frame = scrubFrame(line);
    if (frame && !(frame === "outside" && frames.at(-1) === "outside")) frames.push(frame);
    if (frames.length === MAX_FRAMES) break;
  }
  return frames;
}

/** `where`: the part of the app it happened in. Never throws: an error can carry a getter that does. */
export function scrubCrash({ where, type, message, stack } = {}) {
  return {
    where: where === "main" || where === "server" ? where : "window",
    type: scrubType(type),
    message: scrubMessage(message),
    frames: scrubFrames(stack),
  };
}

export function crashFrom(error) {
  try {
    if (error instanceof Error || (error && typeof error === "object" && "stack" in error)) {
      return { type: String(error.name ?? "Error"), message: String(error.message ?? ""), stack: String(error.stack ?? "") };
    }
    return { type: "Error", message: typeof error === "string" ? error : "", stack: "" };
  } catch {
    return { type: "Error", message: "", stack: "" };
  }
}
