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

export interface EditMessageInput {
  channelId: string;
  messageId: string;
  // L'utilisateur du token : seul l'auteur du message a le droit de le modifier.
  userId: string;
  content: string;
  accessToken: string;
}

export interface DeleteMessageInput {
  channelId: string;
  messageId: string;
  // L'utilisateur du token : seul l'auteur du message a le droit de le supprimer.
  userId: string;
  accessToken: string;
}

export interface HistoryInput {
  channelId: string;
  accessToken: string;
  // Identifiant du dernier message déjà reçu ; absent pour la première page (les plus récents).
  before?: string | undefined;
  limit: number;
}

// Une page d'historique, du message le plus récent au plus ancien.
export interface HistoryPage {
  messages: Message[];
  // À renvoyer dans `before` pour obtenir la page suivante ; null quand il n'y a plus rien avant.
  nextCursor: string | null;
}

// Les routes dépendent de cette interface : leurs tests peuvent fournir n'importe quelle version.
export interface MessageService {
  send(input: SendMessageInput): Promise<Message>;
  edit(input: EditMessageInput): Promise<Message>;
  delete(input: DeleteMessageInput): Promise<void>;
  history(input: HistoryInput): Promise<HistoryPage>;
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
  // Première vérification de chaque action : seul un membre du channel peut y toucher.
  // 404 et non 403 : community répond la même chose pour un channel inexistant et pour
  // un channel dont on n'est pas membre. On ne révèle donc pas qu'un channel privé existe,
  // comme le fait déjà community (GET /channels/:id).
  async function assertChannelMember(channelId: string, accessToken: string): Promise<void> {
    if (!(await membership.isChannelMember(channelId, accessToken))) {
      throw new HttpError(404, "Channel not found");
    }
  }

  // Le message visé, à condition qu'il existe, ne soit pas supprimé et soit bien dans le channel de l'URL.
  // Ce dernier point est essentiel : l'appartenance n'est vérifiée que pour le channel de l'URL.
  // Sans lui, un ancien membre passerait par un channel où il est encore pour atteindre un message
  // d'un channel qu'il a quitté.
  async function findInChannel(messageId: string, channelId: string): Promise<Message> {
    const message = await repository.findById(messageId);
    if (!message || message.channelId !== channelId) throw new HttpError(404, "Message not found");
    return message;
  }

  return {
    async send({ channelId, authorId, content, accessToken }) {
      await assertChannelMember(channelId, accessToken);

      const message = await repository.create({ channelId, authorId, content });
      // Publié seulement une fois le message enregistré : un événement n'annonce jamais
      // un message qui n'existe pas en base.
      events.publish({ type: "message.created", message });
      return message;
    },

    async edit({ channelId, messageId, userId, content, accessToken }) {
      // L'appartenance est vérifiée avant même de chercher le message : un non-membre ne peut pas
      // savoir si un identifiant de message existe (il reçoit toujours la même 404).
      await assertChannelMember(channelId, accessToken);
      const message = await findInChannel(messageId, channelId);

      // 403 ici : l'utilisateur est membre du channel et voit donc déjà ce message, il n'y a rien à cacher.
      if (message.authorId !== userId) {
        throw new HttpError(403, "Only the author can edit this message");
      }

      // null si le message a été supprimé entre la lecture ci-dessus et cette modification
      // (deux requêtes arrivées en même temps) : même réponse que s'il n'avait jamais existé.
      const updated = await repository.updateContent(messageId, content);
      if (!updated) throw new HttpError(404, "Message not found");

      events.publish({ type: "message.updated", message: updated });
      return updated;
    },

    // Mêmes vérifications, dans le même ordre et pour les mêmes raisons que pour edit.
    async delete({ channelId, messageId, userId, accessToken }) {
      await assertChannelMember(channelId, accessToken);
      const message = await findInChannel(messageId, channelId);

      if (message.authorId !== userId) {
        throw new HttpError(403, "Only the author can delete this message");
      }

      // Suppression « douce » : le message reste en base avec une date de suppression,
      // mais plus aucune route ne le renvoie. false s'il vient d'être supprimé par une autre requête.
      if (!(await repository.softDelete(messageId))) throw new HttpError(404, "Message not found");

      events.publish({ type: "message.deleted", message: { id: message.id, channelId: message.channelId } });
    },

    async history({ channelId, accessToken, before, limit }) {
      await assertChannelMember(channelId, accessToken);

      // On demande un message de plus que nécessaire : s'il revient, c'est qu'il reste des messages
      // plus anciens. On ne le renvoie pas, il sera le premier de la page suivante.
      // Ça évite au frontend un dernier appel qui reviendrait vide.
      const rows = await repository.listByChannel(channelId, { before, limit: limit + 1 });
      const messages = rows.slice(0, limit);
      const hasMore = rows.length > limit;

      // Le curseur est l'identifiant du plus ancien message de la page : la page suivante commence juste avant.
      return { messages, nextCursor: hasMore ? messages.at(-1)!.id : null };
    },
  };
}
