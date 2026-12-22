"""Zähler 1.8.0 (Bezug), 2.8.0 (Einspeisung) und Wasser: alle Stände, Tageswerte, Auswertung und Prognose
(ohne Home Assistant, ab 1.21.0).

Aus Ablesungen, Rechnungen und Home-Assistant-Statistik entsteht eine lückenlose Tagesreihe. Jeder Tag trägt seine
Herkunft: ``m`` gemessen (Sensor am Zähler selbst), ``r`` rekonstruiert (Menge zwischen zwei Ablesungen, nach einem
Vergleichszähler auf die Tage verteilt), ``s`` nach Jahreszeit geschätzt. Die Prognose rechnet mit mittleren
Tageswerten je Kalendermonat – ein Wintermonat wird nie aufs ganze Jahr hochgerechnet.
"""

from __future__ import annotations

import datetime as dt
import math
from calendar import monthrange
from statistics import median
from typing import Any

from .hilfen import d, iso

TAG = dt.timedelta(days=1)
# Mittlerer Verlauf über das Jahr (Januar bis Dezember, Mittel 1), solange eigene Tageswerte fehlen
PROFILE = {
    "bezug": [2.0, 1.75, 1.25, 0.75, 0.5, 0.35, 0.3, 0.35, 0.5, 0.95, 1.5, 1.85],  # Wärmepumpe und PV
    "haushalt": [1.15, 1.12, 1.05, 0.97, 0.92, 0.9, 0.88, 0.9, 0.94, 1.0, 1.06, 1.11],  # ohne beides
    "einspeisung": [0.25, 0.5, 0.95, 1.35, 1.6, 1.7, 1.7, 1.5, 1.1, 0.65, 0.35, 0.2],
    "wasser": [0.95, 0.95, 0.96, 1.0, 1.05, 1.1, 1.1, 1.07, 1.0, 0.96, 0.93, 0.93],
}
JAHRESZEIT = {1: "winter", 2: "winter", 3: "uebergang", 4: "uebergang", 5: "sommer", 6: "sommer", 7: "sommer",
              8: "sommer", 9: "sommer", 10: "uebergang", 11: "winter", 12: "winter"}
# mehr am Tag schafft ein Einfamilienhaus nicht (kWh bzw. m³)
GRENZE_TAG = {"bezug": 250.0, "einspeisung": 200.0, "wasser": 15.0}
# so weit darf ein Sensor vom abgelesenen Stand abweichen und gilt noch als derselbe Zähler
GLEICH = {"bezug": 150.0, "einspeisung": 150.0, "wasser": 3.0}
VERHAELTNIS_MAX = 1.7  # passt eine Ablesung schlechter als um diesen Faktor zum Vergleichszähler, war sie geschätzt
VERHAELTNIS_GEEICHT = 1.4  # mit angeglichenem Vergleichszähler reicht weniger
FENSTER_TAGE = 1130  # für die mittleren Werte: gut drei Jahre, neuere zählen mehr
STREUUNG = {"bezug": 0.2, "einspeisung": 0.12, "wasser": 0.12}  # solange nur ein Jahr vorliegt
TAGE_KARTE = 800

Tage = dict[dt.date, tuple[float, str]]


# ---------------------------------------------------------------- Bausteine

def bereinigen(roh: dict[str, float] | None, grenze: float) -> dict[dt.date, float]:
    """Tagesendstände eines Sensors: 0, Rücksprünge und unmögliche Sprünge fallen weg; ein neuer Zähler beginnt neu."""
    aus: dict[dt.date, float] = {}
    letzter: tuple[dt.date, float] | None = None
    weg: list[tuple[dt.date, float]] = []
    for tag, wert in sorted((d(k), float(v)) for k, v in (roh or {}).items() if v is not None and float(v) > 0):
        if letzter is None or 0 <= wert - letzter[1] <= grenze * (tag - letzter[0]).days + 1:
            aus[tag] = wert
            letzter, weg = (tag, wert), []
            continue
        weg.append((tag, wert))
        if len(weg) >= 5 and all(b[1] >= a[1] for a, b in zip(weg, weg[1:])):
            aus = dict(weg)  # neuer Zähler: nur die neue Reihe zählt
            letzter, weg = weg[-1], []
    return aus


def _zuwachs(reihe: dict[dt.date, float]) -> dict[dt.date, float]:
    """Tageswerte aus Tagesendständen; kurze Lücken (bis 3 Tage) gleichmäßig verteilt."""
    aus: dict[dt.date, float] = {}
    tage = sorted(reihe)
    for a, b in zip(tage, tage[1:]):
        n = (b - a).days
        if n <= 3:
            for i in range(1, n + 1):
                aus[a + i * TAG] = (reihe[b] - reihe[a]) / n
    return aus


