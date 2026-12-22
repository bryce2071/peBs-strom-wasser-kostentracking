"""Zähler 1.8.0, 2.8.0 und Wasser: Auslesen, Tagesreihe, geschätzte Stände, Prognose (erfundene Daten)."""

import datetime as dt
import math

import pytest

from custom_components.pebs_strom_wasser import auslesen, strom, wasser, zaehler

TAG = dt.timedelta(days=1)
HEUTE = dt.date(2026, 12, 20)

BESTAETIGUNG = """Ablesebestätigung
Energieart: Strom
Zählernummer: 1ABC00****5678 ET 1.8.0
Zählerstand: 15600

Energieart: Strom
Zählernummer: 1ABC00****5678 2.8.0
Zählerstand: 7100

Ablesedatum: 19.12.2026
"""
WASSER_BESTAETIGUNG = """Ablesebestätigung
Energieart: Wasser
Zählernummer: ****78
Zählerstand: 250

Ablesedatum: 19.12.2026
"""
WASSER_SPALTEN = """Gemeindewerke Musterdorf
Ihr Verbrauch und Ihre Kosten vom 01.01.2023 bis 31.12.2023
Wasser 154 m³ 450,00 EUR
Schmutzwasser 154 m³ 370,50 EUR
Zählernummer: 123456
Vorjahresverbrauch: 160 m³.
01.01.2023 - 18.12.2023 19.12.2023 - 31.12.2023
Zählerstand alt 500 m³ 650 m³
Zählerstand neu 650 m³ 654 m³
Ableseart (Zählerstand neu): Ablesung Netz rechnerisch ermittelt
"""
EINSPEISUNG = """Stadtwerke Musterstadt
Abrechnung Einspeisung
Ihre Einspeisung vom 01.05.2025 bis 31.12.2025
Zählernummer: 1ABC0012345678
01.05.2025 - 31.12.2025 0 kWh 3.000 kWh 3.000 kWh 03* Menge 3.000 kWh
*03 rechnerisch ermittelt
3.000 kWh 0,0811 EUR/ kWh -243,30 EUR < Vergütung
"""


def beleg(text, bid=1, titel="Dokument"):
    b = auslesen.beleg_lesen({"id": bid, "titel": titel, "datum": "2026-12-20", "text": text})
    b.update({"quelle": "paperless", "id": bid, "titel": titel})
    return b


def verbrauch(t):
    """Winter 50, Sommer 5 kWh am Tag."""
    return 27.5 + 22.5 * math.cos((t.timetuple().tm_yday - 15) / 365 * 2 * math.pi)


def reihe(von, bis, tageswert, start=0.0):
    aus, s, t = {}, start, von
    while t <= bis:
        s += tageswert(t)
        aus[t.isoformat()] = s
        t += TAG
    return aus


def stand(tag, wert, art=None, quelle="paperless", nr="1ABC"):
    return {"datum": tag, "stand": float(wert), "zaehler": nr, "nummer": nr, "quelle": quelle, "art": art}


def test_ablesebestaetigung_trennt_bezug_und_einspeisung():
    bs = [beleg(BESTAETIGUNG)]
    assert bs[0]["arten"] == ["zaehler"]
    hand = [{"id": "a", "sparte": "strom", "datum": "2026-01-01", "stand": 9000, "zaehler": "1ABC0012345678"}]
    bezug = strom.zaehlerstaende(bs, hand, None)
    assert [(z["stand"], z["zaehler"], z["nummer"]) for z in bezug] == [
        (9000.0, "1ABC0012345678", "1ABC0012345678"), (15600.0, "1ABC0012345678", "1ABC0012345678")]
    ein = strom.zaehlerstaende(bs, [], None, "kWh", "einspeisung")
    assert [z["stand"] for z in ein] == [7100.0] and ein[0]["art"] == "kunde"


def test_wasser_bestaetigung_und_spalten():
    bs = [beleg(WASSER_SPALTEN, 1), beleg(WASSER_BESTAETIGUNG, 2)]
    w = wasser.auswerten(bs, {}, {"personen": 4}, HEUTE.isoformat())
    assert [(z["datum"], z["stand"]) for z in w["zaehler"]] == [
        ("2022-12-31", 500.0), ("2023-12-18", 650.0), ("2023-12-31", 654.0), ("2026-12-19", 250.0)]
    assert [(j["jahr"], j["m3"]) for j in w["jahre"]] == [(2022, 160.0), (2023, 154.0)]


def test_einspeisung_staende_rechnerisch():
    b = beleg(EINSPEISUNG)
    assert [(z["datum"], z["stand"], z.get("art")) for z in b["zaehler"]] == [
        ("2025-04-30", 0.0, None), ("2025-12-31", 3000.0, "geschaetzt")]
    assert strom.zaehlerstaende([b], [], None) == []


