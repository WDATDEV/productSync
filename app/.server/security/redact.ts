/**
 * Scrubs secrets and personal data from anything that is logged or stored as
 * a job message: API keys, 4over signatures, Authorization headers, Shopify
 * tokens, JWTs, passwords and email addresses.
 *
 * Two layers:
 *   1. pattern rules (key=value pairs, auth headers, token formats, emails);
 *   2. exact values — every configured secret (from .env and from the encrypted
 *      dashboard settings) is registered here and replaced wherever it appears,
 *      even inside an unexpected message or a stack trace.
 */

const MASK = "[REDACTED]";

/** Names whose value is always secret (query strings, JSON, headers, key=value text). */
const SENSITIVE_NAME =
  "api[_-]?key|apikey|signature|sig|hmac|token|access[_-]?token|refresh[_-]?token|id[_-]?token|session[_-]?token|" +
  "password|passwd|pwd|secret|client[_-]?secret|private[_-]?key|public[_-]?key|authorization|cookie|set-cookie|" +
  "x-shopify-access-token|encryption[_-]?key";

const SENSITIVE_KEY = new RegExp(`^(?:${SENSITIVE_NAME}|.*(?:_key|_secret|_password|_token))$`, "i");

const RULES: [RegExp, string | ((...m: string[]) => string)][] = [
  // ?apikey=…&signature=…  /  "password": "…"  /  token: …  /  SECRET=…
  [new RegExp(`([?&;]|\\b)(${SENSITIVE_NAME})(["']?\\s*[:=]\\s*["']?)(?:Bearer\\s+|Basic\\s+|API\\s+)?[^\\s"'&,;}]+`, "gi"), `$1$2$3${MASK}`],
  // FOUROVER_PRIVATE_KEY=…, SHOPIFY_API_SECRET=… (env-style names)
  [/\b([A-Z][A-Z0-9_]*(?:_KEY|_SECRET|_PASSWORD|_TOKEN))(\s*[:=]\s*["']?)[^\s"',;}]+/g, `$1$2${MASK}`],
  [/\b(Bearer|Basic)\s+[A-Za-z0-9._~+/=-]{8,}/g, `$1 ${MASK}`],
  [/\bshp(?:at|ss|ca|pa|ua|rt)_[A-Za-z0-9]{16,}\b/g, MASK],
  [/\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}/g, MASK],
  [/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, MASK],
  // Emails: keep the first character and the domain for debugging (j***@example.com).
  [/\b([A-Za-z0-9])[A-Za-z0-9._%+-]*@([A-Za-z0-9.-]+\.[A-Za-z]{2,})\b/g, (_m, first, domain) => `${first}***@${domain}`],
];

const knownSecrets = new Set<string>();

/** Remember a secret value so it is masked anywhere it appears. Short values are ignored (too many false hits). */
export function registerSecret(value: string | null | undefined) {
  const v = value?.trim();
  if (v && v.length >= 8) knownSecrets.add(v);
}

const ENV_SECRET_NAMES = [
  "SHOPIFY_API_SECRET",
  "SETTINGS_ENCRYPTION_KEY",
  "FOUROVER_PUBLIC_KEY",
  "FOUROVER_PRIVATE_KEY",
  "SANMAR_SFTP_PASSWORD",
  "SHOPIFY_ADMIN_ACCESS_TOKEN",
  "DATABASE_URL",
];

export function registerEnvSecrets(env: NodeJS.ProcessEnv = process.env) {
  for (const name of ENV_SECRET_NAMES) registerSecret(env[name]);
}

export function redactText(text: string): string {
  let out = text;
  for (const secret of knownSecrets) {
    if (out.includes(secret)) out = out.split(secret).join(MASK);
  }
  for (const [pattern, replacement] of RULES) {
    out = out.replace(pattern, replacement as string);
  }
  return out;
}

function redactObject(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === "string") return redactText(value);
  if (value === null || typeof value !== "object") return value;
  if (seen.has(value)) return "[Circular]";
  if (depth > 6) return "[Object]";
  seen.add(value);
  if (value instanceof Error) return redactError(value, depth, seen);
  if (value instanceof Headers) {
    return Object.fromEntries([...value.entries()].map(([k, v]) => [k, SENSITIVE_KEY.test(k) ? MASK : redactText(v)]));
  }
  if (value instanceof URL) return redactText(value.toString());
  if (Array.isArray(value)) return value.slice(0, 100).map((v) => redactObject(v, depth + 1, seen));
  const out: Record<string, unknown> = {};
  for (const [key, v] of Object.entries(value)) {
    out[key] = SENSITIVE_KEY.test(key) && v != null && v !== "" ? MASK : redactObject(v, depth + 1, seen);
  }
  return out;
}

function redactError(error: Error, depth: number, seen: WeakSet<object>): Error {
  const copy = new Error(redactText(error.message));
  copy.name = error.name;
  copy.stack = error.stack ? redactText(error.stack) : undefined;
  const cause = (error as { cause?: unknown }).cause;
  if (cause !== undefined) (copy as { cause?: unknown }).cause = redactObject(cause, depth + 1, seen);
  return copy;
}

/** Redact any log argument: strings, Errors (message, stack, cause chain), objects, Headers, URLs. */
export function redact<T>(value: T): T {
  return redactObject(value, 0, new WeakSet()) as T;
}

/** For messages shown in the dashboard (job errors, job logs). */
export function redactMessage(error: unknown): string {
  return redactText(error instanceof Error ? error.message : String(error));
}

const PATCHED = Symbol.for("productsync.consoleRedaction");

/**
 * Route every console.* call (ours, the Shopify library's, Prisma's) through
 * redact(), so secrets can't reach stdout/stderr or a log shipper.
 */
export function installConsoleRedaction() {
  const target = console as Console & { [PATCHED]?: boolean };
  if (target[PATCHED]) return;
  target[PATCHED] = true;
  for (const method of ["log", "info", "warn", "error", "debug", "trace"] as const) {
    const original = console[method].bind(console);
    console[method] = (...args: unknown[]) => {
      let safe: unknown[];
      try {
        safe = args.map((a) => redact(a));
      } catch {
        safe = ["[log line dropped: could not redact]"];
      }
      original(...safe);
    };
  }
}
