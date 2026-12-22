"""Strom: Abrechnungen, Zählerstände, Verträge, Verbrauch je Jahr, Kostenprognose, Abschlag, Wechsel und Fristen.

Eingaben sind die ausgelesenen Belege, Handeinträge und Werte aus Home Assistant. Alles bleibt nachvollziehbar:
Schätzungen sind als solche markiert und nennen ihre Annahmen.
"""

from __future__ import annotations

import datetime as dt
import re
from typing import Any

from .auslesen import zaehler_norm
from .hilfen import d, dokref, iso, monatsliste, plus_monate, plus_tage, runden, tage, ueberlappung
from .wissen import STROM

LUECKE_TAGE = 40


# ---------------------------------------------------------------- Abrechnungen

def _mehr_felder(a: dict[str, Any], b: dict[str, Any]) -> dict[str, Any]:
    """Zwei Fassungen derselben Rechnung zusammenführen (Paperless und Drive, Mail-Anhang).

    Weichen Menge oder Betrag ab, ist eine davon eine korrigierte Rechnung (z. B. nach eigener Ablesung statt
    Schätzung): dann gilt allein die neuere Fassung.
    """
    abweichend = any(a.get(k) and b.get(k) and abs(float(a[k]) - float(b[k])) > 0.5
                     for k in ("kwh", "m3", "brutto", "gesamt", "betrag"))
    datum_a, datum_b = str(a.get("rechnungsdatum") or ""), str(b.get("rechnungsdatum") or "")
    if abweichend and datum_a != datum_b:
        neuer, alt = (a, b) if datum_a > datum_b else (b, a)
        aus = {**neuer, "korrigiert": True, "ersetzt": alt.get("dokumente")}
    else:
        haupt, neben = (a, b) if len(a) >= len(b) else (b, a)
        aus = {**neben, **{k: v for k, v in haupt.items() if v is not None}}
    aus["dokumente"] = (a.get("dokumente") or []) + [x for x in (b.get("dokumente") or [])
                                                    if x not in (a.get("dokumente") or [])]
    return aus


def _vorrang(z: dict[str, Any]) -> tuple[bool, str, bool]:
    """Zwei Stände am selben Tag: eigene Eingabe vor dem neuesten Dokument (korrigierte Rechnung nach Ablesung)."""
    return (z.get("quelle") == "hand", str((z.get("dokument") or {}).get("datum") or ""),
            z.get("quelle") != "home_assistant")


def abrechnungen(belege: list[dict[str, Any]], hand: list[dict[str, Any]], sparte: str = "strom"
                 ) -> list[dict[str, Any]]:
    liste: dict[tuple[str, str], dict[str, Any]] = {}
    for b in belege:
        s = (b.get("sparten") or {}).get(sparte)
        if not s or not s.get("von") or not s.get("bis"):
            continue
        eintrag = {**s, "lieferant": b.get("lieferant"), "rechnungsdatum": b.get("datum"), "dokumente": [dokref(b)]}
        schluessel = (s["von"], s["bis"])
        liste[schluessel] = _mehr_felder(liste[schluessel], eintrag) if schluessel in liste else eintrag
    for h in hand:
        if h.get("sparte", "strom") != sparte or not h.get("von") or not h.get("bis"):
            continue
        eintrag = {k: v for k, v in h.items() if v not in (None, "")}
        menge = eintrag.pop("menge", None)
        if menge is not None:
            eintrag["kwh" if sparte in ("strom", "gas", "einspeisung") else "m3"] = menge
        eintrag.update({"quelle": "hand", "dokumente": []})
        liste[(h["von"], h["bis"])] = eintrag
    aus = sorted(liste.values(), key=lambda x: x["von"])
    for a in aus:
        a["tage"] = tage(a["von"], a["bis"])
        menge = a.get("kwh") if sparte != "wasser" else a.get("m3")
        brutto = a.get("brutto") if sparte != "wasser" else a.get("gesamt")
        if menge and a["tage"]:
            a["pro_tag"] = round(menge / a["tage"], 3)
        if menge and brutto and sparte in ("strom", "gas"):
            a["ct_effektiv"] = round(brutto / menge * 100, 2)
    return aus


# ---------------------------------------------------------------- Zählerstände

def _maske(nummer: str | None) -> re.Pattern[str] | None:
    """„1ABC00****5678“ → Muster für die vollständige Nummer."""
    if not nummer or "*" not in nummer:
        return None
    return re.compile(".*".join(re.escape(zaehler_norm(t) or "") for t in re.split(r"\*+", nummer)))


