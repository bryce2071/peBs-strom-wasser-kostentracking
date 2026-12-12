"""Ablageorte aus peBs Ordnerstruktur: die Ordner zu Themen (z. B. „versicherungen“ oder „gesundheit/kasse“) in allen
Drive-Bereichen, etwa „Meine Dateien“ und einem gemeinsamen Ordner – die eine Stelle, an der peBs-Integrationen ihre
Drive-Ordner nachsehen. Hat ein Bereich dort noch keine angelegte Struktur, nennt peBs Ordnerstruktur (ab 1.9.0) die
vorhandenen Ordner, die sie den Themen zuordnet („geschaetzt“). Ohne peBs Ordnerstruktur (oder solange dort weder eine
Struktur angelegt noch ein Bereich eingelesen ist) bleibt es bei den eigenen Einstellungen bzw. der eigenen Suche.

Gleiche Datei in peBs Kontoauszüge, Versicherungen & Verträge, Krankenkassenleistungen und Strom & Wasser – Änderungen
dort mitziehen. Dienst, Felder und Themen-Schlüssel beschreibt das README von peBs Ordnerstruktur (ab 1.8.0).
"""

from __future__ import annotations

import logging
from typing import TYPE_CHECKING, Any

if TYPE_CHECKING:
    from homeassistant.core import HomeAssistant

_LOGGER = logging.getLogger(__name__)

ORDNERSTRUKTUR = "pebs_ordnerstruktur"
DIENST = "ablageorte"


async def abfragen(hass: HomeAssistant, themen: list[str]) -> dict[str, Any] | None:
    """Antwort von ``pebs_ordnerstruktur.ablageorte`` – None, wenn es den Dienst nicht gibt oder er nicht antwortet."""
    if not hass.services.has_service(ORDNERSTRUKTUR, DIENST):
        return None
    try:
        antwort = await hass.services.async_call(ORDNERSTRUKTUR, DIENST, {"themen": list(themen)}, blocking=True,
                                                 return_response=True)
    except Exception as err:  # noqa: BLE001 – ohne Ablageorte geht es mit den eigenen Ordnern weiter
        _LOGGER.debug("Ablageorte von peBs Ordnerstruktur nicht lesbar: %s", err)
        return None
    return antwort if isinstance(antwort, dict) else None


def ordner_aus(antwort: dict[str, Any] | None, themen: list[str], gemeinsam_zuerst: bool = False) -> list[str]:
    """Ordner (vollständige Pfade auf dem WebDAV-Server) zu den Themen – ohne fehlende und doppelte. Liegt ein Ordner in
    einem anderen der Liste, bleibt nur der äußere (er wird samt Unterordnern gelesen). Reihenfolge wie die Themen;
    mit ``gemeinsam_zuerst`` kommen Ordner aus gemeinsamen Bereichen vor die aus dem eigenen."""
    if not antwort:
        return []
    gemeinsam = {b.get("ziel"): bool(b.get("gemeinsam")) for b in antwort.get("bereiche") or [] if isinstance(b, dict)}
    treffer: list[tuple[int, str]] = []
    for thema in themen:
        for o in (antwort.get("themen") or {}).get(thema) or []:
            if not isinstance(o, dict) or o.get("vorhanden") is False:
                continue
            pfad = "/" + str(o.get("pfad") or "").strip().strip("/")
            if pfad != "/":
                treffer.append((0 if gemeinsam_zuerst and gemeinsam.get(o.get("ziel")) else 1, pfad))
    aus: list[str] = []
    for _rang, pfad in sorted(treffer, key=lambda t: t[0]):
        if any(pfad == a or pfad.startswith(a + "/") for a in aus):
            continue  # liegt schon in einem Ordner der Liste
        kinder = [i for i, a in enumerate(aus) if a.startswith(pfad + "/")]
        if kinder:  # umfasst Ordner der Liste: an die Stelle des ersten, die übrigen fallen weg
            aus[kinder[0]] = pfad
            for i in reversed(kinder[1:]):
                del aus[i]
        else:
            aus.append(pfad)
    return aus


async def ordner_fuer(hass: HomeAssistant, themen: list[str], gemeinsam_zuerst: bool = False) -> list[str] | None:
    """Ordner zu den Themen aus peBs Ordnerstruktur; None, wenn es peBs Ordnerstruktur (ab 1.8.0) nicht gibt,
    [] wenn es dort (noch) keine passenden Ordner gibt."""
    antwort = await abfragen(hass, themen)
    if antwort is None:
        return None
    return ordner_aus(antwort, themen, gemeinsam_zuerst)
