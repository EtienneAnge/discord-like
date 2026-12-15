import { requestIdHeader } from "../observability/http.js";
import { HttpError } from "./errors.js";

// Le service messaging dépend de cette interface, pas du service community directement :
// les tests du service (étape 7) pourront utiliser une fausse version en mémoire.
export interface MembershipChecker {
  // true si l'utilisateur à qui appartient le token est membre de la communauté du channel.
  // false si le channel n'existe pas ou si l'utilisateur n'en est pas membre.
  isChannelMember(channelId: string, accessToken: string): Promise<boolean>;
}

export interface CommunityClientOptions {
  // Adresse du service community, par ex. http://community:3001 dans Docker.
  baseUrl: string;
  // Au-delà, on abandonne : un service community lent ne doit pas bloquer messaging.
  timeoutMs?: number;
}

// Les membres des communautés appartiennent au service community (une base par service) :
// messaging ne peut pas lire sa table, il lui pose la question par HTTP.
// On réutilise sa route GET /channels/:id, qui répond 200 seulement si l'utilisateur du token
// est membre de la communauté du channel, et 404 sinon. On lui transmet donc le token reçu.
export function createCommunityClient({
  baseUrl,
  timeoutMs = 2000,
}: CommunityClientOptions): MembershipChecker {
  const root = baseUrl.replace(/\/$/, "");

  return {
    async isChannelMember(channelId, accessToken) {
      let response: Response;
      try {
        response = await fetch(`${root}/channels/${encodeURIComponent(channelId)}`, {
          // X-Request-Id : les logs de community portent ainsi le même identifiant que les nôtres.
          headers: { Authorization: `Bearer ${accessToken}`, ...requestIdHeader() },
          signal: AbortSignal.timeout(timeoutMs),
        });
      } catch (error) {
        // Service arrêté, injoignable ou trop lent.
        throw new HttpError(503, "Community service unavailable", { cause: error });
      }
      // On n'a besoin que du code de réponse : on libère la connexion sans lire le corps.
      await response.body?.cancel();

      if (response.ok) return true;
      if (response.status === 404) return false;
      // Community a refusé le token que nous avions accepté (expiré entre-temps, par exemple).
      if (response.status === 401) throw new HttpError(401, "Invalid or expired token");
      throw new HttpError(503, "Community service unavailable", {
        cause: new Error(`community answered ${response.status}`),
      });
    },
  };
}
