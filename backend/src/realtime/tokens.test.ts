import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import { createTestAuth } from "../messaging/testing/auth.js";
import { createTokenVerifier } from "./tokens.js";

const auth = createTestAuth();
const verify = createTokenVerifier(auth.jwtOptions);
const userId = randomUUID();

describe("createTokenVerifier", () => {
  it("accepte un token d'auth : renvoie l'utilisateur et la date d'expiration", async () => {
    const check = await verify(auth.tokenFor(userId));

    expect(check).toEqual({ ok: true, userId, expiresAt: expect.any(Date) });
    if (!check.ok) return;
    expect(check.expiresAt.getTime() - Date.now()).toBeGreaterThan(290_000);
  });

  it.each([
    ["signé par une autre clé", () => auth.untrustedTokenFor(userId)],
    ["expiré", () => auth.tokenExpiringIn(userId, -60)],
    ["émis pour une autre application (audience)", () => auth.tokenWith(userId, { JWT_AUDIENCE: "other-api" })],
    ["émis par un autre service (issuer)", () => auth.tokenWith(userId, { JWT_ISSUER: "other-service" })],
    ["illisible", () => "pas-un-token"],
  ])("refuse un token %s", async (_case, token) => {
    expect(await verify(token())).toEqual({ ok: false, reason: "invalid" });
  });

  it("signale l'indisponibilité si les clés d'auth ne peuvent pas être téléchargées", async () => {
    // Port 9 : aucun service auth n'y répond.
    const unreachable = createTokenVerifier({
      jwksUrl: "http://127.0.0.1:9/auth/.well-known/jwks.json",
      issuer: auth.jwtOptions.issuer,
      audience: auth.jwtOptions.audience,
    });

    expect(await unreachable(auth.tokenFor(userId))).toEqual({ ok: false, reason: "unavailable" });
  });
});
