# Hinweise für Claude

**Erster Schritt bei jeder Änderung** (Regel des Nutzers vom 2.1.2027): die Prüfliste durchgehen – `docs/pruefliste.md` im Repo
peBs-ha-assistent. Sind alle festen Regeln in dieser Karte enthalten und richtig umgesetzt, und stimmen die Hilfetexte hinter dem
Fragezeichen noch? Was fehlt oder falsch ist, gleich mit ändern und ihm danach sagen. Schnellprüfung (zeigt nur Abweichungen):
`python werkzeuge/karten_pruefen.py <Repo-Ordner>` im Repo peBs-ha-assistent.

## Versionsnummern und Releases

- Umbenannt am 28.12.2026: Das Repo hieß bis dahin `peBs-strom-wasser-kostentracking`. GitHub leitet alte Adressen weiter; der Marketplace
  behält in Home Assistant Ordner, Domain und Karten-Adresse unverändert – dort heißt also nichts neu.
- Jede Änderung an `custom_components/` bekommt eine neue Versionsnummer `x.y.z`: Fehlerbehebung → z, neue Funktion → y, große Umstellung → x.
- Die Nummer steht an diesen Stellen und muss überall gleich sein (der Test `tests/test_paket.py` prüft das):
  - `custom_components/pebs_strom_wasser/manifest.json` („version“)
  - `custom_components/pebs_strom_wasser/const.py` (`VERSION`)
  - `custom_components/pebs_strom_wasser/frontend/pebs-strom-wasser-karte.js` (`VERSION`)
- Nach dem Push auf `main` legt die Action „Release“ (`.github/workflows/release.yml`) Tag und GitHub-Release mit dieser Nummer an (ohne „v“, z. B. `1.0.0`). Die Commit-Texte seit dem letzten Release werden zu den Release-Notes, die Home Assistant im Update-Dialog zeigt – deshalb als Betreff „x.y.z: Was ist neu“ und darunter kurz auf Deutsch, was sich ändert.
- Ohne neue Nummer gibt es kein Release, und der Marketplace in Home Assistant bietet kein Update an; die Action schlägt dann fehl. Tags und Releases nicht von Hand anlegen oder verschieben.
- In Home Assistant installieren: warten, bis GitHub das Release zeigt (`git ls-remote --tags origin`), dann im Marketplace `update_information` und `download` für dieses Repo. Den Neustart nie selbst auslösen, sondern in die Neustart-Zentrale eintragen (`pebs_logs_auswertung.neustart`: vor der Installation `aktion: arbeite`, danach `aktion: wunsch`; Regel seit 29.12.2026).

## Erklärungen in der Karte

- Jede neue oder geänderte Funktion auch in den zugeklappten Erklärungen der Karte beschreiben – „Wichtig zu wissen“ (`_hilfeAllgemein`) und „So funktioniert's“ des betroffenen Reiters (`_hilfeTab`) – in allen drei Karten aus der Datei –, damit man sie später nachlesen kann. Beim Drucken sind sie ausgeblendet.
- Seit 2.2.0 stehen alle Erklärungen nur noch hinter dem Fragezeichen über der Karte (siehe „Fragezeichen und Zahnrad“) – nicht wieder in den Reiter bauen.
- Auf jeder beteiligten Seite: Nutzt eine Funktion eine andere peBs-Integration (z. B. Aufträge an den peBs Assistenten), auch dort in deren Karte erklären.
- Baustein `_hilfe(key, titel, punkte, nachsatz)`: `<details class="pebs-hilfe" data-hilfe="…">`, leere Punkte fallen weg; Aufgeklapptes bleibt beim Neuzeichnen offen (`_hilfeOffen`). Eingebaut am 7.12.2026 (1.2.0).

## Datenschutz

- Das Repo ist öffentlich: keine echten Vertrags-, Kunden- oder Zählernummern, Beträge, Verbräuche, Namen, Adressen oder Dokumenttexte in Code, Tests oder Commits. Tests nutzen erfundene Beispiele (Musterstadt, Musterdorf).
- Bundesweit gültige Sätze und Steuerwerte gehören mit Quelle und Stand in `wissen.py`. Was nur für den eigenen Ort gilt
  (Gemeinde, örtlicher Versorger und seine Schreibweisen, Grundversorgung, § 14a-Pauschale, Wassergebühren, Hebesatz),
  steht seit 1.29.0 in den Einstellungen „Gemeinde & Versorger“ – nie wieder fest in den Code oder in Kommentare,
  auch nicht als Beispiel (siehe „Gemeinde & Versorger in den Einstellungen (ab 1.29.0)“).
- Die Integration liest nur (Paperless, WebDAV, IMAP mit `readonly`/`BODY.PEEK`) und speichert keine Zugangsdaten.
  Einzige Ausnahme (ab 1.12.0, vom Nutzer so gewollt): `quellen.paperless_zusammenfuehren` – Knopf „Zusammenführen“ der
  Paperless-Ordnung bzw. Dienst `paperless_zusammenfuehren`, nur für Administratoren. Ab 1.12.3 läuft es über
  `aufraeumen.zusammenfuehren` (ohne HA, Anfragen kommen über `quellen.paperless_anfrage` herein). Reihenfolge nicht
  ändern: Unter-Tags der Doppel unter das Ziel hängen (Paperless löscht sie sonst mit, `on_delete=CASCADE`), Dokumente
  per `bulk_edit` umstellen und warten – ab Paperless 3 ist das eine Aufgabe im Hintergrund –, prüfen, dass kein
  Dokument mehr ein Doppel trägt und alle das Ziel, dann Zuweisungsregel, gespeicherte Ansichten, Mailregeln und
  Workflow-Auslöser/-Aktionen umstellen, erst zum Schluss löschen. Nur mit einem Paperless-Zugang, der Administrator
  ist. Paperless übergeht unlesbare Filter und liefert dann alle Dokumente – deshalb nur Dokumente ändern, die das
  Doppel wirklich tragen. Vorab-Prüfungen in `ordnung.py` (`objekt_finden`, `zusammenfuehren_pruefen`); Tests mit
  einem Paperless im Speicher (`tests/paperless_fake.py`) in `tests/test_aufraeumen.py` und `tests/test_ordnung.py`.
  Ab 1.15.0 (vom Nutzer so gewollt) zusätzlich: unbenutzte Tags und Dokumenttypen löschen und wiederherstellen
  (`aufraeumen.unbenutzt_pruefen`/`unbenutzt_loeschen`/`wiederherstellen` über `quellen.paperless_unbenutzt`, Dienst
  `paperless_aufraeumen`, nur Administratoren) – vor dem Löschen frisch prüfen (kein Dokument, kein Posteingangs-Tag,
  keine Unter-Tags, keine Ansicht, Mailregel oder kein Workflow), Sicherung in `ordnung_geloescht`. Tags, Typen und
  Korrespondenten einzelner Dokumente setzt weiterhin nur peBs Assistent (Aufträge an Claude und ab 1.16.0 „Von Hand
  zuordnen“ in der Karte, siehe unten).
  Weitere Schreibzugriffe nur nach Rücksprache. Vorsorgedokumente nur an Titel und Überschrift erkennen, nie den Inhalt auswerten oder anzeigen.

## Paperless-Ordnung gehört seit 2.0.0 zum peBs Assistenten

- Umzug auf Wunsch des Nutzers (29.12.2026): Befunde, Zusammenführen, Aufträge an Claude und die Karte
  `pebs-paperless-ordnung-karte` liegen im Repo peBs-ha-assistent (CLAUDE.md dort: „Paperless-Ordnung ab“). Hier nichts davon
  neu bauen; diese Integration ändert in Paperless nichts mehr. Die Schlüssel `ordnung_*` im Speicher bleiben, weil der
  Assistent sie beim ersten Start abholt. Ältere Punkte unten, die die Paperless-Ordnung nennen, sind Geschichte.

## Aufbau

- Reine Logik ohne Home Assistant (testbar mit `python -m pytest tests`): `auslesen.py` (Dokumenttext → Fakten), `strom.py` (Abrechnungen, Zählerstände, Verträge, Kosten, Prognose, Abschlag, Schlussrechnung), `energie.py` (PV, Wärmepumpe, Wallbox, Einspeisung, Gas), `wasser.py`, `zaehler.py` (Zähler-Tabs: Tagesreihen, mittlere Werte, Prognose), `abgaben.py` (Grundsteuer, Abfall, Rundfunk, Hauskosten), `vorsorge.py` (Checkliste, Erbfolge, Erbschaftsteuer), `ordnung.py` (Paperless-Befunde), `markt.py` (Börsenpreise, fest gegen dynamisch), `auswertung.py` (Hinweise, Fristen, Kennzahlen), `gesamt.py` (alles zusammen), `wissen.py` (Richtwerte, Tarife, Steuerwerte und Quellen mit Stand), `hilfen.py`.
- Home-Assistant-Teil: `koordinator.py` (Abläufe, Speicher, Statistik, Dienste), `quellen.py` (Paperless, WebDAV, IMAP, Energy-Charts), `config_flow.py`, `sensor.py`, `button.py`, `calendar.py`, `diagnostics.py`, Karten in `frontend/` – eine Datei, drei Karten (ab 1.11.0):
- `finanzguru.py` (Finanzguru-Export lesen) ist dieselbe Datei wie in peBs Kontoauszüge (dort das Original samt
  `tests/test_finanzguru.py`, hier eine Kopie) – Änderungen dort machen und hierher kopieren. Seit 1.1.1 (7.12.2026)
  verdeckt sie IBANs in Empfänger und Verwendungszweck (`ohne_iban`, „DE…1234“).
  `pebs-strom-wasser-karte` (nur rund ums Haus), `pebs-vorsorge-karte` (Erbe & Vorsorge) und
  `pebs-paperless-ordnung-karte` (Paperless-Ordnung). Hinweise der Bereiche `vorsorge` und `ordnung` gehören nicht in
  die Haus-Karte und zählen nicht bei `hinweise_offen`/`sparpotenzial` (`auswertung.HAUS_BEREICHE`).
- Was 1.11.0 sonst festlegt: Der Sensor „Offene Hinweise“ zählt nur Haus-Hinweise; Erbe & Vorsorge und Paperless
  stehen als Attribute `erbe_vorsorge` und `paperless_ordnung` daneben, der Sensor „Vorsorge“ hat `offene_hinweise`,
  `kennzahlen.vorsorge`/`kennzahlen.ordnung` haben je `hinweise_offen`/`hinweise_hoch`. Die beiden eigenen Karten sind
  Unterklassen der Haus-Karte (`static get KARTE()`), ohne Tabs und ohne Drucken; `tab: vorsorge` bzw. `tab: ordnung`
  an der Haus-Karte (Einstellung bis 1.10) zeigt die jeweilige Karte. Wichtige Paperless-Befunde haben Erledigt,
  Ignorieren und Notiz direkt am Befund (gleiche Kennung wie ihr Hinweis). `HERKUNFT` bleibt „peBs Strom & Wasser“,
  damit angelegte Aufgaben und Fragen an Claude zugeordnet bleiben.
