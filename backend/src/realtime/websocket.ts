import type { Server } from "node:http";
import type { Logger } from "pino";
import { WebSocket, WebSocketServer } from "ws";
import { HttpError } from "../messaging/errors.js";
import type { MembershipChecker } from "../messaging/membership.js";
import type { Hub, Subscriber } from "./hub.js";
import type { RealtimeMetrics } from "./metrics.js";
import { clientMessageSchema, CloseCode, type ClientMessage, type ErrorCode } from "./protocol.js";
import type { TokenVerifier } from "./tokens.js";

export interface WebSocketLimits {
  // Délai pour envoyer le premier message `auth` : une connexion anonyme ne reste pas ouverte.
  authTimeoutMs: number;
  // Intervalle des pings : une connexion qui ne répond pas au suivant est coupée.
  heartbeatMs: number;
  // Nombre maximum de channels écoutés par une connexion.
  maxSubscriptions: number;
  // Taille maximum d'un message reçu (le plus gros, `auth`, fait environ 1 Ko).
  maxPayloadBytes: number;
  // Messages reçus mais pas encore traités : au-delà, le client envoie trop vite.
  maxPendingMessages: number;
  // Données en attente d'envoi vers un client trop lent : au-delà, on le coupe
  // plutôt que de garder ses messages en mémoire indéfiniment.
  maxBufferedBytes: number;
  // À l'arrêt, délai laissé aux navigateurs pour répondre à la fermeture avant d'être coupés.
  closeGraceMs: number;
}

export const defaultLimits: WebSocketLimits = {
  authTimeoutMs: 5_000,
  heartbeatMs: 30_000,
  maxSubscriptions: 50,
  maxPayloadBytes: 4096,
  maxPendingMessages: 32,
  maxBufferedBytes: 1024 * 1024,
  closeGraceMs: 2_000,
};

export interface WebSocketDependencies {
  // Le serveur HTTP du service : le WebSocket démarre par une requête HTTP « Upgrade » sur /ws.
  server: Server;
  verifyToken: TokenVerifier;
  membership: MembershipChecker;
  hub: Hub;
  logger: Logger;
  metrics: RealtimeMetrics;
  limits?: Partial<WebSocketLimits>;
}

// setTimeout n'accepte pas plus de ~24,8 jours : au-delà, il se déclencherait immédiatement.
const MAX_TIMER_MS = 2_147_483_647;

const isUnauthorized = (error: unknown) => error instanceof HttpError && error.status === 401;

