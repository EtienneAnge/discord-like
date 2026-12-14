import type { Pool } from "pg";

// Un message tel que le reste du code le manipule. Les messages supprimés n'en sont jamais :
// le repository les filtre, donc pas besoin de champ deletedAt ici.
export interface Message {
  id: string;
  channelId: string;
  authorId: string;
  content: string;
  createdAt: Date;
  editedAt: Date | null;
}

export interface NewMessage {
  channelId: string;
  authorId: string;
  content: string;
}

// Une page d'historique : les `limit` messages les plus récents, ou ceux d'avant le curseur `before`.
export interface ListOptions {
  // Identifiant d'un message, utilisé comme simple position : seuls les messages plus anciens
  // sont renvoyés. Le message lui-même peut avoir été supprimé, ou être dans un autre channel.
  before?: string | undefined;
  limit: number;
}

// Le service dépend de cette interface, pas de PostgreSQL directement :
// ses tests pourront utiliser une fausse version en mémoire.
// Les identifiants reçus sont supposés être des UUID valides (vérifiés par les routes).
export interface MessageRepository {
  create(message: NewMessage): Promise<Message>;
  // null si le message n'existe pas ou a été supprimé.
  findById(id: string): Promise<Message | null>;
  // Renvoie le message modifié, ou null s'il n'existe pas ou a été supprimé.
  updateContent(id: string, content: string): Promise<Message | null>;
  // true si le message a été supprimé, false s'il n'existait pas ou l'était déjà.
  softDelete(id: string): Promise<boolean>;
  // Messages visibles du channel, du plus récent au plus ancien.
  listByChannel(channelId: string, options: ListOptions): Promise<Message[]>;
}

// Les alias ("channelId"…) convertissent les noms SQL (snake_case) en noms TypeScript (camelCase) :
// PostgreSQL renvoie directement des objets de la forme de Message.
const COLUMNS = `
  id,
  channel_id AS "channelId",
  author_id  AS "authorId",
  content,
  created_at AS "createdAt",
  edited_at  AS "editedAt"
`;

// Les valeurs passent toujours par des paramètres ($1, $2…) et jamais par concaténation de texte :
// le driver les envoie séparément de la requête, ce qui empêche les injections SQL.
export function createMessageRepository(pool: Pool): MessageRepository {
  return {
    async create({ channelId, authorId, content }) {
      const { rows } = await pool.query<Message>(
        `INSERT INTO messages (channel_id, author_id, content)
         VALUES ($1, $2, $3)
         RETURNING ${COLUMNS}`,
        [channelId, authorId, content],
      );
      // INSERT … RETURNING renvoie toujours exactement une ligne.
      return rows[0]!;
    },

    async findById(id) {
      const { rows } = await pool.query<Message>(
        `SELECT ${COLUMNS}
         FROM messages
         WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      return rows[0] ?? null;
    },

    async updateContent(id, content) {
      const { rows } = await pool.query<Message>(
        `UPDATE messages
         SET content = $2, edited_at = now()
         WHERE id = $1 AND deleted_at IS NULL
         RETURNING ${COLUMNS}`,
        [id, content],
      );
      return rows[0] ?? null;
    },

    async softDelete(id) {
      // « AND deleted_at IS NULL » : supprimer deux fois ne change pas la date de la première suppression.
      const { rowCount } = await pool.query(
        `UPDATE messages
         SET deleted_at = now()
         WHERE id = $1 AND deleted_at IS NULL`,
        [id],
      );
      return rowCount === 1;
    },

    async listByChannel(channelId, { before, limit }) {
      // Les UUIDv7 sont triés par date d'envoi : « ORDER BY id DESC » donne les plus récents d'abord,
      // et « id < $2 » veut dire « envoyé avant le curseur ».
      // Les deux requêtes se lisent directement dans la clé primaire (channel_id, id) :
      // PostgreSQL va à la bonne position et ne lit que `limit` lignes, quelle que soit
      // la taille de l'historique. Avec un OFFSET, il devrait lire puis jeter toutes les lignes sautées.
      // (Voir la migration key-messages-by-channel pour la raison de cette clé primaire.)
      const { rows } =
        before === undefined
          ? await pool.query<Message>(
              `SELECT ${COLUMNS}
               FROM messages
               WHERE channel_id = $1 AND deleted_at IS NULL
               ORDER BY id DESC
               LIMIT $2`,
              [channelId, limit],
            )
          : await pool.query<Message>(
              `SELECT ${COLUMNS}
               FROM messages
               WHERE channel_id = $1 AND deleted_at IS NULL AND id < $2
               ORDER BY id DESC
               LIMIT $3`,
              [channelId, before, limit],
            );
      return rows;
    },
  };
}
