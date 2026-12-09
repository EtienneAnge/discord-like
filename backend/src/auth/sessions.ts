import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Config } from "./config.js";
import type { RefreshTokenStore } from "./refreshTokens.js";
import type { TokenIssuer } from "./token.js";

export interface TokenPair {
  token: string;
  refresh_token: string;
}

export type RefreshOutcome = { pair: TokenPair; userId: string } | "reused" | null;

const hashOf = (refreshToken: string) => createHash("sha256").update(refreshToken).digest("hex");

export function createSessions(store: RefreshTokenStore, tokens: TokenIssuer, config: Config) {
  async function open(userId: string, familyId: string): Promise<TokenPair> {
    const refreshToken = randomBytes(32).toString("base64url");
    await store.create({
      userId,
      familyId,
      hash: hashOf(refreshToken),
      expiresAt: new Date(Date.now() + config.REFRESH_TOKEN_TTL_SECONDS * 1000),
    });
    return { token: tokens.issue(userId), refresh_token: refreshToken };
  }

  return {
    start: (userId: string) => open(userId, randomUUID()),
    async refresh(refreshToken: string): Promise<RefreshOutcome> {
      const consumed = await store.consume(hashOf(refreshToken));
      if (!consumed || consumed === "reused") return consumed;
      return { pair: await open(consumed.userId, consumed.familyId), userId: consumed.userId };
    },
    revoke: (refreshToken: string) => store.revokeFamily(hashOf(refreshToken)),
  };
}

export type Sessions = ReturnType<typeof createSessions>;