def eichen(zuwachs: dict[dt.date, float], echt: dict[dt.date, float]) -> tuple[dict[dt.date, float], bool]:
    """Vergleichszähler an den echten angleichen: Tageswert = Sockel + Faktor × Vergleich, aus gemeinsamen Wochen.

    Ein Smart Meter mit falsch sitzendem Wandler zählt nicht nur um einen Faktor zu wenig, sondern verliert kleine
    Leistungen ganz – ohne Sockel kämen Sommertage fast auf 0.
    """
    paare = []
    gemeinsam = sorted(t for t in echt if t in zuwachs)
    for i in range(0, len(gemeinsam) - 6, 7):
        woche = gemeinsam[i:i + 7]
        paare.append((sum(zuwachs[t] for t in woche) / 7, sum(echt[t] for t in woche) / 7))
    if len(paare) < 8:
        return zuwachs, False
    mx, my = (sum(p[i] for p in paare) / len(paare) for i in (0, 1))
    sxx = sum((x - mx) ** 2 for x, _ in paare)
    faktor = sum((x - mx) * (y - my) for x, y in paare) / sxx if sxx > 0 else 0
    if faktor <= 0:
        return zuwachs, False
    sockel = my - faktor * mx
    if sockel < 0:  # weniger als nichts gibt es nicht: dann nur der Faktor
        sockel, faktor = 0.0, my / mx
    return {t: sockel + faktor * w for t, w in zuwachs.items()}, True


def _summe(zuwachs: dict[dt.date, float], a: dt.date, b: dt.date) -> float | None:
    """Menge des Vergleichszählers nach Tag a bis einschließlich Tag b – None, wenn über 20 % der Tage fehlen."""
    n = (b - a).days
    if n <= 0:
        return None
    werte = [zuwachs[t] for t in (a + i * TAG for i in range(1, n + 1)) if t in zuwachs]
    return sum(werte) / len(werte) * n if len(werte) >= 0.8 * n else None


def _verteilen(tage: Tage, a: dt.date, b: dt.date, menge: float, zuwachs: dict[dt.date, float], profil: list[float]
               ) -> None:
    n = (b - a).days
    alle = [a + i * TAG for i in range(1, n + 1)]
    gesamt = _summe(zuwachs, a, b)
    if gesamt and gesamt > 0:
        mittel = gesamt / n
        gewicht, art = [zuwachs.get(t, mittel) for t in alle], "r"
    else:
        gewicht, art = [profil[t.month - 1] for t in alle], "s"
    s = sum(gewicht) or 1
    for t, g in zip(alle, gewicht):
        tage[t] = (menge * g / s, art)


def verdaechtige(punkte: list[dict[str, Any]], zuwachs: dict[dt.date, float], grenze: float = VERHAELTNIS_MAX
                 ) -> dict[str, str]:
    """Ablesungen aus Rechnungen, die geschätzt sein müssen: Datum → Grund.

    Zwischen zwei Ablesungen steht der Vergleichszähler in einem etwa festen Verhältnis zum echten. Liegt dieses
    Verhältnis vor und nach einer Ablesung weit auseinander, stimmt sie nicht. Was selbst abgelesen wurde, bleibt.
    """
    ps = list(punkte)
    aus: dict[str, str] = {}
    while len(ps) > 2:
        bester: tuple[float, int] | None = None
        for i in range(1, len(ps) - 1):
            if ps[i].get("sicher"):
                continue
            v = []
            for x, y in ((ps[i - 1], ps[i]), (ps[i], ps[i + 1])):
                g = _summe(zuwachs, x["tag"], y["tag"])
                v.append((y["stand"] - x["stand"]) / g if g and g > 0 else None)
            if v[0] is None or v[1] is None:
                continue
            f = math.inf if min(v) <= 0 else max(v) / min(v)
            if ps[i].get("art") == "geschaetzt":
                f = math.inf
            if f > grenze and (bester is None or f > bester[0]):
                bester = (f, i)
        if bester is None:
            return aus
        p = ps.pop(bester[1])
        aus[iso(p["tag"])] = "geschaetzt" if p.get("art") == "geschaetzt" else "passt_nicht"
    return aus


# ---------------------------------------------------------------- Tagesreihe

