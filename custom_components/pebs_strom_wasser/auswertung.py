"""Alles zusammenführen: Hinweise mit Priorität und Ersparnis, Fristen für den Kalender, Kennzahlen für den
Überblick."""

from __future__ import annotations

import datetime as dt
import re
from typing import Any

from .hilfen import d, iso, plus_tage
from .wissen import STROM, quelle

# Hinweise rund ums Haus (Karte „peBs Strom & Wasser“). Erbe & Vorsorge und die Paperless-Ordnung haben seit 1.11.0
# eigene Karten und zählen nicht bei den offenen Hinweisen und im Sparpotenzial des Hauses mit.
HAUS_BEREICHE = ("strom", "energie", "wasser", "abgaben")


def _de(iso_tag: str | None) -> str:
    t = d(iso_tag)
    return t.strftime("%d.%m.%Y") if t else "?"


def _eur(x: float | None) -> str:
    if x is None:
        return "?"
    return f"{x:,.0f} €".replace(",", ".")


def _ct(x: float | None) -> str:
    return "?" if x is None else f"{x:.2f}".replace(".", ",") + " ct"


def _id(*teile: Any) -> str:
    return "_".join(re.sub(r"[^a-z0-9]+", "", str(t).lower()) for t in teile if t not in (None, ""))


_ALLGEMEIN = {"stadtwerke", "gemeindewerke", "energie", "energy", "strom", "gmbh", "versorgung", "werke", "kommunal",
              "service", "deutschland", "kunden", "partner"}


def _woerter(name: str | None) -> set[str]:
    return {w for w in re.findall(r"[a-zäöüß]{4,}", str(name or "").lower()) if w not in _ALLGEMEIN}


