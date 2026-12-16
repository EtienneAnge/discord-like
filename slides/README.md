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

## Exporter en PDF

Utile en secours si la présentation ne se lance pas le jour de l'oral.

```bash
npx playwright install chromium   # une seule fois
npm run export                    # crée discord-like.pdf
```

## Modifier

| Fichier | Contenu |
|---|---|
| `slides.md` | Texte des slides, et notes des orateurs en commentaire sous chaque slide |
| `components/` | Schémas |
| `styles/theme.css` | Couleurs, polices et formes |
| `styles/base.css` | Mise en page |
