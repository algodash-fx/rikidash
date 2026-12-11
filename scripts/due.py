"""Décide si un passage planifié doit interroger MoonX (utilisé par .github/workflows/update-data.yml).

GitHub lance les tâches planifiées avec des heures de retard et en saute : le workflow tente donc sa
chance souvent, et ce script ne laisse passer que la première tentative après 18 h (heure suisse).
Entrée : le fichier des données publiées. Sortie : lignes « go=... » et « key=... » pour GitHub Actions.
`key` change toutes les 3 heures : en cas de panne, il y a au plus un nouvel essai par tranche de 3 heures.
"""
import json
import sys
from datetime import datetime, timedelta, timezone
from pathlib import Path
from zoneinfo import ZoneInfo

ZURICH = ZoneInfo("Europe/Zurich")


def decide(data, now):
    local = now.astimezone(ZURICH)
    cut = local.replace(hour=18, minute=0, second=0, microsecond=0)
    if local < cut:
        cut -= timedelta(days=1)
    slot = int((now - cut).total_seconds() // (3 * 3600))
    key = f"moonx-{cut:%Y-%m-%d}-{slot}"
    last = ((data or {}).get("status") or {}).get("lastSuccessAt") if isinstance(data, dict) else None
    if not isinstance(data, dict):
        return False, key                    # site illisible : on attend la tentative suivante
    if not last:
        return True, key
    return datetime.fromisoformat(last.replace("Z", "+00:00")) < cut, key


def main():
    try:
        data = json.loads(Path(sys.argv[1]).read_text(encoding="utf-8"))
    except (OSError, ValueError):
        data = None
    go, key = decide(data, datetime.now(timezone.utc))
    print(f"go={str(go).lower()}\nkey={key}")


if __name__ == "__main__":
    main()
