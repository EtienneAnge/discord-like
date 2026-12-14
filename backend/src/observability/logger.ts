import { pino, type DestinationStream, type Logger, type LevelWithSilent } from "pino";

// Never written to the logs, wherever they appear in a log object (one level deep is enough
// for the objects we log: req, res, err, and the fields passed to req.log.*).
// Personal data (email, IP, user agent) and secrets (passwords, tokens, cookies).
const SENSITIVE_KEYS = [
  "password",
  "passwordHash",
  "email",
  "token",
  "accessToken",
  "access_token",
  "refreshToken",
  "refresh_token",
  "code_verifier",
  "client_secret",
  "authorization",
  "cookie",
  "set-cookie",
];

export const REDACT_PATHS = [
  ...SENSITIVE_KEYS.map((key) => `["${key}"]`),
  ...SENSITIVE_KEYS.map((key) => `*["${key}"]`),
];

// Errors are reduced to what helps debugging. Driver errors carry extra fields that can hold
// user data: PostgreSQL's `detail` reads "Key (email)=(alice@example.com) already exists".
export function serializeError(error: unknown) {
  if (!(error instanceof Error)) return { message: String(error) };
  const code = (error as { code?: unknown }).code;
  return {
    type: error.name,
    message: error.message,
    ...(typeof code === "string" ? { code } : {}),
    stack: error.stack,
  };
}

// destination: stdout by default (collected by Docker); tests pass their own stream.
export function createLogger(
  service: string,
  level: LevelWithSilent,
  destination: DestinationStream = pino.destination(1),
): Logger {
  return pino(
    {
      level,
      base: { service },
      // "level":"warn" instead of "level":40: readable by people and log tools alike
      formatters: { level: (label) => ({ level: label }) },
      timestamp: pino.stdTimeFunctions.isoTime,
      redact: { paths: REDACT_PATHS, censor: "[REDACTED]" },
      serializers: { err: serializeError },
    },
    destination,
  );
}
