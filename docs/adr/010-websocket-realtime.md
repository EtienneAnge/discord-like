# ADR 010 : Mises à jour en direct par WebSocket (service realtime)

* **Statut :** Accepté (livré). Remplace l'[ADR 009](009-polling-before-websocket.md) : le polling est retiré.
* **Date :** 2026-12-15

## 1. Contexte
Le polling livré par l'[ADR 009](009-polling-before-websocket.md) remplissait l'exigence « mise à jour sans rechargement », mais avec deux défauts : jusqu'à 3 s avant de voir un message, et 20 requêtes par minute et par utilisateur même quand rien ne change. Le groupe a décidé de développer le service WebSocket que cet ADR avait conçu, et de retirer le polling.

Contraintes :
* plusieurs instances du service doivent pouvoir tourner en même temps, sans affinité de session ;
* les tokens d'accès durent 5 minutes ([ADR 003](003-jwt-rs256-jwks.md)), alors qu'une connexion WebSocket reste ouverte des heures ;
* seul community sait qui est membre d'un salon ([ADR 002](002-microservices-database-per-service.md)) ;
* une panne du temps réel ne doit jamais empêcher d'envoyer ou de lire des messages ;
* aucun message ne doit être perdu entre le chargement de l'historique et la réception en direct.

## 2. Décision

### 2.1 Architecture
```mermaid
sequenceDiagram
  participant T as Front de Tom
  participant G as Gateway
  participant W as realtime
  participant C as community
  participant R as Redis pub/sub
  participant M as messaging
  participant A as Front d'Ana

  T->>G: GET /ws (Upgrade)
  G->>W: (transmis)
  T->>W: {type: auth, token}
  W->>W: vérifie le JWT localement (JWKS)
  W-->>T: {type: ready, expiresAt}
  T->>W: {type: subscribe, channelId: 42}
  W->>C: GET /channels/42 (token de Tom)
  C-->>W: 200 (membre)
  W->>R: SUBSCRIBE channel:42 (une fois par salon et par instance)
  W-->>T: {type: subscribed, channelId: 42}
  T->>G: GET /channels/42/messages (rattrapage)
  A->>M: POST /channels/42/messages
  M->>M: INSERT
  M-->>A: 201
  M->>R: PUBLISH channel:42 {type: message.created, message}
  R-->>W: message.created
  W-->>T: message.created
```

| Élément | Code | Rôle |
|---|---|---|
| Publication | `backend/src/messaging/events.ts`, `redis.ts` | Après l'écriture en base, messaging publie `message.created`, `message.updated` (même format que l'API REST) et `message.deleted` (identifiants seulement) sur le canal Redis `channel:<id>`. |
| Service `realtime` | `backend/src/realtime/` (port 3005) | Accepte les WebSocket sur `/ws`, vérifie tokens et appartenance, transmet les événements aux connexions abonnées. Aucune base de données. |
| Hub | `backend/src/realtime/hub.ts` | Sait quelles connexions écoutent quel salon. Un seul abonnement Redis par salon et par instance, quel que soit le nombre de connexions. |
| Gateway | `docker/gateway/nginx.conf` | `location = /ws` : transmet les en-têtes `Upgrade` et `Connection`, coupe une connexion silencieuse après 90 s. |
| Front | `frontend/src/composables/useRealtime.ts`, `useMessages.ts` | Une seule connexion pour toute l'application, rattrapage, reconnexion, renouvellement du token. |

Bibliothèque `ws` côté serveur, WebSocket natif du navigateur côté client : aucune dépendance dans le front.

### 2.2 Protocole
Messages JSON avec un champ `type`. Le détail est en commentaire dans `backend/src/realtime/protocol.ts`, et les messages reçus sont validés par zod.

| Navigateur → serveur | Effet |
|---|---|
| `{type: "auth", token}` | Premier message, puis avant chaque expiration du token |
| `{type: "subscribe", channelId}` | Recevoir les messages d'un salon |
| `{type: "unsubscribe", channelId}` | Ne plus les recevoir |

