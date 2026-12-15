import type { Logger } from "pino";
import { createClient } from "redis";

// Client Redis partagé : messaging s'en sert pour publier les événements des messages,
// realtime pour s'y abonner. Il démarre même quand Redis est absent : messaging continue de
// répondre, et realtime signale le problème par /ready en attendant la reconnexion.
export function createRedisClient(url: string, logger: Logger) {
  const client = createClient({
    url,
    // Redis injoignable : une publication est refusée tout de suite au lieu d'attendre la reconnexion
    // en mémoire. Sinon, une longue panne de Redis ferait grossir la mémoire de messaging.
    disableOfflineQueue: true,
    socket: {
      connectTimeout: 2000,
      // Nouvel essai de connexion de plus en plus espacé, jamais plus de 5 s.
      reconnectStrategy: (retries) => Math.min(retries * 500, 5000),
    },
  });

  // Sans cet écouteur, une coupure de Redis ferait planter tout le processus Node.
  client.on("error", (error) => logger.warn({ err: error }, "redis connection error"));

  // On n'attend pas la connexion : messaging démarre même si Redis n'est pas encore prêt,
  // et le client continue d'essayer en arrière-plan.
  client.connect().catch((error: unknown) => logger.warn({ err: error }, "redis client stopped"));

  return client;
}

export type RedisClient = ReturnType<typeof createRedisClient>;

// Arrêt propre : close() attend la fin des publications en cours, et arrête aussi les tentatives
// de reconnexion quand Redis est injoignable. Sur un client déjà fermé, close() lèverait une erreur :
// isOpen permet d'appeler closeRedis deux fois sans risque.
export async function closeRedis(client: RedisClient): Promise<void> {
  if (client.isOpen) await client.close();
}
