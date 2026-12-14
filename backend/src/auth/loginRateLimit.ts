import type { Config } from "./config.js";

export function createLoginRateLimit(config: Config) {
  const windowMs = config.LOGIN_RATE_WINDOW_SECONDS * 1000;
  const windows = new Map<string, { count: number; resetAt: number }>();

  setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of windows) if (entry.resetAt <= now) windows.delete(key);
  }, windowMs).unref();

  return function retryAfter(key: string): number {
    const now = Date.now();
    let entry = windows.get(key);
    if (!entry || entry.resetAt <= now) {
      entry = { count: 0, resetAt: now + windowMs };
      windows.set(key, entry);
    }
    entry.count += 1;
    return entry.count > config.LOGIN_RATE_LIMIT ? Math.ceil((entry.resetAt - now) / 1000) : 0;
  };
}

export type LoginRateLimit = ReturnType<typeof createLoginRateLimit>;
