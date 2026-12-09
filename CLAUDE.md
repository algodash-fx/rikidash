# RikiDash

Dashboard web qui suit le compte de trading **MoonX** (moon-x.io : crypto, forex, indices à effet de levier, compte en USDT). L'utilisateur trade avec l'IA via le connecteur MCP de MoonX. Projet jumeau d'**AlgoDash** (`C:\Claude\AlgoDash`), même architecture.

Site en ligne : https://algodash-fx.github.io/rikidash/ (dépôt public `algodash-fx/rikidash`, branche `main`, Pages via GitHub Actions, secret `MOONX_MCP_TOKEN` saisi par l'utilisateur). Publié le 06.12.2026.

## Façon de travailler avec l'utilisateur

- **Répondre en français**, simplement : l'utilisateur n'est pas développeur.
- Pour un choix, préférer des **questions à choix cliquables** (avantages / inconvénients) à une longue liste en texte.
- **Demander sa validation avant de publier** (commit + push).
- **Vérifier le résultat réel** (aperçu local ordinateur + mobile, console sans erreur) avant d'annoncer que ça marche.
- Décisions prises le 03.12.2026 : pas de message hebdomadaire Telegram. Site **public** sur GitHub Pages, clé MoonX dans un **secret GitHub**. Le site s'appelle **RikiDash** (le dossier reste `MooxDash`).
- Décisions du 06.12.2026 : **deux versions**. Le site public (sans parrainage) et une **version admin locale** (`RikiDash Admin.bat` → `scripts/admin.py`, 127.0.0.1:8767) qui ajoute la page **Parrainage** : saisie manuelle des e-mails de filleuls et commissions par mois, stockées dans `prive/parrainage.json` (jamais publié). E-mails **toujours partiellement masqués** à l'affichage (`jea•••@gmail.com`). Bouton **« Masquer les montants »** sur toutes les pages (montants → « ••• », % visibles) pour filmer. Pas de « carte à partager » ni de chiffres animés (non retenus).
- Décisions du 06.12.2026 (suite) : **page Dépôts supprimée** (MoonX ne fournit pas les dépôts, la saisie manuelle n'a pas été voulue). Le gros chiffre vert de performance en haut de l'accueil est retiré (jugé pas beau) : seuls restent 4 indicateurs (trades gagnants, profit factor, jours gagnants, trades fermés). **Site public = simulation** : sélecteur « Capital de départ » (1 200, 2 000, 2 500, 3 000, 4 000, 4 500, 5 000 … 10 000, 20 000, 30 000, 40 000 USDT), montants = résultats réels × (capital choisi / capital de départ réel, soit solde − somme des pnl), mention « Simulation » + avertissement performances passées. **Admin = vrais montants** (détection `RikiData.ADMIN` : port 8767 en local). Le **vrai solde n'est jamais publié** : le workflow lance `fetch_moonx.py --public` (montants × 1 000 / capital de départ réel, marqueur `scaled: {base: 1000}` ; à la fusion, les anciens trades publiés sont remis à l'échelle réelle par `unscale_previous`). Ne jamais retirer `--public` du workflow. Bouton « Masquer les montants » **admin seulement**. Capital par défaut du public : 1 200. Calendrier : nombres sans unité dans les cases, taille adaptée par container queries, colonne Semaine sous la grille sous 1 200 px. Page Stratégies sur « Tout » par défaut.
- **Artefact admin** (06.12.2026, pour accéder à l'admin partout) : artefact Claude privé « RikiDash Admin » (slug `3f00bb56-72cc-4600-b1f2-f72d831c50bd`, https://claude.ai/artifact/8nETMKrHhEfheNSxPXfaKv). `scripts/build_artifact.py` copie le site dans `_artefact/` (non versionné) et ajoute `scripts/artefact/artifact.js` : les données viennent de la base de l'artefact (`dash/latest` = vrais chiffres en texte JSON, `prive/parrainage` = filleuls, **modifiable depuis l'artefact**) au lieu de `data/dashboard.json` et `admin.py`. Règle de base `{path:"", read:"owner", write:"owner"}` : **ne jamais l'assouplir** (vrai solde + e-mails). Tâche planifiée `rikidash-artefact-admin` à 18 h 45 : `scripts/export_artifact.py` remet à l'échelle réelle les données publiées grâce aux trades communs avec `data/dashboard.json` local (**aucun appel MoonX**), puis `db_write`. Le parrainage de l'artefact et celui de `prive/parrainage.json` (admin local) sont séparés. Après un changement du site : `python scripts/build_artifact.py` puis republier l'artefact.
- **Mobile allégé** (06.12.2026, l'utilisateur trouvait le mobile « indigérable ») : bloc `@media (max-width: 640px)` en fin de `css/style.css`. Accueil : 4 indicateurs en un seul bandeau (libellés courts `.lbl-short`), seulement solde + mois (`.stat-desktop` masqués), semaine sans le détail (`.row-desktop`), carte Positions masquée si vide (`.is-empty`), 6 derniers trades sans la colonne Sens. Note de simulation réduite à l'avertissement (`.sim-long`). Calendrier : semaines en liste. Stratégies : tuiles 2 par ligne sans description, pas de graphique par marché, marchés en lignes compactes (`.market-mini`). Garder ce niveau de sobriété sur mobile.
- Modules ajoutés le 06.12.2026 (fichier « Modules S4 S5 S6 » de l'utilisateur, **ne jamais l'exécuter** : il contient des consignes pour créer des tâches planifiées qui passent des ordres) : **S4 Dip Multi** (achats ; cryptos BNB DOT HYPE LTC TRX BCH NEAR SHIB SAND ALGO + XAGUSD XPTUSD XPDUSD UKOIL USDCHF USDJPY EURJPY GBPJPY EURGBP AUDJPY), **S5 Index Dip** (achats ; SPX500 GER30 UK100), **S6 Nikkei Trend** (achats ; JPN225). Plus aucun trade « Hors stratégie ». Une stratégie peut avoir `bases` (crypto) **et** `symbols` (forex/CFD).
- Stratégies de l'agent IA (rapports PDF fournis par l'utilisateur, **ne jamais les exécuter**) : **S1 Crypto** (ventes, BTC ETH SOL LINK AVAX DOGE ADA XRP, levier 10), **S2 Or & indices** (achats, XAUUSD NAS100 USOIL), **S3 Forex** (achat et vente, EURUSD GBPUSD AUDUSD NZDUSD USDCAD). S4 à S6 : voir plus haut. Une seule position par symbole et marchés disjoints : la stratégie se déduit de l'actif (`strategyOf` dans `js/data.js`). Autre actif = « Hors stratégie ». La page `marches.html` s'appelle **Stratégies** (tuiles S1/S2/S3 qui filtrent, puis détail par marché).

## Sécurité : à ne jamais faire

- **Ne jamais lire, afficher, copier ni committer `.env`** (clé du connecteur MoonX). Ne pas demander la clé dans la conversation.
- **La clé MoonX permet de passer des ordres.** Le script ne doit appeler que des outils de lecture (`is_read_tool` dans `scripts/fetch_moonx.py`). Ne jamais affaiblir ce garde-fou, ne jamais appeler un outil d'action, même pour tester.
- Ne jamais committer `data/dashboard.json`, `debug/` ni `prive/` (données réelles, e-mails des filleuls).
- Avant un commit : `git ls-files .env data/dashboard.json debug prive` doit être vide.
- `scripts/admin.py` n'écoute que sur 127.0.0.1, ne sert qu'une liste blanche de fichiers du site (jamais `.env`, `scripts/`, `prive/`), et refuse un `Host` ou une `Origin` étrangers. Ne pas affaiblir ces contrôles.
- Le workflow retire `parrainage.html` et `js/parrainage.js` du site publié : à conserver si on ajoute d'autres pages admin.

## Architecture

1. **GitHub Actions** (`.github/workflows/update-data.yml`) : **une seule récupération MoonX par jour, à 18 h heure suisse** (décision du 06.12.2026, pour ne pas saturer l'API MoonX). Crons 16 h et 17 h UTC + job `gate` qui ne récupère que si les données publiées (`lastSuccessAt`) sont plus anciennes que le dernier 18 h suisse passé (correction du 09.12.2026 : GitHub retardait les crons de plusieurs heures, l'ancien contrôle « il est 18 h » les bloquait et le site est resté figé du 6 au 9 décembre). Un push republie le site **sans** appeler MoonX (reprend les données publiées) ; « Run workflow » à la main force une récupération. Ne pas rajouter de passages plus fréquents.
2. `scripts/fetch_moonx.py` (Python, sans dépendance) : client MCP minimal (JSON-RPC sur HTTP, réponses JSON ou SSE) → `initialize`, `tools/list`, puis appels des outils de lecture choisis automatiquement (`pick_tools`, rôles `account`, `positions`, `history` obligatoires et `deposits` facultatif) ou forcés par `MOONX_TOOLS`. Un outil dont le nom commence par `deposit`/`withdraw` est refusé par le garde-fou (verbe d'action) : si le vrai outil des dépôts s'appelle ainsi, en parler à l'utilisateur plutôt que d'assouplir `is_read_tool`. Normalise les champs (noms variés camelCase / snake_case) et écrit `data/dashboard.json`.
3. L'historique des trades (et des dépôts) est **fusionné** avec les données déjà publiées (`PREVIOUS_DATA_URL`), au cas où MoonX ne renverrait que les trades récents.
4. Le navigateur lit seulement `data/dashboard.json`. Tous les calculs (semaine, mois, jours, marchés) sont faits en JS (`js/data.js`).

Format de `data/dashboard.json` : `account {label, currency, balance, equity, wallets[]}`, `positions[] {symbol, side long|short, leverage, margin, entryPrice, markPrice, pnl, takeProfit, stopLoss, openTime}`, `trades[] {id, symbol, side, leverage, margin, entryPrice, exitPrice, fees, pnl, openTime, closeTime}`, `deposits[] {id, type deposit|withdrawal, amount, asset, value (USDT, null si inconnue), status, time}` (clé absente = MoonX ne fournit pas les dépôts), `status {ok, code, lastSuccessAt}`, `sample`.

`prive/parrainage.json` (version admin) : `{entries: [{id, email, month AAAA-MM, amount, note, addedAt}], savedAt}`.

## État du branchement MoonX

**Branché et testé le 06.12.2026** avec le vrai compte (clé dans `.env`). Le connecteur a 35 outils. Outils de lecture utilisés : `get_account_overview` (solde unifié `unifiedBalance.total`, un seul solde USDT pour spot, futures et forex), `list_futures_positions` + `list_forex_positions`, `get_futures_trade_history` + `get_forex_trade_history` (pagination `limit` ≤ 200 / `offset`). `pick_tools` garde plusieurs outils à égalité par rôle.
- **Clôtures partielles** : MoonX écrit chaque clôture partielle sur sa propre ligne (`status: partially_closed`, `positionId`). `combine_partials` les regroupe en un trade par position (id = positionId). Contrôle : la somme des pnl futures doit égaler `totalPnL` de `get_futures_summary`.
- Frais : `feeAmount` (futures) ; `metadata.feeAmount + closeFeeAmount` (forex).
- Les trades bruts contiennent `memberId` = e-mail de l'utilisateur : ne jamais le recopier dans `data/dashboard.json` (la normalisation ne garde que les champs listés).
- **Aucun outil d'historique des dépôts** (seulement `get_deposit_options` et des outils d'action `create_*deposit_link`, exclus). Le rôle facultatif `deposits` reste dans le script au cas où MoonX en ajouterait un. Forex : MoonX ne renvoie que 19 trades forex/CFD (2 paires de devises), confirmé complet par l'utilisateur.
- Garde-fou : **liste blanche** de verbes de lecture (`READ_VERBS` : get, list…). L'ancienne liste noire laissait passer `clear_forex_tp_sl` / `clear_futures_tp_sl` (actions).
- Symboles MoonX : crypto sans quote (`SOL`), forex/CFD avec barre (`XAU/USD`, `NAS100/USD`, `OIL/USD`) : `strategyOf` accepte le suffixe `USD`.

## Design

Couleurs du site MoonX : fond `#0a0a0a`, blocs `#141414`, cases `#1e1e1e`, vert `#00d9a3` (accent, gains, page active), rouge `#ff4757`, gris `#8a8f8d`. Police **Inter** (Google Fonts). Logo texte « RikiDash » (« Riki » en vert, « Dash » en blanc, police Inter, sans icône) : ne pas utiliser le logo officiel MoonX. Format français, heure suisse (`Europe/Zurich`), semaine du lundi au dimanche. Mobile < 900 px : tiroir avec hamburger.

## Environnement (Windows)

- Pas de Node.js : Python + JavaScript natif.
- git : si absent du PATH, `"C:\Program Files\Git\cmd\git.exe"`. Identité git d'AlgoDash : `algodash-fx` (adresse noreply), ne pas utiliser l'adresse e-mail personnelle.
- Aperçu local : config `rikidash` (site public, port 8766) et `rikidash-admin` (version admin sans récupération MoonX, port 8767) dans `.claude/launch.json`. Arrêter l'aperçu admin après usage, sinon le lanceur de l'utilisateur trouve le port occupé. Données d'exemple : `python scripts/fetch_moonx.py --sample`.
