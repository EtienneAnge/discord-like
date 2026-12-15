import { decodeJwt } from "jose";
import type { MembershipChecker } from "../../messaging/membership.js";
import type { ChannelBroker } from "../hub.js";

// Aides réservées aux tests (le dossier testing/ est exclu du build de production).

// Redis en mémoire : note les abonnements, et peut échouer ou faire attendre l'abonnement.
export function createMemoryBroker() {
  const subscribed = new Set<string>();
  const calls: string[] = [];
  let failure: Error | undefined;
  let gate: Promise<void> | undefined;

  const broker: ChannelBroker = {
    async subscribe(channelId) {
      calls.push(`subscribe ${channelId}`);
      if (gate) await gate;
      if (failure) throw failure;
      subscribed.add(channelId);
    },
    async unsubscribe(channelId) {
      calls.push(`unsubscribe ${channelId}`);
      subscribed.delete(channelId);
    },
  };

  return {
    broker,
    subscribed,
    calls,
    failWith(error: Error | undefined) {
      failure = error;
    },
    // Les abonnements restent en attente jusqu'à l'appel de la fonction renvoyée.
    hold() {
      let release!: () => void;
      gate = new Promise((resolve) => (release = resolve));
      return () => {
        gate = undefined;
        release();
      };
    },
  };
}

// Faux service community : qui est membre de quels channels. L'utilisateur est lu dans le token,
// comme le ferait community, pour que chaque connexion soit vérifiée avec son propre token.
export function createMembership(initial: Record<string, string[]>) {
  const members = new Map(Object.entries(initial).map(([userId, channels]) => [userId, new Set(channels)]));
  let failure: Error | undefined;
  let gate: Promise<void> | undefined;

  const checker: MembershipChecker = {
    async isChannelMember(channelId, accessToken) {
      if (gate) await gate;
      if (failure) throw failure;
      return members.get(decodeJwt(accessToken).sub!)?.has(channelId) ?? false;
    },
  };

  return {
    ...checker,
    leave(userId: string, channelId: string) {
      members.get(userId)?.delete(channelId);
    },
    failWith(error: Error | undefined) {
      failure = error;
    },
    // Community ne répond plus jusqu'à l'appel de la fonction renvoyée.
    hold() {
      let release!: () => void;
      gate = new Promise((resolve) => (release = resolve));
      return () => {
        gate = undefined;
        release();
      };
    },
  };
}
