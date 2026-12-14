import { Router, type Request } from "express";
import { z } from "zod";
import { HttpError } from "../errors.js";
import type { MessageService } from "./messages.service.js";

// Règles du contenu d'un message. Les espaces au début et à la fin sont retirés avant de compter.
// .max compte en unités UTF-16 (un emoji en vaut 2) et la base en caractères : la limite ici
// est donc toujours au moins aussi stricte que celle de la table, qui ne peut pas être dépassée.
const messageBody = z.object({
  content: z
    .string()
    .trim()
    .min(1)
    .max(4000)
    // PostgreSQL refuse le caractère nul dans un texte : sans cette règle, il provoquerait une 500.
    .refine((content) => !content.includes("\u0000"), "Content must not contain null characters"),
});

// Paramètres de l'historique, lus dans l'URL (?limit=…&before=…), donc toujours reçus en texte :
// z.coerce les convertit en nombre. Au-delà de 100, une seule réponse deviendrait trop lourde
// (jusqu'à 4000 caractères par message) et la base travaillerait pour rien.
const historyQuery = z.object({
  limit: z.coerce.number().int().min(1).max(100).default(50),
  before: z.uuid().optional(),
});

// Un identifiant qui n'est pas un UUID ne peut désigner aucun channel ni aucun message : 404,
// comme community pour GET /channels/:id. On évite aussi d'interroger community ou la base pour rien.
function parseId(value: string, notFoundDetail: string): string {
  const result = z.uuid().safeParse(value);
  if (!result.success) throw new HttpError(404, notFoundDetail);
  return result.data;
}

// verifyJwt a déjà validé l'en-tête « Bearer <token> » avant d'arriver ici :
// on en extrait le token pour le transmettre au service community.
function accessToken(req: Request): string {
  const [, token = ""] = req.headers.authorization?.split(" ") ?? [];
  return token;
}

// Le paramètre :channelId est défini dans app.ts, au montage du routeur.
type ChannelParams = { channelId: string };
type MessageParams = ChannelParams & { messageId: string };

// Monté sur /channels/:channelId/messages, derrière verifyJwt.
// mergeParams : sans cette option, le routeur ne verrait pas :channelId, défini dans app.ts.
// TypeScript ne peut pas le deviner, d'où le type ChannelParams donné explicitement aux routes.
export function messageRouter(messages: MessageService): Router {
  const router = Router({ mergeParams: true });

  // Historique paginé par curseur : une liste de messages, du plus récent au plus ancien.
  // Première page sans `before` ; pour la suivante, `before` = identifiant du plus ancien message reçu.
  // Une page de moins de `limit` messages veut dire qu'on est arrivé au début du channel.
  // (Format attendu par le frontend : frontend/src/composables/useMessages.ts.)
  router.get<"/", ChannelParams>("/", async (req, res) => {
    const channelId = parseId(req.params.channelId, "Channel not found");
    // Un paramètre invalide (limit=0, before=abc…) donne une 400 qui nomme le paramètre fautif.
    const { limit, before } = historyQuery.parse(req.query);

    res.json(await messages.history({ channelId, accessToken: accessToken(req), before, limit }));
  });

  router.post<"/", ChannelParams>("/", async (req, res) => {
    const channelId = parseId(req.params.channelId, "Channel not found");
    // .parse lève une ZodError si le corps est invalide : le gestionnaire d'erreurs répond 400.
    // On valide avant d'appeler community, pour ne pas faire d'appel réseau inutile.
    const { content } = messageBody.parse(req.body);

    const message = await messages.send({
      channelId,
      authorId: res.locals.userId,
      content,
      accessToken: accessToken(req),
    });

    res.status(201).json(message);
  });

  // Modifier le contenu d'un message. Seul le contenu change : l'auteur, le channel et la date
  // d'envoi restent ceux d'origine, et editedAt indique au frontend d'afficher « (modifié) ».
  router.patch<"/:messageId", MessageParams>("/:messageId", async (req, res) => {
    const channelId = parseId(req.params.channelId, "Channel not found");
    const messageId = parseId(req.params.messageId, "Message not found");
    // Mêmes règles de contenu qu'à l'envoi.
    const { content } = messageBody.parse(req.body);

    const message = await messages.edit({
      channelId,
      messageId,
      userId: res.locals.userId,
      content,
      accessToken: accessToken(req),
    });

    res.json(message);
  });

  // Supprimer un message. 204 : la suppression a réussi et il n'y a rien à renvoyer.
  // Supprimer une deuxième fois répond 404 : pour l'API, un message supprimé n'existe plus.
  router.delete<"/:messageId", MessageParams>("/:messageId", async (req, res) => {
    const channelId = parseId(req.params.channelId, "Channel not found");
    const messageId = parseId(req.params.messageId, "Message not found");

    await messages.delete({ channelId, messageId, userId: res.locals.userId, accessToken: accessToken(req) });

    res.status(204).end();
  });

  return router;
}
