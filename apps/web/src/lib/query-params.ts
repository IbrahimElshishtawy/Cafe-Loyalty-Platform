const UUID_PATTERN =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const DEFAULT_UUID_KEYS = new Set<string>(['cafeId', 'branchId']);
const DEFAULT_POSITIVE_INT_KEYS = new Set<string>([
  'page',
  'limit',
  'recentLimit',
]);

/**
 * Returns true when `value` is a non-empty string matching standard 8-4-4-4-12 UUID syntax.
 */
export function isValidUuid(value: unknown): value is string {
  return typeof value === 'string' && UUID_PATTERN.test(value.trim());
}

/**
 * Normalizes a UUID query parameter, returning `undefined` for empty, nullish,
 * or non-UUID values so invalid UUIDs are never serialized into query strings.
 */
export function normalizeUuidParam(value: unknown): string | undefined {
  if (!isValidUuid(value)) return undefined;
  return value.trim();
}

/**
 * Validates a required UUID path parameter before building an API route.
 */
export function assertValidUuid(
  value: string | null | undefined,
  fieldName = 'id',
): string {
  const normalized = normalizeUuidParam(value);
  if (!normalized) {
    throw new Error(`Invalid ${fieldName}: expected a valid UUID`);
  }
  return normalized;
}

export interface BuildQueryStringOptions {
  /** Keys that must be valid UUIDs when explicitly provided (undefined/null are omitted). */
  uuidKeys?: readonly string[];
  /** Keys that must be positive integers; non-positive / NaN values are omitted. */
  positiveIntKeys?: readonly string[];
}

/**
 * Safely serializes query parameters into a URL query string (`?a=1&b=2` or `""`).
 *
 * Guarantees:
 * - Intentionally omitted values (`undefined`, `null`) are never serialized.
 * - Never serializes empty strings or whitespace-only strings for general string parameters.
 * - Strictly validates explicitly supplied UUID parameters (e.g. `cafeId`, `branchId`):
 *   throws a validation error instead of silently dropping an invalid UUID into an All-Cafes request.
 * - Never serializes `NaN`, `Infinity`, or non-positive integers for pagination limits.
 */
export function buildQueryString(
  params?: Record<string, unknown> | object | null,
  options: BuildQueryStringOptions = {},
): string {
  if (!params) return '';

  const uuidKeys = options.uuidKeys
    ? new Set<string>(options.uuidKeys)
    : DEFAULT_UUID_KEYS;
  const positiveIntKeys = options.positiveIntKeys
    ? new Set<string>(options.positiveIntKeys)
    : DEFAULT_POSITIVE_INT_KEYS;

  const search = new URLSearchParams();

  for (const [key, rawValue] of Object.entries(params as Record<string, unknown>)) {
    if (rawValue === undefined || rawValue === null) continue;

    if (uuidKeys.has(key)) {
      const normalizedUuid = assertValidUuid(
        typeof rawValue === 'string' ? rawValue : null,
        key,
      );
      search.set(key, normalizedUuid);
      continue;
    }

    if (positiveIntKeys.has(key)) {
      if (
        typeof rawValue === 'number' &&
        Number.isInteger(rawValue) &&
        rawValue > 0
      ) {
        search.set(key, String(rawValue));
      }
      continue;
    }

    if (typeof rawValue === 'string') {
      const trimmed = rawValue.trim();
      if (trimmed.length > 0) {
        search.set(key, trimmed);
      }
      continue;
    }

    if (typeof rawValue === 'number') {
      if (Number.isFinite(rawValue)) {
        search.set(key, String(rawValue));
      }
      continue;
    }

    if (typeof rawValue === 'boolean') {
      search.set(key, rawValue ? 'true' : 'false');
    }
  }

  const serialized = search.toString();
  return serialized ? `?${serialized}` : '';
}
