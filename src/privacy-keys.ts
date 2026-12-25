export const DEFAULT_SENSITIVE_KEYS = [
  "password", "secret", "token", "api_key", "apikey", "access_token", "refresh_token",
  "private_key", "reference_key", "authorization", "bearer", "cookie", "session_id", "passwd",
  "passphrase", "pwd", "credential", "credentials", "basic_auth", "jwt", "csrf", "xsrf",
  "signing_key", "encryption_key", "master_key", "ssh_key", "pem", "keystore", "keychain",
  "recovery_code", "backup_code", "ssn", "credit_card", "card_number", "cvv", "cvc", "pin",
  "expiry", "phone", "telephone", "otp", "verification_code", "iban", "routing_number",
  "account_number", "bank_account", "passport", "drivers_license", "connection_string",
  "database_url", "dsn", "redis_url", "mongo_uri", "client_secret", "x_api_key", "_debug_probe"
] as const;

export const DEFAULT_LOWER_SENSITIVE_KEYS: ReadonlySet<string> = new Set(DEFAULT_SENSITIVE_KEYS);

function canonicalizeSensitiveKey(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, "");
}

function splitKeyIntoSegments(key: string): string[] {
  return key
    .trim()
    .replace(/([A-Z]+)([A-Z][a-z])/g, "$1_$2")
    .replace(/([a-z0-9])([A-Z])/g, "$1_$2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((segment) => segment.length > 0);
}

export function isSensitiveKey(
  key: string,
  sensitiveKeys: readonly string[],
  exactKeys: readonly string[] = []
): boolean {
  return createSensitiveKeyMatcher(sensitiveKeys, exactKeys)(key);
}

/** Operation-owned lookup: bounded caller policy never enters a global cache. */
export function createSensitiveKeyMatcher(
  sensitiveKeys: readonly string[],
  exactKeys: readonly string[] = []
): (key: string) => boolean {
  const exact = new Set([
    ...sensitiveKeys.map((entry) => entry.trim().toLowerCase()),
    ...exactKeys.map((entry) => entry.trim().toLowerCase())
  ]);
  const canonicalSensitiveKeys = new Set(sensitiveKeys.map(canonicalizeSensitiveKey));
  return key => matchesSensitiveKey(key, exact, canonicalSensitiveKeys);
}

function matchesSensitiveKey(key: string, exact: ReadonlySet<string>, canonicalSensitiveKeys: ReadonlySet<string>): boolean {
  const normalized = key.trim().toLowerCase();
  if (exact.has(normalized)) {
    return true;
  }

  const segments = splitKeyIntoSegments(key);
  for (let start = 0; start < segments.length; start += 1) {
    let combined = "";
    for (let end = start; end < segments.length; end += 1) {
      combined += segments[end];
      if (canonicalSensitiveKeys.has(combined)) {
        return true;
      }
    }
  }
  return false;
}