def tagesreihe(sparte: str, staende: list[dict[str, Any]], sensor_roh: dict[str, float] | None,
               vergleich_roh: dict[str, float] | None, zeitraeume: list[dict[str, Any]], heute: dt.date
               ) -> dict[str, Any]:
    """Tageswerte aus allen Quellen. ``zeitraeume`` (von, bis, menge) füllen Tage ohne Zählerstände (Rechnungen)."""
    grenze = GRENZE_TAG[sparte]
    sensor = bereinigen(sensor_roh, grenze)
    vergleich = _zuwachs(bereinigen(vergleich_roh, grenze))
    reihen: dict[str, list[dict[str, Any]]] = {}
    for z in staende:
        tag = d(z.get("datum"))
        if tag and tag <= heute and not z.get("fortgeschrieben"):
            reihen.setdefault(z["zaehler"], []).append({**z, "tag": tag})
    for r in reihen.values():
        r.sort(key=lambda z: z["tag"])
    neu = max(reihen, key=lambda nr: reihen[nr][-1]["tag"]) if reihen else None
    # Misst der Sensor denselben Zähler? Nur dann gilt sein absoluter Stand, sonst nur sein Verlauf.
    abstand = [sensor[z["tag"]] - z["stand"] for z in (reihen.get(neu) or [])
               if z["tag"] in sensor and z.get("art") != "geschaetzt"]
    gleich = bool(abstand) and abs(median(abstand)) <= GLEICH[sparte]
    if sensor and not gleich and len(sensor) > len(vergleich):
        vergleich = {**vergleich, **_zuwachs(sensor)}
    geeicht = False
    if gleich and vergleich:
        vergleich, geeicht = eichen(vergleich, _zuwachs(sensor))
    erster_vergleich = min(vergleich) if vergleich else min(sensor) if sensor else None
    tage: Tage = {}
    auffaellig: dict[tuple[str, str], str] = {}
    for nr, r in reihen.items():
        ps = [{"tag": z["tag"], "stand": z["stand"], "art": z.get("art"), "sicher": z.get("art") == "kunde"
               or z.get("quelle") == "hand", "sensor": False} for z in r]
        if gleich and nr == neu:
            nah = {t + i * TAG for t in sensor for i in (-1, 0, 1)}
            anfang = min(sensor)
            ps = [p for p in ps if p["tag"] not in nah]
            ps += [{"tag": t, "stand": w, "sensor": True, "sicher": True} for t, w in sensor.items()
                   if t >= r[0]["tag"] and t <= heute]
            ps.sort(key=lambda p: p["tag"])
            pruefen = [p for p in ps if not p["sensor"] or p["tag"] == anfang]
        else:
            pruefen = ps
        weg = verdaechtige(pruefen, vergleich, VERHAELTNIS_GEEICHT if geeicht else VERHAELTNIS_MAX)
        for tag, grund in weg.items():
            auffaellig[(nr, tag)] = grund
        ps = [p for p in ps if p["sensor"] or iso(p["tag"]) not in weg]
        for a, b in zip(ps, ps[1:]):
            menge, n = b["stand"] - a["stand"], (b["tag"] - a["tag"]).days
            if menge < 0 or n <= 0 or n > 1200:
                continue
            if a["sensor"] and b["sensor"] and n <= 3:
                for i in range(1, n + 1):
                    tage[a["tag"] + i * TAG] = (menge / n, "m")
            else:
                alt = erster_vergleich and b["tag"] < erster_vergleich and sparte == "bezug"
                _verteilen(tage, a["tag"], b["tag"], menge, vergleich, PROFILE["haushalt" if alt else sparte])
    # nach der letzten Ablesung mit dem Verlauf eines anderen Zählers weiter (Verhältnis aus der Zeit davor)
    if neu and not gleich and vergleich:
        letzter = reihen[neu][-1]["tag"]
        gemeinsam = [t for t in tage if t in vergleich and (letzter - t).days <= 400]
        basis = sum(vergleich[t] for t in gemeinsam)
        faktor = sum(tage[t][0] for t in gemeinsam) / basis if basis > 0 else 1.0
        for t, w in vergleich.items():
            if letzter < t <= heute:
                tage[t] = (w * faktor, "r")
    for z in zeitraeume:
        von, bis = d(z.get("von")), d(z.get("bis"))
        if not von or not bis or not z.get("menge") or bis < von:
            continue
        ganz: Tage = {}
        alt = erster_vergleich is None or bis < erster_vergleich
        _verteilen(ganz, von - TAG, bis, z["menge"], {}, PROFILE["haushalt" if alt and sparte == "bezug" else sparte])
        for t, w in ganz.items():
            if t <= heute:
                tage.setdefault(t, w)
    return {"tage": tage, "gleich": gleich, "auffaellig": auffaellig, "neu": neu, "reihen": reihen, "sensor": sensor,
            "geeicht": geeicht}


def wechsel_annehmen(erg: dict[str, Any], sparte: str) -> dict[str, Any] | None:
    """Neuer Zähler mit nur einer Ablesung: Einbau bei Stand 0 annehmen und den Tag aus dem Verbrauch davor schätzen."""
    neu, reihen, tage = erg["neu"], erg["reihen"], erg["tage"]
    if not neu or len(reihen) < 2 or len(reihen[neu]) != 1:
        return None
    ablesung = reihen[neu][0]
    alt = max((r[-1] for nr, r in reihen.items() if nr != neu), key=lambda z: z["tag"])
    if alt["tag"] >= ablesung["tag"] or not tage or not ablesung["stand"]:
        return None
    bekannt = [w for t, (w, _) in tage.items() if (alt["tag"] - t).days < 730]
    rate = sum(bekannt) / len(bekannt) if bekannt else 0
    if rate <= 0:
        return None
    spanne = (ablesung["tag"] - alt["tag"]).days
    n = min(spanne, max(1, round(ablesung["stand"] / rate)))
    einbau = ablesung["tag"] - n * TAG
    if n < spanne:
        _verteilen(tage, alt["tag"], einbau, rate * (spanne - n), {}, PROFILE[sparte])
    _verteilen(tage, einbau, ablesung["tag"], ablesung["stand"], {}, PROFILE[sparte])
    return {"einbau": iso(einbau), "alt_datum": iso(alt["tag"]), "alt_stand": alt["stand"],
            "neu_datum": iso(ablesung["tag"]), "neu_stand": ablesung["stand"]}


