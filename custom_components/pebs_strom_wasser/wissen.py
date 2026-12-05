"""Richtwerte, Rechtsgrundlagen und Erklärtexte – jeder Wert mit Quelle und Stand.

Die Zahlen werden nur für Vergleiche und Rechner genutzt. Was in den eigenen Dokumenten steht, geht immer vor.
Texte sind sachlich gehalten und keine Rechts-, Steuer- oder Anlageberatung.
"""

from __future__ import annotations

from typing import Any

STAND_WISSEN = "2026-12-05"

# Quellen: Schlüssel → (Titel, Adresse, Stand)
Q: dict[str, tuple[str, str, str]] = {
    "enwg_40c": ("§ 40c EnWG – Zeitpunkt und Fälligkeit von Energierechnungen",
                 "https://www.gesetze-im-internet.de/enwg_2005/__40c.html", "2026-12"),
    "enwg_41": ("§ 41 EnWG – Energielieferverträge mit Letztverbrauchern",
                "https://www.gesetze-im-internet.de/enwg_2005/__41.html", "2026-12"),
    "bgb_309": ("§ 309 Nr. 9 BGB – Laufzeit bei Dauerschuldverhältnissen",
                "https://www.gesetze-im-internet.de/bgb/__309.html", "2026-12"),
    "stromsteuer_2027": ("Bundesregierung: Stromsteuer sinkt zum 1. Januar 2027 auf 0,1 ct/kWh",
                         "https://www.bundesregierung.de/breg-de/aktuelles/stromsteuer-spritpreisdeckel-2461514",
                         "2026-12"),
    "enwg_14a": ("§ 14a EnWG – steuerbare Verbrauchseinrichtungen (Wärmepumpe, Wallbox)",
                 "https://www.gesetze-im-internet.de/enwg_2005/__14a.html", "2026-12"),
    "bnetza_14a": ("Bundesnetzagentur: Netzentgeltreduzierung für steuerbare Verbrauchseinrichtungen",
                   "https://www.bundesnetzagentur.de/DE/Vportal/Energie/SteuerbareVBE/start.html", "2026-12"),
    "eeg_saetze": ("Bundesnetzagentur: EEG-Fördersätze für Solaranlagen",
                   "https://www.bundesnetzagentur.de/DE/Fachthemen/ElektrizitaetundGas/ErneuerbareEnergien/"
                   "EEG_Foerderung/start.html", "2026-12"),
    "spot": ("Energy-Charts (Fraunhofer ISE): Day-Ahead-Börsenstrompreise DE-LU, Lizenz CC BY 4.0",
             "https://www.energy-charts.info", "laufend"),
    "destatis_strom": ("Statistisches Bundesamt: Strompreise privater Haushalte, 1. Halbjahr 2026",
                       "https://www.destatis.de/DE/Themen/Wirtschaft/Preise/Erdgas-Strom-DurchschnittsPreise/"
                       "_inhalt.html", "2026-09"),
    "lgrstg_bw": ("Landesgrundsteuergesetz Baden-Württemberg (Bodenwertmodell)",
                  "https://www.landesrecht-bw.de/bsbw/document/jlr-GrStGBWrahmen", "2026-12"),
    "fa_bw_grundsteuer": ("Finanzamt BW: Allgemeine Infos zur neuen Grundsteuer",
                          "https://finanzamt-bw.fv-bwl.de/,Lde/Startseite/Grundsteuerneu/"
                          "Wichtige+Hinweise+fuer+die+Grundsteuererklaerung", "2026-12"),
    "bfh_bw": ("BFH, Urteile vom 22.04.2026, II R 26/24 und II R 27/24: LGrStG BW verfassungsgemäß",
               "https://www.lto.de/recht/nachrichten/n/bfh-iir2624-iir2724-grundsteuer-baden-wuerttember-rechtmaessig",
               "2026-05"),
    "hebesaetze": ("IHK Karlsruhe: Hebesätze Gewerbesteuer und Grundsteuer 2026 (Landkreis Rastatt)",
                   "https://www.ihk.de/karlsruhe/fachthemen/standort/zahlenundfakten/"
                   "gewerbesteuer-realsteuerhebesaetze-2454236", "2026-05"),
    "grstg_28": ("§ 28 GrStG – Fälligkeit der Grundsteuer", "https://www.gesetze-im-internet.de/grstg_1973/__28.html",
                 "2026-12"),
    "boris": ("BORIS-BW – Bodenrichtwerte Baden-Württemberg", "https://www.gutachterausschuesse-bw.de/borisbw/",
              "laufend"),
    "erbstg_16": ("§ 16 ErbStG – Freibeträge", "https://www.gesetze-im-internet.de/erbstg_1974/__16.html", "2026-12"),
    "erbstg_17": ("§ 17 ErbStG – Besonderer Versorgungsfreibetrag",
                  "https://www.gesetze-im-internet.de/erbstg_1974/__17.html", "2026-12"),
    "erbstg_19": ("§ 19 ErbStG – Steuersätze und Härteausgleich",
                  "https://www.gesetze-im-internet.de/erbstg_1974/__19.html", "2026-12"),
    "erbstg_13": ("§ 13 ErbStG – Steuerbefreiungen (Familienheim)",
                  "https://www.gesetze-im-internet.de/erbstg_1974/__13.html", "2026-12"),
    "erbstg_13d": ("§ 13d ErbStG – vermietete Wohngrundstücke mit 90 %",
                   "https://www.gesetze-im-internet.de/erbstg_1974/__13d.html", "2026-12"),
    "erbstg_14": ("§ 14 ErbStG – Zusammenrechnung über 10 Jahre",
                  "https://www.gesetze-im-internet.de/erbstg_1974/__14.html", "2026-12"),
    "erbstg_30": ("§ 30 ErbStG – Anzeige des Erwerbs binnen drei Monaten",
                  "https://www.gesetze-im-internet.de/erbstg_1974/__30.html", "2026-12"),
    "bgb_1924": ("§§ 1924, 1931 BGB – gesetzliche Erbfolge", "https://www.gesetze-im-internet.de/bgb/__1931.html",
                 "2026-12"),
    "bgb_1371": ("§ 1371 BGB – Zugewinnausgleich im Todesfall", "https://www.gesetze-im-internet.de/bgb/__1371.html",
                 "2026-12"),
    "bgb_2303": ("§ 2303 BGB – Pflichtteil", "https://www.gesetze-im-internet.de/bgb/__2303.html", "2026-12"),
    "bgb_1944": ("§ 1944 BGB – Ausschlagungsfrist sechs Wochen", "https://www.gesetze-im-internet.de/bgb/__1944.html",
                 "2026-12"),
    "bgb_2247": ("§ 2247 BGB – eigenhändiges Testament", "https://www.gesetze-im-internet.de/bgb/__2247.html",
                 "2026-12"),
    "bgb_2269": ("§ 2269 BGB – gegenseitiges Testament (Berliner Testament)",
                 "https://www.gesetze-im-internet.de/bgb/__2269.html", "2026-12"),
    "bgb_1358": ("§ 1358 BGB – Notvertretungsrecht unter Ehegatten (nur Gesundheit, höchstens 6 Monate)",
                 "https://www.gesetze-im-internet.de/bgb/__1358.html", "2026-12"),
    "bgb_1782": ("§ 1782 BGB – Benennung eines Vormunds durch die Eltern",
                 "https://www.gesetze-im-internet.de/bgb/__1782.html", "2026-12"),
    "bgb_1827": ("§ 1827 BGB – Patientenverfügung", "https://www.gesetze-im-internet.de/bgb/__1827.html", "2026-12"),
    "bgb_195": ("§§ 195, 199 BGB – regelmäßige Verjährung drei Jahre", "https://www.gesetze-im-internet.de/bgb/__195.html",
                "2026-12"),
    "estg_23": ("§ 23 EStG – private Veräußerungsgeschäfte (Frist bei geerbten Immobilien)",
                "https://www.gesetze-im-internet.de/estg/__23.html", "2026-12"),
    "zvr": ("Bundesnotarkammer: Zentrales Vorsorgeregister", "https://www.vorsorgeregister.de", "laufend"),
    "ztr": ("Bundesnotarkammer: Zentrales Testamentsregister", "https://www.testamentsregister.de", "laufend"),
    "bmj_vorsorge": ("BMJ: Betreuungsrecht, Vorsorgevollmacht, Patientenverfügung (Formulare)",
                     "https://www.bmj.de/DE/themen/vorsorge_betreuungsrecht/vorsorge_betreuungsrecht_node.html",
                     "laufend"),
    "kfw_458": ("KfW 458 – Heizungsförderung für Privatpersonen", "https://www.kfw.de/458", "laufend"),
    "eigene": ("Eigene Dokumente (Paperless, Synology Drive, Mails)", "", "laufend"),
}