// Pas de vérification de l'en-tête Origin : elle protège les connexions authentifiées par un cookie,
// qu'un autre site pourrait ouvrir à l'insu de l'utilisateur. Ici, il faut envoyer le token
// soi-même dans le premier message, ce qu'un autre site ne peut pas faire.
export function attachWebSocketServer({
  server,
  verifyToken,
  membership,
  hub,
  logger,
  metrics,
  limits: overrides = {},
}: WebSocketDependencies) {
  const limits = { ...defaultLimits, ...overrides };
  // maxPayload : ws refuse lui-même un message trop gros (fermeture 1009) avant de le lire en entier.
  // perMessageDeflate reste désactivé (valeur par défaut) : la compression coûte du CPU et de la mémoire.
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: limits.maxPayloadBytes });
  const alive = new WeakMap<WebSocket, boolean>();

  wss.on("connection", (socket) => {
    metrics.connections.inc();
    alive.set(socket, true);

    // Rempli par le premier `auth` accepté, mis à jour à chaque renouvellement.
    let session: { userId: string; token: string } | undefined;
    const subscriptions = new Set<string>();
    let closed = false;
    // Les messages sont traités un par un, dans l'ordre d'arrivée : un `unsubscribe` ne peut pas
    // doubler le `subscribe` qui le précède pendant que celui-ci attend community.
    let queue = Promise.resolve();
    let pending = 0;

    const send = (payload: object) => {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(payload));
    };
    const close = (code: number, reason: string) => {
      if (!closed) socket.close(code, reason);
    };

    const authTimer = setTimeout(() => close(CloseCode.unauthorized, "Authentication timeout"), limits.authTimeoutMs);
    let expiryTimer: NodeJS.Timeout | undefined;

    // Ce que le hub utilise pour transmettre un événement à cette connexion.
    const subscriber: Subscriber = {
      send(json) {
        if (socket.readyState !== WebSocket.OPEN) return;
        if (socket.bufferedAmount > limits.maxBufferedBytes) {
          logger.warn({ userId: session?.userId }, "websocket client too slow, disconnected");
          socket.terminate();
          return;
        }
        socket.send(json);
      },
    };

    // Retire l'abonnement et prévient le navigateur (accès perdu au renouvellement du token).
    const drop = (channelId: string, code: ErrorCode) => {
      subscriptions.delete(channelId);
      hub.remove(channelId, subscriber);
      send({ type: "error", code, channelId });
    };

    async function authenticate(token: string) {
      const check = await verifyToken(token);
      if (closed) return;
      if (!check.ok) {
        if (check.reason === "invalid") return close(CloseCode.unauthorized, "Invalid or expired token");
        logger.error("unable to fetch auth signing keys");
        return close(CloseCode.tryAgainLater, "Authentication unavailable");
      }
      // Un renouvellement ne peut pas changer d'utilisateur sur une connexion déjà ouverte.
      if (session && check.userId !== session.userId) {
        return close(CloseCode.unauthorized, "Token belongs to another user");
      }
      // Accepté grâce à la tolérance d'horloge de 5 s, mais déjà expiré : inutile d'aller plus loin.
      const remainingMs = check.expiresAt.getTime() - Date.now();
      if (remainingMs <= 0) return close(CloseCode.unauthorized, "Token expired");

      const renewal = session !== undefined;
      session = { userId: check.userId, token };
      clearTimeout(authTimer);
      clearTimeout(expiryTimer);
      // Sans nouveau token avant l'expiration, la connexion est fermée : un utilisateur
      // déconnecté ou banni ne garde pas le direct plus longtemps que la durée d'un token.
      expiryTimer = setTimeout(() => close(CloseCode.unauthorized, "Token expired"), Math.min(remainingMs, MAX_TIMER_MS));

      if (renewal) await recheckSubscriptions(token);
      else logger.info({ userId: check.userId }, "websocket authenticated");
      send({ type: "ready", expiresAt: check.expiresAt.toISOString() });
    }

    // À chaque renouvellement, on revérifie l'appartenance : quelqu'un qui a quitté une communauté
    // (ou en a été retiré) cesse de recevoir ses messages au plus tard au renouvellement suivant.
    async function recheckSubscriptions(token: string) {
      const channelIds = [...subscriptions];
      const results = await Promise.allSettled(channelIds.map((id) => membership.isChannelMember(id, token)));
      if (closed) return;
      results.forEach((result, index) => {
        const channelId = channelIds[index]!;
        if (result.status === "fulfilled") {
          if (!result.value) drop(channelId, "channel_not_found");
        } else if (isUnauthorized(result.reason)) {
          close(CloseCode.unauthorized, "Invalid or expired token");
        } else {
          // Community en panne : on garde l'abonnement, accordé avec un token valide.
          // Une panne de community ne doit pas couper le direct de tout le monde.
          logger.warn({ err: result.reason, channelId }, "membership recheck failed, subscription kept");
        }
      });
    }

    async function subscribe(token: string, channelId: string) {
      if (subscriptions.has(channelId)) return send({ type: "subscribed", channelId });
      if (subscriptions.size >= limits.maxSubscriptions) {
        return send({ type: "error", code: "too_many_subscriptions", channelId });
      }

      let member: boolean;
      try {
        member = await membership.isChannelMember(channelId, token);
      } catch (error) {
        if (isUnauthorized(error)) return close(CloseCode.unauthorized, "Invalid or expired token");
        logger.warn({ err: error, channelId }, "membership check failed");
        return send({ type: "error", code: "unavailable", channelId });
      }
      if (closed) return;
      if (!member) return send({ type: "error", code: "channel_not_found", channelId });

      // Noté avant d'attendre Redis : si la connexion se ferme pendant l'attente,
      // le nettoyage de fermeture retire bien cet abonnement du hub.
      subscriptions.add(channelId);
      try {
        await hub.add(channelId, subscriber);
      } catch (error) {
        subscriptions.delete(channelId);
        logger.warn({ err: error, channelId }, "redis subscribe failed");
        return send({ type: "error", code: "unavailable", channelId });
      }
      // Envoyé seulement une fois l'abonnement Redis actif : le navigateur peut alors recharger
      // la dernière page de l'historique sans risquer de rater un message entre les deux.
      send({ type: "subscribed", channelId });
    }

    async function handle(message: ClientMessage) {
      if (closed) return;
      if (message.type === "auth") return authenticate(message.token);
      if (!session) return close(CloseCode.unauthorized, "Authentication required");
      if (message.type === "subscribe") return subscribe(session.token, message.channelId);
      if (subscriptions.delete(message.channelId)) hub.remove(message.channelId, subscriber);
      send({ type: "unsubscribed", channelId: message.channelId });
    }

    socket.on("message", (data, isBinary) => {
      if (isBinary) return close(CloseCode.invalidMessage, "Binary messages are not supported");
      let message: ClientMessage;
      try {
        message = clientMessageSchema.parse(JSON.parse(data.toString()));
      } catch {
        return close(CloseCode.invalidMessage, "Invalid message");
      }
      if (pending >= limits.maxPendingMessages) return close(CloseCode.policyViolation, "Too many messages");
      pending++;
      queue = queue
        .then(() => handle(message))
        .catch((error: unknown) => {
          logger.error({ err: error }, "websocket message handling failed");
          close(1011, "Internal error");
        })
        .finally(() => pending--);
    });

    socket.on("pong", () => alive.set(socket, true));

    // Sans cet écouteur, une erreur de connexion (message trop gros, coupure brutale)
    // ferait planter tout le processus Node.
    socket.on("error", (error) => logger.warn({ err: error }, "websocket error"));

    socket.on("close", (code) => {
      closed = true;
      clearTimeout(authTimer);
      clearTimeout(expiryTimer);
      for (const channelId of subscriptions) hub.remove(channelId, subscriber);
      subscriptions.clear();
      metrics.connections.dec();
      logger.info({ userId: session?.userId, code }, "websocket closed");
    });
  });

  // Ping régulier : coupe les connexions mortes (wifi perdu, ordinateur en veille) que TCP
  // ne signale pas tout de suite. Le navigateur répond aux pings tout seul.
  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!alive.get(socket)) {
        socket.terminate();
        continue;
      }
      alive.set(socket, false);
      socket.ping();
    }
  }, limits.heartbeatMs);

  return {
    // Arrêt propre : on prévient chaque navigateur (1001, il se reconnectera à une autre instance
    // ou après le redémarrage), puis on attend que toutes les connexions soient fermées.
    async close(): Promise<void> {
      clearInterval(heartbeat);
      for (const socket of wss.clients) socket.close(CloseCode.goingAway, "Server shutting down");
      // Un client qui ne répond plus (ordinateur en veille, proxy) ferait attendre ws 30 s :
      // plus que le délai d'arrêt de Docker (10 s). Passé le délai de grâce, on coupe.
      const force = setTimeout(() => {
        for (const socket of wss.clients) socket.terminate();
      }, limits.closeGraceMs);
      await new Promise<void>((resolve) => wss.close(() => resolve()));
      clearTimeout(force);
    },
  };
}
