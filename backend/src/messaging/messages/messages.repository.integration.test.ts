import { randomUUID } from "node:crypto";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { runner } from "node-pg-migrate";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMessageRepository, type MessageRepository } from "./messages.repository.js";

// Test d'intégration : on teste les vraies requêtes SQL sur un vrai PostgreSQL.
// Testcontainers démarre un PostgreSQL jetable dans Docker (même version qu'en dev),
// on y applique nos migrations, puis il est détruit à la fin : la base de dev n'est jamais touchée.
let container: StartedPostgreSqlContainer;
let pool: Pool;
let repository: MessageRepository;

beforeAll(async () => {
  container = await new PostgreSqlContainer("postgres:18").start();
  const databaseUrl = container.getConnectionUri();

  // Applique les mêmes migrations qu'en dev : le test vérifie aussi qu'elles fonctionnent.
  await runner({
    databaseUrl,
    dir: "migrations/messaging",
    direction: "up",
    migrationsTable: "pgmigrations",
    log: () => {},
  });

  pool = new Pool({ connectionString: databaseUrl });
  repository = createMessageRepository(pool);
}, 120_000); // Le premier lancement peut devoir télécharger l'image Docker.

afterAll(async () => {
  await pool?.end();
  await container?.stop();
});

// Chaque test part d'une table vide, pour ne pas dépendre de l'ordre des tests.
beforeEach(async () => {
  await pool.query("TRUNCATE messages");
});

const channelId = randomUUID();
const authorId = randomUUID();

describe("create", () => {
  it("enregistre le message et le renvoie", async () => {
    const message = await repository.create({ channelId, authorId, content: "Bonjour" });

    expect(message).toEqual({
      id: expect.stringMatching(/^[0-9a-f-]{36}$/),
      channelId,
      authorId,
      content: "Bonjour",
      createdAt: expect.any(Date),
      editedAt: null,
    });
  });
});

describe("findById", () => {
  it("renvoie le message", async () => {
    const created = await repository.create({ channelId, authorId, content: "Bonjour" });

    expect(await repository.findById(created.id)).toEqual(created);
  });

  it("renvoie null pour un message inconnu", async () => {
    expect(await repository.findById(randomUUID())).toBeNull();
  });

  it("renvoie null pour un message supprimé", async () => {
    const created = await repository.create({ channelId, authorId, content: "Bonjour" });
    await repository.softDelete(created.id);

    expect(await repository.findById(created.id)).toBeNull();
  });
});

describe("updateContent", () => {
  it("modifie le contenu et renseigne editedAt", async () => {
    const created = await repository.create({ channelId, authorId, content: "Bonjour" });

    const updated = await repository.updateContent(created.id, "Bonsoir");

    expect(updated).toEqual({ ...created, content: "Bonsoir", editedAt: expect.any(Date) });
    expect(await repository.findById(created.id)).toEqual(updated);
  });

  it("renvoie null pour un message inconnu", async () => {
    expect(await repository.updateContent(randomUUID(), "Bonsoir")).toBeNull();
  });

  it("ne modifie pas un message supprimé", async () => {
    const created = await repository.create({ channelId, authorId, content: "Bonjour" });
    await repository.softDelete(created.id);

    expect(await repository.updateContent(created.id, "Bonsoir")).toBeNull();
  });
});

describe("softDelete", () => {
  it("garde la ligne en base mais la marque comme supprimée", async () => {
    const created = await repository.create({ channelId, authorId, content: "Bonjour" });

    expect(await repository.softDelete(created.id)).toBe(true);

    const { rows } = await pool.query("SELECT deleted_at FROM messages WHERE id = $1", [created.id]);
    expect(rows[0].deleted_at).toBeInstanceOf(Date);
  });

  it("renvoie false si le message est déjà supprimé", async () => {
    const created = await repository.create({ channelId, authorId, content: "Bonjour" });
    await repository.softDelete(created.id);

    expect(await repository.softDelete(created.id)).toBe(false);
  });

  it("renvoie false pour un message inconnu", async () => {
    expect(await repository.softDelete(randomUUID())).toBe(false);
  });
});
