# Hinweise für Claude

## Versionsnummern und Releases

- Jede Änderung an `custom_components/` bekommt eine neue Versionsnummer `x.y.z`: Fehlerbehebung → z, neue Funktion → y, große Umstellung → x.
- Die Nummer steht an diesen Stellen und muss überall gleich sein (der Test `tests/test_paket.py` prüft das):
  - `custom_components/pebs_strom_wasser/manifest.json` („version“)
  - `custom_components/pebs_strom_wasser/const.py` (`VERSION`)
  - `custom_components/pebs_strom_wasser/frontend/pebs-strom-wasser-karte.js` (`VERSION`)
- Nach dem Push auf `main` legt die Action „Release“ (`.github/workflows/release.yml`) Tag und GitHub-Release mit dieser Nummer an (ohne „v“, z. B. `1.0.0`). Die Commit-Texte seit dem letzten Release werden zu den Release-Notes, die Home Assistant im Update-Dialog zeigt – deshalb als Betreff „x.y.z: Was ist neu“ und darunter kurz auf Deutsch, was sich ändert.
- Ohne neue Nummer gibt es kein Release, und der Marketplace in Home Assistant bietet kein Update an; die Action schlägt dann fehl. Tags und Releases nicht von Hand anlegen oder verschieben.
- In Home Assistant installieren: warten, bis GitHub das Release zeigt (`git ls-remote --tags origin`), dann im Marketplace `update_information` und `download` für dieses Repo, danach Home Assistant neu starten.

## Datenschutz

- Das Repo ist öffentlich: keine echten Vertrags-, Kunden- oder Zählernummern, Beträge, Verbräuche, Namen, Adressen oder Dokumenttexte in Code, Tests oder Commits. Tests nutzen erfundene Beispiele (Musterstadt, Musterdorf).
- Öffentliche Tarife und Sätze (Grundversorgung, Wassergebühren, Hebesatz, Steuerwerte) gehören mit Quelle und Stand in `wissen.py`.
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

## Aufbau

- Reine Logik ohne Home Assistant (testbar mit `python -m pytest tests`): `auslesen.py` (Dokumenttext → Fakten), `strom.py` (Abrechnungen, Zählerstände, Verträge, Kosten, Prognose, Abschlag, Schlussrechnung), `energie.py` (PV, Wärmepumpe, Wallbox, Einspeisung, Gas), `wasser.py`, `abgaben.py` (Grundsteuer, Abfall, Rundfunk, Hauskosten), `vorsorge.py` (Checkliste, Erbfolge, Erbschaftsteuer), `ordnung.py` (Paperless-Befunde), `markt.py` (Börsenpreise, fest gegen dynamisch), `auswertung.py` (Hinweise, Fristen, Kennzahlen), `gesamt.py` (alles zusammen), `wissen.py` (Richtwerte, Tarife, Steuerwerte und Quellen mit Stand), `hilfen.py`.
- Home-Assistant-Teil: `koordinator.py` (Abläufe, Speicher, Statistik, Dienste), `quellen.py` (Paperless, WebDAV, IMAP, Energy-Charts), `config_flow.py`, `sensor.py`, `button.py`, `calendar.py`, `diagnostics.py`, Karten in `frontend/` – eine Datei, drei Karten (ab 1.11.0):
  `pebs-strom-wasser-karte` (nur rund ums Haus), `pebs-vorsorge-karte` (Erbe & Vorsorge) und
  `pebs-paperless-ordnung-karte` (Paperless-Ordnung). Hinweise der Bereiche `vorsorge` und `ordnung` gehören nicht in
  die Haus-Karte und zählen nicht bei `hinweise_offen`/`sparpotenzial` (`auswertung.HAUS_BEREICHE`).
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
- Die Karte bekommt das Ergebnis von `gesamt.berechnen` über den Dienst `daten`; neue Felder dort ergänzen und in der Karte mit `leer()`/`–` absichern.
- Paperless-Übersicht (`koordinator._inventar`): nach Zeitplan höchstens alle 20 Stunden, beim Aktualisieren von Hand
  (Dienst `aktualisieren`, Knopf, Karte – `async_aktualisieren(..., uebersicht_neu=True)`, ab 1.14.0) immer, ebenso
  nach dem Zusammenführen. So verschwinden Befunde, die in Paperless erledigt sind, gleich aus der Karte.
- `daten` mit `bereich` (ab 1.13.0) liefert nur diesen Teil des Ergebnisses (z. B. `ordnung`) – für Claude im Chat.
  Befunde der Paperless-Ordnung haben neben `beispiele` (8) alle Dokumente in `dokumente` (bis
  `ordnung.DOKUMENTE_MAX`); die Karte zeigt 8 und klappt den Rest auf (`_befundDoks`). Titel, Korrespondent und Typ
  einzelner Dokumente ändert diese Integration nicht (außer beim Zusammenführen oben): Das macht Claude im Chat über
  peBs Assistent (`paperless_liste`, `paperless_aendern`, ab 1.34.0 `paperless_titel` – nur Administratoren).