def zaehlerstaende(belege: list[dict[str, Any]], hand: list[dict[str, Any]], ha: dict[str, Any] | None,
                   einheit: str = "kWh", sparte: str = "strom") -> list[dict[str, Any]]:
    """Alle Stände einer Sparte, je Zähler in Reihen sortiert; Stände ohne Nummer werden passend zugeordnet."""
    roh: list[dict[str, Any]] = []
    for b in belege:
        for z in b.get("zaehler") or []:
            # Zählwerk 2.8.0 (Einspeisung) sitzt im selben Zähler wie der Bezug – nie mischen
            if (z.get("obis") == "2.8.0") != (sparte == "einspeisung"):
                continue
            if z.get("einheit") == einheit and z.get("datum") and z.get("stand") is not None:
                maske = "*" in str(z.get("zaehler") or "")  # Ableseportal zeigt nur einen Teil der Nummer
                e = {"datum": z["datum"], "stand": float(z["stand"]),
                     "zaehler": None if maske else zaehler_norm(z.get("zaehler")),
                     "nummer": z.get("zaehler"), "quelle": b.get("quelle"), "dokument": dokref(b)}
                if z.get("art"):
                    e["art"] = z["art"]
                roh.append(e)
    for h in hand:
        if h.get("sparte", "strom") == sparte and h.get("datum") and h.get("stand") is not None:
            roh.append({"datum": h["datum"], "stand": float(h["stand"]), "zaehler": zaehler_norm(h.get("zaehler")),
                        "nummer": h.get("zaehler"), "quelle": "hand", "id": h.get("id"),
                        **({"notiz": h["notiz"]} if h.get("notiz") else {})})
    if ha and ha.get("stand") is not None and ha.get("datum"):
        roh.append({"datum": ha["datum"], "stand": float(ha["stand"]), "zaehler": None, "nummer": None,
                    "quelle": "home_assistant", "entity": ha.get("entity")})
    roh.sort(key=lambda z: (z["datum"], z["stand"]))
    reihen: dict[str, list[dict[str, Any]]] = {}
    for z in [z for z in roh if z["zaehler"]]:
        reihen.setdefault(z["zaehler"], []).append(z)
    for z in [z for z in roh if not z["zaehler"]]:
        passend = None
        muster = _maske(z.get("nummer"))
        for nr, r in reihen.items():
            if muster and nr != "ohne_nummer" and not muster.fullmatch(nr):
                continue
            frueher = [x for x in r if x["datum"] <= z["datum"]]
            if not frueher:
                continue
            letzter = frueher[-1]
            tage_ = max(1, (d(z["datum"]) - d(letzter["datum"])).days)
            if letzter["stand"] <= z["stand"] and (z["stand"] - letzter["stand"]) / tage_ < 150:
                if passend is None or letzter["datum"] > passend[1]:
                    passend = (nr, letzter["datum"])
        nr = passend[0] if passend else "ohne_nummer"
        z["zaehler"] = nr
        reihen.setdefault(nr, []).append(z)
    aus = []
    for nr, r in reihen.items():
        nummern = [x["nummer"] for x in r if x.get("nummer")]
        nummern = [n for n in nummern if "*" not in n] or nummern
        anzeige = max(set(nummern), key=nummern.count) if nummern else None
        je_tag: dict[str, dict[str, Any]] = {}
        for z in r:
            alt = je_tag.get(z["datum"])
            if alt is None or _vorrang(z) > _vorrang(alt):
                if alt is not None and alt["stand"] != z["stand"]:
                    z = {**z, "ersetzt": alt["stand"]}
                je_tag[z["datum"]] = z
        for z in sorted(je_tag.values(), key=lambda x: x["datum"]):
            aus.append({**z, "zaehler": nr, "nummer": anzeige})
    aus.sort(key=lambda z: (z["datum"], z["zaehler"]))
    return aus


def _reihen(staende: list[dict[str, Any]]) -> dict[str, list[dict[str, Any]]]:
    r: dict[str, list[dict[str, Any]]] = {}
    for z in staende:
        r.setdefault(z["zaehler"], []).append(z)
    for v in r.values():
        v.sort(key=lambda z: (z["datum"], z["stand"]))
    return r


