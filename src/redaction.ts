import { DEFAULT_LOWER_SENSITIVE_KEYS, DEFAULT_SENSITIVE_KEYS, isSensitiveKey as privacySensitiveKey } from "./privacy-keys.js";
import { sanitizeTelemetry } from "./privacy-telemetry.js";
import { errorField, safeErrorStack } from "./safe-error-fields.js";

const DEFAULT_REDACT_FIELDS = [
  ...DEFAULT_SENSITIVE_KEYS
];

export const DEFAULT_HEADER_ALLOWLIST = [
  "user-agent",
  "content-type",
  "accept",
  "x-request-id",
  "x-correlation-id",
  "x-debugbundle-trace-id",
  "traceparent"
];

export interface SanitizeOptions {
  redactFields?: string[];
  redactExactFields?: string[];
  maxDepth?: number;
  maxStringLength?: number;
  maxArrayLength?: number;
  maxObjectKeys?: number;
}

export function defaultRedactFields(): string[] {
  return [...DEFAULT_REDACT_FIELDS];
}

export function sanitizeValue(value: unknown, options: SanitizeOptions = {}): unknown {
  try {
    const normalized = normalizeOptions(options);
    const visited = new WeakSet<object>();
    const prepared = sanitize(value, normalized, 0, visited, undefined);
    const extraFields = customAdditionalKeys(options.redactFields);
    const protectedValue = sanitizeTelemetry(prepared, {
      additionalKeys: extraFields,
      exactKeys: options.redactExactFields ?? []
    });
    return protectedValue.ok ? protectedValue.value : "[REDACTED]";
  } catch {
    return "[REDACTED]";
  }
}

export function sanitizeHeaders(
  headers: Record<string, string> | undefined,
  allowlist: string[] = DEFAULT_HEADER_ALLOWLIST,
  options: SanitizeOptions = {}
): Record<string, string> {
  if (!headers) {
    return {};
  }
  const allowed = new Set(allowlist.map((header) => header.toLowerCase()));
  const sanitized: Record<string, string> = {};
  for (const [key, value] of Object.entries(headers)) {
    const normalizedKey = key.toLowerCase();
    if (allowed.has(normalizedKey)) {
      sanitized[normalizedKey] = String(sanitizeValue(value, options));
    }
  }
  return sanitized;
}

function normalizeOptions(options: SanitizeOptions): Required<SanitizeOptions> {
  return {
    redactFields: [...DEFAULT_REDACT_FIELDS, ...(options.redactFields ?? [])],
    redactExactFields: [...(options.redactExactFields ?? [])],
    maxDepth: options.maxDepth ?? 8,
    maxStringLength: options.maxStringLength ?? 2048,
    maxArrayLength: options.maxArrayLength ?? 50,
    maxObjectKeys: options.maxObjectKeys ?? 50
  };
}

function sanitize(
  value: unknown,
  options: Required<SanitizeOptions>,
  depth: number,
  visited: WeakSet<object>,
  key: string | undefined
): unknown {
  if (key && isSensitiveKey(key, options.redactFields, options.redactExactFields)) {
    return "[REDACTED]";
  }
  if (value === null || value === undefined) {
    return value ?? null;
  }
  if (typeof value === "string") {
    return truncate(value, options.maxStringLength, options.redactFields, options.redactExactFields);
  }
  if (typeof value === "number" || typeof value === "boolean") {
    return value;
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (typeof value === "function" || typeof value === "symbol") {
    return `[${typeof value}]`;
  }
  if (depth >= options.maxDepth) {
    return "[Truncated: depth]";
  }
  if (typeof value === "object") {
    if (visited.has(value)) {
      return "[Circular]";
    }
    visited.add(value);
    if (value instanceof Error) return sanitizeError(value, options, depth, visited);
    if (Array.isArray(value)) {
      return value
        .slice(0, options.maxArrayLength)
        .map((entry) => sanitize(entry, options, depth + 1, visited, undefined));
    }
    const output: Record<string, unknown> = {};
    for (const [entryKey, entryValue] of Object.entries(value).slice(0, options.maxObjectKeys)) {
      output[entryKey] = sanitize(entryValue, options, depth + 1, visited, entryKey);
    }
    return output;
  }
  return String(value);
}

function sanitizeError(
  error: Error,
  options: Required<SanitizeOptions>,
  depth: number,
  visited: WeakSet<object>
): Record<string, unknown> {
  const name = errorField(error, "name"), message = errorField(error, "message");
  const stack = safeErrorStack(error), cause = Object.getOwnPropertyDescriptor(error, "cause");
  return {
    name: truncate(typeof name === "string" && name ? name : "Error", options.maxStringLength, options.redactFields, options.redactExactFields),
    message: truncate(typeof message === "string" ? message : "", options.maxStringLength, options.redactFields, options.redactExactFields),
    stack: typeof stack === "string" ? truncate(stack, options.maxStringLength * 4, options.redactFields, options.redactExactFields) : null,
    cause: cause && "value" in cause ? sanitize(cause.value, options, depth + 1, visited, "cause") : null
  };
}

function customAdditionalKeys(fields: readonly string[] | undefined): string[] {
  if (!fields || fields.length === 0) return [];
  return fields.filter((field) => !DEFAULT_LOWER_SENSITIVE_KEYS.has(field));
}

function truncate(value: string, maxLength: number, fields: string[], exactFields: string[] = []): string {
  if (value.length > 16 * 1024) return "[REDACTED]";
  const safe = sanitizeTelemetry(value, { additionalKeys: customAdditionalKeys(fields), exactKeys: exactFields });
  if (!safe.ok || typeof safe.value !== "string") return "[REDACTED]";
  if (safe.value.length <= maxLength) return safe.value;
  return `${safe.value.slice(0, maxLength)}...[Truncated]`;
}

function isSensitiveKey(key: string, sensitiveFields: string[], exactFields: string[] = []): boolean {
  return privacySensitiveKey(key, [...DEFAULT_SENSITIVE_KEYS, ...sensitiveFields], exactFields);
}
