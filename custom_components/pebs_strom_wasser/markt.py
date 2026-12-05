"""Börsenstrompreise und die Frage: Was hätte ein dynamischer Tarif mit dem eigenen Lastgang gekostet?

Spotpreise: Day-Ahead DE-LU (€/MWh, netto) je Stunde. Dynamischer Preis je kWh brutto = Spot × 1,19 / 10 + Aufschlag
(Netzentgelt, Umlagen, Steuern, Marge – als einstellbarer Pauschalwert in ct/kWh brutto) plus Grundpreis.
"""

from __future__ import annotations

import datetime as dt
from collections import defaultdict
from typing import Any

MWST = 0.19


def stunden_aus_api(unix: list[int], preise: list[float | None]) -> dict[int, float]:
    """Viertelstunden- oder Stundenwerte → Mittelwert je voller Stunde (UTC-Zeitstempel in Sekunden)."""
    summe: dict[int, list[float]] = defaultdict(list)
    for t, p in zip(unix or [], preise or []):
        if p is None:
            continue
        summe[int(t) - int(t) % 3600].append(float(p))
    return {h: round(sum(w) / len(w), 3) for h, w in summe.items()}


def _monat(stunde: int, tz: dt.tzinfo | None) -> str:
    return dt.datetime.fromtimestamp(stunde, tz or dt.UTC).strftime("%Y-%m")


def simulieren(verbrauch: dict[int, float], spot: dict[int, float], aufschlag_ct: float, grundpreis_dyn: float,
               ap_fix_ct: float | None, gp_fix: float | None, tz: dt.tzinfo | None = None) -> dict[str, Any] | None:
    """Monatsweise: fester Tarif gegen dynamischen Tarif für die Stunden, in denen beides bekannt ist."""
    gemeinsam = sorted(set(verbrauch) & set(spot))
    if len(gemeinsam) < 24 * 14 or not ap_fix_ct:
        return None
    monate: dict[str, dict[str, float]] = defaultdict(lambda: {"kwh": 0.0, "dyn": 0.0, "spot_kwh": 0.0, "spot": 0.0,
                                                                "stunden": 0})
    je_stunde: dict[int, list[float]] = defaultdict(list)
    for h in gemeinsam:
        kwh = max(0.0, verbrauch[h])
        preis_ct = spot[h] / 10 * (1 + MWST) + aufschlag_ct
        m = monate[_monat(h, tz)]
        m["kwh"] += kwh
        m["dyn"] += kwh * preis_ct / 100
        m["spot_kwh"] += kwh * spot[h] / 10
        m["spot"] += spot[h] / 10
        m["stunden"] += 1
        je_stunde[dt.datetime.fromtimestamp(h, tz or dt.UTC).hour].append(spot[h] / 10)
    aus = []
    for name in sorted(monate):
        m = monate[name]
        anteil = m["stunden"] / (24 * 30.4375)
        fix = m["kwh"] * ap_fix_ct / 100 + (gp_fix or 0) * anteil
        dyn = m["dyn"] + grundpreis_dyn * anteil
        aus.append({"monat": name, "kwh": round(m["kwh"], 1), "fix": round(fix, 2), "dynamisch": round(dyn, 2),
                    "differenz": round(dyn - fix, 2), "stunden": m["stunden"],
                    "spot_mittel_ct": round(m["spot"] / m["stunden"], 2) if m["stunden"] else None,
                    "spot_gewichtet_ct": round(m["spot_kwh"] / m["kwh"], 2) if m["kwh"] else None})
    summe_fix = sum(x["fix"] for x in aus)
    summe_dyn = sum(x["dynamisch"] for x in aus)
    kwh = sum(x["kwh"] for x in aus)
    spot_mittel = sum(spot[h] for h in gemeinsam) / len(gemeinsam) / 10
    spot_gew = sum(max(0.0, verbrauch[h]) * spot[h] for h in gemeinsam) / 10 / kwh if kwh else None
    profil = [{"stunde": s, "spot_ct": round(sum(w) / len(w), 2)} for s, w in sorted(je_stunde.items())]
    guenstig = sorted(profil, key=lambda x: x["spot_ct"])[:4]
    return {"monate": aus, "fix": round(summe_fix, 2), "dynamisch": round(summe_dyn, 2),
            "differenz": round(summe_dyn - summe_fix, 2), "kwh": round(kwh), "stunden": len(gemeinsam),
            "tage": round(len(gemeinsam) / 24), "spot_mittel_ct": round(spot_mittel, 2),
            "spot_gewichtet_ct": round(spot_gew, 2) if spot_gew is not None else None,
            "profilfaktor": round(spot_gew / spot_mittel, 3) if spot_gew and spot_mittel else None,
            "aufschlag_ct": aufschlag_ct, "grundpreis": grundpreis_dyn, "ap_fix_ct": ap_fix_ct,
            "je_stunde": profil, "guenstigste_stunden": [g["stunde"] for g in guenstig],
            "hochgerechnet_jahr": round((summe_dyn - summe_fix) * 365 / max(1, len(gemeinsam) / 24), 2)}


def fehlende_tage(spot: dict[int, float], heute: dt.date, tage: int) -> list[tuple[dt.date, dt.date]]:
    """Zeiträume (je höchstens 31 Tage), für die noch keine Spotpreise gespeichert sind."""
    vorhanden = {dt.datetime.fromtimestamp(h, dt.UTC).date() for h in spot}
    fehlend = [heute - dt.timedelta(days=i) for i in range(tage, 0, -1)
               if heute - dt.timedelta(days=i) not in vorhanden]
    bloecke: list[tuple[dt.date, dt.date]] = []
    for tag in fehlend:
        if bloecke and (tag - bloecke[-1][1]).days == 1 and (tag - bloecke[-1][0]).days < 31:
            bloecke[-1] = (bloecke[-1][0], tag)
        else:
            bloecke.append((tag, tag))
    return bloecke


def kuerzen(spot: dict[int, float], heute: dt.date, tage: int) -> dict[int, float]:
    grenze = dt.datetime.combine(heute - dt.timedelta(days=tage + 2), dt.time(), dt.UTC).timestamp()
    return {h: p for h, p in spot.items() if h >= grenze}
