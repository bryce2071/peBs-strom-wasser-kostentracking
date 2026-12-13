"""Paperless-Ordnung, Börsenpreis-Simulation und die Gesamtauswertung (erfundene Daten)."""

import datetime as dt
import json
import math

import pytest
from conftest import (
    EINSPEISUNG,
    FINANZGURU,
    HEUTE,
    JAHRESRECHNUNG,
    KFW,
    SCHLUSSRECHNUNG,
    VERTRAG,
    WASSER_JAHR,
    ZAEHLER_PORTAL,
)

from custom_components.pebs_strom_wasser import auslesen, gesamt, markt, ordnung

UTC = dt.timezone.utc


# ---------------------------------------------------------------- Ordnung

def inventar():
    docs = [
        {"id": 1, "title": "Stromrechnung 2025", "created": "2025-05-01", "added": "2025-05-02", "correspondent": 1,
         "document_type": 1, "tags": [1], "original_file_name": "rechnung.pdf"},
        {"id": 2, "title": "Stromrechnung 2025", "created": "2025-05-01", "added": "2025-05-03", "correspondent": 1,
         "document_type": 1, "tags": [1], "original_file_name": "rechnung (1).pdf"},
        {"id": 3, "title": "2026-03-26 22-17", "created": "2026-03-26", "added": "2026-03-26", "correspondent": None,
         "document_type": None, "tags": [], "original_file_name": "2026-03-26 22-17.pdf"},
        {"id": 4, "title": "Router PIN und PUK", "created": "2026-01-10", "added": "2026-01-10", "correspondent": None,
         "document_type": None, "tags": [9], "original_file_name": "scan.pdf"},
        {"id": 5, "title": "Alte Urkunde", "created": "1971-01-01", "added": "2026-02-01", "correspondent": 1,
         "document_type": 1, "tags": [1], "original_file_name": "urkunde.pdf"},
    ]
    return {"url": "https://paperless.example", "dokumente": docs,
            "tags": [{"id": 1, "name": "Photovoltaik", "is_inbox_tag": False, "document_count": 3},
                     {"id": 2, "name": "Photovoltaikanlage", "is_inbox_tag": False, "document_count": 0},
                     {"id": 9, "name": "Posteingang", "is_inbox_tag": True, "document_count": 1}],
            "typen": [{"id": 1, "name": "Rechnung", "document_count": 3}],
            "korrespondenten": [{"id": 1, "name": "Stadtwerke Musterstadt", "document_count": 3}],
            "felder": [], "speicherpfade": [], "ansichten": []}


def test_ordnung_findet_doppel_zugangsdaten_und_posteingang():
    o = ordnung.analysieren(inventar(), HEUTE)
    befunde = {b["id"]: b for b in o["befunde"]}
    assert o["anzahl"] == 5
    assert befunde["ordnung_sensibel"]["anzahl"] == 1 and befunde["ordnung_sensibel"]["schwere"] == "hoch"
    assert befunde["ordnung_posteingang"]["anzahl"] == 1
    assert befunde["ordnung_doppelt"]["anzahl"] >= 1
    assert befunde["ordnung_dateiname"]["anzahl"] == 1
    assert befunde["ordnung_unplausibel"]["anzahl"] == 1
    assert 0 <= o["ordnungsgrad"] <= 100
    assert {x["name"] for x in o["je_typ"]} >= {"Rechnung", "ohne Typ"}


def test_ordnung_liefert_alle_dokumente_je_befund():
    """Ab 1.13.0: neben 8 Beispielen alle Dokumente eines Befunds (für die Karte zum Aufklappen und für Claude)."""
    inv = inventar()
    namen = ["PXL_20260101_1000{:02d}".format(i) for i in range(12)] + ["Screenshot_20260322_1247", "IMG_4711",
                                                                        "Scan 3", "123456789012", "Brief.pdf"]
    for i, titel in enumerate(namen):
        inv["dokumente"].append({"id": 100 + i, "title": titel, "created": "2026-01-01", "added": "2026-01-02",
                                 "correspondent": 1, "document_type": 1, "tags": [1],
                                 "original_file_name": f"{titel}.jpg"})
    inv["dokumente"].append({"id": 200, "title": "Stromrechnung Dezember 2026", "created": "2026-12-01",
                             "correspondent": 1, "document_type": 1, "tags": [1], "original_file_name": "PXL_1.jpg"})
    b = {x["id"]: x for x in ordnung.analysieren(inv, HEUTE)["befunde"]}["ordnung_dateiname"]
    assert b["anzahl"] == len(namen) + 1  # dazu „2026-03-26 22-17“ aus dem Grundbestand
    assert len(b["beispiele"]) == 8 and len(b["dokumente"]) == b["anzahl"]
    assert {d["id"] for d in b["dokumente"]} == {3} | {100 + i for i in range(len(namen))}  # 200 ist sprechend
    assert b["dokumente"][0]["url"] == "https://paperless.example/documents/3/details"
    assert "peBs Assistent" in b["text"] and "Vorlage" not in b["text"]
    viele = inventar()
    viele["dokumente"] += [{"id": 1000 + i, "title": f"IMG_{i}", "created": "2026-01-01"} for i in range(250)]
    b = {x["id"]: x for x in ordnung.analysieren(viele, HEUTE)["befunde"]}["ordnung_dateiname"]
    assert b["anzahl"] == 251 and len(b["dokumente"]) == ordnung.DOKUMENTE_MAX


