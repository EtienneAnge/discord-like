import { z } from "zod";

const schema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3004),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  AUTH_JWKS_URL: z.url().default("http://localhost:3003/auth/.well-known/jwks.json"),
  JWT_ISSUER: z.string().min(1).default("auth-service"),
  JWT_AUDIENCE: z.string().min(1).default("discord-like-api"),
});

export type SocialConfig = z.infer<typeof schema>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env): SocialConfig {
  const result = schema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid social configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
