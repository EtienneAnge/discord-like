# ADR 007 : Observabilité : logs JSON corrélés, métriques Prometheus et alertes

* **Statut :** Accepté (traces distribuées : conçues, non développées)
* **Date :** 2026-12-14

## 1. Contexte
Une requête traverse la gateway puis un ou plusieurs services (ex. messaging → community). Quand un utilisateur signale une erreur, il faut retrouver ce qui s'est passé dans chaque service, savoir si le problème est isolé ou général, et être prévenu **avant** les utilisateurs. Les logs ne doivent pas exposer de données personnelles ni de secrets.

## 2. Décision
Le code est commun à tous les services (`backend/src/observability/`), chaque service l'installe en premier middleware.

### 2.1 Logs structurés (pino)
* Une ligne **JSON** par événement sur la sortie standard (`docker compose logs <service>`), avec le nom du service, la méthode, la route, le code de réponse et la durée.
* Niveau selon le résultat : `info` pour une réussite, `warn` pour une erreur client (4xx), `error` pour une erreur serveur (5xx).
* **Masquage** systématique : mots de passe, tokens, en-tête `Authorization`, cookies, e-mails. Les erreurs de base de données sont réduites à leur message (le champ `detail` de PostgreSQL peut contenir un e-mail). Le contenu des messages n'est jamais journalisé, seulement leurs identifiants.
* Les sondes (`/health`, `/ready`, `/metrics`), appelées toutes les quelques secondes, ne sont pas journalisées.

### 2.2 Identifiant de corrélation
* La gateway fixe `X-Request-Id` ([ADR 005](005-nginx-api-gateway.md)) ; chaque service le reprend s'il est bien formé (sinon il en génère un), l'écrit dans **toutes** ses lignes de log et le renvoie dans la réponse.
* Le format est vérifié (`[A-Za-z0-9._-]{1,128}`) : un client ne peut pas injecter de fausses lignes JSON dans les logs.
* Avec cet identifiant, on retrouve tous les logs d'une même requête, gateway et services compris.

### 2.3 Métriques et alertes (Prometheus)
* Chaque service expose `GET /metrics` : `http_requests_total` et `http_request_duration_seconds` (par méthode, **route Express** et code), plus les métriques du processus Node.js. Les métriques métier d'auth s'y ajoutent (`auth_login_attempts_total`, `auth_registrations_total`, `auth_token_refreshes_total`).
* La route est le motif (`/communities/:id`), pas l'URL réelle : le nombre de séries reste borné.
* Prometheus lit chaque service toutes les 15 s (`docker/prometheus/prometheus.yml`) et évalue les alertes de `docker/prometheus/alerts.yml` :

  | Alerte | Condition |
  |---|---|
  | `ServiceDown` | un service ne répond plus à Prometheus |
  | `HighServerErrorRate` | plus de 5 % de réponses 5xx pendant 5 min |
  | `SlowRequests` | 95e percentile au-dessus de 1 s pendant 10 min |
  | `RefreshTokenReused` | un refresh token volé a été réutilisé ([ADR 003](003-jwt-rs256-jwks.md)) |
  | `LoginBruteForce` | plus de 20 échecs de connexion par minute |

### 2.4 Sondes de santé
* `GET /health` (*liveness*) : le processus répond. Sinon, l'orchestrateur le redémarre.
* `GET /ready` (*readiness*) : la base répond. Sinon, le service ne reçoit plus de trafic, sans être redémarré. Docker Compose s'en sert comme `healthcheck`.

## 3. Alternatives écartées
* **Logs texte** : lisibles à l'œil, mais impossibles à filtrer ou agréger de façon fiable.
* **Pile ELK / Loki dès maintenant** : utile en production pour chercher dans les logs de toutes les instances, mais lourde pour un MVP ; les logs JSON sur la sortie standard sont prêts à y être envoyés tels quels.
* **Métriques par URL réelle** : une série par identifiant de ressource, explosion de la mémoire de Prometheus.

## 4. Conséquences et évolutions
* Un incident se diagnostique en partant d'une alerte, puis d'un `requestId` dans les logs.
* Les alertes sont évaluées mais **pas encore envoyées** : il manque Alertmanager (vers un canal de discussion ou un e-mail d'astreinte).
* Pas encore de tableau de bord : Grafana branché sur Prometheus.
* Pas de traces distribuées : à terme **OpenTelemetry**, en réutilisant l'identifiant de corrélation, pour voir le temps passé dans chaque service d'une même requête.
* La route de messaging n'est pas encore lue par Prometheus (bloc commenté dans `prometheus.yml`) : à activer avec le service.