def segmente(staende: list[dict[str, Any]], rechnungen: list[dict[str, Any]], menge: str = "kwh"
             ) -> list[dict[str, Any]]:
    """Verbrauchsabschnitte mit Tagesrate: zuerst aus Zählerständen, Lücken aus Rechnungen."""
    segs: list[dict[str, Any]] = []
    for r in _reihen(staende).values():
        for a, b in zip(r, r[1:]):
            ta, tb = d(a["datum"]), d(b["datum"])
            if not ta or not tb or tb <= ta or b["stand"] < a["stand"]:
                continue
            von, bis = ta + dt.timedelta(days=1), tb
            segs.append({"von": von, "bis": bis, "menge": b["stand"] - a["stand"], "art": "zaehler"})
    segs = [s for s in segs if (s["bis"] - s["von"]).days < 800]
    for rg in rechnungen:
        von, bis = d(rg.get("von")), d(rg.get("bis"))
        m = rg.get(menge)
        if not von or not bis or not m:
            continue
        # nur die Tage, die keine Zählerstände abdecken
        frei = [(von, bis)]
        for s in [s for s in segs if s["art"] == "zaehler"]:
            neu = []
            for fv, fb in frei:
                if s["bis"] < fv or s["von"] > fb:
                    neu.append((fv, fb))
                    continue
                if s["von"] > fv:
                    neu.append((fv, s["von"] - dt.timedelta(days=1)))
                if s["bis"] < fb:
                    neu.append((s["bis"] + dt.timedelta(days=1), fb))
            frei = neu
        gesamt = (bis - von).days + 1
        for fv, fb in frei:
            t = (fb - fv).days + 1
            if t > 0:
                segs.append({"von": fv, "bis": fb, "menge": m * t / gesamt, "art": "rechnung"})
    segs.sort(key=lambda s: s["von"])
    for s in segs:
        s["rate"] = s["menge"] / max(1, (s["bis"] - s["von"]).days + 1)
    return segs


def je_jahr(segs: list[dict[str, Any]], heute: dt.date, extra: dict[int, float] | None = None
            ) -> list[dict[str, Any]]:
    """Verbrauch je Kalenderjahr aus Abschnitten (anteilig nach Tagen) mit Abdeckung."""
    if not segs:
        return []
    jahre: dict[int, dict[str, float]] = {}
    for s in segs:
        for j in range(s["von"].year, s["bis"].year + 1):
            t = ueberlappung(s["von"], s["bis"], dt.date(j, 1, 1), dt.date(j, 12, 31))
            if t:
                e = jahre.setdefault(j, {"menge": 0.0, "tage": 0})
                e["menge"] += s["rate"] * t
                e["tage"] += t
    for j, wert in (extra or {}).items():
        if j not in jahre:
            jahre[j] = {"menge": wert, "tage": 365, "aus": "vorjahresangabe"}
    aus = []
    for j in sorted(jahre):
        e = jahre[j]
        soll = (min(heute, dt.date(j, 12, 31)) - dt.date(j, 1, 1)).days + 1
        aus.append({"jahr": j, "menge": round(e["menge"]), "tage": int(min(e["tage"], soll)),
                    "vollstaendig": e["tage"] >= soll - 3, "laufend": j == heute.year,
                    "quelle": e.get("aus") or "zaehler/rechnung"})
    return aus


def stand_am(staende: list[dict[str, Any]], tag: dt.date, zaehler: str | None = None) -> float | None:
    """Zählerstand an einem Tag (linear zwischen zwei Ständen)."""
    for nr, r in _reihen(staende).items():
        if zaehler and nr != zaehler:
            continue
        for a, b in zip(r, r[1:]):
            ta, tb = d(a["datum"]), d(b["datum"])
            if ta <= tag <= tb and tb > ta:
                return a["stand"] + (b["stand"] - a["stand"]) * (tag - ta).days / (tb - ta).days
    return None


def rollierend(staende: list[dict[str, Any]], heute: dt.date) -> dict[str, Any] | None:
    """Verbrauch der letzten 365 Tage aus dem neuesten Zähler."""
    reihen = _reihen(staende)
    if not reihen:
        return None
    nr, r = max(reihen.items(), key=lambda x: x[1][-1]["datum"])
    letzter = r[-1]
    t_letzter = d(letzter["datum"])
    if (heute - t_letzter).days > 60:
        return None
    vor = t_letzter - dt.timedelta(days=365)
    alt = stand_am(staende, vor, nr)
    if alt is None:
        return None
    return {"menge": round(letzter["stand"] - alt), "von": iso(vor), "bis": letzter["datum"], "zaehler": nr}