def quelle(schluessel: str) -> dict[str, str]:
    titel, url, stand = Q.get(schluessel, (schluessel, "", ""))
    return {"titel": titel, "url": url, "stand": stand}


# ---------------------------------------------------------------- Strom

STROM = {
    # Grundversorgung des örtlichen Versorgers als Rückfallebene (brutto)
    "grundversorgung": {"name": "Grundversorgung GWS Sinzheim", "ap_ct": 36.95, "gp_monat": 15.01,
                        "stand": "2026-07", "quelle": "eigene"},
    # Durchschnittlicher Haushaltsstrompreis (alle Bestandteile, brutto)
    "destatis_ct": {"wert": 37.97, "stand": "2026-H1", "quelle": "destatis_strom"},
    # Stromsteuer je kWh (netto) – Senkung für alle Verbraucher ab 2027
    "stromsteuer": {"bis_2026_ct": 2.05, "ab_2027_ct": 0.10, "ab": "2027-01-01", "befristet_bis": "2027-12-31",
                    "mwst": 0.19, "quelle": "stromsteuer_2027"},
    # § 14a EnWG Modul 1: pauschale Netzentgeltreduzierung je Jahr (netto) beim örtlichen Netzbetreiber
    "modul1_netto_jahr": {"wert": 143.95, "stand": "2026", "netzbetreiber": "GWS Sinzheim", "quelle": "bnetza_14a"},
    # Rechnungsfristen
    "schlussrechnung_wochen": {"wert": 6, "quelle": "enwg_40c"},
    "guthaben_wochen": {"wert": 2, "quelle": "enwg_40c"},
    "mwst": 0.19,
}

