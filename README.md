# peBs Strom & Wasser

Kosten-Tracking für **Strom, Heizung & PV, Wasser, Grundsteuer und Abgaben** in Home Assistant – automatisch aus den
Rechnungen, Verträgen und Bescheiden in **Paperless-ngx**, **Synology Drive** und dem **Mailpostfach**, verbunden mit
den Zählern aus dem **Energie-Dashboard**. Dazu – mit eigener Karte, getrennt vom Haus – **Erbe & Vorsorge** mit
Checkliste und Erbschaftsteuer-Rechner.

*English: Cost tracking for electricity, heating & PV, water, property tax and fees in Home Assistant, built
automatically from bills, contracts and notices in Paperless-ngx, Synology Drive (WebDAV) and an IMAP mailbox,
combined with the meters of the energy dashboard. Includes an estate-planning checklist with an inheritance-tax
calculator. German user interface. Not legal, tax or energy advice.*

> Sachliche Übersicht mit Quellen – **keine Rechts-, Steuer- oder Energieberatung**. Richtwerte und Steuersätze stehen
> mit Stand und Quelle in `wissen.py`; was nur für den eigenen Ort gilt, kommt aus den Einstellungen
> („Gemeinde & Versorger“).

> **Start von Home Assistant (ab 1.21.2):** Neu eingelesen wird erst, wenn Home Assistant fertig gestartet ist – so hält das
> Einlesen den Start nicht auf. Ein paar Minuten danach ist alles aktuell.

> **Verbindung getrennt (ab 1.28.2):** Trennt die NAS oder Paperless die Verbindung, wird es gleich noch zweimal versucht
> und bei längerem Ausfall zehn Minuten später noch einmal (höchstens dreimal).

## Funktionen

- **Strom:** Verträge mit Lieferant, Tarif, Arbeits- und Grundpreis, Bonus, Preisgarantie, Mindestlaufzeit,
  Kündigungsfrist und letztem Kündigungstag; Lieferanten im Zeitverlauf; Arbeitspreis-Stufen (Preisänderungen aus
  Rechnungen); Verbrauch und Kosten je Kalenderjahr (Rechnungen nach Verbrauch aufgeteilt, Lücken mit dem Preis des
  jeweiligen Tages geschätzt); Prognose für zwölf Monate; **Abschlag-Check**; erwartete **Schlussrechnung** des
  alten Lieferanten mit Frist (§ 40c EnWG) und geschätztem Guthaben; Stromsteuer-Senkung 2027; § 14a EnWG Modul 1;
  Wechselfenster; Vergleich mit der Grundversorgung; **fest oder dynamisch?** – der eigene Stundenverbrauch mit
  Börsenpreisen nachgerechnet; Angebotsrechner.
- **Tarif-Check** (ab 1.30.0, eigener Tab): Lohnt sich ein anderer Stromtarif? Recherchierte Festpreis-Angebote
  (1. Jahr mit Bonus, danach ohne) gegen den eigenen Vertrag, Wechselfenster aus Laufzeit und Kündigungsfrist, dazu
  der **dynamische Tarif** Stunde für Stunde mit örtlichen Netzentgelten, Umlagen, Stromsteuer, Grundgebühren und
  Smart-Meter-Kosten – für die letzten 12 Monate, die letzten 4 Wochen und mit Terminmarktpreisen; misst eine Wallbox,
  auch mit Laden in den günstigsten Nachtstunden. Jeder Schritt mit Rechenweg, ein Wochenbericht je Kalenderwoche,
  Hinweise nur, wenn ein Wechsel jetzt geht und sich lohnt. Die Angebote trägt eine wöchentliche Recherche mit dem
  Dienst `tarifcheck_eintragen` ein (örtliche Werte nur dort, nie im Code). Ab 1.31.0 steht oben im Tab groß, ab
  wann ein Wechsel geht und wann man den neuen Vertrag am besten abschließt; Angebote, bei denen für den Strom selbst
  weniger als zwei Drittel des Terminmarktpreises übrig bliebe, sind als „wirkt zu günstig“ markiert und zählen nicht
  als bestes Angebot, solange ihr Preis nicht für die Postleitzahl geprüft ist.
