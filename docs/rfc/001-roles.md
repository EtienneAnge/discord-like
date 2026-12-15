# RFC 001 : Rôle administrateur

* **Statut :** Proposée, non développée
* **User story :** US-16
* **Service concerné :** community

## Besoin
Le propriétaire est seul à pouvoir gérer les salons. Il doit pouvoir nommer des administrateurs qui les gèrent avec lui.

| Action | Propriétaire | Administrateur | Membre |
|---|---|---|---|
| Lire, écrire dans les salons | ✅ | ✅ | ✅ |
| Créer, renommer, supprimer un salon | ✅ | ✅ | `403` |
| Renommer, supprimer la communauté | ✅ | `403` | `403` |
| Nommer ou retirer un administrateur | ✅ | `403` | `403` |

## Données
```sql
ALTER TABLE community_members
  ADD COLUMN role text NOT NULL DEFAULT 'member' CHECK (role IN ('admin', 'member'));
```
Le propriétaire reste défini par `communities.owner_id` : une seule source de vérité, donc toujours exactement un propriétaire.

## API
| Route | Effet |
|---|---|
| `PUT /communities/:id/admins/:userId` | Nomme un administrateur. `204`, même s'il l'est déjà. `404` si la personne n'est pas membre, `400` si c'est le propriétaire |
| `DELETE /communities/:id/admins/:userId` | Retire le rôle. `204` |
| `GET /communities/:id/admins` | Identifiants des administrateurs, pour tout membre |

`GET /communities/:id/members` ne change pas : il renvoie une liste d'identifiants, la transformer en objets casserait le front. Dans le code, les routes des salons remplacent `isOwner` par une fonction `canManageChannels` (propriétaire ou administrateur).

## Événements
Aucun. Le rôle est lu en base à chaque requête : un retrait prend effet immédiatement. Le front affiche les boutons d'après `GET …/admins`, rechargé à l'ouverture de la communauté.

## Pannes et cas limites
* Un administrateur qui quitte la communauté perd son rôle : il est porté par sa ligne de `community_members`.
* Rôle retiré pendant que la page est ouverte : le bouton reste visible, l'API répond `403` et le front affiche l'erreur.
* Déploiement sans arrêt : la colonne a une valeur par défaut, l'ancienne version du service l'ignore.

## Alternative écartée
**Permissions fines par salon** (comme Discord) : beaucoup plus de règles et d'écrans, sans besoin exprimé à ce stade.

## Terminé quand
Le tableau des droits ci-dessus est couvert par des tests dans `backend/src/community/app.test.ts`.
