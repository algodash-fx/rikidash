/*
 * RikiDash - accès aux données, calculs et mise en forme.
 *
 * Le dashboard ne parle jamais à MoonX : il lit data/dashboard.json, un fichier
 * régénéré chaque jour à 18 h (heure suisse) par scripts/fetch_moonx.py (GitHub Actions).
 * Aucune clé n'existe donc côté navigateur.
 */
window.RikiData = (function () {
  "use strict";

  var DATA_URL = "data/dashboard.json";
  var TIME_ZONE = "Europe/Zurich";          // dates affichées et jours comptés en heure suisse
  var REFRESH_MS = 30 * 60 * 1000;          // relit le fichier publié (ne sollicite pas MoonX)
  var STALE_MS = 27 * 60 * 60 * 1000;       // mise à jour quotidienne à 18 h : au-delà de 27 h, on signale un retard
  var NBSP = " ";
  // Site public : montants simulés sur un capital de départ choisi par le visiteur.
  // Version admin (scripts/admin.py, port 8767 sur ton PC) : vrais montants.
  // Artefact Claude (version admin accessible partout) : window.RikiArtifact fournit les données.
  var ARTIFACT = window.RikiArtifact || null;
  var ADMIN = Boolean(ARTIFACT) || (location.port === "8767" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname));
  var CAPITALS = [1200, 2000, 2500, 3000, 4000, 4500, 5000, 6000, 7000, 8000, 9000, 10000, 20000, 30000, 40000];
  var DEFAULT_CAPITAL = 1200;
  var MASK = "•••";                         // montant caché (mode « masquer les montants »)
  var masked = false;

  // Message affiché pour chaque code d'erreur écrit par le script (status.code).
  var MESSAGES = {
    AUTH: "MoonX refuse la clé du connecteur. Vérifie le secret MOONX_MCP_TOKEN sur GitHub (clé expirée ou révoquée ?).",
    RATE_LIMIT: "MoonX limite temporairement les requêtes. Nouvel essai à la prochaine mise à jour (18 h).",
    UNAVAILABLE: "MoonX est indisponible pour le moment. Nouvel essai à la prochaine mise à jour (18 h).",
    FORMAT: "MoonX a répondu dans un format inattendu. Le script de récupération doit être adapté.",
    CONFIG: "Configuration incomplète : la clé du connecteur MoonX n’est pas renseignée.",
    NETWORK: "Impossible de charger les données du dashboard. Vérifie ta connexion.",
    NO_DATA: "Aucune donnée n’a encore été récupérée depuis MoonX."
  };

  /* Capital de départ choisi par le visiteur (mémorisé dans son navigateur). */
  function capital() {
    var saved = null;
    try { saved = Number(localStorage.getItem("rikidash.capital")); } catch (error) { /* stockage indisponible */ }
    return CAPITALS.indexOf(saved) !== -1 ? saved : DEFAULT_CAPITAL;
  }
  function setCapital(value) {
    try { localStorage.setItem("rikidash.capital", String(value)); } catch (error) { /* stockage indisponible */ }
  }

  /*
   * Simulation : « ce que les résultats réels du compte auraient donné avec X USDT au départ ».
   * Capital de départ réel = solde actuel - somme des résultats des trades fermés. Tous les
   * montants sont multipliés par (capital choisi / capital de départ réel) : les % sont inchangés.
   */
  function simulate(data, chosen) {
    var realized = data.trades.reduce(function (sum, t) { return sum + (t.pnl || 0); }, 0);
    var base = data.account.balance - realized;
    if (!(base > 0)) base = data.account.balance;
    var factor = base > 0 ? chosen / base : 1;
    function scale(item, fields) {
      fields.forEach(function (f) { if (item[f] != null) item[f] = item[f] * factor; });
    }
    scale(data.account, ["balance", "equity"]);
    (data.account.wallets || []).forEach(function (w) { scale(w, ["balance", "equity"]); });
    data.trades.forEach(function (t) { scale(t, ["pnl", "margin", "fees", "size"]); });
    data.positions.forEach(function (p) { scale(p, ["pnl", "margin", "size"]); });
    data.deposits = null;
    data.simulation = { capital: chosen, factor: factor };
    return data;
  }

  function message(code) {
    return MESSAGES[code] || MESSAGES.UNAVAILABLE;
  }

  /* Charge le fichier de données. Rejette avec { code, message } si rien n'est affichable. */
  function load() {
    var source = ARTIFACT ? ARTIFACT.loadDashboard() : fetch(DATA_URL + "?t=" + Date.now(), { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      });
    return source
      .catch(function () {
        throw { code: "NETWORK", message: message("NETWORK") };
      })
      .then(function (data) {
        var status = (data && data.status) || {};
        if (!data || !data.account) {
          var code = status.ok === false ? status.code : "NO_DATA";
          throw { code: code, message: message(code) };
        }
        data.trades = (data.trades || []).slice().sort(function (a, b) {
          return a.closeTime < b.closeTime ? 1 : -1;          // la plus récente d'abord
        });
        data.positions = data.positions || [];
        if (!ADMIN) simulate(data, capital());
        // null = MoonX ne fournit pas l'historique des dépôts ; [] = aucun dépôt.
        data.deposits = Array.isArray(data.deposits) ? data.deposits.slice().sort(function (a, b) {
          return a.time < b.time ? 1 : -1;
        }) : null;
        return data;
      });
  }

  // --- Mise en forme (format français, heure suisse) -------------------------

  function number(value, digits) {
    return Number(value).toLocaleString("fr-FR", { minimumFractionDigits: digits, maximumFractionDigits: digits });
  }

  function round2(value) { return Math.round((Number(value) || 0) * 100) / 100; }

  function sign(value) { return value > 0 ? "+" : value < 0 ? "-" : ""; }

  /* +1,24 %  /  -2,24 %  /  0 % */
  function percent(value, withSign) {
    var rounded = round2(value);
    if (rounded === 0) return "0" + NBSP + "%";
    return (withSign === false ? (rounded < 0 ? "-" : "") : sign(rounded)) + number(Math.abs(rounded), 2) + NBSP + "%";
  }

  /*
   * Mode « masquer les montants » : pour filmer ou faire une capture sans dévoiler la
   * taille du compte. Les montants deviennent « ••• » (le signe reste), les % restent.
   */
  function setMasked(value) { masked = Boolean(value); }
  function isMasked() { return masked; }

  /* 1 234,50 USDT (USDT n'est pas une devise reconnue par le navigateur : écrite à la main) */
  function money(value, currency, withSign) {
    var amount = round2(value);
    var text = (masked ? MASK : number(Math.abs(amount), 2)) + NBSP + (currency || "USDT");
    return (withSign ? sign(amount) : amount < 0 ? "-" : "") + text;
  }

  /* Montant signé sans devise : +12,50 */
  function signed(value) {
    var amount = round2(value);
    return sign(amount) + (masked ? MASK : number(Math.abs(amount), 2));
  }

  /* Montant compact pour les petites cases : 1,2k / 845 / 12,5 */
  function compact(value) {
    var abs = Math.abs(round2(value));
    var text = abs >= 1000 ? number(abs / 1000, 1) + "k" : number(abs, abs >= 100 ? 0 : 1);
    return sign(round2(value)) + (masked ? MASK : text);
  }

  /* Prix : nombre de décimales adapté (BTC 97 250,5 / EURUSD 1,08432 / PEPE 0,00001234). */
  function price(value) {
    if (value == null || isNaN(value)) return "–";
    var abs = Math.abs(value);
    var digits = abs >= 1000 ? 1 : abs >= 10 ? 2 : abs >= 1 ? 4 : abs >= 0.01 ? 5 : 8;
    return number(value, digits);
  }

  /* Classe CSS selon le signe : vert, rouge ou gris. */
  function tone(value) {
    var rounded = round2(value);
    return rounded > 0 ? "is-positive" : rounded < 0 ? "is-negative" : "is-neutral";
  }

  /* Jour (AAAA-MM-JJ) en heure suisse d'un instant donné. */
  function zurichDay(date) {
    return new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE }).format(date);
  }
  function today() { return zurichDay(new Date()); }

  function dateTime(iso) {
    return new Intl.DateTimeFormat("fr-CH", {
      timeZone: TIME_ZONE, day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit"
    }).format(new Date(iso)).replace(",", "");
  }

  /* « 2026-10-01 » -> « 01.10.2026 » */
  function day(isoDay, withYear) {
    var parts = isoDay.split("-");
    return parts[2] + "." + parts[1] + (withYear === false ? "" : "." + parts[0]);
  }

  /* Décale un jour « AAAA-MM-JJ » de `delta` jours. */
  function shiftDay(isoDay, delta) {
    var parts = isoDay.split("-").map(Number);
    var date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + delta));
    return date.toISOString().slice(0, 10);
  }

  /* Lundi de la semaine d'un jour donné (la semaine commence le lundi). */
  function weekStart(isoDay) {
    var parts = isoDay.split("-").map(Number);
    var weekday = (new Date(Date.UTC(parts[0], parts[1] - 1, parts[2])).getUTCDay() + 6) % 7;
    return shiftDay(isoDay, -weekday);
  }

  /* « il y a 4 min », « il y a 2 h » */
  function ago(iso) {
    var minutes = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60000));
    if (minutes < 1) return "à l’instant";
    if (minutes < 60) return "il y a " + minutes + " min";
    var hours = Math.round(minutes / 60);
    if (hours < 48) return "il y a " + hours + " h";
    return "il y a " + Math.round(hours / 24) + " j";
  }

  /* Durée d'un trade : « 3 h 20 », « 2 j 4 h », « 45 min » */
  function duration(fromIso, toIso) {
    var minutes = Math.max(0, Math.round((new Date(toIso) - new Date(fromIso)) / 60000));
    if (minutes < 60) return minutes + NBSP + "min";
    var hours = Math.floor(minutes / 60);
    if (hours < 24) return hours + NBSP + "h" + (minutes % 60 ? NBSP + String(minutes % 60).padStart(2, "0") : "");
    return Math.floor(hours / 24) + NBSP + "j" + (hours % 24 ? NBSP + (hours % 24) + NBSP + "h" : "");
  }

  function plural(count, word) { return count + NBSP + word + (count > 1 ? "s" : ""); }

  function escapeHtml(text) {
    return String(text == null ? "" : text).replace(/[&<>"']/g, function (char) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[char];
    });
  }

  // --- Calculs sur les trades -------------------------------------------------

  function tradeDay(trade) { return zurichDay(new Date(trade.closeTime)); }

  // ------------------------------------------------------------- stratégies

  /*
   * Les trois stratégies de l'agent IA tradent des marchés différents (une seule
   * position par symbole) : l'actif suffit donc à savoir de quelle stratégie vient
   * un trade. Les noms MoonX exacts ne sont pas encore connus : on compare les
   * symboles sans séparateurs (BTC-USDT, BTC/USDT et BTCUSDT donnent BTCUSDT).
   */
  var STRATEGIES = [
    { id: "S1", name: "Crypto", detail: "Ventes en tendance baissière · BTC, ETH, SOL, LINK, AVAX, DOGE, ADA, XRP",
      bases: ["BTC", "ETH", "SOL", "LINK", "AVAX", "DOGE", "ADA", "XRP"] },
    { id: "S2", name: "Or & indices", detail: "Achats après balayage · or, Nasdaq 100, pétrole WTI",
      symbols: ["XAUUSD", "XAUUSDT", "GOLD", "XAU", "NAS100", "US100", "USTEC", "NDX", "NASDAQ100",
                "USOIL", "WTI", "XTIUSD", "OILUSD", "CRUDEOIL", "USOUSD"] },
    { id: "S3", name: "Forex", detail: "Croisement EMA 20 / 200 · EUR/USD, GBP/USD, AUD/USD, NZD/USD, USD/CAD",
      symbols: ["EURUSD", "GBPUSD", "AUDUSD", "NZDUSD", "USDCAD"] },
    { id: "S4", name: "Dip Multi", detail: "Achats après 3 baisses en tendance haussière · 10 cryptos, métaux, Brent, paires en yen et franc suisse",
      bases: ["BNB", "DOT", "HYPE", "LTC", "TRX", "BCH", "NEAR", "SHIB", "1000SHIB", "SAND", "ALGO"],
      symbols: ["XAGUSD", "XAG", "SILVER", "XPTUSD", "XPT", "XPDUSD", "XPD", "UKOIL", "BRENT", "XBRUSD",
                "USDCHF", "USDJPY", "EURJPY", "GBPJPY", "EURGBP", "AUDJPY"] },
    { id: "S5", name: "Index Dip", detail: "Achats après 3 baisses en tendance haussière · S&P 500, DAX, FTSE 100",
      symbols: ["SPX500", "US500", "SP500", "GER30", "GER40", "DE30", "DE40", "DAX", "UK100", "FTSE100"] },
    { id: "S6", name: "Nikkei Trend", detail: "Achats sur cassure en tendance (1 h) · Nikkei 225",
      symbols: ["JPN225", "JP225", "NIKKEI225", "NIKKEI"] }
  ];
  var OTHER_STRATEGY = { id: "–", name: "Hors stratégie", detail: "Trades sur un marché qu'aucune stratégie ne suit" };
  var CRYPTO_QUOTES = ["", "USDT", "USD", "USDC", "PERP", "USDTPERP", "USDPERP"];
  var BROKER_SUFFIXES = ["", "M", "C", "PRO", "CASH", "SPOT", "USD"]; // EURUSDm, XAUUSD.pro, NAS100/USD (MoonX)…
  var strategyCache = {};

  function strategyOf(symbol) {
    var key = String(symbol || "").toUpperCase().replace(/[^A-Z0-9]/g, "");
    if (strategyCache[key]) return strategyCache[key];
    function startsWith(prefix, allowed) {
      return key.indexOf(prefix) === 0 && allowed.indexOf(key.slice(prefix.length)) !== -1;
    }
    var found = STRATEGIES.filter(function (s) {
      return (s.symbols || []).some(function (sym) { return startsWith(sym, BROKER_SUFFIXES); }) ||
        (s.bases || []).some(function (base) { return startsWith(base, CRYPTO_QUOTES); });
    })[0] || OTHER_STRATEGY;
    strategyCache[key] = found;
    return found;
  }

  /* Statistiques d'une liste de trades fermés. */
  function summarize(trades) {
    var s = { count: trades.length, pnl: 0, wins: 0, losses: 0, grossWin: 0, grossLoss: 0, best: null, worst: null };
    trades.forEach(function (t) {
      s.pnl += t.pnl;
      if (t.pnl > 0) { s.wins += 1; s.grossWin += t.pnl; }
      else if (t.pnl < 0) { s.losses += 1; s.grossLoss -= t.pnl; }
      if (!s.best || t.pnl > s.best.pnl) s.best = t;
      if (!s.worst || t.pnl < s.worst.pnl) s.worst = t;
    });
    s.winRate = s.count ? s.wins / s.count * 100 : null;
    s.average = s.count ? s.pnl / s.count : null;
    s.profitFactor = s.grossLoss ? s.grossWin / s.grossLoss : null;
    return s;
  }

  // ------------------------------------------------------- dépôts et retraits

  /* Montant en USDT d'un dépôt (+) ou d'un retrait (-) ; 0 si sa valeur est inconnue. */
  function flowValue(d) {
    var value = d.value != null ? d.value : 0;
    return d.type === "withdrawal" ? -value : value;
  }

  /* Dépôts nets par jour suisse : { "AAAA-MM-JJ": montant }. */
  function flowsByDay(data) {
    var flows = {};
    (data.deposits || []).forEach(function (d) {
      var key = zurichDay(new Date(d.time));
      flows[key] = (flows[key] || 0) + flowValue(d);
    });
    return flows;
  }

  /*
   * Résultat jour par jour : { "AAAA-MM-JJ": { pnl, pct, trades, wins, startBalance } }.
   * Le pourcentage du jour est calculé sur le solde du début de journée, reconstitué
   * à partir du solde actuel moins les résultats réalisés et les dépôts nets depuis.
   * Un dépôt fait dans la journée compte dans la base (le % n'est jamais gonflé).
   */
  function buildDays(data) {
    var days = {};
    data.trades.forEach(function (t) {
      var key = tradeDay(t);
      var info = days[key] || (days[key] = { pnl: 0, trades: [], wins: 0 });
      info.pnl += t.pnl;
      info.trades.push(t);
      if (t.pnl > 0) info.wins += 1;
    });
    var flows = flowsByDay(data);
    var keys = Object.keys(days).concat(Object.keys(flows).filter(function (k) { return !days[k]; }));
    var balance = data.account.balance;
    keys.sort().reverse().forEach(function (key) {
      var info = days[key];
      var flow = flows[key] || 0;
      var start = balance - (info ? info.pnl : 0) - flow;
      if (info) {
        var base = start + Math.max(flow, 0);
        info.endBalance = balance;
        info.startBalance = start;
        info.pct = base > 0 ? info.pnl / base * 100 : 0;
      }
      balance = start;
    });
    return days;
  }

  /* Résultat d'une période [début, fin] en USDT et en % du capital de départ (dépôts de la période inclus). */
  function periodResult(data, fromDay, toDay) {
    var inside = data.trades.filter(function (t) {
      var d = tradeDay(t);
      return d >= fromDay && (!toDay || d <= toDay);
    });
    var after = toDay ? data.trades.filter(function (t) { return tradeDay(t) > toDay; }) : [];
    var flowsAfter = 0, depositsInside = 0, flowsInside = 0;
    (data.deposits || []).forEach(function (d) {
      var key = zurichDay(new Date(d.time));
      if (toDay && key > toDay) flowsAfter += flowValue(d);
      else if (key >= fromDay) {
        flowsInside += flowValue(d);
        if (d.type !== "withdrawal") depositsInside += flowValue(d);
      }
    });
    var s = summarize(inside);
    var endBalance = data.account.balance - flowsAfter - after.reduce(function (sum, t) { return sum + t.pnl; }, 0);
    var startBalance = endBalance - s.pnl - flowsInside;
    var base = startBalance + depositsInside;
    s.startBalance = base;
    s.pct = base > 0 ? s.pnl / base * 100 : 0;
    s.trades = inside;
    return s;
  }

  return {
    REFRESH_MS: REFRESH_MS, STALE_MS: STALE_MS, NBSP: NBSP, MASK: MASK,
    load: load, message: message, setMasked: setMasked, isMasked: isMasked,
    ADMIN: ADMIN, CAPITALS: CAPITALS, capital: capital, setCapital: setCapital,
    number: number, percent: percent, money: money, signed: signed, compact: compact, price: price, tone: tone,
    zurichDay: zurichDay, today: today, dateTime: dateTime, day: day, shiftDay: shiftDay,
    weekStart: weekStart, ago: ago, duration: duration, plural: plural, escapeHtml: escapeHtml,
    tradeDay: tradeDay, summarize: summarize, buildDays: buildDays, periodResult: periodResult,
    flowValue: flowValue,
    STRATEGIES: STRATEGIES, OTHER_STRATEGY: OTHER_STRATEGY, strategyOf: strategyOf
  };
})();
