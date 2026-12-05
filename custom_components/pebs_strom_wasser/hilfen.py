"""Kleine Helfer für Datum, Zeiträume und Zahlen (ohne Home Assistant)."""

from __future__ import annotations

import calendar
import datetime as dt
from typing import Any


def d(iso: str | dt.date | None) -> dt.date | None:
    if iso is None or iso == "":
        return None
    if isinstance(iso, dt.date):
        return iso
    try:
        return dt.date.fromisoformat(str(iso)[:10])
    except ValueError:
        return None


def iso(tag: dt.date | None) -> str | None:
    return tag.isoformat() if tag else None


def plus_tage(iso_tag: str | None, tage: int) -> str | None:
    t = d(iso_tag)
    return iso(t + dt.timedelta(days=tage)) if t else None


def plus_monate(tag: dt.date, monate: int) -> dt.date:
    m = tag.month - 1 + monate
    j = tag.year + m // 12
    m = m % 12 + 1
    return dt.date(j, m, min(tag.day, calendar.monthrange(j, m)[1]))


def tage(von: str | dt.date | None, bis: str | dt.date | None) -> int:
    """Anzahl Tage einschließlich beider Enden."""
    a, b = d(von), d(bis)
    if not a or not b:
        return 0
    return (b - a).days + 1


def ueberlappung(a_von: dt.date, a_bis: dt.date, b_von: dt.date, b_bis: dt.date) -> int:
    """Gemeinsame Tage zweier Zeiträume (beide Enden eingeschlossen)."""
    von, bis = max(a_von, b_von), min(a_bis, b_bis)
    return (bis - von).days + 1 if bis >= von else 0


def monate_zwischen(von: dt.date, bis: dt.date) -> float:
    return max(0.0, ((bis - von).days + 1) / 30.4375)


def runden(x: float | None, stellen: int = 2) -> float | None:
    return None if x is None else round(float(x), stellen)


def monatsliste(start: dt.date, ende: dt.date) -> list[str]:
    aus = []
    j, m = start.year, start.month
    while (j, m) <= (ende.year, ende.month):
        aus.append(f"{j:04d}-{m:02d}")
        m += 1
        if m > 12:
            j, m = j + 1, 1
    return aus


def dokref(b: dict[str, Any]) -> dict[str, Any]:
    """Kurzer Verweis auf ein Dokument für die Karte."""
    return {k: b.get(k) for k in ("quelle", "id", "titel", "url", "datum") if b.get(k) is not None}
