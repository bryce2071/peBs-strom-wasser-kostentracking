"""Erbe & Vorsorge: Checkliste mit gefundenen Dokumenten, gesetzliche Erbfolge, Pflichtteil und Erbschaftsteuer.

Gerechnet wird nach ErbStG und BGB (Stand siehe wissen.py). Das ersetzt keine Beratung durch Notar, Anwalt oder
Steuerberater – es soll zeigen, worauf es ankommt und wo Lücken sind.
"""

from __future__ import annotations

import math
from fractions import Fraction
from typing import Any

from .hilfen import dokref
from .wissen import ERBE_ERKLAERUNGEN, ERBFALL_SCHRITTE, ERBSCHAFTSTEUER, VORSORGE_PUNKTE, quelle

E = ERBSCHAFTSTEUER


def satz(steuerpflichtig: float, klasse: int) -> tuple[int, float | None]:
    """Steuersatz in Prozent und die vorhergehende Wertgrenze."""
    vorher = None
    for grenze, saetze in E["stufen"]:
        if grenze is None or steuerpflichtig <= grenze:
            return saetze[klasse - 1], vorher
        vorher = grenze
    return E["stufen"][-1][1][klasse - 1], vorher


def erbschaftsteuer(erwerb: float, verwandtschaft: str = "kind", versorgung: float = 0.0, familienheim: float = 0.0,
                    vermietet: float = 0.0) -> dict[str, Any]:
    """Steuer auf einen Erwerb von Todes wegen mit Freibetrag, Versorgungsfreibetrag, Familienheim, 90-%-Ansatz
    für vermietete Wohnungen, Abrundung auf volle 100 € und Härteausgleich (§ 19 Abs. 3 ErbStG)."""
    klasse = E["klassen"].get(verwandtschaft, 3)
    frei = E["freibetraege"].get(verwandtschaft, E["freibetraege"]["klasse3"])
    abschlag_vermietet = vermietet * (1 - E["vermietet_ansatz"])
    wert = max(0.0, erwerb - familienheim - abschlag_vermietet)
    steuerpflichtig = max(0.0, wert - frei - versorgung)
    steuerpflichtig = math.floor(steuerpflichtig / 100) * 100
    prozent, vorher = satz(steuerpflichtig, klasse)
    steuer = steuerpflichtig * prozent / 100
    haerte = False
    if vorher and steuerpflichtig > vorher:
        p_vorher, _ = satz(vorher, klasse)
        grenze_steuer = vorher * p_vorher / 100
        faktor = 0.5 if prozent <= 30 else 0.75
        begrenzt = grenze_steuer + faktor * (steuerpflichtig - vorher)
        if begrenzt < steuer:
            steuer, haerte = begrenzt, True
    return {"erwerb": erwerb, "klasse": klasse, "freibetrag": frei, "versorgung": versorgung,
            "familienheim": familienheim, "abschlag_vermietet": round(abschlag_vermietet, 2),
            "steuerpflichtig": steuerpflichtig, "satz": prozent, "steuer": round(steuer, 2), "haerteausgleich": haerte,
            "netto": round(erwerb - steuer, 2)}


def versorgung_kind(alter: int | None) -> float:
    if alter is None:
        return 0.0
    for stufe in E["versorgung_kind"]:
        if alter < stufe["bis_alter"]:
            return float(stufe["wert"])
    return 0.0