# EEG-Vergütung (Teileinspeisung) für Anlagen mit Inbetriebnahme Februar bis Juli 2024, ct/kWh netto
EEG = {"stufen": [{"bis_kwp": 10.0, "ct": 8.11}, {"bis_kwp": 40.0, "ct": 7.03}], "jahre": 20,
       "quelle": "eeg_saetze", "stand": "2024-02"}

# ---------------------------------------------------------------- Wasser (Gebühren der Gemeinde, über GWS)

WASSER = {
    "tarif": {"ab": "2024-01-01", "wasser_m3_netto": 2.98, "mwst": 0.07, "grund_monat_netto": 4.10,
              "schmutz_m3": 2.47, "niederschlag_m2_jahr": 0.18, "quelle": "eigene"},
    "tarif_vorher": {"ab": "2023-01-01", "wasser_m3_netto": 2.50, "grund_jahr_netto": 69.24, "schmutz_m3": 1.95,
                     "niederschlag_m2_jahr": 0.24, "quelle": "eigene"},
    # Richtwert für den Pro-Kopf-Verbrauch in Deutschland (Liter je Person und Tag)
    "liter_person_tag": {"wert": 125, "quelle": "eigene"},
    # Absetzung nicht eingeleiteter Wassermengen (Garten, Pool) über einen geeichten Zwischenzähler
    "absetzung": {"text": "Abwassersatzung: Wasser, das nachweislich nicht in den Kanal gelangt (Garten, Pool), "
                          "kann über einen geeichten Zwischenzähler von der Schmutzwassergebühr abgesetzt werden. "
                          "Zähler fachgerecht einbauen lassen, bei der Gemeinde anmelden, Stand jährlich melden; "
                          "Antrag innerhalb eines Monats nach dem Gebührenbescheid.",
                  "einbau_eur": 150, "eichung_jahre": 6, "quelle": "eigene"},
}