- Wo die Karten liegen (eingerichtet am 13.12.2026): Haus-Karte im Dashboard Finanzen, Tab „Strom & Wasser“
  (`dashboard-finanzen/strom-wasser`), „peBs Erbe & Vorsorge“ als eigener Tab direkt danach
  (`dashboard-finanzen/erbe-vorsorge`), „peBs Paperless-Ordnung“ im Dashboard „Persönlicher Assistent“
  (`pebs-assistent/paperless-ordnung`, geprüft am 27.12.2026: dritter Tab nach „Persönlicher Assistent“ und
  „FRITZ!Box“). Die eingeklappten Erklärungen („Neu in 1.11“) nennen diese Orte – zieht ein Tab um, dort mitändern.
  Ab 1.25.1 ohne „neben „Ordnerstruktur““: Der Tab „Ordnerstruktur“ liegt seit 24.12.2026 im Dashboard „Sonstiges“.
- Ändert sich das Auslesen so, dass alte Ergebnisse falsch wären: `LESER_VERSION` in `const.py` erhöhen – dann werden alle Dokumente neu gelesen.
- Drive-Ordner ab 1.10.0 zentral: `ablageorte.py` (gleiche Datei in peBs Kontoauszüge, Versicherungen und
  Krankenkassenleistungen – dort mitziehen) fragt `pebs_ordnerstruktur.ablageorte` nach den Ordnern der Themen in
  `const.DRIVE_THEMEN`; eingetragene Ordner kommen dazu, die eigene Namenssuche nur ohne beides.
  `quellen.webdav_liste` überspringt fehlende Ordner (`fehlend`) – Fehler erst, wenn keiner da ist.
- Zählerstände aus Home Assistant nur als Differenz seit der letzten Ablesung verwenden (`strom.fortschreiben`), nie den absoluten Stand eines HA-Sensors – der misst oft einen anderen Zähler. Ausnahme: `zaehler.py` (unten).
- Zähler-Tabs ab 1.21.0: `zaehler.py` (ohne HA) baut aus Ablesungen, Rechnungen und Tagesständen aus HA
  (`koordinator._zaehler_tage`, nur beim Holen) Tagesreihen für 1.8.0, 2.8.0 und Wasser; Ergebnis `zaehler` in `daten`,
  Karte `_zaehlerTab`. Der absolute Sensorstand gilt nur, wenn er zu den Ablesungen passt (`GLEICH`), sonst nur der
  Verlauf. Vergleichszähler (Smart Meter, `koordinator.VERGLEICH`) wird mit Sockel + Faktor angeglichen (`eichen`),
  `verdaechtige` findet geschätzte Stände. Hochrechnen nur über `monatsmittel`/`prognose_rechnen`, nie linear aus
  wenigen Monaten. Stände haben `obis` (2.8.0 kommt nie in die Bezugsreihe) und `art` (kunde, abgelesen, geschaetzt).
- Woher die Stände der Zähler-Tabs kommen (ab 1.21.0, `auslesen.py`): `ablesebestaetigung` (Mail/Dokument des
  Ableseportals, je Zählwerk mit OBIS-Kennzahl), `einspeise_staende` (Tabelle „Stand alt/neu“ der Einspeiseabrechnung),
  `_staende_spalten` (Wasserrechnung mit mehreren Zeiträumen nebeneinander), Ableseart A/K/S/H in Rechnungstabellen.
  Stände ohne Tausenderpunkt nicht mit `_Z` lesen (nimmt sonst nur die ersten drei Ziffern). Nummern mit `*` ordnet
  `strom._maske` dem vollen Zähler zu. Fehlt der Endstand einer Einspeiseabrechnung, rechnet `_einspeise_staende` ihn aus.
- Zählerfotos liest die Integration nicht selbst: einmalig über `pebs_assistent.werte_lesen` lesen lassen und mit
  `zaehlerstand_eintragen` eintragen, Herkunft und Unsicheres ins Feld `notiz`.
- Zählerstand vom Foto (ab peBs Assistent 1.103.0): Dessen Kasten „Was steht drauf?“ ruft `zaehlerstand_eintragen` mit
  fester Kennung `assistent_<Dokument>` auf (id, sparte, stand, datum, notiz; `loeschen` bei Rückgängig) – ändern sich
  Dienst oder Felder, dort (`kern._zaehler_melden`) mitziehen.
- Einbautag unbekannt: `wechsel_annehmen` schätzt ihn aus der ersten Ablesung des neuen Zählers (Start bei 0) – ab 1.28.1
  auch, wenn weitere folgen; dann aber nur, wenn die Lücke seit dem alten Zähler nicht schon zur Hälfte durch Rechnungen
  oder Vergleichszähler gefüllt ist. Verdeckte Nummern („****78“) ordnet `strom.zaehlerstaende` ab 1.28.1 auch einem
  Zähler zu, dessen volle Nummer erst bei einem späteren Stand vorkommt. Die Karte sagt die Schätzung dazu,
  bis Endstand alt und Anfangsstand neu eingetragen sind. Karte: Tabs `z180`, `z280`, `zwasser`, Texte und Farben in
  `ZAEHLER`, Diagramme `_standVorschau`, `_saeulenSpanne`, `_tageskarte`; Vergleiche mit dem Vorjahr nur bei echten
  Tageswerten. Tests: `tests/test_zaehler.py`.
- Die Karte bekommt das Ergebnis von `gesamt.berechnen` über den Dienst `daten`; neue Felder dort ergänzen und in der Karte mit `leer()`/`–` absichern.

## Grundlagen aus der Entstehung (1.0.0–1.0.3, 5./6.12.2026)

Entschieden beim ersten Lauf mit echten Daten – nicht zurückdrehen, ohne den Anlass zu kennen.

- Quellen: Paperless (Volltextsuche `PAPERLESS_SUCHE`, Inhalte nur der Treffer), Synology Drive per WebDAV (PDF-Text mit
  pypdf `extraction_mode="layout"`, sonst einfacher Text), IMAP nur lesend (`BODY.PEEK`; Gmail-Suchen mit `X-GM-RAW`
  nur mit ASCII-Begriffen – Umlaute brechen die Suche ab; PDF-Anhänge sind eigene Belege `mail:<uid>:<kennung>`),
  Energie-Dashboard plus Langzeitstatistik (Monate 36, Stunden 370 Tage), Börsenpreise von Energy-Charts (DE-LU).
  Gespeichert werden die ausgelesenen Fakten, nicht die Texte.
- Einrichtung (`config_flow.py`): Haushalt → Gemeinde & Versorger (ab 1.29.0) → Quellen → Energie, Optionen als Menü
  mit denselben Teilen. Einen
  `NumberSelector` nie mit `unit_of_measurement=None` bauen: Der Selektor lehnt das mit `vol.Invalid` ab, die
  Einrichtung startet dann gar nicht (HTTP 400, kein Logeintrag) – behoben in 1.0.1, Einheit nur setzen, wenn es eine gibt.
- Die erste Auswertung läuft als Hintergrundaufgabe (`entry.async_create_background_task`, ab 1.0.2); wartet
  `async_setup_entry` auf die Langzeitstatistik, läuft der Einrichtungsdialog in eine Zeitüberschreitung.
- Langzeitstatistik prüfen (`statistik.py`, in `gesamt.berechnen` vor allem anderen, ab 1.0.2): Zählersensoren melden
  manchmal kurz 0 und danach wieder den vollen Stand – die Statistik verbucht das als riesigen Verbrauch. Monatswerte
  über `GRENZE_MONAT` (Einfamilienhaus) fallen weg, ebenso genau 0 bei Netzbezug, PV und Wärmepumpe
  (`NULL_IST_LUECKE` = keine Daten), Stundenwerte über `GRENZE_STUNDE` (45 kWh). Kein Vergleich mit dem Median:
  Wärmepumpe und PV schwanken übers Jahr um ein Vielfaches, ein Median-Filter hat echte Wintermonate verworfen. Die
  Karte nennt die ausgelassenen Monate (`energie.verworfen`).
- Energiebilanz (`energie.py`): Monate mit mehr Einspeisung als Erzeugung oder negativem Verbrauch sind `unstimmig` –
  dann keine Autarkie und kein Eigenverbrauch, PV-Summen nur aus stimmigen Monaten. Kennzahlen für 12 Monate
  (`letzte12`) erst ab 10 verwertbaren bzw. stimmigen Monaten, sonst `None` (die Kachel fällt weg). Arbeitszahl nur aus
  Monaten mit Strom und Wärme (1,5–7); die Wärmepumpen-Kachel rechnet Strom, Wärme und Kosten aus genau diesen Monaten
  (`waermepumpe.monate`). Heizperiode Gas gegen Wärmepumpe nur, wenn jeder Monat Strom und Wärme hat.
- Korrigierte Rechnungen (`strom._mehr_felder`, ab 1.0.2): Zwei Fassungen derselben Rechnung (gleicher Zeitraum) mit
  anderer Menge oder anderem Betrag – es gilt allein die neuere (Rechnungsdatum), Felder `korrigiert`/`ersetzt`. Zwei
  Stände am selben Tag (`strom._vorrang`): Handeintrag vor dem neuesten Dokument, der verdrängte Stand steht als
  `ersetzt` in der Karte. Anlass: erste Rechnung mit geschätztem Endstand, später nach Kundenablesung korrigiert.
- Kosten je Kalenderjahr (`strom._kosten_jahr`): Rechnungen über den Jahreswechsel nach Verbrauch (Arbeitspreis) und nach
  Tagen (Grundpreis) aufteilen – ein Winterquartal kostet mehr als ein Sommerquartal; Tage ohne Rechnung mit dem
  Tagesverbrauch und dem Preis des Vertrags, der an dem Tag galt (`kosten_art`: rechnung, rechnung_und_schaetzung,
  geschaetzt). Preisstufen (`strom.preisverlauf`): Vertragspreise, an Preisänderungen laut Rechnung geteilt.
- Börsenpreise (`koordinator`, ab 1.0.3): neueste Tage zuerst (sie überschneiden sich mit den Stundenwerten), 2 s Pause
  zwischen den Abrufen, bei 429 abbrechen und beim nächsten Lauf weitermachen; der Tarifvergleich nennt die Zahl der
  Tage mit Stundenwerten und Börsenpreisen.
- Finanzguru (`abgaben.finanzguru_posten`): ohne frischen Export aus der Vorschau-Mail; zwei Abbuchungen mit gleichem
  Namen, Rhythmus und Tag in einer Mail sind zwei Posten (z. B. Grundsteuer für zwei Objekte, Name mit „(2)“). Die
  Tabelle in der Karte zeigt nur Posten rund ums Haus (`HAUS_POSTEN`, Feld `haus`).
- Prüfen vor einem Release: `python -m pytest tests`, `node --check` für die Karte und – wo möglich – die Karte mit
  einem echten Ergebnis (Dienst `daten`) im Browser ansehen; echte Ergebnisse dafür nur lokal, nie ins Repo.

## Zahlen vom Menü bis zum Eintrag (ab 1.22.0, Regel für alle peBs-Karten)

