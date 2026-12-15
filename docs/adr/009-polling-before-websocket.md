# ADR 009 : Rafraîchissement par polling en attendant le service temps réel (WebSocket)

* **Statut :** Remplacé par l'[ADR 010](010-websocket-realtime.md) le 2026-12-15 : le service WebSocket est livré et le polling retiré. La présence et « est en train d'écrire » (section 2.2) restent conçues ici.
* **Date :** 2026-12-14

## 1. Contexte
L'interface doit se mettre à jour **sans recharger la page** : un message envoyé, modifié ou supprimé par un autre membre doit apparaître de lui-même. La solution cible est une connexion WebSocket ouverte en permanence, mais elle demande un service de plus (connexions à état, bus d'événements entre instances, reconnexion), qui ne tient pas dans le temps du MVP.

## 2. Décision

### 2.1 Livré : polling du salon ouvert
* Le front recharge la **dernière page** du salon ouvert toutes les **3 secondes** (`frontend/src/composables/useMessages.ts`), via l'API REST existante.
* Il fusionne la réponse avec ce qui est affiché : nouveaux messages ajoutés, messages modifiés remplacés, et messages absents de la page supprimés de l'écran.
* Le polling s'arrête quand l'onglet est caché (`document.hidden`) et ne concerne que le salon ouvert.
* Une réponse partie **avant** une action de l'utilisateur (envoi, modification, suppression) est ignorée : elle décrirait le salon sans cette action. Le rafraîchissement suivant est à jour.

### 2.2 Conçu : service `realtime` (WebSocket)
```mermaid
sequenceDiagram
  participant A as Front d'Ana
  participant M as messaging
  participant R as Redis pub/sub
  participant W1 as realtime (instance 1)
  participant W2 as realtime (instance 2)
  participant T as Front de Tom

  T->>W2: WebSocket /ws (JWT) puis subscribe channel 42
  W2->>W2: vérifie le JWT et l'appartenance au salon (community)
  W2->>R: SUBSCRIBE channel:42
  A->>M: POST /channels/42/messages
  M->>M: INSERT
  M->>R: PUBLISH channel:42 {type: message.created, message}
  R-->>W1: (pas d'abonné au salon 42, ignoré)
  R-->>W2: message.created
  W2-->>T: message.created
```

* **Connexion** : `GET /ws` via la gateway (en-têtes `Upgrade`), authentifiée par le JWT ([ADR 003](003-jwt-rs256-jwks.md)) ; à l'expiration du token, le client envoie le nouveau sur la connexion ouverte, sinon le serveur la ferme.
* **Abonnements** : le client s'abonne aux salons qu'il affiche ; le serveur vérifie l'appartenance auprès de community avant d'accepter.
* **Événements** : ceux que messaging produit déjà (`message.created`, `message.updated`, `message.deleted` dans `backend/src/messaging/events.ts`, aujourd'hui seulement journalisés), plus `status.changed` (social) et `typing` (envoyé par le client, jamais stocké).
* **Plusieurs instances** : messaging publie dans Redis pub/sub sur le canal `channel:<id>` ; chaque instance de `realtime` s'abonne aux canaux de ses propres clients. N'importe quelle instance peut donc servir n'importe quel client, sans affinité de session.
* **Reconnexion** : le client se reconnecte avec un délai croissant et aléatoire (1 s, 2 s, 4 s… jusqu'à 30 s), puis recharge la dernière page par REST pour rattraper ce qu'il a manqué. La base reste la source de vérité ; le WebSocket ne fait que notifier.
* **Présence** : chaque connexion rafraîchit une clé Redis `presence:<userId>` avec expiration (30 s), ce qui remplace le statut « en ligne » déclaratif actuel ([ADR 001](001-social-module.md)).

## 3. Alternatives écartées
* **Server-Sent Events** : plus simple (HTTP classique, reconnexion automatique du navigateur) mais un seul sens ; le « est en train d'écrire » demanderait des requêtes séparées. Reste une bonne option de repli si le WebSocket est bloqué par un proxy.
* **Long polling** : moins de requêtes vides que le polling, mais garde aussi des connexions ouvertes, sans les avantages du WebSocket.
* **Ne rien livrer avant le WebSocket** : l'interface ne se mettrait pas à jour seule, exigence du projet non remplie.

## 4. Conséquences
**Positives (polling)**
* Aucun nouveau service : l'exigence « mise à jour sans rechargement » est remplie pour les messages avec l'API REST existante.
* Le front et le backend de messaging n'auront pas à changer d'API lors du passage au WebSocket : seul le déclencheur du rechargement change.

**Négatives (polling)**
* Charge : un utilisateur connecté envoie 20 requêtes par minute même si rien ne change. Acceptable pour le MVP, intenable à grande échelle : c'est la première raison de développer `realtime`.
* Jusqu'à 3 s de délai avant de voir un message.
* Seuls les messages du salon ouvert sont à jour : la liste des salons, des membres et les statuts ne se rafraîchissent pas seuls.