def fortschreiben(staende: list[dict[str, Any]], stunden: dict[Any, float], heute: dt.date,
                  tz: dt.tzinfo | None = None) -> dict[str, Any] | None:
    """Heutiger Stand = letzter abgelesener Stand + Netzbezug laut Home-Assistant-Statistik seit dem Ablesetag.

    Es werden nur Differenzen genutzt – egal, ob Home Assistant den Zähler des Netzbetreibers oder einen
    eigenen Zähler (Wechselrichter, Smart Meter) misst.
    """
    if not staende or not stunden:
        return None
    nr, r = max(_reihen(staende).items(), key=lambda x: x[1][-1]["datum"])
    letzter = r[-1]
    tag = d(letzter["datum"])
    if not tag or tag >= heute or (heute - tag).days > 360:
        return None
    start = int(dt.datetime.combine(tag + dt.timedelta(days=1), dt.time(), tz or dt.timezone.utc).timestamp())
    werte = {int(h): float(v or 0) for h, v in stunden.items()}
    if min(werte) > start + 3600:  # die Statistik reicht nicht bis zum Ablesetag zurück
        return None
    menge = sum(v for h, v in werte.items() if h >= start)
    if menge <= 0 or menge / max(1, (heute - tag).days) > 150:
        return None
    return {"datum": iso(heute), "stand": round(letzter["stand"] + menge, 1), "zaehler": nr,
            "nummer": letzter.get("nummer"), "quelle": "home_assistant", "fortgeschrieben": True,
            "seit": letzter["datum"], "menge_seit": round(menge, 1)}


# ---------------------------------------------------------------- Verträge

def _vertragsdaten(belege: list[dict[str, Any]]) -> list[dict[str, Any]]:
    aus = []
    for b in belege:
        v = b.get("vertrag")
        if v:
            aus.append({**v, "lieferant": b.get("lieferant") or v.get("lieferant"), "dokument": dokref(b),
                        "belegdatum": b.get("datum")})
    return aus


def vertraege(rechnungen: list[dict[str, Any]], belege: list[dict[str, Any]], hand: list[dict[str, Any]],
              heute: dt.date) -> list[dict[str, Any]]:
    """Lieferzeiträume je Versorger aus Rechnungen, Vertragsbestätigungen und Handeinträgen."""
    belegstellen: list[dict[str, Any]] = []
    for r in rechnungen:
        if r.get("lieferant"):
            belegstellen.append({"lieferant": r["lieferant"], "von": r["von"], "bis": r["bis"], "art": "rechnung",
                                 "r": r})
    vdaten = _vertragsdaten(belege)
    for v in vdaten:
        if v.get("lieferant") and v.get("beginn"):
            belegstellen.append({"lieferant": v["lieferant"], "von": v["beginn"], "bis": v["beginn"], "art": "vertrag",
                                 "v": v})
    for h in hand:
        if h.get("sparte", "strom") == "strom" and h.get("lieferant") and h.get("beginn"):
            belegstellen.append({"lieferant": h["lieferant"], "von": h["beginn"], "bis": h.get("ende") or h["beginn"],
                                 "art": "hand", "h": h})
    belegstellen.sort(key=lambda x: (x["von"], x["bis"]))
    # Zusammenhängende Stücke desselben Versorgers (ohne fremden Versorger dazwischen) zusammenfassen
    stuecke: list[dict[str, Any]] = []
    for s in belegstellen:
        letztes = stuecke[-1] if stuecke else None
        if letztes and letztes["lieferant"] == s["lieferant"]:
            letztes["bis"] = max(letztes["bis"], s["bis"])
            letztes["belege"].append(s)
        else:
            stuecke.append({"lieferant": s["lieferant"], "von": s["von"], "bis": s["bis"], "belege": [s]})
    aus = []
    for i, st in enumerate(stuecke):
        naechstes = stuecke[i + 1] if i + 1 < len(stuecke) else None
        v = _vertrag_bauen(st, vdaten)
        if naechstes:
            v["bis"] = plus_tage(naechstes["von"], -1)
        else:
            ende_hand = next((b["h"].get("ende") for b in st["belege"] if b["art"] == "hand" and b["h"].get("ende")),
                             None)
            v["bis"] = ende_hand
        v["status"] = ("beendet" if v["bis"] and d(v["bis"]) < heute
                       else "kommend" if d(v["von"]) > heute else "aktiv")
        aus.append(v)
    for v in aus:
        _fristen_vertrag(v, heute)
    return aus


