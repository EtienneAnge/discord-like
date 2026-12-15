import { randomUUID } from "node:crypto";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { pino } from "pino";
import { Registry } from "prom-client";
import { afterEach, describe, expect, it } from "vitest";
import { HttpError } from "../messaging/errors.js";
import { createTestAuth } from "../messaging/testing/auth.js";
import { createHub } from "./hub.js";
import { createRealtimeMetrics } from "./metrics.js";
import { connect, type TestClient } from "./testing/client.js";
import { createMembership, createMemoryBroker } from "./testing/fakes.js";
import { createTokenVerifier, type TokenVerifier } from "./tokens.js";
import { attachWebSocketServer, type WebSocketLimits } from "./websocket.js";

const auth = createTestAuth();
const ana = randomUUID();
const tom = randomUUID();
const general = randomUUID();
const random = randomUUID();
const secret = randomUUID(); // Un channel dont Ana et Tom ne sont pas membres.

const event = (channelId: string, content = "Bonjour") =>
  JSON.stringify({ type: "message.created", message: { id: randomUUID(), channelId, content } });

const stops: (() => Promise<void>)[] = [];
afterEach(async () => {
  await Promise.all(stops.splice(0).map((stop) => stop()));
});

// Un vrai serveur WebSocket sur un port libre, avec Redis et community remplacés par des faux.
async function start(
  options: { limits?: Partial<WebSocketLimits>; verifyToken?: TokenVerifier } = {},
) {
  const logs: string[] = [];
  const logger = pino({ level: "info" }, { write: (line: string) => void logs.push(line) });
  const registry = new Registry();
  const metrics = createRealtimeMetrics(registry);
  const redis = createMemoryBroker();
  const membership = createMembership({ [ana]: [general, random], [tom]: [general] });
  const hub = createHub({ broker: redis.broker, logger, metrics });
  const server = createServer();
  const websockets = attachWebSocketServer({
    server,
    verifyToken: options.verifyToken ?? createTokenVerifier(auth.jwtOptions),
    membership,
    hub,
    logger,
    metrics,
    limits: options.limits ?? {},
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const url = `ws://127.0.0.1:${(server.address() as AddressInfo).port}/ws`;
  const clients: TestClient[] = [];

  stops.push(async () => {
    for (const client of clients) client.socket.terminate();
    await websockets.close();
    await new Promise((resolve) => server.close(resolve));
  });

  return {
    url,
    hub,
    redis,
    membership,
    metrics,
    logs,
    websockets,
    async connect(...args: Parameters<typeof connect> extends [string, ...infer Rest] ? Rest : never) {
      const client = await connect(url, ...args);
      clients.push(client);
      return client;
    },
    // Connexion déjà authentifiée.
    async connectAs(userId: string) {
      const client = await this.connect();
      await client.authenticate(auth.tokenFor(userId));
      return client;
    },
  };
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

describe("authentification", () => {
  it("accepte un token d'auth et renvoie sa date d'expiration", async () => {
    const realtime = await start();
    const client = await realtime.connect();

    const ready = await client.authenticate(auth.tokenFor(ana));

    const expiresIn = Date.parse(ready.expiresAt as string) - Date.now();
    expect(expiresIn).toBeGreaterThan(290_000);
    expect(expiresIn).toBeLessThanOrEqual(300_000);
  });

  it("ferme la connexion (4001) sans message auth dans le délai", async () => {
    const realtime = await start({ limits: { authTimeoutMs: 100 } });
    const client = await realtime.connect();

    expect(await client.closed).toEqual({ code: 4001, reason: "Authentication timeout" });
  });

  it("ferme la connexion (4001) si on s'abonne avant de s'authentifier", async () => {
    const realtime = await start();
    const client = await realtime.connect();

    client.send({ type: "subscribe", channelId: general });

    expect(await client.closed).toEqual({ code: 4001, reason: "Authentication required" });
  });

  it.each([
    ["signé par une autre clé", () => auth.untrustedTokenFor(ana)],
    ["expiré", () => auth.tokenExpiringIn(ana, -60)],
    ["illisible", () => "pas-un-token"],
  ])("ferme la connexion (4001) avec un token %s", async (_case, token) => {
    const realtime = await start();
    const client = await realtime.connect();

    client.send({ type: "auth", token: token() });

    expect(await client.closed).toEqual({ code: 4001, reason: "Invalid or expired token" });
  });

  it("ferme la connexion (1013, réessayer plus tard) si les clés d'auth sont indisponibles", async () => {
    const realtime = await start({ verifyToken: async () => ({ ok: false, reason: "unavailable" }) });
    const client = await realtime.connect();

    client.send({ type: "auth", token: auth.tokenFor(ana) });

    expect(await client.closed).toEqual({ code: 1013, reason: "Authentication unavailable" });
  });

  it("ferme la connexion (4001) quand le token expire sans être renouvelé", async () => {
    const realtime = await start();
    const client = await realtime.connect();
    await client.authenticate(auth.tokenExpiringIn(ana, 1));

    expect(await client.closed).toEqual({ code: 4001, reason: "Token expired" });
  });

  it("garde la connexion ouverte quand le token est renouvelé avant son expiration", async () => {
    const realtime = await start();
    const client = await realtime.connect();
    await client.authenticate(auth.tokenExpiringIn(ana, 1));
    await client.subscribe(general);

    client.received.length = 0;
    const ready = await client.authenticate(auth.tokenFor(ana));
    await sleep(1500); // Au-delà de l'expiration du premier token.

    expect(Date.parse(ready.expiresAt as string)).toBeGreaterThan(Date.now() + 290_000);
    realtime.hub.deliver(general, event(general));
    await client.waitFor({ type: "message.created" });
  });

  it("ferme la connexion (4001) si le token de renouvellement est celui d'un autre utilisateur", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);

    client.send({ type: "auth", token: auth.tokenFor(tom) });

    expect(await client.closed).toEqual({ code: 4001, reason: "Token belongs to another user" });
  });

  it("au renouvellement, retire les channels auxquels l'utilisateur n'a plus accès, et garde les autres", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);
    await client.subscribe(general);
    await client.subscribe(random);

    realtime.membership.leave(ana, random); // Ana quitte la communauté de #random.
    client.received.length = 0;
    await client.authenticate(auth.tokenFor(ana));

    await client.waitFor({ type: "error", code: "channel_not_found", channelId: random });
    realtime.hub.deliver(random, event(random, "secret"));
    realtime.hub.deliver(general, event(general, "public"));
    await client.waitFor({ type: "message.created" });
    expect(client.received.filter((m) => m.type === "message.created")).toHaveLength(1);
    expect(JSON.stringify(client.received)).not.toContain("secret");
  });

  it("au renouvellement, garde les abonnements si community ne répond pas", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);
    await client.subscribe(general);

    realtime.membership.failWith(new HttpError(503, "Community service unavailable"));
    client.received.length = 0;
    await client.authenticate(auth.tokenFor(ana));

    realtime.hub.deliver(general, event(general));
    await client.waitFor({ type: "message.created" });
    expect(client.received.some((m) => m.type === "error")).toBe(false);
  });
});