# ---------------------------------------------------------------- Mittlere Werte und Prognose

def monatsmittel(tage: Tage, sparte: str, bis: dt.date) -> list[dict[str, Any]]:
    """Mittlerer Tageswert je Kalendermonat, neuere Jahre stärker gewichtet, mit kleinstem und größtem Jahr."""
    je: dict[int, dict[int, list[float]]] = {}
    alle = {t: w for t, w in tage.items() if 0 <= (bis - t).days < FENSTER_TAGE}
    echt = {t: w for t, w in alle.items() if w[1] != "s"}
    for t, (w, _) in echt.items():
        je.setdefault(t.month, {}).setdefault(t.year, []).append(w)
    werte: list[dict[str, Any] | None] = []
    for m in range(1, 13):
        jahre = {j: sum(ws) / len(ws) for j, ws in (je.get(m) or {}).items() if len(ws) >= 10}
        if not jahre:
            werte.append(None)
            continue
        gewicht = {j: 0.5 ** ((bis - dt.date(j, m, 15)).days / 365) * len(je[m][j]) for j in jahre}
        mittel = sum(jahre[j] * g for j, g in gewicht.items()) / sum(gewicht.values())
        werte.append({"monat": m, "mittel": mittel, "min": min(jahre.values()), "max": max(jahre.values()),
                      "jahre": {str(j): round(v, 3) for j, v in sorted(jahre.items())}, "aus": "eigene"})
    profil = PROFILE[sparte]
    belegt = [(w["mittel"], profil[i]) for i, w in enumerate(werte) if w]
    if belegt:
        niveau = sum(a for a, _ in belegt) / sum(b for _, b in belegt)
    elif alle:  # nur nach Jahreszeit verteilte Mengen: die letzten bis zu 730 Tage geben das Niveau vor
        letzter = max(alle)
        letzte = [(w, profil[t.month - 1]) for t, (w, _) in alle.items() if (letzter - t).days < 730]
        niveau = sum(a for a, _ in letzte) / sum(b for _, b in letzte)
    else:
        return []
    aus = []
    for i, w in enumerate(werte):
        if w is None:
            v = niveau * profil[i]
            w = {"monat": i + 1, "mittel": v, "min": v, "max": v, "jahre": {}, "aus": "profil"}
        # Spanne: mindestens 8 %, mit nur einem Jahr die übliche Streuung
        s = STREUUNG[sparte] if len(w["jahre"]) < 2 else 0.08
        w["unten"] = max(0.0, min(w["min"], w["mittel"] * (1 - s)))
        w["oben"] = max(w["max"], w["mittel"] * (1 + s))
        aus.append(w)
    return aus


def _kurve(mm: list[dict[str, Any]], tag: dt.date, feld: str = "mittel") -> float:
    """Tageswert mit weichem Übergang zwischen den Monatsmitten; die Monatssumme bleibt nahezu erhalten."""
    n = monthrange(tag.year, tag.month)[1]
    x = (tag.day - 0.5) / n - 0.5
    hier = mm[tag.month - 1][feld]
    dort = mm[(tag.month - 1 + (1 if x >= 0 else -1)) % 12][feld]
    vor, nach = mm[(tag.month - 2) % 12][feld], mm[tag.month % 12][feld]
    return max(0.0, hier + (dort - hier) * abs(x) - (vor + nach - 2 * hier) / 8)


def prognose_rechnen(tage: Tage, sparte: str, heute: dt.date, ende: dt.date) -> dict[str, Any] | None:
    """Tageswerte ab morgen: mittlerer Wert je Kalendermonat mal derzeitiges Niveau, das langsam ausläuft."""
    mm = monatsmittel(tage, sparte, heute)
    if not mm:
        return None
    zuletzt = [t for t in tage if 0 < (heute - t).days <= 45 and tage[t][1] != "s"]
    niveau = 1.0
    if len(zuletzt) >= 20:
        soll = sum(_kurve(mm, t) for t in zuletzt)
        if soll > 0:
            niveau = min(1.3, max(0.75, sum(tage[t][0] for t in zuletzt) / soll))
            # aus einer Zeit mit kleinen Werten (Einspeisung im Winter) sagt die Abweichung wenig über später
            im_jahr = sum(w["mittel"] for w in mm) / 12
            niveau = 1 + (niveau - 1) * min(1.0, soll / len(zuletzt) / im_jahr) if im_jahr > 0 else 1.0
    werte: dict[dt.date, tuple[float, float, float]] = {}
    t = heute + TAG
    while t <= ende:
        f = 1 + (niveau - 1) * math.exp(-(t - heute).days / 60)
        w = _kurve(mm, t) * f
        e = mm[t.month - 1]
        q = w / e["mittel"] if e["mittel"] > 0 else 1
        werte[t] = (w, max(0.0, e["mittel"] - e["unten"]) * q, max(0.0, e["oben"] - e["mittel"]) * q)
        t += TAG
    return {"mm": mm, "niveau": round(niveau, 3), "tage": werte}


