import { z } from "zod";

// Le protocole entre le navigateur et le service realtime : des messages JSON avec un champ `type`.
//
// Navigateur → serveur
//   { "type": "auth", "token": "<access token>" }      à envoyer en premier, puis avant chaque expiration
//   { "type": "subscribe", "channelId": "<uuid>" }      recevoir les messages d'un channel
//   { "type": "unsubscribe", "channelId": "<uuid>" }    ne plus les recevoir
//
// Serveur → navigateur
//   { "type": "ready", "userId", "expiresAt" }          token accepté (au début et à chaque renouvellement)
//   { "type": "subscribed", "channelId" }               abonné : tout message publié à partir de maintenant arrivera
//   { "type": "unsubscribed", "channelId" }             désabonné, à la demande du navigateur
//   { "type": "error", "code", "channelId" }            abonnement refusé ou perdu (voir ErrorCode)
//   { "type": "message.created" | "message.updated", "message": { …même format que l'API REST… } }
//   { "type": "message.deleted", "message": { "id", "channelId" } }

// Le token passe dans un message, jamais dans l'URL : les URL finissent dans les logs
// (gateway, proxys, historique du navigateur), un message WebSocket non.
const authMessage = z.object({ type: z.literal("auth"), token: z.string().min(1).max(4096) });
const subscribeMessage = z.object({ type: z.literal("subscribe"), channelId: z.uuid() });
const unsubscribeMessage = z.object({ type: z.literal("unsubscribe"), channelId: z.uuid() });

export const clientMessageSchema = z.discriminatedUnion("type", [authMessage, subscribeMessage, unsubscribeMessage]);
export type ClientMessage = z.infer<typeof clientMessageSchema>;

export type ErrorCode =
  // Le channel n'existe pas, ou l'utilisateur n'est pas (ou plus) membre de sa communauté.
  // Même réponse dans les deux cas, comme l'API REST : on ne révèle pas quels channels existent.
  | "channel_not_found"
  // Limite d'abonnements par connexion atteinte.
  | "too_many_subscriptions"
  // Community ou Redis ne répond pas : le navigateur peut réessayer plus tard.
  | "unavailable";

// Codes de fermeture. 4000-4999 sont réservés aux applications ; les autres sont standard.
export const CloseCode = {
  // Message illisible : pas du JSON, type inconnu, champ invalide, ou message binaire.
  invalidMessage: 4000,
  // Token absent après 5 s, invalide, expiré, ou d'un autre utilisateur au renouvellement.
  // Le navigateur doit obtenir un nouveau token avant de se reconnecter.
  unauthorized: 4001,
  // Standard : le serveur s'arrête (redémarrage, mise à jour). Se reconnecter.
  goingAway: 1001,
  // Standard : le client envoie des messages plus vite que le serveur ne les traite.
  policyViolation: 1008,
  // Standard : un service nécessaire (les clés d'auth) ne répond pas. Se reconnecter plus tard.
  tryAgainLater: 1013,
} as const;
