"""Finanzguru-Export: Excel lesen und auswerten (erfundene Daten im Aufbau des echten Exports)."""

import datetime as dt
import importlib
import io
import zipfile
from xml.sax.saxutils import escape

import pytest

for _paket in ("pebs_kontoauszuege", "pebs_versicherungen", "pebs_strom_wasser"):
    try:
        fg = importlib.import_module(f"custom_components.{_paket}.finanzguru")
        break
    except ModuleNotFoundError:
        continue

KOPF = ["Buchungstag", "Referenzkonto", "Name Referenzkonto", "Betrag", "Kontostand", "Waehrung",
        "Beguenstigter/Auftraggeber", "IBAN Beguenstigter/Auftraggeber", "Verwendungszweck", "E-Ref", "Mandatsreferenz",
        "Glaeubiger-ID", "Analyse-Hauptkategorie", "Analyse-Unterkategorie", "Analyse-Vertrag",
        "Analyse-Vertragsturnus", "Analyse-Vertrags-ID", "Analyse-Umbuchung",
        "Analyse-Vom frei verfuegbaren Einkommen ausgeschlossen", "Analyse-Umsatzart", "Analyse-Betrag",
        "Analyse-Woche", "Analyse-Monat", "Analyse-Quartal", "Analyse-Jahr", "Buchungs-ID", "Referenz-Original-ID",
        "Split-Typ", "Tags", "Notiz"]
GIRO = "Musterbank Giro 1234567"
PAYPAL = "PayPal Erika"


def z(datum, betrag, gegen, zweck="", haupt="Sonstiges", unter="Sonstiges", konto=GIRO, vertrag="nein", turnus="",
      vid="", umbuchung="nein", art="SEPA-Lastschrift", split="", gl=""):
    werte = {"Buchungstag": dt.date.fromisoformat(datum), "Referenzkonto": "DE00123456780001234567",
             "Name Referenzkonto": konto, "Betrag": betrag, "Kontostand": 1000.0, "Waehrung": "EUR",
             "Beguenstigter/Auftraggeber": gegen, "Verwendungszweck": zweck, "Glaeubiger-ID": gl,
             "Analyse-Hauptkategorie": haupt, "Analyse-Unterkategorie": unter, "Analyse-Vertrag": vertrag,
             "Analyse-Vertragsturnus": turnus, "Analyse-Vertrags-ID": vid, "Analyse-Umbuchung": umbuchung,
             "Analyse-Umsatzart": art, "Split-Typ": split}
    return [werte.get(k) for k in KOPF]


def xlsx(zeilen, kopf=KOPF):
    strings: list[str] = []

    def idx(t):
        if t not in strings:
            strings.append(t)
        return strings.index(t)

    def ref(i):
        s = ""
        i += 1
        while i:
            i, r = divmod(i - 1, 26)
            s = chr(65 + r) + s
        return s

    rows = []
    for r, zeile in enumerate([kopf, *zeilen], 1):
        cells = []
        for c, w in enumerate(zeile):
            if w is None or w == "":
                continue
            if isinstance(w, dt.date):
                cells.append(f'<c r="{ref(c)}{r}" s="1"><v>{(w - dt.date(1899, 12, 30)).days}</v></c>')
            elif isinstance(w, (int, float)):
                cells.append(f'<c r="{ref(c)}{r}"><v>{w}</v></c>')
            else:
                cells.append(f'<c r="{ref(c)}{r}" t="s"><v>{idx(w)}</v></c>')
        rows.append(f'<row r="{r}">{"".join(cells)}</row>')
    ns = "http://schemas.openxmlformats.org/spreadsheetml/2006/main"
    puffer = io.BytesIO()
    with zipfile.ZipFile(puffer, "w", zipfile.ZIP_DEFLATED) as zf:
        zf.writestr("xl/workbook.xml", f'<workbook xmlns="{ns}" xmlns:r="http://schemas.openxmlformats.org/'
                    'officeDocument/2006/relationships"><sheets><sheet name="Export" sheetId="1" r:id="rId1"/>'
                    "</sheets></workbook>")
        zf.writestr("xl/_rels/workbook.xml.rels", '<Relationships xmlns="http://schemas.openxmlformats.org/package/'
                    '2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/'
                    'officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>')
        zf.writestr("xl/worksheets/sheet1.xml", f'<worksheet xmlns="{ns}"><sheetData>{"".join(rows)}</sheetData>'
                    "</worksheet>")
        zf.writestr("xl/sharedStrings.xml", f'<sst xmlns="{ns}">'
                    + "".join(f"<si><t>{escape(t)}</t></si>" for t in strings) + "</sst>")
    return puffer.getvalue()


