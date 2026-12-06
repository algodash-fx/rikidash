#!/usr/bin/env python3
"""
RikiDash - version admin (privée, sur ton PC uniquement).

Lance le dashboard sur http://127.0.0.1:8767 avec ton vrai solde en USDT (le site public
affiche une simulation sur un capital choisi) et, en plus, la page Parrainage : e-mails des
filleuls et commissions reçues, enregistrés dans prive/parrainage.json, un fichier qui reste
sur ton PC (ignoré par git, jamais publié sur GitHub Pages).

Au démarrage, le script récupère aussi les données MoonX à jour (scripts/fetch_moonx.py,
lecture seule) pour que la version admin affiche ton vrai compte.

Utilisation :
    python scripts/admin.py                  # ouvre le navigateur sur la page Parrainage
    python scripts/admin.py --no-browser     # sans ouvrir le navigateur
    python scripts/admin.py --no-fetch       # sans récupérer les données MoonX

Sécurité : le serveur n'écoute que sur ta machine (127.0.0.1), ne sert que les fichiers
du site (jamais .env ni les scripts) et refuse les requêtes venant d'un autre site.
Aucune dépendance : uniquement la bibliothèque standard de Python.
"""

import argparse
import json
import os
import re
import subprocess
import sys
import threading
import webbrowser
from datetime import datetime, timezone
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PRIVATE_DIR = ROOT / "prive"
REFERRALS_FILE = PRIVATE_DIR / "parrainage.json"

HOST = "127.0.0.1"
PORT = 8767
ALLOWED_HOSTS = {f"127.0.0.1:{PORT}", f"localhost:{PORT}"}
ALLOWED_ORIGINS = {f"http://{host}" for host in ALLOWED_HOSTS}
MAX_BODY = 1_000_000
MAX_ENTRIES = 5000

# Seuls ces fichiers sont servis : pages, style, scripts du site, données du dashboard.
PUBLIC_PATTERNS = [
    re.compile(r"^[a-z0-9_-]+\.html$"),
    re.compile(r"^favicon\.svg$"),
    re.compile(r"^css/[a-z0-9_./-]+\.css$"),
    re.compile(r"^js/[a-z0-9_./-]+\.js$"),
    re.compile(r"^data/dashboard\.json$"),
]

LOCK = threading.Lock()


# ------------------------------------------------------------------ données

def empty():
    return {"entries": []}


def load_referrals():
    if not REFERRALS_FILE.exists():
        return empty()
    try:
        data = json.loads(REFERRALS_FILE.read_text(encoding="utf-8"))
    except ValueError:
        return empty()
    return data if isinstance(data, dict) and isinstance(data.get("entries"), list) else empty()


def clean_entry(item):
    """Ligne de parrainage validée, ou ValueError avec un message en français."""
    if not isinstance(item, dict):
        raise ValueError("Ligne invalide.")
    email = str(item.get("email", "")).strip().lower()
    if not re.fullmatch(r"[^@\s]{1,100}@[^@\s]{1,100}\.[^@\s]{2,30}", email):
        raise ValueError(f"Adresse e-mail invalide : {email[:60]}")
    month = str(item.get("month", ""))
    if not re.fullmatch(r"20\d\d-(0[1-9]|1[0-2])", month):
        raise ValueError("Mois invalide (format attendu AAAA-MM).")
    try:
        amount = round(float(item.get("amount")), 2)
    except (TypeError, ValueError):
        raise ValueError("Montant invalide.")
    if not 0 <= amount <= 1_000_000_000:
        raise ValueError("Montant invalide.")
    entry_id = str(item.get("id", ""))[:40]
    if not re.fullmatch(r"[A-Za-z0-9_-]{4,40}", entry_id):
        raise ValueError("Identifiant invalide.")
    return {
        "id": entry_id,
        "email": email,
        "month": month,
        "amount": amount,
        "note": str(item.get("note", "")).strip()[:300],
        "addedAt": str(item.get("addedAt", ""))[:30] or datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
    }


