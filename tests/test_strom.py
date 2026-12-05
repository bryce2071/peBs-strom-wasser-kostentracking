"""Strom: Verträge, Zählerstände, Kosten je Jahr, Prognose, Abschlag und Schlussrechnung (erfundene Daten)."""

import datetime as dt

import pytest
from conftest import HEUTE, JAHRESRECHNUNG, SCHLUSSRECHNUNG, VERTRAG, ZAEHLER_PORTAL

from custom_components.pebs_strom_wasser import auslesen, strom

UTC = dt.timezone.utc


def belege():
    aus = []
    for i, (text, titel) in enumerate([(SCHLUSSRECHNUNG, "Schlussrechnung"), (JAHRESRECHNUNG, "Stromrechnung"),
                                       (VERTRAG, "Vertragsbestätigung"), (ZAEHLER_PORTAL, "Zählerstand")]):
        b = auslesen.beleg_lesen({"id": i, "titel": titel, "datum": "2026-11-15", "text": text})
        b.update({"quelle": "paperless", "id": i, "titel": titel})
        aus.append(b)
    return aus


def stunden(von: str, bis: str, kwh: float = 0.5) -> dict[int, float]:
    """Stündlicher Netzbezug wie aus der Statistik von Home Assistant (Schlüssel: Stundenbeginn in UTC-Sekunden)."""
    t = int(dt.datetime.fromisoformat(von).replace(tzinfo=UTC).timestamp())
    ende = int(dt.datetime.fromisoformat(bis).replace(tzinfo=UTC).timestamp())
    return {h: kwh for h in range(t, ende, 3600)}


def auswerten(hand=None):
    ha = {"monate": {}, "stunden_bezug": stunden("2026-11-01T00:00", "2026-12-05T00:00")}
    return strom.auswerten(belege(), hand or {}, ha, HEUTE, UTC)


@pytest.fixture
def ergebnis():
    return auswerten()


def test_vertraege_lueckenlos(ergebnis):
    vs = ergebnis["vertraege"]
    assert [v["lieferant"] for v in vs] == ["Stadtwerke Musterstadt", "Ostrom", "Octopus Energy"]
    assert vs[1]["von"] == "2025-04-01" and vs[1]["bis"] == "2026-08-31"  # endet am Tag vor dem neuen Vertrag
    akt = ergebnis["aktuell"]
    assert akt["lieferant"] == "Octopus Energy" and akt["status"] == "aktiv"
    assert akt["preisgarantie_bis"] == "2027-08-31" and akt["kuendigungsfrist_monate"] == 1


def test_zaehlerstand_wird_aus_home_assistant_fortgeschrieben(ergebnis):
    letzter = ergebnis["zaehler"][-1]
    # seit dem Ablesetag 15.11.: 19 volle Tage × 24 h × 0,5 kWh
    assert letzter["fortgeschrieben"] and letzter["seit"] == "2026-11-15"
    assert letzter["stand"] == 15500 + 19 * 24 * 0.5
    roll = ergebnis["rollierend"]
    assert roll["bis"] == HEUTE and ergebnis["kwh_jahr_quelle"] == "zaehler"
    # 365 Tage zurück liegt mitten in der Jahresrechnung: linear zwischen 5.000 und 13.000
    vor = 5000 + 8000 * (dt.date(2025, 12, 5) - dt.date(2025, 3, 31)).days / 365
    assert roll["menge"] == pytest.approx(letzter["stand"] - vor, abs=1)


def test_fortschreiben_braucht_statistik_bis_zum_ablesetag():
    staende = [{"datum": "2026-01-10", "stand": 100.0, "zaehler": "A"}]
    zu_kurz = stunden("2026-02-01T00:00", "2026-03-01T00:00")
    assert strom.fortschreiben(staende, zu_kurz, dt.date(2026, 3, 1), UTC) is None
    passt = stunden("2026-01-01T00:00", "2026-03-01T00:00", 0.25)
    neu = strom.fortschreiben(staende, passt, dt.date(2026, 3, 1), UTC)
    assert neu["stand"] == 100 + (dt.date(2026, 3, 1) - dt.date(2026, 1, 11)).days * 24 * 0.25


def test_fremder_zaehler_in_home_assistant_stoert_nicht():
    """Home Assistant misst oft einen eigenen Zähler mit anderem Stand – genutzt werden nur Differenzen."""
    staende = [{"datum": "2026-11-01", "stand": 20000.0, "zaehler": "A"}]
    ha = stunden("2026-10-01T00:00", "2026-11-11T00:00", 1.0)
    neu = strom.fortschreiben(staende, ha, dt.date(2026, 11, 11), UTC)
    assert neu["stand"] == 20000 + 9 * 24


