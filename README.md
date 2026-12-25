# peBs Strom & Wasser

Kosten-Tracking für **Strom, Heizung & PV, Wasser, Grundsteuer und Abgaben** in Home Assistant – automatisch aus den
Rechnungen, Verträgen und Bescheiden in **Paperless-ngx**, **Synology Drive** und dem **Mailpostfach**, verbunden mit
den Zählern aus dem **Energie-Dashboard**. Dazu – mit eigenen Karten, getrennt vom Haus – **Erbe & Vorsorge** mit
Checkliste und Erbschaftsteuer-Rechner und die **Paperless-Ordnung**, die Paperless durchzählt und Aufräumvorschläge
macht.

*English: Cost tracking for electricity, heating & PV, water, property tax and fees in Home Assistant, built
automatically from bills, contracts and notices in Paperless-ngx, Synology Drive (WebDAV) and an IMAP mailbox,
combined with the meters of the energy dashboard. Includes an estate-planning checklist with an inheritance-tax
calculator and a Paperless housekeeping report. German user interface. Not legal, tax or energy advice.*

> Sachliche Übersicht mit Quellen – **keine Rechts-, Steuer- oder Energieberatung**. Richtwerte, Steuersätze und
> Tarife stehen mit Stand und Quelle in `wissen.py`.

> **Start von Home Assistant (ab 1.21.2):** Neu eingelesen wird erst, wenn Home Assistant fertig gestartet ist – so hält das
> Einlesen den Start nicht auf. Ein paar Minuten danach ist alles aktuell.

## Funktionen

- **Strom:** Verträge mit Lieferant, Tarif, Arbeits- und Grundpreis, Bonus, Preisgarantie, Mindestlaufzeit,
  Kündigungsfrist und letztem Kündigungstag; Lieferanten im Zeitverlauf; Arbeitspreis-Stufen (Preisänderungen aus
  Rechnungen); Verbrauch und Kosten je Kalenderjahr (Rechnungen nach Verbrauch aufgeteilt, Lücken mit dem Preis des
  jeweiligen Tages geschätzt); Prognose für zwölf Monate; **Abschlag-Check**; erwartete **Schlussrechnung** des
  alten Lieferanten mit Frist (§ 40c EnWG) und geschätztem Guthaben; Stromsteuer-Senkung 2027; § 14a EnWG Modul 1;
  Wechselfenster; Vergleich mit der Grundversorgung; **fest oder dynamisch?** – der eigene Stundenverbrauch mit
  Börsenpreisen nachgerechnet; Angebotsrechner.
- **Zählerstände:** aus Rechnungen, Ablesebelegen und Portalansichten; der heutige Stand wird mit der
  Home-Assistant-Statistik fortgeschrieben (nur Differenzen – es spielt keine Rolle, welchen Zähler HA misst).