| Serveur → navigateur | Sens |
|---|---|
| `{type: "ready", expiresAt}` | Token accepté (au début et à chaque renouvellement) |
| `{type: "subscribed", channelId}` | Abonnement actif : tout message publié à partir de maintenant arrivera |
| `{type: "error", code, channelId}` | `channel_not_found` (pas membre ou salon inexistant, même réponse que l'API REST), `unavailable` (community ou Redis en panne, réessayer), `too_many_subscriptions` |
| `{type: "message.created" \| "message.updated" \| "message.deleted", message}` | Les événements de messaging, transmis tels quels |

| Code de fermeture | Cause | Réaction du front |
|---|---|---|
| 4000 | Message illisible (pas du JSON, type inconnu, message binaire) | Reconnexion progressive |
| 4001 | Pas de token après 5 s, token invalide ou expiré, autre utilisateur au renouvellement | Nouveau token, puis reconnexion immédiate (ou arrêt si la session est terminée) |
| 1001 | Arrêt du service (mise à jour, redémarrage) | Reconnexion progressive |
| 1008 | Le client envoie plus vite que le serveur ne traite | Reconnexion progressive |
| 1009 | Message de plus de 4 Ko | Reconnexion progressive |
| 1013 | Clés publiques d'auth indisponibles | Reconnexion progressive |

### 2.3 Authentification et droits
* **Le token part dans le premier message, jamais dans l'URL** : les URL finissent dans les logs (gateway, proxys, historique du navigateur). Le navigateur ne permet pas d'envoyer un en-tête `Authorization` avec un WebSocket. Sans token au bout de 5 s, la connexion est fermée.
* **Vérification locale**, avec les mêmes règles que le middleware HTTP partagé : RS256, émetteur, audience et expiration ([ADR 003](003-jwt-rs256-jwks.md)).
* **Renouvellement sur la connexion ouverte** : une minute avant l'expiration, le front obtient un nouveau token (refresh token) et l'envoie dans un message `auth`. Le serveur vérifie qu'il s'agit du même utilisateur. Sans renouvellement, la connexion est fermée (4001) à l'expiration : un utilisateur déconnecté ne garde pas le direct.
* **Appartenance vérifiée auprès de community** à chaque abonnement, puis **revérifiée à chaque renouvellement** : un membre qui quitte une communauté (ou en est retiré) cesse de recevoir ses messages au plus tard 5 minutes après.
* **Pas de contrôle de l'en-tête `Origin`** : il protège les connexions authentifiées par un cookie, qu'un autre site pourrait ouvrir à l'insu de l'utilisateur. Ici, il faut envoyer le token soi-même, ce qu'un autre site ne peut pas faire.

### 2.4 Aucun message perdu
Redis pub/sub ne garde rien : un événement publié pendant que personne n'écoute est perdu. La base reste donc la source de vérité, et le WebSocket ne fait que notifier.
1. Le serveur n'envoie `subscribed` qu'une fois l'abonnement Redis actif.
2. À chaque `subscribed` (ouverture du salon, puis après chaque reconnexion), le front recharge la dernière page par REST. Tout message est donc soit dans cette page, soit reçu en direct ensuite.
3. Un événement peut arriver pendant ce rechargement, alors que la page a été lue avant lui. Le front applique donc les changements reçus pendant le rechargement une seconde fois, par-dessus la page. Sans cela, la fusion effacerait de l'écran un message tout juste reçu.

### 2.5 Pannes et limites
| Situation | Comportement |
|---|---|
| Redis en panne | messaging répond normalement (201) et journalise l'événement non publié ; realtime répond 503 sur `/ready`. Les deux se reconnectent seuls, et realtime se réabonne à ses salons. |
| community en panne | Abonnement refusé (`unavailable`), le front réessaie après 5 s. Au renouvellement du token, les abonnements existants sont gardés. |
| Redémarrage de realtime | Fermeture 1001, puis reconnexion du front après 1, 2, 4… jusqu'à 30 s, avec une part de hasard pour étaler les reconnexions. Le serveur laisse 2 s aux navigateurs pour répondre, puis coupe : sinon un seul client muet bloquait l'arrêt au-delà des 10 s de Docker. |
| Connexion morte (veille, wifi perdu) | Ping toutes les 30 s : une connexion qui n'a pas répondu au précédent est coupée. La gateway attend 90 s avant de couper une connexion silencieuse. |
| Client abusif | Messages de 4 Ko au plus, 50 salons par connexion, 32 messages en attente de traitement, 1 Mo en attente d'envoi vers un client trop lent. |

### 2.6 Montée en charge
* N'importe quelle instance peut servir n'importe quel client : chacune s'abonne aux salons de ses propres connexions. Un test d'intégration le vérifie avec deux instances.
* Le hub reçoit un événement une fois par instance, puis le copie à chacune de ses connexions : 100 personnes dans un salon sur une instance = 1 abonnement Redis.
* Métriques Prometheus : `realtime_connections`, `realtime_subscribed_channels`, `realtime_events_delivered_total`. L'alerte `ServiceDown` couvre le service.

## 3. Alternatives écartées
* **Garder le polling** : 20 requêtes par minute et par utilisateur, et jusqu'à 3 s de délai ([ADR 009](009-polling-before-websocket.md)).
* **Token dans l'URL (`/ws?token=…`)** : plus simple, mais le token finirait dans les logs.
* **Authentification par cookie** : le front garde ses tokens en mémoire et dans `localStorage`. Un cookie imposerait aussi de vérifier `Origin` contre les connexions ouvertes par un autre site.
* **Socket.IO** : salons et reconnexion intégrés, mais un protocole propre à la bibliothèque et une dépendance de plus dans le front. `ws` et un protocole JSON de trois messages suffisent.
* **Server-Sent Events** : un seul sens, et `EventSource` ne permet pas d'envoyer un en-tête : le token devrait passer dans l'URL.
* **WebSocket dans messaging** : les connexions ouvertes (à état) et l'API REST (sans état) ne montent pas en charge de la même façon, et chaque redémarrage de messaging couperait toutes les connexions.
* **Un abonnement Redis par connexion** : plus simple, mais 1 000 connexions dans un salon feraient 1 000 abonnements et 1 000 copies de chaque événement dans Redis.
* **Redis Streams** (événements conservés et relus) : permettrait de rejouer les événements manqués, au prix de la gestion des consommateurs. Le rechargement de la dernière page par REST couvre déjà ce rattrapage.

## 4. Conséquences
**Positives**
* Un message apparaît chez les autres membres en environ 150 ms (mesuré dans deux navigateurs sur une machine de développement, requête d'envoi comprise), contre 3 s au plus avant.
* Aucune requête quand rien ne change.
* Les API REST de messaging n'ont pas changé ; le front charge toujours l'historique par REST.
* Une panne du temps réel dégrade l'application (plus de direct, indicateur « Reconnexion… ») sans l'empêcher de fonctionner.

**Négatives et évolutions**
* Deux composants de plus à faire tourner : `realtime` et Redis.
* Un message publié pendant une panne de Redis n'arrive pas en direct : il apparaît au prochain rechargement du salon (changement de salon ou reconnexion). Évolution : quand Redis revient, fermer les connexions avec 1013 pour que les navigateurs se reconnectent et rattrapent.
* Un membre retiré d'une communauté reçoit encore ses messages jusqu'à 5 minutes (durée du token). Évolution : un événement `member.removed` publié par community.
* Un seul Redis : à très grande échelle, Redis Cluster (pub/sub partitionné, `SSUBSCRIBE`) ou NATS.
* La présence en ligne et « est en train d'écrire » (US-34) restent conçues dans l'[ADR 009](009-polling-before-websocket.md) : elles passeront par la même connexion, sans rien stocker pour « en train d'écrire ».
