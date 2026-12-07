"""Grundsteuer & Abgaben: Grundsteuer je Objekt (Bescheide, Abbuchungen, Handeinträge), Rechner nach dem
Bodenwertmodell, Fälligkeiten, Abfall, Rundfunkbeitrag und die laufenden Hauskosten im Überblick."""

from __future__ import annotations

import datetime as dt
import re
from typing import Any

from .hilfen import d, dokref, iso
from .wissen import GRUNDSTEUER

RHYTHMUS_JE_JAHR = {"monatlich": 12, "zweimonatlich": 6, "vierteljährlich": 4, "halbjährlich": 2, "jährlich": 1}


def grundsteuer_rechnen(flaeche: float | None, bodenrichtwert: float | None, hebesatz: float | None,
                        wohnen: bool = True) -> dict[str, Any] | None:
    """Bodenwertmodell Baden-Württemberg: Fläche × Bodenrichtwert × Messzahl × Hebesatz."""
    if not flaeche or not bodenrichtwert:
        return None
    hs = hebesatz or GRUNDSTEUER["hebesatz_b"]["wert"]
    messzahl = GRUNDSTEUER["messzahl_promille"] / 1000 * (1 - (GRUNDSTEUER["wohnen_abschlag"] if wohnen else 0))
    wert = flaeche * bodenrichtwert
    mess = wert * messzahl
    steuer = mess * hs / 100
    return {"flaeche": flaeche, "bodenrichtwert": bodenrichtwert, "grundsteuerwert": round(wert, 2),
            "messzahl_promille": round(messzahl * 1000, 3), "messbetrag": round(mess, 2), "hebesatz": hs,
            "jahr": round(steuer, 2), "quartal": round(steuer / 4, 2)}


def bodenrichtwert_aus_steuer(jahr: float, flaeche: float, hebesatz: float, wohnen: bool = True) -> float | None:
    """Rückwärts: welcher Bodenrichtwert steckt in einer Jahressteuer (zum Plausibilisieren des Bescheids)?"""
    if not jahr or not flaeche or not hebesatz:
        return None
    messzahl = GRUNDSTEUER["messzahl_promille"] / 1000 * (1 - (GRUNDSTEUER["wohnen_abschlag"] if wohnen else 0))
    return round(jahr / (hebesatz / 100) / messzahl / flaeche, 2)


HAUS_POSTEN = re.compile(r"grundsteuer|rundfunk|abfall|m[üu]ll|wasser|strom|\bgas\b|erdgas|schornstein|kaminfeger|"
                        r"kehr|geb[äa]ude|hausrat|wohngeb|hausgeld|heizung|w[äa]rmepumpe|wartung", re.IGNORECASE)


def export_frisch(export: dict[str, Any] | None, heute: dt.date) -> bool:
    """Ist ein Finanzguru-Export da und höchstens 400 Tage alt?"""
    st = d((export or {}).get("stand"))
    return bool(st and (heute - st).days <= 400)


def finanzguru_posten(belege: list[dict[str, Any]], heute: dt.date,
                      export: dict[str, Any] | None = None) -> list[dict[str, Any]]:
    """Laufende Verträge aus dem Finanzguru-Export – ohne Export aus der Finanzguru-Vorschau per Mail (neuester
    Stand je Posten). Der Export enthält alle Verträge mit den echten Abbuchungen und geht deshalb vor."""
    if export_frisch(export, heute) and export.get("vertraege") is not None:
        aus = []
        for p in export["vertraege"]:
            aus.append({**p, "gesehen": export.get("stand"), "veraltet": False,
                        "haus": bool(HAUS_POSTEN.search(p["name"]) or HAUS_POSTEN.search(p.get("kategorie") or ""))})
        return sorted(aus, key=lambda p: -p["jahr"])
    posten: dict[tuple[str, str, str, int], dict[str, Any]] = {}
    for b in sorted(belege, key=lambda x: x.get("datum") or ""):
        gleich: dict[tuple[str, str, str], int] = {}
        for f in b.get("finanzguru") or []:
            # gleicher Name, Rhythmus und Tag in einer Mail = zwei Abbuchungen (z. B. Grundsteuer für zwei Objekte)
            basis = (f["name"].lower(), f["rhythmus"], f["tag"])
            nr = gleich[basis] = gleich.get(basis, 0) + 1
            name = f["name"] if nr == 1 else f"{f['name']} ({nr})"
            posten[(*basis, nr)] = {**f, "name": name, "nr": nr, "gesehen": b.get("datum")}
    aus = []
    for p in posten.values():
        je = RHYTHMUS_JE_JAHR.get(p["rhythmus"], 1)
        p["jahr"] = round(p["betrag"] * je, 2)
        gesehen = d(p.get("gesehen"))
        p["veraltet"] = bool(gesehen and (heute - gesehen).days > 400)
        p["haus"] = bool(HAUS_POSTEN.search(p["name"]))
        aus.append(p)
    return sorted(aus, key=lambda p: -p["jahr"])