- **Zähler 1.8.0, 2.8.0 und Wasser** (ab 1.21.0, je ein eigener Tab): alle Ablesungen aus Rechnungen,
  Ablesebestätigungen, Einspeiseabrechnungen, Handeinträgen und dem Sensor am Zähler, auch über einen Zählerwechsel
  hinweg; Stand am Monatsende, Monate im Jahresvergleich, Jahre nach Jahreszeit, Tageskarte, gleitendes Mittel,
  Wochentage, höchste Tage. Die **Prognose** rechnet mit dem mittleren Tag je Kalendermonat (viel im Winter, wenig im
  Sommer) samt Spanne, Kosten, Stand zum Jahresende und einer Probe gegen das letzte Jahr. Tage ohne Sensor werden nach
  dem Smart Meter des Wechselrichters verteilt, der vorher an den echten Zähler angeglichen wird; vom Versorger
  geschätzte Stände werden erkannt und markiert.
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
- **Paperless-Ordnung** (eigene Karte): Paperless durchgezählt (je Jahr, Monat, Typ, Korrespondent) mit Befunden:
  Zugangsdaten als Dokument, Posteingang, unplausible Daten, Titel wie Dateinamen, mögliche Doppel, fehlende
  Typen/Korrespondenten/Tags, fast gleiche Tags, Typen und Korrespondenten. Wichtige Befunde lassen sich als erledigt,
  ignoriert oder mit Notiz beantworten. **Zusammenführen** (ab 1.12.0): Fast gleiche Schreibweisen lassen sich mit
  einem Knopf zusammenlegen – nach Rückfrage bekommen alle Dokumente den Eintrag, der bleibt, und die anderen werden in
  Paperless gelöscht (erst, wenn kein Dokument sie mehr hat; der Posteingangs-Tag nie). Nur für Administratoren.
  Ab 1.12.3 zeigt ein Probelauf vorher alles, was passiert; Unter-Tags werden umgehängt statt mitgelöscht, die
  Zuweisungsregel, gespeicherte Ansichten, Mailregeln und Workflows ziehen mit, und es wird gewartet, bis Paperless
  (ab Version 3 im Hintergrund) alle Dokumente umgestellt hat. Bricht ein Schritt ab, wird nichts gelöscht.
  Je Befund stehen alle Dokumente zum Aufklappen da (ab 1.13.0). Titel, Absender oder Typ ändert die Karte nicht
  selbst – das macht Claude über peBs Assistent.
  **Claude räumt auf** (ab 1.15.0, braucht peBs Assistent ab 1.39.0): Befunde haben einen Knopf „Claude: …“ – Tags
  vergeben, Korrespondenten oder Dokumenttypen zuordnen, Titel vergeben, Datum prüfen, Posteingang ergänzen, Doppel
  prüfen. Die Dokumente des Befunds gehen als Auftrag an den Assistenten (je 20 ein Teil, Sofort-Start); Claude
  entscheidet, der Assistent prüft und trägt ein (nur Dokumente des Befunds, vorhandene Namen, Tags nur dazu, nichts
  überschreiben). Neue Tags oder Typen und das Löschen von Doppeln (in den Papierkorb, Tags und Notizen gehen vorher
  ans behaltene Dokument) sind Vorschläge, die erst „Übernehmen“ umsetzt; „Rückgängig“ nimmt einen Auftrag zurück.
  „So lassen“ nimmt Dokumente aus einem Befund. **Nochmals prüfen** liest nur die Paperless-Übersicht neu und zählt
  die Befunde sofort neu (nach jedem Auftrag von selbst). **Unbenutzte Tags und Typen** lassen sich einzeln oder alle
  löschen (vorher frisch geprüft: kein Dokument, keine Ansicht, Mailregel oder kein Workflow; mit Wiederherstellen)
  oder bewusst behalten; was ein aktiver Workflow vergibt oder für einen offenen Vorschlag angelegt ist, zählt nicht.
  **Von Hand zuordnen** (ab 1.16.0, braucht peBs Assistent ab 1.44.0): Unter „Ohne Korrespondent“ klappt der Knopf
  „Von Hand zuordnen“ alle Dokumente des Befunds mit Häkchen auf – einzeln, „Alle markieren“ oder mit Filter nur
  passende Titel. Dazu ein Suchfeld über alle Korrespondenten in Paperless (`pebs_assistent.paperless_liste` mit
  `namen`) mit „… neu anlegen“ (Zuweisung „Automatisch“). „Zuordnen“ lässt den Assistenten eintragen
  (`pebs_assistent.paperless_auftrag` mit `aktion: zuordnen`) – nichts wird überschrieben, das Ergebnis steht als
  „Von Hand: …“ beim Befund, mit „Rückgängig“. Ab 1.17.0 genauso unter „Ohne Dokumenttyp“ (mit allen Dokumenttypen).
- **Hinweise und Fristen:** jeder Hinweis mit Quelle und lässt sich als erledigt, ignoriert oder mit Notiz
  beantworten; alle Fristen auch im Kalender `calendar.pebs_strom_wasser_fristen`. Die Haus-Karte zeigt und zählt nur
  Hinweise zu Strom, Heizung & PV, Wasser, Grundsteuer und Abgaben – die zu Erbe & Vorsorge und Paperless stehen in
  deren eigenen Karten.

## Installation

1. Im Home-Assistant-Marketplace (HACS) dieses Repository als benutzerdefiniertes Repository (Integration) hinzufügen
   und herunterladen, Home Assistant neu starten.
