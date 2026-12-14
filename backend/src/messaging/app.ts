import express, { type RequestHandler } from "express";
import cors from "cors";
import helmet from "helmet";
import type { Logger } from "pino";
import { problem } from "../auth/problem.js";
import { metricsHandler, observability } from "../observability/http.js";
import { createMetrics, type Metrics } from "../observability/metrics.js";
import { errorHandler, notFoundHandler } from "./errors.js";
import { messageRouter } from "./messages/messages.routes.js";
import type { MessageService } from "./messages/messages.service.js";

export interface AppDependencies {
  logger: Logger;
  // Lève une erreur si la base de données ne répond pas.
  checkDatabase: () => Promise<void>;
  // Middleware partagé du service auth (src/middlewares/verifyJwt.ts) : vérifie le token
  // et place l'identifiant de l'utilisateur dans res.locals.userId, ou répond 401.
  verifyJwt: RequestHandler;
  // Les règles métier des messages (envoi, et plus tard modification et suppression).
  messages: MessageService;
  // Optionnel : les tests reçoivent ainsi un registre de métriques neuf et isolé.
  metrics?: Metrics;
}

// L'application reçoit ses dépendances en paramètre au lieu de les créer elle-même :
// les tests peuvent ainsi lui passer des versions de test (logger muet, fausse base…).
export function createApp({
  logger,
  checkDatabase,
  verifyJwt,
  messages,
  metrics = createMetrics("messaging"),
}: AppDependencies): express.Express {
  const app = express();

  // En premier : identifiant de corrélation, log et compteur pour chaque requête.
  // Toutes les requêtes ont ainsi req.log, même celles qu'un middleware suivant rejette.
  // Ce module commun à tous les services n'écrit aucun en-tête dans les logs (donc aucun token).
  app.use(observability({ logger, metrics }));

  app.use(helmet());
  app.use(cors());
  app.use(express.json());

  // Liveness : le processus tourne. S'il ne répond plus, l'orchestrateur le redémarre.
  app.get("/health", (_req, res) => {
    res.json({ status: "ok" });
  });

  // Readiness : le service peut traiter des requêtes (la base répond).
  // Sinon, le load balancer arrête de lui envoyer du trafic, sans le redémarrer.
  app.get("/ready", async (req, res) => {
    try {
      await checkDatabase();
      res.json({ status: "ready" });
    } catch (error) {
      req.log.warn(error, "database not reachable");
      problem(res, 503, "Database not reachable");
    }
  });

  // Métriques Prometheus, lues depuis le réseau Docker (la gateway ne les expose pas).
  app.get("/metrics", metricsHandler(metrics));

  // Toutes les routes de messages exigent un token valide émis par le service auth.
  // La vérification est locale (clés publiques d'auth) : aucun appel à auth par requête.
  app.use("/channels/:channelId/messages", verifyJwt, messageRouter(messages));

  // Toujours en dernier : d'abord « aucune route trouvée », puis le gestionnaire d'erreurs.
  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
