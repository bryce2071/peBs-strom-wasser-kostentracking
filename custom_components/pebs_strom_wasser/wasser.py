"""Wasser & Abwasser: Abrechnungen, Verbrauch je Jahr und Person, Preisbestandteile, Prognose, Abschlag, Lücken
und die Ersparnis durch einen Garten-/Poolwasserzähler."""

from __future__ import annotations

import datetime as dt
from typing import Any

from .hilfen import d
from .strom import abrechnungen, je_jahr, rollierend, segmente, zaehlerstaende
from .wissen import WASSER


def tarif_aktuell(rech: list[dict[str, Any]], versiegelt: float | None) -> dict[str, Any]:
    """Gebühren brutto: Werte aus wissen.py (Stand der Satzung), neuere Rechnungswerte gehen vor."""
    w = WASSER["tarif"]
    t = {"ab": w["ab"], "wasser_m3": round(w["wasser_m3_netto"] * (1 + w["mwst"]), 4),
         "grund_jahr": round(w["grund_monat_netto"] * 12 * (1 + w["mwst"]), 2), "schmutz_m3": w["schmutz_m3"],
         "niederschlag_m2_jahr": w["niederschlag_m2_jahr"], "quelle": "satzung"}
    neueste = next((r for r in reversed(rech) if r.get("bis") and r["bis"] >= w["ab"]), None)
    if neueste:
        if neueste.get("preis_m3_brutto"):
            t["wasser_m3"] = neueste["preis_m3_brutto"]
        if neueste.get("grund_jahr_brutto"):
            t["grund_jahr"] = neueste["grund_jahr_brutto"]
        if neueste.get("schmutz_m3_preis"):
            t["schmutz_m3"] = neueste["schmutz_m3_preis"]
        if neueste.get("niederschlag_m2_jahr"):
            t["niederschlag_m2_jahr"] = neueste["niederschlag_m2_jahr"]
        t["quelle"] = "rechnung"
    flaeche = versiegelt or next((r.get("niederschlag_m2") for r in reversed(rech) if r.get("niederschlag_m2")), None)
    t["versiegelt_m2"] = flaeche
    t["niederschlag_jahr"] = round((flaeche or 0) * t["niederschlag_m2_jahr"], 2) if flaeche else None
    t["m3_alles"] = round(t["wasser_m3"] + t["schmutz_m3"], 4)
    return t