def _monate(jahr, von, bis, tag=30):
    return [f"{jahr}-{m:02d}-{min(tag, 28 if m == 2 else tag):02d}" for m in range(von, bis + 1)]


def beispiel():
    zeilen = [
        # Versicherung mit Vertragsnummer, Kartenzahlung, Umbuchung
        *[z(t, -45.1, "Musterversicherung AG", "Krankenvers. 9988776655 BTR. 45,10 EUR", "Versicherungen",
            "Private Krankenversicherung", vertrag="ja", turnus="monatlich", vid="v1") for t in _monate(2026, 1, 11, 1)],
        z("2026-11-20", -12.5, "Baeckerei", "Kartenzahlung 123456789", "Essen & Trinken", "Lebensmittel",
          art="Kartenzahlung"),
        # Krypto: Kauf über PayPal (Zahlung + Umbuchung vom Giro) und direkt per Lastschrift
        z("2026-01-21", -100.0, "coinbase", "", "Sparen", "Kapitalanlage", konto=PAYPAL, art="Sonstige"),
        z("2026-01-23", -100.0, "coinbase", "1000000000001/PP. Coinbase Ireland Limited, Ihr Einkauf bei Coinbase",
          "Sparen", "Kapitalanlage", umbuchung="ja"),
        z("2026-03-05", -50.0, "Bitpanda GmbH", "Einzahlung 55555", "Sparen", "Kapitalanlage", umbuchung="ja"),
        # Grundsteuer zwei Kassenzeichen, Erstattung von Dritten
        z("2024-03-15", -30.0, "Gemeinde Musterdorf", "1.2345.678901.2 Grundsteuer", "Wohnen", "Grundsteuer",
          art="Ueberweisung"),
        *[z(t, -40.0, "Grundsteuer Haus", "123456789012/Grundsteuer B 2025", "Wohnen", "Grundsteuer")
          for t in ("2025-02-15", "2025-05-15", "2025-08-15", "2025-11-15")],
        *[z(t, b, "Grundsteuer Haus", "123456789012/Grundsteuer B 2026", "Wohnen", "Grundsteuer")
          for t, b in (("2026-02-16", -40.0), ("2026-02-26", -60.0), ("2026-05-15", -100.0), ("2026-08-17", -100.0),
                       ("2026-11-16", -100.0))],
        *[z(t, -25.0, "Grundsteuer Wiese", "987654321098/Grundsteuer B 2026", "Wohnen", "Grundsteuer")
          for t in ("2025-11-15", "2026-02-16", "2026-05-15", "2026-08-17", "2026-11-16")],
        z("2026-01-26", 400.0, "Max Mustermann", "Grundsteuer 2026 fuer Haus", "Einnahmen", "Sonstige Einnahmen",
          art="Ueberweisung"),
        # Wasser: Abschläge, Abrechnungen; Aquarium-Einkauf darf nicht zählen
        *[z(t, -80.0, "Stadtwerke Musterdorf", "Musterweg 1, Wasser:Abschla 45,00, Abwasser:Absch35,00", "Wohnen",
            "Strom & Wasser") for t in _monate(2024, 2, 12)],
        z("2025-02-06", -50.0, "Stadtwerke Musterdorf", "Musterweg 1, Wasser: Ford.Ve 30,00, Abwasser:Ford.20,00",
          "Wohnen", "Strom & Wasser"),
        *[z(t, -85.0, "Stadtwerke Musterdorf", "Musterweg 1, Wasser:Abschla 47,00, Abwasser:Absch38,00", "Wohnen",
            "Strom & Wasser") for t in _monate(2025, 2, 12)],
        z("2026-02-03", 60.0, "Stadtwerke Musterdorf", "VK 1, Musterweg 1, Guthaben aus Wasser 60,00-", "Wohnen",
          "Strom & Wasser", art="Ueberweisung"),
        *[z(t, -75.0, "Stadtwerke Musterdorf", "Musterweg 1, Wasser:Abschla 40,00, Abwasser:Absch35,00", "Wohnen",
            "Strom & Wasser") for t in _monate(2026, 3, 11)],
        z("2026-05-04", -63.13, "Wasserflora", "Wasserpflanzen", "Haustiere", "Aquarium", konto=PAYPAL),
        # Strom: alter Anbieter (teils als Gas einsortiert), Jahresabrechnung, dann neuer Anbieter
        *[z(t, -120.0, "Oekostrom Muster", f"oekostrom - Abschlag {t[5:7]}/{t[:4]} M123", "Wohnen",
            "Gas" if t[5:7] in ("04", "07") else "Strom") for t in _monate(2025, 4, 12, 5) + _monate(2026, 1, 10, 5)],
        z("2026-04-29", -300.0, "Oekostrom Muster", "oekostrom - Jahresabrechnung R1234567 M123", "Wohnen", "Strom"),
        z("2026-11-25", -200.0, "Neustrom AG", "Kundennummer 4711 - Danke fuer Dein Vertrauen", "Wohnen", "Strom"),
        # Einspeisung
        *[z(t, 50.0, "Stadtwerke Musterdorf", "VK 2,PV Anlage Musterweg 1, Abschlag Strom 50,00-", "Einnahmen",
            "Photovoltaik", art="Ueberweisung") for t in _monate(2026, 1, 11, 15)],
        # Verträge laut Finanzguru: laufend, beendet, Einnahme
        *[z(t, -55.08, "Rundfunkbeitrag", "Rundfunk Beitragsnr. 111", "Wohnen", "Rundfunkgebuehren", vertrag="ja",
            turnus="vierteljaehrlich", vid="v2") for t in ("2026-02-15", "2026-05-15", "2026-08-15", "2026-11-16")],
        *[z(t, -9.99, "Altes Abo", "Abo", "Freizeit", "Serien & Filme", vertrag="ja", turnus="monatlich", vid="v3")
          for t in ("2024-11-01", "2024-12-01", "2025-01-01")],
        *[z(t, 2500.0, "Arbeitgeber GmbH", "Lohn", "Einnahmen", "Lohn / Gehalt", vertrag="ja", turnus="monatlich",
            vid="v4", art="Ueberweisung") for t in _monate(2026, 9, 11, 28)],
        # Aufgeteilte Buchung: das Original zählt beim Abgleich, die Teile nicht
        z("2026-06-01", -100.0, "Versandhaus", "Rechnung 9876543", split="Original"),
        z("2026-06-01", -60.0, "Versandhaus", "Rechnung 9876543", split="Teilbuchung"),
        z("2026-06-01", -40.0, "Versandhaus", "Rechnung 9876543", split="Restbetrag"),
    ]
    return xlsx(zeilen)