- **Zählerstände:** aus Rechnungen, Ablesebelegen und Portalansichten; der heutige Stand wird mit der
  Home-Assistant-Statistik fortgeschrieben (nur Differenzen – es spielt keine Rolle, welchen Zähler HA misst).
- **Zähler 1.8.0, 2.8.0 und Wasser** (ab 1.21.0, je ein eigener Tab): alle Ablesungen aus Rechnungen,
  Ablesebestätigungen, Einspeiseabrechnungen, Handeinträgen und dem Sensor am Zähler, auch über einen Zählerwechsel
  hinweg; Stand am Monatsende, Monate im Jahresvergleich, Jahre nach Jahreszeit, Tageskarte, gleitendes Mittel,
  Wochentage, höchste Tage. Die **Prognose** rechnet mit dem mittleren Tag je Kalendermonat (viel im Winter, wenig im
  Sommer) samt Spanne, Kosten, Stand zum Jahresende und einer Probe gegen das letzte Jahr. Tage ohne Sensor werden nach
  dem Smart Meter des Wechselrichters verteilt, der vorher an den echten Zähler angeglichen wird; vom Versorger
  geschätzte Stände werden erkannt und markiert.
- **Hinweise abhaken** (ab 1.26.0): wie „Zu tun“ im peBs Assistenten – Kreis vor jedem Hinweis, Auswahl offen, zu prüfen,
  zu klären, wartet auf Antwort, später … (bis zu einem Tag), erledigt, nichts zu tun, nein – mache ich nicht, ignoriert;
  mit „Rückgängig“. Zurückgestellte und erledigte stehen zugeklappt unter den offenen; frühere Antworten gelten weiter.
- **Heizung & PV:** Herkunft des Stroms (Netz/PV), Autarkie, Eigenverbrauch, Wärmepumpe mit Arbeitszahl,
  Heizkosten Gas gegen Wärmepumpe je Heizperiode, Wallbox, Einspeisung mit Vergütung und EEG-Ende, KfW-Fristen.
- **Wasser:** Abrechnungen, Verbrauch je Person und Tag, Kosten nach Trinkwasser/Schmutzwasser/Grundgebühr/
  Niederschlagswasser, Abschlag-Check, fehlende Jahre, Rechner für einen Gartenwasserzähler.
- **Grundsteuer & Abgaben:** Objekte aus Bescheiden, Finanzguru-Vorschau-Mails und eigenen Angaben, Raten und
  Fälligkeiten, Erklärung und Rechner für das baden-württembergische Modell, Abfall, Rundfunkbeitrag und die
  laufenden **Hauskosten** im Monat.
- **Laut Konto (Finanzguru-Export):** Liegt in Synology Drive ein Export von Finanzguru PLUS („Buchungen
  exportieren“, Datei `JJJJMMTT-Export-Alle_Buchungen.xlsx`), sucht die Integration den Ordner selbst (Ordnername mit
  „finanzguru“ oder ein Export darin, wöchentlich neu) und liest bei jedem Abruf den neuesten Export. Daraus:
  Grundsteuer je Kassenzeichen mit den echten Raten und Jahressummen (geht vor der Vorschau-Mail) und Erstattungen
  von Dritten, Rundfunkbeitrag, Wasserkosten je Abrechnungsjahr (Abschläge plus Nachzahlung bzw. minus Guthaben),
  Stromanbieter mit Abschlägen und Abrechnungen samt Hinweis auf einen neuen Anbieter ohne erfassten Vertrag,
  Einspeise-Gutschriften je Jahr.
- **Erbe & Vorsorge** (eigene Karte): Checkliste (Testament, Vorsorgevollmacht, Patientenverfügung,
  Sorgerechtsverfügung, Betreuungsverfügung, digitaler Nachlass …), erkannt nur an Titeln und Überschriften;
  gesetzliche Erbfolge, Begriffe, Schritte und Fristen im Erbfall, **Erbschaftsteuer-Rechner** mit Freibeträgen,
  Versorgungsfreibetrag, Familienheim, 90-%-Ansatz und Härteausgleich.