- Wunsch des Nutzers: Jede Zahl im Menü führt über Tab → Reiter der Karte → farbigen Bereich bis zum einzelnen Eintrag;
  auf jeder Ebene ergibt die Summe die Zahl darüber. Keine Zahl neben der Kartenüberschrift, wenn es Reiter gibt.
- Hier: `.tab .g-zahl` (Summe = `sensor.pebs_strom_wasser_offene_hinweise`; „peBs Menü-Zahlen“ in
  `www/peBs-menue-zahlen/` liest genau diesen Selektor), `_summeOben` (Aufteilung), `section.gruppe` je Schwere in
  `_hinweise`. Der Reiter „Überblick“ bekommt keine Zahl (sonst doppelt). Orange = zählt im Menü.
  Ab 1.24.1 auch in Erbe & Vorsorge und Paperless-Ordnung; ist der Unterpunkt dort ausgeschaltet, färbt
  „peBs Menü-Zahlen“ (ab 2.0.3, `bereiche: true`) alle `.g-zahl` der Karte grau.
  Die Klasse nicht `.zahl` nennen – das färbt „peBs Menü-Zahlen“ grau.

## Fragen an Claude als orange Zahl (ab 1.28.0, Regel für alle peBs-Karten mit „Claude fragen“)

- Wunsch des Nutzers (27.12.2026): Alles, was er in Home Assistant in ein Claude-Feld eingibt, bekommt eine orange Zahl
  und zählt in jedem Bereich mit, wo das geht – vom Absenden, bis die Antwort gesehen ist.
- Der Baustein „Weitergeben“ (gleich in allen peBs-Karten, Stand peBs Assistent 1.97.0) schickt beim Fragen den Reiter
  mit (`pebsReiter()` der Karte) und hat die Helfer `claudeAnzahl` (je Eintrag, Schlüssel wie bei
  `PebsWeitergeben.knoepfe`), `claudeJeReiter` (Fragen ohne oder mit unbekanntem Reiter zählen beim angegebenen Reiter,
  so ergeben die Reiter zusammen alle Fragen der Karte), `claudeZahl` (orange mit Sprechblase, `.pebs-claude-zahl`) und
  `claudeNeu` (in `set hass`: neu zeichnen, wenn sich die Zahlen ändern). Daten: `sensor.pebs_assistent_in_arbeit`,
  Attribute `claude_schluessel` und `claude_reiter`. peBs Menü-Zahlen färbt die Zahl grau, wenn „Fragen an Claude“ der
  Karte nicht mitzählt.
- Hier (alle drei Karten aus derselben Klasse): `_cz(...ids)` bzw. `_czMit(roh, ...ids)` (zusätzlich fertige Schlüssel: Aufträge „Claude räumt auf“ der Paperless-Ordnung `pl-<Befund>`). Reiter nur in der Haus-Karte, je Reiter nur Fragen mit genau diesem Reiter (`claudeReiter`) – Fragen ohne Reiter sind meist Aufträge der Paperless-Ordnung und gehören dorthin. Einträge: Hinweise (`hinweis:`), Befunde der Paperless-Ordnung (`ordnung:<Titel>`, `hinweis:<Befund>`, `pl-<Befund>`), Vorsorge (`vorsorge:`), Fristen (`frist:<Datum>:<Titel>`). Bereiche: Hinweis-Gruppen je Wichtigkeit, „Das Wichtigste jetzt“, Zurückgestellt/Erledigt, „Was sich aufräumen lässt“. Hilfe: erster Punkt von `bedienung` („Wichtig zu wissen“ aller drei Karten).
- Neue Einträge mit „Claude fragen“ bekommen die Zahl ebenso, neue Bereiche die Summe ihrer Einträge.

## Position halten (gemeinsamer Baustein)

- `PebsPosition` steht vor den übrigen gemeinsamen Bausteinen und ist in allen peBs-Karten gleich (zuletzt aus peBs
  Einkäufe, Stand 28.12.2026) – Änderungen in allen Karten mitziehen. Eingebunden mit `PebsPosition.anbinden(this.shadowRoot)`
  direkt nach `attachShadow`: Was angetippt wurde, bleibt beim Neuzeichnen an seiner Stelle (verschwindet es, rückt das
  Nächste nach); ohne Tippen bleibt stehen, was oben im Bild ist. Eigenes Rollen, Mausrad, Tasten und eine Größenänderung
  des Bildes (Handy-Tastatur) beenden den Halt.
- Von selbst rollt die Karte nur über `PebsPosition.zeigen(el)`: nur so weit, dass der Anfang zu sehen ist
  (`{ ganz: true }`: das ganze Element, wenn es passt) – kein `scrollIntoView` mit `block: "start"`/`"center"`, nie von
  selbst ganz nach oben. `{ oben: true }` nur für Sprünge aus einer anderen Karte (Link mit Parameter).
- `PebsPosition` ab 1.21.1: fängt `wurzel.innerHTML = …` ab und hält die Höhe der Karte, bis die neue `ha-card` ihren
  Inhalt zeigt (Lit zeichnet erst im nächsten Microtask – vorher rollte die Seite beim Tippen ganz nach oben); beim
  Tippen gelten zuerst Elemente mit `data-…`/`id`, dann erst Klassen. Gleich in allen peBs-Karten (seit 24.12.2026).
- `PebsPosition` ab 1.29.1 (28.12.2026) wieder gleich wie in allen peBs-Karten (aus peBs Einkäufe): kennt „Weitere zeigen“-Knöpfe: Mit dem Attribut `data-pebs-weiter` am Knopf (bei Umschaltern nur zugeklappt) hält er fest, was über dem Knopf steht, und neue Zeilen wachsen nach unten.

## ✕ zum Leeren (ab 1.7.0, gemeinsamer Baustein)

- Wunsch des Nutzers (8.12.2026): in jedem Eingabe- und Suchfeld ein ✕ zum Löschen des Eingetippten. `PebsLeeren` in
  `custom_components/pebs_strom_wasser/frontend/pebs-strom-wasser-karte.js` steht vor „Markieren und kopieren“ und ist in allen peBs-Karten mit Eingabefeldern gleich (am 8.12.2026 in
  14 Repos eingebaut) – Änderungen in allen Karten mitziehen; für neue Karten unverändert aus einer bestehenden nehmen.
  Eingebunden mit `PebsLeeren.anbinden(this.shadowRoot)` direkt nach `new PebsMarkieren(…)`. Neue Felder brauchen nichts: Der Baustein kennzeichnet sie selbst (MutationObserver, Attribut `data-pebs-x`).
- Verhalten: Steht etwas im Feld, zeigt es rechts ein ✕ – in Suchfeldern immer (`type="search"` oder „such“, „search“,
  „filter“ in Name, Klasse, Platzhalter bzw. `data-*` → `data-pebs-x="suche"`), in anderen Feldern nur mit Fokus, am
  Rechner auch beim Darüberfahren. Schmale Felder (unter 110 px, `data-pebs-x-eng`) bekommen ein kleineres ✕,
  mehrzeilige eins oben rechts (links vom Rollbalken). Tipp aufs ✕: Feld leer, `input` sofort, `change` beim Verlassen
  des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt war; ein nicht ausgewähltes Suchfeld bekommt dabei
  keinen Fokus (am Handy geht keine Tastatur auf). Strg+Z gleich danach holt den Text zurück.
- Technik: Das ✕ ist ein Hintergrundbild im Feld (kein zusätzliches Element, das Layout bleibt); der Tipp in seinen
  Bereich wird in der Capture-Phase der Wurzel abgefangen (`pointerdown`, `mousedown`, `click`). Felder ohne Platzhalter
  bekommen `placeholder=" "`, damit `:placeholder-shown` „leer“ erkennt.
- Seit 28.12.2026 (Version 1.28.3): Kommt kein `pointerdown` an, prüft `mousedown` den Tipp – am Handy schluckt der
  Griff zum Vergrößern niedriger Textfelder (unten rechts, für Finger rund 30 px groß) sonst die Berührung, nur
  `mousedown` und `click` kommen an. Das betraf vor allem niedrige Textfelder (etwa 2 Zeilen ohne `min-height`).
- Ohne ✕ bleiben Datum und Uhrzeit, Haken, Schieber und Dateiauswahl, schreibgeschützte Felder und Felder mit
  `data-pebs-x="aus"` – für Felder mit eigenem Knopf zum Leeren (hier keins).
- Erklärt zugeklappt unter „Wichtig zu wissen“ (Punkt „✕ zum Leeren“).

## peBs-Verbund (ab 1.20.0)

- Zentrale im peBs Assistenten (ab 1.69.0, Beschreibung dort in `docs/verbund.md`). `verbund.py` (ohne HA): Hinweise
  als Einträge mit Thema „sw_<Bereich>“ (keine gleiche Sache in anderen Integrationen), Bezüge `paperless:` (Beispiele
  der Paperless-Befunde) und schwach `haendler:` (Stromlieferant – peBs Kontoauszüge zeigt dazu dessen Buchungen),
  Stand erledigt | ignorieren → ignoriert, Link je Bereich auf die passende der drei Karten (`?pebs_hinweis=<id>`).
  Koordinator: Dienste `verbund_eintraege`, `verbund_status` (`async_verbund_status`: erledigt/ignoriert → Antwort mit
  `verbund`; offen nimmt nur zurück, was die Zentrale gesetzt hat); eigene Antworten meldet `_verbund_melden` (die
  Zentrale schließt dann Claude-Fragen und Aufgaben aus dem Hinweis), nach jeder Auswertung Ereignis
  `pebs_verbund_geaendert`. Karte: gemeinsamer Baustein `PebsVerbund` (gleich in allen peBs-Karten, nach
  „Weitergeben“) unter jedem Hinweis (`_verbundHinweis`), `data-hinweis-id`, Sprung `_sprungLesen`/`_sprungAusfuehren`.
  Test: `tests/test_verbund.py`.

- Ab 1.23.0 Dienst `verbund_dokumente` (`verbund.dokument_orte`, `BEREICHE` je Art aus `auslesen.ARTEN`): für „Verarbeitet
  und weitergeleitet an“ im peBs Assistenten (ab 1.85.0). Neue Belegarten dort ergänzen. Sprung `?pebs_tab=<Reiter>`.

## Hinweise abhaken wie „Zu tun“ (ab 1.26.0)

- Wunsch des Nutzers (20./27.12.2026): Hinweise in allen peBs-Integrationen im gleichen Stil und mit denselben Antworten
  wie „Zu tun“ im peBs Assistenten (Vorlage peBs Krankenkassenleistungen 1.14.0, gleich in peBs Kontoauszüge 1.47.0).
- `hinweise.py` (ohne HA, gleich wie in peBs Kontoauszüge bis auf die Versionsangaben): `STATUS`/`ABSCHLUSS`/
  `STATUS_TEXT` (Schlüssel wie `logik.AUFGABE_STATUS` im Assistenten), `ALIAS` (alte Werte `ignorieren`,
  `zuruecksetzen`), `antwort_neu` („spaeter“ = status offen + Tag `spaeter`, ohne Tag 30 Tage; „offen“ = Antwort weg),
  `stand`, `VERBUND`, `text`, `umstellen`/`neu_lesen` (Antworten bis 1.25: {art erledigt|ignorieren|notiz}).
