---
theme: none
title: Discord-like, présentation du projet
titleTemplate: '%s'
layout: cover
canvasWidth: 1280
aspectRatio: 16/9
colorSchema: light
transition: none
drawings:
  persist: false
fonts:
  provider: none
htmlAttrs:
  lang: fr
qui: Etienne
---

<div>
  <h1>Discord-like</h1>
  <p class="sous-titre">Une messagerie communautaire : des communautés, des salons, des messages en direct et des amis.</p>
</div>
<div class="equipe">
  <span>Etienne, Lisa, Celia, Mathis</span>
  <span>Oral du 16 décembre 2026</span>
</div>

<!--
ETIENNE, 0:00 (15 s)

Bonjour. On est quatre : Etienne, Lisa, Celia et Mathis. On a construit une messagerie communautaire, un Discord simplifié.

On commence par le besoin et l’architecture, puis une démo, puis chacun présente une partie.
-->

---
qui: Etienne
---

# Un groupe crée sa communauté, invite par un code et discute

Pour des groupes d’amis, de joueurs ou d’étudiants.

<div class="colonnes">
<div>
<h2>Livré, utilisable aujourd’hui</h2>
<ul>
  <li>Comptes, par e-mail ou avec Google</li>
  <li>Communautés, codes d’invitation, salons</li>
  <li>Messages en direct, modifiables, avec historique</li>
  <li>Demandes d’amis et statuts</li>
  <li>Thème clair ou sombre, mobile, clavier</li>
</ul>
</div>
<div>
<h2>Conçu et documenté, pas développé</h2>
<ul>
  <li>Rôle administrateur</li>
  <li>Messages privés</li>
  <li>Images et fichiers</li>
  <li>Recherche dans les messages</li>
  <li>Présence automatique et montée en charge</li>
</ul>
</div>
</div>

<!--
ETIENNE, 0:15 (45 s)

Le tri suit une seule question : est-ce que deux personnes peuvent s’en servir pour de vrai ?
Notre critère de fin du MVP : deux utilisateurs créent un compte, l’un crée une communauté, l’autre la rejoint par le code, et ils discutent sans recharger la page.

Tout ce qui n’est pas nécessaire à ce scénario est conçu dans des RFC, assez précises pour qu’une autre équipe les développe.

Source : docs/user-stories.md, docs/implementation-plan.md
-->

---
qui: Etienne
---

# Cinq services derrière une seule entrée, une base chacun sauf realtime

<Architecture />

<!--
ETIENNE, 1:00 (60 s)

Le navigateur ne connaît qu’une adresse : la gateway nginx. Elle route selon l’URL, sans logique métier.

Derrière, cinq services Node.js. Chacun possède ses données et aucun ne lit la base d’un autre. Pourquoi découper ? Les messages font l’essentiel de la charge, l’authentification très peu : on veut pouvoir les faire grandir séparément.

Realtime n’a pas de base : il garde des connexions ouvertes et reçoit les événements par Redis.

Deux flèches en pointillé : messaging et realtime demandent à community si l’utilisateur est membre du salon.

Non dessiné : chaque service lit aussi la clé publique d’auth, Lisa en parle après.

Si on demande « vraiment une base chacun ? » : une base logique et un rôle PostgreSQL par service, dans une seule instance en développement (ADR 002 et 004).

Transition : « Lisa vous montre ce que ça donne. »
-->

---
qui: Lisa et Etienne
---

# Démo : deux comptes, deux navigateurs

| Lisa | Etienne | À regarder |
|---|---|---|
| Crée une communauté et un salon, copie le code | Rejoint avec le code | Les deux sont membres |
| Envoie un message, le modifie | Répond, puis supprime sa réponse | Rien n’est rechargé |
| Ajoute Etienne depuis la liste des membres | Accepte sur la page Amis | La demande, puis l’amitié |
| Passe en thème sombre | Ouvre un salon qui n’existe pas | Un message clair, pas de plantage |
| Arrête `realtime`, puis le relance | Envoie un message pendant la coupure | « Reconnexion… », puis le message arrive |

<!--
LISA, 2:00 (3 min 30), Etienne au 2e navigateur

AVANT L’ORAL
- docker compose up --build déjà lancé, les deux comptes déjà créés et connectés.
- Deux navigateurs différents (ou une fenêtre privée) : la session est dans le localStorage.
- Un terminal ouvert à la racine du dépôt.
- Des captures d’écran prêtes si la démo ne part pas.