# ---------------------------------------------------------------- Grundsteuer Baden-Württemberg

GRUNDSTEUER = {
    "messzahl_promille": 1.30,
    "wohnen_abschlag": 0.30,
    "hebesatz_b": {"wert": 250, "gemeinde": "Sinzheim", "jahr": 2026, "quelle": "hebesaetze"},
    "hebesatz_a": {"wert": 440, "gemeinde": "Sinzheim", "jahr": 2026, "quelle": "hebesaetze"},
    "faellig": ["02-15", "05-15", "08-15", "11-15"],
    "gutachten_abweichung": 0.30,
    "quellen": ["fa_bw_grundsteuer", "lgrstg_bw", "bfh_bw", "grstg_28", "boris"],
}

GRUNDSTEUER_SCHRITTE = [
    {"titel": "1. Grundsteuerwert (Finanzamt)",
     "text": "Grundstücksfläche × Bodenrichtwert. Das Haus selbst zählt in Baden-Württemberg nicht – nur der Boden. "
             "Steht im Grundsteuerwertbescheid des Finanzamts (verschickt 2022–2024)."},
    {"titel": "2. Messbetrag (Finanzamt)",
     "text": "Grundsteuerwert × 1,30 ‰. Für überwiegend zu Wohnzwecken genutzte Grundstücke 30 % weniger, also 0,91 ‰. "
             "Steht im Grundsteuermessbescheid."},
    {"titel": "3. Grundsteuer (Gemeinde)",
     "text": "Messbetrag × Hebesatz der Gemeinde (Sinzheim 2026: 250 %). Steht im Grundsteuerbescheid der Gemeinde; "
             "fällig in vier Raten am 15.02., 15.05., 15.08. und 15.11."},
]

GRUNDSTEUER_TIPPS = [
    "Grundsteuerwertbescheid und Messbescheid vom Finanzamt sowie den Grundsteuerbescheid der Gemeinde in Paperless "
    "ablegen – sie gelten, bis sich am Grundstück etwas ändert.",
    "Fläche und Bodenrichtwert im Bescheid mit Grundbuch und BORIS-BW vergleichen. Fehler im Bescheid sind die "
    "häufigste Ursache zu hoher Grundsteuer.",
    "Der BFH hat das Landesmodell am 22.04.2026 bestätigt. Ein niedrigerer Wert geht nur noch per Gutachten, wenn der "
    "tatsächliche Bodenwert mehr als 30 % unter dem Grundsteuerwert liegt (§ 38 Abs. 4 LGrStG BW).",
    "Bei Miteigentum (Erbengemeinschaft, Bruchteile) bekommt meist ein Miteigentümer den Bescheid – alle haften "
    "gemeinsam. Intern wird nach Anteilen geteilt.",
    "Unbebaute, baureife Grundstücke können einer höheren Grundsteuer C unterliegen, wenn die Gemeinde sie einführt.",
]

# ---------------------------------------------------------------- Erbe und Vorsorge

ERBSCHAFTSTEUER = {
    "freibetraege": {
        "ehegatte": 500_000, "kind": 400_000, "enkel": 200_000, "eltern": 100_000,
        "klasse2": 20_000, "klasse3": 20_000,
    },
    "klassen": {"ehegatte": 1, "kind": 1, "enkel": 1, "eltern": 1, "klasse2": 2, "klasse3": 3},
    "versorgung_ehegatte": 256_000,
    "versorgung_kind": [  # Alter bis (ausschließlich) → Freibetrag
        {"bis_alter": 5, "wert": 52_000}, {"bis_alter": 10, "wert": 41_000}, {"bis_alter": 15, "wert": 30_700},
        {"bis_alter": 20, "wert": 20_500}, {"bis_alter": 27, "wert": 10_300},
    ],
    # Stufen: bis Betrag → Sätze je Steuerklasse I, II, III
    "stufen": [
        (75_000, (7, 15, 30)), (300_000, (11, 20, 30)), (600_000, (15, 25, 30)), (6_000_000, (19, 30, 30)),
        (13_000_000, (23, 35, 50)), (26_000_000, (27, 40, 50)), (None, (30, 43, 50)),
    ],
    "vermietet_ansatz": 0.90,
    "quellen": ["erbstg_16", "erbstg_17", "erbstg_19", "erbstg_13", "erbstg_13d", "erbstg_14"],
}