def _gs_name(name: str, kassenzeichen: str | None) -> str:
    """Objektname aus dem Namen der Abbuchung: „Grundsteuer“ und Kassenzeichen weg, sonst das Kassenzeichen."""
    n = re.sub(r"(?i)grundsteuer[:\s-]*", "", name or "")
    if kassenzeichen:
        n = n.replace(kassenzeichen, "")
    n = re.sub(r"\s{2,}", " ", n).strip(" -/,")
    if len(re.sub(r"[^A-Za-zÄÖÜäöüß]", "", n)) >= 4:
        return n
    return f"Kassenzeichen {kassenzeichen}" if kassenzeichen else "Grundsteuer (ohne Bezeichnung)"


def _faelligkeiten(heute: dt.date, quartal: float | None, anzahl: int = 4) -> list[dict[str, Any]]:
    aus = []
    for j in (heute.year, heute.year + 1):
        for md in GRUNDSTEUER["faellig"]:
            tag = dt.date(j, int(md[:2]), int(md[3:]))
            if tag >= heute:
                aus.append({"datum": iso(tag), "betrag": quartal})
    return aus[:anzahl]


def auswerten(belege: list[dict[str, Any]], eingaben: dict[str, Any], opt: dict[str, Any], heute_iso: str,
              strom_prognose: dict[str, Any] | None, wasser_prognose: dict[str, Any] | None,
              einspeise_jahr: float | None, versicherungen_haus: float | None = None,
              export: dict[str, Any] | None = None) -> dict[str, Any]:
    heute = d(heute_iso)
    fg = finanzguru_posten(belege, heute, export)
    gs_konto = ((export or {}).get("grundsteuer") or {}) if export_frisch(export, heute) else {}
    objekte: dict[str, dict[str, Any]] = {}

    def objekt(name: str) -> dict[str, Any]:
        schluessel = re.sub(r"[^a-z0-9]+", "_", name.lower()).strip("_") or "grundstueck"
        return objekte.setdefault(schluessel, {"id": schluessel, "name": name, "quellen": [], "dokumente": []})

    zuordnung = {str(h.get("abbuchung")).lower(): h.get("objekt") for h in eingaben.get("grundsteuer") or []
                 if h.get("abbuchung") and h.get("objekt")}
    # Grundsteuer laut Konto (Finanzguru-Export): je Kassenzeichen mit den echten Raten und Jahressummen
    for g in [g for g in gs_konto.get("objekte") or [] if g.get("aktiv")]:
        kz = g.get("kassenzeichen")
        name = (zuordnung.get(str(g.get("name") or "").lower()) or (zuordnung.get(kz) if kz else None)
                or _gs_name(g.get("name") or "", kz))
        o = objekt(name)
        o.update({"jahresbetrag": g["jahresbetrag"], "rate": g["rate"], "rhythmus": g["rhythmus"],
                  "abbuchung_tag": g["tag"], "kassenzeichen": kz, "zahlungen_jahre": g.get("jahre"),
                  "abbuchung": g.get("name"), "letzte_abbuchung": g.get("letzte")})
        o["quellen"].append("konto")
    for p in fg:
        if "grundsteuer" not in p["name"].lower() or p["veraltet"] or gs_konto.get("objekte"):
            continue
        name = (zuordnung.get(p["name"].lower())
                or re.sub(r"(?i)grundsteuer[:\s-]*", "", p["name"]).strip(" ?-") or "Grundsteuer (ohne Bezeichnung)")
        o = objekt(name)
        je = RHYTHMUS_JE_JAHR.get(p["rhythmus"], 4)
        o.update({"jahresbetrag": round(p["betrag"] * je, 2), "rate": p["betrag"], "rhythmus": p["rhythmus"],
                  "abbuchung_tag": p["tag"]})
        o["quellen"].append("abbuchung")
    for b in belege:
        g = b.get("grundsteuer")
        if not g:
            continue
        name = g.get("objekt") or (b.get("titel") or "Grundsteuerbescheid")
        o = objekt(name if len(objekte) == 0 or g.get("objekt") else next(iter(objekte.values()))["name"])
        for k in ("jahresbetrag", "hebesatz", "messbetrag", "grundsteuerwert", "flaeche", "bodenrichtwert", "jahr"):
            if g.get(k) is not None:
                o[k] = g[k]
        o["dokumente"].append(dokref(b))
        o["quellen"].append("bescheid")
    for h in eingaben.get("grundsteuer") or []:
        o = objekt(h.get("objekt") or "Grundstück")
        for k in ("jahresbetrag", "hebesatz", "messbetrag", "grundsteuerwert", "flaeche", "bodenrichtwert",
                  "anteil", "notiz"):
            if h.get(k) not in (None, ""):
                o[k] = h[k]
        o["quellen"].append("hand")
    hebesatz = float(opt.get("hebesatz") or 0) or GRUNDSTEUER["hebesatz_b"]["wert"]
    for o in objekte.values():
        if o.get("jahresbetrag"):
            o["quartal"] = round(o["jahresbetrag"] / 4, 2)
            if o.get("anteil"):
                o["eigener_anteil"] = round(o["jahresbetrag"] * float(o["anteil"]), 2)
        if o.get("flaeche") and o.get("jahresbetrag"):
            o["bodenrichtwert_impliziert"] = bodenrichtwert_aus_steuer(o["jahresbetrag"], o["flaeche"],
                                                                       o.get("hebesatz") or hebesatz)
        if o.get("flaeche") and o.get("bodenrichtwert"):
            o["nachgerechnet"] = grundsteuer_rechnen(o["flaeche"], o["bodenrichtwert"], o.get("hebesatz") or hebesatz)
    rechner = grundsteuer_rechnen(float(opt.get("grundstueck") or 0) or None,
                                  float(opt.get("bodenrichtwert") or 0) or None, hebesatz)
    summe = round(sum(o.get("eigener_anteil") or o.get("jahresbetrag") or 0 for o in objekte.values()), 2) or None
    faellig = _faelligkeiten(heute, round(summe / 4, 2) if summe else None)
    # Abfall
    abfall_jahre: dict[int, dict[str, Any]] = {}
    einzel = []
    for b in belege:
        a = b.get("abfall")
        if not a:
            continue
        if a.get("jahr") and a.get("betrag"):
            abfall_jahre.setdefault(a["jahr"], {"jahr": a["jahr"]})["betrag"] = a["betrag"]
        if a.get("vorauszahlung_jahr") and a.get("vorauszahlung"):
            e = abfall_jahre.setdefault(a["vorauszahlung_jahr"], {"jahr": a["vorauszahlung_jahr"]})
            e.setdefault("vorauszahlung", a["vorauszahlung"])
        if a.get("einzelgebuehr"):
            einzel.append({"datum": b.get("datum"), "betrag": a["einzelgebuehr"], "dokument": dokref(b)})
    abfall_liste = [abfall_jahre[j] for j in sorted(abfall_jahre)]
    abfall_jahr = None
    if abfall_liste:
        letzte = abfall_liste[-1]
        abfall_jahr = letzte.get("betrag") or letzte.get("vorauszahlung")
    rundfunk = next((p for p in fg if re.search(r"rundfunk|ard zdf|beitragsservice|gez", p["name"].lower())
                     and not p["veraltet"]), None)
    # Hauskosten im Überblick
    posten = []
    if strom_prognose:
        posten.append({"name": "Strom", "jahr": strom_prognose.get("kosten_jahr"), "quelle": "Prognose aktueller Tarif"})
    if wasser_prognose:
        posten.append({"name": "Wasser & Abwasser", "jahr": wasser_prognose.get("kosten_jahr"),
                       "quelle": "Prognose Gebühren"})
    if summe:
        posten.append({"name": "Grundsteuer", "jahr": summe, "quelle": "Bescheid/Abbuchungen"})
    if abfall_jahr:
        posten.append({"name": "Abfall", "jahr": abfall_jahr, "quelle": "Abfallgebührenbescheid"})
    if rundfunk:
        posten.append({"name": "Rundfunkbeitrag", "jahr": rundfunk["jahr"], "quelle": "Abbuchungen"})
    if versicherungen_haus:
        posten.append({"name": "Haus-Versicherungen", "jahr": versicherungen_haus, "quelle": "peBs Versicherungen"})
    if einspeise_jahr:
        posten.append({"name": "Einspeisevergütung", "jahr": -round(einspeise_jahr, 2), "quelle": "Einspeisung"})
    for p in posten:
        p["monat"] = round((p["jahr"] or 0) / 12, 2)
    gesamt = round(sum(p["jahr"] or 0 for p in posten), 2)
    wohnflaeche = float(opt.get("wohnflaeche") or 0)
    return {
        "grundsteuer": {"objekte": list(objekte.values()), "summe_jahr": summe, "hebesatz": hebesatz,
                        "faelligkeiten": faellig, "rechner": rechner,
                        "erstattungen": gs_konto.get("erstattungen") or [],
                        "erstattungen_jahre": gs_konto.get("erstattungen_jahre") or {}},
        "abfall": {"jahre": abfall_liste, "einzel": einzel, "jahr": abfall_jahr},
        "rundfunk": rundfunk, "finanzguru": fg,
        "finanzguru_quelle": "export" if export_frisch(export, heute) and (export or {}).get("vertraege") is not None
        else ("mail" if fg else None),
        "hauskosten": {"posten": posten, "summe_jahr": gesamt, "summe_monat": round(gesamt / 12, 2),
                       "je_m2_monat": round(gesamt / 12 / wohnflaeche, 2) if wohnflaeche else None},
    }