PENDANT
1. Communauté, salon, code. (45 s)
2. Messages dans les deux sens, modification, suppression. (60 s)
3. Amis : la liste et les statuts ne sont PAS poussés en direct, seuls les messages le sont. Etienne ouvre la page Amis après l’envoi. (45 s)
4. Thème et salon introuvable. (20 s)
5. Coupure. (40 s)
   docker compose stop realtime
   Le bandeau « Reconnexion… » apparaît. Etienne envoie un message : il part quand même, par REST.
   docker compose start realtime
   La reconnexion attend 1, 2, 4, 8 s… : relancer vite, sinon l’attente est longue. À répéter avant l’oral.

Si on est en retard : sauter l’étape 4.

Transition : « Pour faire tout ça, il faut d’abord savoir qui parle. »
-->

---
qui: Lisa
---

# Chaque service vérifie le JWT lui-même, sans appeler auth

<div class="colonnes large-gauche">
<JwtLocal />
<div class="pile">
<div>
<h2>RS256 : une clé pour signer, une pour vérifier</h2>
<p>Seul auth peut créer un token. Un service compromis ne peut pas en fabriquer.</p>
</div>
<div>
<h2>Ce que ça apporte</h2>
<p>Si auth tombe, les utilisateurs déjà connectés continuent, jusqu’à la fin de leur token.</p>
</div>
<div>
<h2>Ce que ça coûte</h2>
<p>Après une déconnexion, un token reste valable 5 minutes au plus.</p>
</div>
</div>
</div>

<!--
LISA, 5:30 (55 s)

À la connexion, auth signe un JWT avec sa clé privée. Il publie la clé publique à une adresse standard, le JWKS. Les autres services la lisent une fois, la gardent en cache, et vérifient chaque requête sans rien demander à auth.

Le middleware verifyJwt est partagé : algorithme RS256 imposé, émetteur, destinataire et expiration vérifiés.

Écarté : HS256, parce que le secret serait partagé et que chaque service pourrait créer des tokens. Et une session vérifiée par auth à chaque requête, parce qu’auth recevrait autant de trafic que tous les autres réunis.

Si on demande « et si les clés sont introuvables ? » : 503, pas 401. Une panne n’est pas un token invalide.

Source : ADR 003, backend/src/middlewares/verifyJwt.ts
-->

---
qui: Lisa
---

# Un refresh token rejoué coupe toute la session

<RefreshToken />

<div class="colonnes">
<div>
<h2>Refresh token, 30 jours, usage unique</h2>
<ul>
  <li>Échangé contre un nouveau à chaque renouvellement</li>
  <li>La base ne garde que son hash SHA-256</li>
  <li>Un rejeu déclenche l’alerte <code>RefreshTokenReused</code></li>
</ul>
</div>
<div>
<h2>Connexion, 5 essais par minute et par e-mail</h2>
<ul>
  <li>Au-delà : <code>429</code> avec <code>Retry-After</code></li>
  <li>Mots de passe hachés avec argon2</li>
  <li>E-mail inconnu : même réponse, même temps de calcul</li>
</ul>
</div>
</div>

<!--
LISA, 6:25 (65 s)

Le JWT dure 5 minutes. Pour rester connecté, le navigateur garde un refresh token, qui ne sert qu’une fois : chaque renouvellement en donne un nouveau.

Si un token déjà utilisé revient, c’est que deux personnes l’ont : l’utilisateur et un voleur. On ne sait pas lequel est lequel, donc on révoque toute la famille. Il faut se reconnecter.

Côté connexion, 5 essais par minute pour un e-mail. Et pour un e-mail inconnu, on vérifie quand même un faux hash argon2 : le temps de réponse ne dit pas si le compte existe.

Limite à assumer : le compteur est en mémoire. Avec deux instances d’auth, chacune aurait le sien. Prévu dans Redis. Etienne y revient.

Source : ADR 003, backend/src/auth/refreshTokens.ts, loginRateLimit.ts

Transition : « On sait qui parle. Celia montre comment le message voyage. »
-->

---
qui: Celia
---

# Un message est enregistré en base avant d’être annoncé

<TrajetMessage />

<div class="colonnes">
<div class="mesure"><b>150 ms</b><span>d’un navigateur à l’autre</span></div>
<p>Si Redis tombe, l’envoi répond toujours <code>201</code>. On perd le direct, pas le message.</p>
</div>