def konto_hinweise(strom: dict[str, Any], wasser: dict[str, Any], abgaben: dict[str, Any],
                   export: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Hinweise aus dem Finanzguru-Export: neuer Stromanbieter, Erstattungen der Grundsteuer, Wasserkosten für
    Jahre ohne Abrechnung."""
    if not export:
        return []
    h: list[dict[str, Any]] = []
    versorger = export.get("versorger") or {}
    k = versorger.get("strom") or {}
    akt = k.get("aktuell")
    if akt:
        bekannt = set()
        for v in [strom.get("aktuell") or {}, *(strom.get("vertraege") or [])]:
            bekannt |= _woerter(v.get("lieferant"))
        if not (_woerter(akt) & bekannt):
            a = next((x for x in k.get("anbieter") or [] if x["name"] == akt), {})
            betrag = f" ({_eur(a['abschlag'])} Abschlag)" if a.get("abschlag") else ""
            h.append({"id": _id("konto", "strom", "neu", akt), "bereich": "strom",
                      "titel": f"Neuer Stromanbieter laut Konto: {akt}",
                      "text": f"Seit {_de(a.get('von'))} bucht {akt} ab{betrag}. Ein Vertrag dazu ist noch nicht "
                              "erfasst – die Vertragsbestätigung in Paperless oder Synology Drive ablegen oder unter "
                              "„Tarif von Hand eintragen“ erfassen, damit Kosten und Prognose stimmen.",
                      "schwere": "mittel"})
    g = abgaben.get("grundsteuer") or {}
    erst = g.get("erstattungen_jahre") or {}
    if erst:
        j = max(erst)
        von = sorted({e["von"] for e in g.get("erstattungen") or [] if str(e.get("datum", ""))[:4] == j and e.get("von")})
        h.append({"id": _id("konto", "grundsteuer", "erstattung", j), "bereich": "abgaben",
                  "titel": "Grundsteuer wird erstattet",
                  "text": f"Laut Konto kamen {j} insgesamt {_eur(erst[j])} für die Grundsteuer zurück"
                          + (f" (von {', '.join(von)})" if von else "") + ". Trägt jemand dauerhaft einen Teil, "
                          "beim Objekt den eigenen Anteil eintragen – dann stimmen die Hauskosten.",
                  "schwere": "info"})
    wk = versorger.get("wasser") or {}
    luecken = set(wasser.get("luecken") or [])
    treffer = [j for j in wk.get("jahre") or [] if j["jahr"] in luecken]
    if treffer:
        h.append({"id": _id("konto", "wasser", *[j["jahr"] for j in treffer]), "bereich": "wasser",
                  "titel": "Wasserkosten laut Konto",
                  "text": "Für Jahre ohne Abrechnung zeigt das Konto die Kosten: "
                          + ", ".join(f"{j['jahr']} rund {_eur(j['kosten'])}" for j in treffer)
                          + " (Abschläge plus Nachzahlung bzw. minus Guthaben). Für den Verbrauch je Person fehlen nur "
                          "die Kubikmeter aus der Rechnung.",
                  "schwere": "info"})
    return h


def hinweise(strom: dict[str, Any], energie: dict[str, Any], wasser: dict[str, Any], abgaben: dict[str, Any],
             vorsorge: dict[str, Any], ordnung: dict[str, Any] | None, dynamisch: dict[str, Any] | None,
             heute_iso: str, opt: dict[str, Any], preis_helfer: float | None) -> list[dict[str, Any]]:
    heute = d(heute_iso)
    h: list[dict[str, Any]] = []

    def neu(hid: str, bereich: str, titel: str, text: str, schwere: str = "info", **extra: Any) -> None:
        h.append({"id": hid, "bereich": bereich, "titel": titel, "text": text, "schwere": schwere, **extra})

    akt = strom.get("aktuell")
    prog = strom.get("prognose")
    for s in strom.get("schlussrechnungen") or []:
        erg = s.get("ergebnis")
        betrag = (f" Voraussichtlich rund {_eur(-erg)} Guthaben (Schätzung: {s.get('kwh')} kWh seit der letzten "
                  f"Rechnung, {_eur(s.get('abschlaege'))} Abschläge)." if erg is not None and erg < 0 else
                  f" Voraussichtlich rund {_eur(erg)} Nachzahlung." if erg else "")
        if s["ueberfaellig"]:
            neu(_id("strom", "schluss", s["lieferant"], s["lieferende"]), "strom",
                f"Schlussrechnung von {s['lieferant']} ist überfällig",
                f"Die Lieferung endete am {_de(s['lieferende'])}; die Abschlussrechnung hätte bis {_de(s['frist'])} "
                f"kommen müssen (§ 40c EnWG).{betrag} Beim Kundenservice anfordern, ein Guthaben ist binnen zwei "
                f"Wochen auszuzahlen.", "hoch", frist=s["frist"], betrag=-erg if erg and erg < 0 else None,
                quellen=[quelle("enwg_40c")])
        else:
            neu(_id("strom", "schluss", s["lieferant"], s["lieferende"]), "strom",
                f"Schlussrechnung von {s['lieferant']} bis {_de(s['frist'])} erwartet",
                f"Lieferende {_de(s['lieferende'])}.{betrag} Danach muss ein Guthaben bis {_de(s['guthaben_frist'])} "
                f"auf dem Konto sein. {s.get('hinweis') or ''}".strip(), "mittel", frist=s["frist"],
                betrag=-erg if erg and erg < 0 else None, quellen=[quelle("enwg_40c")])
    if not akt:
        neu("strom_kein_vertrag", "strom", "Kein laufender Stromvertrag erkannt",
            "Ohne gefundenen Vertrag kann der Tarif nicht geprüft werden – Vertragsbestätigung in Paperless ablegen "
            "oder den Tarif mit dem Dienst „Tarif eintragen“ erfassen.", "mittel")
    if akt and akt.get("bonus_eur") and akt.get("bonus_datum") and d(akt["bonus_datum"]) >= heute - dt.timedelta(days=60):
        neu(_id("strom", "bonus", akt["lieferant"], akt["bonus_datum"]), "strom",
            f"Bonus {_eur(akt['bonus_eur'])} von {akt['lieferant']}: Auszahlung am {_de(akt['bonus_datum'])} prüfen",
            "Boni werden gern vergessen. Kommt die Zahlung nicht, schriftlich anmahnen – der Bonus ist Teil des "
            "Vertrags.", "niedrig", frist=plus_tage(akt["bonus_datum"], 14), betrag=akt["bonus_eur"])
    if prog and prog.get("steuer2027"):
        st = prog["steuer2027"]
        neu(_id("strom", "steuer2027", akt["lieferant"]), "strom",
            f"Stromsteuer sinkt am 01.01.2027 – Arbeitspreis müsste auf {_ct(st['ap_neu_ct'])} fallen",
            f"Die Stromsteuer sinkt von 2,05 auf 0,10 ct/kWh netto, brutto rund {_ct(st['senkung_ct'])} je kWh. "
            f"Bei {strom.get('kwh_jahr')} kWh im Jahr sind das etwa {_eur(st['ersparnis_jahr'])}. Lieferanten müssen "
            f"die Senkung weitergeben – auf die Preismitteilung und die erste Rechnung 2027 achten."
            + (" Laut Vertrag sind Steueränderungen von der Preisgarantie ausgenommen." if st["weitergabe_vertrag"]
               else ""), "mittel", frist="2027-01-31", ersparnis=st["ersparnis_jahr"],
            quellen=[quelle("stromsteuer_2027")])
    p14a = strom.get("paragraph14a") or energie.get("paragraph14a")
    if p14a and akt:
        brutto = round(STROM["modul1_netto_jahr"]["wert"] * (1 + STROM["mwst"]), 2)
        neu(_id("strom", "14a", akt["lieferant"]), "strom",
            f"§ 14a Modul 1: Netzentgelt-Gutschrift auf der Rechnung von {akt['lieferant']} prüfen",
            f"Die Wärmepumpe ist als steuerbare Verbrauchseinrichtung angemeldet (Modul 1). Der Netzbetreiber "
            f"reduziert das Netzentgelt pauschal um rund {_eur(brutto)} brutto im Jahr (Stand "
            f"{STROM['modul1_netto_jahr']['stand']}). Der Lieferant muss das als eigene Position ausweisen – fehlt "
            f"sie, nachfragen.", "mittel", ersparnis=brutto, quellen=[quelle("enwg_14a"), quelle("bnetza_14a")])
    ab = strom.get("abschlag")
    if ab and akt:
        if ab["bewertung"] == "zu_hoch":
            neu(_id("strom", "abschlag", akt["lieferant"]), "strom",
                f"Stromabschlag {_eur(ab['abschlag'])} ist etwas hoch",
                f"Rechnerisch reichen etwa {_eur(ab['soll_monat'])} im Monat ({_eur(ab['differenz_jahr'])} im Jahr "
                f"zu viel). Senken geht im Kundenportal, meist nur mit aktuellem Zählerstand.", "niedrig")
        elif ab["bewertung"] == "zu_niedrig":
            neu(_id("strom", "abschlag", akt["lieferant"]), "strom",
                f"Stromabschlag {_eur(ab['abschlag'])} reicht nicht",
                f"Erwartet sind etwa {_eur(ab['soll_monat'])} im Monat – sonst droht eine Nachzahlung von rund "
                f"{_eur(-ab['differenz_jahr'])}.", "mittel")
        if ab.get("empfehlung_versorger") and ab["empfehlung_versorger"] > ab["soll_monat"] * 1.4:
            neu(_id("strom", "abschlagsempfehlung", akt["lieferant"]), "strom",
                f"Abschlagsempfehlung von {_eur(ab['empfehlung_versorger'])} nicht übernehmen",
                f"Das wären {_eur(ab['empfehlung_jahr'])} im Jahr bei erwarteten Kosten von rund "
                f"{_eur(ab['soll_jahr'])}. Die Empfehlung rechnet vermutlich einen kurzen Winterzeitraum mit "
                f"Wärmepumpe aufs ganze Jahr hoch.", "niedrig")
    if akt and (akt.get("preisgarantie_bis") or akt.get("naechstes_ende")):
        pg = akt.get("preisgarantie_bis")
        text = (f"Preisgarantie bis {_de(pg)}" if pg else "Keine Preisgarantie erkannt")
        if akt.get("kuendigen_bis") and not akt.get("monatlich_kuendbar"):
            text += f", Kündigung spätestens bis {_de(akt['kuendigen_bis'])} zum {_de(akt['naechstes_ende'])}"
        text += ". Rund acht Wochen vorher Angebote vergleichen: ein Neukundenbonus gilt nur im ersten Jahr."
        if akt.get("bonus_eur") and prog and prog.get("kosten_jahr1"):
            text += (f" Ohne Bonus kostet der Tarif bei gleichem Verbrauch etwa {_eur(prog['kosten_jahr'])} statt "
                     f"{_eur(prog['kosten_jahr1'])} im Jahr.")
        neu(_id("strom", "wechsel", akt["lieferant"], pg or akt.get("naechstes_ende")), "strom",
            f"Wechselfenster: ab {_de(akt.get('wechsel_ab') or akt.get('kuendigen_bis'))} vergleichen", text, "info",
            frist=akt.get("kuendigen_bis"), quellen=[quelle("bgb_309"), quelle("enwg_41")])
    if akt and akt.get("ap_ct_brutto") and preis_helfer is not None:
        if abs(preis_helfer * 100 - akt["ap_ct_brutto"]) > 0.3:
            neu("strom_preis_helfer", "strom", "Strompreis im Energie-Dashboard weicht vom Vertrag ab",
                f"Der Preis-Helfer steht auf {_ct(preis_helfer * 100)}, der Vertrag sagt {_ct(akt['ap_ct_brutto'])}. "
                f"In den Optionen kann die Integration den Helfer automatisch nachziehen.", "niedrig")
    if dynamisch and dynamisch.get("hochgerechnet_jahr") is not None:
        diff = dynamisch["hochgerechnet_jahr"]
        if diff < -100:
            neu("strom_dynamisch", "strom", f"Dynamischer Tarif wäre rund {_eur(-diff)} im Jahr günstiger gewesen",
                f"Gerechnet mit Ihrem stündlichen Netzbezug und den Börsenpreisen der letzten {dynamisch['tage']} Tage "
                f"(Aufschlag {_ct(dynamisch['aufschlag_ct'])}/kWh, Grundpreis {_eur(dynamisch['grundpreis'])}/Monat). "
                f"Mit Laden und Heizen in günstigen Stunden wäre es noch mehr.", "info", ersparnis=-diff,
                quellen=[quelle("spot")])
        else:
            neu("strom_dynamisch", "strom", "Fester Tarif war günstiger als ein dynamischer",
                f"Mit Ihrem Verbrauchsprofil hätte ein dynamischer Tarif in den letzten {dynamisch['tage']} Tagen "
                f"etwa {_eur(diff)} im Jahr mehr gekostet (ohne Lastverschiebung).", "info", quellen=[quelle("spot")])
    # Energie
    kfw = energie.get("kfw")
    if kfw and kfw.get("frist_rechnungen") and d(kfw["frist_rechnungen"]) >= heute:
        neu(_id("energie", "kfw", kfw["frist_rechnungen"]), "energie",
            f"KfW-Zuschuss: Rechnungen bis {_de(kfw['frist_rechnungen'])} einreichen – schon erledigt?",
            f"Zugesagt sind bis zu {_eur(kfw.get('zuschuss_max'))}. Die Rechnungen müssen innerhalb von "
            f"{kfw.get('monate_nach_rechnung') or 6} Monaten nach der letzten Rechnung, spätestens am "
            f"{_de(kfw['frist_rechnungen'])} im Kundenportal hochgeladen sein, sonst verfällt der Zuschuss. "
            f"Wenn schon ausgezahlt: als erledigt markieren.", "hoch" if (d(kfw["frist_rechnungen"]) - heute).days < 120
            else "mittel", frist=kfw["frist_rechnungen"], betrag=kfw.get("zuschuss_max"), quellen=[quelle("kfw_458")])
    wp = energie.get("waermepumpe")
    if wp and wp.get("jaz_12m") and wp["jaz_12m"] < 3.0:
        neu("energie_jaz", "energie", f"Jahresarbeitszahl der Wärmepumpe nur {wp['jaz_12m']}",
            "Unter 3 lohnt ein Blick auf Heizkurve, Vorlauftemperatur, Warmwasser-Solltemperatur und die "
            "Legionellenschaltung.", "mittel")
    # Wasser
    if wasser.get("luecken"):
        neu(_id("wasser", "luecken", *wasser["luecken"]), "wasser",
            f"Wasserabrechnungen fehlen: {', '.join(str(j) for j in wasser['luecken'])}",
            "Ohne diese Jahre fehlen Verbrauch und Kosten im Verlauf. Abrechnungen einscannen und in Paperless "
            "ablegen – oder Verbrauch und Betrag mit dem Dienst „Abrechnung eintragen“ nachtragen.", "niedrig")
    ast = wasser.get("absetzung")
    if ast and ast["ersparnis_jahr"] >= 30:
        neu("wasser_gartenzaehler", "wasser",
            f"Garten-/Poolwasserzähler spart rund {_eur(ast['ersparnis_jahr'])} Abwassergebühr im Jahr",
            f"{ast['text']} Einmalige Kosten etwa {_eur(ast['kosten_einmalig'])}, amortisiert nach rund "
            f"{ast['amortisation_jahre']} Jahren (Eichung alle {ast['eichung_jahre']} Jahre).", "mittel",
            ersparnis=ast["ersparnis_jahr"])
    elif not ast:
        neu("wasser_gartenzaehler", "wasser", "Pool und Garten: Abwassergebühr sparen",
            "Wasser für Pool und Garten fließt nicht in den Kanal. Über einen geeichten Zwischenzähler entfällt "
            "dafür die Schmutzwassergebühr (" + f"{wasser['tarif']['schmutz_m3']:.2f}".replace(".", ",")
            + " €/m³). In den Optionen Poolvolumen und Gartenwasser eintragen, dann rechnet die Integration die "
            "Ersparnis aus.", "info")
    prog_w = wasser.get("prognose")
    if prog_w and prog_w.get("liter_person_tag") and prog_w["liter_person_tag"] > wasser["richtwert_liter"] * 1.3:
        neu("wasser_verbrauch", "wasser",
            f"Wasserverbrauch {prog_w['liter_person_tag']} l je Person und Tag",
            f"Der Durchschnitt in Deutschland liegt bei etwa {wasser['richtwert_liter']} l. Pool, Garten oder ein "
            f"tropfender Spülkasten erklären oft den Unterschied.", "info")
    # Grundsteuer
    gs = abgaben.get("grundsteuer") or {}
    if not any("bescheid" in (o.get("quellen") or []) for o in gs.get("objekte") or []):
        neu("abgaben_bescheide", "abgaben", "Grundsteuerbescheide nicht gefunden",
            "Weder der Grundsteuerwertbescheid und Messbescheid des Finanzamts noch der Grundsteuerbescheid der "
            "Gemeinde liegen in Paperless oder Drive. Sie gelten unbefristet und sind die Grundlage für jede "
            "Prüfung – einscannen und ablegen.", "mittel", quellen=[quelle("fa_bw_grundsteuer")])
    for o in gs.get("objekte") or []:
        n = o.get("nachgerechnet")
        if n and o.get("jahresbetrag") and abs(n["jahr"] - o["jahresbetrag"]) > max(10, o["jahresbetrag"] * 0.05):
            neu(_id("abgaben", "grundsteuer", o["id"]), "abgaben",
                f"Grundsteuer {o['name']}: Bescheid und Nachrechnung weichen ab",
                f"Bescheid {_eur(o['jahresbetrag'])}, nachgerechnet {_eur(n['jahr'])} "
                f"({n['flaeche']} m² × {n['bodenrichtwert']} €/m²). Fläche und Bodenrichtwert prüfen.", "mittel")
    # Vorsorge
    kinder = int(opt.get("kinder") or 0)
    for p in vorsorge.get("punkte") or []:
        if p["status"] != "offen" or not p["wichtig"]:
            continue
        schwere = "hoch" if p["id"] in ("vorsorgevollmacht", "sorgerecht") or (p["id"] == "testament" and kinder) \
            else "mittel"
        neu(_id("vorsorge", p["id"]), "vorsorge", f"{p['titel']}: nicht gefunden", f"{p['warum']} {p['wie']}",
            schwere, quellen=p["quellen"])
    for p in vorsorge.get("punkte") or []:
        if p["id"] == "digital" and p["status"] == "offen" and "Krypto" in p["warum"]:
            neu("vorsorge_digital", "vorsorge", "Digitaler Nachlass: Zugang zu Krypto und Passwortmanager regeln",
                p["warum"] + " " + p["wie"], "mittel")
    if vorsorge.get("erbfall_dokumente"):
        neu("vorsorge_erbfall", "vorsorge",
            f"Unterlagen zu einem Erbfall gefunden ({len(vorsorge['erbfall_dokumente'])})",
            "Wer erbt, hat Fristen: Erwerb binnen drei Monaten dem Finanzamt anzeigen, Grundbuch binnen zwei Jahren "
            "gebührenfrei berichtigen, Pflichtteil verjährt nach drei Jahren. Die Schritte stehen im Bereich "
            "Erbe & Vorsorge.", "info", quellen=[quelle("erbstg_30"), quelle("bgb_195")])
    # Ordnung (nur die wichtigen; der Rest steht im Bereich Ordnung)
    for b in (ordnung or {}).get("befunde") or []:
        if b["schwere"] in ("hoch", "mittel"):
            neu(b["id"], "ordnung", f"Paperless: {b['titel']} ({b['anzahl']})", b["text"], b["schwere"],
                beispiele=b.get("beispiele"))
    return h


def antworten_anwenden(hs: list[dict[str, Any]], antworten: dict[str, Any]) -> None:
    for x in hs:
        a = antworten.get(x["id"])
        x["antwort"] = a
        x["offen"] = not (a and a.get("art") in ("erledigt", "ignorieren"))
    reihenfolge = {"hoch": 0, "mittel": 1, "niedrig": 2, "info": 3}
    hs.sort(key=lambda x: (not x["offen"], reihenfolge.get(x["schwere"], 4), x.get("frist") or "9999"))


def fristen(strom: dict[str, Any], energie: dict[str, Any], wasser: dict[str, Any], abgaben: dict[str, Any],
            heute_iso: str) -> list[dict[str, Any]]:
    heute = d(heute_iso)
    f: list[dict[str, Any]] = []

    def neu(datum: str | None, titel: str, text: str, art: str, bereich: str, wichtig: bool = False,
            immer: bool = False) -> None:
        if datum and d(datum) and (immer or d(datum) >= heute - dt.timedelta(days=45)):
            f.append({"datum": datum, "titel": titel, "text": text, "art": art, "bereich": bereich,
                      "wichtig": wichtig})

    for s in strom.get("schlussrechnungen") or []:
        # bleibt stehen, bis die Schlussrechnung da ist – auch wenn die Frist längst vorbei ist
        neu(s["frist"], f"Schlussrechnung {s['lieferant']} {'überfällig' if s.get('ueberfaellig') else 'fällig'}",
            "Spätestens sechs Wochen nach Lieferende (§ 40c EnWG) – sonst beim Lieferanten anmahnen.",
            "schlussrechnung", "strom", True, immer=True)
        neu(s["guthaben_frist"], f"Guthaben {s['lieferant']} auf dem Konto?", "Binnen zwei Wochen nach der Rechnung.",
            "guthaben", "strom")
    akt = strom.get("aktuell") or {}
    if akt.get("bonus_datum"):
        neu(akt["bonus_datum"], f"Bonus {akt.get('lieferant')} ({_eur(akt.get('bonus_eur'))})", "Auszahlung prüfen.",
            "bonus", "strom")
    if (strom.get("prognose") or {}).get("steuer2027"):
        neu("2027-01-01", "Stromsteuer sinkt", "2,05 → 0,10 ct/kWh netto; Preisanpassung des Lieferanten prüfen.",
            "steuer", "strom")
        neu("2027-01-01", "Zählerstand Strom ablesen", "Stand zum Jahreswechsel (Steuersenkung) im Portal melden.",
            "zaehler", "strom")
    if akt.get("wechsel_ab"):
        neu(akt["wechsel_ab"], f"Stromtarif vergleichen ({akt.get('lieferant')})", "Preisgarantie endet bald.",
            "wechsel", "strom")
    if akt.get("kuendigen_bis") and not akt.get("monatlich_kuendbar"):
        neu(akt["kuendigen_bis"], f"Letzter Tag zum Kündigen ({akt.get('lieferant')})",
            f"Zum {_de(akt.get('naechstes_ende'))}; ein neuer Lieferant kündigt meist selbst.", "kuendigung", "strom",
            True)
    if akt.get("preisgarantie_bis"):
        neu(akt["preisgarantie_bis"], f"Preisgarantie endet ({akt.get('lieferant')})", "", "preisgarantie", "strom")
    kfw = energie.get("kfw")
    if kfw and kfw.get("frist_rechnungen"):
        neu(kfw["frist_rechnungen"], "KfW-Zuschuss: letzte Frist für Rechnungen", "", "foerderung", "energie", True)
    for x in (abgaben.get("grundsteuer") or {}).get("faelligkeiten") or []:
        neu(x["datum"], "Grundsteuer fällig", f"Rate {_eur(x.get('betrag'))}" if x.get("betrag") else "",
            "grundsteuer", "abgaben")
    if wasser.get("naechste_rechnung_erwartet"):
        neu(wasser["naechste_rechnung_erwartet"], "Wasserabrechnung erwartet", "Jahresabrechnung der Gemeindewerke.",
            "wasser", "wasser")
    ein = energie.get("einspeisung") or {}
    if ein.get("eeg_ende"):
        neu(ein["eeg_ende"], "Ende der EEG-Vergütung", "Danach Direktvermarktung oder Eigenverbrauch.", "eeg", "energie")
    f.sort(key=lambda x: (x["datum"], not x["wichtig"]))
    return f


def kennzahlen(strom: dict[str, Any], energie: dict[str, Any], wasser: dict[str, Any], abgaben: dict[str, Any],
               vorsorge: dict[str, Any], ordnung: dict[str, Any] | None, hs: list[dict[str, Any]],
               fr: list[dict[str, Any]], heute_iso: str) -> dict[str, Any]:
    akt = strom.get("aktuell") or {}
    prog = strom.get("prognose") or {}
    l12 = energie.get("letzte12") or {}
    offen = [x for x in hs if x["offen"]]
    haus = [x for x in offen if x.get("bereich") in HAUS_BEREICHE]

    def zahl(bereich: str) -> dict[str, int]:
        xs = [x for x in offen if x.get("bereich") == bereich]
        return {"hinweise_offen": len(xs), "hinweise_hoch": sum(1 for x in xs if x["schwere"] == "hoch")}

    kommend = [x for x in fr if x["datum"] >= heute_iso]
    naechste = next((x for x in kommend if x["wichtig"]), kommend[0] if kommend else None)
    return {
        "strompreis_ct": akt.get("ap_ct_brutto"), "grundpreis_monat": akt.get("gp_monat_brutto"),
        "lieferant": akt.get("lieferant"), "tarif": akt.get("tarif"), "strom_kwh_jahr": strom.get("kwh_jahr"),
        "strom_kosten_jahr": prog.get("kosten_jahr"), "strom_kosten_jahr1": prog.get("kosten_jahr1"),
        "strom_abschlag": akt.get("abschlag_aktuell"),
        "wasser_kosten_jahr": (wasser.get("prognose") or {}).get("kosten_jahr"),
        "wasser_m3_jahr": (wasser.get("prognose") or {}).get("m3_jahr"),
        "grundsteuer_jahr": (abgaben.get("grundsteuer") or {}).get("summe_jahr"),
        "hauskosten_monat": (abgaben.get("hauskosten") or {}).get("summe_monat"),
        "hauskosten_jahr": (abgaben.get("hauskosten") or {}).get("summe_jahr"),
        "autarkie_12m": l12.get("autarkie"), "jaz_12m": l12.get("jaz"), "pv_12m": l12.get("pv"),
        "einspeisung_12m": l12.get("einspeisung"), "erloes_12m": l12.get("erloes"),
        "vorsorge": {"erfuellt": vorsorge.get("erfuellt"), "gesamt": vorsorge.get("gesamt"), **zahl("vorsorge")},
        "ordnung": {"ordnungsgrad": (ordnung or {}).get("ordnungsgrad"), **zahl("ordnung")},
        "ordnungsgrad": (ordnung or {}).get("ordnungsgrad"),
        # nur Strom, Heizung & PV, Wasser, Grundsteuer & Abgaben (HAUS_BEREICHE)
        "hinweise_offen": len(haus), "hinweise_hoch": sum(1 for x in haus if x["schwere"] == "hoch"),
        "sparpotenzial": round(sum(x.get("ersparnis") or 0 for x in haus), 2),
        "naechste_frist": naechste, "stand": iso(d(heute_iso)),
    }