- `auswertung.antworten_anwenden(hs, antworten, heute)`: `antwort` = Stand (nur wenn beantwortet), `offen` = stand.offen
  (zählt auch zu prüfen, zu klären, wartet; zurückgestellte bis zum Tag nicht). `verbund.status(antwort, heute)` – aus
  gespeicherter Antwort oder Stand; altes „ignorieren“ mit `verbund.status` „erledigt“ bleibt erledigt.
  `koordinator.async_beantworten` (Dienst `hinweis_beantworten`, Feld `spaeter`): Antwort ok, status, spaeter, text,
  vorher; „notiz“ ändert nur die Notiz. `async_laden` stellt alte Antworten um.
- Karte: Konstanten wie in den anderen peBs-Karten mit Hinweisen (`AUFGABE_STATUS` … `statusWahl`); `_hHaken` (Kreis in
  `.b-kopf`, auch an Paperless-Befunden mit Hinweis), `_antwortText` (Chips + `select.st-wahl[data-hinweis]`, Notiz),
  `_antwortKnoepfe` (`_hSpaeterHtml` am gewählten Hinweis + Notiz), `_hinweise(bereich)`: darunter `_hBereichHtml`
  „Zurückgestellt“/„Erledigt“ je Reiter (Schlüssel `spaeter:<bereich>`, Anzahl in Klammern, Fußknopf), Aktionen `h-…`
  in `_hAktion`, `_hAntwort` (Dienst direkt über callWS – `_dienst` gibt nur true/false –, neu laden, `_meldung(text,
  {aktion: "h-zurueck", text: "Rückgängig"})`), `_meldung`/`_meldungZeigen` (übersteht das Neuzeichnen, sticky).
  Hilfe in „Wichtig zu wissen“. Test: `tests/test_hinweise_status.py`.

## Zeitgeber erst nach dem Start (ab 1.21.2, gemeinsamer Baustein)

- `nach_start.py` ist in allen Integrationen mit diesem Baustein gleich (Änderungen überall mitziehen): `async_call_later`
  und `async_track_time_interval` von dort statt aus `homeassistant.helpers.event` nehmen – `tests/test_nach_start.py`
  prüft das. Die Zeit läuft erst ab dem fertigen Start. Grund: Home Assistant wartet am Ende des Starts auf alle
  angemeldeten Aufgaben, höchstens 5 Minuten; das Einlesen hielt den Start so lange auf. Auch der erste Lauf beim Start
  gehört dahin – kein `hass.async_create_task` in `async_start`.
  Eingebaut in (Stand 27.12.2026): Assistent, Kostenaufstellung, Versicherungen, Strom & Wasser, Gehaltsabrechnungen,
  Kontoauszüge, Krankenkassenleistungen, Diabetes-Live, Hausanalyse, Garantieablaufliste, Google Play, Laborwerte,
  Einkäufe, Update-Überwachung, Grundlast, YouTube-Serien, FRITZ!Box-Infos, BVB-Infos, Geräteverwaltung. Bewusst nicht:
  YourLoops und Medikamente (Alarme und Erinnerungen sollen nach einem Neustart nicht später kommen), Warmwasser und
  Aquarium (Steuerung), Logs-Auswertung (misst den Start selbst); Fahrtenbuch und Dawarich warten schon selbst mit
  `async_at_started`; die übrigen haben beim Start keine solche Aufgabe.

## Getrennte Verbindungen zur NAS (ab 1.28.2, gemeinsamer Baustein)

- `verbindung.py` ist in peBs Strom & Wasser, Krankenkassenleistungen, Kontoauszüge und Versicherungen gleich (bis auf den
  ersten Satz; Änderungen in allen vier mitziehen). Anlass
  (27.12.2026): Kurz nach dem Start trennte die NAS Verbindungen; aiohttp wiederholt PROPFIND nicht von selbst, und
  `aiohttp.ClientError` ist kein `OSError` – der Abruf brach ab und blieb bis zum nächsten Zeitplan bei „holt“ stehen.
  Seitdem fängt `_holen` jede Quelle einzeln ab.
- `@nochmal` an jedem lesenden Abruf in `quellen.py` (neue ebenso): bis zu drei Versuche (`PAUSEN_S`), dann
  `Verbindungsfehler` (ein `OSError`). Nie an Aufrufe, die auf dem Server etwas ändern. Zeitüberschreitungen werden nicht
  sofort wiederholt.
- `koordinator._alles_holen` (Zeitplan): Gab es Ausfälle (`verbindung.ausfaelle()`), holt es nach `NACHHOLEN_S` alles noch
  einmal, höchstens `NACHHOLEN_MAX`-mal. Scheitert die Ordnersuche, wird ihr Ergebnis nicht gemerkt.
- Tests: `tests/test_verbindung.py`.

## Korrigieren aus dem peBs Assistenten (ab 1.24.0)

- Dienst `verbund_korrektur` (Vertrag: `docs/verbund.md` im Repo peBs-ha-assistent, Punkt 9; `aktion` stand | weg | zurueck |
  aendern | annehmen, `paperless_id`/`dokument`, `id`, `wert`). „Gehört nicht zu Strom & Wasser“ lässt ein Dokument hier nicht mehr zählen. Code: `koordinator.async_verbund_korrektur`: `eingaben.dokumente_aus`, ausgelassen in `gesamt.belege_aus`.
  Die Karte des Assistenten zeigt die Knöpfe unter „Verarbeitet und weitergeleitet an“ – ändern sich Felder, dort mitziehen.

## Dubletten (Regel für alle peBs-Integrationen, festgelegt am 27.12.2026)

- Wunsch des Nutzers: Vor jedem automatischen Anlegen oder Übernehmen prüfen, ob es das schon gibt.
  - Sicher doppelt: das neue Exemplar von selbst weg, das ältere bleibt mit allem, was daran hängt. Nur eine Meldung
    „… war eine Dublette“ – keine Aufgabe, zählt nirgends mit –, mit „Zurückholen“, wo es geht.
  - Unsicher: eine Frage „Ist das doppelt?“ mit Ja und Nein und beiden Dokumenten bzw. Einträgen direkt darunter
    (nebeneinander, am Handy untereinander). Nur dann eine Aufgabe.
  - Anderes Datum, anderer Betrag, andere Nummer oder eine andere Person im Haushalt: kein Doppel, keine Frage.
- Dokumente (Paperless, Synology Drive) prüft und löscht nur peBs Assistent; hier geht es um die eigenen Einträge.
  Vorbild: Repo peBs-ha-assistent, `dubletten_logik.py`, `dubletten.py`, in der Karte `_dublettenHtml` und
  `_dubletteFrageHtml` (dort in der CLAUDE.md: „Dubletten ab“).
- Diese Regel ist hier nur festgehalten. Was es in dieser Integration schon gegen Doppeltes gibt, steht oben; bei der
  nächsten passenden Änderung angleichen. Verlangt eine Regel oben ausdrücklich ein OK vor dem Löschen, vorher fragen.

## Aktualisieren-Knopf und „Zuletzt aktualisiert“ (feste Regel für alle peBs-Karten, 27.12.2026)

- Jeder Knopf, der Daten neu holt, nutzt den gemeinsamen Baustein `PebsAktualisieren` (Attribut `data-pebs-ak`, unverändert
  aus den anderen Karten): Solange es läuft, dreht sich das ⟳; danach kurz ✓ (grün) oder rot mit dem Grund. Holt die
  Integration von selbst Daten, setzt die Karte `data-pebs-ak="laeuft"`.
- Beim Knopf steht immer `pebsStand(zeit)`: „Zuletzt aktualisiert: TT.MM.JJJJ, HH:MM Uhr“ – mit Datum, nicht „Stand“,
  „heute“ oder „vor 5 Min.“. `zeit` ist der letzte gelungene Abruf der Integration; lädt der Knopf nur die Ansicht neu,
  der Zeitpunkt dieses Ladens. Nach dem Aktualisieren muss dort die neue Zeit stehen.
- `pebsStand` steht direkt hinter `PebsAktualisieren` und ist in allen peBs-Karten gleich.

## Geplant: Wasser-Vorgänge erkennen (Wunsch vom 25.12.2026, noch nichts davon eingebaut)

- Wunsch des Nutzers: Vorgänge am Wasserverbrauch erkennen und als Liste mit Uhrzeit zeigen (Pool befüllt, Baden, Duschen,
  was sich sonst erkennen lässt; kurzes Händewaschen nicht in die Liste), dazu Liter je Tag und viele Diagramme. Ort: Tab
  „Wasserzähler“ (`zwasser`), Erklärung eingeklappt.
- Voraussetzung ist ein Sensor am Wasserzähler – den gibt es in Home Assistant noch nicht. Der Zähler ist mechanisch
  (nicht digital), Strom und WLAN sind dort vorhanden. Zur Wahl:
  - induktiver Näherungssensor mit ESP (ESPHome), wenn sich auf dem Zifferblatt ein Metallteil dreht – bevorzugt, weil er
    Beginn, Dauer und Durchfluss fast sofort liefert;
  - sonst ESP32-Kamera (AI-on-the-edge), etwa jede Minute ein Bild – für kurzes Duschen ungenauer.
  Foto des jetzigen Zählers gesehen am 27.12.2026: Wehrle MNK-OPV (Mehrstrahl-Nassläufer, Baujahr 2025, Q3 = 4), fünf
  Rollen (ganze m³) und vier rote Kunststoffzeiger ×0,1 bis ×0,0001; der letzte dreht sich einmal je Liter. Kein
  sichtbares Metallteil, der induktive Sensor scheidet also aus. Übrig: ESP32-Kamera (Empfehlung an den Nutzer; Rollen und Zeiger
  zusammen ergeben Zehntelliter, eine Ablesung etwa alle 2–3 Minuten) oder das Impulsmodul IMN-02 für MNK (10 Liter je
  Impuls, S0, ESP dazu nötig) – laut Wehrle nur für vorausgerüstete Zähler mit transparentem Fixierring und
  Abtastzeiger AMR, vorher klären. Noch nichts gekauft. Der Zähler wurde getauscht, ältere Fotos zeigen den alten.
- Einbindung: Wassersensor (m³ oder L, `total_increasing`) ins Energie-Dashboard; Quellen vom Typ `water` liest
  `koordinator` schon mit, `zaehler.py` hat dann gemessene Tage.
- Erkennung (Vorschlag): Pool = sehr große Menge, über Stunden gleichmäßig. Baden/Duschen = Menge und Dauer, dazu fällt
  gleichzeitig die Temperatur im Warmwasserspeicher (`sensor.wp_actual_temperature_water`), ohne dass die Wärmepumpe
  gerade Warmwasser macht (`binary_sensor.wp_is_heating_boiler`). Garten und Geräte nur teilweise. Falsch Erkanntes muss
  sich in der Liste ändern lassen.
- Geprüft am 25.12.2026: Nur aus der Speichertemperatur sind große Entnahmen klar zu sehen (über 10 K in rund einer halben
  Stunde), Bad und mehrere Duschen nacheinander aber nicht zu trennen, Liter und Kaltwasser gar nicht. Eine Liste „Viel
  Warmwasser“ daraus wäre vorab möglich; angeboten, nicht beauftragt.