<!--
CELIA, 7:30 (70 s)

Ana envoie un message en HTTP. Messaging vérifie son JWT, puis demande à community si elle est membre du salon. Si non, 404 : on ne révèle pas que le salon existe.

Le message est écrit dans PostgreSQL, et seulement ensuite publié dans Redis. Un événement n’annonce donc jamais un message qui n’existe pas.

Realtime est abonné aux seuls salons que ses clients regardent. Il transmet à Tom par WebSocket, à travers la gateway.

Les 150 ms (environ) sont mesurées sur une machine de développement, pas en production.

Les envois passent par REST, le WebSocket ne fait que notifier. La base reste la source de vérité.

Si on demande « pourquoi pas le WebSocket dans messaging ? » : les connexions ouvertes et l’API REST ne grandissent pas de la même façon, et chaque redémarrage de messaging couperait tout le monde.

Si on demande « plusieurs instances de realtime ? » : oui, sans affinité, vérifié par un test d’intégration avec deux instances.

Source : ADR 010, backend/src/messaging/events.ts
-->

---
qui: Celia
---

# L’historique se lit aussi vite au début qu’à la fin

<Curseur />

<div class="colonnes large-gauche">

```sql
SELECT … FROM messages
WHERE channel_id = $1
  AND id < $2            -- le plus ancien message affiché
  AND deleted_at IS NULL
ORDER BY id DESC
LIMIT $3;                -- 50 par défaut
```

<div class="pile">
<p><strong>UUIDv7</strong> : l’identifiant commence par la date. Trier par id, c’est trier par date.</p>
<p><strong>Clé (channel_id, id)</strong> : les messages d’un salon sont rangés ensemble.</p>
<p class="note">Sur 500 000 messages, la première page passe de 49 ms à 0,07 ms avec cette clé.</p>
</div>
</div>

<!--
CELIA, 8:40 (50 s)

Pour charger les messages plus anciens, on donne l’id du plus ancien affiché. La base va directement à cet endroit dans l’index.

Avec OFFSET, elle lirait puis jetterait toutes les lignes précédentes. Et un message qui arrive pendant la lecture décalerait les pages : doublons ou trous.

L’UUIDv7 sert de curseur parce qu’il est unique et ordonné. Deux messages peuvent avoir la même date, jamais le même id.

Attention, la mesure compare deux clés primaires, PAS OFFSET et curseur. Avec la clé sur id seul, PostgreSQL parcourait parfois les messages des autres salons : 49 ms. C’est le pire cas mesuré, pas la moyenne.

Source : ADR 006, ADR 004, migration 1797260893074
-->

---
qui: Celia
---

# Après une coupure, la base rend les messages manqués

<Rattrapage />

<div class="colonnes">
<div>
<h2>L’ordre compte</h2>
<ul>
  <li>D’abord l’abonnement devient actif</li>
  <li>Ensuite seulement, la dernière page est rechargée</li>
  <li>Un message est donc dans la page ou reçu en direct</li>
</ul>
</div>
<div>
<h2>Revenir sans tout saturer</h2>
<ul>
  <li>Nouvel essai après 1, 2, 4… jusqu’à 30 s</li>
  <li>Une part de hasard étale les reconnexions</li>
  <li>Connexion morte repérée par un ping toutes les 30 s</li>
</ul>
</div>
</div>

<!--
CELIA, 9:30 (60 s)

Redis pub/sub ne garde rien : un message publié pendant qu’on est coupé n’est jamais renvoyé. C’est la base qui permet de rattraper.

L’ordre est important. On attend que l’abonnement soit actif, puis on recharge la page. Dans l’autre sens, un message arrivé entre les deux serait perdu.

Dernier détail : un événement peut arriver pendant le chargement de la page. Le front l’applique une deuxième fois par-dessus, sinon il disparaîtrait de l’écran.

QUESTION PIÈGE POSSIBLE : « Et si on a manqué plus de 50 messages ? » On ne recharge que la dernière page, donc 50 messages. S’il en manque plus, il reste un trou au milieu tant que le salon n’est pas rouvert : « charger les plus anciens » part du plus vieux message affiché, pas du trou. Correction possible : vider la liste si la page rechargée ne recoupe pas ce qui est affiché.

Source : ADR 010 section 2.4, frontend/src/composables/useMessages.ts

Transition : « Mathis présente l’autre lien entre les gens : l’amitié. »
-->

