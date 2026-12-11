# RikiDash

Dashboard web qui suit le compte de trading **MoonX** (trades passés avec l'IA via le connecteur MCP de MoonX) : indicateurs du trading, solde, positions en cours, résultat de la semaine et du mois, calendrier jour par jour, résultat par stratégie et par marché.

Deux versions :
- **le site public** (GitHub Pages), celui que les visiteurs voient. Les montants y sont une **simulation** : le visiteur choisit un capital de départ (1 200 à 40 000 USDT) et voit ce que les résultats réels du compte, en %, auraient donné avec ce capital. Les % sont ceux du compte réel ;
- **la version admin**, sur ton PC uniquement : tes vrais montants, plus la page **Parrainage** (e-mails des filleuls et commissions saisis à la main). Voir plus bas.

> Le vrai solde n'est publié nulle part : sur GitHub, le script tourne avec `--public` et ramène tous les montants du fichier publié à un capital de départ de 1 000 USDT (les % restent exacts). Le bouton « Masquer les montants » n'existe que dans la version admin.

## Comment ça marche

1. Chaque jour, dès que possible après 18 h (heure suisse ; GitHub peut avoir du retard), une tâche GitHub Actions lance `scripts/fetch_moonx.py` : une seule lecture MoonX par jour. Une modification du site le republie sans interroger MoonX ; le bouton « Run workflow » (onglet Actions) force une mise à jour immédiate.
2. Le script se connecte au **connecteur MCP de MoonX** (`https://api.moon-x.io/mcp`) et lit, en **lecture seule**, le solde, les positions ouvertes, l'historique des trades et, si le connecteur le propose, les dépôts et retraits. Il écrit ensuite `data/dashboard.json`.
3. Le site est publié sur GitHub Pages. Les pages ne lisent que ce fichier : le navigateur ne parle jamais à MoonX.

La clé MoonX est dans les **secrets chiffrés du dépôt GitHub**. Elle n'est ni dans le code, ni dans le fichier de données, ni dans le navigateur.

> **Attention, deux points importants :**
> - La clé du connecteur MoonX **permet de passer et fermer des ordres** (pas de retirer de l'argent). Le script refuse d'appeler tout outil d'action, mais si ton compte GitHub était piraté, la clé le serait aussi : **active la double authentification sur GitHub**. Tu peux révoquer la clé à tout moment depuis MoonX.
> - Avec GitHub Pages, le site et ses données (solde, positions, trades) sont **publics** pour qui connaît l'adresse.

## Pages

| Page | Contenu |
|---|---|
| **Accueil** | Trades gagnants, profit factor, jours gagnants, trades fermés ; solde (ou valeur simulée) et équité, résultat de la semaine et du mois, positions ouvertes, courbe du résultat cumulé (1S à Tout, en USDT ou en %), bilan de la semaine jour par jour, derniers trades fermés |
| **Calendrier** | Résultat de chaque jour (vert / rouge), résumé par semaine, total du mois ; clic sur un jour = ses trades |
| **Stratégies** (`marches.html`) | Résultat de chaque stratégie de l'agent (S1 Crypto, S2 Or & indices, S3 Forex, S4 Dip Multi, S5 Index Dip, S6 Nikkei Trend, reconnue d'après l'actif) puis par actif, sur la semaine, le mois, 3 mois ou tout l'historique ; clic sur une stratégie = filtre, clic sur une carte = ses trades |
| **Parrainage** (version admin seulement) | Filleuls (e-mails partiellement masqués), commissions par mois, formulaire de saisie, modification et suppression |

Sur chaque page, le bouton **« Masquer les montants »** (icône œil) remplace les montants en USDT par « ••• » et ne laisse que les %, pour filmer ou faire des captures sans dévoiler la taille du compte. Le choix est mémorisé dans le navigateur.

Les jours et les semaines (du lundi au dimanche) sont comptés en **heure suisse**. Les pourcentages sont calculés sur le capital de départ de la période, reconstitué à partir du solde actuel moins les résultats réalisés depuis. MoonX ne fournit pas l'historique des dépôts : un dépôt ou un retrait fausserait ces pourcentages.

## Fichiers

| Fichier | Rôle |
|---|---|
| `index.html`, `calendrier.html`, `marches.html` | Les pages publiques |
| `parrainage.html`, `js/parrainage.js` | Page Parrainage (version admin, jamais publiée) |
| `css/style.css` | Style commun (couleurs MoonX en variables en haut) |
| `js/layout.js` | Barre latérale, menu mobile, liste des pages (`NAV`) |
| `js/data.js` | Chargement des données, calculs (semaine, mois, jours), formats français et heure suisse |
| `js/app.js` | En-tête commun, bandeau d'information, tableaux de positions |
| `js/accueil.js`, `js/calendrier.js`, `js/marches.js` | Logique de chaque page |
| `js/vendor/chart.umd.min.js` | Chart.js 4.4.7, inclus dans le projet |
| `scripts/fetch_moonx.py` | Récupération MoonX (Python, sans dépendance) |
| `scripts/admin.py`, `RikiDash Admin.bat` | Version admin locale (serveur sur 127.0.0.1:8767) |
| `prive/parrainage.json` | Données du parrainage, créées par la version admin (ignoré par git) |
| `.github/workflows/update-data.yml` | Planification (une récupération par jour, après 18 h) et publication |
| `.env.example` | Modèle de configuration locale |

## Lancer sur ton PC

Il faut seulement Python. Dans le dossier du projet :

```bash
python scripts/fetch_moonx.py --sample
```

```bash
python -m http.server 8766
```

Puis ouvre <http://localhost:8766>. La première commande crée des données d'exemple ; un bandeau le rappelle en haut de la page.

### Brancher ton vrai compte MoonX

1. Sur MoonX, dans **Account & Security → AI Assistant (MCP)**, génère une clé pour le connecteur (`mcp_…`).
2. Copie `.env.example` en `.env` et colle la clé après `MOONX_MCP_TOKEN=` (la clé seule ou l'adresse complète `https://api.moon-x.io/mcp?token=…` ; l'adresse sans `?token=` ne suffit pas).
3. Vérifie ce que le connecteur propose :

```bash
python scripts/fetch_moonx.py --list-tools
```

4. Puis récupère les données :

```bash
python scripts/fetch_moonx.py
```

Le fichier `.env` est ignoré par git : il ne part jamais sur GitHub. En cas de souci, `--dump` enregistre les réponses brutes de MoonX dans `debug/` (également ignoré par git) pour adapter le script.

## Version admin (parrainage)

Double-clique sur **`RikiDash Admin.bat`** dans le dossier du projet. Une fenêtre noire s'ouvre (garde-la ouverte), elle récupère tes données MoonX à jour, puis ton navigateur s'ouvre sur <http://127.0.0.1:8767/parrainage.html>. Le menu contient alors la page **Parrainage** et l'étiquette « Version admin · privée ».

- Saisis l'e-mail du filleul, le mois et la commission reçue, puis **Ajouter**. Un même filleul peut avoir une ligne par mois.
- Les données sont enregistrées dans `prive/parrainage.json`, sur ton PC uniquement (une copie de la version précédente est gardée dans `prive/parrainage.backup.json`). Pense à sauvegarder ce dossier.
- Les e-mails sont toujours affichés partiellement masqués (`jea•••@gmail.com`).
- La page Parrainage n'est jamais publiée : la tâche GitHub la retire du site avant la mise en ligne.

## Mettre en ligne sur GitHub

1. Crée un dépôt **public** vide, par exemple `rikidash`.
2. Dans **Settings → Secrets and variables → Actions** :
   - onglet **Secrets** : ajoute `MOONX_MCP_TOKEN` (la clé MoonX) ;
   - onglet **Variables** (facultatif) : `MOONX_TOOLS` si le choix automatique des outils doit être forcé.
3. Dans **Settings → Pages**, choisis **Source : GitHub Actions**.
4. Envoie le projet sur la branche `main`. La tâche **Actions** se lance, puis le site est en ligne à l'adresse `https://<compte>.github.io/rikidash/`.

## Codes d'erreur affichés

| Code | Signification |
|---|---|
| `AUTH` | MoonX refuse la clé (expirée, révoquée ou mal copiée) |
| `RATE_LIMIT` | Trop de requêtes, nouvel essai au prochain passage |
| `UNAVAILABLE` | MoonX injoignable ou en panne |
| `FORMAT` | Réponse inattendue : le connecteur a changé, le script doit être adapté |
| `CONFIG` | Clé absente ou outil forcé introuvable |

En cas d'erreur, les dernières données connues restent affichées avec un bandeau rouge.
