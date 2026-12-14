import type { ErrorRequestHandler, RequestHandler } from "express";
import { z } from "zod";
import { problem } from "../auth/problem.js";

// Erreur « attendue » avec son code HTTP : le service la lève (ex. 404 message introuvable,
// 403 pas l'auteur) et le gestionnaire d'erreurs ci-dessous la transforme en réponse.
// Le code métier n'a donc pas à connaître le format des réponses d'erreur.
// `cause` garde l'erreur d'origine (ex. connexion refusée) pour les logs, jamais pour le client.
export class HttpError extends Error {
  constructor(
    readonly status: number,
    readonly detail: string,
    options?: { cause?: unknown },
  ) {
    super(detail, options);
    this.name = "HttpError";
  }
}

// Aucune route ne correspond : même réponse que les services auth et community.
export const notFoundHandler: RequestHandler = (_req, res) => {
  problem(res, 404, "Resource not found");
};

// Dernier middleware de l'application : toute erreur levée dans une route arrive ici
// (Express 5 transmet aussi les erreurs des fonctions async).
// Toutes les erreurs sortent au même format problem+json (RFC 9457), comme dans auth et community.
export const errorHandler: ErrorRequestHandler = (error, req, res, next) => {
  // Si la réponse a déjà commencé à partir, on ne peut plus en envoyer une autre :
  // on laisse Express couper la connexion.
  if (res.headersSent) return next(error);

  if (error instanceof HttpError) {
    // Un 5xx « attendu » (ex. service community injoignable) signale quand même une panne :
    // on le journalise avec sa cause pour pouvoir enquêter.
    if (error.status >= 500) req.log.error(error, "dependency failure");
    // Une réponse 401 doit dire au client comment s'authentifier (RFC 9110), comme verifyJwt.
    if (error.status === 401) res.set("WWW-Authenticate", "Bearer");
    return problem(res, error.status, error.detail);
  }

  // Données envoyées invalides (corps, paramètres) : le détail dit quel champ pose problème.
  if (error instanceof z.ZodError) return problem(res, 400, z.prettifyError(error));

  // Erreurs du lecteur JSON d'Express (express.json()).
  if (error?.type === "entity.parse.failed") return problem(res, 400, "Malformed JSON");
  if (error?.type === "entity.too.large") return problem(res, 413, "Body too large");

  // Erreur imprévue (bug, base injoignable…) : on la journalise en entier pour pouvoir la corriger,
  // mais on ne renvoie aucun détail au client (pas de message SQL, pas de pile d'appels).
  req.log.error(error, "unhandled error");
  problem(res, 500, "Internal server error");
};