def test_kosten_je_jahr_nach_verbrauch_aufgeteilt():
    # Ablesung zum Jahreswechsel: der Winter (Jan–Mär 2026) braucht mehr Strom als der Rest von 2025
    ergebnis = auswerten({"zaehler": [{"id": "z1", "sparte": "strom", "datum": "2025-12-31", "stand": 9500.0}]})
    jahre = {j["jahr"]: j for j in ergebnis["jahre"]}
    j25 = jahre[2025]
    assert j25["kosten_art"] == "rechnung" and j25["menge"] == 9500 - 1200
    # Q1 komplett + Anteil der Jahresrechnung nach Verbrauch (Arbeitspreis), Grundpreis nach Tagen
    gp_tag = 12 * 12 / 365
    rest = (2384 - gp_tag * 365) * (9500 - 5000) / 8000 + gp_tag * 275
    assert j25["kosten"] == pytest.approx(1444 + rest, abs=0.5)
    assert 30 < j25["ct_effektiv"] < 40
    assert jahre[2026]["kosten_art"] == "rechnung_und_schaetzung" and jahre[2026]["tage_geschaetzt"] > 200


def test_preisverlauf_teilt_vertrag_bei_preisaenderung_laut_rechnung():
    vs = [{"von": "2024-07-28", "bis": "2025-03-27", "lieferant": "X", "ap_ct_brutto": 39.5, "gp_monat_brutto": 12.0}]
    rech = [{"von": "2024-07-28", "bis": "2024-12-31", "ap_ct_brutto": 39.5, "lieferant": "X"},
            {"von": "2025-01-01", "bis": "2025-03-27", "ap_ct_brutto": 35.9, "lieferant": "X"}]
    p = strom.preisverlauf(vs, rech, HEUTE)
    assert [(x["von"], x["bis"], x["ap_ct"]) for x in p] == [("2024-07-28", "2024-12-31", 39.5),
                                                             ("2025-01-01", "2025-03-27", 35.9)]


def test_prognose_mit_bonus_und_stromsteuer_2027(ergebnis):
    p = ergebnis["prognose"]
    assert p["ap_ct"] == 33.5 and p["bonus"] == 120.0
    assert p["kosten_jahr"] == pytest.approx(ergebnis["kwh_jahr"] * 0.335 + 12.5 * 12, abs=0.05)
    assert p["kosten_jahr1"] == pytest.approx(p["kosten_jahr"] - 120, abs=0.05)
    assert p["steuer2027"]["ap_neu_ct"] == pytest.approx(33.5 - 2.3205, abs=1e-4)


def test_abschlag_zu_niedrig_bonus_separat(ergebnis):
    ab = ergebnis["abschlag"]
    assert ab["abschlag"] == 99.0 and ab["bewertung"] == "zu_niedrig"
    assert ab["bonus_separat"] == {"betrag": 120.0, "datum": "2026-12-31"}


def test_schlussrechnung_des_alten_lieferanten_ueberfaellig(ergebnis):
    sr = next(x for x in ergebnis["schlussrechnungen"] if x["lieferant"] == "Ostrom")
    assert sr["lieferende"] == "2026-08-31"
    assert sr["frist"] == "2026-10-12" and sr["ueberfaellig"]  # sechs Wochen nach Lieferende (§ 40c EnWG)
    # Verbrauch seit der letzten Rechnung (31.03.) bis Lieferende, aus den Zählerständen
    assert sr["kwh"] == pytest.approx(14000 - 13000 - 1000 / 154, abs=1)
    assert sr["schaetzung"] and sr["ergebnis"] < 0  # Abschläge (5 × 220 €) > Kosten → Guthaben


def test_ohne_vertrag_keine_prognose():
    e = strom.auswerten([], {}, {"monate": {}}, HEUTE)
    assert e["aktuell"] is None and e["prognose"] is None and e["abschlag"] is None


def test_hand_tarif_geht_vor():
    hand = {"tarife": [{"id": "h1", "sparte": "strom", "lieferant": "Testwerk", "beginn": "2026-12-01",
                        "ap_ct_brutto": 28.0, "gp_monat_brutto": 10.0, "abschlag_eur": 80.0}],
            "zaehler": [{"id": "z1", "sparte": "strom", "datum": "2025-12-01", "stand": 1000.0},
                        {"id": "z2", "sparte": "strom", "datum": "2026-12-01", "stand": 4000.0}]}
    e = strom.auswerten([], hand, {"monate": {}}, HEUTE)
    assert e["aktuell"]["lieferant"] == "Testwerk" and e["kwh_jahr"] == 3000
    assert e["prognose"]["kosten_jahr"] == pytest.approx(3000 * 0.28 + 120, abs=0.01)
