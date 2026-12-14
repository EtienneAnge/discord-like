# ADR 003 : Authentification par JWT RS256 vérifiés localement (JWKS) et refresh tokens tournants

* **Statut :** Accepté
* **Date :** 2026-12-14

## 1. Contexte
Chaque requête vers community, messaging ou social doit être authentifiée. Avec un découpage en services ([ADR 002](002-microservices-database-per-service.md)), deux écueils sont à éviter :

* appeler auth à **chaque** requête pour valider une session : auth deviendrait un goulet d'étranglement et un point de panne unique ;
* partager un **secret** de signature entre tous les services : un service compromis pourrait fabriquer des tokens valides pour n'importe quel utilisateur.

## 2. Décision

### 2.1 Access token : JWT signé RS256, durée 5 minutes
* Seul auth possède la **clé privée** RSA (secret Docker `auth_private_key`, généré par `npm run keys:auth`). Il signe un JWT avec `sub` (id utilisateur), `iss` (`auth-service`), `aud` (`discord-like-api`) et `exp`.
* Auth publie la **clé publique** sur `GET /auth/.well-known/jwks.json` (avec un `kid` dérivé de la clé, pour permettre une rotation).
* Les autres services vérifient le token **localement** avec le middleware partagé `backend/src/middlewares/verifyJwt.ts` (bibliothèque `jose`) : algorithme imposé `RS256`, `iss` et `aud` vérifiés, `sub` et `exp` obligatoires, 5 s de tolérance d'horloge. Les clés sont téléchargées une fois puis gardées en cache.
* Token absent, invalide ou expiré : `401` avec `WWW-Authenticate: Bearer`. Clés publiques impossibles à obtenir : `503`, pour ne pas confondre une panne avec un token invalide.

### 2.2 Refresh token : opaque, 30 jours, à usage unique
* Valeur aléatoire de 32 octets ; la base n'en stocke que le **hash SHA-256** (`refresh_tokens`).
* `POST /auth/token` (`grant_type=refresh_token`) consomme le token et en rend un nouveau (**rotation**). Tous les tokens issus d'une même connexion partagent un `family_id`.
* **Détection de réutilisation** : présenter un refresh token déjà consommé révoque toute sa famille (le token a probablement été volé) et incrémente la métrique `auth_token_refreshes_total{outcome="reused"}`, qui déclenche l'alerte `RefreshTokenReused`.
* `POST /auth/revoke` révoque la famille à la déconnexion.

### 2.3 Connexion
* Mots de passe hachés avec **argon2**. Pour un e-mail inconnu, on vérifie quand même un hash factice : la réponse prend le même temps et ne révèle pas si le compte existe.
* Limitation à **5 tentatives par e-mail et par minute** (`429` avec `Retry-After`).
* Connexion Google optionnelle (OAuth 2 avec PKCE et paramètre `state`).

## 3. Alternatives écartées
* **Sessions en base + appel à auth à chaque requête** : révocation immédiate, mais auth reçoit autant de requêtes que tous les services réunis.
* **JWT HS256 (secret partagé)** : plus simple, mais chaque service pourrait émettre des tokens.
* **Access token longue durée sans refresh** : un token volé resterait valable des jours, sans moyen de le révoquer.

## 4. Conséquences
**Positives**
* Aucun appel à auth pour authentifier une requête : auth peut tomber sans bloquer les utilisateurs déjà connectés (jusqu'à l'expiration de leur access token).
* Un service compromis ne peut pas fabriquer de tokens.
* Un vol de refresh token est détecté et coupe la session de l'attaquant.

**Négatives et limites connues**
* Un access token reste valable jusqu'à 5 minutes après une déconnexion : c'est le compromis accepté pour éviter un appel à auth par requête.
* Le front garde les tokens dans `localStorage`, lisible par un script injecté (XSS). Évolution prévue : refresh token en cookie `HttpOnly`, `Secure`, `SameSite=Strict`.
* Le compteur de tentatives est en mémoire du processus : avec plusieurs instances d'auth, chaque instance a son propre compteur. Évolution prévue : compteurs dans Redis, partagés par toutes les instances.
* La rotation de la clé de signature n'est pas automatisée : il faudra publier l'ancienne et la nouvelle clé dans le JWKS pendant la durée de vie des tokens.