describe("messages invalides", () => {
  it.each([
    ["pas du JSON", "bonjour"],
    ["type inconnu", JSON.stringify({ type: "publish", channelId: randomUUID() })],
    ["channelId qui n'est pas un UUID", JSON.stringify({ type: "subscribe", channelId: "general" })],
    ["token vide", JSON.stringify({ type: "auth", token: "" })],
  ])("ferme la connexion (4000) : %s", async (_case, raw) => {
    const realtime = await start();
    const client = await realtime.connect();

    client.send(raw);

    expect(await client.closed).toEqual({ code: 4000, reason: "Invalid message" });
  });

  it("ferme la connexion (4000) sur un message binaire", async () => {
    const realtime = await start();
    const client = await realtime.connect();

    client.socket.send(Buffer.from("{}"), { binary: true });

    expect(await client.closed).toEqual({ code: 4000, reason: "Binary messages are not supported" });
  });

  it("ferme la connexion (1009) sur un message trop gros, sans le lire", async () => {
    const realtime = await start({ limits: { maxPayloadBytes: 1024 } });
    const client = await realtime.connect();

    client.send({ type: "auth", token: "x".repeat(2000) });

    expect((await client.closed).code).toBe(1009);
  });

  it("ferme la connexion (1008) si le client envoie plus vite que le serveur ne traite", async () => {
    const realtime = await start({ limits: { maxPendingMessages: 3 } });
    const client = await realtime.connectAs(ana);
    realtime.membership.hold(); // Community ne répond plus : les abonnements s'accumulent.

    for (let i = 0; i < 5; i++) client.send({ type: "subscribe", channelId: randomUUID() });

    expect(await client.closed).toEqual({ code: 1008, reason: "Too many messages" });
  });
});

