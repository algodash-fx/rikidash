"""Prépare les vrais chiffres pour l'artefact admin, SANS appeler MoonX.

Lit les données publiées à 18 h (montants ramenés à une base de 1 000 USDT), retrouve le
rapport réel / publié grâce aux trades déjà connus dans data/dashboard.json (local, vrais
montants), remet tout à l'échelle réelle et écrit prive/artefact_dashboard.json (jamais publié).
La tâche planifiée envoie ensuite ce fichier dans la base privée de l'artefact.
"""
import json
import sys
import urllib.request
from datetime import datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))
from fetch_moonx import MONEY_FIELDS, scale_items  # noqa: E402

PUBLISHED_URL = "https://algodash-fx.github.io/rikidash/data/dashboard.json"
LOCAL = ROOT / "data" / "dashboard.json"
OUT = ROOT / "prive" / "artefact_dashboard.json"


def main():
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except (AttributeError, ValueError):
            pass
    with urllib.request.urlopen(f"{PUBLISHED_URL}?t={int(datetime.now().timestamp())}", timeout=30) as response:
        published = json.loads(response.read().decode("utf-8"))
    local = json.loads(LOCAL.read_text(encoding="utf-8")) if LOCAL.exists() else None

    if not published.get("scaled"):
        data = published                                   # déjà à l'échelle réelle (ne devrait pas arriver)
    else:
        real_by_id = {t["id"]: t for t in (local or {}).get("trades", []) if isinstance(t, dict) and t.get("id")}
        real = pub = 0.0
        for t in published.get("trades", []):
            twin = real_by_id.get(t.get("id"))
            if twin and isinstance(t.get("pnl"), (int, float)) and isinstance(twin.get("pnl"), (int, float)):
                real += abs(twin["pnl"]); pub += abs(t["pnl"])
        if pub <= 0:
            raise SystemExit("Aucun trade commun avec data/dashboard.json : lance une fois RikiDash Admin.bat.")
        ratio = real / pub
        data = dict(published)
        data.pop("scaled", None)
        account = dict(published.get("account") or {})
        for field in MONEY_FIELDS["account"]:
            if isinstance(account.get(field), (int, float)):
                account[field] = round(account[field] * ratio, 6)
        account["wallets"] = [
            {**w, **{f: round(w[f] * ratio, 6) for f in MONEY_FIELDS["account"] if isinstance(w.get(f), (int, float))}}
            for w in account.get("wallets") or []]
        data["account"] = account
        data["positions"] = scale_items(published.get("positions") or [], "position", ratio)
        data["trades"] = scale_items(published.get("trades") or [], "trade", ratio)
        if local and "deposits" in local:
            data["deposits"] = local["deposits"]

    text = json.dumps(data, ensure_ascii=False, separators=(",", ":"))
    if "@" in text:
        raise SystemExit("Une adresse e-mail se trouve dans les données : export annulé.")
    OUT.parent.mkdir(exist_ok=True)
    OUT.write_text(text, encoding="utf-8")
    print(f"OK : {len(data.get('trades', []))} trades, données du {data.get('generatedAt')}, écrit dans {OUT}")


if __name__ == "__main__":
    main()
