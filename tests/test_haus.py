"""Wasser, Grundsteuer und Abgaben, Erbe & Vorsorge (erfundene Daten)."""

import pytest
from conftest import FINANZGURU, GRUNDSTEUER, HEUTE, WASSER_JAHR

from custom_components.pebs_strom_wasser import abgaben, auslesen, vorsorge, wasser


def beleg(text, titel="Dokument", datum="2026-01-01", bid=1):
    b = auslesen.beleg_lesen({"id": bid, "titel": titel, "datum": datum, "text": text})
    b.update({"quelle": "paperless", "id": bid, "titel": titel})
    return b


OPT = {"personen": 4, "kinder": 2, "wohnflaeche": 150.0, "grundstueck": 0.0, "bodenrichtwert": 0.0, "hebesatz": 250.0,
       "versiegelt": 0.0, "pool": 30.0, "garten": 10.0, "dyn_aufschlag": 19.0, "dyn_grundpreis": 12.0}


# ---------------------------------------------------------------- Wasser

def test_wasser_prognose_luecken_und_absetzung():
    w = wasser.auswerten([beleg(WASSER_JAHR)], {}, OPT, HEUTE)
    assert [j["jahr"] for j in w["jahre"]] == [2023] and w["jahre"][0]["m3"] == 150
    assert w["jahre"][0]["liter_person_tag"] == round(150_000 / 365 / 4)
    assert 2024 in w["luecken"] and 2025 in w["luecken"]
    p = w["prognose"]
    assert p["m3_jahr"] == 150 and p["kosten_jahr"] > 0
    assert set(p["teile"]) >= {"trinkwasser", "schmutzwasser", "grundgebuehr"}
    # Pool + Garten (40 m³) gehen nicht in den Kanal → keine Schmutzwassergebühr
    assert w["absetzung"]["m3"] == 40 and w["absetzung"]["ersparnis_jahr"] == pytest.approx(40 * w["tarif"]["schmutz_m3"],
                                                                                             abs=0.01)


def test_wasser_von_hand_nachgetragen():
    hand = {"abrechnungen": [{"id": "h1", "sparte": "wasser", "von": "2025-01-01", "bis": "2025-12-31", "m3": 160,
                              "gesamt": 990.0}]}
    w = wasser.auswerten([beleg(WASSER_JAHR)], hand, OPT, HEUTE)
    assert [j["jahr"] for j in w["jahre"]] == [2023, 2025] and 2025 not in w["luecken"]


# ---------------------------------------------------------------- Grundsteuer und Abgaben

def test_grundsteuer_baden_wuerttemberg():
    g = abgaben.grundsteuer_rechnen(600, 300, 250)
    # 600 m² × 300 €/m² = 180.000 € · 1,3 ‰ · 0,7 (Wohnen) = 163,80 € Messbetrag · 250 %
    assert g["grundsteuerwert"] == 180_000 and g["messbetrag"] == 163.8 and g["jahr"] == 409.5
    assert abgaben.bodenrichtwert_aus_steuer(409.5, 600, 250) == 300.0


def test_zwei_grundsteuer_abbuchungen_mit_gleichem_namen():
    fg = beleg(FINANZGURU, "Deine Vorschau", "2026-11-28", 2)
    ab = abgaben.auswerten([fg], {}, OPT, HEUTE, {"kosten_jahr": 3000.0}, {"kosten_jahr": 900.0}, 300.0, 1200.0)
    g = ab["grundsteuer"]
    assert sorted(o["jahresbetrag"] for o in g["objekte"]) == [48.4, 221.0]
    assert g["summe_jahr"] == 269.4 and g["faelligkeiten"][0] == {"datum": "2027-02-15", "betrag": 67.35}
    assert ab["rundfunk"]["jahr"] == pytest.approx(220.32)
    posten = {p["name"]: p["jahr"] for p in ab["hauskosten"]["posten"]}
    assert posten == {"Strom": 3000.0, "Wasser & Abwasser": 900.0, "Grundsteuer": 269.4, "Rundfunkbeitrag": 220.32,
                      "Haus-Versicherungen": 1200.0, "Einspeisevergütung": -300.0}
    assert ab["hauskosten"]["summe_monat"] == pytest.approx(sum(posten.values()) / 12, abs=0.01)