describe("abonnements", () => {
  it("transmet les événements du channel, tels que publiés par messaging", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);
    await client.subscribe(general);

    const json = event(general);
    expect(realtime.hub.deliver(general, json)).toBe(1);

    await client.waitFor({ type: "message.created" });
    expect(client.received.at(-1)).toEqual(JSON.parse(json));
  });

  it.each([
    ["dont l'utilisateur n'est pas membre", secret],
    ["qui n'existe pas", randomUUID()],
  ])("refuse un channel %s (channel_not_found), sans s'abonner à Redis", async (_case, channelId) => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);

    client.send({ type: "subscribe", channelId });

    await client.waitFor({ type: "error", code: "channel_not_found", channelId });
    expect(realtime.redis.calls).toEqual([]);
    expect(realtime.hub.deliver(channelId, event(channelId))).toBe(0);
  });

  it("n'envoie `subscribed` qu'une fois l'abonnement Redis actif", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);
    const release = realtime.redis.hold();

    client.send({ type: "subscribe", channelId: general });
    await sleep(100);
    expect(client.received.some((m) => m.type === "subscribed")).toBe(false);

    release();
    await client.waitFor({ type: "subscribed", channelId: general });
  });

  it("un seul abonnement Redis par channel, quel que soit le nombre de connexions", async () => {
    const realtime = await start();
    const anaClient = await realtime.connectAs(ana);
    const tomClient = await realtime.connectAs(tom);
    await anaClient.subscribe(general);
    await anaClient.subscribe(general); // Deux fois : sans effet de plus.
    await tomClient.subscribe(general);

    expect(realtime.redis.calls).toEqual([`subscribe ${general}`]);
    expect(realtime.hub.deliver(general, event(general))).toBe(2);
    await anaClient.waitFor({ type: "message.created" });
    await tomClient.waitFor({ type: "message.created" });
    expect(anaClient.received.filter((m) => m.type === "message.created")).toHaveLength(1);
  });

  it("se désabonne de Redis quand la dernière connexion du channel se ferme", async () => {
    const realtime = await start();
    const anaClient = await realtime.connectAs(ana);
    const tomClient = await realtime.connectAs(tom);
    await anaClient.subscribe(general);
    await tomClient.subscribe(general);

    await anaClient.close();
    await sleep(50);
    expect(realtime.redis.subscribed.has(general)).toBe(true);

    await tomClient.close();
    await sleep(50);
    expect(realtime.redis.subscribed.has(general)).toBe(false);
    expect((await realtime.metrics.connections.get()).values[0]?.value).toBe(0);
  });

  it("unsubscribe : plus aucun événement du channel", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);
    await client.subscribe(general);

    client.send({ type: "unsubscribe", channelId: general });
    await client.waitFor({ type: "unsubscribed", channelId: general });

    expect(realtime.hub.deliver(general, event(general))).toBe(0);
    expect(realtime.redis.subscribed.has(general)).toBe(false);
  });

  it("limite le nombre de channels écoutés par connexion", async () => {
    const realtime = await start({ limits: { maxSubscriptions: 1 } });
    const client = await realtime.connectAs(ana);
    await client.subscribe(general);

    client.send({ type: "subscribe", channelId: random });

    await client.waitFor({ type: "error", code: "too_many_subscriptions", channelId: random });
  });

  it("community indisponible : erreur `unavailable`, la connexion reste ouverte", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);
    realtime.membership.failWith(new HttpError(503, "Community service unavailable"));

    client.send({ type: "subscribe", channelId: general });
    await client.waitFor({ type: "error", code: "unavailable", channelId: general });

    realtime.membership.failWith(undefined);
    await client.subscribe(general); // Le navigateur peut réessayer.
  });

  it("ferme la connexion (4001) si community refuse le token", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);
    realtime.membership.failWith(new HttpError(401, "Invalid or expired token"));

    client.send({ type: "subscribe", channelId: general });

    expect(await client.closed).toEqual({ code: 4001, reason: "Invalid or expired token" });
  });

  it("Redis indisponible : erreur `unavailable`, et rien ne reste enregistré", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);
    realtime.redis.failWith(new Error("The client is offline"));

    client.send({ type: "subscribe", channelId: general });
    await client.waitFor({ type: "error", code: "unavailable", channelId: general });

    expect(realtime.hub.deliver(general, event(general))).toBe(0);
    realtime.redis.failWith(undefined);
    await client.subscribe(general);
  });

  it("une connexion fermée pendant son abonnement ne reste pas enregistrée", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);
    const release = realtime.redis.hold();

    client.send({ type: "subscribe", channelId: general });
    await sleep(50);
    await client.close();
    release();
    await sleep(50);

    expect(realtime.hub.deliver(general, event(general))).toBe(0);
    expect(realtime.redis.calls).toEqual([`subscribe ${general}`, `unsubscribe ${general}`]);
  });
});