def _zusammen(werte: list[tuple[dt.date, tuple[float, float, float]]]) -> tuple[float, float, float]:
    """Summe mit Spanne: Abweichungen der Monate gleichen sich zum Teil aus (halb gemeinsam, halb unabhängig)."""
    summe = sum(w[0] for _, w in werte)
    seiten = []
    for i in (1, 2):
        je: dict[tuple[int, int], float] = {}
        for t, w in werte:
            je[(t.year, t.month)] = je.get((t.year, t.month), 0.0) + w[i]
        seiten.append(0.5 * sum(je.values()) + 0.5 * math.sqrt(sum(x * x for x in je.values())))
    return summe, max(0.0, summe - seiten[0]), summe + seiten[1]


def _rueckblick(tage: Tage, sparte: str, heute: dt.date) -> dict[str, Any] | None:
    """Probe: Was hätte die Prognose vor einem Jahr gesagt – und was kam wirklich?"""
    damals = heute - 365 * TAG
    vorher = {t: w for t, w in tage.items() if t <= damals and w[1] != "s"}
    ist = [t for t in tage if damals < t <= heute and tage[t][1] != "s"]
    if len({t.month for t in vorher}) < 10 or len(ist) < 350:
        return None
    p = prognose_rechnen(vorher, sparte, damals, heute)
    if not p:
        return None
    soll = sum(p["tage"][t][0] for t in ist)
    real = sum(tage[t][0] for t in ist)
    return {"von": iso(damals + TAG), "bis": iso(heute), "prognose": round(soll, 1), "ist": round(real, 1),
            "abweichung": round((soll - real) / real, 3) if real else None}


# ---------------------------------------------------------------- Gesamtauswertung eines Zählers

def _anteil(arten: list[str]) -> dict[str, float]:
    n = len(arten) or 1
    return {k: round(arten.count(k) / n, 2) for k in "mrs" if k in arten}


