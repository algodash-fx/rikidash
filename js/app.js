/*
 * RikiDash - éléments communs à toutes les pages.
 *
 * Gère l'en-tête (compte, dernière mise à jour, bouton Actualiser), le bandeau
 * d'information, le chargement des données, la relecture régulière du fichier publié
 * et les tableaux de positions. Chaque page fournit trois fonctions :
 *   RikiApp.start({ onLoading, onRender, onError })
 */
window.RikiApp = (function () {
  "use strict";

  var D = window.RikiData;
  var state = { data: null };
  var hooks = {};
  var el = {};

  // ------------------------------------------------------------- utilitaires

  /* Mémorise un réglage dans le navigateur (confort uniquement : la page marche sans). */
  function remember(key, value) {
    try { localStorage.setItem("rikidash." + key, String(value)); } catch (error) { /* stockage indisponible */ }
  }
  function recall(key) {
    try { return localStorage.getItem("rikidash." + key); } catch (error) { return null; }
  }

  /* Message d'un bloc vide ou en erreur, avec bouton « Réessayer » si besoin. */
  function stateHtml(text, withRetry) {
    return "<p>" + D.escapeHtml(text) + "</p>" +
      (withRetry ? '<button class="retry" type="button" data-retry>Réessayer</button>' : "");
  }

  function emptyBlock(text) {
    return '<div class="block-state">' + stateHtml(text, false) + "</div>";
  }

  /* Unité réellement affichée : toujours « % » quand les montants sont masqués. */
  function mode(chosen) { return D.isMasked() ? "pct" : chosen; }

  /* Boutons « USDT / % » partagés par la courbe, le calendrier et les marchés. */
  function modeButtons(chosen, currency) {
    var modes = { money: currency || "USDT", pct: "%" };
    var shown = mode(chosen);
    return ["money", "pct"].map(function (id) {
      var locked = id === "money" && D.isMasked();
      return '<button type="button" data-mode="' + id + '" aria-pressed="' + (shown === id) + '"' +
        (locked ? ' disabled title="Montants masqués"' : "") + ">" + D.escapeHtml(modes[id]) + "</button>";
    }).join("");
  }

  // ------------------------------------------------ masquer les montants

  var EYE = "M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12zM12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6z";
  var EYE_OFF = "M3 3l18 18M10.6 5.1A10.7 10.7 0 0 1 12 5c6.4 0 10 7 10 7a17.6 17.6 0 0 1-3.2 4.2M6.6 6.6A17.4 17.4 0 0 0 2 12s3.6 7 10 7a9.9 9.9 0 0 0 5.4-1.6M9.9 9.9a3 3 0 0 0 4.2 4.2";

  /*
   * Bouton « Masquer les montants » ajouté à la barre d'en-tête de la page.
   * Le choix est mémorisé dans le navigateur ; `onChange` redessine la page.
   */
  function setupMask(onChange) {
    // Site public : montants déjà simulés, pas de bouton (décision du 06.12.2026).
    D.setMasked(D.ADMIN && recall("masked") === "1");
    if (!D.ADMIN) return;
    document.body.classList.toggle("is-masked", D.isMasked());
    var toolbar = document.querySelector(".toolbar");
    if (!toolbar) return;
    var button = document.createElement("button");
    button.type = "button";
    button.className = "mask-button";
    toolbar.appendChild(button);

    function paint() {
      var on = D.isMasked();
      button.setAttribute("aria-pressed", String(on));
      button.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="' + (on ? EYE_OFF : EYE) + '"/></svg>' +
        "<span>" + (on ? "Montants masqués" : "Masquer les montants") + "</span>";
      button.title = on ? "Afficher les montants en USDT" : "Cacher les montants (les % restent visibles)";
      button.setAttribute("aria-label", on ? "Afficher les montants" : "Masquer les montants");
    }
    paint();
    button.addEventListener("click", function () {
      D.setMasked(!D.isMasked());
      remember("masked", D.isMasked() ? "1" : "0");
      document.body.classList.toggle("is-masked", D.isMasked());
      paint();
      onChange();
    });
  }

  /* Pastille « Long ×20 » / « Short ×10 ». */
  function sideBadge(item) {
    var isLong = item.side !== "short";
    return '<span class="side ' + (isLong ? "is-long" : "is-short") + '">' + (isLong ? "Long" : "Short") +
      (item.leverage ? '<span class="side-lev">×' + D.number(item.leverage, 0) + "</span>" : "") + "</span>";
  }

  /* Rendement sur la marge engagée (ROE), si la marge est connue. */
  function roe(item) {
    return item.margin ? item.pnl / item.margin * 100 : null;
  }

  function pnlCell(item, currency) {
    var r = roe(item);
    return '<td class="num pnl ' + D.tone(item.pnl) + '">' + D.money(item.pnl, currency, true) +
      (r === null ? "" : '<span class="roe">' + D.percent(r) + "</span>") + "</td>";
  }

  /* Petite étiquette S1 / S2 / S3 (nom complet au survol). */
  function strategyBadge(symbol) {
    var s = D.strategyOf(symbol);
    return '<span class="strat strat-' + (s === D.OTHER_STRATEGY ? "other" : s.id.toLowerCase()) + '" title="' +
      D.escapeHtml(s.id === "–" ? s.name : s.id + " · " + s.name) + '">' + (s.id === "–" ? "Autre" : s.id) + "</span>";
  }

  function symbolCell(item) {
    return '<td><span class="symbol">' + D.escapeHtml(item.symbol) + "</span>" + strategyBadge(item.symbol) + "</td>";
  }

  // ---------------------------------------------------- tableaux de positions

  /* Positions fermées (déjà triées). `scroll` limite la hauteur du bloc. */
  function tradesTable(trades, currency, scroll) {
    var rows = trades.map(function (t) {
      return "<tr>" +
        "<td>" + D.dateTime(t.closeTime) + "</td>" +
        symbolCell(t) +
        '<td class="col-side">' + sideBadge(t) + "</td>" +
        '<td class="num col-extra">' + (t.margin == null ? "–" : D.money(t.margin, currency)) + "</td>" +
        '<td class="num col-extra">' + D.price(t.entryPrice) + "</td>" +
        '<td class="num col-extra">' + D.price(t.exitPrice) + "</td>" +
        '<td class="num col-extra">' + (t.openTime ? D.duration(t.openTime, t.closeTime) : "–") + "</td>" +
        pnlCell(t, currency) +
        "</tr>";
    }).join("");
    return wrapTable(scroll, "Positions fermées",
      '<th scope="col">Clôture</th><th scope="col">Marché</th><th scope="col" class="col-side">Sens</th>' +
      '<th scope="col" class="num col-extra">Marge</th><th scope="col" class="num col-extra">Entrée</th>' +
      '<th scope="col" class="num col-extra">Sortie</th><th scope="col" class="num col-extra">Durée</th>' +
      '<th scope="col" class="num">Résultat</th>', rows);
  }

  /* Positions en cours, avec le résultat latent. */
  function positionsTable(positions, currency) {
    var rows = positions.map(function (p) {
      var protect = [p.takeProfit ? "TP " + D.price(p.takeProfit) : "", p.stopLoss ? "SL " + D.price(p.stopLoss) : ""]
        .filter(Boolean).join(" · ");
      return "<tr>" +
        '<td class="col-open">' + (p.openTime ? D.dateTime(p.openTime) : "–") + "</td>" +
        symbolCell(p) +
        "<td>" + sideBadge(p) + "</td>" +
        '<td class="num col-extra">' + (p.margin == null ? "–" : D.money(p.margin, currency)) + "</td>" +
        '<td class="num col-extra">' + D.price(p.entryPrice) + "</td>" +
        '<td class="num col-extra">' + D.price(p.markPrice) + "</td>" +
        '<td class="col-extra muted">' + (protect || "–") + "</td>" +
        pnlCell(p, currency) +
        "</tr>";
    }).join("");
    return wrapTable(false, "Positions en cours",
      '<th scope="col" class="col-open">Ouverture</th><th scope="col">Marché</th><th scope="col">Sens</th>' +
      '<th scope="col" class="num col-extra">Marge</th><th scope="col" class="num col-extra">Entrée</th>' +
      '<th scope="col" class="num col-extra">Prix actuel</th><th scope="col" class="col-extra">TP / SL</th>' +
      '<th scope="col" class="num">Latent</th>', rows);
  }

  function wrapTable(scroll, label, head, rows) {
    return '<div class="' + (scroll ? "table-scroll" : "table-wrap") + '"' +
      (scroll ? ' tabindex="0" role="region" aria-label="' + label + '"' : "") + ">" +
      '<table class="trades"><thead><tr>' + head + "</tr></thead><tbody>" + rows + "</tbody></table></div>";
  }

  // ------------------------------------------------------- en-tête et bandeau

  function renderHeader() {
    var data = state.data;
    var status = data.status || {};
    var last = status.lastSuccessAt || data.generatedAt;

    if (data.simulation) {
      // Site public : choix du capital de départ de la simulation.
      el.account.innerHTML = '<label class="account-pill capital-pick"><span class="live-dot' +
        (status.ok === false ? " is-error" : "") + '"></span><span class="lbl-long">Capital de départ</span><span class="lbl-short">Simulation avec</span>' +
        '<select id="capital" aria-label="Capital de départ de la simulation">' +
        D.CAPITALS.map(function (c) {
          return '<option value="' + c + '"' + (c === data.simulation.capital ? " selected" : "") + ">" +
            D.number(c, 0) + " USDT</option>";
        }).join("") + "</select></label>";
    } else {
      el.account.innerHTML = '<span class="account-pill"><span class="live-dot' +
        (status.ok === false ? " is-error" : "") + '"></span>' + D.escapeHtml(data.account.label || "Compte MoonX") + "</span>";
    }
    renderSimNote(data);
    el.badge.hidden = false;
    el.badge.textContent = data.account.currency || "USDT";
    el.updated.innerHTML = last ? '<span class="lbl-long">Mis à jour </span>' + D.escapeHtml(D.ago(last)) : "";
    el.updated.title = last ? "Dernière récupération réussie : " + D.dateTime(last) : "";

    var text = "";
    var isError = false;
    if (data.sample) {
      text = "Données d’exemple : le dashboard n’est pas encore relié à ton compte MoonX.";
    } else if (status.ok === false) {
      isError = true;
      text = D.message(status.code) + (last ? " Affichage des données du " + D.dateTime(last).replace(" ", " à ") + "." : "");
    } else if (last && Date.now() - new Date(last).getTime() > D.STALE_MS) {
      text = "Les données n’ont pas été rafraîchies depuis le " + D.dateTime(last).replace(" ", " à ") + ".";
    }
    el.notice.hidden = !text;
    el.notice.textContent = text;
    el.notice.classList.toggle("is-error", isError);
  }

  /* Mention sous l'en-tête du site public : les montants sont une simulation. */
  function renderSimNote(data) {
    var note = document.getElementById("sim-note");
    if (!data.simulation) { if (note) note.remove(); return; }
    if (!note) {
      note = document.createElement("p");
      note.id = "sim-note";
      note.className = "sim-note";
      el.notice.parentNode.insertBefore(note, el.notice);
    }
    // Version longue sur ordinateur ; sur mobile, seul l'avertissement reste (le capital est déjà dans l'en-tête).
    note.innerHTML = '<span class="sim-tag">Simulation</span><span class="sim-long">Résultats réels du compte appliqués à un capital de départ de <strong>' +
      D.number(data.simulation.capital, 0) + D.NBSP + data.account.currency + "</strong>. Les pourcentages sont ceux du compte réel. </span>" +
      "Les performances passées ne garantissent pas les résultats futurs.";
  }

  // --------------------------------------------------------------- pilotage

  function showLoading() {
    el.account.innerHTML = '<span class="account-pill skeleton skeleton-pill"></span>';
    el.badge.hidden = true;
    el.updated.textContent = "";
    hooks.onLoading();
  }

  function showError(error) {
    el.account.innerHTML = '<span class="account-pill"><span class="live-dot is-error"></span>Compte indisponible</span>';
    el.badge.hidden = true;
    el.updated.textContent = "";
    el.notice.hidden = true;
    hooks.onError(error);
  }

  function refresh(showSkeleton) {
    if (showSkeleton) showLoading();
    return D.load().then(function (data) {
      state.data = data;
      renderHeader();
      hooks.onRender(data);
    }).catch(function (error) {
      // Si des données sont déjà affichées, on les garde plutôt que de tout effacer.
      if (state.data) {
        el.notice.hidden = false;
        el.notice.classList.add("is-error");
        el.notice.textContent = (error.message || D.message("NETWORK")) + " Les dernières données connues restent affichées.";
      } else {
        showError(error.code ? error : { message: D.message("NETWORK") });
      }
    });
  }

  function start(pageHooks) {
    hooks = pageHooks;
    ["account", "badge", "updated", "notice"].forEach(function (id) { el[id] = document.getElementById(id); });

    document.addEventListener("change", function (event) {
      if (event.target.id !== "capital") return;
      D.setCapital(Number(event.target.value));
      refresh(false);                            // montants recalculés pour le nouveau capital
    });

    document.addEventListener("click", function (event) {
      var target = event.target.closest("button");
      if (target && (target.id === "refresh" || target.hasAttribute("data-retry"))) {
        state.data = null;
        refresh(true);
      }
    });

    setupMask(function () {
      if (!state.data) return;
      renderHeader();
      hooks.onRender(state.data);
    });
    refresh(true);
    setInterval(function () { refresh(false); }, D.REFRESH_MS);            // relit le fichier publié (mis à jour à 18 h)
    setInterval(function () { if (state.data) renderHeader(); }, 60000);   // « il y a X min »
  }

  function data() { return state.data; }

  return {
    start: start, data: data, reload: function () { return refresh(false); }, stateHtml: stateHtml, emptyBlock: emptyBlock, setupMask: setupMask,
    mode: mode, modeButtons: modeButtons, sideBadge: sideBadge, strategyBadge: strategyBadge, roe: roe,
    tradesTable: tradesTable, positionsTable: positionsTable,
    remember: remember, recall: recall
  };
})();
