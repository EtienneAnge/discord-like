# Observabilité

Code commun à tous les services, dans `backend/src/observability/`. Choix et alternatives : [ADR 007](../adr/007-observability.md).

## Sondes

Chaque service expose `GET /health` (le processus répond) et `GET /ready` (sa base répond, ou Redis pour realtime).

## Logs

Une ligne JSON par événement sur la sortie standard, et une par requête (`info`, `warn` pour les 4xx, `error` pour les 5xx). Niveau réglable avec `LOG_LEVEL`.

```bash
docker compose logs -f auth community messaging social realtime gateway   # avec Docker
npm run dev:auth | npx pino-pretty                                        # sans Docker, sortie lisible
```

Aucune donnée privée : ni en-têtes, ni paramètres d'URL, ni IP, ni e-mails, ni mots de passe, ni tokens. Les utilisateurs sont identifiés par `userId` seulement.

## Identifiant de corrélation

La gateway fixe `X-Request-Id` (ou garde celui du client s'il est valide) et le transmet. Chaque service l'écrit dans `requestId` sur chaque ligne de log et le renvoie dans la réponse. Messaging le transmet aussi à community quand il vérifie l'appartenance à un salon. Pour suivre une requête :

```bash
docker compose logs | grep <id>
```

## Métriques

Chaque service expose `GET /metrics` au format Prometheus. La gateway ne route pas cette adresse : `curl http://localhost:3003/metrics`.

| Métrique | Service |
|---|---|
| `http_requests_total`, `http_request_duration_seconds` (par méthode, motif de route et code) | tous |
| Processus : CPU, mémoire, boucle d'événements | tous |
| `auth_login_attempts_total`, `auth_registrations_total`, `auth_token_refreshes_total` (par résultat ; `reused` doit rester à 0) | auth |
| `realtime_connections`, `realtime_subscribed_channels` (= abonnements Redis), `realtime_events_delivered_total` | realtime |

## Prometheus

Démarré par `docker compose up` sur http://localhost:9090. Il lit chaque service toutes les 15 s et garde 15 jours d'historique. Configuration dans `docker/prometheus/`.

- **Graph** : interroger les métriques, par exemple `sum by (service) (rate(http_requests_total[5m]))` (requêtes par seconde).
- **Status > Targets** : chaque service doit être `UP`.
- **Alerts** : service arrêté, plus de 5 % de 5xx, requêtes lentes, refresh token réutilisé, force brute sur la connexion. Visibles seulement dans l'interface : pas encore d'Alertmanager, donc pas de notification.

Pour ajouter un service : `scrape_configs` dans `docker/prometheus/prometheus.yml`. Grafana n'est pas encore en place.
