import { createRemoteJWKSet, errors, jwtVerify } from "jose";
import type { VerifyJwtOptions } from "../middlewares/verifyJwt.js";

export type TokenCheck =
  | { ok: true; userId: string; expiresAt: Date }
  // invalid : token faux, expiré ou pas émis par auth → le client doit en obtenir un nouveau.
  // unavailable : impossible de télécharger les clés publiques d'auth → réessayer plus tard.
  | { ok: false; reason: "invalid" | "unavailable" };

export type TokenVerifier = (token: string) => Promise<TokenCheck>;

// Mêmes règles que le middleware HTTP partagé (src/middlewares/verifyJwt.ts), mais sans Express :
// ici le token n'arrive pas dans un en-tête HTTP, il arrive dans un message WebSocket.
// On a aussi besoin de la date d'expiration, pour fermer la connexion quand le token expire.
export function createTokenVerifier(options: VerifyJwtOptions): TokenVerifier {
  const { issuer, audience } = options;
  // Clés téléchargées une fois depuis auth, puis gardées en cache.
  const keys = "keys" in options ? options.keys : createRemoteJWKSet(new URL(options.jwksUrl));

  return async (token) => {
    try {
      const { payload } = await jwtVerify(token, keys, {
        algorithms: ["RS256"],
        issuer,
        audience,
        requiredClaims: ["sub", "exp"],
        clockTolerance: 5,
      });
      // requiredClaims garantit que sub et exp existent ; exp est en secondes.
      return { ok: true, userId: payload.sub!, expiresAt: new Date(payload.exp! * 1000) };
    } catch (error) {
      if (error instanceof errors.JOSEError && error.code !== "ERR_JWKS_TIMEOUT" && error.code !== "ERR_JOSE_GENERIC") {
        return { ok: false, reason: "invalid" };
      }
      return { ok: false, reason: "unavailable" };
    }
  };
}