---
qui: Mathis
---

# La base refuse les doublons, même si deux demandes se croisent

<div class="colonnes large-droite">

| Action | Réponse |
|---|---|
| S’ajouter soi-même | `400` |
| Demande en double ou croisée | `409` |
| Ajouter quelqu’un déjà ami | `409` |
| Accepter à la place du destinataire | `403` |
| Annuler la demande d’un autre | `403` |

<div class="pile">

```sql
-- Une seule demande en attente par paire,
-- quel que soit le sens
CREATE UNIQUE INDEX ON friend_requests (
  LEAST(requester_id, addressee_id),
  GREATEST(requester_id, addressee_id)
) WHERE status = 'PENDING';

-- Une seule amitié par paire : (A, B) = (B, A)
CHECK  (user_a_id < user_b_id),
UNIQUE (user_a_id, user_b_id)
```

<p class="note">Le service vérifie d’abord, pour une erreur claire. La base tranche si deux requêtes arrivent ensemble.</p>
</div>
</div>

<!--
MATHIS, 10:30 (45 s)

Les règles sont simples : pas de demande à soi-même, pas de doublon, seul le destinataire accepte, seul l’émetteur annule.

Le cas intéressant : Ana demande Tom au moment où Tom demande Ana. Les deux vérifications passent, car aucune demande n’existe encore. Sans contrainte SQL, on aurait deux demandes.

L’index unique range les deux identifiants dans l’ordre, donc les deux demandes ont la même clé. La deuxième est refusée, et on traduit l’erreur en 409.

QUESTION PIÈGE POSSIBLE : « Accepter, c’est une transaction ? » Non. On passe la demande à ACCEPTED, puis on crée l’amitié : deux requêtes séparées. Si le service s’arrête entre les deux, la demande est acceptée sans amitié. Il faudrait une transaction dans le repository.

Source : ADR 001, backend/migrations/social/
-->

---
qui: Mathis
---

# Les règles métier ne connaissent ni Express ni PostgreSQL

<Couches />

<div class="colonnes">
<div>
<h2>Pourquoi une interface</h2>
<ul>
  <li>Les règles se testent vite, sans base de données</li>
  <li>Changer de stockage ne touche pas aux règles</li>
</ul>
</div>
<div>
<h2>Même principe dans messaging</h2>
<ul>
  <li>Le service dépend de <code>MessageRepository</code></li>
  <li>C’est ce qui rend possible un passage à ScyllaDB</li>
</ul>
</div>
</div>

<!--
MATHIS, 11:15 (30 s)

Trois couches. Les routes lisent la requête HTTP et la valident. SocialService contient les règles. Il parle à une interface, ISocialRepository, pas à PostgreSQL.

On a deux implémentations : PostgreSQL en service, et une version en mémoire pour les tests.

Les requêtes SQL sont toutes paramétrées, donc pas d’injection.

Source : backend/src/social/social.service.ts, social.repository.ts
-->

---
qui: Mathis
---

# Messages privés : être amis ouvre la conversation

<p><span class="etiquette">Conçu, pas développé (RFC 002)</span></p>

<div class="colonnes">
<div>
<h2>Ce qu’on réutilise</h2>
<ul>
  <li>La table <code>messages</code>, avec l’id de la conversation à la place du salon</li>
  <li>L’historique, la pagination, la modification</li>
  <li>La paire ordonnée : deux amis, une seule conversation</li>
</ul>
</div>
<div>
<h2>Ce qui change</h2>
<ul>
  <li>L’amitié est demandée à social, seulement à la création. Sinon <code>403</code></li>
  <li>Messaging connaît les deux participants : community n’est plus appelé</li>
  <li>Un canal Redis par utilisateur, pour recevoir même conversation fermée</li>
</ul>
</div>
</div>

<p><strong>Si social tombe</strong>, on ne peut plus ouvrir de conversation, mais celles qui existent continuent.</p>

<!--
MATHIS, 11:45 (45 s)

Les messages privés ne sont pas codés, ils sont conçus. La RFC s’appuie sur ce qu’on vient de voir.

Pour ouvrir une conversation, messaging demande à social si les deux sont amis. Une seule fois, à la création. Ensuite il vérifie lui-même que l’utilisateur est un des deux participants.

On réutilise toute la messagerie : même table, mêmes routes, même pagination.

