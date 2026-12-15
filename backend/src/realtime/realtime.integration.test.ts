import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { RedisContainer, type StartedRedisContainer } from "@testcontainers/redis";
import { pino } from "pino";
import { Registry } from "prom-client";
import { createClient } from "redis";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { createRedisMessageEvents, redisChannel } from "../messaging/events.js";
import { closeRedis, createRedisClient } from "../messaging/redis.js";
import { createTestAuth } from "../messaging/testing/auth.js";
import { createRedisBroker } from "./broker.js";
import { createHub } from "./hub.js";
import { createRealtimeMetrics } from "./metrics.js";
import { connect } from "./testing/client.js";
import { createMembership } from "./testing/fakes.js";
import { createTokenVerifier } from "./tokens.js";
import { attachWebSocketServer } from "./websocket.js";

// Test d'intégration de toute la chaîne, avec un vrai Redis (jetable, dans Docker) :
// messaging publie un événement → Redis → service realtime → navigateur (un vrai client WebSocket).
const silent = pino({ level: "silent" });
const auth = createTestAuth();
const ana = randomUUID();
const tom = randomUUID();
const channelId = randomUUID();

let container: StartedRedisContainer;
const stops: (() => Promise<void>)[] = [];

beforeAll(async () => {
  container = await new RedisContainer("redis:8-alpine").start();
}, 120_000); // Le premier lancement peut devoir télécharger l'image Docker.

afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

afterAll(async () => {
  await container?.stop();
});

// Une instance du service realtime, branchée sur le vrai Redis.
async function startRealtime() {
  const redis = createRedisClient(container.getConnectionUrl(), silent);
  const metrics = createRealtimeMetrics(new Registry());
  const hub = createHub({
    broker: createRedisBroker(redis, (id, json) => hub.deliver(id, json)),
    logger: silent,
    metrics,
  });
  const server = createServer();
  const websockets = attachWebSocketServer({
    server,
    verifyToken: createTokenVerifier(auth.jwtOptions),
    membership: createMembership({ [ana]: [channelId], [tom]: [channelId] }),
    hub,
    logger: silent,
    metrics,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  await vi.waitFor(() => expect(redis.isReady).toBe(true));

  stops.push(async () => {
    await websockets.close();
    await new Promise((resolve) => server.close(resolve));
    await closeRedis(redis);
  });
  return { url: `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws` };
}

// Le côté messaging : le vrai code qui publie les événements après un envoi.
async function startMessagingPublisher() {
  const redis = createRedisClient(container.getConnectionUrl(), silent);
  await vi.waitFor(() => expect(redis.isReady).toBe(true));
  stops.push(() => closeRedis(redis));
  return createRedisMessageEvents(redis, silent);
}

async function connectAs(url: string, userId: string) {
  const client = await connect(url);
  stops.push(async () => void client.socket.terminate());
  await client.authenticate(auth.tokenFor(userId));
  await client.subscribe(channelId);
  return client;
}

function messageWith(content: string) {
  return { id: randomUUID(), channelId, authorId: ana, content, createdAt: new Date(), editedAt: null };
}

describe("messaging → Redis → realtime → navigateur", () => {
  it("un message envoyé arrive au navigateur abonné, au même format que l'API REST", async () => {
    const realtime = await startRealtime();
    const events = await startMessagingPublisher();
    const client = await connectAs(realtime.url, tom);
    const message = messageWith("Bonjour en direct");

    events.publish({ type: "message.created", message });

    const received = await client.waitFor({ type: "message.created" });
    expect(received).toEqual({
      type: "message.created",
      message: { ...message, createdAt: message.createdAt.toISOString() },
    });
  });

  it("plusieurs instances de realtime : chaque navigateur reçoit le message, quelle que soit son instance", async () => {
    const first = await startRealtime();
    const second = await startRealtime();
    const events = await startMessagingPublisher();
    const anaClient = await connectAs(first.url, ana);
    const tomClient = await connectAs(second.url, tom);

    events.publish({ type: "message.created", message: messageWith("Pour tout le monde") });

    await anaClient.waitFor({ type: "message.created" });
    await tomClient.waitFor({ type: "message.created" });
  });

  it("après une coupure de la connexion Redis, realtime se réabonne seul et le direct reprend", async () => {
    const realtime = await startRealtime();
    const events = await startMessagingPublisher();
    const client = await connectAs(realtime.url, tom);

    // Redis coupe la connexion d'abonnement de realtime (comme lors d'une panne réseau).
    await container.exec(["redis-cli", "CLIENT", "KILL", "TYPE", "pubsub"]);

    // Les messages publiés pendant la reconnexion sont perdus (Redis pub/sub ne les garde pas) :
    // le navigateur les retrouve en rechargeant l'historique. On republie donc jusqu'à réception.
    await vi.waitFor(
      () => {
        events.publish({ type: "message.created", message: messageWith("Après la coupure") });
        expect(client.received.some((m) => m.type === "message.created")).toBe(true);
      },
      { timeout: 10_000, interval: 300 },
    );
  });

  it("quand le dernier navigateur se déconnecte, realtime se désabonne du canal Redis", async () => {
    const realtime = await startRealtime();
    const client = await connectAs(realtime.url, tom);
    const observer = createClient({ url: container.getConnectionUrl() });
    await observer.connect();
    const subscribers = async () =>
      ((await observer.sendCommand(["PUBSUB", "NUMSUB", redisChannel(channelId)])) as [string, number])[1];

    expect(await subscribers()).toBe(1);
    await client.close();

    await vi.waitFor(async () => expect(await subscribers()).toBe(0));
    await observer.close();
  });
});