- Die **Paperless-Ordnung** gehört seit 2.0.0 zum [peBs Assistenten](https://github.com/bryce2071/peBs-ha-assistent) (ab 1.105.0).
- **Zahlen bis zum Hinweis** (ab 1.22.0): Die offenen Hinweise verteilen sich auf die Reiter; im Reiter hat jeder
  farbige Bereich (Wichtig, Prüfen, Tipps, Infos) seine Anzahl, oben steht die Aufteilung zum Antippen.
- **Hinweise und Fristen:** jeder Hinweis mit Quelle und lässt sich als erledigt, ignoriert oder mit Notiz
  beantworten; alle Fristen auch im Kalender `calendar.pebs_strom_wasser_fristen`. Die Haus-Karte zeigt und zählt nur
  Hinweise zu Strom, Heizung & PV, Wasser, Grundsteuer und Abgaben – die zu Erbe & Vorsorge stehen in
  der eigenen Karte.
- **Kasten „Für dich“** (ab 2.12): Listen, die nur etwas zeigen, sagen in einem Satz, was sie sind, und darunter farbig, was das für
  dich heißt – grün = nichts zu tun, blau = freiwillig, orange = eine Antwort fehlt, mit dem Weg dorthin.

## Installation

1. Im Home-Assistant-Marketplace (HACS) dieses Repository als benutzerdefiniertes Repository (Integration) hinzufügen
   und herunterladen, Home Assistant neu starten.
2. Einstellungen → Geräte & Dienste → Integration hinzufügen → **peBs Strom & Wasser**.
3. Schritte: Haushalt (Personen, Kinder, Wohnfläche, Grundstück, Bodenrichtwert, versiegelte Fläche,
   Pool/Garten) → Gemeinde & Versorger (ab 1.29.0, alles freiwillig: Gemeinde, örtlicher Versorger mit seinen
   Schreibweisen in Rechnungen, Hebesatz der Grundsteuer B, Grundversorgung zum Vergleich, Pauschale für § 14a Modul 1,
   Preisstand, Wassergebühren mit Datum – leer: kein Vergleich mit der Grundversorgung, § 14a ohne Betrag,
   Wassergebühren nur aus der letzten Abrechnung, Hebesatz aus dem Grundsteuerbescheid) → Quellen (Paperless-ngx, Synology Drive/WebDAV mit Ordnern – zusätzlich zu denen, die **peBs Ordnerstruktur**
   für Strom & Gas, Heizung & Energie, Nebenkosten, Kauf & Grundbuch sowie Recht & Vorsorge nennt –, IMAP-Postfach) → Energie (Zähler aus
   dem Energie-Dashboard oder eigene, Preis-Helfer, Börsenpreise).
4. Karten auf einem Dashboard (werden automatisch geladen, keine Ressource nötig) – am besten je ein eigener Tab:

   | Karte | Name in der Kartenauswahl | Inhalt |
   |---|---|---|
   | `type: custom:pebs-strom-wasser-karte` | peBs Strom & Wasser | Überblick, Strom, Heizung & PV, Wasser, 1.8.0 Bezug, 2.8.0 Einspeisung, Wasserzähler, Grundsteuer & Abgaben, Fristen (optional `tab: strom`, `z180`, `z280`, `zwasser` usw.) |
   | `type: custom:pebs-vorsorge-karte` | peBs Erbe & Vorsorge | Checkliste, Erbfolge, Erbschaftsteuer-Rechner, Schritte im Erbfall |

   Bis 1.10 war Erbe & Vorsorge ein Tab der Haus-Karte; `tab: vorsorge` an der Haus-Karte zeigt seit 1.11 die eigene
   Karte.

Voraussetzungen je nach Quelle: Integration **Paperless-ngx**, **WebDAV** (z. B. Synology Drive), **IMAP**,
Energie-Dashboard mit Langzeitstatistik. Börsenpreise kommen von Energy-Charts (Fraunhofer ISE, CC BY 4.0).

## Entitäten

| Entität | Inhalt |
|---|---|
| `sensor.pebs_strom_wasser_strompreis` | aktueller Arbeitspreis (EUR/kWh) |
| `sensor.pebs_strom_wasser_stromkosten_jahr` | Prognose Stromkosten für ein Jahr |
| `sensor.pebs_strom_wasser_stromverbrauch_jahr` | Verbrauch der letzten 365 Tage |
| `sensor.pebs_strom_wasser_stromabschlag` | aktueller Abschlag (Attribute: Bewertung, Soll) |
| `sensor.pebs_strom_wasser_wasserkosten_jahr` / `_wasserverbrauch_jahr` | Wasser und Abwasser |
| `sensor.pebs_strom_wasser_grundsteuer_jahr` | Grundsteuer im Jahr |
| `sensor.pebs_strom_wasser_hauskosten_monat` | laufende Hauskosten pro Monat |
| `sensor.pebs_strom_wasser_sparpotenzial` | Summe der bezifferten Hinweise |
| `sensor.pebs_strom_wasser_offene_hinweise` | offene Hinweise rund ums Haus (Attribute: `wichtig`, `titel`, getrennt `erbe_vorsorge`) |
| `sensor.pebs_strom_wasser_naechste_frist` / `_vorsorge` / `_status` | Überblick, Vorsorge-Stand (Attribut `offene_hinweise`) |
| `sensor.pebs_strom_wasser_tarif_check` | Ergebnis des Tarif-Checks (ab 1.30.0; Attribute: bestes Angebot, Ersparnis, dynamischer Tarif, Wechsel ab) |
| `button.pebs_strom_wasser_aktualisieren` | Dokumente, Mails und Preise jetzt neu holen |
| `calendar.pebs_strom_wasser_fristen` | alle Fristen als Kalender |

## Dienste

`aktualisieren`, `daten` (komplettes Ergebnis als Antwort; mit `bereich`, z. B. `tarifcheck`, nur diesen Teil), `tarif_eintragen`, `zaehlerstand_eintragen`,
`abrechnung_eintragen` (Strom, Wasser, Gas, Einspeisung), `grundsteuer_eintragen` (auch: Finanzguru-Abbuchung einem
Objekt zuordnen), `hinweis_beantworten` (ab 1.26.0 mit den Zuständen von „Zu tun“ im peBs Assistenten: offen, zu_pruefen,
zu_klaeren, wartet, spaeter mit Tag, erledigt, hat_sich_erledigt, abgelehnt, ignoriert, notiz), `eintrag_erledigt`
(ab 1.27.0, ruft der peBs Assistent auf: Claude hakt einen Hinweis ab, wenn du in der Rückfrage sagst, dass er für
dich erledigt ist – mit `rueckgaengig` wieder wie davor), `checkliste_setzen`, `probelauf` (Text testweise auslesen),
`tarifcheck_eintragen` (ab 1.30.0, nur für Administratoren: Recherche der Woche – `angebote` fest, variabel oder
dynamisch, `rahmen` mit örtlichen Netzentgelten je Jahr, Grundversorgung, Terminmarkt und § 14a Modul 3, `notiz`,
`quellen`; ohne `angebote` bleiben die bisherigen stehen; ab 1.30.1 sofort gespeichert und im Hintergrund neu
gerechnet, das Ergebnis danach mit `daten` lesen), `tarifcheck_einstellen` (ab 1.30.0: `smart_meter`,
`schwelle_eur`, `auto_kwh_h`).

## Datenschutz

Alles bleibt in Home Assistant (`.storage/pebs_strom_wasser.*`). Gespeichert werden die ausgelesenen Fakten, nicht
die Dokumenttexte. Paperless, WebDAV und IMAP werden nur gelesen (Mails mit `BODY.PEEK`). Die Integration
speichert keine Zugangsdaten, sondern nutzt die vorhandenen Integrationen. Vorsorgedokumente werden nur an Titel und
Überschrift erkannt, ihr Inhalt wird nicht ausgewertet. Vom Finanzguru-Export wird nur die Auswertung gespeichert
(Summen, Raten, Anbieter), keine einzelnen Buchungen; IBANs und Kontonummern werden gar nicht erst gelesen. Das
Repository enthält nur erfundene Beispieldaten.

## Lizenz

MIT

## Haftungsausschluss

Privates Hobbyprojekt – kostenlos und ohne Gewähr. Die Nutzung erfolgt auf eigene Gefahr; prüfe Ergebnisse und
Einstellungen selbst, bevor du dich darauf verlässt.

*Private hobby project, provided free of charge and without any warranty – use at your own risk.*