def auswerten(belege: list[dict[str, Any]], eingaben: dict[str, Any], opt: dict[str, Any], heute_iso: str
              ) -> dict[str, Any]:
    heute = d(heute_iso)
    rech = abrechnungen(belege, eingaben.get("abrechnungen") or [], "wasser")
    staende = zaehlerstaende(belege, eingaben.get("zaehler") or [], None, "m³", "wasser")
    personen = int(opt.get("personen") or 0) or None
    tarif = tarif_aktuell(rech, float(opt.get("versiegelt") or 0) or None)
    jahre: list[dict[str, Any]] = []
    for r in rech:
        if not r.get("m3"):
            continue
        tage_ = r.get("tage") or 365
        if tage_ < 300:
            continue
        e = {"jahr": int(r["bis"][:4]), "m3": r["m3"], "gesamt": r.get("gesamt"), "wasser": r.get("wasser_brutto"),
             "schmutzwasser": r.get("schmutzwasser"), "niederschlag": r.get("niederschlag"), "von": r["von"],
             "bis": r["bis"], "quelle": "rechnung"}
        if e["gesamt"] and e["m3"]:
            verbrauchsteil = (e["wasser"] or 0) + (e["schmutzwasser"] or 0)
            e["preis_m3_alles"] = round(verbrauchsteil / e["m3"], 2) if verbrauchsteil else None
        if personen:
            e["liter_person_tag"] = round(e["m3"] * 1000 / tage_ / personen)
        jahre.append(e)
    # Vorjahresverbrauch laut Rechnung, wenn das Vorjahr selbst fehlt (ab 1.21.0)
    for r in rech:
        vor = int(r["bis"][:4]) - 1
        if r.get("vorjahr_m3") and (r.get("tage") or 0) >= 300 and not any(x["jahr"] == vor for x in jahre):
            e = {"jahr": vor, "m3": r["vorjahr_m3"], "quelle": "vorjahresangabe"}
            if personen:
                e["liter_person_tag"] = round(r["vorjahr_m3"] * 1000 / 365 / personen)
            jahre.append(e)
    # Zählerstände (von Hand) ergänzen Jahre ohne Rechnung
    segs = segmente(staende, [], "m3")
    for j in je_jahr(segs, heute):
        if j["vollstaendig"] and not any(x["jahr"] == j["jahr"] for x in jahre) and not j["laufend"]:
            e = {"jahr": j["jahr"], "m3": j["menge"], "quelle": "zaehler"}
            if personen:
                e["liter_person_tag"] = round(j["menge"] * 1000 / 365 / personen)
            jahre.append(e)
    jahre.sort(key=lambda x: x["jahr"])
    roll = rollierend(staende, heute) if staende else None
    letzte = [j["m3"] for j in jahre[-2:]]
    m3_jahr = (roll or {}).get("menge") or (round(sum(letzte) / len(letzte)) if letzte else None)
    prognose = None
    if m3_jahr:
        teile = {"trinkwasser": round(m3_jahr * tarif["wasser_m3"], 2),
                 "schmutzwasser": round(m3_jahr * tarif["schmutz_m3"], 2), "grundgebuehr": tarif["grund_jahr"],
                 "niederschlag": tarif.get("niederschlag_jahr") or 0}
        summe = round(sum(teile.values()), 2)
        prognose = {"m3_jahr": m3_jahr, "teile": teile, "kosten_jahr": summe, "monat": round(summe / 12, 2),
                    "quelle": "zaehler" if roll else "rechnungen"}
        if personen:
            prognose["liter_person_tag"] = round(m3_jahr * 1000 / 365 / personen)
    abschlag = None
    letzte_rg = rech[-1] if rech else None
    if letzte_rg and letzte_rg.get("abschlag_neu") and prognose:
        ab = letzte_rg["abschlag_neu"]
        diff = ab * 12 - prognose["kosten_jahr"]
        abschlag = {"abschlag": ab, "jahr": round(ab * 12, 2), "soll_jahr": prognose["kosten_jahr"],
                    "differenz_jahr": round(diff, 2),
                    "bewertung": "zu_hoch" if diff > 100 else "zu_niedrig" if diff < -100 else "passt",
                    "seit": letzte_rg.get("rechnungsdatum")}
    luecken = []
    if jahre:
        erstes = jahre[0]["jahr"]
        for j in range(erstes, heute.year):
            if not any(x["jahr"] == j for x in jahre):
                luecken.append(j)
    absetzung = None
    garten = float(opt.get("pool") or 0) + float(opt.get("garten") or 0)
    if garten > 0:
        ersparnis = garten * tarif["schmutz_m3"]
        einmal = WASSER["absetzung"]["einbau_eur"]
        absetzung = {"m3": garten, "ersparnis_jahr": round(ersparnis, 2), "kosten_einmalig": einmal,
                     "amortisation_jahre": round(einmal / ersparnis, 1) if ersparnis else None,
                     "eichung_jahre": WASSER["absetzung"]["eichung_jahre"], "text": WASSER["absetzung"]["text"]}
    richtwert = WASSER["liter_person_tag"]["wert"]
    return {"abrechnungen": rech, "zaehler": staende, "jahre": jahre, "tarif": tarif, "prognose": prognose,
            "abschlag": abschlag, "luecken": luecken, "absetzung": absetzung, "richtwert_liter": richtwert,
            "personen": personen, "letzte_rechnung": (letzte_rg or {}).get("bis"),
            "naechste_rechnung_erwartet": (f"{heute.year}-01-31" if heute.month <= 1 else f"{heute.year + 1}-01-31")}


def heute_jahr(heute: dt.date) -> int:
    return heute.year
