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

function createIssuer() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  return createTokenIssuer(authConfig, privateKey.export({ type: "pkcs8", format: "pem" }).toString());
}

export function createTestAuth() {
  const trusted = createIssuer();
  // Simule quelqu'un qui fabrique ses propres tokens avec sa propre clé.
  const untrusted = createIssuer();

  return {
    // Le vrai middleware partagé, avec les clés publiques passées directement
    // au lieu d'être téléchargées depuis le service auth.
    verifyJwt: createVerifyJwt({
      keys: createLocalJWKSet(trusted.jwks),
      issuer: authConfig.JWT_ISSUER,
      audience: authConfig.JWT_AUDIENCE,
    }),
    tokenFor: (userId: string) => trusted.issue(userId),
    untrustedTokenFor: (userId: string) => untrusted.issue(userId),
  };
}
