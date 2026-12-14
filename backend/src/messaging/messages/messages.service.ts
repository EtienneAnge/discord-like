import { HttpError } from "../errors.js";
import type { MessageEvents } from "../events.js";
import type { MembershipChecker } from "../membership.js";
import type { Message, MessageRepository } from "./messages.repository.js";

export interface SendMessageInput {
  channelId: string;
  // Toujours l'utilisateur du token, jamais une valeur envoyée dans le corps de la requête.
  authorId: string;
  content: string;
  // Le token de l'utilisateur, transmis tel quel au service community.
  accessToken: string;
}

// Les routes dépendent de cette interface : leurs tests peuvent fournir n'importe quelle version.
export interface MessageService {
  send(input: SendMessageInput): Promise<Message>;
}

export interface MessageServiceDependencies {
  repository: MessageRepository;
  membership: MembershipChecker;
  events: MessageEvents;
}

// Les règles métier de la messagerie. Le service ne connaît ni Express ni SQL :
// les routes lisent la requête HTTP, le repository parle à PostgreSQL.
export function createMessageService({
  repository,
  membership,
  events,
}: MessageServiceDependencies): MessageService {
  return {
    async send({ channelId, authorId, content, accessToken }) {
      // 404 et non 403 : community répond la même chose pour un channel inexistant et pour
      // un channel dont on n'est pas membre. On ne révèle donc pas qu'un channel privé existe,
      // comme le fait déjà community (GET /channels/:id).
      if (!(await membership.isChannelMember(channelId, accessToken))) {
        throw new HttpError(404, "Channel not found");
      }

      const message = await repository.create({ channelId, authorId, content });
      // Publié seulement une fois le message enregistré : un événement n'annonce jamais
      // un message qui n'existe pas en base.
      events.publish({ type: "message.created", message });
      return message;
    },
  };
}
