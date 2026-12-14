import { generateKeyPairSync } from "node:crypto";
import { createLocalJWKSet } from "jose";
import { pino } from "pino";
import request from "supertest";
import { beforeEach, describe, expect, it } from "vitest";
import { loadConfig as loadAuthConfig } from "../auth/config.js";
import { createTokenIssuer } from "../auth/token.js";
import { createVerifyJwt } from "../middlewares/verifyJwt.js";
import { createApp } from "./app.js";
import { loadConfig } from "./config.js";
import { InMemorySocialRepository } from "./in-memory-social.repository.js";

const authConfig = loadAuthConfig({
  DATABASE_URL: "postgres://auth:auth@localhost:5432/auth",
  PRIVATE_KEY_PATH: "unused",
});

function createTestIssuer() {
  const { privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const pem = privateKey.export({ type: "pkcs8", format: "pem" }).toString();
  return createTokenIssuer(authConfig, pem);
}

const issuer = createTestIssuer();
const silentLogger = pino({ level: "silent" });

function bearer(userId: string): string {
  return `Bearer ${issuer.issue(userId)}`;
}

describe("Social HTTP microservice", () => {
  let repository: InMemorySocialRepository;
  let dbHealthy: boolean;
  let app: ReturnType<typeof createApp>;

  beforeEach(() => {
    repository = new InMemorySocialRepository();
    dbHealthy = true;
    app = createApp({
      repository,
      logger: silentLogger,
      verifyJwt: createVerifyJwt({
        keys: createLocalJWKSet(issuer.jwks),
        issuer: authConfig.JWT_ISSUER,
        audience: authConfig.JWT_AUDIENCE,
      }),
      checkDatabase: async () => {
        if (!dbHealthy) throw new Error("connection refused");
      },
    });
  });

  describe("Health, readiness and config", () => {
    it("responds 200 on /health and reflects database state on /ready", async () => {
      const health = await request(app).get("/health");
      expect(health.status).toBe(200);
      expect(health.body).toEqual({ status: "ok" });

      const readyOk = await request(app).get("/ready");
      expect(readyOk.status).toBe(200);
      expect(readyOk.body).toEqual({ status: "ready" });

      dbHealthy = false;
      const readyFail = await request(app).get("/ready");
      expect(readyFail.status).toBe(503);
      expect(readyFail.headers["content-type"]).toContain("application/problem+json");

      const metrics = await request(app).get("/metrics");
      expect(metrics.status).toBe(200);
      expect(metrics.text).toContain("http_requests_total");
    });

    it("loads valid social config with defaults and rejects invalid DATABASE_URL", () => {
      const cfg = loadConfig({
        DATABASE_URL: "postgres://social:social@localhost:5432/social",
      });
      expect(cfg.PORT).toBe(3004);
      expect(cfg.AUTH_JWKS_URL).toBe("http://localhost:3003/auth/.well-known/jwks.json");

      expect(() => loadConfig({ DATABASE_URL: "not-a-postgres-url" })).toThrow(
        "Invalid social configuration",
      );
    });
  });

  describe("JWT authentication (verifyJwt)", () => {
    it("rejects missing or invalid RS256 Bearer tokens with 401", async () => {
      const noAuth = await request(app).get("/friends");
      expect(noAuth.status).toBe(401);
      expect(noAuth.headers["www-authenticate"]).toBe("Bearer");

      const untrusted = createTestIssuer();
      const wrongKey = await request(app)
        .get("/status/me")
        .set("Authorization", `Bearer ${untrusted.issue("alice")}`);
      expect(wrongKey.status).toBe(401);
    });
  });

  describe("Friends HTTP API", () => {
    it("runs full lifecycle: send, list, accept, enrich with status, and remove", async () => {
      const created = await request(app)
        .post("/friends/requests")
        .set("Authorization", bearer("alice"))
        .send({ targetUserId: "bob" });
      expect(created.status).toBe(201);
      const requestId = created.body.request.id as string;
      expect(created.body.request.status).toBe("PENDING");

      const bobIncoming = await request(app)
        .get("/friends/requests?direction=incoming&status=PENDING")
        .set("Authorization", bearer("bob"));
      expect(bobIncoming.status).toBe(200);
      expect(bobIncoming.body.requests).toHaveLength(1);
      expect(bobIncoming.body.requests[0].id).toBe(requestId);

      // Sender cannot accept their own outgoing request
      const forbidden = await request(app)
        .post(`/friends/requests/${requestId}/accept`)
        .set("Authorization", bearer("alice"));
      expect(forbidden.status).toBe(403);
      expect(forbidden.headers["content-type"]).toContain("application/problem+json");
      expect(forbidden.body.code).toBe("FORBIDDEN_ACTION");

      // Bob accepts
      const accepted = await request(app)
        .post(`/friends/requests/${requestId}/accept`)
        .set("Authorization", bearer("bob"));
      expect(accepted.status).toBe(200);
      expect(accepted.body.request.status).toBe("ACCEPTED");
      expect(accepted.body.friendship).toBeDefined();

      // Bob sets his status to ONLINE
      await request(app)
        .put("/status/me")
        .set("Authorization", bearer("bob"))
        .send({ status: "ONLINE", customStatus: "Ready to chat" });

      // Alice lists friends and sees Bob's live status
      const aliceFriends = await request(app)
        .get("/friends")
        .set("Authorization", bearer("alice"));
      expect(aliceFriends.status).toBe(200);
      expect(aliceFriends.body.friends).toHaveLength(1);
      expect(aliceFriends.body.friends[0]).toMatchObject({
        userId: "bob",
        status: "ONLINE",
        customStatus: "Ready to chat",
      });

      // Alice removes Bob
      const removed = await request(app)
        .delete("/friends/bob")
        .set("Authorization", bearer("alice"));
      expect(removed.status).toBe(204);

      const afterRemove = await request(app)
        .get("/friends")
        .set("Authorization", bearer("alice"));
      expect(afterRemove.body.friends).toEqual([]);
    });

    it("supports declining and cancelling friend requests", async () => {
      const first = await request(app)
        .post("/friends/requests")
        .set("Authorization", bearer("alice"))
        .send({ targetUserId: "bob" });
      const declined = await request(app)
        .post(`/friends/requests/${first.body.request.id}/decline`)
        .set("Authorization", bearer("bob"));
      expect(declined.status).toBe(200);
      expect(declined.body.request.status).toBe("DECLINED");

      const second = await request(app)
        .post("/friends/requests")
        .set("Authorization", bearer("alice"))
        .send({ targetUserId: "bob" });
      const cancelled = await request(app)
        .delete(`/friends/requests/${second.body.request.id}`)
        .set("Authorization", bearer("alice"));
      expect(cancelled.status).toBe(204);
    });

    it("returns RFC 7807 errors on validation, duplicates, malformed JSON and 404", async () => {
      const selfReq = await request(app)
        .post("/friends/requests")
        .set("Authorization", bearer("alice"))
        .send({ targetUserId: "alice" });
      expect(selfReq.status).toBe(400);
      expect(selfReq.body.code).toBe("SELF_FRIEND_REQUEST");

      const badBody = await request(app)
        .post("/friends/requests")
        .set("Authorization", bearer("alice"))
        .send({ targetUserId: "   " });
      expect(badBody.status).toBe(400);
      expect(badBody.body.code).toBe("VALIDATION_ERROR");

      const badJson = await request(app)
        .post("/friends/requests")
        .set("Authorization", bearer("alice"))
        .set("Content-Type", "application/json")
        .send("{not valid json");
      expect(badJson.status).toBe(400);
      expect(badJson.headers["content-type"]).toContain("application/problem+json");

      const notFound = await request(app)
        .get("/unknown-route")
        .set("Authorization", bearer("alice"));
      expect(notFound.status).toBe(404);
    });
  });

  describe("Profile status HTTP API", () => {
    it("reads default status, updates via PUT and PATCH, and queries batch statuses", async () => {
      const initial = await request(app)
        .get("/status/me")
        .set("Authorization", bearer("alice"));
      expect(initial.status).toBe(200);
      expect(initial.body).toEqual({
        userId: "alice",
        status: "OFFLINE",
        customStatus: null,
        updatedAt: null,
      });

      const putRes = await request(app)
        .put("/status/me")
        .set("Authorization", bearer("alice"))
        .send({ status: "ONLINE", customStatus: "Building social API" });
      expect(putRes.status).toBe(200);
      expect(putRes.body.status).toBe("ONLINE");
      expect(putRes.body.customStatus).toBe("Building social API");

      const patchRes = await request(app)
        .patch("/status/me")
        .set("Authorization", bearer("alice"))
        .send({ status: "DND" });
      expect(patchRes.status).toBe(200);
      expect(patchRes.body.status).toBe("DND");
      expect(patchRes.body.customStatus).toBe("Building social API");

      const otherRead = await request(app)
        .get("/status/alice")
        .set("Authorization", bearer("bob"));
      expect(otherRead.status).toBe(200);
      expect(otherRead.body.status).toBe("DND");

      const batch = await request(app)
        .get("/status?userIds=alice,bob,alice")
        .set("Authorization", bearer("bob"));
      expect(batch.status).toBe(200);
      expect(batch.body.statuses).toHaveLength(2);
      expect(batch.body.statuses[0]).toMatchObject({ userId: "alice", status: "DND" });
      expect(batch.body.statuses[1]).toMatchObject({ userId: "bob", status: "OFFLINE" });
    });

    it("rejects invalid status payloads with 400", async () => {
      const emptyPatch = await request(app)
        .patch("/status/me")
        .set("Authorization", bearer("alice"))
        .send({});
      expect(emptyPatch.status).toBe(400);
      expect(emptyPatch.body.code).toBe("VALIDATION_ERROR");

      const tooLong = await request(app)
        .put("/status/me")
        .set("Authorization", bearer("alice"))
        .send({ status: "ONLINE", customStatus: "x".repeat(129) });
      expect(tooLong.status).toBe(400);

      const missingQuery = await request(app)
        .get("/status")
        .set("Authorization", bearer("alice"));
      expect(missingQuery.status).toBe(400);
    });
  });
});
