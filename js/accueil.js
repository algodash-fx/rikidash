/*
 * RikiDash - page d'accueil.
 *
 * Chiffres clés (solde, semaine, mois, positions ouvertes), courbe du résultat
 * cumulé, positions en cours, bilan de la semaine et derniers trades fermés.
 * L'en-tête et le chargement sont dans js/app.js.
 */
(function () {
  "use strict";

  var D = window.RikiData;
  var App = window.RikiApp;
  var PERIODS = [
    { id: "1S", label: "1S" }, { id: "1M", label: "1M" }, { id: "3M", label: "3M" },
    { id: "1A", label: "1A" }, { id: "ALL", label: "Tout" }
  ];
  var WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
  var TRADES_SHOWN = 15;
  var GREEN = "#00d9a3";
  var RED = "#ff4757";
  var REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var state = {
    period: App.recall("period") || "1M",
    mode: App.recall("chart-mode") === "pct" ? "pct" : "money",
    chart: null
  };

  var el = {};
  ["hero", "stats", "mobile-summary", "mode", "period", "chart", "chart-state", "chart-total", "positions", "positions-count",
    "week", "week-range", "trades"].forEach(function (id) { el[id] = document.getElementById(id); });

  // Téléphone : courbe toujours en USDT (le bouton « % » n'y est pas affiché) et sans échelle verticale.
  var PHONE = window.matchMedia("(max-width: 640px)");
  function chartMode() { return App.mode(PHONE.matches ? "money" : state.mode); }

  // ---------------------------------------------------- états de chargement

  function showLoading() {
    el.hero.innerHTML = new Array(5).join('<div class="hero-kpi"><span class="skeleton skeleton-line"></span></div>');
    el.stats.innerHTML = new Array(5).join('<div class="card stat"><span class="skeleton skeleton-line"></span>' +
      '<span class="skeleton skeleton-line is-big"></span></div>');
    el["mobile-summary"].innerHTML = '<span class="skeleton skeleton-line is-big"></span><span class="skeleton skeleton-line"></span>';
    el["chart-state"].innerHTML = '<span class="skeleton skeleton-chart"></span>';
    el["chart-total"].textContent = "";
    var lines = new Array(5).join('<span class="skeleton skeleton-line"></span>');
    el.positions.innerHTML = lines;
    el.week.innerHTML = lines;
    el.trades.innerHTML = lines;
  }

  function showError(error) {
    var block = '<div class="block-state">' + App.stateHtml(error.message, true) + "</div>";
    el.hero.innerHTML = "";
    el.stats.innerHTML = "";
    el["mobile-summary"].innerHTML = "";
    el.mode.innerHTML = "";
    el.period.innerHTML = "";
    el["chart-total"].textContent = "";
    el["chart-state"].innerHTML = App.stateHtml(error.message, true);
    el.positions.innerHTML = block;
    el.week.innerHTML = block;
    el.trades.innerHTML = block;
  }

  // ------------------------------------------------- indicateurs du trading

  /* Quatre indicateurs sur tout l'historique : trades gagnants, profit factor, jours gagnants, trades fermés. */
  function renderHero(data) {
    var all = D.periodResult(data, "0000-00-00");
    var days = D.buildDays(data);
    var dayKeys = Object.keys(days);
    var greenDays = dayKeys.filter(function (k) { return days[k].pnl > 0; }).length;

    // Libellé court (mobile) après le long : « Trades gagnants » devient « Réussite ».
    function kpi(label, value, tone, short) {
      return '<div class="hero-kpi"><span class="hero-kpi-label"><span class="lbl-long">' + label + '</span><span class="lbl-short">' +
        (short || label) + '</span></span><span class="hero-kpi-value ' +
        (tone || "") + '">' + D.escapeHtml(value) + "</span></div>";
    }

    el.hero.innerHTML =
      kpi("Trades gagnants", all.winRate === null ? "–" : D.number(all.winRate, 0) + " %", "", "Réussite") +
      kpi("Profit factor", all.profitFactor === null ? "–" : D.number(all.profitFactor, 2),
        all.profitFactor === null ? "" : all.profitFactor >= 1 ? "is-positive" : "is-negative", "P. factor") +
      kpi("Jours gagnants", dayKeys.length ? greenDays + " / " + dayKeys.length : "–", "", "Jours verts") +
      kpi("Trades fermés", D.number(all.count, 0), "", "Trades");
  }

  // ------------------------------------------------------------ chiffres clés

  function stat(label, value, valueTone, sub, subTone, extra) {
    return '<div class="card stat' + (extra ? " " + extra : "") + '"><span class="stat-label">' + label + "</span>" +
      '<span class="stat-value ' + (valueTone || "") + '">' + D.escapeHtml(value) + "</span>" +
      '<span class="stat-sub ' + (subTone || "") + '">' + D.escapeHtml(sub) + "</span></div>";
  }

  function renderStats(data) {
    var acc = data.account;
    var cur = acc.currency;
    var today = D.today();
    var week = D.periodResult(data, D.weekStart(today));
    var month = D.periodResult(data, today.slice(0, 8) + "01");
    var latent = data.positions.reduce(function (sum, p) { return sum + (p.pnl || 0); }, 0);
    var equity = acc.equity != null ? acc.equity : acc.balance + latent;

    el.stats.innerHTML =
      (data.simulation
        ? stat("Valeur simulée", D.money(acc.balance, cur), "",
            "Départ " + D.number(data.simulation.capital, 0) + D.NBSP + cur + " · " + D.percent((acc.balance / data.simulation.capital - 1) * 100),
            D.tone(acc.balance - data.simulation.capital), "stat-main")
        : stat("Solde", D.money(acc.balance, cur), "", "Équité " + D.money(equity, cur), "", "stat-main")) +
      // Sur mobile, la semaine est déjà dans la carte « Cette semaine » et les positions dans leur carte.
      stat("Cette semaine", D.money(week.pnl, cur, true), D.tone(week.pnl),
        D.percent(week.pct) + " · " + D.plural(week.count, "trade"), D.tone(week.pnl), "stat-desktop") +
      stat("Ce mois", D.money(month.pnl, cur, true), D.tone(month.pnl),
        D.percent(month.pct) + " · " + D.plural(month.count, "trade"), D.tone(month.pnl)) +
      stat("Positions ouvertes", String(data.positions.length), "",
        data.positions.length ? "Latent " + D.money(latent, cur, true) : "Aucune position", D.tone(latent), "stat-desktop");
  }

  /* Résumé du téléphone : un grand chiffre, puis semaine, mois et réussite. Remplace les deux blocs ci-dessus. */
  function renderMobileSummary(data) {
    var cur = data.account.currency;
    var today = D.today();
    var all = D.periodResult(data, "0000-00-00");
    var week = D.periodResult(data, D.weekStart(today));
    var month = D.periodResult(data, today.slice(0, 8) + "01");

    function item(label, value, tone) {
      return '<div><span class="ms-label">' + label + '</span><span class="ms-value ' + (tone || "") + '">' +
        D.escapeHtml(value) + "</span></div>";
    }

    el["mobile-summary"].innerHTML =
      '<span class="ms-label">' + (data.simulation ? "Valeur simulée" : "Solde") + "</span>" +
      '<span class="ms-total">' + D.money(data.account.balance, cur) + "</span>" +
      '<span class="ms-gain ' + D.tone(all.pnl) + '">' + D.percent(all.pct) + " depuis le début</span>" +
      '<div class="ms-row">' +
      item("Semaine", D.percent(week.pct), D.tone(week.pnl)) +
      item("Mois", D.percent(month.pct), D.tone(month.pnl)) +
      item("Réussite", all.winRate === null ? "–" : D.number(all.winRate, 0) + " %") + "</div>";
  }

  // ------------------------------------------------------------------ courbe

  function renderControls(data) {
    el.mode.innerHTML = App.modeButtons(state.mode, data.account.currency);
    el.period.innerHTML = PERIODS.map(function (p) {
      return '<button type="button" data-period="' + p.id + '" aria-pressed="' + (state.period === p.id) + '">' +
        p.label + "</button>";
    }).join("");
  }

  /* Premier jour (AAAA-MM-JJ) de la période choisie, ou null pour « Tout ». */
  function cutoffDay(period) {
    var today = D.today();
    if (period === "1S") return D.shiftDay(today, -6);
    var parts = today.split("-").map(Number);
    var date = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    if (period === "1M") date.setUTCMonth(date.getUTCMonth() - 1);
    else if (period === "3M") date.setUTCMonth(date.getUTCMonth() - 3);
    else if (period === "1A") date.setUTCFullYear(date.getUTCFullYear() - 1);
    else return null;
    return date.toISOString().slice(0, 10);
  }

  /*
   * Points de la courbe : résultat réalisé cumulé depuis le début de la période.
   * 1S : un point par trade fermé ; autres périodes : un point par jour de trading.
   */
  function buildSeries(data) {
    var cutoff = cutoffDay(state.period);
    var result = D.periodResult(data, cutoff || "0000-00-00");
    if (!result.count) return { empty: data.trades.length ? "Aucun trade fermé sur cette période." : "Aucun trade fermé pour l’instant." };

    var startBalance = result.startBalance;
    var toValue = function (cum) {
      return chartMode() === "pct" ? (startBalance > 0 ? cum / startBalance * 100 : 0) : cum;
    };
    var points = [{ label: cutoff ? D.day(cutoff, false) : "Départ", value: 0, extra: null }];
    var cumulative = 0;

    if (state.period === "1S") {
      result.trades.slice().reverse().forEach(function (t) {
        cumulative += t.pnl;
        points.push({ label: D.dateTime(t.closeTime), value: toValue(cumulative), extra: t.pnl, note: t.symbol });
      });
      return { points: points, total: result, extraLabel: "Trade" };
    }

    var days = {};
    result.trades.forEach(function (t) {
      var key = D.tradeDay(t);
      days[key] = (days[key] || 0) + t.pnl;
    });
    var withYear = state.period === "1A" || state.period === "ALL";
    Object.keys(days).sort().forEach(function (key) {
      cumulative += days[key];
      points.push({ label: D.day(key, withYear), value: toValue(cumulative), extra: days[key] });
    });
    return { points: points, total: result, extraLabel: "Résultat du jour" };
  }

  /* Trait vertical sous le curseur, pour lire la date d'un point. */
  var crosshair = {
    id: "crosshair",
    afterDatasetsDraw: function (chart) {
      var active = chart.tooltip && chart.tooltip.getActiveElements();
      if (!active || !active.length) return;
      var ctx = chart.ctx;
      ctx.save();
      ctx.beginPath();
      ctx.moveTo(active[0].element.x, chart.chartArea.top);
      ctx.lineTo(active[0].element.x, chart.chartArea.bottom);
      ctx.lineWidth = 1;
      ctx.strokeStyle = "rgba(255, 255, 255, 0.2)";
      ctx.stroke();
      ctx.restore();
    }
  };

  function rgba(hex, alpha) {
    var n = parseInt(hex.slice(1), 16);
    return "rgba(" + (n >> 16) + ", " + ((n >> 8) & 255) + ", " + (n & 255) + ", " + alpha + ")";
  }

  function createChart() {
    Chart.defaults.font.family = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
    Chart.defaults.color = "#8a8f8d";

    return new Chart(el.chart, {
      type: "line",
      data: {
        labels: [],
        datasets: [{
          data: [],
          borderWidth: 2,
          tension: 0.25,
          pointRadius: 0,
          pointHoverRadius: 5,
          pointHoverBorderColor: "#141414",
          pointHoverBorderWidth: 2,
          fill: "origin",
          backgroundColor: function (context) {
            var area = context.chart.chartArea;
            if (!area) return "transparent";
            var color = context.dataset.color || GREEN;
            var gradient = context.chart.ctx.createLinearGradient(0, area.top, 0, area.bottom);
            gradient.addColorStop(0, rgba(color, 0.28));
            gradient.addColorStop(1, rgba(color, 0));
            return gradient;
          }
        }]
      },
      options: {
        responsive: true,
        maintainAspectRatio: false,
        animation: REDUCED_MOTION ? false : { duration: 700, easing: "easeOutQuart" },
        interaction: { mode: "index", intersect: false },
        scales: {
          x: {
            grid: { display: false },
            border: { color: "rgba(255, 255, 255, 0.1)" },
            ticks: { maxTicksLimit: PHONE.matches ? 4 : 7, maxRotation: 0, autoSkipPadding: 24 }
          },
          y: {
            display: !PHONE.matches,
            border: { display: false },
            grid: {
              color: function (context) {
                return context.tick && context.tick.value === 0 ? "rgba(255,255,255,0.2)" : "rgba(255,255,255,0.05)";
              }
            },
            ticks: {
              maxTicksLimit: 6,
              callback: function (value) {
                return chartMode() === "pct"
                  ? D.number(value, Math.abs(value) < 10 && value % 1 !== 0 ? 1 : 0) + " %"
                  : D.compact(value).replace(/^\+/, "");
              }
            }
          }
        },
        plugins: {
          legend: { display: false },
          tooltip: {
            backgroundColor: "#0a0a0a",
            borderColor: "rgba(255, 255, 255, 0.1)",
            borderWidth: 1,
            padding: 12,
            cornerRadius: 12,
            displayColors: false,
            titleColor: "#8a8f8d",
            titleFont: { weight: "normal", size: 12 },
            bodyColor: "#ffffff",
            bodyFont: { size: 13 },
            callbacks: {
              label: function (context) {
                var point = context.dataset.points[context.dataIndex];
                var currency = App.data().account.currency;
                var lines = [chartMode() === "pct"
                  ? "Cumulé : " + D.percent(point.value)
                  : "Cumulé : " + D.money(point.value, currency, true)];
                if (point.extra !== null) {
                  lines.push(context.dataset.extraLabel + (point.note ? " " + point.note : "") + " : " +
                    D.money(point.extra, currency, true));
                }
                return lines;
              }
            }
          }
        }
      },
      plugins: [crosshair]
    });
  }

  function renderChart(data) {
    var series = buildSeries(data);
    if (series.empty) {
      el["chart-total"].textContent = "";
      el["chart-state"].innerHTML = App.stateHtml(series.empty, false);
      return;
    }
    var total = series.total;
    el["chart-total"].className = "chart-total " + D.tone(total.pnl);
    el["chart-total"].textContent = D.isMasked() ? D.percent(total.pct)
      : D.money(total.pnl, data.account.currency, true) + (PHONE.matches ? "" : " · " + D.percent(total.pct));
    el["chart-state"].innerHTML = "";
    if (!state.chart) state.chart = createChart();

    var color = total.pnl < 0 ? RED : GREEN;
    var dataset = state.chart.data.datasets[0];
    state.chart.data.labels = series.points.map(function (p) { return p.label; });
    dataset.data = series.points.map(function (p) { return p.value; });
    dataset.points = series.points;          // utilisé par l'infobulle
    dataset.extraLabel = series.extraLabel;
    dataset.color = color;
    dataset.borderColor = color;
    dataset.pointHoverBackgroundColor = color;
    state.chart.update();
  }

  // ------------------------------------------------------- positions en cours

  function renderPositions(data) {
    el["positions-count"].textContent = data.positions.length ? String(data.positions.length) : "";
    el.positions.closest(".card").classList.toggle("is-empty", !data.positions.length);   // carte masquée sur mobile
    el.positions.innerHTML = data.positions.length
      ? App.positionsTable(data.positions, data.account.currency)
      : App.emptyBlock("Aucune position ouverte en ce moment.");
  }

  // --------------------------------------------------------- bilan semaine

  function renderWeek(data) {
    var cur = data.account.currency;
    var monday = D.weekStart(D.today());
    var week = D.periodResult(data, monday);
    el["week-range"].textContent = "du " + D.day(monday, false) + " au " + D.day(D.shiftDay(monday, 6), false);

    // Une barre par jour, du lundi au dimanche.
    var perDay = WEEKDAYS.map(function (name, index) {
      var key = D.shiftDay(monday, index);
      var pnl = week.trades.filter(function (t) { return D.tradeDay(t) === key; })
        .reduce(function (sum, t) { return sum + t.pnl; }, 0);
      return { name: name, key: key, pnl: pnl };
    });
    var max = Math.max.apply(null, perDay.map(function (d) { return Math.abs(d.pnl); })) || 1;
    var today = D.today();
    var bars = perDay.map(function (d) {
      var height = Math.max(Math.abs(d.pnl) / max * 100, d.pnl ? 4 : 0);
      var label = d.name + " : " + (d.pnl ? D.money(d.pnl, cur, true) : "aucun trade");
      return '<div class="wbar' + (d.key === today ? " is-today" : "") + (d.key > today ? " is-future" : "") + '" title="' +
        D.escapeHtml(label) + '"><div class="wbar-track"><span class="wbar-fill ' + D.tone(d.pnl) + '" style="height:' +
        height.toFixed(1) + '%"></span></div><span class="wbar-name">' + d.name + "</span></div>";
    }).join("");

    // Marché le plus rentable de la semaine.
    var byMarket = {};
    week.trades.forEach(function (t) { byMarket[t.symbol] = (byMarket[t.symbol] || 0) + t.pnl; });
    var topMarket = Object.keys(byMarket).sort(function (a, b) { return byMarket[b] - byMarket[a]; })[0];

    function row(label, value, tone, extra) {
      return '<div class="result' + (extra ? " " + extra : "") + '"><span>' + label + '</span><span class="result-value ' + (tone || "") + '">' +
        D.escapeHtml(value) + "</span></div>";
    }

    el.week.innerHTML =
      '<div class="week-head"><span class="week-total ' + D.tone(week.pnl) + '">' + D.money(week.pnl, cur, true) + "</span>" +
      '<span class="pill ' + D.tone(week.pnl) + '">' + D.percent(week.pct) + "</span></div>" +
      '<div class="wbars" role="img" aria-label="Résultat de chaque jour de la semaine">' + bars + "</div>" +
      row("Trades fermés", String(week.count)) +
      row("Réussite", week.winRate === null ? "–" : D.number(week.winRate, 0) + " %") +
      row("Meilleur trade", week.best && week.best.pnl > 0 ? week.best.symbol + "  " + D.money(week.best.pnl, cur, true) : "–",
        week.best && week.best.pnl > 0 ? "is-positive" : "", "row-desktop") +
      row("Pire trade", week.worst && week.worst.pnl < 0 ? week.worst.symbol + "  " + D.money(week.worst.pnl, cur, true) : "–",
        week.worst && week.worst.pnl < 0 ? "is-negative" : "", "row-desktop") +
      row("Meilleur marché", topMarket && byMarket[topMarket] > 0 ? topMarket : "–", "", "row-desktop");
  }

  // ---------------------------------------------------- derniers trades fermés

  function renderTrades(data) {
    var trades = data.trades.slice(0, TRADES_SHOWN);
    el.trades.innerHTML = trades.length
      ? App.tradesTable(trades, data.account.currency, true)
      : App.emptyBlock("Aucun trade fermé pour l’instant.");
  }

  // --------------------------------------------------------------- pilotage

  function render(data) {
    renderHero(data);
    renderStats(data);
    renderMobileSummary(data);
    renderControls(data);
    renderChart(data);
    renderPositions(data);
    renderWeek(data);
    renderTrades(data);
  }

  document.addEventListener("click", function (event) {
    var target = event.target.closest("button");
    if (!target || !App.data()) return;
    if (target.dataset.mode) {
      state.mode = target.dataset.mode;
      App.remember("chart-mode", state.mode);
    } else if (target.dataset.period) {
      state.period = target.dataset.period;
      App.remember("period", state.period);
    } else {
      return;
    }
    renderControls(App.data());
    renderChart(App.data());
  });

  App.start({ onLoading: showLoading, onRender: render, onError: showError });
})();
