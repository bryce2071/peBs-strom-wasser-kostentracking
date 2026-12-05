"""Heizung & PV: Monats- und Jahreswerte aus Home Assistant, Einspeisung, Wärmepumpe gegen Gas, Wallbox, Förderung."""

from __future__ import annotations

import datetime as dt
from typing import Any

from .hilfen import d, dokref, iso, plus_monate
from .strom import abrechnungen, preis_am
from .wissen import EEG

GAS_WIRKUNGSGRAD = 0.92  # Brennwertkessel, bezogen auf den abgerechneten Brennwert


def _monate(ha_monate: dict[str, dict[str, float]], vs: list[dict[str, Any]], ct_einspeisung: float | None
            ) -> list[dict[str, Any]]:
    aus = []
    for m in sorted(ha_monate):
        w = ha_monate[m]
        bezug, ein, pv = w.get("bezug"), w.get("einspeisung"), w.get("pv")
        laden, entladen = w.get("laden") or 0, w.get("entladen") or 0
        e: dict[str, Any] = {"monat": m, **{k: round(v, 1) for k, v in w.items() if v is not None}}
        if bezug is not None and pv is not None and ein is not None:
            verlust = max(0.0, laden - entladen)
            verbrauch = bezug + pv - ein - verlust
            # mehr Einspeisung als Erzeugung oder negativer Verbrauch: die Zähler passen in dem Monat nicht zusammen
            if ein <= pv * 1.02 + 5 and verbrauch > 0:
                eigen = max(0.0, pv - ein - verlust)
                e.update({"verbrauch": round(verbrauch, 1), "eigen": round(eigen, 1),
                          "autarkie": round(1 - bezug / verbrauch, 3),
                          "eigenquote": round(eigen / pv, 3) if pv > 0 else None})
            else:
                e["unstimmig"] = True
        if w.get("wp_strom") and w.get("wp_waerme") and 1.5 <= w["wp_waerme"] / w["wp_strom"] <= 7:
            e["jaz"] = round(w["wp_waerme"] / w["wp_strom"], 2)
        tag = dt.date(int(m[:4]), int(m[5:]), 15)
        ap, gp = preis_am(vs, tag)
        if ap and bezug is not None:
            e["kosten_bezug"] = round(bezug * ap / 100 + (gp or 0), 2)
            e["ap_ct"] = ap
            if e.get("eigen") is not None:
                e["ersparnis_eigen"] = round(e["eigen"] * ap / 100, 2)
            if w.get("wp_strom"):
                e["kosten_wp"] = round(w["wp_strom"] * ap / 100, 2)
            if w.get("wallbox"):
                e["kosten_wallbox"] = round(w["wallbox"] * ap / 100, 2)
        if ct_einspeisung and ein is not None:
            e["erloes"] = round(ein * ct_einspeisung / 100, 2)
        aus.append(e)
    return aus


def _summe(monate: list[dict[str, Any]], felder: tuple[str, ...], mindest: int = 0) -> dict[str, Any]:
    """Summen je Feld; mit ``mindest`` nur, wenn so viele Monate verwertbare Werte haben (sonst None)."""
    s: dict[str, Any] = {}
    gueltig: dict[str, int] = {}
    for f in felder:
        # PV-Erzeugung nur aus Monaten, in denen Bezug, PV und Einspeisung zusammenpassen: ist mehr eingespeist
        # als erzeugt, ist die PV-Statistik des Monats unvollständig
        werte = [m[f] for m in monate if m.get(f) is not None and not (f == "pv" and m.get("unstimmig"))]
        if f == "pv" and any("verbrauch" in m or m.get("unstimmig") for m in monate):
            werte = [m["pv"] for m in monate if m.get("verbrauch") is not None]
        gueltig[f] = len(werte)
        s[f] = round(sum(werte), 1) if werte and len(werte) >= mindest else None
    # Autarkie und Eigenverbrauch nur aus Monaten, in denen Bezug, PV und Einspeisung zusammenpassen
    stimmig = [m for m in monate if m.get("verbrauch") is not None]
    if stimmig and len(stimmig) >= mindest:
        verbrauch = sum(m["verbrauch"] for m in stimmig)
        bezug = sum(m["bezug"] for m in stimmig)
        pv = sum(m["pv"] for m in stimmig)
        eigen = sum(m["eigen"] for m in stimmig)
        s["autarkie"] = round(1 - bezug / verbrauch, 3) if verbrauch > 0 else None
        s["eigenquote"] = round(eigen / pv, 3) if pv > 0 else None
    else:
        s["verbrauch"] = s["eigen"] = s["ersparnis_eigen"] = s["autarkie"] = s["eigenquote"] = None
    # Arbeitszahl nur aus Monaten, in denen Strom und Wärme der Wärmepumpe vorliegen
    wp = [m for m in monate if m.get("jaz")]
    if wp and len(wp) >= mindest:
        s["jaz"] = round(sum(m["wp_waerme"] for m in wp) / sum(m["wp_strom"] for m in wp), 2)
    s["monate_gueltig"] = gueltig
    s["monate_stimmig"] = len(stimmig)
    return s


