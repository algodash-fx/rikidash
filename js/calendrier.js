/*
 * RikiDash - page Calendrier.
 *
 * Un mois en grille : chaque jour montre son résultat réalisé (vert en gain,
 * rouge en perte), le nombre de trades et le taux de réussite. À droite, un
 * résumé par semaine ; en haut, le total du mois. Un clic sur un jour affiche
 * ses trades fermés sous le calendrier. Les jours sont comptés en heure suisse.
 */
(function () {
  "use strict";

  var D = window.RikiData;
  var App = window.RikiApp;
  var NBSP = D.NBSP;
  var WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"];
  var MONTHS = ["Janvier", "Février", "Mars", "Avril", "Mai", "Juin", "Juillet", "Août",
    "Septembre", "Octobre", "Novembre", "Décembre"];

  // month : « AAAA-MM » affiché ; selected : « AAAA-MM-JJ » du jour cliqué.
  var state = { month: null, selected: null, mode: App.recall("calendar-mode") === "pct" ? "pct" : "money" };

  var el = {};
  ["calendar-head", "calendar", "day-card", "day-title", "day-summary", "day-detail"].forEach(function (id) {
    el[id] = document.getElementById(id);
  });

  // ------------------------------------------------------------- utilitaires

  function pad(value) { return (value < 10 ? "0" : "") + value; }

  function shiftMonth(month, delta) {
    var parts = month.split("-").map(Number);
    var date = new Date(Date.UTC(parts[0], parts[1] - 1 + delta, 1));
    return date.getUTCFullYear() + "-" + pad(date.getUTCMonth() + 1);
  }

  function monthLabel(month) {
    var parts = month.split("-").map(Number);
    return MONTHS[parts[1] - 1] + " " + parts[0];
  }

  /* « 2026-10-01 » -> « 1er octobre 2026 » */
  function longDay(isoDay) {
    var parts = isoDay.split("-").map(Number);
    return (parts[2] === 1 ? "1er" : parts[2]) + " " + MONTHS[parts[1] - 1].toLowerCase() + " " + parts[0];
  }

  /* Total d'une liste de jours : somme en USDT, ou gains composés en %. */
  function total(infos) {
    if (App.mode(state.mode) === "money") {
      return infos.reduce(function (sum, info) { return sum + info.pnl; }, 0);
    }
    return (infos.reduce(function (product, info) { return product * (1 + info.pct / 100); }, 1) - 1) * 100;
  }

  /* « +34,72 USDT » / « +1,24 % » ; `short` : version compacte pour mobile. */
  function formatValue(value, currency, short) {
    if (value === null || isNaN(value)) return "–";
    var rounded = Math.round(value * 100) / 100;
    var sign = rounded > 0 ? "+" : rounded < 0 ? "-" : "";
    var abs = Math.abs(rounded);
    // Version compacte (petites cases) : sans « % », l'unité est indiquée par le bouton USDT / %.
    if (App.mode(state.mode) === "pct") return short ? sign + D.number(abs, abs >= 10 ? 0 : 1) : sign + D.number(abs, 2) + NBSP + "%";
    if (short) return D.compact(value);
    return sign + D.number(abs, abs >= 1000 ? 0 : 2) + (currency ? NBSP + currency : "");
  }

  function valueOf(info) { return App.mode(state.mode) === "money" ? info.pnl : info.pct; }

  // ------------------------------------------------------------------ rendu

  function showLoading() {
    el["calendar-head"].innerHTML = "";
    el.calendar.innerHTML = '<span class="skeleton skeleton-calendar"></span>';
    el["day-card"].hidden = true;
  }

  function showError(error) {
    el["calendar-head"].innerHTML = "";
    el.calendar.innerHTML = '<div class="block-state">' + App.stateHtml(error.message, true) + "</div>";
    el["day-card"].hidden = true;
  }

  function render(data) {
    var currency = data.account.currency;
    var days = D.buildDays(data);
    var keys = Object.keys(days).sort();
    var today = D.today();
    var currentMonth = today.slice(0, 7);
    var firstMonth = keys.length ? keys[0].slice(0, 7) : currentMonth;
    if (!state.month) state.month = currentMonth;

    var parts = state.month.split("-").map(Number);
    var daysInMonth = new Date(Date.UTC(parts[0], parts[1], 0)).getUTCDate();
    var offset = (new Date(Date.UTC(parts[0], parts[1] - 1, 1)).getUTCDay() + 6) % 7;   // 0 = lundi
    var weekCount = Math.ceil((offset + daysInMonth) / 7);

    var monthInfos = [];
    var monthTrades = 0;
    var html = WEEKDAYS.map(function (name) { return '<div class="cal-weekday">' + name + "</div>"; }).join("") +
      '<div class="cal-weekday cal-weekday-total">Semaine</div>';
    var weeksHtml = "";

    for (var week = 0; week < weekCount; week++) {
      var weekInfos = [];
      var weekTrades = 0;
      for (var column = 0; column < 7; column++) {
        var number = week * 7 + column - offset + 1;
        if (number < 1 || number > daysInMonth) {
          html += '<div class="cal-cell is-outside" aria-hidden="true"></div>';
          continue;
        }
        var key = state.month + "-" + pad(number);
        var info = days[key];
        var dayNumber = '<span class="cal-date' + (key === today ? " is-today" : "") + '">' + number + "</span>";

        if (!info) {
          html += '<div class="cal-cell' + (key > today ? " is-future" : "") + '">' + dayNumber + "</div>";
          continue;
        }
        weekInfos.push(info);
        monthInfos.push(info);
        weekTrades += info.trades.length;
        monthTrades += info.trades.length;

        var value = valueOf(info);
        var tone = D.tone(value).replace("is-neutral", "is-flat");
        var count = info.trades.length;
        var rate = Math.round(info.wins / count * 100);
        var label = longDay(key) + " : " + formatValue(value, currency) + ", " + D.plural(count, "trade") +
          ", " + rate + " % de réussite";

        html += '<button type="button" class="cal-cell ' + tone + '" data-day="' + key + '"' +
          ' aria-pressed="' + (state.selected === key) + '" aria-label="' + D.escapeHtml(label) + '">' +
          dayNumber +
          // Dans les cases, le nombre seul : l'unité est donnée par le bouton USDT / %.
          '<span class="cal-value cal-full">' + formatValue(value, null) + "</span>" +
          '<span class="cal-value cal-short">' + formatValue(value, null, true) + "</span>" +
          '<span class="cal-detail">' + D.plural(count, "trade") + '<span class="cal-rate"> · ' + rate + NBSP + "%</span></span>" +
          "</button>";
      }

      var weekHtml = '<div class="cal-week' + (weekInfos.length ? "" : " is-empty") + '"><span class="cal-week-name">Semaine ' + (week + 1) + "</span>";
      if (weekInfos.length) {
        var weekTotal = total(weekInfos);
        weekHtml += '<span class="cal-week-total ' + D.tone(weekTotal) + '">' + formatValue(weekTotal, null) + "</span>" +
          '<span class="pill">' + D.plural(weekTrades, "trade") + "</span>";
      } else {
        weekHtml += '<span class="cal-week-total is-neutral">–</span>';
      }
      weekHtml += "</div>";
      html += weekHtml;        // dernière colonne de la grille (ordinateur)
      weeksHtml += weekHtml;   // liste sous la grille (mobile)
    }

    el.calendar.innerHTML = '<div class="cal-grid">' + html + "</div>" +
      '<div class="cal-weeks-mobile">' + weeksHtml + "</div>" +
      (keys.length ? "" : '<p class="cal-empty">Aucun trade fermé pour l’instant.</p>');

    var monthTotal = total(monthInfos);
    el["calendar-head"].innerHTML =
      '<div class="cal-nav">' +
      '<button type="button" class="icon-button" data-nav="-1" aria-label="Mois précédent"' +
      (state.month <= firstMonth ? " disabled" : "") + '><span class="arrow arrow-left"></span></button>' +
      '<h2 class="cal-month" aria-live="polite">' + monthLabel(state.month) + "</h2>" +
      '<button type="button" class="icon-button" data-nav="1" aria-label="Mois suivant"' +
      (state.month >= currentMonth ? " disabled" : "") + '><span class="arrow arrow-right"></span></button>' +
      '<button type="button" class="ghost-button" data-nav="today"' +
      (state.month === currentMonth ? " disabled" : "") + ">Ce mois</button>" +
      "</div>" +
      '<div class="cal-stats">' +
      '<div class="segmented" role="group" aria-label="Unité des résultats">' + App.modeButtons(state.mode, currency) + "</div>" +
      '<span class="cal-stats-label">Résultat du mois</span>' +
      '<span class="cal-stats-total ' + (monthInfos.length ? D.tone(monthTotal) : "is-neutral") + '">' +
      (monthInfos.length ? formatValue(monthTotal, currency) : "–") + "</span>" +
      '<span class="pill">' + D.plural(monthTrades, "trade") + "</span>" +
      "</div>";

    renderDay(data, days);
  }

  /* Trades fermés du jour sélectionné. */
  function renderDay(data, days) {
    var info = state.selected && days[state.selected];
    if (!info || state.selected.slice(0, 7) !== state.month) {
      el["day-card"].hidden = true;
      return;
    }
    var s = D.summarize(info.trades);
    el["day-card"].hidden = false;
    el["day-title"].textContent = "Trades du " + longDay(state.selected);
    el["day-summary"].innerHTML =
      '<span class="' + D.tone(s.pnl) + '">' + D.money(s.pnl, data.account.currency, true) + "</span>" +
      '<span class="pill">' + D.percent(info.pct) + "</span>" +
      '<span class="pill">' + D.plural(s.count, "trade") + " · " + Math.round(s.winRate) + " % réussis</span>";
    el["day-detail"].innerHTML = App.tradesTable(info.trades, data.account.currency, false);
  }

  // --------------------------------------------------------------- pilotage

  document.addEventListener("click", function (event) {
    var target = event.target.closest("button");
    if (!target || !App.data()) return;

    if (target.dataset.nav) {
      state.month = target.dataset.nav === "today" ? D.today().slice(0, 7) : shiftMonth(state.month, Number(target.dataset.nav));
      state.selected = null;
    } else if (target.dataset.day) {
      state.selected = state.selected === target.dataset.day ? null : target.dataset.day;   // second clic : referme
    } else if (target.dataset.mode) {
      state.mode = target.dataset.mode;
      App.remember("calendar-mode", state.mode);
    } else {
      return;
    }

    var focus = target.dataset.day ? '[data-day="' + target.dataset.day + '"]'
      : target.dataset.nav ? '[data-nav="' + target.dataset.nav + '"]' : null;
    render(App.data());
    var again = focus && document.querySelector(focus);
    if (again && !again.disabled) again.focus();
    if (target.dataset.day && state.selected) {
      el["day-card"].scrollIntoView({ behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
        block: window.matchMedia("(max-width: 640px)").matches ? "start" : "nearest" });
    }
  });

  App.start({ onLoading: showLoading, onRender: render, onError: showError });
})();
