"""Korrigierte Rechnungen, Ablesungen am selben Tag und lückenhafte Langzeitstatistik (erfundene Daten)."""

import pytest
from conftest import HEUTE, JAHRESRECHNUNG

from custom_components.pebs_strom_wasser import auslesen, energie, markt, statistik, strom


def beleg(text, datum, bid):
    b = auslesen.beleg_lesen({"id": bid, "titel": f"Rechnung {bid}", "datum": datum, "text": text})
    b.update({"quelle": "mail", "id": bid, "titel": f"Rechnung {bid}", "datum": datum})
    return b


# erste Fassung mit geschätztem Endstand, später korrigiert nach Ablesung durch den Kunden
GESCHAETZT = (JAHRESRECHNUNG.replace("Rechnungsdatum: 15.05.2026", "Rechnungsdatum: 13.04.2026")
              .replace("5.000 13.000", "5.000 9.400").replace("Stromkosten 8.000 kWh 2.003,36 € 2.384,00 €",
                                                               "Stromkosten 4.400 kWh 1.165,55 € 1.387,00 €"))


def test_korrigierte_rechnung_ersetzt_die_alte_fassung():
    alt, neu = beleg(GESCHAETZT, "2026-04-13", "a"), beleg(JAHRESRECHNUNG, "2026-05-15", "b")
    for reihenfolge in ([alt, neu], [neu, alt]):
        rech = strom.abrechnungen(reihenfolge, [], "strom")
        assert len(rech) == 1
        r = rech[0]
        assert (r["kwh"], r["brutto"], r["korrigiert"]) == (8000.0, 2384.0, True)
        assert len(r["dokumente"]) == 2


def test_ablesung_am_selben_tag_neueres_dokument_gilt():
    alt, neu = beleg(GESCHAETZT, "2026-04-13", "a"), beleg(JAHRESRECHNUNG, "2026-05-15", "b")
    staende = strom.zaehlerstaende([neu, alt], [], None)
    am_ende = [z for z in staende if z["datum"] == "2026-03-31"]
    assert len(am_ende) == 1 and am_ende[0]["stand"] == 13000.0 and am_ende[0]["ersetzt"] == 9400.0


def test_eigene_ablesung_geht_vor():
    neu = beleg(JAHRESRECHNUNG, "2026-05-15", "b")
    hand = [{"id": "h1", "sparte": "strom", "datum": "2026-03-31", "stand": 13005.0, "zaehler": "1ABC0012345678"}]
    staende = strom.zaehlerstaende([neu], hand, None)
    assert [z["stand"] for z in staende if z["datum"] == "2026-03-31"] == [13005.0]


def test_monate_ohne_spruenge_und_luecken():
    monate = {f"2026-{m:02d}": {"bezug": 600.0, "einspeisung": 300.0, "pv": 700.0} for m in range(1, 13)}
    monate["2026-03"]["bezug"] = 36528.0      # Zähler meldete kurz 0 und dann den vollen Stand
    monate["2026-06"]["einspeisung"] = 12914.0
    monate["2026-10"]["pv"] = 0.0              # keine Daten
    sauber, weg = statistik.monate_bereinigen(monate)
    assert sauber["2026-03"]["bezug"] is None and sauber["2026-06"]["einspeisung"] is None
    assert sauber["2026-10"]["pv"] is None and sauber["2026-01"]["bezug"] == 600.0
    assert {(x["monat"], x["gruppe"], x["grund"]) for x in weg} == {
        ("2026-03", "bezug", "Sprung im Zählerstand"), ("2026-06", "einspeisung", "Sprung im Zählerstand"),
        ("2026-10", "pv", "keine Daten")}


def test_stunden_ohne_unmoegliche_werte():
    sauber, weg = statistik.stunden_bereinigen({1: 0.4, 2: 20000.0, 3: -5.0, 4: 1.2})
    assert sauber == {1: 0.4, 4: 1.2} and weg == 2


def test_unstimmige_monate_zaehlen_nicht_fuer_autarkie():
    monate = {f"2026-{m:02d}": {"bezug": 400.0, "einspeisung": 500.0, "pv": 1000.0, "wp_strom": 200.0,
                                "wp_waerme": 800.0} for m in range(1, 12)}
    monate["2025-12"] = {"bezug": 400.0, "einspeisung": 900.0, "pv": 150.0, "wp_strom": 200.0, "wp_waerme": 0.0}
    sauber, _ = statistik.monate_bereinigen(monate)
    e = energie.auswerten({"monate": sauber}, [], {}, [], HEUTE)
    dez = next(m for m in e["monate"] if m["monat"] == "2025-12")
    assert dez["unstimmig"] and "autarkie" not in dez and "jaz" not in dez
    l12 = e["letzte12"]
    assert l12["monate_stimmig"] == 11
    assert l12["autarkie"] == pytest.approx(1 - 400 / 900, abs=1e-3)  # nur stimmige Monate
    assert l12["jaz"] == 4.0


def test_zwoelf_monate_erst_ab_zehn_verwertbaren():
    monate = {f"2026-{m:02d}": {"bezug": 400.0, "einspeisung": 500.0, "pv": 1000.0} for m in range(1, 12)}
    monate["2025-12"] = {"bezug": 400.0, "einspeisung": 500.0, "pv": 1000.0}
    for m in ("2026-02", "2026-03", "2026-04"):
        monate[m]["pv"] = 0.0
    sauber, _ = statistik.monate_bereinigen(monate)
    l12 = energie.auswerten({"monate": sauber}, [], {}, [], HEUTE)["letzte12"]
    assert l12["pv"] is None and l12["autarkie"] is None and l12["bezug"] == 4800.0


def test_heizperiode_nur_mit_vollstaendigen_monaten():
    monate = {}
    for j, m in [(2025, 10), (2025, 11), (2025, 12), (2026, 1), (2026, 2), (2026, 3)]:
        monate[f"{j}-{m:02d}"] = {"wp_strom": 500.0, "wp_waerme": 1800.0}
    monate["2026-01"]["wp_waerme"] = 0.0  # Lücke
    sauber, _ = statistik.monate_bereinigen(monate)
    e = energie.auswerten({"monate": sauber}, [], {}, [], HEUTE)
    assert not [p for p in e["heizperioden"] if p["art"] == "waermepumpe"]


def test_tarifvergleich_ohne_ausreisser():
    import datetime as dt

    start = int(dt.datetime(2026, 10, 1, tzinfo=dt.timezone.utc).timestamp())
    verbrauch = {start + i * 3600: 0.5 for i in range(24 * 20)}
    spot = {h: 100.0 for h in verbrauch}
    roh = {**verbrauch, start + 5 * 3600: 30000.0}
    sauber, _ = statistik.stunden_bereinigen(roh)
    sim = markt.simulieren(sauber, spot, 19.0, 12.0, 35.0, 13.0)
    assert sim["kwh"] == round(0.5 * (24 * 20 - 1))
