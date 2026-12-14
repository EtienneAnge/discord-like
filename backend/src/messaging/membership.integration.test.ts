import { randomUUID } from "node:crypto";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { runner } from "node-pg-migrate";
import { Pool } from "pg";
import { pino } from "pino";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createApp as createCommunityApp } from "../community/app.js";
import { channelStore } from "../community/channels.js";
import { communityStore } from "../community/communities.js";
import { createCommunityClient, type MembershipChecker } from "./membership.js";
import { createTestAuth } from "./testing/auth.js";

// Test de contrat : notre client interroge le VRAI service community (son code, ses migrations,
// une vraie base PostgreSQL jetable) avec de vrais tokens du service auth.
// Si Etienne change le comportement de GET /channels/:id, ce test le signalera.
const auth = createTestAuth();

let container: StartedPostgreSqlContainer;
let pool: Pool;
let server: Server;
let client: MembershipChecker;
let communities: ReturnType<typeof communityStore>;
let channels: ReturnType<typeof channelStore>;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  const databaseUrl = container.getConnectionUri();
  await runner({
    databaseUrl,
    dir: "migrations/community",
    direction: "up",
    migrationsTable: "pgmigrations",
    log: () => {},
  });

  pool = new Pool({ connectionString: databaseUrl });
  communities = communityStore(pool);
  channels = channelStore(pool);

  const communityApp = createCommunityApp({
    logger: pino({ level: "silent" }),
    communities,
    channels,
    verifyJwt: auth.verifyJwt,
    checkDatabase: async () => {},
  });
  server = communityApp.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));

  client = createCommunityClient({
    baseUrl: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
  });
}, 120_000); // Le premier lancement peut devoir télécharger l'image Docker.

afterAll(async () => {
  server?.closeAllConnections();
  server?.close();
  await pool?.end();
  await container?.stop();
});

// Crée une communauté (son propriétaire en est membre d'office) avec un channel.
async function createChannel(ownerId: string) {
  const community = await communities.create("Projet", ownerId);
  const channel = await channels.create(community.id, "général");
  return { community, channel };
}

describe("isChannelMember, avec le vrai service community", () => {
  it("true pour le propriétaire de la communauté", async () => {
    const ownerId = randomUUID();
    const { channel } = await createChannel(ownerId);

    expect(await client.isChannelMember(channel.id, auth.tokenFor(ownerId))).toBe(true);
  });

  it("true pour un utilisateur qui a rejoint la communauté", async () => {
    const { community, channel } = await createChannel(randomUUID());
    const memberId = randomUUID();
    await communities.addMember(community.id, memberId);

    expect(await client.isChannelMember(channel.id, auth.tokenFor(memberId))).toBe(true);
  });

  it("false pour un utilisateur qui n'est pas membre", async () => {
    const { channel } = await createChannel(randomUUID());

    expect(await client.isChannelMember(channel.id, auth.tokenFor(randomUUID()))).toBe(false);
  });

  it("false pour un utilisateur qui a quitté la communauté", async () => {
    const { community, channel } = await createChannel(randomUUID());
    const formerMemberId = randomUUID();
    await communities.addMember(community.id, formerMemberId);
    await communities.removeMember(community.id, formerMemberId);

    expect(await client.isChannelMember(channel.id, auth.tokenFor(formerMemberId))).toBe(false);
  });

  it("false pour un channel qui n'existe pas", async () => {
    expect(await client.isChannelMember(randomUUID(), auth.tokenFor(randomUUID()))).toBe(false);
  });
});
