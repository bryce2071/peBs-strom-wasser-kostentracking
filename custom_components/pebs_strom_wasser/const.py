"""Konstanten von peBs Strom & Wasser."""

from __future__ import annotations

DOMAIN = "pebs_strom_wasser"
NAME = "peBs Strom & Wasser"
VERSION = "2.12.2"
REPO = "https://github.com/bryce2071/peBs-ha-strom-wasser-analysen"

# Karte (wird von der Integration ausgeliefert und auf allen Dashboards geladen)
STATIC_URL = "/pebs_strom_wasser_dateien"
KARTE_DATEI = "pebs-strom-wasser-karte.js"
KARTE_URL = f"{STATIC_URL}/{KARTE_DATEI}?v={VERSION}"

SIGNAL_NEU = f"{DOMAIN}_neu"
SPEICHER_VERSION = 1
# Ändert sich das Auslesen, werden alle Dokumente und Mails neu gelesen
LESER_VERSION = 2
# Auswertung des Finanzguru-Exports – erhöhen, wenn sich das Ergebnis ändert (dann wird er neu gelesen)
FINANZGURU_VERSION = 2
START_VERZOEGERUNG_S = 120

# Einstellungen – Haushalt
CONF_PERSONEN = "personen"
CONF_KINDER = "kinder_minderjaehrig"
CONF_WOHNFLAECHE = "wohnflaeche"
CONF_GRUNDSTUECK = "grundstueck_m2"
CONF_BODENRICHTWERT = "bodenrichtwert"
CONF_HEBESATZ = "hebesatz"
CONF_VERSIEGELT = "versiegelte_flaeche"
CONF_POOL = "pool_m3"
CONF_GARTEN = "garten_m3"
# Einstellungen – Gemeinde & Versorger (ab 1.29.0; vorher fest in wissen.py)
CONF_GEMEINDE = "gemeinde"
CONF_VERSORGER = "versorger"
CONF_VERSORGER_NAMEN = "versorger_schreibweisen"
CONF_GV_AP = "grundversorgung_ap_ct"
CONF_GV_GP = "grundversorgung_gp_monat"
CONF_MODUL1 = "modul1_netto_jahr"
CONF_PREISSTAND = "preisstand"
CONF_WASSER_AB = "wasser_tarif_ab"
CONF_WASSER_M3 = "wasser_m3_netto"
CONF_WASSER_GRUND = "wasser_grund_monat_netto"
CONF_SCHMUTZ = "schmutzwasser_m3"
CONF_NIEDERSCHLAG = "niederschlag_m2_jahr"
# Einstellungen – Quellen
CONF_PAPERLESS = "paperless_eintrag"
CONF_PAPERLESS_SUCHE = "paperless_suche"
CONF_WEBDAV = "webdav_eintrag"
DATEI_URL = "/api/pebs_strom_wasser/datei"  # ab 2.7.0: Dokumente aus Synology Drive im peBs Assistenten ansehen
CONF_DRIVE_ORDNER = "drive_ordner"
CONF_IMAP = "imap_eintrag"
CONF_INTERVALL = "intervall_stunden"
# Einstellungen – Energie
CONF_BEZUG = "netz_bezug"
CONF_EINSPEISUNG = "netz_einspeisung"
CONF_PV = "pv_erzeugung"
CONF_WP_STROM = "wp_strom"
CONF_WP_WAERME = "wp_waerme"
CONF_WALLBOX = "wallbox"
CONF_PREIS_HELFER = "preis_helfer"
CONF_PREIS_SYNC = "preis_sync"
CONF_SPOT = "spotpreise"
CONF_DYN_AUFSCHLAG = "dyn_aufschlag_ct"
CONF_DYN_GRUNDPREIS = "dyn_grundpreis"

KEIN = "keiner"
# Volltextsuche (Whoosh): Platzhalter vorn und hinten, damit auch „Stromrechnung“ oder „Schmutzwasser“ passen
PAPERLESS_SUCHE = (
    "strom* OR *strom OR *stromrechnung OR wasser* OR *wasser OR abwasser OR einspeis* OR grundsteuer* OR "
    "abfall* OR erdgas OR gasrechnung OR zählerstand OR abschlag* OR jahresabrechnung OR schlussrechnung OR "
    "verbrauchsabrechnung OR testament* OR erbvertrag OR vorsorgevollmacht OR generalvollmacht OR "
    "patientenverfügung OR betreuungsverfügung OR sorgerechtsverfügung OR organspende* OR notfallordner OR "
    "risikolebensversicherung OR erbschein* OR nachlass* OR erbfall OR erbengemeinschaft OR kfw"
)

STANDARD = {
    CONF_PERSONEN: 0,
    CONF_KINDER: 0,
    CONF_WOHNFLAECHE: 0,
    CONF_GRUNDSTUECK: 0,
    CONF_BODENRICHTWERT: 0,
    CONF_HEBESATZ: 0,
    CONF_VERSIEGELT: 0,
    CONF_POOL: 0,
    CONF_GARTEN: 0,
    CONF_GEMEINDE: "",
    CONF_VERSORGER: "",
    CONF_VERSORGER_NAMEN: "",
    CONF_GV_AP: 0,
    CONF_GV_GP: 0,
    CONF_MODUL1: 0,
    CONF_PREISSTAND: "",
    CONF_WASSER_AB: "",
    CONF_WASSER_M3: 0,
    CONF_WASSER_GRUND: 0,
    CONF_SCHMUTZ: 0,
    CONF_NIEDERSCHLAG: 0,
    CONF_PAPERLESS: "",
    CONF_PAPERLESS_SUCHE: PAPERLESS_SUCHE,
    CONF_WEBDAV: "",
    CONF_DRIVE_ORDNER: "",
    CONF_IMAP: "",
    CONF_INTERVALL: 12,
    CONF_BEZUG: "",
    CONF_EINSPEISUNG: "",
    CONF_PV: [],
    CONF_WP_STROM: [],
    CONF_WP_WAERME: [],
    CONF_WALLBOX: "",
    CONF_PREIS_HELFER: "",
    CONF_PREIS_SYNC: False,
    CONF_SPOT: True,
    CONF_DYN_AUFSCHLAG: 19.0,
    CONF_DYN_GRUNDPREIS: 12.0,
}

