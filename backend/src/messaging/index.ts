import { createVerifyJwt } from "../middlewares/verifyJwt.js";
import { createLogger } from "../observability/logger.js";
import { createMetrics } from "../observability/metrics.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { createPool } from "./db.js";
import { createLogMessageEvents, createRedisMessageEvents } from "./events.js";
import { createCommunityClient } from "./membership.js";
import { createMessageRepository } from "./messages/messages.repository.js";
import { createMessageService } from "./messages/messages.service.js";
import { closeRedis, createRedisClient } from "./redis.js";

const config = loadConfig();
const logger = createLogger("messaging", config.LOG_LEVEL);
const pool = createPool(config.DATABASE_URL, logger);
// Redis seulement s'il est configuré : sans lui, les événements vont uniquement dans les logs.
const redis = config.REDIS_URL ? createRedisClient(config.REDIS_URL, logger) : undefined;

const app = createApp({
  logger,
  metrics: createMetrics("messaging", { collectProcessMetrics: true }),
  checkDatabase: async () => {
    await pool.query("SELECT 1");
  },
  // Les clés publiques d'auth sont téléchargées une fois puis gardées en cache par le middleware.
  verifyJwt: createVerifyJwt({
    jwksUrl: config.AUTH_JWKS_URL,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  }),
  messages: createMessageService({
    repository: createMessageRepository(pool),
    membership: createCommunityClient({ baseUrl: config.COMMUNITY_SERVICE_URL }),
    events: redis ? createRedisMessageEvents(redis, logger) : createLogMessageEvents(logger),
  }),
});

const server = app.listen(config.PORT, (error) => {
  if (error) {
    logger.fatal(error, "failed to start");
    process.exit(1);
  }
  logger.info({ port: config.PORT }, "messaging service listening");
});

// Arrêt propre : Docker envoie SIGTERM avant d'arrêter le conteneur.
// On n'accepte plus de nouvelles connexions, on laisse finir les requêtes en cours,
// puis on ferme les connexions à la base.
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info({ signal }, "shutting down");
  // Filet de sécurité : si des requêtes ne se terminent pas, on force l'arrêt après 10 s.
  setTimeout(() => process.exit(1), 10_000).unref();
  try {
    await new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await pool.end();
    if (redis) await closeRedis(redis);
    process.exit(0);
  } catch (error) {
    logger.error(error, "error during shutdown");
    process.exit(1);
  }
}

process.on("SIGTERM", (signal) => void shutdown(signal));
process.on("SIGINT", (signal) => void shutdown(signal));