## „Antworten“ im Baustein „Weitergeben“ (gemeinsamer Baustein, ab 1.19.0)

- Wunsch des Nutzers (20.12.2026): direkt unter Claudes Antwort antworten können, ohne woandershin zu springen.
- Unter der letzten beantworteten Rückfrage aus „Claude fragen“ steht „Antworten“ – das Feld öffnet sich genau dort
  (`fragenFormular(karte, k, auf)`), gesendet über `pebs_assistent.frage` mit `antwort_auf`; Claude sieht dabei Frage
  und Antwort davor. Erklärung zugeklappt in der Hilfe („Claude antworten (neu in 1.19)“). Abhaken durch Claude
  (`erledigen` → `<domain>.eintrag_erledigt`, peBs Assistent ab 1.68.0) gibt diese Karte ab 1.27.0 bei nicht
  abgeschlossenen Hinweisen mit (siehe „Claude hakt Hinweise ab“). Den Baustein in allen peBs-Karten gleich halten
  (Vorlage: eine aktuelle Karte, z. B. peBs Kontoauszüge).

## Claude hakt Hinweise ab (ab 1.27.0)

- Wunsch des Nutzers (20./27.12.2026): Rückfragen und Einträge in anderen Bereichen soll Claude selbst als erledigt
  markieren, nicht er. Dienst `eintrag_erledigt` (`koordinator.async_eintrag_erledigt`; ziel `hinweis:<id>`, auftrag,
  grund, antwort, rueckgaengig, ziele → ok, text, ziele), aufgerufen nur vom peBs Assistenten (`kern._eintrag_erledigen`,
  ab 1.68.0), wenn Claude eine Rückfrage aus „Claude fragen“ mit `erledigt: true` speichert.
- Baut auf den Zuständen von 1.26.0 auf (`hinweise.py` bleibt unverändert, gleiche Datei wie in peBs Kontoauszüge):
  abgehakt wird jeder nicht abgeschlossene Hinweis (`stand.zu` false, auch „zu prüfen“ oder „später“) mit
  {status erledigt, von „claude“, auftrag, notiz „Von Claude abgehakt – deine Antwort: …“ (eine Notiz davor vorne),
  frueher = die Antwort davor}. Zurück nur, solange status erledigt, von claude und auftrag passen – dann steht
  `frueher` wieder da (ohne: Antwort weg). Beides über `_antwort_ersetzen` (neu rechnen, an die Zentrale melden wie
  `async_beantworten`). Die Karte zeigt „erledigt · von Claude“ schon seit 1.26.0 (`s.von`).
- Karte: `_hinweisWg` gibt nicht abgeschlossenen Hinweisen `erledigen` mit; Hilfe im Satz `weitergeben(…)` unter „Wichtig
  zu wissen“ („Claude hakt mit ab (neu in 1.27)“). Test: `test_claude_hakt_hinweis_ab`.

## „Als Aufgabe angelegt“ auf jedem Gerät (Baustein „Weitergeben“, ab 1.6.0)

- Wunsch des Nutzers (8.12.2026): den Hinweis „Als Aufgabe angelegt: …“ auf jedem Gerät sehen, nicht nur auf dem, mit
  dem die Aufgabe angelegt wurde. Der Baustein gibt beim Anlegen `verweis` (= `PebsWeitergeben.schluessel`) und Frist
  bzw. Termin (`frist`, `geplant`, JJJJ-MM-TT) an peBs Familienaufgaben (ab 1.13.0); `verweiseLaden` holt
  `familienaufgaben.verweise` für alle Karten der Seite (höchstens einmal je Minute, sofort nach dem Anlegen) und
  ersetzt nur den Hinweis; `angelegt(k)`: Liste aus Familienaufgaben vor dem Speicher des Geräts, erledigt → „· erledigt“,
  gelöscht → kein Hinweis. Gleich in allen peBs-Karten mit diesem Baustein – beim Übernehmen in neue Karten mitnehmen.
  Beschreibung samt Abgleich für Karten mit älterem Baustein: CLAUDE.md im Repo peBs-ha-familienaufgaben.

## Gemeinde & Versorger in den Einstellungen (ab 1.29.0)

Bis 1.28.3 standen Grundversorgung, § 14a-Pauschale, Wassergebühren und Hebesatz des Wohnorts samt Versorgername fest
in `wissen.py` und `auslesen.py`. Weil das Repo öffentlich ist (keine Daten, die den Wohnort verraten), kommen sie seit
1.29.0 aus dem Options-Schritt `ort` („Gemeinde & Versorger“, im Menü nach „Haushalt & Grundstück“; bei der
Einrichtung nach „Haushalt“). Alle Felder sind freiwillig, leer = nicht bekannt.

- Schlüssel (`const.py`): `gemeinde`, `versorger`, `versorger_schreibweisen` (Komma/Zeile), `hebesatz` (vorher im
  Schritt Haushalt, Schlüssel unverändert), `grundversorgung_ap_ct` und `grundversorgung_gp_monat` (brutto),
  `modul1_netto_jahr`, `preisstand` (Text, gilt für Grundversorgung und § 14a), `wasser_tarif_ab` (Datum als Text,
  TT.MM.JJJJ oder JJJJ-MM-TT), `wasser_m3_netto`, `wasser_grund_monat_netto`, `schmutzwasser_m3`,
  `niederschlag_m2_jahr`.
- `koordinator._ort()` legt sie in `opt` ab (`gemeinde`, `versorger`, `grundversorgung` nur mit Arbeitspreis,
  `modul1_netto_jahr`, `preisstand`, `wasser_tarif` nur mit mindestens einem Betrag) und ruft beim Start
  `auslesen.ortsversorger(name, schreibweisen)` auf.
- `auslesen.ORTSVERSORGER`: geht den allgemeinen Lieferanten-Mustern vor; Leerzeichen und Bindestriche gelten gleich;
  ohne Schreibweisen zählt der Name selbst – sind welche eingetragen, zählt nur, was dort steht (beim Nutzer wurden
  die bisherigen Muster aus dem Code 1:1 als Schreibweisen eingetragen). Allgemein erkannt werden „Stadtwerke …“ und
  „Gemeindewerke …“.
  `quellen.paperless_liste` nimmt Paperless-Dokumente des örtlichen Versorgers über dieselben Muster mit.
  Das Belegdatum liest „Ort, den TT.MM.JJJJ“ für jeden Ort.
- Leer: kein Vergleich mit der Grundversorgung (`strom.vergleich.grundversorgung` = None), Hinweis zu § 14a ohne
  Betrag (mit Bitte, ihn einzutragen), Wassergebühren nur aus der letzten Abrechnung (`wasser.tarif.quelle` =
  „rechnung“, sonst None; ohne Trinkwasser, Abwasser und Grundgebühr keine Prognose, ohne Abwassergebühr keine
  Absetzung), Hebesatz aus dem neuesten Grundsteuerbescheid (sonst None: Rechner nur mit Fläche und Bodenrichtwert
  vorbelegt, Karte schreibt „Hebesatz unbekannt“).
- Texte: `wissen.grundsteuer_schritte(gemeinde, hebesatz)` und `wissen.tabellen_fuer_karte(hebesatz)`.
- Der Nutzer hat seine Werte am 28.12.2026 in Home Assistant eingetragen (nicht im Repo). Tests nutzen erfundene
  Werte (GWM Musterdorf, Hebesatz 380 %, Wassergebühren 2,62/3,80/2,15/0,27).
- Geprüft am 28.12.2026 mit 1.29.1 gegen die Antwort des Dienstes `daten` von 1.28.3: alle Beträge, Kennzahlen,
  Lieferanten, 102 Dokumente und 18 Hinweise gleich; anders nur der Preisstand in der eingetragenen Schreibweise,
  der Grundsteuertext ohne Jahreszahl, `wasser.tarif.quelle` = „einstellungen“ statt „satzung“ und die Quelle
  „hebesaetze“, die es nicht mehr gibt. Ohne Einstellungen nahm die Wasserprognose die Gebühren der letzten
  Abrechnung (2023, ältere Preise) – Rechnungen gehen den Einstellungen nur vor, wenn ihr Zeitraum bis zum oder nach
  dem Datum „gelten ab“ reicht.

## Tarif-Check (ab 1.30.0, Wunsch des Nutzers vom 28.12.2026)

Wunsch: jede Woche sagen, ob sich ein anderer Stromtarif lohnt – fest oder dynamisch –, mit Grund, ganzem Rechenweg
und allem, was berücksichtigt wird, verständlich aufbereitet. Umgesetzt als eigener Reiter `tarif` („Tarif-Check“,
nach „Strom“) dieser Integration, keine neue Integration (so gewählt vom Nutzer).

- Logik ohne HA: `tarifcheck.py` (`bewerten` → vertrag, fest, dynamisch, modul3, beruecksichtigt, kurz; `hinweise`;
  `berichte_aktualisieren`; `markt_pruefen`/`angebot_pruefen`/`rahmen_pruefen`; `einstellungen_pruefen`). Aufgerufen in
  `gesamt.berechnen` (in try/except: ein Fehler setzt nur `tarifcheck.fehler`), Ergebnis `tarifcheck` im Dienst `daten`.
  Tests: `tests/test_tarifcheck.py` (Rechnung von Hand nachgerechnet, fehlende Tage, Lesekopf-Ausfall, Auto, Terminmarkt,
  Stromsteuer 2027, Hinweise im Wechselfenster, Eingaben).
- Speicher `daten["tarifcheck"]` = {markt, einstellungen, berichte}. `markt` schreibt nur der Dienst
  `tarifcheck_eintragen` (Claude, nur Administratoren; ohne `angebote` bleiben die bisherigen und der Stand stehen;
  ab 1.30.1 sofort gespeichert und im Hintergrund neu gerechnet – das dauert auf dem Yellow 1–2 Minuten, der Aufruf über
  ha-mcp brach vorher mit „Bad Gateway“ ab und verlor die Liste der verworfenen Angebote; die Antwort hat kein `kurz`
  mehr, das Ergebnis danach mit `daten`, bereich tarifcheck, lesen),
  `einstellungen` der Dienst `tarifcheck_einstellen` (Karte: smart_meter ja/nein/unbekannt, schwelle_eur Standard 50,
  auto_kwh_h Standard 10). `koordinator._tarif_bericht`: ein Bericht je ISO-Kalenderwoche (neuester Stand gilt, höchstens 60).
- Örtliche Werte (Netzentgelt, Konzessionsabgabe, Messstelle je Jahr, Grundversorgung, Modul 3, Netzbetreiber) nur in
  `markt.rahmen` (in HA gespeichert), nie im Code. Bundesweit in `wissen.TARIF`: Umlagen je Jahr (2025–2027),
  Stromsteuer je Jahr (2027: 0,10 ct, 2028 wieder 2,05 nach heutigem Recht), Preisobergrenzen iMSys 50 € / mME 25 €,
  Muster-Tarif (günstigster dynamischer laut Verivox, solange nichts recherchiert ist). Neue Jahre dort ergänzen.
