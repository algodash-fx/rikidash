/*
 * RikiDash - adaptateur de la version admin publiée en artefact Claude (privé).
 *
 * Chargé avant js/data.js uniquement dans l'artefact (voir scripts/build_artifact.py).
 * Il remplace les deux sources de la version admin locale :
 *   - data/dashboard.json  -> document « dash/latest » de la base de l'artefact
 *     (vrais montants, envoyés chaque soir par la tâche planifiée) ;
 *   - api/parrainage        -> document « prive/parrainage » (modifiable depuis la page).
 * Les règles de la base (déclarées à la publication) réservent lecture et écriture
 * au propriétaire de l'artefact : même partagé, personne d'autre ne voit ces données.
 */
window.RikiArtifact = (function () {
  "use strict";

  var TIMEOUT_MS = 10000;
  var dbPromise = null;

  function withTimeout(promise) {
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { reject(new Error("Délai dépassé")); }, TIMEOUT_MS);
      promise.then(function (value) { clearTimeout(timer); resolve(value); },
        function (error) { clearTimeout(timer); reject(error); });
    });
  }

  /* La base de l'artefact (null si indisponible : déconnecté, aperçu…). */
  function db() {
    if (!dbPromise) {
      dbPromise = new Promise(function (resolve) {
        var tries = 0;
        (function wait() {
          if (window.claude && typeof window.claude.use === "function") {
            window.claude.use("db").then(resolve, function () { resolve(null); });
          } else if (tries++ < 100) {
            setTimeout(wait, 100);
          } else {
            resolve(null);
          }
        })();
      });
    }
    return dbPromise.then(function (store) {
      if (!store) throw new Error("Base de l'artefact indisponible.");
      return store;
    });
  }

  function loadDashboard() {
    return withTimeout(db().then(function (store) { return store.doc("dash/latest").get(); }))
      .then(function (snap) {
        var body = snap.exists ? snap.data() : null;
        if (!body || typeof body.json !== "string") return { status: { ok: false, code: "NO_DATA" } };
        return JSON.parse(body.json);
      });
  }

  function loadReferrals() {
    return withTimeout(db().then(function (store) { return store.doc("prive/parrainage").get(); }))
      .then(function (snap) {
        var body = snap.exists ? snap.data() : {};
        return { entries: Array.isArray(body.entries) ? body.entries : [], savedAt: body.savedAt || null };
      });
  }

  /* Mêmes contrôles que scripts/admin.py (clean_entry). */
  function clean(item) {
    var email = String(item.email || "").trim().toLowerCase();
    if (!/^[^@\s]{1,100}@[^@\s]{1,100}\.[^@\s]{2,30}$/.test(email)) throw new Error("Adresse e-mail invalide : " + email.slice(0, 60));
    var month = String(item.month || "");
    if (!/^20\d\d-(0[1-9]|1[0-2])$/.test(month)) throw new Error("Mois invalide (format attendu AAAA-MM).");
    var amount = Math.round(Number(item.amount) * 100) / 100;
    if (!isFinite(amount) || amount < 0 || amount > 1e9) throw new Error("Montant invalide.");
    var id = String(item.id || "").slice(0, 40);
    if (!/^[A-Za-z0-9_-]{4,40}$/.test(id)) throw new Error("Identifiant invalide.");
    return {
      id: id, email: email, month: month, amount: amount,
      note: String(item.note || "").trim().slice(0, 300),
      addedAt: String(item.addedAt || "").slice(0, 30) || new Date().toISOString().slice(0, 19) + "Z"
    };
  }

  function saveReferrals(entries) {
    var data;
    try {
      if (!Array.isArray(entries) || entries.length > 5000) throw new Error("Format de données invalide.");
      data = { entries: entries.map(clean), savedAt: new Date().toISOString().slice(0, 19) + "Z" };
    } catch (error) {
      return Promise.reject(error);
    }
    return withTimeout(db().then(function (store) { return store.doc("prive/parrainage").set(data); }))
      .then(function () { return data; }, function () { throw new Error("Enregistrement impossible."); });
  }

  return { loadDashboard: loadDashboard, loadReferrals: loadReferrals, saveReferrals: saveReferrals };
})();
