import { pino } from "pino";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";

const config = loadConfig();
const logger = pino({ level: config.LOG_LEVEL }).child({ service: "messaging" });
const app = createApp({ logger });

const server = app.listen(config.PORT, (error) => {
  if (error) {
    logger.fatal(error, "failed to start");
    process.exit(1);
  }
  logger.info({ port: config.PORT }, "messaging service listening");
});

// Arrêt propre : Docker envoie SIGTERM avant d'arrêter le conteneur.
// On n'accepte plus de nouvelles connexions et on laisse finir les requêtes en cours.
function shutdown(signal: NodeJS.Signals): void {
  logger.info({ signal }, "shutting down");
  server.close((error) => {
    if (error) {
      logger.error(error, "error during shutdown");
      process.exit(1);
    }
    process.exit(0);
  });
  // Filet de sécurité : si des requêtes ne se terminent pas, on force l'arrêt après 10 s.
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.on("SIGTERM", shutdown);
process.on("SIGINT", shutdown);