- Festpreis: Angebote fest/variabel; „geeignet“ = fest, keine Vorkasse, Höchstverbrauch nicht unter dem eigenen.
  Vergleichsbasis ist der eigene Vertrag mit dem Arbeitspreis ab 2027 (Stromsteuersenkung abgezogen, solange keine
  Preisstufe ab 2027 bekannt ist), Bonus des eigenen Vertrags zählt nicht. Status lohnt_jetzt (Wechselfenster offen,
  knapp, monatlich, verpasst) | lohnt_spaeter | lohnt_nicht | keine_angebote, Schwelle aus den Einstellungen.
- Wechselfenster: wechsel_ab = Vertragsende + 1 Tag, Fenster von 4 Monate davor bis 14 Tage vor dem letzten
  Kündigungstag; Zustände vor_fenster, im_fenster, knapp, verpasst, monatlich, unbekannt.
- Dynamisch: 365 Tage bis gestern aus `stunden_bezug` (bereinigt) und den Börsenpreisen; ganze Tage mit 0 kWh in der
  Heizzeit = Lesekopf-Ausfall; Tage ohne Stundenwerte: Jahresverbrauch − gemessen, gleich auf die Tage verteilt, mit
  dem mittleren Börsenpreis dieser Tage × Tagesprofil (f_tag). Fester Anteil je Jahr (Umlagen/Steuer des Jahres),
  Festpreis-Seite ab 2027 mit gesenktem Arbeitspreis. Smart-Meter-Mehrkosten (iMSys − jetzige Messstelle), solange
  smart_meter ≠ ja. Wallbox-Stundenwerte (`stunden_wallbox`, ab 1.30.0 in `_ha_daten` mitgeholt): Netzstrom fürs Auto
  je Nacht (18–7 Uhr) auf die billigsten Stunden verteilt; aufs Jahr hochgerechnet mit der Wallbox der letzten 12
  Monate (höchstens das Dreifache). Urteil (lohnt/knapp/lohnt_nicht) mit dem Wert „Auto in günstigen Stunden“, wenn es
  ihn gibt, und nur „lohnt“, wenn die letzten 4 Wochen und der Terminmarkt nicht dagegen sprechen.
- Hinweise (Bereich `tarif`, zählen in `HAUS_BEREICHE` und orange am Reiter): Wechsel lohnt jetzt; Kündigungsfrist in
  höchstens 42 Tagen (nur bei lohnt_jetzt oder ohne Angebote); dynamisch lohnt und ein Wechsel geht jetzt. Sonst
  nichts – der frühere Hinweis `strom_dynamisch` („Fester Tarif war günstiger …“) ist dafür entfallen.
- Sensor `sensor.pebs_strom_wasser_tarif_check` (Text, Attribute aus `kurz`). Karte: `_tab_tarif`, `_tarifZeitleiste`,
  Formular `data-form="tarifcheck"`, „Fest oder dynamisch?“ im Reiter Strom ist die Kurzfassung (Knopf zum Reiter,
  Weitergeben-Schlüssel `strom:dynamisch` bleibt). Erklärungen in `_hilfeTab.tarif` und „Wichtig zu wissen“.
- Wöchentliche Recherche: geplante Claude-Aufgabe „Stromtarif-Check“ (sonntags abends) liest `daten` mit
  `bereich: tarifcheck`, recherchiert Angebote für Postleitzahl und Verbrauch, örtliche Netzentgelte und Terminmarkt und
  ruft `tarifcheck_eintragen` auf. Preise nur als `plz_geprueft`, wenn sie für die Postleitzahl angezeigt wurden.
  Erste Recherche am 28.12.2026 eingetragen (Vergleichsportal für die Postleitzahl, 2.500 kWh, nichts für den eigenen
  Verbrauch geprüft).
- Ab 1.31.0 (Wunsch des Nutzers vom 28.12.2026): Ganz oben im Reiter `wechselOben` in `_tab_tarif` – groß in Blau
  (Farbe „strom“) „Wechsel erst ab TT.MM.JJJJ möglich“, darunter „Neuen Vertrag am besten zwischen … und …
  abschließen“ mit Tagen bis dahin; im Fenster „jetzt abschließen“, `knapp` orange, `verpasst` rot, `monatlich` und
  `unbekannt` mit dem Text aus `wechselfenster`; ist die Laufzeit geschätzt (`fenster.geschaetzt`), steht das darunter.
  CSS `.wechsel-oben`. Ändern sich die Zustände in `wechselfenster`, dort mitziehen.
- „Wirkt zu günstig“ (ab 1.31.0, Ja des Nutzers am 28.12.2026): `strom_anteil` = Jahreskosten ohne Bonus ÷ 1,19 −
  kWh × feste Bestandteile netto − Netz-Grundpreis − Messstelle, je kWh (über die Jahreskosten, damit kleine
  Grundpreise fair zählen), verglichen mit `rahmen.terminmarkt` (Grundlast) desselben Jahres (`_pruefung`, ohne
  Terminmarkt keine Prüfung). Unter `ZU_GUENSTIG_ANTEIL` (zwei Drittel; die günstigsten Neukundentarife lagen Ende 2026
  bei 65–80 %) → `zu_guenstig`, Warnung, und ohne `plz_geprueft` nicht `geeignet` (zählt nicht als bestes Angebot);
  mit `plz_geprueft` bleibt es geeignet, Warnung „Auffällig günstig“. Felder je Angebot `strom_anteil_ct`,
  `strom_anteil_quote`, `zu_guenstig`, `anteil_weg` (Rechenweg je Angebot); `fest.zu_guenstig` zählt nur Angebote, die
  allein deshalb nicht mitzählen; `fest.pruefung`. Karte: Chip `.chip.warn`, hell im Balkendiagramm, Punkt in „Was ich
  alles berücksichtige“. `angebot_name` (Python) bzw. `name` (Karte): Anbieter nicht doppelt, wenn der Tarifname mit ihm
  beginnt. Test: `test_festpreis_wirkt_zu_guenstig`.
- Rechenweg (ab 1.30.1): Der mittlere Börsenpreis „für deinen Verbrauch“ gilt nur für die gemessenen Stunden – mit den
  geschätzten Tagen steht der Jahresmittelwert daneben. Der Profilfaktor (gewichteter ÷ einfacher Börsenpreis der
  gemessenen Stunden) nennt seinen Zeitraum; im Winter 2026 waren die Börsenpreise sehr hoch, der Faktor kann in
  ruhigeren Jahren kleiner sein.

## Veröffentlichung: Lizenz, Haftungsausschluss, keine echten Daten

Das Repo ist öffentlich. Seit 6.12.2026 gilt (so für alle peBs-Repos festgelegt):

- Lizenz MIT (Datei `LICENSE`). Die README endet mit dem Abschnitt „Haftungsausschluss“ (privates Hobbyprojekt,
  kostenlos und ohne Gewähr, Nutzung auf eigene Gefahr, darunter eine englische Zeile) – beim Überarbeiten der
  README stehen lassen.
- Tests, Beispiele und Kommentare nur mit erfundenen Namen und Orten (z. B. „Musterstadt“): keine echten Namen,
  Adressen, Koordinaten, Kennzeichen, Vertrags- oder Versichertennummern, Zugangsdaten oder Messwerte.

## Auswahllisten von A bis Z (gemeinsamer Baustein, ab 2.1.0)

- Regel für alle peBs-Karten (Wunsch des Nutzers vom 30.12.2026): alle Pull-Down-Felder alphabetisch von A bis Z – deutsch
  sortiert, Groß/klein egal, Umlaute beim Grundbuchstaben, Zahlen nach ihrem Wert.
- Baustein `PebsAz` (steht vor „✕ zum Leeren“, in allen peBs-Karten gleich – Änderungen überall mitziehen), eingebunden mit
  `PebsAz.anbinden(…)` direkt nach `PebsLeeren.anbinden(…)`. Er sortiert nach jedem Zeichnen jede `<datalist>` und jedes
  `<select>` mit dem Attribut `data-pebs-az`; die Auswahl bleibt erhalten. Oben bleiben Einträge mit leerem Wert („alle“,
  „automatisch“, „bitte wählen“), unten Einträge zum Neuanlegen (Wert beginnt mit „+“ oder „__“, oder ist „-“).
- Kein `data-pebs-az` bekommen Listen mit eigener Reihenfolge: Zeiträume, Jahre, Sortierung, Zustand, Einheiten, Stufen,
  Ja/Nein. Eine `<datalist>` mit eigener Reihenfolge bekommt `data-pebs-az="aus"`.
- Hier gekennzeichnet – `pebs-strom-wasser-karte.js`: nur die Vorschlagslisten (`<datalist>`).
- Neue Auswahllisten mit Namen (Personen, Kategorien, Konten, Gruppen …) immer mit `data-pebs-az` anlegen. Vorbild für
  Sortieren schon beim Erzeugen: peBs Geräteverwaltung (`az`, `azPaare`). Erklärt zugeklappt in der Hilfe der Karte
  („Auswahllisten von A bis Z“).

## Fragezeichen und Zahnrad (ab 2.2.0, gemeinsamer Baustein `PebsLeiste`)

- Regel des Nutzers für alle peBs-Karten (30.12.2026, Muster: peBs FRITZ!Box-Infos 1.14.0): Erklärungen stehen nur hinter
  einem Fragezeichen, Einstellungen nur hinter einem Zahnrad – beide rechts außen in einer schmalen Zeile über der Karte.
  Der Bereich geht direkt darunter auf: Erklärungen grün umrandet, Einstellungen blau (`#1976d2`), Kopf- und Fußzeile in
  der Rahmenfarbe, beide schließen auf ganzer Breite; Abschnitte als Balken.
- Bausteine `PebsKlappen` und `PebsLeiste` (unverändert aus peBs Familienaufgaben 1.25.0, Stand wie peBs-ha-youtube
  1.26.5) stehen nach „Auswahllisten von A bis Z“. `PebsKlappen.anbinden(shadowRoot)` im Konstruktor – gilt für jedes
  `<details>`; keine eigene `summary::after`-Gestaltung, kein eigener Pfeil in `_hilfe`.
- Beide Karten (Haus, Erbe & Vorsorge): `_render()` ruft nach `shadowRoot.innerHTML = …` `_plZeichnen()`: `hilfe` =
  [„Zum Reiter „…““ (Vorsorge: „Zu dieser Karte“), `_hilfeTab(tab)`], [„Allgemein“, `_hilfeAllgemein()`], `neu` =
  `_render`. `pebsEinstellungenPlatz()` = `PebsLeiste.platz(this)`, `pebsVersion`. Beim Drucken ist `#pl` ausgeblendet.
- Einstellungen (nur Haus-Karte, nur mit `daten.tarifcheck` ohne Fehler): `_tarifEinstHtml()` – das Formular
  `data-form="tarifcheck"` (Smart Meter, „lohnt sich“ ab, Ladeleistung des Autos) stand bis 2.1.0 unten im Reiter
  „Tarif-Check“. Es wird wie alle Formulare in `_verdrahten` gebunden (deshalb `_plZeichnen` davor und ohne `schonen` –
  der Bereich wird bei jedem `_render` neu gesetzt, wie der Rest der Karte). Im Reiter steht dafür der Knopf
  „Einstellungen öffnen“ (Aktion `einst-auf`). `einstHilfe` erklärt den Bereich. Neue Einstellungen der Karte dort
  ergänzen; Erbe & Vorsorge hat keine eigenen.
