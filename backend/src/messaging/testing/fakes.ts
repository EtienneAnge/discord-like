import type { MessageEvent, MessageEvents } from "../events.js";
import type { MembershipChecker } from "../membership.js";
import type { Message, MessageRepository } from "../messages/messages.repository.js";

// Versions en mémoire des dépendances du service, réservées aux tests (dossier exclu du build).
// Elles respectent les mêmes interfaces que les vraies, ce qui permet de tester les règles
// métier et les routes sans PostgreSQL ni service community.

// Identifiants croissants, comme les UUIDv7 générés par PostgreSQL : trier par identifiant
// revient à trier par ordre d'envoi, ce dont l'historique paginé a besoin.
// Le compteur est partagé par tous les repositories en mémoire : jamais deux fois le même identifiant.
let sequence = 0;
const nextId = () => `00000000-0000-7000-8000-${(++sequence).toString(16).padStart(12, "0")}`;

// Même comportement que le vrai repository (testé, lui, sur un vrai PostgreSQL),
// y compris : un message supprimé n'est plus jamais trouvé.
export function createInMemoryMessageRepository() {
  const messages = new Map<string, Message & { deleted: boolean }>();

  const visible = (id: string) => {
    const message = messages.get(id);
    if (!message || message.deleted) return null;
    const { deleted: _deleted, ...rest } = message;
    return rest;
  };

  const repository: MessageRepository = {
    async create({ channelId, authorId, content }) {
      const id = nextId();
      messages.set(id, { id, channelId, authorId, content, createdAt: new Date(), editedAt: null, deleted: false });
      return visible(id)!;
    },
    async findById(id) {
      return visible(id);
    },
    async updateContent(id, content) {
      const message = messages.get(id);
      if (!message || message.deleted) return null;
      Object.assign(message, { content, editedAt: new Date() });
      return visible(id);
    },
    async softDelete(id) {
      const message = messages.get(id);
      if (!message || message.deleted) return false;
      message.deleted = true;
      return true;
    },
    async listByChannel(channelId, { before, limit }) {
      return [...messages.keys()]
        .map(visible)
        .filter((m): m is Message => m !== null && m.channelId === channelId && (before === undefined || m.id < before))
        .sort((a, b) => (a.id < b.id ? 1 : -1))
        .slice(0, limit);
    },
  };

  // all() permet aux tests de vérifier ce qui a (ou n'a pas) été enregistré.
  return { ...repository, all: () => [...messages.keys()].map(visible).filter((m) => m !== null) };
}

// memberOf : les channels dont l'utilisateur est membre. error : simule une panne de community.
// calls garde chaque appel, pour vérifier quel token a été transmis (ou qu'il n'y a eu aucun appel).
export function createFakeMembership({ memberOf = [], error }: { memberOf?: string[]; error?: Error } = {}) {
  const calls: { channelId: string; accessToken: string }[] = [];

  const membership: MembershipChecker = {
    async isChannelMember(channelId, accessToken) {
      calls.push({ channelId, accessToken });
      if (error) throw error;
      return memberOf.includes(channelId);
    },
  };

  return { ...membership, calls };
}

// Garde les événements publiés au lieu de les écrire dans les logs.
export function createEventRecorder() {
  const published: MessageEvent[] = [];
  const events: MessageEvents = {
    publish(event) {
      published.push(event);
    },
  };
  return { ...events, published };
}