def test_sensor_null_und_ruecksprung():
    r = zaehler.bereinigen({"2026-01-01": 100, "2026-01-02": 0, "2026-01-03": 110, "2026-01-04": 60,
                            "2026-01-05": 120}, 250)
    assert list(r.values()) == [100, 110, 120]


@pytest.fixture
def haus():
    von = dt.date(2024, 6, 1)
    echt = reihe(von, HEUTE, verbrauch)
    # Vergleichszähler verliert 4 kWh Sockel und zählt nur 60 %
    vergleich = reihe(von, HEUTE, lambda t: max(0.0, verbrauch(t) - 4) * 0.6, 500)
    sensor = {t: v for t, v in echt.items() if t >= "2026-03-01"}
    staende = [stand("2024-05-31", 0), stand("2024-12-31", echt["2024-12-31"] * 0.5),
               stand("2025-06-30", echt["2025-06-30"]), stand("2026-12-19", echt["2026-12-19"], "kunde")]
    return echt, sensor, vergleich, staende


def test_rekonstruktion_und_geschaetzter_stand(haus):
    echt, sensor, vergleich, staende = haus
    e = zaehler.auswerten("bezug", staende, HEUTE.isoformat(), sensor=sensor, vergleich=vergleich, sensor_id="sensor.x")
    assert e["stand_art"] == "sensor" and e["geeicht"]
    falsch = [a for a in e["ablesungen"] if a.get("auffaellig")]
    assert [a["datum"] for a in falsch] == ["2024-12-31"]
    assert falsch[0]["eher"] == pytest.approx(echt["2024-12-31"], rel=0.02)
    jan = next(m for m in e["monate"] if m["monat"] == "2025-01")
    assert jan["menge"] == pytest.approx(echt["2025-01-31"] - echt["2024-12-31"], rel=0.02)
    assert jan["herkunft"] == {"r": 1.0}


def test_prognose_rechnet_nicht_mit_dem_winter_hoch(haus):
    _, sensor, vergleich, staende = haus
    e = zaehler.auswerten("bezug", staende, HEUTE.isoformat(), sensor=sensor, vergleich=vergleich,
                          preis=lambda t: (0.3, 10.0))
    p = e["prognose"]
    soll = sum(verbrauch(HEUTE + i * TAG) for i in range(1, 366))
    assert p["zwoelf"]["menge"] == pytest.approx(soll, rel=0.03)
    assert p["zwoelf"]["unten"] < p["zwoelf"]["menge"] < p["zwoelf"]["oben"]
    assert p["einfach"]["aus30"] > 1.6 * soll and p["einfach"]["sommer"] < 0.4 * soll
    assert p["zwoelf"]["kosten"] == pytest.approx(p["zwoelf"]["menge"] * 0.3 + 120, rel=0.01)
    assert abs(p["rueckblick"]["abweichung"]) < 0.05
    assert e["saison"]["winter"]["mittel"] > 3 * e["saison"]["sommer"]["mittel"]


def test_anderer_sensor_nur_als_verlauf(haus):
    echt, _, vergleich, staende = haus
    fremd = {t: v + 40000 for t, v in vergleich.items()}
    e = zaehler.auswerten("bezug", staende[:1] + staende[2:3], HEUTE.isoformat(), sensor=fremd)
    assert e["sensor"] is None and e["stand_art"] == "fortgeschrieben"
    assert e["stand"] == pytest.approx(echt[HEUTE.isoformat()], rel=0.1)


def test_wasser_wechsel_ohne_einbautag():
    st = [stand("2022-12-31", 500, nr="A"), stand("2023-12-31", 700, nr="A"), stand("2026-12-19", 300, "kunde", nr="B")]
    e = zaehler.auswerten("wasser", st, HEUTE.isoformat())
    assert e["wechsel"]["einbau"].startswith("2025-0")
    assert [round(j["menge"] / 10) for j in e["jahre"]][:3] == [20, 20, 20]
    assert e["prognose"]["zwoelf"]["menge"] == pytest.approx(200, rel=0.05)


def test_ohne_staende_und_nur_einer():
    assert "prognose" not in zaehler.auswerten("wasser", [], HEUTE.isoformat())
    assert zaehler.auswerten("wasser", [stand("2026-12-01", 5)], HEUTE.isoformat())["stand"] == 5


def test_alle_ohne_daten():
    erg = zaehler.alle({}, {}, {}, [], {}, HEUTE.isoformat(), strom.preis_am)
    assert set(erg) == {"bezug", "einspeisung", "wasser"}
