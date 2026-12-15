import { z } from "zod";

const configSchema = z.object({
  // 3004 est déjà pris par le service social.
  PORT: z.coerce.number().int().min(1).max(65535).default(3005),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  // Obligatoire ici (contrairement à messaging) : sans Redis, realtime ne reçoit aucun événement.
  REDIS_URL: z.url({ protocol: /^rediss?$/ }),
  // Mêmes valeurs que messaging et community : un token n'est accepté que s'il a été émis
  // par auth (iss) et pour notre API (aud), et signé avec une des clés publiques d'auth.
  AUTH_JWKS_URL: z.url().default("http://localhost:3003/auth/.well-known/jwks.json"),
  JWT_ISSUER: z.string().min(1).default("auth-service"),
  JWT_AUDIENCE: z.string().min(1).default("discord-like-api"),
  // Service community, interrogé pour savoir si un utilisateur est membre d'un channel.
  COMMUNITY_SERVICE_URL: z.url().default("http://localhost:3001"),
});

export type Config = z.infer<typeof configSchema>;

// Lit et valide la configuration au démarrage : si une variable manque ou est invalide,
// le service refuse de démarrer avec un message clair plutôt que de planter plus tard.
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid realtime configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
