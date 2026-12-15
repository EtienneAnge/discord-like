import { z } from "zod";

const configSchema = z.object({
  PORT: z.coerce.number().int().min(1).max(65535).default(3002),
  LOG_LEVEL: z
    .enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"])
    .default("info"),
  DATABASE_URL: z.url({ protocol: /^postgres(ql)?$/ }),
  // Clés publiques du service auth, pour vérifier la signature des tokens (mêmes valeurs que community).
  AUTH_JWKS_URL: z.url().default("http://localhost:3003/auth/.well-known/jwks.json"),
  // Un token n'est accepté que s'il a été émis par auth (iss) et pour notre API (aud).
  JWT_ISSUER: z.string().min(1).default("auth-service"),
  JWT_AUDIENCE: z.string().min(1).default("discord-like-api"),
  // Service community, interrogé pour savoir si un utilisateur est membre d'un channel.
  COMMUNITY_SERVICE_URL: z.url().default("http://localhost:3001"),
  // Optionnel : si défini, les événements des messages sont aussi publiés dans Redis pour
  // le service temps réel. Sans lui, messaging fonctionne, mais sans mise à jour en direct.
  REDIS_URL: z.url({ protocol: /^rediss?$/ }).optional(),
});

export type Config = z.infer<typeof configSchema>;

// Lit et valide la configuration au démarrage : si une variable manque ou est invalide,
// le service refuse de démarrer avec un message clair plutôt que de planter plus tard.
export function loadConfig(env: NodeJS.ProcessEnv = process.env): Config {
  const result = configSchema.safeParse(env);
  if (!result.success) {
    throw new Error(`Invalid messaging configuration:\n${z.prettifyError(result.error)}`);
  }
  return result.data;
}