def _vertrag_bauen(st: dict[str, Any], vdaten: list[dict[str, Any]]) -> dict[str, Any]:
    v: dict[str, Any] = {"lieferant": st["lieferant"], "von": st["von"], "dokumente": [], "rechnungen": []}
    von, bis = st["von"], st["bis"]
    passende = [x for x in vdaten if x.get("lieferant") == st["lieferant"]
                and ((x.get("beginn") and von <= x["beginn"] <= bis)
                     or (not x.get("beginn") and x.get("belegdatum") and von <= x["belegdatum"] <= plus_tage(bis, 120)))]
    # Ältere Angaben zuerst, neuere (z. B. „aktuell gültiger Arbeitspreis“ auf der Rechnung) überschreiben
    for x in sorted(passende, key=lambda x: x.get("belegdatum") or x.get("beginn") or ""):
        for k, w in x.items():
            if k in ("dokument", "belegdatum", "lieferant") or w in (None, ""):
                continue
            v[k] = w
        if x.get("dokument") and x["dokument"] not in v["dokumente"]:
            v["dokumente"].append(x["dokument"])
    for s in st["belege"]:
        if s["art"] == "rechnung":
            r = s["r"]
            v["rechnungen"].append({k: r.get(k) for k in ("von", "bis", "kwh", "brutto", "ct_effektiv", "schluss",
                                                          "ergebnis", "abschlag_neu", "rechnungsdatum")})
            for doc in r.get("dokumente") or []:
                if doc not in v["dokumente"]:
                    v["dokumente"].append(doc)
            for k in ("ap_ct_brutto", "gp_monat_brutto", "ap_ct_netto"):
                if r.get(k) and not v.get(k):
                    v[k] = r[k]
        elif s["art"] == "hand":
            for k, w in s["h"].items():
                if w not in (None, "") and k not in ("id", "sparte"):
                    v[k] = w
            v["hand_id"] = s["h"].get("id")
    if v.get("beginn"):
        v["von"] = min(v["von"], v["beginn"])
    v["kwh"] = round(sum(r.get("kwh") or 0 for r in v["rechnungen"])) or None
    v["kosten"] = round(sum(r.get("brutto") or 0 for r in v["rechnungen"]), 2) or None
    letzte = max(v["rechnungen"], key=lambda r: r["bis"], default=None)
    if letzte and letzte.get("abschlag_neu"):
        v["abschlag_aktuell"] = letzte["abschlag_neu"]
        v["abschlag_seit"] = letzte.get("rechnungsdatum")
    if v.get("abschlag_eur") and not v.get("abschlag_aktuell"):
        v["abschlag_aktuell"] = v["abschlag_eur"]
    return v


def _fristen_vertrag(v: dict[str, Any], heute: dt.date) -> None:
    beginn = d(v.get("beginn") or v.get("von"))
    if not beginn:
        return
    if not v.get("preisgarantie_bis") and v.get("preisgarantie_monate"):
        v["preisgarantie_bis"] = iso(plus_monate(beginn, int(v["preisgarantie_monate"])) - dt.timedelta(days=1))
    if v.get("laufzeit_monate"):
        v["mindestlaufzeit_bis"] = iso(plus_monate(beginn, int(v["laufzeit_monate"])) - dt.timedelta(days=1))
    if v["status"] == "beendet":
        return
    frist = float(v.get("kuendigungsfrist_monate") or 1)
    ende = d(v.get("mindestlaufzeit_bis"))
    if ende and ende >= heute:
        v["naechstes_ende"] = iso(ende)
        v["kuendigen_bis"] = iso(plus_monate(ende + dt.timedelta(days=1), -int(round(frist))) - dt.timedelta(days=1))
    else:
        # Nach der Mindestlaufzeit: mit der Frist zum Monatsende kündbar (§ 309 Nr. 9 BGB)
        moegl = plus_monate(heute, int(round(frist)))
        v["naechstes_ende"] = iso(moegl)
        v["kuendigen_bis"] = iso(heute)
        v["monatlich_kuendbar"] = True
    pg = d(v.get("preisgarantie_bis"))
    if pg and pg >= heute:
        v["wechsel_ab"] = iso(max(heute, pg - dt.timedelta(days=60)))


def aktiver(vs: list[dict[str, Any]]) -> dict[str, Any] | None:
    aktiv = [v for v in vs if v["status"] == "aktiv"]
    return aktiv[-1] if aktiv else None


# ---------------------------------------------------------------- Kosten, Abschlag, Steuer, Schlussrechnung

def preis_am(vs: list[dict[str, Any]], tag: dt.date) -> tuple[float | None, float | None]:
    for v in vs:
        if d(v["von"]) <= tag <= (d(v.get("bis")) or dt.date.max):
            return v.get("ap_ct_brutto"), v.get("gp_monat_brutto")
    return None, None


