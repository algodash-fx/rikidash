"""Prépare la version admin de RikiDash pour l'artefact Claude (dossier _artefact/, jamais versionné).

Copie les pages du site (Parrainage comprise) et ajoute js/artifact.js, qui lit les vrais
chiffres et le parrainage dans la base privée de l'artefact au lieu de scripts/admin.py.
Aucune donnée n'est copiée : les chiffres arrivent par la base (scripts/export_artifact.py).
"""
import shutil
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / "_artefact"
PAGES = ["index.html", "calendrier.html", "marches.html", "parrainage.html"]
HOOK = '<script src="js/layout.js"></script>'
# Chart.js depuis jsDelivr (autorisé par les artefacts), même version que js/vendor/.
VENDOR = '<script src="js/vendor/chart.umd.min.js"></script>'
CDN = '<script src="https://cdn.jsdelivr.net/npm/chart.js@4.4.7/dist/chart.umd.min.js"></script>'


def main():
    try:
        sys.stdout.reconfigure(encoding="utf-8")
    except (AttributeError, ValueError):
        pass
    if OUT.exists():
        shutil.rmtree(OUT)
    OUT.mkdir()
    shutil.copy2(ROOT / "favicon.svg", OUT / "favicon.svg")
    shutil.copytree(ROOT / "css", OUT / "css")
    shutil.copytree(ROOT / "js", OUT / "js", ignore=shutil.ignore_patterns("vendor"))
    shutil.copy2(ROOT / "scripts" / "artefact" / "artifact.js", OUT / "js" / "artifact.js")
    for page in PAGES:
        html = (ROOT / page).read_text(encoding="utf-8")
        if html.count(HOOK) != 1:
            raise SystemExit(f"{page} : balise layout.js introuvable")
        html = html.replace(VENDOR, CDN).replace(HOOK, '<script src="js/artifact.js"></script>\n  ' + HOOK)
        (OUT / page).write_text(html, encoding="utf-8")
    print(f"Artefact prêt dans {OUT}")


if __name__ == "__main__":
    main()
