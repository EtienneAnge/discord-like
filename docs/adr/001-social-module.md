# ADR 001 : Architecture du module Social (Amis et Statuts Utilisateurs)

* **Statut :** Accepté
* **Date :** 2026-12-03
* **Auteur :** Mathis Declosmesnil

## 1. Contexte
Le backend REST est structuré sous Node.js / Express / TypeScript (`backend/`). Deux fonctionnalités essentielles doivent être implémentées en parallèle du travail de l'équipe : la gestion des amis (ajout/suppression) et la gestion du statut des profils (`ONLINE`, `IDLE`, `DND`, `OFFLINE` + texte personnalisé).

## 2. Décision
1. **Isolation modulaire :** Tout le code métier est regroupé dans `backend/src/modules/social/` afin d'éviter les conflits Git avec les autres membres.
2. **Pattern Repository (`ISocialRepository`) :** Découplage entre les contrôleurs HTTP et la persistance via une implémentation en mémoire (`InMemorySocialRepository`) avant le branchement sur la base SQL définitive.
3. **Middleware d'authentification interchangeable :** Lecture d'un en-tête `X-User-Id` lorsque `DEV_AUTH_BYPASS=true`, puis bascule vers la validation du JWT partagé avec le module Auth.

## 3. Règles métier
* Impossible de s'ajouter soi-même en ami (`400 Bad Request`).
* Impossible d'envoyer une demande en double ou à un utilisateur déjà ami (`409 Conflict`).
* Seul le destinataire d'une demande peut l'accepter ou la refuser (`403 Forbidden`).
* Statut par défaut : `OFFLINE`, message personnalisé limité à 128 caractères.