def prognose(v: dict[str, Any] | None, kwh_jahr: float | None, heute: dt.date) -> dict[str, Any] | None:
    if not v or not v.get("ap_ct_brutto") or not kwh_jahr:
        return None
    ap, gp = v["ap_ct_brutto"], v.get("gp_monat_brutto") or 0
    jahr = kwh_jahr * ap / 100 + 12 * gp
    p: dict[str, Any] = {"kwh_jahr": round(kwh_jahr), "ap_ct": ap, "gp_monat": gp, "kosten_jahr": round(jahr, 2),
                         "monat": round(jahr / 12, 2), "ct_effektiv": round(jahr / kwh_jahr * 100, 2)}
    bonus = v.get("bonus_eur") or 0
    if bonus:
        p["bonus"] = bonus
        p["kosten_jahr1"] = round(jahr - bonus, 2)
        p["ct_effektiv_jahr1"] = round((jahr - bonus) / kwh_jahr * 100, 2)
    st = STROM["stromsteuer"]
    senkung_ct = round((st["bis_2026_ct"] - st["ab_2027_ct"]) * (1 + st["mwst"]), 4)
    ende = d(v.get("bis")) or dt.date.max
    if heute < d(st["ab"]) <= ende:
        p["steuer2027"] = {"ab": st["ab"], "bis": st["befristet_bis"], "senkung_ct": senkung_ct,
                           "ap_neu_ct": round(ap - senkung_ct, 4),
                           "ersparnis_jahr": round(kwh_jahr * senkung_ct / 100, 2),
                           "weitergabe_vertrag": bool(v.get("preisgarantie_steuern_ausgenommen"))}
    return p


def abschlag_pruefen(v: dict[str, Any] | None, p: dict[str, Any] | None) -> dict[str, Any] | None:
    if not v or not p or not v.get("abschlag_aktuell"):
        return None
    ab = float(v["abschlag_aktuell"])
    # Ein Bonus mit eigenem Auszahlungstermin wird überwiesen, nicht mit den Abschlägen verrechnet
    separat = bool(v.get("bonus_datum"))
    soll = p["kosten_jahr"] if separat else (p.get("kosten_jahr1") or p["kosten_jahr"])
    if p.get("steuer2027"):
        soll -= p["steuer2027"]["ersparnis_jahr"] * 10 / 12  # grob: der Großteil des Vertragsjahrs liegt 2027
    soll_monat = soll / 12
    diff = ab * 12 - soll
    a = {"abschlag": ab, "jahr": round(ab * 12, 2), "soll_jahr": round(soll, 2), "soll_monat": round(soll_monat, 2),
         "differenz_jahr": round(diff, 2), "bewertung": "passt"}
    if diff > max(120, soll * 0.1):
        a["bewertung"] = "zu_hoch"
    elif diff < -max(120, soll * 0.1):
        a["bewertung"] = "zu_niedrig"
    if separat and v.get("bonus_eur"):
        a["bonus_separat"] = {"betrag": v["bonus_eur"], "datum": v["bonus_datum"]}
    if v.get("abschlag_empfehlung"):
        a["empfehlung_versorger"] = v["abschlag_empfehlung"]
        a["empfehlung_jahr"] = round(v["abschlag_empfehlung"] * 12, 2)
    return a


def schlussrechnungen(vs: list[dict[str, Any]], staende: list[dict[str, Any]], heute: dt.date) -> list[dict[str, Any]]:
    """Beendete Verträge, deren letzte Rechnung das Lieferende nicht abdeckt: Frist und erwartetes Ergebnis."""
    aus = []
    for v in vs:
        if v["status"] != "beendet" or not v.get("bis"):
            continue
        ende = d(v["bis"])
        if heute - ende > dt.timedelta(days=400):
            continue
        letzte = max(v["rechnungen"], key=lambda r: r["bis"], default=None)
        if letzte and d(letzte["bis"]) >= ende - dt.timedelta(days=7):
            continue
        frist = ende + dt.timedelta(weeks=STROM["schlussrechnung_wochen"]["wert"])
        s: dict[str, Any] = {"lieferant": v["lieferant"], "lieferende": v["bis"], "frist": iso(frist),
                             "ueberfaellig": heute > frist,
                             "guthaben_frist": iso(frist + dt.timedelta(weeks=STROM["guthaben_wochen"]["wert"]))}
        start = d(letzte["bis"]) if letzte else d(v["von"]) - dt.timedelta(days=1)
        kwh = None
        a, b = stand_am(staende, start), stand_am(staende, ende)
        if a is None:
            a = next((z["stand"] for z in staende if d(z["datum"]) == start), None)
        if b is None:
            b = next((z["stand"] for z in staende if d(z["datum"]) in (ende, ende + dt.timedelta(days=1))), None)
        if a is not None and b is not None and b >= a:
            kwh = b - a
        if kwh is not None and v.get("ap_ct_brutto"):
            monate = (ende - start).days / 30.4375
            kosten = kwh * v["ap_ct_brutto"] / 100 + monate * (v.get("gp_monat_brutto") or 0)
            bezahlt, raten = _abschlaege_seit(v, letzte, start, ende)
            s.update({"kwh": round(kwh), "kosten": round(kosten, 2), "abschlaege": bezahlt, "raten": raten,
                      "ergebnis": round(kosten - bezahlt, 2) if bezahlt else None, "schaetzung": True})
            pg = d(v.get("preisgarantie_bis"))
            if pg and pg < ende:
                s["hinweis"] = (f"Preisgarantie endete am {pg.strftime('%d.%m.%Y')} – falls der Preis danach stieg, "
                                f"fällt die Rechnung etwas höher aus.")
        aus.append(s)
    return aus


