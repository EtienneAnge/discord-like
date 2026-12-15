import { Counter, Gauge, type Registry } from "prom-client";

// Métriques propres au temps réel, ajoutées au registre du service (à côté des métriques HTTP).
// Aucun label : pas d'identifiant d'utilisateur ni de channel, donc un nombre de séries fixe.
export function createRealtimeMetrics(registry: Registry) {
  return {
    connections: new Gauge({
      name: "realtime_connections",
      help: "Open WebSocket connections",
      registers: [registry],
    }),
    subscribedChannels: new Gauge({
      name: "realtime_subscribed_channels",
      help: "Channels with at least one subscriber on this instance (= Redis subscriptions)",
      registers: [registry],
    }),
    eventsDelivered: new Counter({
      name: "realtime_events_delivered_total",
      help: "Message events sent to WebSocket clients",
      registers: [registry],
    }),
  };
}

export type RealtimeMetrics = ReturnType<typeof createRealtimeMetrics>;