- Aufräumen lassen ab 1.15.0: `ordnung.AKTIONEN` gibt Befunden ein Feld `aktion` (was, knopf); die Karte startet damit
  `pebs_assistent.paperless_auftrag` (aktion neu, `dokumente` bzw. bei Doppeln `gruppen` aus `ordnung.doppel_gruppen`,
  Schlüssel `pl-<Befund>`, Herkunft „peBs Strom & Wasser“) und liest Stand, Antwort, `paperless_plan` (Vorschläge,
  so_lassen) und `paperless_ergebnis` über den Websocket `pebs_assistent/fragen`. Übernehmen, Verwerfen, Rückgängig
  über denselben Dienst, Abbrechen/Entfernen über `pebs_assistent.auftrag`. Ereignis
  `pebs_assistent_paperless_geaendert` → `koordinator._paperless_geaendert` (20 s sammeln) → `async_ordnung_pruefen`.
  Ändern sich Dienst, Felder oder Ergebnis dort, hier mitziehen (Assistent: `aufraeumen.py`, `paperless_regeln.py`).
  „So lassen“ (`ordnung_ausnahmen` je Befund) und „Behalten“ (`ordnung_behalten`) gehen in `ordnung.analysieren`
  ein; Tags/Typen, die ein aktiver Workflow vergibt oder die für einen offenen Vorschlag angelegt sind
  (`ordnung._vorbereitet`), zählen nicht als unbenutzt.
- Von Hand zuordnen ab 1.16.0 (nur Karte, `PL_HAND` – für Befunde mit `aktion.was` korrespondent, ab 1.17.0 auch
  dokumenttyp; Texte aus `PL_HAND` wort/akk/dem/mehrzahl): Knopf
  „Von Hand zuordnen“ neben „Claude: …“ klappt `_plHandPanel` auf (Häkchen je Dokument aus `dokumente`, „Alle
  markieren“ = alle angezeigten, Filter nach Titel; „Claude: so lassen“ aus `paperless_plan.so_lassen`). Namen aller
  Korrespondenten bzw. Dokumenttypen: `pebs_assistent.paperless_liste` mit `namen: true` (`_plNamenLaden`, 10 Minuten
  gemerkt).
  „Zuordnen“ ruft `pebs_assistent.paperless_auftrag` mit `aktion: zuordnen`, `was`, `dokumente`, `korrespondent` bzw.
  `dokumenttyp` (`PL_HAND[…].feld`; „#Kennung“ aus der Liste oder Name), `anlegen`, herkunft/schluessel `pl-<Befund>` wie bei Claude (ab Assistent
  1.44.0; die Karte prüft die Option `zuordnen` in den Dienstfeldern). Das Ergebnis kommt als Auftrag mit `hand: true`
  über `pebs_assistent/fragen` (Rückgängig wie bei Claude), danach `paperless_pruefen`. Zustand je Befund in
  `this._plHand` (offen, wahl, filter, suche, wert, fertig); Häkchen, Tippen und Treffer ändern nur ihren Teil
  (`_plHandAuffrischen`), während des Tippens in diesen Feldern wartet `_render` bis zum Verlassen (`_plHandTippt`).
  Ändern sich Dienst, Felder oder Antwort im Assistenten (`aufraeumen._zuordnen`), hier mitziehen.

## Position halten (gemeinsamer Baustein)

- `PebsPosition` steht vor den übrigen gemeinsamen Bausteinen und ist in allen peBs-Karten gleich (zuletzt aus peBs
  Kostenaufstellung 1.6.0) – Änderungen in allen Karten mitziehen. Eingebunden mit `PebsPosition.anbinden(this.shadowRoot)`
  direkt nach `attachShadow`: Was angetippt wurde, bleibt beim Neuzeichnen an seiner Stelle (verschwindet es, rückt das
  Nächste nach); ohne Tippen bleibt stehen, was oben im Bild ist. Eigenes Rollen, Mausrad, Tasten und eine Größenänderung
  des Bildes (Handy-Tastatur) beenden den Halt.
- Von selbst rollt die Karte nur über `PebsPosition.zeigen(el)`: nur so weit, dass der Anfang zu sehen ist
  (`{ ganz: true }`: das ganze Element, wenn es passt) – kein `scrollIntoView` mit `block: "start"`/`"center"`, nie von
  selbst ganz nach oben. `{ oben: true }` nur für Sprünge aus einer anderen Karte (Link mit Parameter).
- `PebsPosition` ab 1.21.1: fängt `wurzel.innerHTML = …` ab und hält die Höhe der Karte, bis die neue `ha-card` ihren
  Inhalt zeigt (Lit zeichnet erst im nächsten Microtask – vorher rollte die Seite beim Tippen ganz nach oben); beim
  Tippen gelten zuerst Elemente mit `data-…`/`id`, dann erst Klassen. Gleich in allen peBs-Karten (seit 24.12.2026).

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

## Zeitgeber erst nach dem Start (ab 1.21.2, gemeinsamer Baustein)

- `nach_start.py` ist in allen peBs-Integrationen gleich (Änderungen überall mitziehen): `async_call_later` und
  `async_track_time_interval` von dort statt aus `homeassistant.helpers.event` nehmen – `tests/test_nach_start.py`
  prüft das. Die Zeit läuft erst ab dem fertigen Start. Grund: Home Assistant wartet am Ende des Starts auf alle
  angemeldeten Aufgaben, höchstens 5 Minuten; das Einlesen hielt den Start so lange auf.
