import { Counter } from "prom-client";
import { createMetrics, type Metrics } from "../observability/metrics.js";

export interface AuthMetrics extends Metrics {
  // A spike of invalid_credentials or rate_limited: someone is guessing passwords.
  loginAttempts: Counter<"method" | "outcome">;
  registrations: Counter<"outcome">;
  // "reused" means a stolen refresh token was replayed: it should stay at 0.
  tokenRefreshes: Counter<"outcome">;
}

export function createAuthMetrics(options?: { collectProcessMetrics?: boolean }): AuthMetrics {
  const base = createMetrics("auth", options);
  const registers = [base.registry];

  return {
    ...base,
    loginAttempts: new Counter({
      name: "auth_login_attempts_total",
      help: "Login attempts, by method (password, google) and outcome",
      labelNames: ["method", "outcome"] as const,
      registers,
    }),
    registrations: new Counter({
      name: "auth_registrations_total",
      help: "Account creations with email and password, by outcome",
      labelNames: ["outcome"] as const,
      registers,
    }),
    tokenRefreshes: new Counter({
      name: "auth_token_refreshes_total",
      help: "Access token refreshes, by outcome (success, invalid, reused)",
      labelNames: ["outcome"] as const,
      registers,
    }),
  };
}
