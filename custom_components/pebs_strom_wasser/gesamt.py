"""Gesamtauswertung aus Belegen, Eingaben, Home-Assistant-Statistik und Börsenpreisen (ohne Home Assistant)."""

from __future__ import annotations

from typing import Any

from . import abgaben, auswertung, energie, markt, ordnung, statistik, strom, vorsorge, wasser, wissen, zaehler
from .hilfen import d


def belege_aus(daten: dict[str, Any]) -> list[dict[str, Any]]:
    """Gespeicherte Einträge (Quelle:ID → {meta, beleg}) in eine Liste ausgelesener Belege mit Herkunft."""
    belege = []
    for schluessel, eintrag in (daten.get("belege") or {}).items():
        if not eintrag.get("relevant") or not eintrag.get("beleg"):
            continue
        meta = eintrag.get("meta") or {}
        b = dict(eintrag["beleg"])
        b.update({"quelle": meta.get("quelle") or schluessel.split(":", 1)[0], "id": meta.get("id"),
                  "titel": meta.get("titel"), "url": meta.get("url"), "datum": b.get("datum") or meta.get("datum")})
        belege.append(b)
    return belege


def berechnen(k: dict[str, Any], daten: dict[str, Any], ha: dict[str, Any], spot: dict[int, float],
              version: str, stand: str) -> dict[str, Any]:
    heute = k["heute"]
    belege = belege_aus(daten)
    # Langzeitstatistik ohne Sprünge und Lücken (Zähler, die kurz 0 melden, verfälschen sonst alles)
    monate, verworfen = statistik.monate_bereinigen(ha.get("monate") or {})
    stunden, stunden_weg = statistik.stunden_bereinigen(ha.get("stunden_bezug") or {})
    ha = {**ha, "monate": monate, "stunden_bezug": stunden,
          "verworfen": {"monate": verworfen, "stunden": stunden_weg}}
    e = daten.get("eingaben") or {}
    opt = k["opt"]
    s = strom.auswerten(belege, e, ha, heute, k.get("tz"))
    en = energie.auswerten(ha, belege, e, s["vertraege"], heute)
    w = wasser.auswerten(belege, e, opt, heute)
    # Zähler 1.8.0, 2.8.0 und Wasser mit allen Ständen, Tageswerten und Prognose (ab 1.21.0)
    zl = zaehler.alle(s, en.get("einspeisung") or {}, w,
                      strom.zaehlerstaende(belege, e.get("zaehler") or [], None, "kWh", "einspeisung"), ha, heute,
                      strom.preis_am)
    ein_jahr = None
    for j in reversed(en["einspeisung"]["jahre"]):
        if j.get("betrag") and j.get("quelle") in ("abrechnung", "geschaetzt"):
            ein_jahr = j["betrag"]
            break
    export = daten.get("finanzguru") or None
    ab = abgaben.auswerten(belege, e, opt, heute, s.get("prognose"), w.get("prognose"), ein_jahr,
                           k.get("versicherungen_haus"), export)
    versorger = ((export or {}).get("versorger") or {}) if abgaben.export_frisch(export, d(heute)) else {}
    s["konto"] = versorger.get("strom")
    s["konto_gas"] = versorger.get("gas")
    w["konto"] = versorger.get("wasser")
    en.setdefault("einspeisung", {})["konto"] = versorger.get("einspeisung")
    v = vorsorge.auswerten(belege, e, opt, k.get("krypto"))
    o = ordnung.analysieren(daten["inventar"], heute, daten.get("ordnung_behalten"), daten.get("ordnung_ausnahmen")) \
        if daten.get("inventar") else None
    if o is not None:  # ab 1.15.0: Stand der Übersicht und gelöschte unbenutzte (zum Wiederherstellen)
        o.update(stand=daten.get("inventar_zeit"), geloescht=daten.get("ordnung_geloescht") or [])
    akt = s.get("aktuell") or {}
    dyn = markt.simulieren(ha.get("stunden_bezug") or {}, spot, opt["dyn_aufschlag"], opt["dyn_grundpreis"],
                           akt.get("ap_ct_brutto"), akt.get("gp_monat_brutto"), k.get("tz"))
    hs = auswertung.hinweise(s, en, w, ab, v, o, dyn, heute, opt, k.get("preis_helfer"))
    if versorger or ab["grundsteuer"].get("erstattungen"):
        hs += auswertung.konto_hinweise(s, w, ab, export)
    auswertung.antworten_anwenden(hs, daten.get("antworten") or {})
    fr = auswertung.fristen(s, en, w, ab, heute)
    kz = auswertung.kennzahlen(s, en, w, ab, v, o, hs, fr, heute)
    dokumente = sorted(({"quelle": b["quelle"], "id": b["id"], "titel": b.get("titel"), "url": b.get("url"),
                         "datum": b.get("datum"), "arten": b.get("arten"), "lieferant": b.get("lieferant")}
                        for b in belege), key=lambda x: x.get("datum") or "", reverse=True)
    return {
        "version": version, "stand": stand, "heute": heute,
        "kennzahlen": kz, "hinweise": hs, "fristen": fr, "strom": s, "energie": en, "wasser": w, "zaehler": zl,
        "abgaben": ab,
        "finanzguru": {"stand": export.get("stand"), "datei": str(export.get("pfad") or "").rsplit("/", 1)[-1],
                       "buchungen": export.get("anzahl"), "konten": [x.get("name") for x in export.get("konten") or []]}
        if export else None,
        "vorsorge": v, "ordnung": o, "dynamisch": dyn, "dokumente": dokumente[:200],
        "eingaben": {x: e.get(x) for x in ("tarife", "zaehler", "abrechnungen", "grundsteuer")},
        "quellen_ha": ha.get("quellen"), "tabellen": wissen.tabellen_fuer_karte(),
        "texte": {"strom": wissen.STROM_TIPPS, "grundsteuer_schritte": wissen.GRUNDSTEUER_SCHRITTE,
                  "grundsteuer_tipps": wissen.GRUNDSTEUER_TIPPS},
        "quellen": {q: wissen.quelle(q) for q in wissen.Q}, "stand_wissen": wissen.STAND_WISSEN,
    }