# ---------------------------------------------------------------- Börsenpreise

def test_stunden_aus_api_mittelt_viertelstunden():
    start = 1_767_225_600  # 01.01.2026 00:00 UTC
    unix = [start + i * 900 for i in range(8)]
    preise = [100, 100, 120, 120, 50, 50, None, 70]
    assert markt.stunden_aus_api(unix, preise) == {start: 110.0, start + 3600: 56.667}


def test_dynamisch_lohnt_wenn_nachts_verbraucht_wird():
    start = int(dt.datetime(2026, 10, 1, tzinfo=UTC).timestamp())
    verbrauch, spot = {}, {}
    for i in range(24 * 30):
        h = start + i * 3600
        stunde = (i % 24)
        spot[h] = 40.0 if stunde < 6 else 120.0          # nachts billig
        verbrauch[h] = 2.0 if stunde < 6 else 0.2        # Laden und Heizen nachts
    sim = markt.simulieren(verbrauch, spot, 19.0, 12.0, 35.0, 13.0, UTC)
    assert sim["profilfaktor"] < 1 and sim["differenz"] < 0
    assert sorted(sim["guenstigste_stunden"]) == [0, 1, 2, 3]
    assert sim["tage"] == 30 and len(sim["je_stunde"]) == 24
    assert markt.simulieren(verbrauch, spot, 19.0, 12.0, None, None) is None  # ohne festen Preis kein Vergleich


def test_fehlende_tage_in_bloecken():
    heute = dt.date(2026, 12, 5)
    bloecke = markt.fehlende_tage({}, heute, 60)
    assert bloecke[0][0] == heute - dt.timedelta(days=60) and all((b - a).days <= 31 for a, b in bloecke)


# ---------------------------------------------------------------- Gesamtauswertung

def eintrag(text, titel, datum, quelle="paperless"):
    b = auslesen.beleg_lesen({"id": titel, "titel": titel, "datum": datum, "text": text})
    return {"relevant": auslesen.relevant(b), "beleg": b,
            "meta": {"quelle": quelle, "id": titel, "titel": titel, "datum": datum, "url": None}}


