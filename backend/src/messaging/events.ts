import type { Logger } from "pino";
import type { Message } from "./messages/messages.repository.js";

// Ce qui s'est passé sur un message, annoncé au reste du système une fois enregistré en base.
export type MessageEvent =
  // Le message tel qu'il est maintenant (après modification pour message.updated).
  | { type: "message.created" | "message.updated"; message: Message }
  // Seulement les identifiants : le contenu d'un message supprimé ne doit plus circuler nulle part.
  // Ils suffisent au frontend pour retirer le message de l'écran.
  | { type: "message.deleted"; message: Pick<Message, "id" | "channelId"> };

// Le service publie ses événements sans savoir qui les reçoit : dans les logs seulement
// (createLogMessageEvents), ou aussi dans Redis pour le service temps réel (createRedisMessageEvents).
export interface MessageEvents {
  publish(event: MessageEvent): void;
}

export function createLogMessageEvents(logger: Logger): MessageEvents {
  return {
    publish({ type, message }) {
      // Jamais le contenu du message : les logs ne doivent pas contenir les conversations
      // des utilisateurs. Les identifiants suffisent pour suivre ce qui s'est passé.
      logger.info({ event: type, messageId: message.id, channelId: message.channelId }, "message event");
    },
  };
}

// Ce dont createRedisMessageEvents a besoin : le vrai client Redis, ou une version de test.
export interface RedisPublisher {
  publish(channel: string, message: string): Promise<unknown>;
}

// Canal Redis d'un channel de discussion. Le service realtime s'abonne seulement aux canaux
// des channels que ses clients affichent : il ne reçoit que les événements qui les concernent.
export const redisChannel = (channelId: string) => `channel:${channelId}`;

// Publie chaque événement dans Redis (au format JSON de l'API REST), en plus des logs.
// Redis ne sert qu'à prévenir les clients connectés : la base reste la source de vérité.
// Une publication ratée ne doit donc jamais faire échouer la requête de l'utilisateur,
// dont le message est déjà enregistré : on la journalise, et le frontend rattrapera
// en rechargeant la dernière page à sa prochaine connexion.
export function createRedisMessageEvents(redis: RedisPublisher, logger: Logger): MessageEvents {
  const logEvents = createLogMessageEvents(logger);

  return {
    publish(event) {
      logEvents.publish(event);
      const { id: messageId, channelId } = event.message;

      // Promise.resolve().then(...) : une erreur levée directement par le client devient elle aussi
      // un rejet, rattrapé par le .catch. Rien ne remonte jusqu'au service ni jusqu'à la requête.
      Promise.resolve()
        .then(() => redis.publish(redisChannel(channelId), JSON.stringify(event)))
        .catch((error: unknown) => {
          logger.error({ err: error, event: event.type, messageId, channelId }, "message event not sent to redis");
        });
    },
  };
}