- Im Reiter geblieben: Formulare zum Eintragen von Daten (Zählerstand, Abrechnung, Tarif, Grundsteuer …) – das sind
  keine Einstellungen.
- Geprüft am 31.12.2026 im Test-Browser (echtes Chrome, erfundene Daten aus `tests/test_gesamt.py`): alle 10 Reiter mit
  Erklärungen, Erbe & Vorsorge, Einstellungen öffnen, Speichern ruft `tarifcheck_einstellen`, Auf- und Zuklappen
  übersteht das Neuzeichnen; im echten Home Assistant vom Nutzer noch nicht angesehen.

## Entscheiden im peBs Assistenten (ab 2.3.0)

- Wunsch des Nutzers (31.12.2026/1.1.2027): Alle Fragen und Entscheidungen stehen nur noch im Persönlichen
  Assistenten (peBs Assistent ab 1.114.0, „Zu entscheiden“). Aus dieser Integration: die Hinweise („Das Wichtigste
  jetzt“ und die Hinweise je Reiter) und die Vorsorge-Checkliste in „Erbe & Vorsorge“.
- Logik: `assistent.py` (ohne Home Assistant, Test `tests/test_assistent.py`) – `gruppen()` baut die Gruppen
  `hinweise` und `vorsorge`, `hinweis_antwort()`/`vorsorge_antwort()` übersetzen die Aktion. Dienste
  `assistent_offen` und `assistent_entscheiden` (`__init__.py`, `Uebersicht.assistent_offen` /
  `async_assistent_entscheiden`); gespeichert wird über dieselben Wege wie bisher (`async_beantworten`,
  `async_checkliste`) – Verbund, Sensoren und „Rückgängig“ bleiben damit gleich.
- Karte: `_imBerater()` (Assistent da und Dienst vorhanden) → `_hinweis` zeichnet nur noch Kopf, Zahlen, Stand und
  den Knopf „Im Berater entscheiden“ (`_beraterKnopf`, `_zumBerater` mit `eintrag: <Kennung>` = Sprung direkt zum
  Eintrag); die Vorsorge-Punkte ebenso. Ohne Assistent bleibt die alte Bedienung (Kreis, Auswahl, Notiz).
- Aktionen eines Hinweises im Assistenten: Erledigt, Nichts zu tun, „Anders beantworten …“ (Formular: Zustand, Tag
  für „später“, Notiz); abgeschlossene stehen dort unter den verworfenen mit „Wieder öffnen“.
- In der Karte erklärt unter „Wichtig zu wissen“. Für andere peBs-Integrationen mit `hinweise.py` den Teil
  `hinweis_eintrag`/`hinweis_antwort` von hier nehmen.
- Ab 2.3.1 – jedes Thema nur einmal (Regel des Nutzers vom 1.1.2027, „klar, immer“): `assistent.vorsorge_doppelt`
  nimmt Hinweise `vorsorge_<Punkt>` aus der Gruppe `hinweise`, solange der Punkt in der Checkliste offen ist; die
  Karte springt von so einem Hinweis zum Punkt (Gruppe `vorsorge`). Gilt für alle peBs-Karten: Was an zwei Stellen
  dasselbe meint, steht im Assistenten einmal, und eine Antwort erledigt beides.

## Zustand als helles Feld mit Liste (ab 2.4.0, gemeinsamer Baustein `PebsAuswahl`)

- Wunsch des Nutzers (1.1.2027): Auswahlfelder sollen überall aussehen wie „Gerätekategorie“ in peBs Geräteverwaltung –
  helles Feld mit Wert und Pfeil, darunter klappt die Liste auf. Vorlage war „Stand“ in peBs Hausanalyse Live 1.31.0; nach
  seiner Freigabe am 1.1.2027 in allen Karten mit Zustands-Auswahl in einem Rutsch eingebaut (Krankenkassenleistungen,
  Kontoauszüge, Strom & Wasser, Versicherungen, Google Play, Update-Überwachung, Logs-Auswertung, Assistent).
- `PebsAuswahl` steht vor „✕ zum Leeren“ und ist in allen diesen Karten gleich – Änderungen überall mitziehen. Eingebunden
  mit `PebsAuswahl.anbinden(this.shadowRoot, "select.st-wahl")` direkt nach `PebsLeeren.anbinden(…)`.
- Das `<select class="st-wahl">` bleibt im HTML der Karte und in den Tests, wie es ist: Der Baustein blendet es aus
  (`pebs-aw-quelle`), stellt dahinter `button.pebs-aw-knopf` und beim Antippen `.pebs-aw-box` (ab 9 Einträgen mit
  Suchfeld, Gruppen aus `<optgroup>`), setzt beim Antippen einer Zeile den Wert und löst `change` aus. Nach dem
  Neuzeichnen der Karte öffnet er eine offene Liste wieder (Schlüssel aus den `data-…`-Attributen des Felds).
- Weitere Auswahlfelder der Karte bekommen den Baustein über die Auswahl im zweiten Argument von `anbinden` – bisher
  bewusst nur der Zustand; die übrigen Felder (Zeitraum, Sortierung, Filter …) sind normale Auswahlfelder geblieben.
- Hilfe: „Wichtig zu wissen“ (Punkt „Zustand als helles Feld mit Liste“). Geprüft am 1.1.2027 nur der Baustein allein im
  Test-Browser (Handybreite), nicht diese Karte im Bild.

## `PebsAuswahl` Fassung 2 (ab 2.4.1)

- Nur der gemeinsame Baustein ist ersetzt (gleich in allen Karten damit): kann jetzt auch `<input list>` und „neu
  anlegen“ (`data-pebs-aw-neu`), gebraucht in Geräteverwaltung und Medikamente. Hier ändert sich nichts Sichtbares.
- Entscheidung des Nutzers (1.1.2027): In dieser Karte bleibt es beim Zustand – die übrigen Auswahlfelder nicht umbauen.

## „Stimmt nicht“ und eigene Antworten (ab 2.5.0)

- Wunsch des Nutzers (1.1.2027): „stimmt nicht“ und eigene Antworten nicht nur in der Hausanalyse, sondern in jeder
  Karte mit „Stand“/„Zustand“. In einem Rutsch eingebaut in Krankenkassenleistungen, Kontoauszüge, Strom & Wasser,
  Versicherungen, Google Play, Update-Überwachung und Logs-Auswertung (Vorlage: peBs Hausanalyse Live 1.28.0).
- `hinweise.py` (Block gleich in allen diesen Integrationen – Änderungen überall mitziehen): Zustand `falsch`
  („stimmt nicht“, Alias `stimmt_nicht`; Abschluss ohne Tun; Verbund: ignoriert). Eigene Antwort = Dienst-Wert
  `eigen:<Text>` (höchstens 60 Zeichen): `deuten` (Muster `DEUTUNG`, Reihenfolge zählt) → Zustand, sonst „zu klären“;
  „später“ ohne Tag = 30 Tage. Der Text steht als `eigen` an der Antwort und im Stand (`stand()`).
- Dienstschema: Der Zustand nimmt zusätzlich `eigen:…` (`vol.Match`). Mit Assistent: `assistent.py` – `FORM_ZUSTAND`
  mit `falsch`, Feld `eigene_antwort` (geht vor dem Zustand).
- Karte: `AUFGABE_STATUS` mit „stimmt nicht“; `select.st-wahl` trägt `data-pebs-aw-neu` (Neues über das Suchfeld von
  `PebsAuswahl`), `_hStatusWahl` schickt dann `eigen:<Text>`; `statusWahl(st, spaeter, eigen)` zeigt die Gruppe „eigene
  Antworten“ aus `EIGENE_ANTWORTEN` (gesammelt aus den Hinweisen, die eine tragen – keine eigene Liste im Speicher).
- Seit 2.6.0 wird daraus gelernt und nach Unklarem gefragt (nächster Abschnitt) – bis dahin bewusst nicht.
- Test: `tests/test_stimmt_nicht.py`. Karte nur mit `node --check` geprüft, nicht im Bild.

## Aus Antworten lernen, nach unklaren fragen (ab 2.6.0)

- Wunsch des Nutzers (1.1.2027): Die Karten sollen immer aus seinen Antworten lernen, und bei unklaren eigenen Antworten
  soll der Persönliche Assistent nachfragen – in allen eigenen Integrationen mit „Stand“/„Zustand“.
- `lernen.py` (gleich in Krankenkassenleistungen, Kontoauszüge, Strom & Wasser, Versicherungen, Google Play,
  Update-Überwachung, Logs-Auswertung, Assistent – Änderungen überall mitziehen; Vorlage Hausanalyse 1.28.0/1.30.0):
  Speicher `daten["lernen"]` = `wissen` (Antworten von Hand mit „stimmt nicht“, Notiz oder eigenem Text, höchstens 300) und
  `eigene` (Bedeutungen). Dieselbe Sache = Kennung ohne Datum (`spur`) oder gleicher Titel ohne Zahlen (`titel_spur`, nur zum
  Anzeigen). Ab zweimal „stimmt nicht“ zur selben Kennung: mittlere Stufe → Info, wichtige nie. Wird eine Antwort ersetzt
  oder zurückgenommen, fällt ihr Eintrag weg (`@lernend`).
- Unklar (`hinweise.deuten` leer) → Gruppe `antworten` in `assistent_offen` („Was bedeutet deine Antwort …?“, nur wenn es
  etwas zu fragen gibt); die Wahl gilt für alle gleichen Antworten, steht in `hinweise.GELERNT` und geht als Ereignis
  `pebs_antwort_bedeutung` an die anderen peBs-Integrationen – jede Frage nur einmal.
- Hier: `async_aktualisieren` → `lernen.anwenden`; `async_beantworten` trägt `@lernend`. Zurückgestuft wird `schwere`
  mittel → info.
- Karte: `wissenHtml` (blauer Kasten `.pebs-wissen`, Feld `wissen.satz`). Erklärt unter „Wichtig zu wissen“ („Lernt aus deinen
  Antworten“) samt Aufbewahrung. Neue Integrationen mit Hinweisen: `lernen.py` ebenso einbauen.
- Test: `tests/test_lernen.py`.

## Jede Frage bringt ihre Belege mit (ab 2.7.0)

- Regel des Nutzers vom 2.1.2027 für alle peBs-Integrationen: Was er entscheiden soll, muss er dort ansehen können, wo er
  entscheidet – Dokumente, Buchungen, Messwerte, Quellen. Kein „ansehen in der Karte“, kein bloßer Dateiname; und erst
  selbst nachsehen, dann fragen. Neue Fragen ohne Belege nicht ausliefern (Prüfung: `pebs_assistent.fragen_pruefen`).
