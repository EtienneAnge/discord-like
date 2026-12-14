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

// Un identifiant de channel qui n'est pas un UUID ne peut désigner aucun channel : 404,
// comme community pour GET /channels/:id. On évite aussi d'appeler community pour rien.
function parseChannelId(value: string): string {
  const result = z.uuid().safeParse(value);
  if (!result.success) throw new HttpError(404, "Channel not found");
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

// Monté sur /channels/:channelId/messages, derrière verifyJwt.
// mergeParams : sans cette option, le routeur ne verrait pas :channelId, défini dans app.ts.
// TypeScript ne peut pas le deviner, d'où le type ChannelParams donné explicitement aux routes.
export function messageRouter(messages: MessageService): Router {
  const router = Router({ mergeParams: true });

  router.post<"/", ChannelParams>("/", async (req, res) => {
    const channelId = parseChannelId(req.params.channelId);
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

  return router;
}