def _abschlaege_seit(v: dict[str, Any], letzte: dict[str, Any] | None, start: dt.date, ende: dt.date
                     ) -> tuple[float, list[dict[str, Any]]]:
    """Abschläge, die zwischen letzter Rechnung und Lieferende fällig waren (jeweils zum Monatsersten)."""
    alt = v.get("abschlag_eur")
    neu = (letzte or {}).get("abschlag_neu")
    ab_neu = d((letzte or {}).get("rechnungsdatum"))
    raten = []
    for m in monatsliste(start + dt.timedelta(days=1), ende):
        tag = dt.date(int(m[:4]), int(m[5:]), 1)
        if not (start < tag <= ende):
            continue
        betrag = neu if (neu and ab_neu and tag > ab_neu) else (alt or neu)
        if betrag:
            raten.append({"monat": m, "betrag": betrag})
    return round(sum(r["betrag"] for r in raten), 2), raten


# ---------------------------------------------------------------- Kosten je Jahr und Preisverlauf

def _menge(segs: list[dict[str, Any]], von: dt.date, bis: dt.date) -> float:
    """Verbrauch zwischen zwei Tagen aus den Abschnitten (Tagesrate × gemeinsame Tage)."""
    return sum(s["rate"] * ueberlappung(s["von"], s["bis"], von, bis) for s in segs)


def _kosten_jahr(j: dict[str, Any], rech: list[dict[str, Any]], segs: list[dict[str, Any]], vs: list[dict[str, Any]],
                 heute: dt.date) -> dict[str, Any]:
    """Kosten eines Kalenderjahres.

    Rechnungen, die über den Jahreswechsel reichen, werden nach Verbrauch aufgeteilt (Arbeitspreis) und nach Tagen
    (Grundpreis) – ein Winterquartal kostet mehr als ein Sommerquartal. Tage ohne Rechnung werden mit dem
    Verbrauch des Tages und dem Preis des Vertrags gerechnet, der an dem Tag galt.
    """
    start, ende = dt.date(j["jahr"], 1, 1), dt.date(j["jahr"], 12, 31)
    kosten = 0.0
    belegt: list[tuple[dt.date, dt.date]] = []
    for r in rech:
        rv, rb = d(r.get("von")), d(r.get("bis"))
        if not r.get("brutto") or not rv or not rb:
            continue
        t = ueberlappung(rv, rb, start, ende)
        if not t:
            continue
        ganz = _menge(segs, rv, rb)
        teil = _menge(segs, max(rv, start), min(rb, ende))
        anteil = teil / ganz if ganz > 0 else t / max(1, r.get("tage") or tage(rv, rb))
        gp_tag = (r.get("gp_monat_brutto") or 0) * 12 / 365
        arbeit = max(0.0, r["brutto"] - gp_tag * (r.get("tage") or tage(rv, rb)))
        kosten += arbeit * anteil + gp_tag * t
        belegt.append((rv, rb))
    tage_schaetzung = 0
    tag = start
    while tag <= min(ende, heute):
        if not any(a <= tag <= b for a, b in belegt):
            ap, gp = preis_am(vs, tag)
            rate = next((s["rate"] for s in segs if s["von"] <= tag <= s["bis"]), None)
            if ap and rate is not None:
                kosten += rate * ap / 100 + (gp or 0) * 12 / 365
                tage_schaetzung += 1
        tag += dt.timedelta(days=1)
    if not kosten:
        return {}
    if belegt and not tage_schaetzung:
        art = "rechnung"
    elif belegt:
        art = "rechnung_und_schaetzung"
    else:
        art = "geschaetzt"
    return {"kosten": round(kosten, 2), "kosten_art": art, "tage_geschaetzt": tage_schaetzung}