2. Einstellungen → Geräte & Dienste → Integration hinzufügen → **peBs Strom & Wasser**.
3. Schritte: Haushalt (Personen, Kinder, Wohnfläche, Grundstück, Bodenrichtwert, Hebesatz, versiegelte Fläche,
   Pool/Garten) → Quellen (Paperless-ngx, Synology Drive/WebDAV mit Ordnern – zusätzlich zu denen, die **peBs Ordnerstruktur**
   für Strom & Gas, Heizung & Energie, Nebenkosten, Kauf & Grundbuch sowie Recht & Vorsorge nennt –, IMAP-Postfach) → Energie (Zähler aus
   dem Energie-Dashboard oder eigene, Preis-Helfer, Börsenpreise).
4. Karten auf einem Dashboard (werden automatisch geladen, keine Ressource nötig) – am besten je ein eigener Tab:

   | Karte | Name in der Kartenauswahl | Inhalt |
   |---|---|---|
   | `type: custom:pebs-strom-wasser-karte` | peBs Strom & Wasser | Überblick, Strom, Heizung & PV, Wasser, 1.8.0 Bezug, 2.8.0 Einspeisung, Wasserzähler, Grundsteuer & Abgaben, Fristen (optional `tab: strom`, `z180`, `z280`, `zwasser` usw.) |
   | `type: custom:pebs-vorsorge-karte` | peBs Erbe & Vorsorge | Checkliste, Erbfolge, Erbschaftsteuer-Rechner, Schritte im Erbfall |
   | `type: custom:pebs-paperless-ordnung-karte` | peBs Paperless-Ordnung | Paperless durchgezählt, Befunde, Aufräumvorschläge |

   Bis 1.10 waren Erbe & Vorsorge und Ordnung Tabs der Haus-Karte; `tab: vorsorge` bzw. `tab: ordnung` an der
   Haus-Karte zeigt seit 1.11 die jeweilige eigene Karte.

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
| `sensor.pebs_strom_wasser_offene_hinweise` | offene Hinweise rund ums Haus (Attribute: `wichtig`, `titel`, getrennt `erbe_vorsorge` und `paperless_ordnung`) |
| `sensor.pebs_strom_wasser_naechste_frist` / `_vorsorge` / `_status` | Überblick, Vorsorge-Stand (Attribut `offene_hinweise`) |
| `button.pebs_strom_wasser_aktualisieren` | Dokumente, Mails und Preise jetzt neu holen |
| `calendar.pebs_strom_wasser_fristen` | alle Fristen als Kalender |

## Dienste

`aktualisieren` (holt von Hand auch die Paperless-Übersicht neu, sonst einmal am Tag), `daten` (komplettes Ergebnis als Antwort; mit `bereich`, z. B. `ordnung`, nur diesen Teil – je
Befund mit allen Dokumenten in `dokumente`), `tarif_eintragen`, `zaehlerstand_eintragen`,
`abrechnung_eintragen` (Strom, Wasser, Gas, Einspeisung), `grundsteuer_eintragen` (auch: Finanzguru-Abbuchung einem
Objekt zuordnen), `hinweis_beantworten`, `checkliste_setzen`, `probelauf` (Text testweise auslesen),
`paperless_zusammenfuehren` (fast gleiche Korrespondenten, Dokumenttypen oder Tags zusammenführen: `art`
`korrespondent`/`typ`/`tag`, `von` eine oder mehrere Schreibweisen, `nach` der Eintrag, der bleibt – Name oder
Kennung wie `#12` –, `probelauf` zeigt nur, was passieren würde; nur für Administratoren), `paperless_pruefen`
(Paperless-Übersicht neu lesen und die Befunde sofort neu zählen, ab 1.15.0), `paperless_aufraeumen` (ab 1.15.0, nur
für Administratoren: unbenutzte Tags/Typen `pruefen`, `loeschen` – einzeln mit `art` tag/typ und `id` oder `alle` –,
`behalten`, `nicht_behalten`, `wiederherstellen`; Dokumente eines Befunds `ausnehmen` bzw. `einbeziehen`).

## Datenschutz

Alles bleibt in Home Assistant (`.storage/pebs_strom_wasser.*`). Gespeichert werden die ausgelesenen Fakten, nicht
die Dokumenttexte. Paperless, WebDAV und IMAP werden nur gelesen (Mails mit `BODY.PEEK`) – Ausnahmen sind das
Zusammenführen und das Löschen unbenutzter Tags und Typen in der Paperless-Ordnung, die nur auf ausdrücklichen Wunsch
(Knopf und Rückfrage) in Paperless schreiben; die Aufträge an Claude trägt peBs Assistent ein. Die Integration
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