describe("connexions", () => {
  it("coupe une connexion qui ne répond plus aux pings", async () => {
    const realtime = await start({ limits: { heartbeatMs: 50 } });
    // autoPong: false simule un ordinateur en veille ou un wifi perdu.
    const client = await realtime.connect({ autoPong: false });

    expect((await client.closed).code).toBe(1006); // Coupure brutale, sans message de fermeture.
  });

  it("garde une connexion qui répond aux pings", async () => {
    const realtime = await start({ limits: { heartbeatMs: 50 } });
    const client = await realtime.connectAs(ana);

    await sleep(300);

    expect(client.socket.readyState).toBe(client.socket.OPEN);
  });

  it("à l'arrêt du service, prévient chaque navigateur (1001) pour qu'il se reconnecte", async () => {
    const realtime = await start();
    const client = await realtime.connectAs(ana);

    await realtime.websockets.close();

    expect(await client.closed).toEqual({ code: 1001, reason: "Server shutting down" });
  });

  it("à l'arrêt, coupe au bout du délai de grâce un navigateur qui ne répond plus", async () => {
    const realtime = await start({ limits: { closeGraceMs: 100 } });
    const frozen = await realtime.connectAs(ana);
    frozen.socket.pause(); // Ne lit plus rien : ne répondra jamais à la fermeture.
    const started = Date.now();

    await realtime.websockets.close();

    // Sans délai de grâce, ws attendrait 30 s : plus que les 10 s que Docker laisse pour s'arrêter.
    expect(Date.now() - started).toBeLessThan(1000);
  });

  it("n'écrit jamais le token ni le contenu des messages dans les logs", async () => {
    const realtime = await start();
    const token = auth.tokenFor(ana);
    const client = await realtime.connect();
    await client.authenticate(token);
    await client.subscribe(general);
    realtime.hub.deliver(general, event(general, "contenu privé"));
    await client.waitFor({ type: "message.created" });
    await client.close();
    await sleep(50);

    const logs = realtime.logs.join("\n");
    expect(logs).toContain("websocket closed");
    expect(logs).not.toContain(token);
    expect(logs).not.toContain("contenu privé");
  });
});
