import { createHash, createPrivateKey, createPublicKey } from "node:crypto";
import jwt from "jsonwebtoken";
import type { Config } from "./config.js";

export function createTokenIssuer(config: Config, privateKeyPem: string) {
  const privateKey = createPrivateKey(privateKeyPem);
  const publicKey = createPublicKey(privateKey).export({ format: "jwk" });
  const kid = createHash("sha256").update(String(publicKey.n)).digest("base64url").slice(0, 16);

  return {
    jwks: { keys: [{ ...publicKey, kid, use: "sig", alg: "RS256" }] },
    issue(userId: string): string {
      return jwt.sign({}, privateKey, {
        algorithm: "RS256",
        keyid: kid,
        subject: userId,
        issuer: config.JWT_ISSUER,
        audience: config.JWT_AUDIENCE,
        expiresIn: config.TOKEN_TTL_SECONDS,
      });
    },
  };
}

export type TokenIssuer = ReturnType<typeof createTokenIssuer>;
