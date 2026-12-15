import { randomUUID } from "node:crypto";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import { pino } from "pino";
import { createClient } from "redis";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createRedisMessageEvents, redisChannel } from "./events.js";
import { closeRedis, createRedisClient } from "./redis.js";

// Test d'intégration : le vrai client de messaging publie dans un vrai Redis (jetable, dans Docker),
// et un abonné reçoit l'événement, exactement comme le fera le service realtime.
let container: StartedRedisContainer;

beforeAll(async () => {
  container = await new RedisContainer("redis:8-alpine").start();
}, 120_000); // Le premier lancement peut devoir télécharger l'image Docker.

afterAll(async () => {
  await container?.stop();
});

const message = {
  id: randomUUID(),
  channelId: randomUUID(),
  authorId: randomUUID(),
  content: "Bonjour en direct",
  createdAt: new Date(),
  editedAt: null,
};

describe("publication des événements dans Redis", () => {
  it("un abonné au canal du channel reçoit l'événement, au format JSON de l'API REST", async () => {
    const publisher = createRedisClient(container.getConnectionUrl(), pino({ level: "silent" }));
    const subscriber = createClient({ url: container.getConnectionUrl() });
    await subscriber.connect();
    const received: unknown[] = [];
    await subscriber.subscribe(redisChannel(message.channelId), (json) => void received.push(JSON.parse(json)));
    await vi.waitFor(() => expect(publisher.isReady).toBe(true));

    createRedisMessageEvents(publisher, pino({ level: "silent" })).publish({ type: "message.created", message });

    await vi.waitFor(() => expect(received).toHaveLength(1));
    expect(received[0]).toEqual({
      type: "message.created",
      message: { ...message, createdAt: message.createdAt.toISOString() },
    });

    await subscriber.close();
    await closeRedis(publisher);
  });

  it("Redis injoignable : la publication échoue tout de suite, est journalisée, et l'arrêt reste propre", async () => {
    const lines: string[] = [];
    const logger = pino({ level: "info" }, { write: (line: string) => void lines.push(line) });
    // Port 9 : aucun Redis n'y répond.
    const publisher = createRedisClient("redis://127.0.0.1:9", logger);
    const started = Date.now();

    createRedisMessageEvents(publisher, logger).publish({ type: "message.created", message });

    // Refusée immédiatement (pas mise en attente) : la mémoire de messaging ne grossit pas pendant une panne.
    await vi.waitFor(() => expect(lines.join("\n")).toContain("message event not sent to redis"));
    expect(Date.now() - started).toBeLessThan(1000);

    // L'arrêt ne reste pas bloqué sur un Redis absent, et les tentatives de reconnexion cessent.
    await expect(closeRedis(publisher)).resolves.toBeUndefined();
    expect(publisher.isOpen).toBe(false);
  });

  it.each([
    ["Redis joignable", () => container.getConnectionUrl()],
    ["Redis injoignable", () => "redis://127.0.0.1:9"],
  ])("closeRedis peut être appelé deux fois sans erreur (%s)", async (_case, url) => {
    const client = createRedisClient(url(), pino({ level: "silent" }));

    await closeRedis(client);
    await expect(closeRedis(client)).resolves.toBeUndefined();
  });
});
