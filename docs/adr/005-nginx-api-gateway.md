# ADR 005 : nginx comme API Gateway

* **Statut :** Accepté
* **Date :** 2026-12-14

## 1. Contexte
Avec un service par domaine ([ADR 002](002-microservices-database-per-service.md)), le front devrait connaître l'adresse et le port de chaque service, gérer autant d'origines CORS, et les ports internes seraient exposés. Ajouter une instance ou déplacer une route d'un service à l'autre obligerait à modifier le front.

## 2. Décision
Un conteneur **nginx** (`docker/gateway/nginx.conf`) est le **seul point d'entrée** du backend, sur le port `8080`. Il ne contient aucune logique métier.

* **Routage par préfixe d'URL** vers le service propriétaire :

  | Chemin | Service |
  |---|---|
  | `/auth/`, `/users/` | auth |
  | `/communities`, `/channels/` | community |
  | `/channels/:id/messages` | messaging |
  | `/friends`, `/status` | social |

* **Identifiant de corrélation** : nginx reprend l'en-tête `X-Request-Id` du client s'il est bien formé (`[A-Za-z0-9._-]{1,128}`), sinon il en génère un, et le transmet au service ([ADR 007](007-observability.md)).
* **Log d'accès JSON** sans chaîne de requête (elle peut contenir un code OAuth), sans adresse IP ni user agent (données personnelles).
* Les routes `/metrics` des services **ne sont pas exposées** : Prometheus les lit à l'intérieur du réseau Docker.
* Toute autre URL répond `404`. `GET /health` répond directement, sans dépendre d'un service.
* Le front n'utilise qu'une adresse (`VITE_API_URL`, par défaut `http://localhost:8080`).

Les messages vivent sous `/channels/:id/messages` mais appartiennent à messaging, alors que `/channels/` appartient à community. Leur route est donc une expression régulière, que nginx fait passer avant les préfixes :

```nginx
location ~ ^/channels/[^/]+/messages(/|$) { proxy_pass http://messaging:3002; }
location /channels/                       { proxy_pass http://community:3001; }
```

## 3. Alternatives écartées
* **Appels directs du front vers chaque service** : solution de départ, abandonnée pour les raisons du contexte.
* **Gateway applicative (Express, Kong, Traefik)** : plus de fonctionnalités (authentification centralisée, plugins) mais une pièce de plus à développer ou à configurer. nginx est léger, éprouvé et suffit à du routage.
* **Vérifier le JWT dans la gateway** : centraliserait l'authentification, mais chaque service doit de toute façon connaître l'utilisateur ; la vérification locale par service ([ADR 003](003-jwt-rs256-jwks.md)) évite qu'un service soit exposé sans protection si on contourne la gateway.

## 4. Conséquences
**Positives**
* Le front ne dépend que d'une adresse ; l'organisation interne peut changer sans le modifier.
* Les services ne sont plus censés être appelés directement (leurs ports restent publiés en développement pour le débogage).
* Un seul endroit pour ajouter TLS, compression, limites de taille ou de débit.

**Négatives et évolutions**
* La gateway est un point de passage unique : en production, plusieurs instances derrière un load balancer.
* À ajouter en production : terminaison TLS (`https://` et `wss://`), `limit_req` (débit par IP) en première ligne contre l'abus.
* Le passage des WebSocket (`/ws`, en-têtes `Upgrade`) vers le service temps réel est en place ([ADR 010](010-websocket-realtime.md)).
* Le CORS est encore géré par chaque service ; servir le front et l'API sous la même origine via la gateway le rendrait inutile.
