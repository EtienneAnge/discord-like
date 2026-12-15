# RFC 003 : Images et fichiers

* **Statut :** Proposée, non développée
* **User story :** US-36
* **Service concerné :** messaging, avec un stockage objet compatible S3

## Besoin
Joindre des images ou des fichiers à un message. Limites : 10 Mo par fichier, 5 fichiers par message, formats PNG, JPEG, WebP, GIF et PDF.

## Déroulement
```mermaid
sequenceDiagram
  participant F as Front
  participant M as messaging
  participant S as Stockage S3
  F->>M: POST /channels/42/attachments {fileName, contentType, sizeBytes}
  M->>M: vérifie l'appartenance, la taille et le format
  M-->>F: 201 {id, uploadUrl} (lien signé, 5 min)
  F->>S: PUT du fichier sur uploadUrl
  F->>M: POST /channels/42/messages {content, attachmentIds}
  M->>S: HEAD (le fichier existe, taille et type attendus)
  M-->>F: 201 message
```
Le fichier ne passe jamais par nos services : ils ne portent ni sa bande passante ni sa mémoire.

## Données (base `messaging`)
```sql
CREATE TABLE attachments (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  channel_id   uuid NOT NULL,
  uploader_id  uuid NOT NULL,
  message_id   uuid,               -- NULL tant que le message n'est pas envoyé
  file_name    text NOT NULL,
  content_type text NOT NULL,
  size_bytes   integer NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  created_at   timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (channel_id, message_id) REFERENCES messages (channel_id, id)
);
CREATE INDEX ON attachments (channel_id, message_id);
```
Clé de l'objet : `<channel_id>/<id>`. Le nom d'origine n'y figure pas, il n'est donc jamais interprété comme un chemin.

## API
| Route | Effet |
|---|---|
| `POST /channels/:id/attachments` | Réserve un fichier et renvoie le lien d'envoi. `400` si la taille ou le format est refusé |
| `POST /channels/:id/messages` | Accepte en plus `attachmentIds`. `content` peut alors être vide. `400` si un fichier est absent, déjà utilisé ou envoyé par quelqu'un d'autre |
| `GET /channels/:id/attachments/:attachmentId` | Renvoie `{url, expiresAt}`, un lien de lecture valable 5 minutes. `404` pour un non-membre |

* Le message porte `attachments: [{id, fileName, contentType, sizeBytes}]`, un champ ajouté, donc compatible avec le front actuel. Il ne contient pas de lien : celui-ci expirerait.
* **Contrainte à changer** : la table `messages` et la validation de la route imposent aujourd'hui un contenu non vide.
* **Gateway** : envoyer `/channels/:id/attachments` vers messaging, sinon ce chemin part vers community.

## Événements
Pas de nouvel événement : `message.created` contient le champ `attachments`.

## Sécurité
* Bucket privé, lecture et écriture par lien signé seulement. Taille et type font partie de la signature.
* SVG refusé (il peut contenir du script). Les PDF sont servis avec `Content-Disposition: attachment`.
* Les fichiers sont servis depuis un autre domaine que l'application.

## Pannes et cas limites
* **Stockage en panne** : `503` pour les fichiers ; les messages texte continuent.
* **Envoi abandonné, message supprimé** : une tâche planifiée chaque nuit supprime les fichiers sans message depuis 24 h et ceux des messages supprimés. La relancer ne pose pas de problème.

## Alternatives écartées
* **Fichiers dans PostgreSQL** : la base grossit et ses sauvegardes aussi.
* **Envoi à travers messaging** : plus simple, mais quelques gros envois ralentiraient tous les messages.

## Mise en place
Un serveur compatible S3 dans `docker-compose.yml` en développement, un service S3 en production, configurés par `S3_ENDPOINT`, `S3_BUCKET`, `S3_ACCESS_KEY` et `S3_SECRET_KEY`. Le bucket doit autoriser l'origine du front (CORS) pour l'envoi direct.

## Terminé quand
Une image envoyée s'affiche chez un autre membre, et un non-membre ne peut obtenir aucun lien.