def erbquoten(ehegatte: bool, kinder: int, gueterstand: str = "zugewinn") -> dict[str, Any]:
    """Gesetzliche Erbquoten (§§ 1924, 1931, 1371 BGB) und Pflichtteile (je die Hälfte)."""
    if kinder <= 0:
        if not ehegatte:
            return {"ehegatte": None, "kind": None, "text": "Ohne Ehepartner und Kinder erben Eltern bzw. Geschwister."}
        q = Fraction(3, 4) if gueterstand == "zugewinn" else Fraction(1, 2)
        return {"ehegatte": str(q), "kind": None, "rest": str(1 - q),
                "text": "Neben Eltern/Geschwistern des Verstorbenen erbt der Ehepartner "
                        f"{'¾' if q == Fraction(3, 4) else '½'}."}
    if not ehegatte:
        k = Fraction(1, kinder)
        return {"ehegatte": None, "kind": str(k), "pflichtteil_kind": str(k / 2)}
    if gueterstand == "zugewinn":
        e = Fraction(1, 2)
    elif gueterstand == "trennung":
        e = Fraction(1, kinder + 1) if kinder <= 2 else Fraction(1, 4)
    else:
        e = Fraction(1, 4)
    k = (1 - e) / kinder
    return {"ehegatte": str(e), "kind": str(k), "pflichtteil_ehegatte": str(e / 2), "pflichtteil_kind": str(k / 2),
            "berliner_pflichtteil_kind": str(Fraction(1, 2) * Fraction(1, 2) / kinder)}


def checkliste(belege: list[dict[str, Any]], hand: dict[str, Any], kinder: int, krypto: bool) -> list[dict[str, Any]]:
    aus = []
    for p in VORSORGE_PUNKTE:
        docs = [dokref(b) for b in belege if p["id"] in (b.get("vorsorge") or [])]
        status = "gefunden" if docs else "offen"
        if p.get("nur_mit_kindern") and kinder <= 0:
            status = "nicht_relevant"
        h = hand.get(p["id"]) or {}
        if h.get("status") in ("erledigt", "offen", "nicht_relevant"):
            status = h["status"]
        e = {"id": p["id"], "titel": p["titel"], "status": status, "dokumente": docs, "warum": p["warum"],
             "wie": p["wie"], "wichtig": bool(p.get("wichtig")), "notiz": h.get("notiz"), "zeit": h.get("zeit"),
             "quellen": [quelle(q) for q in p.get("quellen") or []]}
        if p["id"] == "digital" and krypto:
            e["warum"] += " Es gibt einen Krypto-Bestand – ohne Zugang ist er für Erben verloren."
        aus.append(e)
    return aus


def auswerten(belege: list[dict[str, Any]], eingaben: dict[str, Any], opt: dict[str, Any], krypto: bool
              ) -> dict[str, Any]:
    kinder = int(opt.get("kinder") or 0)
    liste = checkliste(belege, eingaben.get("checkliste") or {}, kinder, krypto)
    relevant = [p for p in liste if p["status"] != "nicht_relevant"]
    erfuellt = [p for p in relevant if p["status"] in ("gefunden", "erledigt")]
    erbfall = [dokref(b) for b in belege if "erbfall" in (b.get("vorsorge") or [])]
    quoten = erbquoten(True, kinder) if kinder else erbquoten(True, 0)
    beispiele = [
        {"titel": "Ehepartner erbt 300.000 € (ohne Haus)",
         "rechnung": erbschaftsteuer(300_000, "ehegatte", E["versorgung_ehegatte"])},
        {"titel": "Kind erbt 450.000 € (17 Jahre)", "rechnung": erbschaftsteuer(450_000, "kind", versorgung_kind(17))},
        {"titel": "Kind erbt 700.000 €, davon 400.000 € vermietete Wohnung",
         "rechnung": erbschaftsteuer(700_000, "kind", 0, 0, 400_000)},
        {"titel": "Nichte erbt 100.000 €", "rechnung": erbschaftsteuer(100_000, "klasse2")},
    ]
    return {"punkte": liste, "erfuellt": len(erfuellt), "gesamt": len(relevant),
            "offen_wichtig": [p["titel"] for p in relevant if p["wichtig"] and p["status"] == "offen"],
            "erbfall_dokumente": erbfall, "erbquoten": quoten, "kinder": kinder, "beispiele": beispiele,
            "erklaerungen": [{**x, "quellen": [quelle(q) for q in x.get("quellen") or []]} for x in ERBE_ERKLAERUNGEN],
            "schritte": [{**x, "quellen": [quelle(q) for q in x.get("quellen") or []]} for x in ERBFALL_SCHRITTE]}
