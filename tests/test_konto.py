"""Finanzguru-Export in Strom & Wasser: Grundsteuer, Rundfunk, Versorger und Hinweise laut Konto (erfundene Daten)."""

import json

import pytest
from conftest import FINANZGURU
from test_finanzguru import STAND, beispiel, xlsx, z

from custom_components.pebs_strom_wasser import abgaben, auslesen, auswertung, finanzguru, gesamt

OPT = {"personen": 4, "kinder": 2, "wohnflaeche": 150.0, "grundstueck": 0.0, "bodenrichtwert": 0.0, "hebesatz": 380.0,
       "versiegelt": 0.0, "pool": 0.0, "garten": 0.0, "dyn_aufschlag": 19.0, "dyn_grundpreis": 12.0,
       "wasser_tarif": {"ab": "2024-01-01", "wasser_m3_netto": 2.62, "grund_monat_netto": 3.8, "schmutz_m3": 2.15, "niederschlag_m2_jahr": 0.27}}


@pytest.fixture(scope="module")
def export():
    buchungen = finanzguru.lesen(beispiel())["buchungen"]
    return {"pfad": "/Ordner/20260115-Export-Alle_Buchungen.xlsx", **finanzguru.fuer_strom_wasser(buchungen, STAND)}


def _mail():
    b = auslesen.beleg_lesen({"id": 1, "titel": "Deine Vorschau", "datum": "2026-11-28", "text": FINANZGURU})
    b.update({"quelle": "mail", "id": 1, "titel": "Deine Vorschau"})
    return b


def test_grundsteuer_und_rundfunk_aus_dem_export(export):
    ab = abgaben.auswerten([_mail()], {}, OPT, STAND, None, None, None, None, export)
    o = {x["name"]: x for x in ab["grundsteuer"]["objekte"]}
    assert set(o) == {"Haus", "Wiese"}  # die alten Beträge aus der Vorschau-Mail zählen nicht mehr
    assert (o["Haus"]["jahresbetrag"], o["Haus"]["rate"], o["Haus"]["kassenzeichen"]) == (400.0, 100.0, "123456789012")
    assert o["Haus"]["quellen"] == ["konto"] and o["Haus"]["zahlungen_jahre"]["2025"] == 160.0
    assert ab["grundsteuer"]["summe_jahr"] == 500.0
    assert ab["grundsteuer"]["erstattungen_jahre"] == {"2026": 400.0}
    assert ab["rundfunk"]["jahr"] == 220.32 and ab["finanzguru_quelle"] == "export"
    assert all(p["quelle"] == "export" for p in ab["finanzguru"])


def test_zuordnung_ueber_kassenzeichen_mit_anteil(export):
    hand = {"grundsteuer": [{"objekt": "Musterweg 1", "abbuchung": "123456789012", "anteil": 0.5}]}
    ab = abgaben.auswerten([], hand, OPT, STAND, None, None, None, None, export)
    o = {x["name"]: x for x in ab["grundsteuer"]["objekte"]}
    assert o["Musterweg 1"]["eigener_anteil"] == 200.0 and set(o["Musterweg 1"]["quellen"]) == {"konto", "hand"}
    assert ab["grundsteuer"]["summe_jahr"] == 300.0


def test_alter_export_zaehlt_nicht(export):
    alt = {**export, "stand": "2024-06-30"}
    ab = abgaben.auswerten([_mail()], {}, OPT, STAND, None, None, None, None, alt)
    assert ab["finanzguru_quelle"] == "mail" and not ab["grundsteuer"]["erstattungen"]
    assert ab["rundfunk"]["betrag"] == 55.08


def test_konto_hinweise(export):
    ab = abgaben.auswerten([], {}, OPT, STAND, None, None, None, None, export)
    hs = auswertung.konto_hinweise({"aktuell": {"lieferant": "Oekostrom Muster"}, "vertraege": []},
                                   {"luecken": [2024, 2025]}, ab, export)
    titel = {h["bereich"]: h["titel"] for h in hs}
    assert titel["strom"] == "Neuer Stromanbieter laut Konto: Neustrom AG"
    assert "Max Mustermann" in next(h["text"] for h in hs if h["bereich"] == "abgaben")
    assert "2024 rund 930 €" in next(h["text"] for h in hs if h["bereich"] == "wasser")
    bekannt = auswertung.konto_hinweise({"aktuell": {"lieferant": "Neustrom AG"}}, {"luecken": []}, ab, export)
    assert {h["bereich"] for h in bekannt} == {"abgaben"}


def test_gesamt_mit_export(export):
    k = {"heute": STAND, "krypto": False, "versicherungen_haus": None, "preis_helfer": None, "tz": None, "opt": OPT}
    daten = {"belege": {}, "eingaben": {"tarife": [], "zaehler": [], "abrechnungen": [], "grundsteuer": [],
                                        "checkliste": {}}, "antworten": {}, "finanzguru": export}
    ha = {"monate": {}, "stunden_bezug": {}, "zaehler_strom": None, "quellen": {}}
    erg = gesamt.berechnen(k, daten, ha, {}, "1.1.0", f"{STAND}T12:00:00")
    json.dumps(erg)
    assert erg["wasser"]["konto"]["abschlag"] == 75.0 and erg["strom"]["konto"]["aktuell"] == "Neustrom AG"
    assert erg["energie"]["einspeisung"]["konto"]["erhalten"] == {"2026": 550.0}
    assert erg["finanzguru"]["datei"] == "20260115-Export-Alle_Buchungen.xlsx"
    assert any(h["id"].startswith("konto_strom_neu") for h in erg["hinweise"])
    assert erg["abgaben"]["grundsteuer"]["summe_jahr"] == 500.0


def test_unlesbare_zeile_wird_gezaehlt():
    """Grundregel ab 2.11.0: nie still weglassen – die Zahl geht an die Karte."""
    zeile = z("2026-05-04", 12.5, "Muster GmbH")
    kaputt = list(zeile)
    kaputt[3] = "##"
    erg = finanzguru.lesen(xlsx([zeile, kaputt]))
    assert len(erg["buchungen"]) == 1 and erg["nicht_uebernommen"] == 1
    assert "Betrag nicht lesbar" in erg["probleme"][0]["gruende"][0]