def save_referrals(payload):
    entries = payload.get("entries") if isinstance(payload, dict) else None
    if not isinstance(entries, list) or len(entries) > MAX_ENTRIES:
        raise ValueError("Format de données invalide.")
    data = {"entries": [clean_entry(item) for item in entries],
            "savedAt": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")}
    PRIVATE_DIR.mkdir(exist_ok=True)
    with LOCK:
        # Copie de sécurité de la version précédente, puis écriture atomique.
        if REFERRALS_FILE.exists():
            (PRIVATE_DIR / "parrainage.backup.json").write_bytes(REFERRALS_FILE.read_bytes())
        temp = PRIVATE_DIR / "parrainage.tmp"
        temp.write_text(json.dumps(data, ensure_ascii=False, indent=1), encoding="utf-8")
        os.replace(temp, REFERRALS_FILE)
    return data


# ------------------------------------------------------------------ serveur

class Handler(SimpleHTTPRequestHandler):
    # Types fixés à la main : sous Windows, le registre peut annoncer .js en text/plain.
    extensions_map = {".html": "text/html; charset=utf-8", ".css": "text/css; charset=utf-8",
                      ".js": "text/javascript; charset=utf-8", ".json": "application/json; charset=utf-8",
                      ".svg": "image/svg+xml", "": "application/octet-stream"}

    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(ROOT), **kwargs)

    def log_message(self, fmt, *args):          # journal discret : seulement les erreurs (log_error)
        pass

    def log_error(self, fmt, *args):
        sys.stderr.write("  " + (fmt % args) + "\n")

    def end_headers(self):
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        super().end_headers()

    def _host_ok(self):
        return self.headers.get("Host", "") in ALLOWED_HOSTS

    def _json(self, status, payload):
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        if not self._host_ok():
            return self.send_error(403)
        path = self.path.split("?", 1)[0].split("#", 1)[0]
        if path == "/api/parrainage":
            return self._json(200, load_referrals())
        relative = path.lstrip("/") or "index.html"
        if ".." in relative or not any(p.fullmatch(relative) for p in PUBLIC_PATTERNS):
            return self.send_error(404)
        self.path = "/" + relative
        return super().do_GET()

    def do_HEAD(self):
        return self.send_error(405)

    def do_PUT(self):
        if not self._host_ok():
            return self.send_error(403)
        origin = self.headers.get("Origin")
        if origin and origin not in ALLOWED_ORIGINS:
            return self.send_error(403)
        route = self.path.split("?", 1)[0]
        savers = {"/api/parrainage": save_referrals}
        if route not in savers:
            return self.send_error(404)
        if "application/json" not in self.headers.get("Content-Type", ""):
            return self._json(415, {"error": "Format attendu : JSON."})
        length = int(self.headers.get("Content-Length") or 0)
        if length <= 0 or length > MAX_BODY:
            return self._json(413, {"error": "Données trop volumineuses."})
        try:
            payload = json.loads(self.rfile.read(length).decode("utf-8"))
            data = savers[route](payload)
        except ValueError as error:
            return self._json(400, {"error": str(error)})
        return self._json(200, data)

    do_POST = do_PUT


def fetch_moonx():
    """Met à jour data/dashboard.json avec tes vraies données (lecture seule)."""
    print("Récupération des données MoonX…")
    try:
        subprocess.run([sys.executable, str(ROOT / "scripts" / "fetch_moonx.py")], cwd=str(ROOT), timeout=180)
    except (OSError, subprocess.TimeoutExpired) as error:
        print(f"Données MoonX non mises à jour ({type(error).__name__}) : les dernières connues restent affichées.")


def main():
    parser = argparse.ArgumentParser(description="RikiDash, version admin (privée).")
    parser.add_argument("--no-browser", action="store_true", help="ne pas ouvrir le navigateur")
    parser.add_argument("--no-fetch", action="store_true", help="ne pas récupérer les données MoonX")
    args = parser.parse_args()
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass

    if not args.no_fetch:
        fetch_moonx()
    try:
        server = ThreadingHTTPServer((HOST, PORT), Handler)
    except OSError:
        print(f"Le port {PORT} est déjà utilisé : la version admin est sans doute déjà ouverte.")
        print(f"Ouvre http://127.0.0.1:{PORT}/parrainage.html dans ton navigateur.")
        return 1
    url = f"http://127.0.0.1:{PORT}/parrainage.html"
    print(f"\nRikiDash admin ouvert sur {url}")
    print("Ferme cette fenêtre (ou Ctrl+C) pour arrêter.\n")
    if not args.no_browser:
        threading.Timer(0.6, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    return 0


if __name__ == "__main__":
    sys.exit(main())
