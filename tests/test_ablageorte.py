"""Ablageorte aus peBs Ordnerstruktur (``ablageorte.py`` – gleiche Datei in mehreren peBs-Integrationen): welche
Ordner zu den Themen gelesen werden, ohne fehlende, doppelte und verschachtelte; ohne peBs Ordnerstruktur None."""

from __future__ import annotations

import asyncio
from typing import Any

from custom_components.pebs_strom_wasser import ablageorte

ANTWORT = {
    "bereiche": [{"ziel": "drive", "name": "Meine Dateien", "wurzel": "/home/Drive", "gemeinsam": False},
                 {"ziel": "gemeinsam", "name": "Familie", "wurzel": "/Familie", "gemeinsam": True}],
    "themen": {
        "versicherungen": [{"ziel": "drive", "pfad": "/home/Drive/02 Versicherungen", "vorhanden": True},
                           {"ziel": "gemeinsam", "pfad": "/Familie/02 Versicherungen", "vorhanden": True}],
        "finanzen": [{"ziel": "drive", "pfad": "/home/Drive/01 Finanzen", "vorhanden": True}],
        "finanzen/konten": [{"ziel": "drive", "pfad": "/home/Drive/01 Finanzen/Konten & Karten", "vorhanden": True},
                            {"ziel": "gemeinsam", "pfad": "/Familie/01 Finanzen", "vorhanden": True, "ersatz": True}],
        "steuern": [{"ziel": "drive", "pfad": "/home/Drive/04 Steuern", "vorhanden": False}],
        "leer": [],
    },
}


class _Dienste:
    def __init__(self, antwort: Any = ANTWORT, da: bool = True, fehler: bool = False) -> None:
        self.antwort, self.da, self.fehler = antwort, da, fehler
        self.aufrufe: list[tuple[str, str, dict[str, Any]]] = []

    def has_service(self, domain: str, dienst: str) -> bool:
        return self.da and (domain, dienst) == ("pebs_ordnerstruktur", "ablageorte")

    async def async_call(self, domain: str, dienst: str, daten: dict[str, Any], blocking: bool = False,
                         return_response: bool = False, **_: Any) -> Any:
        self.aufrufe.append((domain, dienst, dict(daten)))
        if self.fehler:
            raise RuntimeError("geht gerade nicht")
        assert blocking and return_response
        return self.antwort


class _Hass:
    def __init__(self, **werte: Any) -> None:
        self.services = _Dienste(**werte)


def test_ordner_zu_themen() -> None:
    aus = ablageorte.ordner_aus(ANTWORT, ["versicherungen", "finanzen/konten", "steuern", "leer", "unbekannt"])
    assert aus == ["/home/Drive/02 Versicherungen", "/Familie/02 Versicherungen",
                   "/home/Drive/01 Finanzen/Konten & Karten", "/Familie/01 Finanzen"]  # 04 Steuern fehlt


def test_verschachtelte_nur_einmal() -> None:
    aus = ablageorte.ordner_aus(ANTWORT, ["finanzen/konten", "finanzen", "versicherungen"])
    assert aus == ["/home/Drive/01 Finanzen", "/Familie/01 Finanzen", "/home/Drive/02 Versicherungen",
                   "/Familie/02 Versicherungen"]


def test_gemeinsam_zuerst() -> None:
    aus = ablageorte.ordner_aus(ANTWORT, ["finanzen/konten"], gemeinsam_zuerst=True)
    assert aus == ["/Familie/01 Finanzen", "/home/Drive/01 Finanzen/Konten & Karten"]
    assert ablageorte.ordner_aus(None, ["finanzen"]) == []


def test_ordner_fuer_mit_und_ohne_ordnerstruktur() -> None:
    hass = _Hass()
    assert asyncio.run(ablageorte.ordner_fuer(hass, ["versicherungen"])) == [
        "/home/Drive/02 Versicherungen", "/Familie/02 Versicherungen"]
    assert hass.services.aufrufe == [("pebs_ordnerstruktur", "ablageorte", {"themen": ["versicherungen"]})]
    assert asyncio.run(ablageorte.ordner_fuer(_Hass(da=False), ["versicherungen"])) is None
    assert asyncio.run(ablageorte.ordner_fuer(_Hass(fehler=True), ["versicherungen"])) is None
    assert asyncio.run(ablageorte.ordner_fuer(_Hass(antwort={"themen": {}}), ["versicherungen"])) == []
