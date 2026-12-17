/**
 * Tiny in-memory fixed-window rate limiter for unauthenticated endpoints.
 *
 * Per-process by design: this site runs a single Node process per slot, and the
 * goal is to stop one client flooding a public endpoint, not exact accounting.
 * State resets on restart, which is acceptable for that goal.
 */

type Bucket = { count: number; resetAt: number };

const buckets = new Map<string, Bucket>();
const MAX_TRACKED_KEYS = 10_000;

/** Returns true when the request is allowed, false once the limit is exceeded. */
export function allowRequest(key: string, limit: number, windowMs: number, now = Date.now()): boolean {
  const bucket = buckets.get(key);
  if (!bucket || bucket.resetAt <= now) {
    if (buckets.size >= MAX_TRACKED_KEYS) {
      for (const [k, b] of buckets) if (b.resetAt <= now) buckets.delete(k);
      // Still full of live buckets (a wide flood): refuse new keys rather than grow.
      if (buckets.size >= MAX_TRACKED_KEYS) return false;
    }
    buckets.set(key, { count: 1, resetAt: now + windowMs });
    return true;
  }
  bucket.count += 1;
  return bucket.count <= limit;
}

/** Test helper. */
export function resetRateLimits(): void {
  buckets.clear();
}
