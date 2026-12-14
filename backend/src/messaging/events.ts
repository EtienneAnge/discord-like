import type { Logger } from "pino";
import type { Message } from "./messages/messages.repository.js";

// Ce qui s'est passé sur un message, annoncé au reste du système une fois enregistré en base.
// L'événement contient le message tel qu'il est maintenant (après modification pour message.updated).
// L'étape suivante ajoutera message.deleted.
export type MessageEvent = { type: "message.created" | "message.updated"; message: Message };

// Le service publie ses événements sans savoir qui les reçoit.
// Aujourd'hui ils ne vont que dans les logs ; le futur service temps réel (WebSocket)
// se branchera ici en fournissant une autre implémentation, sans toucher au service.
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
