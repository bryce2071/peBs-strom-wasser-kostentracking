"""peBs-Verbund (ab 1.20.0): Hinweise für die Zentrale im peBs Assistenten (ab 1.69.0) – ohne Home Assistant.

Beschreibung des Verbunds: ``docs/verbund.md`` im Repo peBs-Assistent. Die Zentrale holt die Hinweise über
``verbund_eintraege`` und meldet Antworten aus anderen Integrationen über ``verbund_status``. Die Hinweise hier haben
keine gleiche Sache in anderen Integrationen (Thema mit Vorsatz „sw_“) – der Verbund zeigt aber darunter, was die
anderen dazu wissen (Buchungen des Versorgers über ``haendler:``, Dokumente über ``paperless:``), und schließt mit
einer Antwort hier auch die Claude-Fragen und Aufgaben, die aus dem Hinweis entstanden sind.
"""

from __future__ import annotations

import re
from typing import Any

QUELLE_NAME = "peBs Strom & Wasser"
KARTEN = {"ordnung": "custom:pebs-paperless-ordnung-karte", "vorsorge": "custom:pebs-vorsorge-karte"}
KARTE = "custom:pebs-strom-wasser-karte"
STATUS = ("offen", "erledigt", "ignoriert", "spaeter")
MAX_DOKUMENTE = 10


def wg_schluessel(quelle: str, eintrag_id: str) -> str:
    """Schlüssel wie PebsWeitergeben.schluessel in den Karten (FNV-1a über UTF-16, Basis 36)."""
    h = 0x811C9DC5
    roh = f"{quelle}|{eintrag_id}".encode("utf-16-le")
    for i in range(0, len(roh), 2):
        h ^= roh[i] | (roh[i + 1] << 8)
        h = (h * 0x01000193) & 0xFFFFFFFF
    ziffern = "0123456789abcdefghijklmnopqrstuvwxyz"
    aus = ""
    while True:
        h, r = divmod(h, 36)
        aus = ziffern[r] + aus
        if not h:
            return f"w{aus}"


def _name(t: Any) -> str:
    return re.sub(r"\s+", " ", str(t or "")).strip().lower()[:60]


def versorger(ergebnis: dict[str, Any]) -> dict[str, str]:
    """Bereich → Name des Versorgers (aktueller Stromlieferant, Wasserversorger laut Konto)."""
    aus = {}
    akt = (ergebnis.get("strom") or {}).get("aktuell") or {}
    if akt.get("lieferant"):
        aus["strom"] = _name(akt["lieferant"])
    wk = ((ergebnis.get("versorger") or {}).get("wasser") or {})
    if wk.get("name"):
        aus["wasser"] = _name(wk["name"])
    return aus


def bezuege(h: dict[str, Any], namen: dict[str, str]) -> list[str]:
    aus: list[str] = []
    for b in (h.get("beispiele") or [])[:MAX_DOKUMENTE]:
        pid = b.get("id") if isinstance(b, dict) else None
        if isinstance(pid, int) or (isinstance(pid, str) and pid.isdigit()):
            aus.append(f"paperless:{pid}")
    if namen.get(h.get("bereich") or ""):
        aus.append(f"haendler:{namen[h['bereich']]}")
    return list(dict.fromkeys(aus))


def status(antwort: dict[str, Any] | None) -> str:
    art = (antwort or {}).get("art")
    v = (antwort or {}).get("verbund") or {}
    if art == "erledigt":
        return "erledigt"
    if art == "ignorieren":
        return "ignoriert" if v.get("status") != "erledigt" else "erledigt"
    return "offen"


def eintraege(ergebnis: dict[str, Any]) -> list[dict[str, Any]]:
    namen = versorger(ergebnis)
    aus = []
    for h in ergebnis.get("hinweise") or []:
        a = h.get("antwort") or {}
        art = str(h["id"]).split(":", 1)[0].split("_", 1)[0]
        aus.append({
            "id": h["id"], "art": "hinweis", "thema": f"sw_{art}", "titel": str(h.get("titel") or "")[:200],
            "text": str(h.get("text") or "")[:400], "status": status(a), "schwere": h.get("schwere") or "",
            "datum": h.get("frist") or h.get("erstmals"), "zeit": a.get("zeit"), "bezuege": bezuege(h, namen),
            "schluessel": wg_schluessel(QUELLE_NAME, f"hinweis:{h['id']}"), "verbund": a.get("verbund"),
            "link": {"karte": KARTEN.get(h.get("bereich") or "", KARTE), "parameter": {"pebs_hinweis": h["id"]}}})
    return aus