def auswerten(sparte: str, staende: list[dict[str, Any]], heute_iso: str, *, sensor: dict[str, float] | None = None,
              vergleich: dict[str, float] | None = None, zeitraeume: list[dict[str, Any]] | None = None,
              preis: Any = None, sensor_id: str | None = None, vergleich_id: str | None = None) -> dict[str, Any]:
    """``preis(tag)`` liefert (€ je Einheit, € fest im Monat) oder None."""
    heute = d(heute_iso)
    stellen = 2 if sparte == "wasser" else 1
    rd = lambda x: None if x is None else round(x, stellen)  # noqa: E731
    erg = tagesreihe(sparte, staende, sensor, vergleich, zeitraeume or [], heute)
    wechsel = wechsel_annehmen(erg, sparte)
    tage: Tage = erg["tage"]
    reihen, neu = erg["reihen"], erg["neu"]
    gestern = max(tage) if tage else None

    # Stand heute: Sensor am Zähler, sonst letzte Ablesung plus Verlauf danach
    stand_heute, stand_datum, stand_art = None, None, None
    if erg["gleich"] and erg["sensor"]:
        stand_datum = max(erg["sensor"])
        stand_heute, stand_art = erg["sensor"][stand_datum], "sensor"
    elif neu:
        letzter = reihen[neu][-1]
        danach = [t for t in tage if t > letzter["tag"]]
        stand_heute = letzter["stand"] + sum(tage[t][0] for t in danach)
        stand_datum = max(danach) if danach else letzter["tag"]
        stand_art = "fortgeschrieben" if danach else "ablesung"
        if stand_datum < heute - 2 * TAG:  # ohne Sensor bis heute nach Jahreszeit weiter
            p = prognose_rechnen(tage, sparte, stand_datum, heute)
            if p:
                stand_heute += sum(w[0] for w in p["tage"].values())
                tage.update({t: (w[0], "s") for t, w in p["tage"].items()})
                stand_datum, stand_art = heute, "geschaetzt"
                gestern = heute

    # Stand am Tagesende rückwärts aus dem heutigen Stand (nur der eingebaute Zähler)
    verlauf: dict[dt.date, float] = {}
    if stand_heute is not None and stand_datum:
        beginn = reihen[neu][0]["tag"] if not wechsel else d(wechsel["einbau"])
        w, t = stand_heute, stand_datum
        while t >= beginn and w > -1:
            verlauf[t] = max(0.0, w)
            if t not in tage:
                break
            w -= tage[t][0]
            t -= TAG

    # Ablesungen mit Abstand zur vorigen desselben Zählers
    ablesungen = []
    for nr, r in reihen.items():
        vor = None
        for z in r:
            grund = erg["auffaellig"].get((nr, iso(z["tag"])))
            e = {k: z.get(k) for k in ("datum", "stand", "nummer", "quelle", "art", "dokument", "id", "ersetzt", "notiz")
                 if z.get(k) is not None}
            e["zaehler"] = nr
            if vor is not None and z["tag"] > vor["tag"] and z["stand"] >= vor["stand"]:
                n = (z["tag"] - vor["tag"]).days
                e.update(tage=n, menge=rd(z["stand"] - vor["stand"]), pro_tag=round((z["stand"] - vor["stand"]) / n, 3))
            if grund:
                e["auffaellig"] = grund
                if nr == neu and z["tag"] in verlauf:
                    e["eher"] = round(verlauf[z["tag"]])
            ablesungen.append(e)
            vor = z
    ablesungen.sort(key=lambda e: (e["datum"], e["stand"]))
    zaehler = [{"nummer": next((z["nummer"] for z in reversed(r) if z.get("nummer")), None), "zaehler": nr,
                "von": iso(r[0]["tag"]), "bis": iso(r[-1]["tag"]), "erster": r[0]["stand"], "letzter": r[-1]["stand"],
                "ablesungen": len(r), "aktuell": nr == neu}
               for nr, r in sorted(reihen.items(), key=lambda x: x[1][0]["tag"])]

    # Monate und Jahre
    monate: list[dict[str, Any]] = []
    je_monat: dict[str, list[dt.date]] = {}
    for t in sorted(tage):
        je_monat.setdefault(t.strftime("%Y-%m"), []).append(t)
    for m, ts in je_monat.items():
        soll = monthrange(ts[0].year, ts[0].month)[1]
        menge = sum(tage[t][0] for t in ts)
        e = {"monat": m, "menge": rd(menge), "tage": len(ts), "voll": len(ts) == soll,
             "laufend": m == heute_iso[:7], "pro_tag": round(menge / len(ts), 3),
             "herkunft": _anteil([tage[t][1] for t in ts])}
        if ts[-1] in verlauf:
            e["stand_ende"] = rd(verlauf[ts[-1]])
        kp = preis(ts[len(ts) // 2]) if preis else None
        if kp:
            e["kosten"] = round(menge * kp[0] + kp[1] * len(ts) / soll, 2)
        monate.append(e)
    jahre: list[dict[str, Any]] = []
    for j in sorted({t.year for t in tage}):
        ts = [t for t in tage if t.year == j]
        teile = {"winter": 0.0, "uebergang": 0.0, "sommer": 0.0}
        for t in ts:
            teile[JAHRESZEIT[t.month]] += tage[t][0]
        menge = sum(teile.values())
        soll_tage = (min(heute, dt.date(j, 12, 31)) - dt.date(j, 1, 1)).days + 1
        ms = [m for m in monate if m["monat"].startswith(str(j))]
        jahre.append({"jahr": j, "menge": rd(menge), "tage": len(ts), "voll": len(ts) >= soll_tage - 3,
                      "laufend": j == heute.year, "pro_tag": round(menge / len(ts), 3),
                      "herkunft": _anteil([tage[t][1] for t in ts]), **{k: rd(v) for k, v in teile.items()},
                      "kosten": round(sum(m["kosten"] for m in ms), 2) if ms and all("kosten" in m for m in ms)
                      else None})

    ergebnis: dict[str, Any] = {
        "geeicht": erg["geeicht"],
        "sparte": sparte, "einheit": "m³" if sparte == "wasser" else "kWh",
        "stand": rd(stand_heute), "stand_datum": iso(stand_datum), "stand_art": stand_art,
        "sensor": sensor_id if erg["gleich"] else None, "vergleich": vergleich_id if vergleich else None,
        "letzte_ablesung": next((a for a in reversed(ablesungen) if a.get("quelle") != "home_assistant"), None),
        "ablesungen": ablesungen, "zaehler": zaehler, "monate": monate[-96:], "jahre": jahre, "wechsel": wechsel,
    }
    if not tage or gestern is None:
        return ergebnis

    # Tageswerte für die Karte (Heatmap, gleitende Mittel)
    start = max(min(tage), heute - TAGE_KARTE * TAG)
    liste = [start + i * TAG for i in range((gestern - start).days + 1)]
    ergebnis["tage"] = {"start": iso(start), "werte": [rd(tage[t][0]) if t in tage else None for t in liste],
                        "art": "".join(tage[t][1] if t in tage else "-" for t in liste)}
    ergebnis["verlauf"] = [[iso(t), rd(verlauf[t])] for t in sorted(verlauf)
                           if t in (min(verlauf), max(verlauf)) or t.toordinal() % 7 == 0]

    # Summen über gleich lange Zeiträume
    def zeitraum(bis: dt.date, n: int) -> float | None:
        ts = [bis - i * TAG for i in range(n)]
        return sum(tage[t][0] for t in ts) if all(t in tage for t in ts) else None

    voll = heute - TAG if gestern >= heute else gestern  # heute ist noch nicht zu Ende
    ergebnis["zeitraeume"] = {
        str(n): {"menge": rd(zeitraum(voll, n)), "davor": rd(zeitraum(voll - n * TAG, n)),
                 "vorjahr": rd(zeitraum(voll - 365 * TAG, n))} for n in (7, 30, 90, 365)}

    # Mittlere Werte je Jahreszeit (letzte gut drei Jahre)
    fenster = {t: w for t, w in tage.items() if t <= voll and (heute - t).days < FENSTER_TAGE}
    echt = {t: w for t, w in fenster.items() if w[1] != "s"} or fenster
    saison = {}
    for name in ("winter", "uebergang", "sommer"):
        ws = [w for t, (w, _) in echt.items() if JAHRESZEIT[t.month] == name]
        if ws:
            saison[name] = {"mittel": round(sum(ws) / len(ws), 3), "median": round(median(ws), 3),
                            "tage": len(ws)}
            gm = [w for t, (w, a) in echt.items() if a == "m" and JAHRESZEIT[t.month] == name]
            if gm:  # einzelne Tage nur, wo wirklich gemessen wurde
                saison[name].update(min=rd(min(gm)), max=rd(max(gm)))
    ergebnis["saison"] = saison
    gemessen = {t: w[0] for t, w in tage.items() if w[1] == "m" and t <= voll and (heute - t).days <= 365}
    if len(gemessen) >= 28:
        ergebnis["wochentage"] = [round(sum(x) / len(x), 2) if x else None for x in
                                  ([w for t, w in gemessen.items() if t.weekday() == i] for i in range(7))]
        ergebnis["hoechste"] = [[iso(t), rd(gemessen[t])] for t in sorted(gemessen, key=lambda t: -gemessen[t])[:10]]
        ergebnis["niedrigste"] = [[iso(t), rd(gemessen[t])] for t in sorted(gemessen, key=lambda t: gemessen[t])[:5]]

    # Prognose bis Ende nächsten Jahres
    p = prognose_rechnen(tage, sparte, stand_datum or gestern, dt.date(heute.year + 1, 12, 31))
    if not p:
        return ergebnis
    ergebnis["mittel"] = [{k: (round(v, 3) if isinstance(v, float) else v) for k, v in w.items()} for w in p["mm"]]
    # Monatslängen beachten: das Jahresmittel ist die Summe der mittleren Monate
    ergebnis["mittel_jahr"] = rd(sum(w["mittel"] * monthrange(2027, w["monat"])[1] for w in p["mm"]))
    werte = sorted(p["tage"].items())
    basis = stand_heute or 0.0
    pm: list[dict[str, Any]] = []
    for m in sorted({t.strftime("%Y-%m") for t, _ in werte}):
        teil = [x for x in werte if x[0].strftime("%Y-%m") == m]
        summe, unten, oben = _zusammen(teil)
        bis, bis_u, bis_o = _zusammen([x for x in werte if x[0] <= teil[-1][0]])
        e = {"monat": m, "menge": rd(summe), "unten": rd(unten), "oben": rd(oben), "tage": len(teil),
             "stand": rd(basis + bis), "stand_unten": rd(basis + bis_u), "stand_oben": rd(basis + bis_o)}
        kp = preis(teil[len(teil) // 2][0]) if preis else None
        if kp:
            e["kosten"] = round(summe * kp[0] + kp[1] * len(teil) / monthrange(teil[0][0].year, teil[0][0].month)[1], 2)
        pm.append(e)
    zwoelf = [x for x in werte if (x[0] - heute).days <= 365]
    s12, u12, o12 = _zusammen(zwoelf)
    dieses = [x for x in werte if x[0].year == heute.year]
    sd, ud, od = _zusammen(dieses) if dieses else (0.0, 0.0, 0.0)
    bisher = sum(w for t, (w, _) in tage.items() if t.year == heute.year)
    naechstes = [x for x in werte if x[0].year == heute.year + 1]
    sn, un, on = _zusammen(naechstes)

    def kosten(xs: list[tuple[dt.date, tuple[float, float, float]]]) -> float | None:
        teile = [(w[0], preis(t), monthrange(t.year, t.month)[1]) for t, w in xs] if preis else []
        if not teile or any(k is None for _, k, _ in teile):
            return None
        return round(sum(w * k[0] + k[1] / n for w, k, n in teile), 2)

    letzte30 = zeitraum(voll, 30)
    runde = 1000 if (basis >= 5000 or s12 > 1500) else 100
    marken, ziel, summe = [], (math.floor(basis / runde) + 1) * runde, basis
    for t, w in werte:
        summe += w[0]
        while summe >= ziel and len(marken) < 8:
            marken.append({"stand": ziel, "datum": iso(t)})
            ziel += runde
    ergebnis["prognose"] = {
        "ab": iso(werte[0][0]), "niveau": p["niveau"], "monate": pm,
        "zwoelf": {"menge": rd(s12), "unten": rd(u12), "oben": rd(o12), "kosten": kosten(zwoelf)},
        "jahr": {"jahr": heute.year, "bisher": rd(bisher), "menge": rd(bisher + sd), "unten": rd(bisher + ud),
                 "oben": rd(bisher + od), "stand": rd(basis + sd),
                 "kosten": (round(jahre[-1]["kosten"] + (kosten(dieses) or 0), 2)
                            if jahre and jahre[-1]["jahr"] == heute.year and jahre[-1]["kosten"] is not None
                            else None)},
        "naechstes_jahr": {"jahr": heute.year + 1, "menge": rd(sn), "unten": rd(un), "oben": rd(on),
                           "stand": rd(basis + sd + sn), "kosten": kosten(naechstes)},
        "einfach": {"aus30": rd(letzte30 / 30 * 365) if letzte30 is not None and sparte != "wasser" else None,
                    **{k: rd(sum(p["mm"][i]["mittel"] for i in ms) / 3 * 365)
                       for k, ms in (("winter", (11, 0, 1)), ("sommer", (5, 6, 7)))}},
        "marken": marken, "rueckblick": _rueckblick({t: w for t, w in tage.items() if t <= voll}, sparte, voll),
    }
    return ergebnis


# ---------------------------------------------------------------- Alle drei Zähler

def _einspeise_staende(staende: list[dict[str, Any]], rechnungen: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Einspeiseabrechnungen ohne lesbaren Endstand: Stand = Stand davor + abgerechnete Menge."""
    aus = sorted(staende, key=lambda z: z["datum"])
    for r in sorted(rechnungen, key=lambda r: r["von"]):
        davor = iso(d(r["von"]) - TAG)
        if not r.get("kwh") or any(abs((d(z["datum"]) - d(r["bis"])).days) <= 1 for z in aus):
            continue
        a = next((z for z in reversed(aus) if abs((d(z["datum"]) - d(davor)).days) <= 1), None)
        if a is None and r.get("inbetriebnahme") == r["von"]:
            nr = next((z["zaehler"] for z in aus), "ohne_nummer")
            a = {"datum": davor, "stand": 0.0, "zaehler": nr, "quelle": "abrechnung", "art": "berechnet"}
            aus.append(a)
        if a is None:
            continue
        aus.append({"datum": r["bis"], "stand": a["stand"] + r["kwh"], "zaehler": a["zaehler"],
                    "nummer": a.get("nummer"), "quelle": "abrechnung", "art": "berechnet",
                    "dokument": next(iter(r.get("dokumente") or []), None)})
        aus.sort(key=lambda z: z["datum"])
    return aus


def alle(strom: dict[str, Any], einspeisung: dict[str, Any], wasser: dict[str, Any],
         einspeise_staende: list[dict[str, Any]], ha: dict[str, Any], heute_iso: str, preis_am: Any) -> dict[str, Any]:
    zt = ha.get("zaehler_tage") or {}

    def quelle(name: str) -> tuple[dict[str, float] | None, str | None]:
        q = zt.get(name) or {}
        return q.get("werte") or None, q.get("entity")

    def preis_strom(tag: dt.date) -> tuple[float, float] | None:
        ap, gp = preis_am(strom.get("vertraege") or [], tag)
        return (ap / 100, gp or 0.0) if ap else None

    ct = einspeisung.get("ct_mittel")
    ws = wasser.get("tarif") or {}
    jahr = d(heute_iso).year

    def preis_wasser(tag: dt.date) -> tuple[float, float] | None:
        # ältere Jahre hatten andere Gebühren: dort nur, was die Rechnungen sagen (Tab Wasser)
        if tag.isoformat() < str(ws.get("ab") or f"{jahr}-01-01") or not ws.get("m3_alles"):
            return None
        return ws["m3_alles"], ((ws.get("grund_jahr") or 0) + (ws.get("niederschlag_jahr") or 0)) / 12

    zs = [{"von": r["von"], "bis": r["bis"], "menge": r.get("kwh")} for r in strom.get("abrechnungen") or []]
    zs += [{"von": f"{j['jahr']}-01-01", "bis": f"{j['jahr']}-12-31", "menge": j["menge"]}
           for j in strom.get("jahre") or [] if j.get("quelle") == "vorjahresangabe"]
    zw = [{"von": r["von"], "bis": r["bis"], "menge": r.get("m3")} for r in wasser.get("abrechnungen") or []]
    zw += [{"von": f"{j['jahr']}-01-01", "bis": f"{j['jahr']}-12-31", "menge": j["m3"]}
           for j in wasser.get("jahre") or [] if j.get("quelle") == "vorjahresangabe"]
    aus = {}
    for name, sparte, staende, zeit, preis in (
            ("bezug", "bezug", strom.get("zaehler") or [], zs, preis_strom),
            ("einspeisung", "einspeisung",
             _einspeise_staende(einspeise_staende, einspeisung.get("abrechnungen") or []), [],
             (lambda tag: (ct / 100, 0.0)) if ct else None),
            ("wasser", "wasser", wasser.get("zaehler") or [], zw, preis_wasser)):
        sensor, sid = quelle(name)
        vergleich, vid = quelle(f"{name}_vergleich")
        aus[name] = auswerten(sparte, staende, heute_iso, sensor=sensor, vergleich=vergleich, zeitraeume=zeit,
                              preis=preis, sensor_id=sid, vergleich_id=vid)
    return aus