# Dienste
DIENST_AKTUALISIEREN = "aktualisieren"
DIENST_DATEN = "daten"
DIENST_TARIF = "tarif_eintragen"
DIENST_ZAEHLER = "zaehlerstand_eintragen"
DIENST_ABRECHNUNG = "abrechnung_eintragen"
DIENST_GRUNDSTEUER = "grundsteuer_eintragen"
DIENST_ANTWORT = "hinweis_beantworten"
DIENST_CHECKLISTE = "checkliste_setzen"
DIENST_PROBELAUF = "probelauf"
DIENST_TARIFCHECK_EINTRAGEN = "tarifcheck_eintragen"  # ab 1.30.0: Recherche der Woche (Claude)
DIENST_TARIFCHECK_EINSTELLEN = "tarifcheck_einstellen"  # ab 1.30.0: Smart Meter, Schwelle (Karte)
# ab 1.26.0 die Zustände von „Zu tun“ im peBs Assistenten (hinweise.STATUS), dazu „spaeter“ (mit Tag) und „notiz“;
# die alten Werte (ignorieren, zuruecksetzen) gelten weiter
ANTWORTEN = ("offen", "zu_pruefen", "zu_klaeren", "wartet", "spaeter", "erledigt", "hat_sich_erledigt", "abgelehnt",
             "ignoriert", "falsch", "stimmt_nicht", "notiz", "ignorieren", "zuruecksetzen", "nichts_zu_tun", "nein")
# peBs-Verbund (ab 1.20.0): Zentrale im peBs Assistenten (ab 1.69.0, docs/verbund.md dort)
DIENST_VERBUND_EINTRAEGE = "verbund_eintraege"  # Hinweise mit Stand, Bezügen und Link (nur Antwort)
DIENST_VERBUND_KORREKTUR = "verbund_korrektur"  # ab 1.24.0: Dokument zurücknehmen und wieder zählen
DIENST_VERBUND_DOKUMENTE = "verbund_dokumente"  # ab 1.23.0: Bereiche, in denen ein Dokument steht (nur Antwort)
DIENST_VERBUND_STATUS = "verbund_status"  # Stand aus der Zentrale
DIENST_ASSISTENT_OFFEN = "assistent_offen"  # ab 2.3.0: Hinweise und Vorsorge für „Zu entscheiden“ im peBs Assistenten
DIENST_ASSISTENT_ENTSCHEIDEN = "assistent_entscheiden"  # ab 2.3.0: Antwort von dort
DIENST_EINTRAG_ERLEDIGT = "eintrag_erledigt"  # ab 1.27.0: Claude hakt einen Hinweis ab (ruft der Assistent auf)
VERBUND_STATUS = ("offen", "erledigt", "ignoriert", "spaeter")
VERBUND_EREIGNIS = "pebs_verbund_geaendert"
VERBUND_ZENTRALE = "pebs_assistent"
CHECKLISTE_STATUS = ("erledigt", "offen", "nicht_relevant", "zuruecksetzen")
SPARTEN = ("strom", "wasser", "gas", "einspeisung")

# Paperless, WebDAV, IMAP
PAPERLESS_DOMAIN = "paperless_ngx"
WEBDAV_DOMAIN = "webdav"
IMAP_DOMAIN = "imap"
PAPERLESS_SEITE = 100
PAPERLESS_MAX = 500
DRIVE_MAX_DATEIEN = 400

# Lange Läufe zwischendurch speichern (je so viele neu gelesene Dokumente), damit ein Neustart den Fortschritt nicht verliert
ZWISCHENSPEICHERN_JE = 10
DRIVE_TIEFE = 4
# Themen in peBs Ordnerstruktur (Dienst „ablageorte“), deren Ordner diese Integration in Synology Drive liest
DRIVE_THEMEN = ["vertraege/energie", "haus/energie", "haus/nebenkosten", "haus/kauf", "behoerden/recht",
                "behoerden/gemeinde"]
DRIVE_ENDUNGEN = (".pdf", ".txt")
DRIVE_MAX_GROESSE = 150 * 1024 * 1024  # bis 2.12.1 15 MB – große Scans fehlten still
# Gmail-Suche (X-GM-RAW, ohne Anführungszeichen): Finanzguru-Vorschau, Versorger, Rechnungen
IMAP_SUCHEN_GMAIL = (
    "from:dein@finanzguru.de newer_than:2y",
    "{from:enercity from:energie.check24.de from:gemeindewerke from:stadtwerke from:badenova from:gruenwelt "
    "from:tibber from:ostrom from:octopus from:vattenfall from:eon} newer_than:4y",
    "{subject:Stromrechnung subject:Abschlussrechnung subject:Schlussrechnung subject:Jahresabrechnung "
    "subject:Wasserrechnung subject:Grundsteuer subject:Abschlag} newer_than:4y",
)
IMAP_MAX_NEU = 150
IMAP_MAX_ANHANG = 8 * 1024 * 1024
ZEITLIMIT_S = 60

# Börsenstrompreise (Day-Ahead, Gebotszone DE-LU) für die Simulation eines dynamischen Tarifs
SPOT_URL = "https://api.energy-charts.info/price"
SPOT_ZONE = "DE-LU"
SPOT_TAGE = 400
