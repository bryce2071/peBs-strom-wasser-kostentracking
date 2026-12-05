"""Auslesen von Dokumenttexten (erfundene Beispiele, keine echten Daten)."""

import pytest
from conftest import (
    EINSPEISUNG,
    FINANZGURU,
    GRUNDSTEUER,
    JAHRESRECHNUNG,
    KFW,
    SCHLUSSRECHNUNG,
    VERTRAG,
    WASSER_JAHR,
    ZAEHLER_PORTAL,
)

from custom_components.pebs_strom_wasser import auslesen as a


def lesen(text, titel="Dokument", datum="2026-01-01"):
    return a.beleg_lesen({"id": 1, "titel": titel, "datum": datum, "text": text})


@pytest.mark.parametrize(("roh", "wert"), [("1.234,56", 1234.56), ("1.756", 1756.0), ("0,2950125", 0.2950125),
                                          ("-45,00", -45.0), ("−3,5", -3.5), ("", None), ("abc", None)])
def test_zahl(roh, wert):
    assert a.zahl(roh) == wert


def test_datum_und_zaehlernummer():
    assert a.datum("27.03.26") == "2026-03-27"
    assert a.datum("31.02.2026") is None
    assert a.zaehler_norm("1IAB 0O12-34") == a.zaehler_norm("11AB001234")


def test_schlussrechnung_mit_leistungs_und_verrechnungspreis():
    b = lesen(SCHLUSSRECHNUNG)
    s = b["sparten"]["strom"]
    assert b["lieferant"] == "Stadtwerke Musterstadt" and b["datum"] == "2025-04-14"
    assert (s["von"], s["bis"], s["kwh"], s["brutto"]) == ("2025-01-01", "2025-03-31", 3800.0, 1444.0)
    assert s["ap_ct_netto"] == 29.0 and s["ap_ct_brutto"] == pytest.approx(34.51, abs=1e-3)
    assert s["gp_monat_brutto"] == 10.0
    assert s["schluss"] is True and s["ergebnis"] == 45.67
    # Anfangsstand gilt am Vortag, Endstand am letzten Tag
    assert [(z["datum"], z["stand"]) for z in b["zaehler"]] == [("2024-12-31", 1200.0), ("2025-03-31", 5000.0)]


def test_jahresrechnung_mit_netto_und_brutto():
    b = lesen(JAHRESRECHNUNG)
    s = b["sparten"]["strom"]
    assert b["lieferant"] == "Ostrom"
    assert (s["kwh"], s["netto"], s["brutto"]) == (8000.0, 2003.36, 2384.0)
    assert s["ap_ct_brutto"] == 28.0 and s["gp_monat_brutto"] == 12.0
    assert s["abschlag_neu"] == 220.0 and s["ergebnis"] == 123.45 and s["schluss"] is False
    assert b["vertrag"]["ap_ct_brutto"] == 28.0  # Preise aus der Rechnung zählen auch als Vertragsdaten


@pytest.mark.parametrize(("text", "name"), [("Ihr Lieferant: grüüün Energie", "grüüün"),
                                            ("MÜNCH ENERGIE GmbH", "grüüün"), ("enercity AG", "enercity"),
                                            ("Gemeindewerke Sinzheim", "GWS Sinzheim"),
                                            ("Stadtwerke Musterstadt", "Stadtwerke Musterstadt"), ("Bäckerei", None)])
def test_lieferanten(text, name):
    assert a.lieferant(text) == name


def test_vertragsbestaetigung():
    b = lesen(VERTRAG, "Vertragsbestätigung")
    v = b["vertrag"]
    assert b["arten"] == ["vertrag"] and b["lieferant"] == "Octopus Energy"
    assert v["tarif"] == "Octopus 12M Fix" and v["beginn"] == "2026-09-01"
    assert (v["ap_ct_brutto"], v["gp_monat_brutto"]) == (33.5, 12.5)
    assert (v["bonus_eur"], v["bonus_datum"]) == (120.0, "2026-12-31")
    assert v["preisgarantie_bis"] == "2027-08-31" and v["preisgarantie_steuern_ausgenommen"] is True
    assert "laufzeit_monate" not in v  # „12M“ ist keine sichere Laufzeitangabe
    assert v["kuendigungsfrist_monate"] == 1 and v["abschlag_eur"] == 99.0
    assert v["jahresverbrauch_kalk"] == 3500.0
    assert (v["vertragsnummer"], v["kundennummer"]) == ("VN-0000123", "KD-99999")


def test_laufzeit_aus_dem_tarifnamen_geschaetzt():
    v = a.vertrag_lesen("Tarifname: Musterstrom Fix 24\nArbeitspreis brutto: 30,00 ct")
    assert v["laufzeit_monate"] == 24 and v["laufzeit_geschaetzt"] is True


def test_grundpreis_pro_jahr_wird_monatlich():
    v = a.vertrag_lesen("Tarif: Ökostrom Plus\nGrundpreis: 150,00 € pro Jahr\nArbeitspreis: 30,00 ct")
    assert v["gp_monat_brutto"] == 12.5 and v["ap_ct_brutto"] == 30.0