@pytest.fixture
def ergebnis():
    texte = [(SCHLUSSRECHNUNG, "Schlussrechnung", "2025-04-14"), (JAHRESRECHNUNG, "Stromrechnung", "2026-05-15"),
             (VERTRAG, "Vertrag", "2026-08-10"), (ZAEHLER_PORTAL, "Zählerstand", "2026-11-15"),
             (WASSER_JAHR, "Wasser 2023", "2024-02-01"), (EINSPEISUNG, "Einspeisung 2025", "2026-02-01"),
             (KFW, "Zusage KfW", "2026-03-19"), (FINANZGURU, "Deine Vorschau", "2026-11-28")]
    daten = {"belege": {f"paperless:{t}": eintrag(x, t, d) for x, t, d in texte},
             "eingaben": {"tarife": [], "zaehler": [], "abrechnungen": [], "grundsteuer": [], "checkliste": {}},
             "antworten": {"vorsorge_testament": {"art": "ignorieren", "notiz": "", "zeit": "2026-12-01T10:00:00"}},
             "inventar": inventar()}
    start = int(dt.datetime(2025, 12, 1, tzinfo=UTC).timestamp())
    stunden = {start + i * 3600: 0.6 + 0.4 * math.sin(i / 24 * 2 * math.pi) for i in range(24 * 369)}
    spot = {h: 90.0 + 30 * math.cos(((h // 3600) % 24) / 24 * 2 * math.pi) for h in stunden}
    monate = {f"{j}-{m:02d}": {"bezug": 600.0, "pv": 500.0, "einspeisung": 300.0, "wp_strom": 250.0,
                               "wp_waerme": 900.0, "wallbox": 150.0}
              for j in (2024, 2025, 2026) for m in range(1, 13) if f"{j}-{m:02d}" < "2026-12"}
    ha = {"monate": monate, "stunden_bezug": stunden, "zaehler_strom": None, "quellen": {"bezug": ["sensor.bezug"]}}
    k = {"heute": HEUTE, "krypto": True, "versicherungen_haus": 1000.0, "preis_helfer": 0.30, "tz": UTC,
         "opt": {"personen": 4, "kinder": 2, "wohnflaeche": 150.0, "grundstueck": 600.0, "bodenrichtwert": 300.0,
                 "hebesatz": 250.0, "versiegelt": 120.0, "pool": 0.0, "garten": 0.0, "dyn_aufschlag": 19.0,
                 "dyn_grundpreis": 12.0}}
    return gesamt.berechnen(k, daten, ha, spot, "1.0.0", "2026-12-05T12:00:00")


def test_ergebnis_ist_json(ergebnis):
    json.dumps(ergebnis)  # die Karte bekommt das Ergebnis als Dienstantwort


def test_hinweise_vollstaendig_und_eindeutig(ergebnis):
    hs = ergebnis["hinweise"]
    assert len({h["id"] for h in hs}) == len(hs)
    for h in hs:
        assert h["bereich"] in {"strom", "energie", "wasser", "abgaben", "vorsorge", "ordnung"}
        assert h["schwere"] in {"hoch", "mittel", "niedrig", "info"} and h["titel"] and h["text"]
    ids = {h["id"] for h in hs}
    assert "vorsorge_digital" in ids
    assert any(i.startswith("strom_steuer2027_") for i in ids) and any(i.startswith("strom_schluss_") for i in ids)
    ignoriert = next(h for h in hs if h["id"] == "vorsorge_testament")
    assert ignoriert["offen"] is False and ignoriert["antwort"]["art"] == "ignorieren"
    # offene Hinweise zuerst, wichtige vor Tipps
    offen = [h["offen"] for h in hs]
    assert offen == sorted(offen, reverse=True)


def test_fristen_sortiert_und_mit_schlussrechnung(ergebnis):
    fr = ergebnis["fristen"]
    assert [f["datum"] for f in fr] == sorted(f["datum"] for f in fr)
    assert fr[0]["datum"] == "2026-10-12"  # überfällige Schlussrechnung bleibt sichtbar
    titel = " | ".join(f["titel"] for f in fr)
    assert "Schlussrechnung Ostrom überfällig" in titel and "Grundsteuer" in titel and "KfW" in titel


def test_kennzahlen_passen_zusammen(ergebnis):
    kz = ergebnis["kennzahlen"]
    assert kz["lieferant"] == "Octopus Energy" and kz["strompreis_ct"] == 33.5
    assert kz["strom_kosten_jahr"] == ergebnis["strom"]["prognose"]["kosten_jahr"]
    assert kz["wasser_kosten_jahr"] == ergebnis["wasser"]["prognose"]["kosten_jahr"]
    assert kz["grundsteuer_jahr"] == ergebnis["abgaben"]["grundsteuer"]["summe_jahr"] == 269.4
    assert kz["hauskosten_monat"] == ergebnis["abgaben"]["hauskosten"]["summe_monat"]
    haus = {"strom", "energie", "wasser", "abgaben"}
    assert kz["hinweise_offen"] == sum(1 for h in ergebnis["hinweise"] if h["offen"] and h["bereich"] in haus)
    assert kz["naechste_frist"]["datum"] >= HEUTE
    assert ergebnis["dynamisch"]["monate"] and ergebnis["ordnung"]["anzahl"] == 5


def test_erbe_und_ordnung_zaehlen_getrennt_vom_haus(ergebnis):
    """Ab 1.11.0 haben Erbe & Vorsorge und die Paperless-Ordnung eigene Karten: Ihre Hinweise zählen nicht bei den
    offenen Hinweisen und im Sparpotenzial des Hauses, sondern getrennt."""
    kz = ergebnis["kennzahlen"]
    offen = [h for h in ergebnis["hinweise"] if h["offen"]]
    vorsorge = [h for h in offen if h["bereich"] == "vorsorge"]
    ordnung_hs = [h for h in offen if h["bereich"] == "ordnung"]
    assert vorsorge and ordnung_hs  # die Beispieldaten haben beides
    assert kz["vorsorge"]["hinweise_offen"] == len(vorsorge)
    assert kz["vorsorge"]["hinweise_hoch"] == sum(1 for h in vorsorge if h["schwere"] == "hoch")
    assert kz["ordnung"]["hinweise_offen"] == len(ordnung_hs) and kz["ordnung"]["hinweise_hoch"] >= 1
    assert kz["ordnung"]["ordnungsgrad"] == kz["ordnungsgrad"] == ergebnis["ordnung"]["ordnungsgrad"]
    assert kz["hinweise_offen"] + len(vorsorge) + len(ordnung_hs) == len(offen)
    assert kz["vorsorge"]["erfuellt"] == ergebnis["vorsorge"]["erfuellt"]


def test_einspeisung_und_waermepumpe(ergebnis):
    en = ergebnis["energie"]
    j25 = next(j for j in en["einspeisung"]["jahre"] if j["jahr"] == 2025)
    assert j25["betrag"] == 313.6 and j25["quelle"] == "abrechnung"
    assert en["einspeisung"]["eeg_ende"] == "2044-12-31"
    assert en["waermepumpe"]["jaz_12m"] == pytest.approx(900 / 250, abs=0.01)
    assert en["kfw"]["frist_rechnungen"] == "2027-06-30"


def test_tabellen_fuer_die_rechner_der_karte(ergebnis):
    t = ergebnis["tabellen"]
    assert t["erbschaftsteuer"]["freibetraege"]["kind"] == 400_000
    assert t["grundsteuer"]["messzahl_promille"] == 1.3 and t["grundsteuer"]["hebesatz_b"] == 250
    assert all(q["titel"] and (not q["url"] or q["url"].startswith("https://")) for q in ergebnis["quellen"].values())