Écarté : une communauté cachée à deux membres. Rien à écrire dans messaging, mais community devrait filtrer ces fausses communautés partout.

Si on demande « et si on retire l’ami ? » : la conversation reste ouverte aux deux. Bloquer quelqu’un est un besoin à part, à traiter avant une ouverture au public.

Source : docs/rfc/002-direct-messages.md

Transition : « Etienne explique comment on surveille tout ça. »
-->

---
qui: Etienne
class: dense
---

# Observabilité

<div class="colonnes large-droite">
<div class="pile">
<div>
<h2>Logs</h2>
<p class="techno">pino</p>
<ul>
  <li>Une ligne JSON par requête</li>
  <li>Même <code>X-Request-Id</code> partout</li>
  <li>Ni token, ni e-mail, ni message</li>
</ul>
</div>
<div>
<h2>Traces <span class="etiquette">Prévu, pas développé</span></h2>
<p class="techno">OpenTelemetry</p>
<ul>
  <li>Le temps passé par service</li>
  <li>D’ici là, <code>X-Request-Id</code> relie les logs</li>
</ul>
</div>
</div>
<div>
<h2>Métriques et alertes</h2>
<p class="techno">Prometheus (lecture toutes les 15 s)</p>

| Alerte | Seuil | Sens |
|---|---|---|
| Service arrêté | Muet depuis 1 min | Panne |
| Erreurs serveur | Plus de 5 % de 5xx | Bug ou dépendance en panne |
| Lenteur | p95 au-dessus de 1 s | Service saturé |
| Token rejoué | Dès le premier cas | Session peut-être volée |
| Force brute | Plus de 20 échecs/min | Attaque sur les mots de passe |

</div>
</div>

<!--
ETIENNE, 12:30 (30 s)

Trois questions, trois outils. Les métriques disent qu’il y a un problème, les logs disent lequel, les traces diraient où passe le temps.

LOGS : pino écrit du JSON sur la sortie standard. La gateway pose un identifiant, chaque service le reprend, et messaging le transmet à community. L’exemple est sur la slide suivante.

MÉTRIQUES : prom-client expose /metrics dans chaque service : nombre de requêtes et durée, par route et par code. Prometheus les lit toutes les 15 secondes et calcule cinq alertes.

TRACES : pas développées, le dire clairement. On a un identifiant de corrélation, ce n’est pas une trace : il relie les logs, mais ne montre pas la durée de chaque étape. OpenTelemetry est prévu.

À dire honnêtement : les alertes sont visibles dans Prometheus, mais ne préviennent encore personne. Il manque Alertmanager. Pas de Grafana non plus.

p95 au-dessus de 1 s : 5 % des requêtes prennent plus d’une seconde.
Durées avant alerte : 5xx et force brute 5 min, lenteur 10 min. Cela évite d’alerter sur un pic isolé.
Si on demande les sondes : /health, le processus répond ; /ready, sa base répond (Redis pour realtime).

Source : ADR 007, docs/services/observability.md, docker/prometheus/alerts.yml
-->

---
qui: Etienne
---

# Un identifiant suffit pour retrouver l’origine d’une erreur

```bash
docker compose logs | grep 7f3a
```

```json
{"service":"gateway",  "requestId":"7f3a","path":"/channels/42/messages","status":503}
{"service":"messaging","requestId":"7f3a","req":{"method":"POST"},"res":{"statusCode":503}}
{"service":"community","requestId":"7f3a","req":{"method":"GET"},"res":{"statusCode":500}}
```

<ul>
  <li><strong>gateway</strong> : l’envoi du message a échoué, l’utilisateur a reçu <code>503</code></li>
  <li><strong>messaging</strong> : il répond <code>503</code>, car il n’a pas pu vérifier que l’utilisateur est membre</li>
  <li><strong>community</strong> : c’est lui qui a planté, avec une <code>500</code></li>
</ul>

<p class="note">Lignes raccourcies, exemple construit pour la présentation.</p>

<!--
ETIENNE, 13:00 (20 s)

L’alerte « Erreurs serveur » signale messaging. Je prends l’identifiant d’une requête en erreur et je le cherche dans tous les logs.

Trois lignes sortent, une par service. On lit de haut en bas : la gateway renvoie 503, messaging aussi, mais la cause est en dessous, community a répondu 500. C’est là qu’il faut chercher.

Sans identifiant commun, on aurait trois erreurs sans lien entre elles.

