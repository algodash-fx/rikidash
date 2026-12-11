/*
 * RikiDash - page Stratégies (fichier marches.html).
 *
 * En haut, une tuile par stratégie de l'agent (S1 crypto, S2 or & indices, S3 forex, S4 dip multi, S5 index dip, S6 Nikkei),
 * reconnue d'après l'actif du trade. Un clic sur une tuile filtre la suite de la page.
 * Puis les trades fermés sont regroupés par actif sur la période choisie : un graphique
 * compare les résultats, une carte par marché donne le détail, et un clic sur une
 * carte affiche ses trades sous la grille.
 */
(function () {
  "use strict";

  var D = window.RikiData;
  var App = window.RikiApp;
  var PERIODS = [
    { id: "W", label: "Semaine" }, { id: "M", label: "Mois" },
    { id: "3M", label: "3 mois" }, { id: "ALL", label: "Tout" }
  ];
  var GREEN = "#00d9a3";
  var RED = "#ff4757";
  var REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var state = { period: App.recall("strategies-period") || "ALL", strategy: App.recall("strategy") || null,
                selected: null, chart: null };

  var el = {};
  ["strategies", "strategy-hint", "period", "summary", "bars", "bars-state", "markets", "market-card", "market-title", "market-detail"]
    .forEach(function (id) { el[id] = document.getElementById(id); });

  // ------------------------------------------------------------------ calculs

  function fromDay(period) {
    var today = D.today();
    if (period === "W") return D.weekStart(today);
    if (period === "M") return today.slice(0, 8) + "01";
    if (period === "3M") return D.shiftDay(today, -91);
    return "0000-00-00";
  }

  function inStrategy(item) {
    return !state.strategy || D.strategyOf(item.symbol).id === state.strategy;
  }

  /* Une ligne par stratégie (plus « Hors stratégie » s'il y a de tels trades). */
  function buildStrategies(data, result) {
    var list = D.STRATEGIES.concat([D.OTHER_STRATEGY]).map(function (strategy) {
      var mine = function (item) { return D.strategyOf(item.symbol) === strategy; };
      var trades = result.trades.filter(mine);
      var s = D.summarize(trades);
      s.strategy = strategy;
      s.pct = result.startBalance ? s.pnl / result.startBalance * 100 : null;
      s.open = data.positions.filter(mine).length;
      s.latent = data.positions.filter(mine).reduce(function (sum, p) { return sum + (p.pnl || 0); }, 0);
      return s;
    });
    return list.filter(function (s) { return s.strategy !== D.OTHER_STRATEGY || s.count || s.open; });
  }

  /* Un objet par marché, du plus rentable au moins rentable. */
  function buildMarkets(data) {
    var all = D.periodResult(data, fromDay(state.period));
    var strategies = buildStrategies(data, all);
    var trades = all.trades.filter(inStrategy);
    var sum = D.summarize(trades);
    var result = { pnl: sum.pnl, count: sum.count, winRate: sum.winRate, trades: trades,
                   pct: all.startBalance ? sum.pnl / all.startBalance * 100 : null };
    var groups = {};
    result.trades.forEach(function (t) { (groups[t.symbol] = groups[t.symbol] || []).push(t); });
    var markets = Object.keys(groups).map(function (symbol) {
      var trades = groups[symbol];
      var s = D.summarize(trades);
      s.symbol = symbol;
      s.list = trades;
      s.longs = trades.filter(function (t) { return t.side !== "short"; }).length;
      s.open = data.positions.filter(function (p) { return p.symbol === symbol; }).length;
      return s;
    });
    markets.sort(function (a, b) { return b.pnl - a.pnl; });
    return { total: result, markets: markets, strategies: strategies };
  }

  // ------------------------------------------------------------------ rendu

  function showLoading() {
    el.strategies.innerHTML = new Array(4).join('<span class="skeleton strategy-skeleton"></span>');
    el.summary.innerHTML = "";
    el["bars-state"].innerHTML = '<span class="skeleton skeleton-chart"></span>';
    el.markets.innerHTML = new Array(4).join('<span class="skeleton market-skeleton"></span>');
    el["market-card"].hidden = true;
  }

  function showError(error) {
    el.strategies.innerHTML = "";
    el.period.innerHTML = "";
    el.summary.innerHTML = "";
    el["bars-state"].innerHTML = App.stateHtml(error.message, true);
    el.markets.innerHTML = "";
    el["market-card"].hidden = true;
  }

  function renderControls() {
    el.period.innerHTML = PERIODS.map(function (p) {
      return '<button type="button" data-period="' + p.id + '" aria-pressed="' + (state.period === p.id) + '">' +
        p.label + "</button>";
    }).join("");
  }

  function renderStrategies(data, built) {
    var cur = data.account.currency;
    el.strategies.innerHTML = built.strategies.map(function (s) {
      var st = s.strategy;
      var other = st === D.OTHER_STRATEGY;
      return '<button type="button" class="card strategy" data-strategy="' + D.escapeHtml(st.id) + '"' +
        ' aria-pressed="' + (state.strategy === st.id) + '">' +
        '<span class="strategy-head">' + (other ? "" : '<span class="strategy-id">' + st.id + "</span>") +
        '<span class="strategy-name">' + D.escapeHtml(st.name) + "</span></span>" +
        '<span class="strategy-pnl ' + D.tone(s.pnl) + '">' + D.money(s.pnl, cur, true) + "</span>" +
        '<span class="strategy-meta">' +
        (s.pct === null ? "" : '<span class="pill ' + D.tone(s.pnl) + '">' + D.percent(s.pct) + "</span>") +
        '<span class="pill">' + D.plural(s.count, "trade") + "</span>" +
        (s.winRate === null ? "" : '<span class="pill">' + D.number(s.winRate, 0) + " % réussis</span>") +
        (s.open ? '<span class="pill ' + D.tone(s.latent) + '">' + D.plural(s.open, "position") + " · " +
          D.signed(s.latent) + "</span>" : "") +
        "</span>" +
        '<span class="strategy-mini">' + (s.count ? D.plural(s.count, "trade") + " · " + D.number(s.winRate, 0) + " % réussis" : "Aucun trade") + "</span>" +
        '<span class="strategy-detail">' + D.escapeHtml(st.detail) + "</span></button>";
    }).join("");
    // Téléphone : sans stratégie choisie, la liste des marchés reste repliée (voir css/style.css).
    var chosen = built.strategies.filter(function (s) { return s.strategy.id === state.strategy; })[0];
    document.body.classList.toggle("has-strategy", Boolean(chosen));
    el["strategy-hint"].textContent = chosen ? "Marchés · " + chosen.strategy.name : "Touche une stratégie pour voir ses marchés.";
  }

  function renderSummary(data, built) {
    var t = built.total;
    var cur = data.account.currency;
    var chosen = built.strategies.filter(function (s) { return s.strategy.id === state.strategy; })[0];
    el.summary.innerHTML =
      (chosen ? '<span class="pill is-positive">' + D.escapeHtml((chosen.strategy.id === "–" ? "" : chosen.strategy.id + " · ") +
        chosen.strategy.name) + "</span>" : "") +
      '<span class="summary-total ' + D.tone(t.pnl) + '">' + D.money(t.pnl, cur, true) + "</span>" +
      (t.pct === null ? "" : '<span class="pill ' + D.tone(t.pnl) + '">' + D.percent(t.pct) + "</span>") +
      '<span class="pill">' + D.plural(built.markets.length, "marché") + "</span>" +
      '<span class="pill">' + D.plural(t.count, "trade") + "</span>" +
      (t.winRate === null ? "" : '<span class="pill">' + D.number(t.winRate, 0) + " % réussis</span>");
  }

  function renderBars(data, built) {
    if (!built.markets.length) {
      el["bars-state"].innerHTML = App.stateHtml("Aucun trade fermé sur cette période" +
        (state.strategy ? " pour cette stratégie." : "."), false);
      if (state.chart) { state.chart.destroy(); state.chart = null; }
      return;
    }
    el["bars-state"].innerHTML = "";
    var cur = data.account.currency;
    var height = Math.max(160, built.markets.length * 38 + 40);
    el.bars.parentNode.style.height = height + "px";

    var labels = built.markets.map(function (m) { return m.symbol; });
    var values = built.markets.map(function (m) { return Math.round(m.pnl * 100) / 100; });
    var colors = values.map(function (v) { return v < 0 ? RED : GREEN; });

    if (state.chart) state.chart.destroy();
    Chart.defaults.font.family = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
    Chart.defaults.color = "#8a8f8d";
    state.chart = new Chart(el.bars, {
      type: "bar",
      data: { labels: labels, datasets: [{ data: values, backgroundColor: colors, borderRadius: 6, maxBarThickness: 22 }] },
      options: {
        indexAxis: "y",
        responsive: true,
        maintainAspectRatio: false,
        animation: REDUCED_MOTION ? false : { duration: 600 },
        scales: {
          x: {
            border: { display: false },
            grid: {
              color: function (context) {
                return context.tick && context.tick.value === 0 ? "rgba(255,255,255,0.25)" : "rgba(255,255,255,0.05)";
              }
            },
            ticks: { maxTicksLimit: 6, callback: function (v) { return D.compact(v).replace(/^\+/, ""); } }
          },
          y: { grid: { display: false }, border: { display: false }, ticks: { color: "#ffffff", font: { weight: "600" } } }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#0a0a0a", borderColor: "rgba(255,255,255,0.1)", borderWidth: 1,
            padding: 12, cornerRadius: 12, displayColors: false,
            callbacks: {
              label: function (context) {
                var m = built.markets[context.dataIndex];
                return [D.money(m.pnl, cur, true), D.plural(m.count, "trade") + " · " + D.number(m.winRate, 0) + " % réussis"];
              }
            }
          }
        },
        onClick: function (event, elements) {
          if (elements.length) select(built.markets[elements[0].index].symbol);
        }
      }
    });
  }

  function renderCards(data, built) {
    var cur = data.account.currency;
    if (!built.markets.length) {
      el.markets.innerHTML = "";
      return;
    }
    el.markets.innerHTML = built.markets.map(function (m) {
      var rate = m.winRate || 0;
      return '<button type="button" class="card market" data-market="' + D.escapeHtml(m.symbol) + '"' +
        ' aria-pressed="' + (state.selected === m.symbol) + '">' +
        '<span class="market-head"><span><span class="symbol">' + D.escapeHtml(m.symbol) + "</span>" +
        App.strategyBadge(m.symbol) + "</span>" +
        (m.open ? '<span class="pill is-positive">' + D.plural(m.open, "position") + " en cours</span>" : "") + "</span>" +
        '<span class="market-pnl ' + D.tone(m.pnl) + '">' + D.money(m.pnl, cur, true) + "</span>" +
        '<span class="market-mini">' + D.plural(m.count, "trade") + " · " + D.number(rate, 0) + " % réussis</span>" +
        '<span class="winbar" aria-hidden="true"><span style="width:' + rate.toFixed(0) + '%"></span></span>' +
        '<dl class="market-stats">' +
        "<div><dt>Trades</dt><dd>" + m.count + "</dd></div>" +
        "<div><dt>Réussite</dt><dd>" + D.number(rate, 0) + " %</dd></div>" +
        "<div><dt>Moyenne</dt><dd class=\"" + D.tone(m.average) + '">' + D.signed(m.average) + "</dd></div>" +
        "<div><dt>Long / Short</dt><dd>" + m.longs + " / " + (m.count - m.longs) + "</dd></div>" +
        "<div><dt>Meilleur</dt><dd class=\"" + D.tone(m.best.pnl) + '">' + D.signed(m.best.pnl) + "</dd></div>" +
        "<div><dt>Pire</dt><dd class=\"" + D.tone(m.worst.pnl) + '">' + D.signed(m.worst.pnl) + "</dd></div>" +
        "</dl></button>";
    }).join("");
  }

  function renderDetail(data, built) {
    var market = built.markets.filter(function (m) { return m.symbol === state.selected; })[0];
    if (!market) {
      el["market-card"].hidden = true;
      return;
    }
    el["market-card"].hidden = false;
    el["market-title"].textContent = "Trades " + market.symbol;
    el["market-detail"].innerHTML = App.tradesTable(market.list, data.account.currency, false);
  }

  function render(data) {
    var built = buildMarkets(data);
    if (state.strategy && !built.strategies.some(function (s) { return s.strategy.id === state.strategy; })) {
      state.strategy = null;                 // stratégie mémorisée qui n'existe plus : on affiche tout
      built = buildMarkets(data);
    }
    if (state.selected && !built.markets.some(function (m) { return m.symbol === state.selected; })) state.selected = null;
    renderStrategies(data, built);
    renderControls();
    renderSummary(data, built);
    renderBars(data, built);
    renderCards(data, built);
    renderDetail(data, built);
  }

  function select(symbol) {
    state.selected = state.selected === symbol ? null : symbol;   // second clic : referme
    render(App.data());
    var again = document.querySelector('[data-market="' + symbol + '"]');
    if (again) again.focus();
    if (state.selected) el["market-card"].scrollIntoView({ behavior: REDUCED_MOTION ? "auto" : "smooth", block: "nearest" });
  }

  document.addEventListener("click", function (event) {
    var target = event.target.closest("button");
    if (!target || !App.data()) return;
    if (target.dataset.period) {
      state.period = target.dataset.period;
      App.remember("strategies-period", state.period);
      render(App.data());
    } else if (target.dataset.strategy) {
      state.strategy = state.strategy === target.dataset.strategy ? null : target.dataset.strategy;   // second clic : tout
      App.remember("strategy", state.strategy || "");
      render(App.data());
      // Téléphone : amène les marchés de la stratégie touchée à l'écran.
      if (state.strategy && window.matchMedia("(max-width: 640px)").matches) {
        el["strategy-hint"].scrollIntoView({ behavior: REDUCED_MOTION ? "auto" : "smooth", block: "start" });
      }
    } else if (target.dataset.market) {
      select(target.dataset.market);
    }
  });

  App.start({ onLoading: showLoading, onRender: render, onError: showError });
})();