VORSORGE_PUNKTE = [
    {"id": "testament", "titel": "Testament oder Erbvertrag",
     "muster": r"testament|erbvertrag|letztwillige verf[üu]gung",
     "warum": "Ohne Testament gilt die gesetzliche Erbfolge. Mit minderjährigen Kindern erben diese mit – das "
              "Familiengericht muss dann z. B. einem Hausverkauf zustimmen.",
     "wie": "Eigenhändig geschrieben und unterschrieben (§ 2247 BGB) oder notariell. Ehepaare oft als Berliner "
            "Testament (§ 2269 BGB). Im Zentralen Testamentsregister hinterlegen lassen.",
     "quellen": ["bgb_2247", "bgb_2269", "ztr"], "wichtig": True},
    {"id": "vorsorgevollmacht", "titel": "Vorsorgevollmacht",
     "muster": r"vorsorgevollmacht|generalvollmacht",
     "warum": "Ehepartner dürfen sich nur in Gesundheitsfragen und höchstens sechs Monate vertreten (§ 1358 BGB). "
              "Für Bank, Verträge, Behörden und Haus braucht es eine Vollmacht – sonst bestellt das Gericht einen "
              "Betreuer.",
     "wie": "Formular des Bundesjustizministeriums nutzen, gegenseitig erteilen, für Immobiliengeschäfte notariell "
            "beglaubigen lassen, im Zentralen Vorsorgeregister eintragen.",
     "quellen": ["bgb_1358", "bmj_vorsorge", "zvr"], "wichtig": True},
    {"id": "patientenverfuegung", "titel": "Patientenverfügung",
     "muster": r"patientenverf[üu]gung",
     "warum": "Legt fest, welche Behandlungen gewünscht sind, wenn man selbst nicht mehr entscheiden kann.",
     "wie": "Konkret formulieren (Situationen und Maßnahmen), mit der Hausärztin besprechen, alle paar Jahre "
            "erneuern.",
     "quellen": ["bgb_1827", "bmj_vorsorge"], "wichtig": True},
    {"id": "sorgerecht", "titel": "Sorgerechtsverfügung für die Kinder",
     "muster": r"sorgerechtsverf[üu]gung|vormund",
     "warum": "Bestimmt, wer die minderjährigen Kinder betreut, wenn beiden Eltern etwas passiert. Ohne Verfügung "
              "entscheidet das Familiengericht.",
     "wie": "Im Testament oder getrennt eigenhändig benennen (§ 1782 BGB), Ersatzperson angeben.",
     "quellen": ["bgb_1782"], "nur_mit_kindern": True, "wichtig": True},
    {"id": "betreuungsverfuegung", "titel": "Betreuungsverfügung",
     "muster": r"betreuungsverf[üu]gung",
     "warum": "Falls doch ein Betreuer nötig wird: wer es sein soll und wer nicht.",
     "wie": "Oft im selben Formular wie die Vorsorgevollmacht.", "quellen": ["bmj_vorsorge"]},
    {"id": "organspende", "titel": "Organspende-Erklärung",
     "muster": r"organspende|organ- und gewebespende",
     "warum": "Entlastet Angehörige in einer schweren Situation.", "wie": "Ausweis oder Eintrag im Organspende-Register.",
     "quellen": []},
    {"id": "notfallordner", "titel": "Notfallordner",
     "muster": r"notfallordner|notfallmappe|vorsorgeordner",
     "warum": "Alles an einem Ort: Verträge, Konten, Versicherungen, Zugänge, Ansprechpartner.",
     "wie": "Dieses Dashboard und Paperless sind ein guter Anfang – ein Ausdruck für den Ernstfall gehört dazu.",
     "quellen": []},
    {"id": "digital", "titel": "Digitaler Nachlass",
     "muster": r"digitaler nachlass|notfallzugang|inaktivit[äa]ts",
     "warum": "Passwortmanager, Mailkonto, Krypto-Börse, Home Assistant: ohne Zugang kommen Erben nicht an Werte "
              "und Daten.",
     "wie": "Notfallzugang im Passwortmanager einrichten, Inaktivitätsmanager bei Google, Zugänge zur Krypto-Börse "
            "und Wallet dokumentieren.", "quellen": []},
    {"id": "konten", "titel": "Kontovollmacht über den Tod hinaus",
     "muster": r"vollmacht [üu]ber den tod|transmortal",
     "warum": "Hält laufende Zahlungen (Kredit, Versicherungen, Nebenkosten) in Gang, bis ein Erbschein da ist.",
     "wie": "Bei jeder Bank auf deren Formular erteilen.", "quellen": []},
    {"id": "risikoleben", "titel": "Absicherung der Familie (Risikolebensversicherung)",
     "muster": r"risikolebensversicherung|risiko-lebensversicherung",
     "warum": "Sichert Hauskredit und Lebensunterhalt, wenn ein Verdiener stirbt.",
     "wie": "Versicherungssumme an Restschuld und Kinderalter anpassen (siehe peBs Versicherungen).", "quellen": []},
]