STAND = "2026-12-07"


@pytest.fixture(scope="module")
def buchungen():
    return fg.lesen(beispiel())["buchungen"]


def test_dateiname():
    assert fg.ist_export("/Ordner/20260115-Export-Alle_Buchungen.xlsx")
    assert fg.ist_export("finanzguru-export.xlsx")
    assert not fg.ist_export("/Ordner/~$20260115-Export-Alle_Buchungen.xlsx")
    assert not fg.ist_export("Kontoauszug.pdf")
    assert fg.export_datum("/x/20260115-Export-Alle_Buchungen.xlsx") == "2026-01-15"
    alt = {"pfad": "/a/20250301-Export-Alle_Buchungen.xlsx", "geaendert": "Sat, 01 Mar 2025 12:54:53 GMT"}
    neu = {"pfad": "/a/20260115-Export-Alle_Buchungen.xlsx", "geaendert": "Thu, 15 Jan 2026 10:45:00 GMT"}
    assert fg.neuester([alt, neu, {"pfad": "/a/Notiz.pdf"}])["pfad"] == neu["pfad"]


def test_lesen(buchungen):
    erste = buchungen[0]
    assert erste["datum"] == "2024-02-28" and erste["betrag"] == -80.0
    assert {b["konto"] for b in buchungen} == {"Musterbank Giro", "PayPal Erika"}
    assert all("DE00" not in str(b) for b in buchungen)  # keine IBAN übernommen
    b = next(b for b in buchungen if b["gegenpartei"] == "Rundfunkbeitrag")
    assert b["vertrag"] and b["turnus"] == "vierteljährlich" and not b["umbuchung"]


def test_kein_export():
    with pytest.raises(fg.ExportFehler):
        fg.lesen(b"%PDF-1.4")
    with pytest.raises(fg.ExportFehler):
        fg.lesen(xlsx([[1, 2]], kopf=["Datum", "Summe"]))