def test_ohne_preis_kein_vertrag():
    assert a.vertrag_lesen("Ab dem 01.01.2026 gilt unsere neue Datenschutzerklärung.") is None


def test_zaehlerstaende_aus_dem_portal():
    b = lesen(ZAEHLER_PORTAL)
    assert b["arten"] == ["zaehler"]
    assert sorted((z["datum"], z["stand"]) for z in b["zaehler"]) == [("2026-09-01", 14000.0), ("2026-11-15", 15500.0)]


def test_wasserabrechnung():
    b = lesen(WASSER_JAHR)
    w = b["sparten"]["wasser"]
    assert "strom" not in b["sparten"]
    assert (w["m3"], w["wasser_brutto"], w["schmutzwasser"], w["niederschlag"]) == (150.0, 450.0, 370.5, 21.6)
    assert w["gesamt"] == 842.10 and w["schmutz_m3_preis"] == 2.47 and w["niederschlag_m2_jahr"] == 0.18
    assert w["abschlag_neu"] == 75.0 and w["ergebnis"] == -12.34 and w["zaehler"] == "12345678"


def test_einspeisung():
    b = lesen(EINSPEISUNG)
    e = b["sparten"]["einspeisung"]
    assert "strom" not in b["sparten"]
    assert e["kwh"] == 4000.0 and e["betrag"] == 313.6 and e["ust"] == 0
    assert [p["ct"] for p in e["preise"]] == [8.11, 7.03]
    assert e["kwp"] == 9.9 and e["inbetriebnahme"] == "2024-03-15" and e["abschlag_neu"] == 26.0


def test_gas_wird_nicht_als_strom_gelesen():
    text = ("Abrechnung für Erdgas\nAbrechnungszeitraum vom 01.01.2022 bis 31.12.2022\n"
            "gesamter Erdgasverbrauch 18.250 kWh\nRechnungsbetrag 2.345,67 €\nAbschlagsbetrag für Erdgas beträgt 190,00")
    b = lesen(text)
    assert set(b["sparten"]) == {"gas"}
    assert b["sparten"]["gas"]["kwh"] == 18250.0 and b["sparten"]["gas"]["brutto"] == 2345.67
    assert "vertrag" not in b and "zaehler" not in b


def test_energietraegermix_mit_erdgas_bleibt_strom():
    b = lesen(JAHRESRECHNUNG + "\nEnergieträgermix: Erneuerbare 60 %, Erdgas 20 %, Kohle 20 %")
    assert "strom" in b["sparten"] and "gas" not in b["sparten"]


def test_grundsteuerbescheid():
    b = lesen(GRUNDSTEUER, "Grundsteuerbescheid 2025")
    g = b["grundsteuer"]
    assert g["jahresbetrag"] == 221.0 and g["hebesatz"] == 250 and g["messbetrag"] == 88.4
    assert g["quartal"] == 55.25 and g["jahr"] == 2025 and g["art"] == "bescheid"


def test_messbescheid_ohne_jahresbetrag():
    g = a.grundsteuer("Grundsteuermessbescheid\nSteuermessbetrag 88,40 EUR")
    assert g["art"] == "messbescheid" and "jahresbetrag" not in g


def test_kfw_zusage():
    b = lesen(KFW, "Zusage KfW")
    k = b["kfw"]
    assert k["zuschuss_max"] == 12345.0 and k["frist_rechnungen"] == "2027-06-30" and k["monate_nach_rechnung"] == 6
    assert k["programm"].startswith("Heizungsförderung für Privatpersonen")


def test_finanzguru_gleiche_namen_bleiben_getrennt():
    b = lesen(FINANZGURU, "Deine Vorschau")
    fg = b["finanzguru"]
    assert [f["betrag"] for f in fg] == [55.25, 12.10, 55.08]
    assert fg[2]["fraglich"] is True and fg[2]["name"] == "Rundfunkbeitrag ARD ZDF"


def test_paragraph_14a_modul_1():
    b = lesen("Stromrechnung\nIhre Wärmepumpe ist nach § 14a EnWG angemeldet (Modul 1).")
    assert b["paragraph14a"] == {"modul": 1, "waermepumpe": True}


@pytest.mark.parametrize(("titel", "text", "erwartet"), [
    ("Patientenverfügung Erika", "", ["patientenverfuegung"]),
    ("Scan 2026-01-01", "Vorsorgevollmacht\nHiermit bevollmächtige ich …", ["vorsorgevollmacht"]),
    ("Erbschein Nachlassgericht", "", ["erbfall"]),
    ("Scan 2026-02-02", "Unser gemeinschaftliches Testament\nWir setzen uns gegenseitig …", ["testament"]),
    ("Rechnung Baumarkt", "Testament-Ordner aus Karton, 2 Stück", []),  # nur Titel oder Überschrift zählt
])
def test_vorsorge_nur_titel_und_ueberschrift(titel, text, erwartet):
    assert a.vorsorge_typen(titel, text) == erwartet


def test_unwichtiges_ist_nicht_relevant():
    assert not a.relevant(lesen("Einladung zum Sommerfest am 12.07.2026"))