def preisverlauf(vs: list[dict[str, Any]], rech: list[dict[str, Any]], heute_iso: str) -> list[dict[str, Any]]:
    """Arbeitspreis-Stufen: Verträge, genauer gemacht durch abweichende Preise aus Rechnungen (z. B. Preisänderung)."""
    preise = [{"von": v["von"], "bis": v.get("bis") or heute_iso, "lieferant": v["lieferant"], "ap_ct": v["ap_ct_brutto"],
               "gp_monat": v.get("gp_monat_brutto")} for v in vs if v.get("ap_ct_brutto") and v.get("von")]
    for r in sorted(rech, key=lambda x: x.get("von") or ""):
        if not r.get("ap_ct_brutto") or not r.get("von") or not r.get("bis"):
            continue
        rv, rb = r["von"], r["bis"]
        if any(p["von"] <= rv and rb <= p["bis"] and abs(p["ap_ct"] - r["ap_ct_brutto"]) < 0.05 for p in preise):
            continue
        neu = []
        for p in preise:
            if p["bis"] < rv or p["von"] > rb:
                neu.append(p)
                continue
            if p["von"] < rv:
                neu.append({**p, "bis": plus_tage(rv, -1)})
            if p["bis"] > rb:
                neu.append({**p, "von": plus_tage(rb, 1)})
        neu.append({"von": rv, "bis": rb, "lieferant": r.get("lieferant"), "ap_ct": r["ap_ct_brutto"],
                    "gp_monat": r.get("gp_monat_brutto"), "aus": "rechnung"})
        preise = neu
    return sorted(preise, key=lambda p: p["von"])


# ---------------------------------------------------------------- Gesamtauswertung

def auswerten(belege: list[dict[str, Any]], eingaben: dict[str, Any], ha: dict[str, Any], heute_iso: str,
              tz: dt.tzinfo | None = None) -> dict[str, Any]:
    heute = d(heute_iso)
    hand_abr = eingaben.get("abrechnungen") or []
    rech = abrechnungen(belege, hand_abr, "strom")
    staende = zaehlerstaende(belege, eingaben.get("zaehler") or [], None, "kWh", "strom")
    fort = fortschreiben(staende, ha.get("stunden_bezug") or {}, heute, tz)
    if fort:
        staende.append(fort)
        staende.sort(key=lambda z: (z["datum"], z["zaehler"]))
    vs = vertraege(rech, belege, eingaben.get("tarife") or [], heute)
    segs = segmente(staende, rech, "kwh")
    vorjahre = {}
    for r in rech:
        if r.get("vorjahr_kwh") and r.get("von"):
            vorjahre[int(r["von"][:4]) - 1] = r["vorjahr_kwh"]
    jahre = je_jahr(segs, heute, vorjahre)
    roll = rollierend(staende, heute)
    monate_ha = ha.get("monate") or {}
    letzte12 = sorted(monate_ha)[-13:-1] if len(monate_ha) >= 13 else []
    kwh_ha12 = round(sum((monate_ha[m].get("bezug") or 0) for m in letzte12)) if letzte12 else None
    akt = aktiver(vs)
    kwh_jahr = (roll or {}).get("menge") or kwh_ha12 or (akt or {}).get("jahresverbrauch_kalk")
    prog = prognose(akt, kwh_jahr, heute)
    ab = abschlag_pruefen(akt, prog)
    schluss = schlussrechnungen(vs, staende, heute)
    for j in jahre:
        j.update(_kosten_jahr(j, rech, segs, vs, heute))
        if j.get("kosten") and j["menge"]:
            j["ct_effektiv"] = round(j["kosten"] / j["menge"] * 100, 2)
    preise = preisverlauf(vs, rech, heute_iso)
    gv = STROM["grundversorgung"]
    vergleich = None
    if kwh_jahr:
        vergleich = {"kwh_jahr": round(kwh_jahr),
                     "grundversorgung": {"name": gv["name"], "ap_ct": gv["ap_ct"], "gp_monat": gv["gp_monat"],
                                         "kosten_jahr": round(kwh_jahr * gv["ap_ct"] / 100 + gv["gp_monat"] * 12, 2),
                                         "stand": gv["stand"]},
                     "destatis_ct": STROM["destatis_ct"]["wert"]}
    paragraph14a = next((b["paragraph14a"] for b in belege if b.get("paragraph14a")), None)
    return {
        "abrechnungen": rech, "zaehler": staende, "vertraege": vs, "aktuell": akt, "jahre": jahre,
        "rollierend": roll, "kwh_jahr": round(kwh_jahr) if kwh_jahr else None,
        "kwh_jahr_quelle": "zaehler" if roll else "home_assistant" if kwh_ha12 else "vertrag" if kwh_jahr else None,
        "prognose": prog, "abschlag": ab, "schlussrechnungen": schluss, "preise": preise, "vergleich": vergleich,
        "paragraph14a": paragraph14a,
        "segmente": [{"von": iso(s["von"]), "bis": iso(s["bis"]), "menge": round(s["menge"]), "art": s["art"]}
                     for s in segs][-40:],
    }


def runden_liste(xs: list[float | None]) -> list[float | None]:
    return [runden(x) for x in xs]
