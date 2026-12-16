# Présentation orale

Diapositives du projet, faites avec [Slidev](https://sli.dev) : 16 slides pour les 15 minutes, puis 5 annexes pour les questions.

## Lancer

Nécessite Node.js 22.22 ou plus récent.

```bash
cd slides
npm install
npm run dev
```

La présentation s'ouvre sur http://localhost:3030. Une fois installée, elle fonctionne sans connexion : les polices sont incluses.

## Présenter

| Adresse | Usage |
|---|---|
| http://localhost:3030 | Fenêtre à projeter |
| http://localhost:3030/presenter | Notes de chaque orateur, minutage, slide suivante |

Les deux fenêtres restent synchronisées.

| Touche | Effet |
|---|---|
| `→` / `←` | Slide suivante / précédente |
| `F` | Plein écran |
| `O` | Vue d'ensemble |
| `G` | Aller à une slide par son numéro |
| `S` | Changer de style |

## Choisir le style

Quatre styles sont proposés. La touche `S` passe de l'un à l'autre, et le dernier choisi est mémorisé dans le navigateur. On peut aussi ouvrir directement http://localhost:3030/?style=plan.

| Style | Aspect |
|---|---|
| `nuit` | Sombre, accent vert, comme le thème sombre de l'application |
| `affiche` | Blanc, noir et rouge, titres très gras |
| `plan` | Plan d'architecte, traits clairs sur fond bleu |
| `bulles` | Clair et violet, formes arrondies |

Pour fixer le choix du groupe, modifier `STYLE_PAR_DEFAUT` dans `styles/style.ts`.

## Exporter en PDF

Utile en secours si la présentation ne se lance pas le jour de l'oral.

```bash
npx playwright install chromium   # une seule fois
npm run export                    # crée discord-like.pdf, dans le style par défaut
```

## Modifier

| Fichier | Contenu |
|---|---|
| `slides.md` | Texte des slides, et notes des orateurs en commentaire sous chaque slide |
| `components/` | Schémas |
| `styles/themes/` | Un fichier CSS par style |
| `styles/base.css` | Mise en page commune aux quatre styles |