ERBE_ERKLAERUNGEN = [
    {"titel": "Gesetzliche Erbfolge (ohne Testament)",
     "text": "Verheiratet im Güterstand der Zugewinngemeinschaft mit zwei Kindern: Ehepartner ½ (¼ Erbteil + ¼ "
             "pauschaler Zugewinnausgleich), jedes Kind ¼. Alle zusammen bilden eine Erbengemeinschaft und "
             "entscheiden gemeinsam – bei minderjährigen Kindern mit Zustimmung des Familiengerichts.",
     "quellen": ["bgb_1924", "bgb_1371"]},
    {"titel": "Berliner Testament",
     "text": "Die Eheleute setzen sich gegenseitig als Alleinerben ein, die Kinder erben erst nach dem zweiten "
             "Elternteil. Die Kinder können nach dem ersten Todesfall ihren Pflichtteil verlangen; eine "
             "Pflichtteilsstrafklausel macht das unattraktiv. Steuerlich wird der Kinderfreibetrag beim ersten "
             "Todesfall dann nicht genutzt.",
     "quellen": ["bgb_2269", "bgb_2303"]},
    {"titel": "Pflichtteil",
     "text": "Wer enterbt ist (Kinder, Ehepartner, ggf. Eltern), kann die Hälfte seines gesetzlichen Erbteils in Geld "
             "verlangen. Der Anspruch verjährt drei Jahre nach Ende des Jahres, in dem man vom Erbfall und der "
             "Enterbung erfahren hat.",
     "quellen": ["bgb_2303", "bgb_195"]},
    {"titel": "Erbschaftsteuer in Kürze",
     "text": "Freibeträge alle 10 Jahre neu: Ehepartner 500.000 € (+ 256.000 € Versorgungsfreibetrag), Kinder je "
             "400.000 € von jedem Elternteil. Das selbst bewohnte Familienheim bleibt für den Ehepartner steuerfrei, "
             "für Kinder bis 200 m² – jeweils bei 10 Jahren Selbstnutzung. Vermietete Wohnungen zählen mit 90 %.",
     "quellen": ["erbstg_16", "erbstg_17", "erbstg_13", "erbstg_13d"]},
    {"titel": "Testamentsvollstreckung",
     "text": "Ein Testamentsvollstrecker verwaltet den Nachlass und verteilt ihn nach dem Willen des Verstorbenen – "
             "die Erben können solange nicht allein über die Nachlassgegenstände verfügen. Er muss den Erben auf "
             "Verlangen Auskunft und Rechenschaft geben (Nachlassverzeichnis).",
     "quellen": []},
]

