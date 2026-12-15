import { createServer } from "node:http";
import { createCommunityClient } from "../messaging/membership.js";
import { closeRedis, createRedisClient } from "../messaging/redis.js";
import { createLogger } from "../observability/logger.js";
import { createMetrics } from "../observability/metrics.js";
import { createApp } from "./app.js";
import { createRedisBroker } from "./broker.js";
import { loadConfig } from "./config.js";
import { createHub } from "./hub.js";
import { createRealtimeMetrics } from "./metrics.js";
import { createTokenVerifier } from "./tokens.js";
import { attachWebSocketServer } from "./websocket.js";

const config = loadConfig();
const logger = createLogger("realtime", config.LOG_LEVEL);
const metrics = createMetrics("realtime", { collectProcessMetrics: true });
const realtimeMetrics = createRealtimeMetrics(metrics.registry);

// Connexion Redis dédiée aux abonnements. Elle démarre même si Redis n'est pas encore prêt :
// /ready répond 503 en attendant, et le client se reconnecte tout seul.
const redis = createRedisClient(config.REDIS_URL, logger);
// Chaque événement reçu de Redis est transmis par le hub aux connexions abonnées au channel.
const hub = createHub({
  broker: createRedisBroker(redis, (channelId, json) => hub.deliver(channelId, json)),
  logger,
  metrics: realtimeMetrics,
});

const server = createServer(createApp({ logger, metrics, isRedisReady: () => redis.isReady }));
const websockets = attachWebSocketServer({
  server,
  // Les clés publiques d'auth sont téléchargées une fois puis gardées en cache.
  verifyToken: createTokenVerifier({
    jwksUrl: config.AUTH_JWKS_URL,
    issuer: config.JWT_ISSUER,
    audience: config.JWT_AUDIENCE,
  }),
  // Le même client que messaging : il pose la question au service community.
  membership: createCommunityClient({ baseUrl: config.COMMUNITY_SERVICE_URL }),
  hub,
  logger,
  metrics: realtimeMetrics,
});

server.listen(config.PORT, () => {
  logger.info({ port: config.PORT }, "realtime service listening");
});
server.on("error", (error) => {
  logger.fatal(error, "failed to start");
  process.exit(1);
});

// Arrêt propre : Docker envoie SIGTERM avant d'arrêter le conteneur.
async function shutdown(signal: NodeJS.Signals): Promise<void> {
  logger.info({ signal }, "shutting down");
  // Filet de sécurité : si des connexions ne se ferment pas, on force l'arrêt après 10 s.
  setTimeout(() => process.exit(1), 10_000).unref();
  try {
    // D'abord plus de nouvelles connexions HTTP, puis fermeture des WebSockets, puis Redis.
    const httpClosed = new Promise<void>((resolve, reject) => {
      server.close((error) => (error ? reject(error) : resolve()));
    });
    await websockets.close();
    await httpClosed;
    await closeRedis(redis);
    process.exit(0);
  } catch (error) {
    logger.error(error, "error during shutdown");
    process.exit(1);
  }
}

process.once("SIGTERM", (signal) => void shutdown(signal));
process.once("SIGINT", (signal) => void shutdown(signal));
