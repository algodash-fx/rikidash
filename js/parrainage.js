/*
 * RikiDash - page Parrainage (version admin uniquement).
 *
 * Tu saisis ici l'e-mail de chaque filleul et la commission reçue pour un mois donné.
 * Les lignes sont lues et enregistrées par scripts/admin.py dans prive/parrainage.json,
 * un fichier qui reste sur ton PC. Les e-mails sont toujours affichés partiellement
 * masqués (jea•••@gmail.com), pour pouvoir filmer l'écran sans les dévoiler.
 */
(function () {
  "use strict";

  var D = window.RikiData;
  var App = window.RikiApp;
  var API = "api/parrainage";
  var CURRENCY = "USDT";
  var MONTHS = ["janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août",
    "septembre", "octobre", "novembre", "décembre"];
  var SHORT_MONTHS = ["janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."];
  var REDUCED_MOTION = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  var state = { entries: [], editing: null, ready: false, chart: null };
  var el = {};
  ["stats", "chart", "chart-state", "chart-total", "people", "people-count", "months", "notice", "saved", "live-dot",
    "form", "form-title", "form-error", "emails", "f-email", "f-month", "f-amount", "f-note", "f-submit", "f-cancel"]
    .forEach(function (id) { el[id] = document.getElementById(id); });

  // ------------------------------------------------------------- utilitaires

  /* « jean.dupont@gmail.com » -> « jea•••@gmail.com » */
  function maskEmail(email) {
    var parts = String(email).split("@");
    var local = parts[0] || "";
    var keep = local.length <= 3 ? 1 : 3;
    return local.slice(0, keep) + "•••@" + (parts[1] || "");
  }

  /* « 2026-12 » -> « décembre 2026 » (ou « déc. 26 » en version courte) */
  function monthLabel(month, short) {
    var parts = month.split("-").map(Number);
    return short ? SHORT_MONTHS[parts[1] - 1] + " " + String(parts[0]).slice(2) : MONTHS[parts[1] - 1] + " " + parts[0];
  }

  function currentMonth() { return D.today().slice(0, 7); }

  function shiftMonth(month, delta) {
    var parts = month.split("-").map(Number);
    var date = new Date(Date.UTC(parts[0], parts[1] - 1 + delta, 1));
    return date.getUTCFullYear() + "-" + String(date.getUTCMonth() + 1).padStart(2, "0");
  }

  function newId() {
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  }

  function sum(list) { return list.reduce(function (total, e) { return total + e.amount; }, 0); }

  function showNotice(text, isError) {
    el.notice.hidden = !text;
    el.notice.textContent = text || "";
    el.notice.classList.toggle("is-error", Boolean(isError));
  }

  // ---------------------------------------------------- lecture / écriture

  function load() {
    var source = window.RikiArtifact ? window.RikiArtifact.loadReferrals() : fetch(API + "?t=" + Date.now(), { cache: "no-store" })
      .then(function (response) {
        if (!response.ok) throw new Error("HTTP " + response.status);
        return response.json();
      });
    return source
      .then(function (data) {
        state.entries = data.entries || [];
        state.ready = true;
        el.saved.textContent = data.savedAt ? "Enregistré " + D.ago(data.savedAt) : "Aucune commission enregistrée";
        render();
      })
      .catch(function () {
        state.ready = false;
        el["live-dot"].classList.add("is-error");
        showNotice(window.RikiArtifact
          ? "Parrainage indisponible pour le moment : vérifie que tu es connecté à claude.ai, puis recharge la page."
          : "Cette page ne fonctionne que dans la version admin, sur ton PC : " +
            "double-clique sur « RikiDash Admin.bat » dans le dossier du projet.", true);
        el.form.querySelectorAll("input, button").forEach(function (input) { input.disabled = true; });
        render();
      });
  }

  /* Enregistre toute la liste. En cas d'échec, revient à la version précédente. */
  function save(entries, done) {
    var previous = state.entries;
    state.entries = entries;
    render();
    el["f-submit"].disabled = true;
    var request = window.RikiArtifact ? window.RikiArtifact.saveReferrals(entries) : fetch(API, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ entries: entries })
    }).then(function (response) {
      return response.json().catch(function () { return {}; }).then(function (body) {
        if (!response.ok) throw new Error(body.error || "Enregistrement impossible.");
        return body;
      });
    });
    return request.then(function (data) {
      state.entries = data.entries;
      el.saved.textContent = "Enregistré à l’instant";
      showNotice("");
      if (done) done();
      render();
    }).catch(function (error) {
      state.entries = previous;
      showNotice((error.message || "Enregistrement impossible.") + " Rien n’a été modifié.", true);
      render();
    }).then(function () {
      el["f-submit"].disabled = false;
    });
  }

  // ------------------------------------------------------------------ calculs

  function byPerson() {
    var people = {};
    state.entries.forEach(function (e) {
      var p = people[e.email] || (people[e.email] = { email: e.email, total: 0, months: {}, first: e.month, last: e.month });
      p.total += e.amount;
      p.months[e.month] = true;
      if (e.month < p.first) p.first = e.month;
      if (e.month > p.last) p.last = e.month;
    });
    return Object.keys(people).map(function (k) { return people[k]; })
      .sort(function (a, b) { return b.total - a.total; });
  }

  function byMonth() {
    var months = {};
    state.entries.forEach(function (e) { (months[e.month] = months[e.month] || []).push(e); });
    return months;
  }

  // ------------------------------------------------------------------ rendu

  function stat(label, value, valueTone, sub) {
    return '<div class="card stat"><span class="stat-label">' + label + "</span>" +
      '<span class="stat-value ' + (valueTone || "") + '">' + D.escapeHtml(value) + "</span>" +
      '<span class="stat-sub">' + D.escapeHtml(sub) + "</span></div>";
  }

  function renderStats(people, months) {
    var now = currentMonth();
    var thisMonth = sum(months[now] || []);
    var lastMonth = sum(months[shiftMonth(now, -1)] || []);
    var total = sum(state.entries);
    var newThisMonth = people.filter(function (p) { return p.first === now; }).length;
    el.stats.innerHTML =
      stat("Filleuls", String(people.length), "", newThisMonth ? "+" + newThisMonth + " ce mois-ci" : "Aucun nouveau ce mois-ci") +
      stat("Commissions totales", D.money(total, CURRENCY), total > 0 ? "is-positive" : "",
        (Object.keys(months).length) + D.NBSP + "mois" + " de commissions") +
      stat("Ce mois-ci", D.money(thisMonth, CURRENCY), thisMonth > 0 ? "is-positive" : "",
        "Mois dernier " + D.money(lastMonth, CURRENCY)) +
      stat("Moyenne par filleul", people.length ? D.money(total / people.length, CURRENCY) : "–", "",
        "Depuis le début");
  }

  function renderChart(months) {
    var keys = Object.keys(months).sort();
    if (!keys.length) {
      el["chart-total"].textContent = "";
      el["chart-state"].innerHTML = App.stateHtml(state.ready
        ? "Ajoute ta première commission avec le formulaire." : "Données de parrainage indisponibles.", false);
      return;
    }
    // Les 12 derniers mois (ou depuis le premier mois saisi), mois vides compris.
    var end = currentMonth() > keys[keys.length - 1] ? currentMonth() : keys[keys.length - 1];
    var start = shiftMonth(end, -11) > keys[0] ? shiftMonth(end, -11) : keys[0];
    var labels = [], values = [];
    for (var m = start; m <= end; m = shiftMonth(m, 1)) {
      labels.push(monthLabel(m, true));
      values.push(Math.round(sum(months[m] || []) * 100) / 100);
    }
    el["chart-total"].textContent = D.money(values.reduce(function (a, b) { return a + b; }, 0), CURRENCY, true) +
      " sur " + (values.length) + D.NBSP + "mois";
    el["chart-state"].innerHTML = "";

    if (!state.chart) {
      Chart.defaults.font.family = "Inter, system-ui, -apple-system, 'Segoe UI', sans-serif";
      Chart.defaults.color = "#8a8f8d";
      state.chart = new Chart(el.chart, {
        type: "bar",
        data: { labels: [], datasets: [{ data: [], backgroundColor: "#00d9a3", borderRadius: 8, maxBarThickness: 38 }] },
        options: {
          responsive: true,
          maintainAspectRatio: false,
          animation: REDUCED_MOTION ? false : { duration: 600 },
          scales: {
            x: { grid: { display: false }, border: { color: "rgba(255, 255, 255, 0.1)" }, ticks: { maxRotation: 0, autoSkipPadding: 12 } },
            y: { beginAtZero: true, border: { display: false }, grid: { color: "rgba(255, 255, 255, 0.05)" },
              ticks: { maxTicksLimit: 5, callback: function (v) { return D.compact(v).replace(/^\+/, ""); } } }
          },
          plugins: {
            legend: { display: false },
            tooltip: {
              backgroundColor: "#0a0a0a", borderColor: "rgba(255, 255, 255, 0.1)", borderWidth: 1, padding: 12,
              cornerRadius: 12, displayColors: false, titleColor: "#8a8f8d", bodyColor: "#ffffff",
              callbacks: { label: function (c) { return "Commissions : " + D.money(c.parsed.y, CURRENCY); } }
            }
          }
        }
      });
    }
    state.chart.data.labels = labels;
    state.chart.data.datasets[0].data = values;
    state.chart.update();
  }

  function renderPeople(people) {
    el["people-count"].textContent = people.length ? String(people.length) : "";
    el.emails.innerHTML = people.map(function (p) {
      return '<option value="' + D.escapeHtml(p.email) + '">' + D.escapeHtml(maskEmail(p.email)) + "</option>";
    }).join("");
    if (!people.length) {
      el.people.innerHTML = App.emptyBlock(state.ready ? "Aucun filleul pour l’instant." : "Données indisponibles.");
      return;
    }
    var rows = people.map(function (p) {
      var count = Object.keys(p.months).length;
      return "<tr>" +
        '<td><span class="symbol">' + D.escapeHtml(maskEmail(p.email)) + "</span>" +
        '<span class="row-note">Depuis ' + monthLabel(p.first) + " · " + count + D.NBSP + "mois de commissions</span></td>" +
        '<td class="num pnl is-positive">' + D.money(p.total, CURRENCY, true) + "</td>" +
        "</tr>";
    }).join("");
    el.people.innerHTML = '<div class="table-wrap"><table class="trades"><thead><tr>' +
      '<th scope="col">Filleul</th><th scope="col" class="num">Total</th></tr></thead><tbody>' + rows + "</tbody></table></div>";
  }

  function renderMonths(months) {
    var keys = Object.keys(months).sort().reverse();
    if (!keys.length) {
      el.months.innerHTML = App.emptyBlock(state.ready ? "Les commissions saisies apparaîtront ici, mois par mois." : "Données indisponibles.");
      return;
    }
    el.months.innerHTML = keys.map(function (month) {
      var list = months[month].slice().sort(function (a, b) { return b.amount - a.amount; });
      var rows = list.map(function (e) {
        return '<tr class="' + (state.editing === e.id ? "is-editing" : "") + '">' +
          '<td><span class="symbol">' + D.escapeHtml(maskEmail(e.email)) + "</span>" +
          (e.note ? '<span class="row-note">' + D.escapeHtml(e.note) + "</span>" : "") + "</td>" +
          '<td class="num pnl is-positive">' + D.money(e.amount, CURRENCY, true) + "</td>" +
          '<td class="row-actions">' +
          '<button type="button" class="mini-button" data-edit="' + e.id + '">Modifier</button>' +
          '<button type="button" class="mini-button is-danger" data-delete="' + e.id + '">Supprimer</button>' +
          "</td></tr>";
      }).join("");
      return '<div class="month-block">' +
        '<div class="month-head"><span class="month-name">' + monthLabel(month) + "</span>" +
        '<span class="pill">' + D.plural(list.length, "filleul") + "</span>" +
        '<span class="month-total is-positive">' + D.money(sum(list), CURRENCY, true) + "</span></div>" +
        '<div class="table-wrap"><table class="trades"><tbody>' + rows + "</tbody></table></div></div>";
    }).join("");
  }

  function render() {
    var people = byPerson();
    var months = byMonth();
    renderStats(people, months);
    renderChart(months);
    renderPeople(people);
    renderMonths(months);
  }

  // ---------------------------------------------------------------- formulaire

  function resetForm() {
    state.editing = null;
    el.form.reset();
    el["f-month"].value = currentMonth();
    el["form-title"].textContent = "Ajouter une commission";
    el["f-submit"].textContent = "Ajouter";
    el["f-cancel"].hidden = true;
    el["form-error"].hidden = true;
  }

  function formError(text) {
    el["form-error"].hidden = !text;
    el["form-error"].textContent = text || "";
  }

  el.form.addEventListener("submit", function (event) {
    event.preventDefault();
    if (!state.ready) return;
    var email = el["f-email"].value.trim().toLowerCase();
    var month = el["f-month"].value;
    var amount = Number(String(el["f-amount"].value).replace(",", "."));
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]{2,}$/.test(email)) { formError("Adresse e-mail invalide."); el["f-email"].focus(); return; }
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) { formError("Choisis un mois."); el["f-month"].focus(); return; }
    if (!el["f-amount"].value || isNaN(amount) || amount < 0) { formError("Indique le montant de la commission."); el["f-amount"].focus(); return; }
    formError("");

    var entry = { id: state.editing || newId(), email: email, month: month, amount: Math.round(amount * 100) / 100,
      note: el["f-note"].value.trim(), addedAt: new Date().toISOString().slice(0, 19) + "Z" };
    var entries = state.editing
      ? state.entries.map(function (e) { return e.id === state.editing ? Object.assign({}, e, entry, { addedAt: e.addedAt }) : e; })
      : state.entries.concat([entry]);
    save(entries, function () {
      var keepMonth = month;
      resetForm();
      el["f-month"].value = keepMonth;            // saisie de plusieurs filleuls du même mois
      el["f-email"].focus();
    });
  });

  el["f-cancel"].addEventListener("click", function () { resetForm(); render(); });

  document.addEventListener("click", function (event) {
    var target = event.target.closest("button");
    if (!target) return;
    if (target.dataset.edit) {
      var entry = state.entries.filter(function (e) { return e.id === target.dataset.edit; })[0];
      if (!entry) return;
      state.editing = entry.id;
      el["f-email"].value = entry.email;
      el["f-month"].value = entry.month;
      el["f-amount"].value = entry.amount;
      el["f-note"].value = entry.note || "";
      el["form-title"].textContent = "Modifier une commission";
      el["f-submit"].textContent = "Enregistrer";
      el["f-cancel"].hidden = false;
      render();
      el.form.scrollIntoView({ behavior: REDUCED_MOTION ? "auto" : "smooth", block: "center" });
      el["f-amount"].focus();
    } else if (target.dataset.delete) {
      var victim = state.entries.filter(function (e) { return e.id === target.dataset.delete; })[0];
      if (!victim) return;
      var question = "Supprimer la commission de " + maskEmail(victim.email) + " (" + monthLabel(victim.month) + ", " +
        D.money(victim.amount, CURRENCY) + ") ?";
      if (!window.confirm(question)) return;
      if (state.editing === victim.id) resetForm();
      save(state.entries.filter(function (e) { return e.id !== victim.id; }));
    }
  });

  // --------------------------------------------------------------- démarrage

  App.setupMask(render);
  resetForm();
  load();
})();
