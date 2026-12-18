// A small in-memory rate limit for the check API: at most LIMIT requests per WINDOW_MS per caller.
// Each server instance keeps its own count, so this slows down casual flooding but is not a hard cap.
// For real traffic, put a firewall rule (for example AWS WAF) in front of the app.

export const LIMIT = 30;
export const WINDOW_MS = 60_000;
const MAX_TRACKED = 5_000;

const hits = new Map<string, { count: number; start: number }>();

export function checkRateLimit(key: string, now: number = Date.now()): { ok: boolean; retryAfterSec: number } {
  const entry = hits.get(key);
  if (!entry || now - entry.start >= WINDOW_MS) {
    if (hits.size >= MAX_TRACKED) hits.clear();
    hits.set(key, { count: 1, start: now });
    return { ok: true, retryAfterSec: 0 };
  }
  entry.count += 1;
  if (entry.count > LIMIT) {
    return { ok: false, retryAfterSec: Math.ceil((entry.start + WINDOW_MS - now) / 1000) };
  }
  return { ok: true, retryAfterSec: 0 };
}

/** The caller's address as the hosting proxy reports it. */
export function callerKey(req: Request): string {
  const fwd = req.headers.get("x-forwarded-for");
  return (fwd?.split(",")[0].trim() || req.headers.get("x-real-ip") || "unknown").slice(0, 64);
}

/** For tests only. */
export function resetRateLimit() {
  hits.clear();
}