- `assistent.belege`: Dokumente (`dokumente_zu`: Lieferant bzw. `ARTEN` je Bereich; Drive über `datei.DateiAnsicht`),
  `tabelle` mit dem Stromvertrag, Buchungen (`konto_abfrage` → `pebs_kontoauszuege.buchungen`, `koordinator.assistent_offen`
  ist seitdem async) und `quellen`. Beim Bonus steht oben, ob im Konto schon ein Eingang da ist. Fehlende Dokumente und die
  Vorsorge-Checkliste haben „Dokument hochladen“.

### „Was bedeutet deine Antwort …?“ zeigt die Hinweise dazu (ab 2.7.1)

- `lernen.py` (gleich in allen Integrationen damit): Die Frage bringt unter `details` die Hinweise mit, bei denen so geantwortet
  wurde – Titel, Tag, Text, Notiz (Regel vom 2.1.2027: Jede Frage bringt alles zum Beantworten mit).

- Ab 2.7.1: Auch die Vorsorge-Checkliste bringt alles mit (`assistent.vorsorge_belege`: Suchwörter und Zahl der durchsuchten
  Dokumente aus `vorsorge.checkliste`, vorhandene Vorsorge-Dokumente, bei „konten“ die Konten). Test:
  `test_checkliste_zeigt_was_gesucht_wurde`.

## Groß ansehen und drucken (ab 2.8.0, gemeinsame Ansicht im peBs Assistenten)

- Wunsch des Nutzers vom 2.1.2027: „Drucken“ und Zoomen mit zwei Fingern überall, wo ein Dokument, ein Foto „oder sonst
  irgendwas“ angezeigt oder geöffnet wird. Die Ansicht liegt einmal im peBs Assistenten (ab 1.122.0,
  `frontend/pebs-ansehen.js`; Abschnitt „Gemeinsame Ansicht“ in dessen CLAUDE.md, Angaben in dessen README).
- Hier nur das Merkmal `data-pebs-ansehen` (Helfer `pebsAnsehen`, `pebsAnsehenDa`, `pebsPaperless` – gleich in allen
  peBs-Karten): Den Tipp fängt der Assistent am `document` ab, die Karte sieht ihn nicht. Ohne Assistenten bleibt alles wie
  vorher. Stellen: alle Links auf Dokumente (`_doks`, Beispiele eines Hinweises, Abrechnungen, Ablesungen, „Gefundene Unterlagen“).
- Neue Stellen, die eine Datei zeigen oder öffnen, ebenso bauen – nicht mit `window.open` auf eine Datei. Ausdrückliche
  Knöpfe „In Paperless“ und „Öffnen“ bleiben.
- Liste drucken ab 2.9.0 (Wunsch des Nutzers vom 2.1.2027; vorher `window.open` + `print()`, ging in der App nicht): `_drucken()` baut
  `html` (Überschriften, Absätze, `ul`, Tabellen mit `<thead>` – ohne eigenes CSS) und gibt es an `pebsListe` →
  `window.pebsAssistent.liste(hass, { titel, html, quer })` (Assistent ab 1.124.0). Die Ansicht setzt daraus Seiten (Kopf der Tabelle
  und „Seite x von y“ auf jeder) und öffnet gleich die Druckangaben. Ohne den Assistenten bleibt das Browserfenster.

## Aufklappen statt Springen, Doppelpfeil an jeder Zeile (ab 2.10.0)

- Regeln des Nutzers (2.1.2027) für alle peBs-Karten: (1) „So wenig wie möglich rumspringen“ – was er antippt, öffnet sich
  genau dort als aufklappender Bereich; springen darf nur der Weg in den Persönlichen Berater. (2) Jede aufklappbare Zeile
  hat rechts einen Doppelpfeil (kein einfacher Pfeil links – der sieht aus wie ein Haken), reagiert auf ganzer Breite und
  hat unten eine Zeile „Zuklappen“, ebenfalls auf ganzer Breite.
- Baustein `PebsKlappen` (Stand 02.01.2027, gleich in allen Karten) kann das auch für Bereiche mit eigenem Verfahren:
  `${PebsKlappen.kopf(offen)}` in die Zeile oben (`kopf(offen, true)` mit dem Wort „aufklappen“, `kopf(offen, false, true)`,
  wenn der Inhalt in derselben Zeile steckt), `${PebsKlappen.fuss('data-aktion="…"')}` ans Ende mit denselben data-Angaben,
  `${PebsKlappen.kopfKlein(offen)}` an kleine Knöpfe. Keine eigenen `mdi:chevron-up/down` mehr in solche Zeilen.
- Baustein `PebsEinblenden` („An Ort und Stelle aufklappen“, gleich in allen Karten): `PebsEinblenden.fuer(this)` mit `.aktionen` (wer
  bekommt den Doppelpfeil) und `.orte`; beim Antippen `.umschalten(el, () => html)`, nach jedem Zeichnen und vor dem Anbinden der
  Klicks `.zeichnen()`, beim Wechsel des Reiters `.leeren()`.
- Aktion `zu-tab`: Der Inhalt des Ziel-Reiters wird an Ort und Stelle eingeblendet.

## Volle Breite

Regel des Nutzers (30.12.2026) für alle peBs-Karten: Die Karte nutzt immer die ganze Breite, passend zum Gerät. Keine feste
Höchstbreite (`max-width` in Pixeln) und kein `margin: 0 auto` am äußeren Rahmen (`:host`, `ha-card`, äußerster Behälter); begrenzt
werden dürfen nur Teile im Inneren. Steht eine Karte allein auf einer Ansicht, gehört sie in eine Ansicht vom Typ `panel`.
In der Karte hinter dem Fragezeichen erklärt („Volle Breite“).

## Keine Zeile still weglassen (ab 2.11.0)

- Grundregel des Nutzers (2.1.2027) für jedes Einlesen in jeder peBs-Integration: nie eine nicht lesbare Zeile weglassen, ohne es zu
  sagen. `finanzguru.py` ist wieder dieselbe Datei wie in peBs Kontoauszüge (Stand 1.65.0); `lesen` liefert `nicht_uebernommen`.
- `_finanzguru_lesen` gibt die Anzahl als `nicht_lesbar` weiter (Status der Quelle, Karte orange beim Export). Gefragt wird nur in
  peBs Kontoauszüge (Gruppe `import_zeilen` im Berater); eine dort ergänzte Buchung kennt diese Integration nicht.

## Rückweg aus dem peBs Assistenten (Erklärung ab 2.11.1)

- Regel des Nutzers vom 2.1.2027 für alle peBs-Karten: Ein Sprung in den Berater endet genau beim Eintrag, „Zurück zu …“ und die
  Zurück-Geste führen wieder an dieselbe Stelle hier – ist der Eintrag dort erledigt, zum nächsten.
- Das macht allein `pebs-rueckweg.js` im Repo peBs-ha-assistent (ab 1.126.0, Abschnitt „Sprung direkt zum Eintrag“ in dessen
  CLAUDE.md); hier ist dafür kein Code nötig. Voraussetzung: Der Knopf trägt die Kennung in einem `data-`Merkmal, und dieselbe geht
  als `eintrag` an `oeffnen`. Neue Felder für Reiter oder Filter dort in `FELDER` aufnehmen oder in `pebsZustand()` nennen.
- Erklärt hinter dem Fragezeichen („Sprung in den Berater – und genau dorthin zurück“); `werkzeuge/karten_pruefen.py` prüft das.

## Kasten „Für dich“ (ab 2.12.0, gemeinsamer Baustein `PebsFuerDich`)

- Wunsch des Nutzers (2.1.2027, Anlass: „Lücken im Export“ in peBs Kontoauszüge – „welchen Zweck hat das, was soll ich tun?“):
  Jeder Abschnitt, der nur etwas auflistet, sagt zuerst in einem Satz, was er zeigt, und dann im Kasten „Für dich“, was das
  heißt: `nichts` (grün, nichts zu tun), `kann` (blau, freiwillig), `frage` (orange, wartet auf eine Antwort – immer mit dem
  Weg dorthin). Neue Listen nicht ohne diesen Kasten ausliefern.
- `PebsFuerDich.html(art, text)`; eingebunden mit `PebsFuerDich.anbinden(this.shadowRoot)` nach `PebsLeeren.anbinden(…)`. Der
  Baustein steht vor „✕ zum Leeren“ und ist in allen Karten damit gleich – Änderungen überall mitziehen (peBs Kontoauszüge
  hat seit 1.62.0 dafür die eigene Methode `_fuerDich`).
- Hier: „Abschlag-Check“ (`_fuerDichAbschlag`: grün, wenn er passt; orange mit Sprung, solange der Hinweis `strom_abschlag_…` offen ist; sonst blau); „Laut Konto“, „Abbuchungen rund ums Haus“, „Gefundene Unterlagen“ (grün), „Erstattungen laut Konto“ (blau: eigener Anteil); Wasser „Kosten laut Konto“ (`_fuerDichWasser`: blau, wenn Jahre ohne Abrechnung fehlen).
- `frage` nur, wenn es wirklich einen offenen Eintrag gibt – sonst entsteht eine Aufforderung ohne Ziel. Der Kasten zählt in
  keiner orangen Zahl mit.

## Reiterleiste halten (ab 2.12.1, gemeinsamer Baustein `PebsReiter`)

- Anlass (2.1.2027, zuerst in peBs Kontoauszüge 1.69.1 aufgefallen): Passt die Reiterleiste `.tabs` nicht ins Bild, sprang sie bei jedem
  Neuzeichnen an den Anfang zurück, der angetippte Reiter war nicht mehr zu sehen.
- `PebsReiter` steht vor „✕ zum Leeren“ und ist in allen Karten damit gleich – Änderungen überall mitziehen. Eingebunden mit
  `PebsReiter.anbinden(this.shadowRoot)` nach `PebsLeeren.anbinden(…)`. Er merkt sich, wie weit die Leiste gerollt ist, setzt das vor dem
  nächsten Bild wieder ein und rollt nach einem Reiterwechsel nur so weit, dass der gewählte ganz zu sehen ist. Die alte eigene Lösung in `_render` ist entfallen: Sie griff nie, weil `ha-card` beim Zeichnen noch keine Breite hat.
- Der gewählte Reiter muss `an`, `aktiv` oder `aria-selected="true"` tragen. Karten, deren Leiste beim Neuzeichnen dasselbe Element bleibt
  (BVB, FRITZ!Box, Kaufwünsche), brauchen ihn nicht. Kontoauszüge hat dafür `_reiterHalten`.
- Geprüft am 2.1.2027 im Test-Browser (echtes Chrome, leere Inhalte, 360, 390 und 820 px breit), nicht auf einem echten Gerät.

## Große Dateien aus Synology Drive (ab 2.12.2)

- Regel des Nutzers vom 2.1.2027 für alle peBs-Integrationen: Eine zu große Datei wird verkleinert bzw. trotzdem gelesen, nie still
  übergangen. Bis 2.12.1 nahm `quellen.webdav_liste` PDFs über 15 MB nicht in die Liste – das war die Grenze von Home Assistant fürs
  Hochladen und gilt beim Lesen nicht. Jetzt `DRIVE_MAX_GROESSE` 150 MB, Größeres kommt über `gross` in die Meldungen.
- Verkleinern macht nur der peBs Assistent (`zu_gross.auf_groesse`, CLAUDE.md dort: „Zu große Dateien ab 1.129.0“).
