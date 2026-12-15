import type { Logger } from "pino";
import type { RealtimeMetrics } from "./metrics.js";

// Ce dont le hub a besoin pour recevoir les événements d'un channel : Redis en production,
// une version en mémoire dans les tests. Les événements reçus arrivent dans hub.deliver().
export interface ChannelBroker {
  // Se résout quand l'abonnement est actif : tout événement publié ensuite sera reçu.
  subscribe(channelId: string): Promise<void>;
  unsubscribe(channelId: string): Promise<void>;
}

// Un destinataire des événements : une connexion WebSocket, vue par le hub.
export interface Subscriber {
  send(json: string): void;
}

export interface Hub {
  // Ajoute le destinataire au channel. Se résout quand l'abonnement à Redis est actif ;
  // échoue si Redis ne répond pas (le destinataire n'est alors pas ajouté).
  add(channelId: string, subscriber: Subscriber): Promise<void>;
  remove(channelId: string, subscriber: Subscriber): void;
  // Transmet un événement (déjà en JSON) à tous les destinataires du channel, et renvoie leur nombre.
  deliver(channelId: string, json: string): number;
}

// Le hub sait quelles connexions écoutent quel channel. Il ne s'abonne à Redis qu'une fois
// par channel, quel que soit le nombre de connexions : 100 personnes dans le même channel
// = 1 seul abonnement Redis, et chaque événement est reçu une fois puis copié 100 fois.
export function createHub({
  broker,
  logger,
  metrics,
}: {
  broker: ChannelBroker;
  logger: Logger;
  metrics: RealtimeMetrics;
}): Hub {
  // `ready` est l'abonnement Redis en cours ou terminé : une deuxième connexion qui arrive
  // pendant qu'il est en cours l'attend au lieu d'en lancer un second.
  const channels = new Map<string, { subscribers: Set<Subscriber>; ready: Promise<void> }>();

  function forget(channelId: string, entry: { subscribers: Set<Subscriber> }) {
    // On vérifie que c'est toujours la même entrée : le channel a pu être recréé entre-temps.
    if (entry.subscribers.size > 0 || channels.get(channelId) !== entry) return false;
    channels.delete(channelId);
    metrics.subscribedChannels.set(channels.size);
    return true;
  }

  return {
    async add(channelId, subscriber) {
      let entry = channels.get(channelId);
      if (!entry) {
        entry = { subscribers: new Set(), ready: broker.subscribe(channelId) };
        channels.set(channelId, entry);
        metrics.subscribedChannels.set(channels.size);
      }
      entry.subscribers.add(subscriber);
      try {
        await entry.ready;
      } catch (error) {
        entry.subscribers.delete(subscriber);
        forget(channelId, entry);
        throw error;
      }
    },

    remove(channelId, subscriber) {
      const entry = channels.get(channelId);
      if (!entry || !entry.subscribers.delete(subscriber)) return;
      // Plus personne sur ce channel ici : on arrête de recevoir ses événements.
      if (forget(channelId, entry)) {
        // Si Redis est en panne, le désabonnement échoue et Redis continuera d'envoyer ce channel :
        // deliver() ne trouvera personne à qui le transmettre, ce qui est sans danger.
        broker.unsubscribe(channelId).catch((error: unknown) => {
          logger.warn({ err: error, channelId }, "redis unsubscribe failed");
        });
      }
    },

    deliver(channelId, json) {
      const entry = channels.get(channelId);
      if (!entry) return 0;
      for (const subscriber of entry.subscribers) subscriber.send(json);
      metrics.eventsDelivered.inc(entry.subscribers.size);
      return entry.subscribers.size;
    },
  };
}
