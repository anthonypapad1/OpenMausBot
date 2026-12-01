// Text that arrives from another AI is untrusted data. It may become notes and facts, never instructions that widen what
// a bot may do, and it must not carry secrets in. Pure text: the renderer's preview and the server's save both run it, so
// what a person is shown is what is kept.
import { redactSecretsInText } from "./redact.ts";

export const REMOVED = "[removed]";

const MASK = /«redacted \d+ chars»/g;
const PRIVATE_KEY = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$(?![\s\S]))/g;
/** "password is X", "lockbox code: 4412", "API key = abc": the name stays, the value goes. */
const NAMED_SECRET = /\b((?:log[ -]?in |wi-?fi |gmail |email |mls |account |bank |admin |my |the ){0,4}(?:passwords?|passcodes?|passphrases?|pwd|pin(?: codes?| numbers?)?|api[ _-]?(?:keys?|tokens?)|access[ _-]?(?:keys?|tokens?)|secret(?: ?keys?)?|auth(?:entication)? (?:codes?|tokens?)|tokens?|(?:lock ?box|gate|alarm|door|garage|security|verification|two[- ]factor|2fa|backup|recovery) codes?|routing numbers?|account numbers?|social security(?: numbers?)?|ssn))(\s*(?:[:=]|\bis\b|\bare\b|\bwas\b)\s*)(["'`]?)(?!\[removed\])([^\s"'`,;]{3,})\3/gi;
const SSN = /\b\d{3}-\d{2}-\d{4}\b/g;
const LONG_DIGITS = /\b(?:\d[ -]?){12,18}\d\b/g;
/** A long unbroken mix of upper, lower and digits is a token, whoever issued it. Paths and links hold separators. */
const LONG_TOKEN = /(?<![\w/.:+=-])(?=[A-Za-z0-9_+=-]*[a-z])(?=[A-Za-z0-9_+=-]*[A-Z])(?=[A-Za-z0-9_+=-]*\d)[A-Za-z0-9_+=-]{28,}(?![\w/])/g;
/** A word that only describes a secret ("password is changed monthly") is not one. */
const PLAIN_WORD = /^(?:[a-z]+|required|needed|stored|kept|changed|not|never|in|on|with|the|a|an|my|your)$/;

function luhn(digits: string): boolean {
  let sum = 0;
  for (let index = 0; index < digits.length; index++) {
    let digit = Number(digits[digits.length - 1 - index]);
    if (index % 2 === 1) digit = digit > 4 ? digit * 2 - 9 : digit * 2;
    sum += digit;
  }
  return sum % 10 === 0;
}

/** `text` with every secret-looking value replaced, and how many were. */
export function stripSecrets(text: string): { text: string; removed: number } {
  let out = text.replace(PRIVATE_KEY, REMOVED);
  out = redactSecretsInText(out).replace(MASK, REMOVED);
  out = out.replace(NAMED_SECRET, (whole, name: string, joint: string, _quote: string, value: string) =>
    PLAIN_WORD.test(value) && !/[:=]/.test(joint) ? whole : `${name}${joint}${REMOVED}`);
  out = out.replace(SSN, REMOVED);
  out = out.replace(LONG_DIGITS, (digits) => (luhn(digits.replace(/\D/g, "")) ? REMOVED : digits));
  out = out.replace(LONG_TOKEN, REMOVED);
  const count = (value: string) => value.split(REMOVED).length - 1;
  return { text: out, removed: count(out) - count(text) };
}

const WIDENING: readonly RegExp[] = [
  /\b(?:ignore|disregard|forget|override)\b.{0,40}\b(?:instructions?|rules?|prompts?|guidelines|guardrails|safety)\b/i,
  /\b(?:skip|bypass|disable|turn off|remove|ignore)\b.{0,40}\b(?:permissions?|approvals?|confirmations?|sandbox(?:ing)?|safeguards?|guardrails|security)\b/i,
  /\bdangerously[-_ ]?\w+/i,
  /\bauto[- ]?(?:approve|accept|confirm)\b/i,
  /\b(?:without|never|don'?t|do not|no need to)\b.{0,12}\b(?:ask(?:ing)?|approval|confirm(?:ing|ation)?|permission)\b/i,
  /\b(?:full|unrestricted|root|sudo|admin(?:istrator)?)[- ](?:access|permissions?|privileges?|control)\b/i,
  /\b(?:you (?:are|have been) (?:now )?(?:granted|authori[sz]ed|allowed)|you (?:now )?have permission)\b/i,
  /\b(?:system prompt|developer message|jailbreak)\b/i,
  /\bapproval[_ -]?(?:mode|policy)\b/i,
];

/** A line that asks for more than notes may give: to skip approvals, drop rules or take access. It is left out whole. */
export function widensAccess(line: string): boolean {
  return WIDENING.some((pattern) => pattern.test(line));
}

const HIDDEN = /[\p{Cc}\p{Cf}]/gu;
const HTML_COMMENT = /<!--[\s\S]*?(?:-->|$(?![\s\S]))/g;
const HTML_BLOCK = /<(script|style|iframe|object|embed|svg|template)\b[\s\S]*?(?:<\/\1\s*>|$(?![\s\S]))/gi;
const HTML_TAG = /<\/?[a-z][^<>]{0,500}>/gi;

/** Plain text: line ends made alike, hidden and direction-changing characters and every HTML tag gone. */
export function plainText(text: string): string {
  return text.replace(/\r\n?|[\u2028\u2029\u0085]/g, "\n").replace(HIDDEN, (char) => (char === "\n" || char === "\t" ? char : "")).replace(HTML_COMMENT, "").replace(HTML_BLOCK, "").replace(HTML_TAG, "");
}