FELDER = ("bezug", "einspeisung", "pv", "verbrauch", "eigen", "wp_strom", "wp_waerme", "wallbox", "kosten_bezug",
          "ersparnis_eigen", "kosten_wp", "kosten_wallbox", "erloes", "laden", "entladen")


def auswerten(ha: dict[str, Any], belege: list[dict[str, Any]], eingaben: dict[str, Any], vs: list[dict[str, Any]],
              heute_iso: str) -> dict[str, Any]:
    heute = d(heute_iso)
    # Einspeisung
    ein_rg = abrechnungen(belege, eingaben.get("abrechnungen") or [], "einspeisung")
    ct_mittel = None
    letzte = ein_rg[-1] if ein_rg else None
    for r in reversed(ein_rg):
        if r.get("betrag") and r.get("kwh"):
            netto = r["betrag"] / (1 + (r.get("ust") or 0) / 100)
            ct_mittel = round(netto / r["kwh"] * 100, 3)
            break
    if not ct_mittel and letzte and letzte.get("kwp"):
        kwp = letzte["kwp"]
        s1 = EEG["stufen"][0]
        anteil1 = min(kwp, s1["bis_kwp"]) / kwp
        ct_mittel = round(anteil1 * s1["ct"] + (1 - anteil1) * EEG["stufen"][1]["ct"], 3)
    ibn = next((r.get("inbetriebnahme") for r in ein_rg if r.get("inbetriebnahme")), None)
    ein_jahre: dict[int, dict[str, Any]] = {}
    for r in ein_rg:
        j = int(r["bis"][:4])
        e = ein_jahre.setdefault(j, {"jahr": j, "kwh": 0.0, "betrag": 0.0, "quelle": "abrechnung"})
        e["kwh"] += r.get("kwh") or 0
        e["betrag"] += r.get("betrag") or 0
    monate = _monate(ha.get("monate") or {}, vs, ct_mittel)
    for j in sorted({int(m["monat"][:4]) for m in monate}):
        if j not in ein_jahre and ct_mittel:
            kwh = sum(m.get("einspeisung") or 0 for m in monate if m["monat"].startswith(str(j)))
            if kwh:
                ein_jahre[j] = {"jahr": j, "kwh": round(kwh), "betrag": round(kwh * ct_mittel / 100, 2),
                                "quelle": "geschaetzt" if j < heute.year else "laufend"}
    einspeisung = {
        "abrechnungen": ein_rg, "jahre": [ein_jahre[j] for j in sorted(ein_jahre)], "ct_mittel": ct_mittel,
        "kwp": next((r.get("kwp") for r in reversed(ein_rg) if r.get("kwp")), None), "inbetriebnahme": ibn,
        "eeg_ende": f"{int(ibn[:4]) + EEG['jahre']}-12-31" if ibn else None,
        "abschlag": (letzte or {}).get("abschlag_neu"), "ust": (letzte or {}).get("ust"),
    }
    # Jahre und die letzten 12 vollen Monate
    jahre = []
    for j in sorted({int(m["monat"][:4]) for m in monate}):
        ms = [m for m in monate if m["monat"].startswith(str(j))]
        jahre.append({"jahr": j, "monate": len(ms), **_summe(ms, FELDER)})
    voll = [m for m in monate if m["monat"] < heute.strftime("%Y-%m")][-12:]
    letzte12 = _summe(voll, FELDER, mindest=10) if len(voll) == 12 else None
    # Gas (vor der Wärmepumpe) und Vergleich je Heizperiode (Oktober bis September)
    gas_rg = abrechnungen(belege, eingaben.get("abrechnungen") or [], "gas")
    gas_preis = None
    for r in reversed(gas_rg):
        if r.get("kwh") and r.get("brutto") and r["tage"] > 300:
            gas_preis = round(r["brutto"] / r["kwh"] * 100, 2)
            break
    perioden: list[dict[str, Any]] = []
    for r in gas_rg:
        if r["tage"] > 300:
            perioden.append({"periode": f"{r['von'][:4]}/{r['bis'][2:4]}", "art": "gas", "kwh": r.get("kwh"),
                             "kosten": r.get("brutto"), "von": r["von"], "bis": r["bis"]})
    if monate:
        start = int(monate[0]["monat"][:4])
        for j in range(start - 1, heute.year + 1):
            ms = [m for m in monate if f"{j}-10" <= m["monat"] <= f"{j + 1}-09" and m["monat"] < heute.strftime("%Y-%m")]
            # nur Heizperioden, in denen jeder Monat Strom und Wärme der Wärmepumpe hat – Lücken würden die
            # Wärmepumpe billiger aussehen lassen, als sie ist
            if len(ms) < 3 or not all(m.get("jaz") for m in ms):
                continue
            s = _summe(ms, ("wp_strom", "wp_waerme", "kosten_wp"))
            p: dict[str, Any] = {"periode": f"{j}/{str(j + 1)[2:]}", "art": "waermepumpe", "monate": len(ms),
                                 "kwh_strom": s["wp_strom"], "kwh_waerme": s["wp_waerme"], "kosten": s["kosten_wp"],
                                 "jaz": s.get("jaz"), "laufend": len(ms) < 12}
            if gas_preis and s.get("wp_waerme"):
                gas_kwh = s["wp_waerme"] / GAS_WIRKUNGSGRAD
                p["gas_gleichwertig_kwh"] = round(gas_kwh)
                p["gas_gleichwertig_kosten"] = round(gas_kwh * gas_preis / 100, 2)
                if s.get("kosten_wp"):
                    p["ersparnis"] = round(p["gas_gleichwertig_kosten"] - s["kosten_wp"], 2)
            perioden.append(p)
    wp = None
    wp_monate = [m for m in voll if m.get("jaz")] if len(voll) == 12 else []
    if len(wp_monate) >= 10:
        # Strom, Wärme und Kosten aus denselben Monaten, damit Arbeitszahl und Vergleich zusammenpassen
        strom_wp = round(sum(m["wp_strom"] for m in wp_monate), 1)
        waerme_wp = round(sum(m["wp_waerme"] for m in wp_monate), 1)
        mit_preis = [m for m in wp_monate if m.get("kosten_wp") is not None]
        kosten_wp = round(sum(m["kosten_wp"] for m in mit_preis), 2) if len(mit_preis) == len(wp_monate) else None
        wp = {"strom_12m": strom_wp, "waerme_12m": waerme_wp, "jaz_12m": round(waerme_wp / strom_wp, 2),
              "monate": len(wp_monate), "kosten_12m": kosten_wp, "gas_preis_ct": gas_preis,
              "hinweis": "Kosten mit dem vollen Strompreis gerechnet – der Anteil aus PV und Speicher ist in "
                         "Wirklichkeit günstiger."}
        if gas_preis:
            wp["gas_gleichwertig_kosten"] = round(waerme_wp / GAS_WIRKUNGSGRAD * gas_preis / 100, 2)
            if kosten_wp is not None:
                wp["ersparnis_12m"] = round(wp["gas_gleichwertig_kosten"] - kosten_wp, 2)
    # Förderung (KfW) und § 14a
    kfw = None
    for b in belege:
        if b.get("kfw"):
            kfw = {**b["kfw"], "dokument": dokref(b)}
    p14a = next((b["paragraph14a"] for b in belege if b.get("paragraph14a")), None)
    wallbox = None
    if letzte12 and letzte12.get("wallbox"):
        wallbox = {"kwh_12m": letzte12["wallbox"], "kosten_12m": letzte12.get("kosten_wallbox"),
                   "km_12m": round(letzte12["wallbox"] / 0.18) if letzte12["wallbox"] else None,
                   "annahme": "18 kWh je 100 km"}
    return {"monate": monate[-36:], "jahre": jahre, "letzte12": letzte12, "einspeisung": einspeisung,
            "gas": {"abrechnungen": gas_rg, "preis_ct": gas_preis}, "heizperioden": perioden, "waermepumpe": wp,
            "wallbox": wallbox, "kfw": kfw, "paragraph14a": p14a, "stand": iso(heute),
            "naechste_jahre": iso(plus_monate(heute, 12)), "verworfen": ha.get("verworfen") or {}}