def test_konto_name():
    assert fg.konto_name("Bank Erika KK DE12500105170648489890") == "Bank Erika KK"
    assert fg.konto_name("Bank Max Giro 12 3456 78") == "Bank Max Giro"
    assert fg.konto_name("PayPal erika@example.com") == "PayPal"


def test_auszuege(buchungen):
    a = {x["konto"]: x for x in fg.auszuege(buchungen, STAND)}
    giro = a["Musterbank Giro"]
    assert giro["zeitraum"]["bis"] == STAND and giro["quelle"] == "finanzguru"
    texte = [x["zweck"] for x in giro["abbuchungen"]]
    assert sum("9988776655" in t for t in texte) == 11
    assert not any("Kartenzahlung" in t for t in texte)
    versand = [x for x in giro["abbuchungen"] if x["empfaenger"] == "Versandhaus"]
    assert [x["betrag"] for x in versand] == [100.0]  # nur das Original
    assert all(x["betrag"] > 0 for x in giro["abbuchungen"])


def test_krypto(buchungen):
    zahl = fg.krypto_zahlungen(buchungen)
    assert [(x["datum"], x["betrag_eur"], x["anbieter"]) for x in zahl] == [
        ("2026-01-21", 100.0, "Coinbase"), ("2026-03-05", 50.0, "Bitpanda")]


def test_vertraege(buchungen):
    v = {x["name"]: x for x in fg.vertraege(buchungen, STAND)}
    assert "Altes Abo" not in v and "Arbeitgeber GmbH" not in v
    r = v["Rundfunkbeitrag"]
    assert (r["rhythmus"], r["betrag"], r["jahr"], r["tag"]) == ("vierteljährlich", 55.08, 220.32, "16.11.")
    assert v["Musterversicherung AG"]["jahr"] == pytest.approx(541.2)


def test_grundsteuer(buchungen):
    g = fg.grundsteuer(buchungen, STAND)
    o = {x["kassenzeichen"]: x for x in g["objekte"]}
    haus = o["123456789012"]
    assert haus["jahre"] == {"2024": 30.0, "2025": 160.0, "2026": 400.0}  # gepunktete Schreibweise erkannt
    assert haus["jahresbetrag"] == 400.0 and haus["rate"] == 100.0 and haus["rhythmus"] == "vierteljährlich"
    wiese = o["987654321098"]
    assert wiese["jahresbetrag"] == 100.0 and wiese["aktiv"]
    assert g["erstattungen_jahre"] == {"2026": 400.0} and g["erstattungen"][0]["von"] == "Max Mustermann"


def test_wasser(buchungen):
    w = fg.versorger(buchungen, STAND)["wasser"]
    assert w["jahre"] == [
        {"jahr": 2024, "abschlaege": 880.0, "abrechnung": 50.0, "kosten": 930.0},
        {"jahr": 2025, "abschlaege": 935.0, "abrechnung": -60.0, "kosten": 875.0},
    ]
    assert w["abschlag"] == 75.0 and w["abschlag_seit"] == "2026-03-30" and w["aktuell"] == "Stadtwerke Musterdorf"
    assert [(a["art"], a["jahr"]) for a in w["abrechnungen"]] == [("nachzahlung", 2024), ("guthaben", 2025)]
    assert "Wasserflora" not in str(w)


def test_strom_und_einspeisung(buchungen):
    v = fg.versorger(buchungen, STAND)
    s = v["strom"]
    assert "gas" not in v  # falsch einsortierte Abschläge gehören zum Stromanbieter
    alt = next(a for a in s["anbieter"] if a["name"] == "Oekostrom Muster")
    assert alt["abschlaege"] == 19 and alt["abschlag"] == 120.0
    assert s["aktuell"] == "Neustrom AG"
    assert [a["betrag"] for a in s["abrechnungen"]] == [300.0]
    assert s["gezahlt"]["2025"] == 1080.0
    e = v["einspeisung"]
    assert e["erhalten"] == {"2026": 550.0} and e["abschlag"] == 50.0 and e["aktuell"] == "Stadtwerke Musterdorf"


def test_fuer_strom_wasser(buchungen):
    erg = fg.fuer_strom_wasser(buchungen, STAND)
    assert erg["stand"] == STAND and erg["anzahl"] == len(buchungen)
    assert {k["name"] for k in erg["konten"]} == {"Musterbank Giro", "PayPal Erika"}
    assert set(erg["versorger"]) == {"wasser", "strom", "einspeisung"}
    assert "zweck" not in str(erg["vertraege"])  # keine Verwendungszwecke in den Verträgen
