# ADR 008 : Migrations SQL versionnées, lancées par un conteneur dédié

* **Statut :** Accepté
* **Date :** 2026-12-14

## 1. Contexte
Le schéma de chaque base évolue avec le code. Il doit être à jour **avant** que le service démarre, être reproductible sur toutes les machines, et ne pas être modifié par plusieurs processus en même temps quand un service tourne en plusieurs instances.

## 2. Décision
* Le schéma de chaque service est décrit par des **fichiers SQL versionnés** dans `backend/migrations/<service>/`, appliqués par `node-pg-migrate`. Chaque fichier a une partie `Up` et une partie `Down`.
* `node-pg-migrate` note les migrations appliquées dans la table `pgmigrations` : relancer la commande n'applique que les nouvelles.
* Dans `docker-compose.yml`, chaque service a un conteneur **`<service>-migrate`** :
  * même image que le service (`build: ./backend`), seule la commande change (`npx node-pg-migrate up -m migrations/<service>`) ;
  * il attend que PostgreSQL soit prêt (`condition: service_healthy`) ;
  * il s'arrête une fois les migrations faites et n'est jamais relancé (`restart: "no"`).
* Le service démarre **seulement si** sa migration a réussi (`condition: service_completed_successfully`).
* Hors Docker : `npm run db:migrate:<service>`.

## 3. Alternatives écartées
* **Migrer au démarrage du service** : avec N instances, N processus modifieraient le schéma en même temps (conflits, verrous) ; un échec de migration laisserait un service démarré sur un schéma incomplet.
* **Synchronisation automatique par un ORM** (`synchronize`) : changements implicites, impossibles à relire, dangereux en production (une colonne renommée peut être supprimée puis recréée, avec ses données).
* **Script SQL d'initialisation unique** : ne gère que la création, pas les évolutions d'une base existante.

## 4. Conséquences
**Positives**
* La migration tourne une seule fois, avant toutes les instances.
* Une migration en échec bloque le démarrage et se diagnostique dans un conteneur dédié (`docker compose logs <service>-migrate`).
* Chaque changement de schéma est relu dans une pull request comme le reste du code.
* Même principe qu'en production : *Job* ou *initContainer* Kubernetes avant le déploiement.

**Négatives et évolutions**
* Le conteneur de migration et le service utilisent **le même rôle PostgreSQL**. À faire : appliquer le moindre privilège avec un rôle de migration (droits sur le schéma) et un rôle de service limité à `SELECT`, `INSERT`, `UPDATE`, `DELETE`, pour qu'une faille dans le service ne puisse pas supprimer de tables.
* Une migration doit rester compatible avec la version précédente du code pendant un déploiement progressif (ajouter une colonne avant de s'en servir, la supprimer seulement quand plus aucune version ne l'utilise).
