import { redisChannel } from "../messaging/events.js";
import type { RedisClient } from "../messaging/redis.js";
import type { ChannelBroker } from "./hub.js";

const prefix = redisChannel("");

// Abonnement aux canaux Redis sur lesquels messaging publie (`channel:<id>`, voir messaging/events.ts).
//
// Le client doit être dédié : une connexion Redis abonnée ne peut plus rien faire d'autre.
// Si Redis coupe ou redémarre, node-redis se reconnecte et se réabonne tout seul aux mêmes canaux.
export function createRedisBroker(client: RedisClient, onEvent: (channelId: string, json: string) => void): ChannelBroker {
  // Une seule fonction pour tous les canaux : node-redis garde ses écouteurs dans un Set,
  // donc s'abonner deux fois au même canal ne fait jamais recevoir un événement deux fois.
  const listener = (json: string, channel: string) => onEvent(channel.slice(prefix.length), json);

  return {
    async subscribe(channelId) {
      await client.subscribe(redisChannel(channelId), listener);
    },
    async unsubscribe(channelId) {
      await client.unsubscribe(redisChannel(channelId), listener);
    },
  };
}
