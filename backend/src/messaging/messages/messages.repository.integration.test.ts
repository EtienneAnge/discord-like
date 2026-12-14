import { randomUUID } from "node:crypto";
import { PostgreSqlContainer, type StartedPostgreSqlContainer } from "@testcontainers/postgresql";
import { runner } from "node-pg-migrate";
import { Pool } from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createMessageRepository, type Message, type MessageRepository } from "./messages.repository.js";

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

describe("listByChannel", () => {
  // Envoie `count` messages l'un après l'autre et les renvoie dans l'ordre d'envoi.
  async function sendMessages(count: number, channel = channelId): Promise<Message[]> {
    const sent: Message[] = [];
    for (let i = 1; i <= count; i++) {
      sent.push(await repository.create({ channelId: channel, authorId, content: `Message ${i}` }));
    }
    return sent;
  }

  it("renvoie les messages du plus récent au plus ancien", async () => {
    const sent = await sendMessages(3);

    expect(await repository.listByChannel(channelId, { limit: 10 })).toEqual(sent.toReversed());
  });

  it("renvoie au plus `limit` messages : les plus récents", async () => {
    const sent = await sendMessages(5);

    expect(await repository.listByChannel(channelId, { limit: 2 })).toEqual([sent[4], sent[3]]);
  });

  it("avec before, renvoie seulement les messages envoyés avant le curseur", async () => {
    const sent = await sendMessages(5);

    expect(await repository.listByChannel(channelId, { before: sent[2]!.id, limit: 10 })).toEqual([
      sent[1],
      sent[0],
    ]);
  });

  // Les deux cas suivants vérifient les deux requêtes : sans curseur et avec curseur.
  it("n'inclut pas les messages supprimés", async () => {
    const sent = await sendMessages(4);
    await repository.softDelete(sent[1]!.id);

    expect(await repository.listByChannel(channelId, { limit: 10 })).toEqual([sent[3], sent[2], sent[0]]);
    expect(await repository.listByChannel(channelId, { before: sent[3]!.id, limit: 10 })).toEqual([
      sent[2],
      sent[0],
    ]);
  });

  it("n'inclut pas les messages des autres channels", async () => {
    const sent = await sendMessages(2);
    const other = await sendMessages(2, randomUUID());

    expect(await repository.listByChannel(channelId, { limit: 10 })).toEqual(sent.toReversed());
    expect(await repository.listByChannel(channelId, { before: other[1]!.id, limit: 10 })).toEqual(
      sent.toReversed(),
    );
  });

  it("renvoie une liste vide pour un channel sans message", async () => {
    expect(await repository.listByChannel(randomUUID(), { limit: 10 })).toEqual([]);
  });

  it("fonctionne avec un curseur qui désigne un message supprimé entre-temps", async () => {
    // Le curseur est une simple position : peu importe que ce message n'existe plus.
    const sent = await sendMessages(3);
    await repository.softDelete(sent[1]!.id);

    expect(await repository.listByChannel(channelId, { before: sent[1]!.id, limit: 10 })).toEqual([sent[0]]);
  });

  it("parcourt tout l'historique sans doublon ni oubli, même si des messages arrivent pendant le parcours", async () => {
    const sent = await sendMessages(25);
    const seen: Message[] = [];

    let page = await repository.listByChannel(channelId, { limit: 10 });
    while (page.length > 0) {
      seen.push(...page);
      // Pendant que l'utilisateur remonte l'historique, les autres continuent d'écrire.
      // Avec un OFFSET, chaque nouveau message décalerait les pages suivantes d'un cran (doublons).
      // Avec le curseur, les pages plus anciennes ne bougent pas.
      await repository.create({ channelId, authorId, content: "Nouveau message pendant la lecture" });
      page = await repository.listByChannel(channelId, { before: page.at(-1)!.id, limit: 10 });
    }

    expect(seen).toEqual(sent.toReversed());
  });
});

describe("schéma de la table", () => {
  it("refuse deux messages avec le même identifiant, même dans des channels différents", async () => {
    const created = await repository.create({ channelId, authorId, content: "Bonjour" });

    const duplicate = pool.query("INSERT INTO messages (id, channel_id, author_id, content) VALUES ($1, $2, $3, 'Copie')", [
      created.id,
      randomUUID(),
      authorId,
    ]);

    // 23P01 : violation de la contrainte d'exclusion messages_id_key.
    await expect(duplicate).rejects.toMatchObject({ code: "23P01" });
  });

  // Garde-fou de performance (voir la migration key-messages-by-channel) : on rejoue la situation
  // qui trompait PostgreSQL, puis on lui demande comment il exécuterait les vraies requêtes du repository.
  it("lit l'historique par channel dans un index, même quand les messages du channel sont les plus anciens", async () => {
    const otherChannelId = randomUUID();
    // Un gros channel devenu calme : tous ses messages sont plus anciens que ceux d'un autre channel actif.
    await pool.query(
      "INSERT INTO messages (channel_id, author_id, content) SELECT $1, $2, 'Ancien' FROM generate_series(1, 3000)",
      [channelId, authorId],
    );
    await pool.query(
      "INSERT INTO messages (channel_id, author_id, content) SELECT $1, $2, 'Récent' FROM generate_series(1, 3000)",
      [otherChannelId, authorId],
    );
    await pool.query("ANALYZE messages");
    const [oldest] = await repository.listByChannel(channelId, { limit: 1 });

    // On enregistre les requêtes SQL envoyées par le repository au lieu de les recopier ici :
    // le test vérifie ainsi les vraies requêtes, même si elles changent un jour.
    const queries: { text: string; values: unknown[] }[] = [];
    const recordingPool = {
      query: (text: string, values: unknown[]) => {
        queries.push({ text, values });
        return pool.query(text, values);
      },
    } as unknown as Pool;
    const recorded = createMessageRepository(recordingPool);
    await recorded.listByChannel(channelId, { limit: 51 });
    await recorded.listByChannel(channelId, { before: oldest!.id, limit: 51 });

    for (const { text, values } of queries) {
      const { rows } = await pool.query(`EXPLAIN ${text}`, values);
      const plan = rows.map((row) => row["QUERY PLAN"]).join("\n");
      // « Index Cond » sur channel_id : PostgreSQL saute directement aux messages du channel.
      // Avec l'ancien schéma, il parcourait la clé primaire (id seul) avec un simple « Filter »
      // sur channel_id, en écartant un par un les 3000 messages de l'autre channel.
      expect(plan).toMatch(/Index Cond: \(+channel_id = /);
    }
  });
});
