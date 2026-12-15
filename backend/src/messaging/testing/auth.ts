import { generateKeyPairSync } from "node:crypto";
import { createLocalJWKSet } from "jose";
import { loadConfig as loadAuthConfig } from "../../auth/config.js";
import { createTokenIssuer } from "../../auth/token.js";
import { createVerifyJwt } from "../../middlewares/verifyJwt.js";

// Aides réservées aux tests (le dossier testing/ est exclu du build de production).

// On teste avec de vrais tokens, fabriqués par le code du service auth : si le format des tokens
// change un jour côté auth, nos tests le signaleront.
const authConfig = loadAuthConfig({
  DATABASE_URL: "postgres://auth:auth@localhost:5432/auth",
  PRIVATE_KEY_PATH: "unused",
});

function createPrivateKey() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return privateKey.export({ type: "pkcs8", format: "pem" }).toString();
}

export function createTestAuth() {
  const trustedKey = createPrivateKey();
  const trusted = createTokenIssuer(authConfig, trustedKey);
  // Simule quelqu'un qui fabrique ses propres tokens avec sa propre clé.
  const untrusted = createTokenIssuer(authConfig, createPrivateKey());
  // Les clés publiques passées directement, au lieu d'être téléchargées depuis le service auth.
  const jwtOptions = {
    keys: createLocalJWKSet(trusted.jwks),
    issuer: authConfig.JWT_ISSUER,
    audience: authConfig.JWT_AUDIENCE,
  };

  // Token signé avec la bonne clé, mais avec d'autres réglages que ceux d'auth.
  type TokenSettings = Partial<Pick<typeof authConfig, "TOKEN_TTL_SECONDS" | "JWT_AUDIENCE" | "JWT_ISSUER">>;
  const tokenWith = (userId: string, settings: TokenSettings) =>
    createTokenIssuer({ ...authConfig, ...settings }, trustedKey).issue(userId);

  return {
    // Le vrai middleware partagé, pour les routes HTTP.
    verifyJwt: createVerifyJwt(jwtOptions),
    // Les mêmes réglages, pour le vérificateur du service realtime.
    jwtOptions,
    tokenFor: (userId: string) => trusted.issue(userId),
    // Valable `seconds` secondes seulement (négatif = déjà expiré), pour tester l'expiration.
    tokenExpiringIn: (userId: string, seconds: number) => tokenWith(userId, { TOKEN_TTL_SECONDS: seconds }),
    tokenWith,
    untrustedTokenFor: (userId: string) => untrusted.issue(userId),
  };
}