Si on demande comment l’identifiant passe de messaging à community : messaging l’ajoute dans l’en-tête X-Request-Id de son appel (backend/src/messaging/membership.ts). L’utilisateur le reçoit aussi dans la réponse.
-->

---
qui: Etienne
---

# À grande échelle, PostgreSQL cède en premier

| | Ce qui sature | Pourquoi | Réponse prévue |
|---|---|---|---|
| **1** | PostgreSQL | Une seule instance pour quatre bases, et les messages grossissent sans fin | Une instance par service, des réplicas, puis ScyllaDB pour les messages |
| **2** | community | Interrogé à chaque lecture ou envoi de message | Plusieurs instances, lectures sur les réplicas |
| **3** | Limite de connexion | Compteur en mémoire, faux dès la 2e instance d’auth | Compteurs dans Redis |
| **4** | Redis et la gateway | Un seul exemplaire de chaque | Redis Cluster ou NATS, plusieurs gateways derrière un load balancer |

<p>Le découpage ne change pas : on ajoute des instances et on change les bases.</p>

<!--
ETIENNE, 13:20 (55 s)

Le premier à céder, c’est PostgreSQL. Aujourd’hui les quatre bases sont dans la même instance, donc une avalanche de messages ralentit aussi la connexion. On sépare les instances, on ajoute des réplicas, puis on déplace les messages vers ScyllaDB, partitionnés par salon et par mois.

Ensuite community : messaging l’appelle à chaque action, avec un délai maximum de 2 secondes. S’il ne répond pas, plus de messages : 503.

L’ordre est notre analyse, on n’a pas fait de test de charge. Le dire si on nous le demande.

Si on demande « pourquoi pas ScyllaDB tout de suite ? » : plus complexe à exploiter, aucun bénéfice au volume d’un MVP. Notre clé (channel_id, id) suit déjà ce modèle.

Source : ADR 002, 004, 010, docs/architecture.md section 4
-->

---
qui: Etienne
---

# Les limites qu’on connaît, et leur correction

| Aujourd’hui | Conséquence | Correction prévue |
|---|---|---|
| Tokens dans le `localStorage` | Lisibles par un script injecté | Refresh token en cookie `HttpOnly` |
| Alertes visibles, jamais envoyées | Personne n’est prévenu | Alertmanager, puis Grafana |
| Pas de traces distribuées | On ne voit pas où passe le temps | OpenTelemetry |
| Communauté supprimée, messages gardés | Données orphelines | Événement `channel.deleted` |
| Membre parti, direct encore ouvert | Reçoit les messages 5 min au plus | Événement `member.removed` |

<!--
ETIENNE, 14:15 (45 s)

On connaît nos limites et elles sont écrites dans les ADR.

La plus importante pour la sécurité : les tokens sont dans le localStorage. Un script injecté pourrait les lire. La suite, c’est un cookie HttpOnly pour le refresh token.

La plus importante pour l’exploitation : brancher Alertmanager.

Les deux dernières viennent du découpage : sans transaction entre services, il faut des événements pour propager une suppression.

Conclusion : le MVP tourne avec une commande, et la suite est écrite. On est prêts pour vos questions.
-->

---
qui: Toute l’équipe
---

# Vos questions

<div class="colonnes">
<div>
<h2>Annexes</h2>
<ul>
  <li><Link to="front">Le front : choix et robustesse</Link></li>
  <li><Link to="cible">L’architecture cible</Link></li>
  <li><Link to="ecartes">Les solutions écartées</Link></li>
  <li><Link to="rfc">Les autres RFC</Link></li>
  <li><Link to="historique">Le projet commit par commit</Link></li>
</ul>
</div>
<div>
<h2>Dans le dépôt</h2>
<ul>
  <li>10 décisions d’architecture dans <code>docs/adr</code></li>
  <li>4 fonctionnalités conçues dans <code>docs/rfc</code></li>
  <li>Une page par service dans <code>docs/services</code></li>
  <li>User stories et plan d’implémentation</li>
</ul>
</div>
</div>

<!--
TOUS, 15:00 (30 min de questions)

Les annexes sont cliquables. Touche G puis le numéro de la slide pour y aller directement.

Chaque membre peut être interrogé sur la partie d’un autre.
-->

---
routeAlias: front
class: dense
---

# Le front : Vue 3, et une interface qui survit aux pannes