ERBFALL_SCHRITTE = [
    {"titel": "Testament abliefern, Eröffnung abwarten",
     "text": "Gefundene Testamente müssen beim Nachlassgericht abgegeben werden; es eröffnet sie und schickt allen "
             "Beteiligten eine Kopie (Eröffnungsprotokoll)."},
    {"titel": "Annehmen oder ausschlagen – 6 Wochen",
     "text": "Ein überschuldetes Erbe kann binnen sechs Wochen ab Kenntnis ausgeschlagen werden (§ 1944 BGB).",
     "quellen": ["bgb_1944"]},
    {"titel": "Erbschaftsteuer – Anzeige binnen 3 Monaten",
     "text": "Erben müssen den Erwerb dem Finanzamt melden, wenn nicht schon ein Notar oder Gericht das getan hat "
             "(§ 30 ErbStG). Das Finanzamt fordert ggf. eine Erklärung an.", "quellen": ["erbstg_30"]},
    {"titel": "Grundbuch berichtigen – 2 Jahre gebührenfrei",
     "text": "Geerbte Immobilien auf die Erben umschreiben lassen; innerhalb von zwei Jahren nach dem Erbfall ohne "
             "Grundbuchgebühr."},
    {"titel": "Pflichtteil prüfen – 3 Jahre",
     "text": "Wer enterbt wurde, hat drei Jahre (ab Jahresende der Kenntnis) Zeit, den Pflichtteil zu verlangen.",
     "quellen": ["bgb_195"]},
    {"titel": "Verkauf geerbter Immobilien",
     "text": "Erben übernehmen die Spekulationsfrist des Verstorbenen: Verkauf ist steuerfrei, wenn seit dessen "
             "Kauf mehr als 10 Jahre vergangen sind (§ 23 EStG).", "quellen": ["estg_23"]},
    {"titel": "Freibeträge vorausschauend nutzen",
     "text": "Schenkungen werden über 10 Jahre zusammengerechnet; danach steht der Freibetrag erneut zur Verfügung "
             "(§ 14 ErbStG).", "quellen": ["erbstg_14"]},
]

# ---------------------------------------------------------------- Texte für die Karte

STROM_TIPPS = [
    "Nach der Mindestlaufzeit ist ein Stromvertrag mit einem Monat Frist kündbar (§ 309 Nr. 9 BGB) – ein Wechsel "
    "lohnt meist zum Ende der Preisgarantie.",
    "Bei einer Preiserhöhung muss der Lieferant vorher informieren; Sie haben dann ein Sonderkündigungsrecht "
    "(§ 41 Abs. 5 EnWG).",
    "Die Abschlussrechnung muss spätestens sechs Wochen nach Lieferende kommen, ein Guthaben binnen zwei Wochen "
    "ausgezahlt werden (§ 40c EnWG).",
    "Die Stromsteuer sinkt ab 01.01.2027 von 2,05 auf 0,10 ct/kWh (befristet bis Ende 2027). Lieferanten müssen das "
    "weitergeben – brutto rund 2,3 ct/kWh.",
    "Mit Wärmepumpe nach § 14a EnWG (Modul 1) reduziert der Netzbetreiber das Netzentgelt pauschal – die Gutschrift "
    "muss auf der Stromrechnung des Lieferanten stehen.",
    "Neukundenboni gelten nur im ersten Jahr: im zweiten Jahr ist derselbe Tarif oft teurer als ein neues Angebot.",
]

ABGABEN_TIPPS = GRUNDSTEUER_TIPPS


def tabellen_fuer_karte() -> dict[str, Any]:
    """Zahlen, die die Karte für ihre Rechner braucht (Erbschaftsteuer, Grundsteuer)."""
    e = ERBSCHAFTSTEUER
    return {
        "erbschaftsteuer": {"freibetraege": e["freibetraege"], "klassen": e["klassen"],
                            "versorgung_ehegatte": e["versorgung_ehegatte"], "versorgung_kind": e["versorgung_kind"],
                            "stufen": [[g, list(s)] for g, s in e["stufen"]], "vermietet_ansatz": e["vermietet_ansatz"]},
        "grundsteuer": {"messzahl_promille": GRUNDSTEUER["messzahl_promille"],
                        "wohnen_abschlag": GRUNDSTEUER["wohnen_abschlag"],
                        "hebesatz_b": GRUNDSTEUER["hebesatz_b"]["wert"]},
    }