def test_abbuchung_einem_objekt_zuordnen_und_anteil():
    fg = beleg(FINANZGURU, "Deine Vorschau", "2026-11-28", 2)
    hand = {"grundsteuer": [{"id": "g1", "objekt": "Wiese am Bach", "abbuchung": "Grundsteuer Gemeinde Musterdorf (2)",
                             "flaeche": 1000, "anteil": 0.25}]}
    ab = abgaben.auswerten([fg], hand, OPT, HEUTE, None, None, None)
    o = next(x for x in ab["grundsteuer"]["objekte"] if x["name"] == "Wiese am Bach")
    assert o["jahresbetrag"] == 48.4 and o["eigener_anteil"] == 12.1
    assert set(o["quellen"]) == {"abbuchung", "hand"} and o["bodenrichtwert_impliziert"] > 0


def test_bescheid_wird_gelesen():
    ab = abgaben.auswerten([beleg(GRUNDSTEUER, "Grundsteuerbescheid 2025")], {}, OPT, HEUTE, None, None, None)
    o = ab["grundsteuer"]["objekte"][0]
    assert o["jahresbetrag"] == 221.0 and o["quellen"] == ["bescheid"] and o["dokumente"]


def test_alte_finanzguru_posten_veralten():
    alt = beleg(FINANZGURU, "Deine Vorschau", "2025-01-28", 3)
    assert all(p["veraltet"] for p in abgaben.finanzguru_posten([alt], auslesen.dt.date(2026, 12, 5)))


# ---------------------------------------------------------------- Erbe & Vorsorge

@pytest.mark.parametrize(("erwerb", "wer", "versorgung", "steuer", "haerte"), [
    (450_000, "kind", 20_500, 2_065, False),   # 29.500 € × 7 %
    (100_000, "klasse2", 0, 13_750, True),     # 80.000 €: 20 % wären 16.000 € – Härteausgleich 11.250 + 50 % × 5.000
    (380_000, "kind", 0, 0, False),            # unter dem Freibetrag
    (900_000, "ehegatte", 256_000, 15_840, False),  # 144.000 € × 11 %
])
def test_erbschaftsteuer(erwerb, wer, versorgung, steuer, haerte):
    r = vorsorge.erbschaftsteuer(erwerb, wer, versorgung)
    assert r["steuer"] == steuer and r["haerteausgleich"] is haerte


def test_steuerpflichtiger_erwerb_wird_auf_volle_100_abgerundet():
    assert vorsorge.erbschaftsteuer(400_199, "kind")["steuerpflichtig"] == 100


def test_familienheim_und_vermietete_wohnung():
    r = vorsorge.erbschaftsteuer(700_000, "kind", 0, 0, 400_000)
    assert r["abschlag_vermietet"] == 40_000 and r["steuerpflichtig"] == 260_000
    assert vorsorge.erbschaftsteuer(900_000, "kind", 0, 500_000)["steuer"] == 0


def test_versorgungsfreibetrag_kind():
    assert vorsorge.versorgung_kind(4) == 52_000 and vorsorge.versorgung_kind(17) == 20_500
    assert vorsorge.versorgung_kind(30) == 0 and vorsorge.versorgung_kind(None) == 0


def test_gesetzliche_erbfolge_zugewinn_zwei_kinder():
    q = vorsorge.erbquoten(True, 2)
    assert (q["ehegatte"], q["kind"], q["pflichtteil_kind"], q["berliner_pflichtteil_kind"]) == \
        ("1/2", "1/4", "1/8", "1/8")
    assert vorsorge.erbquoten(False, 3)["kind"] == "1/3"
    assert vorsorge.erbquoten(True, 0)["ehegatte"] == "3/4"


def test_checkliste_gefunden_offen_und_von_hand():
    docs = [beleg("", "Patientenverfügung Erika", bid=5), beleg("", "Erbschein Nachlassgericht", bid=6)]
    hand = {"checkliste": {"organspende": {"status": "erledigt", "notiz": "im Ausweis"},
                           "risikoleben": {"status": "nicht_relevant"}}}
    v = vorsorge.auswerten(docs, hand, OPT, True)
    status = {p["id"]: p["status"] for p in v["punkte"]}
    assert status["patientenverfuegung"] == "gefunden" and status["organspende"] == "erledigt"
    assert status["testament"] == "offen" and status["risikoleben"] == "nicht_relevant"
    assert v["gesamt"] == len(v["punkte"]) - 1 and v["erfuellt"] == 2
    assert len(v["erbfall_dokumente"]) == 1
    assert "Krypto" in next(p for p in v["punkte"] if p["id"] == "digital")["warum"]


def test_sorgerecht_nur_mit_kindern():
    v = vorsorge.auswerten([], {}, {**OPT, "kinder": 0}, False)
    assert next(p for p in v["punkte"] if p["id"] == "sorgerecht")["status"] == "nicht_relevant"