| Attente | Réponse |
|---|---|
| Mise à jour sans recharger | Un seul WebSocket pour toute l’application, repli sur REST |
| Pas de code copié | Logique dans des composables (`useMessages`, `useRealtime`…), affichage dans les composants |
| Thèmes | Clair, sombre ou système, mémorisé, sans flash au chargement |
| Responsive | Sous 600 px : liste des salons, puis salon en plein écran |
| Accessibilité | Boutons nommés (ARIA), focus visible, erreurs annoncées |
| Ressource introuvable | Page 404, et états dédiés pour une communauté ou un salon |
| API en panne | Erreur affichée, saisie conservée, jamais d’écran blanc |

<!--
ANNEXE. Réponses aux attentes du cours Cloud Front.

Une seule demande de renouvellement du token part, même si plusieurs requêtes expirent ensemble.

Toutes les erreurs d’API ont le même format (problem+json) : un seul endroit les traduit, composables/api.ts.

Les composants n’utilisent que des variables CSS sémantiques : changer de thème change un attribut sur <html>.
-->

---
routeAlias: cible
---

# L’architecture cible garde le même découpage

<ArchitectureCible />

<p class="note">Conçue, pas développée. Kubernetes lancerait les services avec les sondes <code>/health</code> et <code>/ready</code>, et les migrations dans des Jobs.</p>

<!--
ANNEXE. Encadré en couleur : ce qui change côté données.

Migration vers ScyllaDB sans interruption : écrire dans les deux bases, recopier l’historique, basculer les lectures, arrêter l’écriture dans PostgreSQL.

Source : docs/architecture.md section 4, docs/implementation-plan.md phase 4
-->

---
routeAlias: ecartes
---

# Les solutions écartées, et pourquoi

| Choix | Écarté | Raison |
|---|---|---|
| Microservices | Monolithe modulaire | Tout grandit ensemble, une panne emporte tout |
| JWT RS256 | HS256 à secret partagé | Chaque service pourrait créer des tokens |
| PostgreSQL | MongoDB | Contraintes et transactions moins naturelles |
| nginx | Kong, Traefik, gateway Express | Une pièce de plus, sans besoin au-delà du routage |
| UUIDv7 | UUIDv4, entiers | Pas d’ordre chronologique, ou identifiants devinables |
| WebSocket | Polling, Server-Sent Events | 20 requêtes par minute à vide, ou un seul sens |
| Redis pub/sub | Redis Streams | Recharger la dernière page suffit à rattraper |

<!--
ANNEXE. Références : ADR 002, 003, 004, 005, 006, 010.

Le polling a été livré d’abord (ADR 009), toutes les 3 secondes, puis remplacé par le WebSocket (ADR 010).
-->

---
routeAlias: rfc
---

# Trois autres fonctionnalités prêtes à développer

| RFC | Idée principale | Point d’attention |
|---|---|---|
| **001** Rôle administrateur | Une colonne `role` sur les membres. Les admins gèrent les salons | Le propriétaire reste défini à un seul endroit |
| **003** Images et fichiers | Le navigateur envoie le fichier directement au stockage S3, par lien signé de 5 min | 10 Mo et 5 fichiers au plus, SVG refusé |
| **004** Recherche | Index plein texte PostgreSQL d’abord, puis un service dédié avec OpenSearch | On change au-delà de 500 ms au 95e percentile, ou avec ScyllaDB |

<!--
ANNEXE. Chaque RFC décrit le besoin, les données, l’API, les pannes, l’alternative écartée et le critère de fin.

Source : docs/rfc/
-->

---
routeAlias: historique
class: dense
---

# Deux semaines, du premier commit au temps réel

| Dates | Etienne | Lisa | Celia | Mathis |
|---|---|---|---|---|
| **2 au 4 déc.** | Socle Express, API des communautés | Inscription, argon2 | Table des messages | |
| **7 au 9 déc.** | API des salons | JWT, Google, refresh tokens, limite d’essais | | |
| **10 au 12 déc.** | Découpage en services, gateway | Front : connexion, profil, membres | Repository des messages | ADR du service social |
| **13 et 14 déc.** | Logs, Prometheus, front des salons et messages, ADR | Page Amis, statuts, Google dans le front | API des messages, pagination | Service social complet |
| **15 déc.** | RFC, CI, tests de community | | Service realtime, Redis, WebSocket dans le front | |

<!--
ANNEXE. Tiré de git log sur main.

Pour retrouver un travail : git log --author=<nom> --oneline
-->
