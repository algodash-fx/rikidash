/*
 * RikiDash - barre latérale commune à toutes les pages.
 *
 * Chaque page contient <aside id="sidebar"> et <body data-page="...">.
 * Ce fichier y injecte le logo et le menu, met la page active en vert,
 * et gère le menu en tiroir sur mobile (bouton hamburger).
 * Pour ajouter une page : une ligne dans NAV + un fichier HTML.
 *
 * Version admin : quand le site est ouvert par scripts/admin.py (ton PC, port 8767),
 * le menu affiche en plus les pages marquées `admin` (Parrainage). Ces pages ne sont
 * jamais publiées sur GitHub Pages (voir .github/workflows/update-data.yml).
 */
(function () {
  "use strict";

  var NAV = [
    { id: "accueil", label: "Accueil", href: "index.html", icon: "M3 11.5 12 4l9 7.5V20a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z" },
    { id: "calendrier", label: "Calendrier", href: "calendrier.html", icon: "M7 3v3M17 3v3M4 8h16M5 5h14a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" },
    { id: "marches", label: "Stratégies", href: "marches.html", icon: "M4 20V10M10 20V4M16 20v-7M22 20H2" },
    { id: "parrainage", label: "Parrainage", href: "parrainage.html", admin: true,
      icon: "M16 20v-1a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v1M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM22 20v-1a4 4 0 0 0-3-3.9M16 3.1a4 4 0 0 1 0 7.8" }
  ];
  var ADMIN_PORT = "8767";
  var isAdmin = Boolean(window.RikiArtifact) || (location.port === ADMIN_PORT && /^(localhost|127\.0\.0\.1)$/.test(location.hostname));
  if (isAdmin) document.body.classList.add("is-admin");

  // Logo : le nom seul, « Riki » en vert et « Dash » en blanc.
  var LOGO = '<a class="logo" href="index.html"><span class="logo-accent">Riki</span>Dash</a>';
  var current = document.body.dataset.page;
  var sidebar = document.getElementById("sidebar");

  function icon(path) {
    return '<svg class="nav-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="' + path + '"/></svg>';
  }

  // --- Barre latérale -------------------------------------------------------
  var links = NAV.filter(function (item) { return !item.admin || isAdmin; }).map(function (item) {
    var active = item.id === current;
    return '<li><a class="nav-link' + (active ? " is-active" : "") + '" href="' + item.href + '"' +
      (active ? ' aria-current="page"' : "") + ">" + icon(item.icon) + "<span>" + item.label + "</span></a></li>";
  }).join("");
  sidebar.innerHTML = LOGO + '<nav aria-label="Navigation principale"><ul class="nav">' + links + "</ul></nav>" +
    '<p class="sidebar-foot">' + (isAdmin ? '<span class="admin-tag">Version admin · privée</span>' : "") +
    "Données MoonX · USDT<br>Heure suisse</p>";

  // --- Barre du haut, visible uniquement sur mobile --------------------------
  var topbar = document.createElement("header");
  topbar.className = "topbar";
  topbar.innerHTML =
    '<button class="hamburger" type="button" aria-label="Ouvrir le menu" aria-controls="sidebar" aria-expanded="false">' +
    "<span></span><span></span><span></span></button>" + LOGO;
  document.body.insertBefore(topbar, document.body.firstChild);

  // --- Barre d'onglets en bas, téléphone uniquement (remplace le menu hamburger) ---
  var tabs = document.createElement("nav");
  tabs.className = "tabbar";
  tabs.setAttribute("aria-label", "Navigation principale");
  tabs.innerHTML = '<ul>' + links + "</ul>";
  document.body.appendChild(tabs);

  var overlay = document.createElement("div");
  overlay.className = "overlay";
  document.body.appendChild(overlay);

  var hamburger = topbar.querySelector(".hamburger");

  function setMenu(open) {
    document.body.classList.toggle("menu-open", open);
    hamburger.setAttribute("aria-expanded", String(open));
    hamburger.setAttribute("aria-label", open ? "Fermer le menu" : "Ouvrir le menu");
  }

  hamburger.addEventListener("click", function () {
    setMenu(!document.body.classList.contains("menu-open"));
  });
  overlay.addEventListener("click", function () { setMenu(false); });
  document.addEventListener("keydown", function (event) {
    if (event.key === "Escape") setMenu(false);
  });
})();
