"""Langzeitstatistik aus Home Assistant prüfen, bevor sie in die Auswertung geht (ohne Home Assistant).

Zählersensoren melden manchmal kurz 0 oder „nicht verfügbar“ und danach wieder den vollen Stand. Die Statistik
verbucht das als riesigen Verbrauch in einer Stunde bzw. einem Monat. Solche Sprünge und Monate ohne Daten fallen
hier heraus und werden benannt, statt Autarkie, Einspeisung oder den Tarifvergleich zu verfälschen.
"""

from __future__ import annotations

from typing import Any

# Höchstwerte, die ein Einfamilienhaus in einem Monat nicht überschreitet (kWh)
GRENZE_MONAT = {"bezug": 4000.0, "einspeisung": 3000.0, "pv": 3500.0, "wp_strom": 2500.0, "wp_waerme": 10000.0,
                "wallbox": 2500.0, "laden": 2000.0, "entladen": 2000.0}
# genau 0 in einem ganzen Monat heißt hier: keine Daten (Netzbezug, PV und Wärmepumpe sind nie ganz 0)
NULL_IST_LUECKE = {"bezug", "pv", "wp_strom", "wp_waerme"}
# mehr als 45 kWh in einer Stunde schafft kein Hausanschluss (63 A, drei Phasen ≈ 43 kW)
GRENZE_STUNDE = 45.0
NAMEN = {"bezug": "Netzbezug", "einspeisung": "Einspeisung", "pv": "PV-Erzeugung", "wp_strom": "Wärmepumpe Strom",
         "wp_waerme": "Wärmepumpe Wärme", "wallbox": "Wallbox", "laden": "Speicher laden", "entladen": "Speicher entladen"}


def monate_bereinigen(monate: dict[str, dict[str, float]]) -> tuple[dict[str, dict[str, Any]], list[dict[str, Any]]]:
    """Monatswerte je Gruppe: Sprünge über die Grenze eines Einfamilienhauses und Nullmonate entfernen.

    Kein Vergleich mit dem Median: Wärmepumpe und PV schwanken über das Jahr um ein Vielfaches.
    """
    aus = {m: dict(w) for m, w in monate.items()}
    verworfen: list[dict[str, Any]] = []
    for gruppe, grenze in GRENZE_MONAT.items():
        for monat in sorted(aus):
            wert = aus[monat].get(gruppe)
            if wert is None:
                continue
            if wert == 0 and gruppe in NULL_IST_LUECKE:
                grund = "keine Daten"
            elif wert > grenze:
                grund = "Sprung im Zählerstand"
            else:
                continue
            aus[monat][gruppe] = None
            verworfen.append({"monat": monat, "gruppe": gruppe, "name": NAMEN.get(gruppe, gruppe),
                              "wert": round(wert, 1), "grund": grund})
    return aus, verworfen


def stunden_bereinigen(stunden: dict[Any, float]) -> tuple[dict[int, float], int]:
    """Stundenwerte des Netzbezugs ohne Sprünge; liefert auch die Zahl der entfernten Stunden."""
    aus: dict[int, float] = {}
    entfernt = 0
    for h, wert in stunden.items():
        w = float(wert or 0)
        if 0 <= w <= GRENZE_STUNDE:
            aus[int(h)] = w
        else:
            entfernt += 1
    return aus, entfernt
