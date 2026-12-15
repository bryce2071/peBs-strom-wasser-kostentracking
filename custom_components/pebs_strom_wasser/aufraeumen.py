"""Paperless aufräumen: fast gleiche Tags, Dokumenttypen oder Korrespondenten zusammenführen (ab 1.12.3).

Das ist das Einzige, was peBs Strom & Wasser in Paperless ändert – nur auf ausdrücklichen Wunsch (Knopf
„Zusammenführen“ in der Karte Paperless-Ordnung bzw. Dienst ``paperless_zusammenfuehren``), nach einem Probelauf und
nur mit einem Paperless-Zugang, der Administrator ist (sonst sieht er womöglich nicht alle Dokumente). 1.12.0 bis 1.12.2
haben Dokumente nur umgestellt und gelöscht; ab 1.12.3 läuft das Zusammenführen hier – mit den Sicherungen unten.

Ablauf beim Ausführen – bricht ein Schritt ab, wird nichts gelöscht:

1. Liegt das Ziel unter einem Doppel, kommt es eine Ebene höher; Unter-Tags der Doppel hängen danach unter dem Ziel
   (Paperless löscht mit einem Tag sonst auch seine Unter-Tags).
2. Dokumente umstellen (Bulk-Edit). Ab Paperless 3 läuft er als Aufgabe im Hintergrund – es wird gewartet, bis kein
   Dokument mehr ein Doppel trägt, und geprüft, dass alle das Ziel tragen.
3. Zuweisungsregel des Ziels ergänzen: hat es keine, gilt die des Doppels; „eines der Wörter“ und reguläre Ausdrücke
   werden vereint. Andere Regeln bleiben, wie sie sind (steht im Probelauf).
4. Gespeicherte Ansichten, Mailregeln und Workflows auf das Ziel umstellen.
5. Erst dann die Doppel löschen.

Keine Abhängigkeit von Home Assistant: Anfragen gehen über ``anfrage(methode, pfad, params=None, daten=None)`` →
``(status, antwort)`` mit einem Pfad relativ zu ``/api/`` (z. B. ``"tags/5/"``). Die Tests nutzen ein Paperless im
Speicher.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
from collections.abc import Awaitable, Callable
from typing import Any

_LOGGER = logging.getLogger(__name__)

Anfrage = Callable[..., Awaitable[tuple[int, Any]]]

# Je Art: Felder der Dokumente, Filter der Dokumentliste, Regeltypen gespeicherter Ansichten und die Felder von
# Workflow-Auslösern, Workflow-Aktionen und Mailregeln, die auf ein Objekt dieser Art zeigen (Paperless 2 und 3).
ARTEN: dict[str, dict[str, Any]] = {
    "tags": {
        "einzahl": "Tag", "mehrzahl": "Tags", "feld": "tags", "filter": "tags__id__in", "ziel_filter": "tags__id__all",
        "ansicht_regeln": (6, 17, 22),  # hat Tag, hat Tag nicht, hat einen der Tags
        "listen": ("filter_has_tags", "filter_has_all_tags", "filter_has_not_tags", "assign_tags", "remove_tags"),
        "einzeln": (),
    },
    "correspondents": {
        "einzahl": "Korrespondent", "mehrzahl": "Korrespondenten", "feld": "correspondent",
        "filter": "correspondent__id__in", "ziel_filter": "correspondent__id",
        "ansicht_regeln": (3, 26, 27),
        "listen": ("filter_has_any_correspondents", "filter_has_not_correspondents", "remove_correspondents"),
        "einzeln": ("filter_has_correspondent", "assign_correspondent"),
    },
    "document_types": {
        "einzahl": "Dokumenttyp", "mehrzahl": "Dokumenttypen", "feld": "document_type",
        "filter": "document_type__id__in", "ziel_filter": "document_type__id",
        "ansicht_regeln": (4, 28, 29),
        "listen": ("filter_has_any_document_types", "filter_has_not_document_types", "remove_document_types"),
        "einzeln": ("filter_has_document_type", "assign_document_type"),
    },
}
ALGORITHMEN = {0: "keine", 1: "eines der Wörter", 2: "alle Wörter", 3: "exakt", 4: "regulärer Ausdruck",
               5: "ungefähres Wort", 6: "automatisch"}
MAX_DOPPEL = 20
WARTEN_S = 240.0  # so lange auf Paperless warten, bis alle Dokumente umgestellt sind
TAKT_S = 2.0
MATCH_MAX = 256  # Länge des Feldes „match“ in Paperless
SEITE = 100
BULK_JE = 500
# Diese Felder eines Auslösers mitschicken: Paperless prüft beim Ändern eines Auslösers „Verarbeitung gestartet“,
# ob Dateiname, Pfad oder Mailregel gesetzt sind – und schaut dabei nur auf die mitgeschickten Felder.
AUSLOESER_PFLICHT = ("filter_filename", "filter_path", "filter_mailrule")


class PaperlessFehler(Exception):
    """Paperless lehnt ab, ist nicht erreichbar oder ein Schritt ist nicht sicher möglich."""


# ---------------------------------------------------------------- reine Logik (ohne Anfragen)

def _int(x: Any) -> int | None:
    try:
        return int(x)
    except (TypeError, ValueError):
        return None


def _kurz(x: Any, n: int = 200) -> str:
    if isinstance(x, dict):
        x = x.get("detail") or x.get("error") or x
    return str(x if x is not None else "")[:n]


def aenderungen(teil: dict[str, Any], art: str, doppel: set[int], ziel: int) -> dict[str, Any]:
    """Felder eines Workflow-Auslösers, einer Workflow-Aktion oder Mailregel, die auf ein Doppel zeigen – mit dem
    Ziel statt des Doppels (Reihenfolge bleibt, nichts doppelt). Leer = nichts zu ändern."""
    a = ARTEN[art]
    neu: dict[str, Any] = {}
    for k in a["listen"]:
        werte = teil.get(k)
        if not isinstance(werte, list) or not werte:
            continue
        alt = [_int(w) for w in werte]
        if not doppel & {w for w in alt if w is not None}:
            continue
        liste: list[int] = []
        for w in alt:
            w = ziel if w in doppel else w
            if w is not None and w not in liste:
                liste.append(w)
        neu[k] = liste
    for k in a["einzeln"]:
        if _int(teil.get(k)) in doppel:
            neu[k] = ziel
    return neu


def regeln_umschreiben(regeln: list[dict[str, Any]], art: str, doppel: set[int], ziel: int
                       ) -> list[dict[str, Any]] | None:
    """Filterregeln einer gespeicherten Ansicht: Doppel → Ziel, gleiche Regeln nur einmal. None = unverändert."""
    typen = ARTEN[art]["ansicht_regeln"]
    if not isinstance(regeln, list) or not all(isinstance(r, dict) for r in regeln):
        return None  # unbekannter Aufbau: lieber nichts ändern
    neu: list[dict[str, Any]] = []
    geaendert = False
    for r in regeln:
        rt, wert = r.get("rule_type"), r.get("value")
        if _int(rt) in typen and _int(wert) in doppel:
            wert, geaendert = str(ziel), True
        neu.append({"rule_type": rt, "value": wert})
    if not geaendert:
        return None
    aus: list[dict[str, Any]] = []
    for x in neu:
        if not any(y["rule_type"] == x["rule_type"] and str(y["value"]) == str(x["value"]) for y in aus):
            aus.append(x)
    return aus


def _wirksam(alg: int, match: str) -> bool:
    return alg == 6 or (1 <= alg <= 5 and bool(match.strip()))


def _regel_text(alg: int, match: str) -> str:
    name = ALGORITHMEN.get(alg, str(alg))
    return f"{name}: {match}" if match and alg != 6 else name


def _woerter(text: str) -> list[str]:
    """Wörter wie Paperless sie liest (in Anführungszeichen: eine Wortgruppe) – ohne Dopplung, Groß/klein egal."""
    aus: list[str] = []
    for gruppe, wort in re.findall(r'"([^"]+)"|(\S+)', text or ""):
        t = f'"{gruppe.strip()}"' if gruppe else wort
        if t.lower() not in (x.lower() for x in aus):
            aus.append(t)
    return aus


def regel_zusammenfuehren(ziel: dict[str, Any], doppel: list[dict[str, Any]]
                          ) -> tuple[dict[str, Any] | None, list[str], list[str]]:
    """Zuweisungsregel fürs Ziel → (neue Regel oder None, was übernommen wird, was nicht übernommen werden kann)."""
    alt = (int(ziel.get("matching_algorithm") or 0), str(ziel.get("match") or "").strip(),
           bool(ziel.get("is_insensitive", True)))
    alg, match, klein = alt
    zname = ziel.get("name") or ziel.get("id")
    uebernommen: list[str] = []
    nicht: list[str] = []
    for d in doppel:
        da, dm = int(d.get("matching_algorithm") or 0), str(d.get("match") or "").strip()
        dk = bool(d.get("is_insensitive", True))
        if not _wirksam(da, dm):
            continue
        name = d.get("name") or d.get("id")
        if not _wirksam(alg, match):
            alg, match, klein = da, dm, dk
            uebernommen.append(f"Zuweisungsregel von „{name}“ ({_regel_text(da, dm)})")
            continue
        if (da, dm, dk) == (alg, match, klein) or da == alg == 6:
            continue
        zusammen = None
        if da == alg == 1 and dk == klein:
            zusammen = " ".join(_woerter(f"{match} {dm}"))
        elif da == alg == 4 and dk == klein:
            zusammen = f"(?:{match})|(?:{dm})"
        if zusammen is not None and len(zusammen) <= MATCH_MAX:
            if zusammen != match:
                match = zusammen
                uebernommen.append(f"Wörter der Zuweisungsregel von „{name}“ ({dm})")
            continue
        nicht.append(f"Zuweisungsregel von „{name}“ ({_regel_text(da, dm)}) wird nicht übernommen – „{zname}“ hat "
                     f"schon eine eigene ({_regel_text(alg, match)}). Bei Bedarf in Paperless von Hand ergänzen.")
    if (alg, match, klein) == alt:
        return None, uebernommen, nicht
    return {"matching_algorithm": alg, "match": match, "is_insensitive": klein}, uebernommen, nicht


def _namen(objekte: list[dict[str, Any]]) -> str:
    return ", ".join(f"„{o.get('name')}“" for o in objekte)


def _dok(n: int) -> str:
    return f"{n} Dokument{'' if n == 1 else 'e'}"


# ---------------------------------------------------------------- Anfragen

async def _holen(anfrage: Anfrage, pfad: str, params: dict[str, Any] | None = None, *,
                 fehlend_ok: bool = False) -> Any:
    st, d = await anfrage("GET", pfad, params)
    if st == 404 and fehlend_ok:
        return None
    if st in (401, 403):
        raise PaperlessFehler(f"Paperless verweigert den Zugriff auf {pfad} ({st}).")
    if st == 404:
        raise PaperlessFehler(f"{pfad} gibt es in Paperless nicht (mehr).")
    if st >= 400:
        raise PaperlessFehler(f"Paperless antwortet bei {pfad} mit Fehler {st}: {_kurz(d)}")
    return d


async def alle(anfrage: Anfrage, pfad: str, params: dict[str, Any] | None = None, grenze: int = 20000
               ) -> list[dict[str, Any]]:
    """Alle Einträge einer Liste der API (Seite für Seite)."""
    aus: list[dict[str, Any]] = []
    seite = 1
    while len(aus) < grenze:
        d = await _holen(anfrage, pfad, {**(params or {}), "page": seite, "page_size": SEITE})
        if isinstance(d, list):  # ältere Paperless-Versionen: Liste ohne Seiten
            return aus + d
        aus += list((d or {}).get("results") or [])
        if not (d or {}).get("next"):
            break
        seite += 1
    return aus


async def _schreiben(anfrage: Anfrage, methode: str, pfad: str, daten: Any, was: str) -> Any:
    st, d = await anfrage(methode, pfad, None, daten)
    if st in (401, 403):
        raise PaperlessFehler(f"{was}: Paperless verweigert die Änderung ({st}).")
    if st >= 400:
        raise PaperlessFehler(f"{was}: Paperless antwortet mit Fehler {st} – {_kurz(d)}")
    return d


async def kennungen(anfrage: Anfrage, art: str, werte: list[Any]) -> list[int]:
    """Kennungen oder Namen → Kennungen. Namen gelten genau (Groß/klein zählt), sonst nur, wenn eindeutig."""
    if art not in ARTEN:
        raise PaperlessFehler(f"Unbekannte Art „{art}“ – erlaubt sind tags, document_types und correspondents.")
    aus: list[int] = []
    for w in werte:
        nr = _int(w)
        if nr is None:
            name = str(w or "").strip()
            treffer = await alle(anfrage, f"{art}/", {"name__iexact": name})
            genau = [t for t in treffer if t.get("name") == name]
            wahl = genau if genau else treffer
            if len(wahl) != 1:
                raise PaperlessFehler(f"„{name}“ gibt es nicht als {ARTEN[art]['einzahl']}." if not wahl else
                                      f"„{name}“ ist nicht eindeutig: {_namen(wahl)}.")
            nr = int(wahl[0]["id"])
        aus.append(nr)
    return aus


async def _dokumente_mit(anfrage: Anfrage, art: str, filter_: str, ids: set[int]) -> dict[int, list[int]]:
    """Dokumente, die eines der Objekte tragen → {Dokument: [getragene Objekte aus ids]}. Paperless übergeht einen
    unlesbaren Filter und liefert dann alle Dokumente – deshalb zählt nur, was das Dokument wirklich trägt."""
    feld = ARTEN[art]["feld"]
    roh = await alle(anfrage, "documents/", {filter_: ",".join(str(i) for i in sorted(ids)), "fields": f"id,{feld}"})
    aus: dict[int, list[int]] = {}
    for d in roh:
        w = d.get(feld)
        getragen = [_int(x) for x in w] if isinstance(w, list) else [_int(w)]
        treffer = [x for x in getragen if x in ids]
        if treffer and _int(d.get("id")) is not None:
            aus[int(d["id"])] = treffer
    return aus


async def _aufgaben_fehler(anfrage: Anfrage, aufgaben: list[str]) -> str | None:
    """Ist eine der Bulk-Edit-Aufgaben fehlgeschlagen? (Paperless 3: Aufgaben; ältere Versionen haben keine.)"""
    for tid in aufgaben:
        st, d = await anfrage("GET", "tasks/", {"task_id": tid})
        if st >= 400:
            continue
        liste = d if isinstance(d, list) else (d or {}).get("results") or []
        for t in liste:
            if str(t.get("status") or "").lower() in ("failure", "revoked"):
                daten = t.get("result_data") if isinstance(t.get("result_data"), dict) else {}
                return str(t.get("result") or daten.get("error_message") or daten.get("reason")
                           or t.get("status"))[:200]
    return None


async def _vorfahren(anfrage: Anfrage, tag: dict[str, Any]) -> list[dict[str, Any]]:
    """Übergeordnete Tags, vom direkten bis zum obersten (Paperless erlaubt 5 Ebenen)."""
    kette: list[dict[str, Any]] = []
    p = _int(tag.get("parent"))
    while p is not None and len(kette) < 6:
        obj = await _holen(anfrage, f"tags/{p}/", fehlend_ok=True)
        if not obj:
            break
        kette.append(obj)
        p = _int(obj.get("parent"))
    return kette


# ---------------------------------------------------------------- Zusammenführen

async def zusammenfuehren(anfrage: Anfrage, art: str, ziel_id: int, doppel_ids: list[int], *, vorschau: bool = True,
                          schlafen: Callable[[float], Awaitable[Any]] | None = None, warten_s: float | None = None,
                          takt_s: float | None = None, uhr: Callable[[], float] = time.monotonic) -> dict[str, Any]:
    """Doppel in das Ziel zusammenführen. vorschau=True (Probelauf) ändert nichts und zeigt nur, was passieren würde.

    Ergebnis: ok, vorschau, ausgefuehrt (ob in Paperless schon etwas geändert wurde), ziel, doppel, dokumente,
    schritte (was sich ändert), erledigt (was schon geändert ist), warnungen, fehler, text.
    """
    erg: dict[str, Any] = {"ok": False, "vorschau": vorschau, "art": art, "ausgefuehrt": False, "ziel": None,
                           "doppel": [], "dokumente": 0, "schritte": [], "erledigt": [], "warnungen": [],
                           "fehler": None, "text": ""}
    if art not in ARTEN:
        erg["fehler"] = f"Unbekannte Art „{art}“ – erlaubt sind tags, document_types und correspondents."
        return erg
    ziel_id = int(ziel_id)
    doppel: list[int] = []
    for d in doppel_ids:
        d = _int(d)
        if d is not None and d != ziel_id and d not in doppel:
            doppel.append(d)
    if not doppel:
        erg["fehler"] = "Nichts zum Zusammenführen – es fehlen Doppel, oder sie sind das Ziel selbst."
        return erg
    if len(doppel) > MAX_DOPPEL:
        erg["fehler"] = f"Höchstens {MAX_DOPPEL} Doppel auf einmal."
        return erg
    schlafen = schlafen or asyncio.sleep
    warten_s = WARTEN_S if warten_s is None else warten_s
    takt_s = TAKT_S if takt_s is None else takt_s
    try:
        await _zusammenfuehren(anfrage, art, ziel_id, doppel, vorschau, erg, schlafen, warten_s, takt_s, uhr)
    except Exception as err:  # noqa: BLE001 – auch Unerwartetes meldet, was schon geändert ist
        if not isinstance(err, PaperlessFehler):
            _LOGGER.exception("Zusammenführen: unerwarteter Fehler")
        erg["ok"] = False
        text = str(err) if isinstance(err, PaperlessFehler) else f"Unerwarteter Fehler ({err.__class__.__name__}: {err})."
        if erg.get("geloescht"):
            text += f" Schon gelöscht: {', '.join(f'„{n}“' for n in erg['geloescht'])}."
        elif erg["ausgefuehrt"] and "Nichts gelöscht" not in text:
            text += " Nichts gelöscht."
        erg["fehler"] = text
    if erg["fehler"]:
        erg["text"] = (f"Nicht zusammengeführt: {erg['fehler']}" if not erg["erledigt"] else
                       f"Abgebrochen: {erg['fehler']} Schon erledigt: {'; '.join(erg['erledigt'])}.")
    return erg


async def _zusammenfuehren(anfrage: Anfrage, art: str, ziel_id: int, doppel_ids: list[int], vorschau: bool,
                         erg: dict[str, Any], schlafen: Callable[[float], Awaitable[Any]], warten_s: float,
                         takt_s: float, uhr: Callable[[], float]) -> None:
    a = ARTEN[art]
    menge = set(doppel_ids)
    warnungen: list[str] = erg["warnungen"]
    hindernisse: list[str] = []

    # Wer greift zu? Nur ein Administrator sieht sicher alle Dokumente.
    st, ui = await anfrage("GET", "ui_settings/", None)
    ich = (ui or {}).get("user") if st < 400 and isinstance(ui, dict) else None
    if isinstance(ich, dict):
        erg["paperless_version"] = (ui.get("settings") or {}).get("version")
        if not ich.get("is_superuser"):
            hindernisse.append(f"Der Paperless-Zugang von Home Assistant („{ich.get('username')}“) ist kein "
                               "Administrator – er sieht womöglich nicht alle Dokumente. Zusammenführen geht nur mit "
                               "einem Administrator-Zugang (Paperless-ngx-Integration in Home Assistant).")
    else:
        warnungen.append("Ob der Paperless-Zugang Administrator ist, ließ sich nicht prüfen.")

    ziel = await _holen(anfrage, f"{art}/{ziel_id}/", fehlend_ok=True)
    if not ziel:
        raise PaperlessFehler(f"Das Ziel (Nr. {ziel_id}) gibt es in Paperless nicht (mehr) – „Aktualisieren“ holt "
                              "den neuen Stand.")
    doppel: list[dict[str, Any]] = []
    for d in doppel_ids:
        obj = await _holen(anfrage, f"{art}/{d}/", fehlend_ok=True)
        if not obj:
            raise PaperlessFehler(f"{a['einzahl']} Nr. {d} gibt es in Paperless nicht (mehr) – „Aktualisieren“ holt "
                                  "den neuen Stand.")
        doppel.append(obj)
    zname = ziel.get("name")
    erg["ziel"] = {"id": ziel_id, "name": zname}
    erg["doppel"] = [{"id": int(d["id"]), "name": d.get("name")} for d in doppel]
    for o in [ziel, *doppel]:
        if o.get("user_can_change") is False:
            hindernisse.append(f"„{o.get('name')}“ darf der Paperless-Zugang nicht ändern.")
    if art == "tags" and any(d.get("is_inbox_tag") for d in doppel) and not ziel.get("is_inbox_tag"):
        hindernisse.append("Ein Posteingangs-Tag lässt sich nur mit einem anderen Posteingangs-Tag zusammenführen.")

    # Dokumente mit Doppel und mit Ziel
    mit_doppel = await _dokumente_mit(anfrage, art, a["filter"], menge)
    mit_ziel = set(await _dokumente_mit(anfrage, art, a["ziel_filter"], {ziel_id}))
    doks = sorted(mit_doppel)
    erg["dokumente"] = len(doks)
    je_doppel = {d: sum(1 for t in mit_doppel.values() if d in t) for d in doppel_ids}
    for x in erg["doppel"]:
        x["anzahl"] = je_doppel.get(x["id"], 0)
    erg["ziel"]["anzahl"] = len(mit_ziel)
    neu = len(set(doks) - mit_ziel)

    # Rangfolge der Tags: Ziel unter einem Doppel → höher hängen; Unter-Tags der Doppel → unter das Ziel
    ziel_parent: tuple[bool, int | None] = (False, None)
    umhaengen: list[dict[str, Any]] = []
    if art == "tags":
        kette = await _vorfahren(anfrage, ziel)
        oben = max((i for i, p in enumerate(kette) if _int(p.get("id")) in menge), default=None)
        if oben is not None:
            ziel_parent = (True, _int(kette[oben + 1]["id"]) if oben + 1 < len(kette) else None)
        for d in doppel:
            for kind in d.get("children") or []:
                kid = _int(kind.get("id") if isinstance(kind, dict) else kind)
                if kid is None or kid == ziel_id or kid in menge or any(u["id"] == kid for u in umhaengen):
                    continue
                kname = kind.get("name") if isinstance(kind, dict) else kid
                umhaengen.append({"id": kid, "name": kname, "von": d.get("name")})

    regel, regel_ok, regel_nicht = regel_zusammenfuehren(ziel, doppel)
    warnungen.extend(regel_nicht)

    # Verweise: gespeicherte Ansichten, Mailregeln, Workflows
    ansichten: list[dict[str, Any]] = []
    try:
        for v in await alle(anfrage, "saved_views/"):
            neu_regeln = regeln_umschreiben(v.get("filter_rules") or [], art, menge, ziel_id)
            if neu_regeln is not None:
                ansichten.append({"id": v["id"], "name": v.get("name"), "filter_rules": neu_regeln})
    except PaperlessFehler as err:
        warnungen.append(f"Gespeicherte Ansichten nicht geprüft ({err}).")
    mailregeln: list[dict[str, Any]] = []
    try:
        for m in await alle(anfrage, "mail_rules/"):
            felder = aenderungen(m, art, menge, ziel_id)
            if felder:
                mailregeln.append({"id": m["id"], "name": m.get("name"), "felder": felder})
    except PaperlessFehler as err:
        warnungen.append(f"Mailregeln nicht geprüft ({err}).")
    workflow_teile: list[dict[str, Any]] = []
    try:
        for w in await alle(anfrage, "workflows/"):
            for t in w.get("triggers") or []:
                felder = aenderungen(t, art, menge, ziel_id)
                if felder and _int(t.get("id")) is not None:
                    felder.update({k: t[k] for k in AUSLOESER_PFLICHT if k in t})
                    workflow_teile.append({"pfad": f"workflow_triggers/{t['id']}/", "name": w.get("name"),
                                           "teil": "Auslöser", "felder": felder})
            for x in w.get("actions") or []:
                felder = aenderungen(x, art, menge, ziel_id)
                if felder and _int(x.get("id")) is not None:
                    workflow_teile.append({"pfad": f"workflow_actions/{x['id']}/", "name": w.get("name"),
                                           "teil": "Aktion", "felder": felder})
    except PaperlessFehler as err:
        warnungen.append(f"Workflows nicht geprüft ({err}).")

    # Was passiert – für Probelauf und Ergebnis
    dnamen = _namen(doppel)
    schritte: list[str] = erg["schritte"]
    if doks:
        verb = "bekommt" if len(doks) == 1 else "bekommen"
        wie = {"tags": f"{verb} den Tag „{zname}“", "correspondents": f"{verb} den Korrespondenten „{zname}“",
               "document_types": f"{verb} den Dokumenttyp „{zname}“"}[art]
        schritte.append(f"{_dok(len(doks))} mit {dnamen} {wie}" + (f" ({neu} davon neu)" if neu != len(doks) else ""))
    else:
        schritte.append(f"Kein Dokument trägt {dnamen} – es wird nur gelöscht.")
    if ziel_parent[0]:
        schritte.append(f"„{zname}“ hängt danach eine Ebene höher (lag unter einem der Doppel).")
    for u in umhaengen:
        schritte.append(f"Unter-Tag „{u['name']}“ (bisher unter „{u['von']}“) hängt danach unter „{zname}“.")
    for t in regel_ok:
        schritte.append(f"{t} gilt danach für „{zname}“.")
    for v in ansichten:
        schritte.append(f"Gespeicherte Ansicht „{v['name']}“ filtert danach nach „{zname}“.")
    for m in mailregeln:
        schritte.append(f"Mailregel „{m['name']}“ setzt danach „{zname}“.")
    for t in workflow_teile:
        schritte.append(f"Workflow „{t['name']}“ ({t['teil']}) nutzt danach „{zname}“.")
    schritte.append(f"Danach gelöscht: {dnamen}.")

    if hindernisse:
        raise PaperlessFehler(" ".join(hindernisse))
    if vorschau:
        erg["ok"] = True
        erg["text"] = f"Probelauf: {dnamen} → „{zname}“, {_dok(len(doks))} – geändert wurde noch nichts."
        return

    # ---------------- Ausführen
    erledigt: list[str] = erg["erledigt"]

    def los() -> None:
        erg["ausgefuehrt"] = True

    if ziel_parent[0]:
        los()
        await _schreiben(anfrage, "PATCH", f"tags/{ziel_id}/", {"parent": ziel_parent[1]},
                         f"„{zname}“ höher hängen")
        erledigt.append(f"„{zname}“ eine Ebene höher gehängt")
    for u in umhaengen:
        los()
        await _schreiben(anfrage, "PATCH", f"tags/{u['id']}/", {"parent": ziel_id}, f"Unter-Tag „{u['name']}“")
        erledigt.append(f"Unter-Tag „{u['name']}“ unter „{zname}“ gehängt")

    if doks:
        aufgaben: list[str] = []
        for i in range(0, len(doks), BULK_JE):
            teil = doks[i:i + BULK_JE]
            if art == "tags":
                koerper = {"documents": teil, "method": "modify_tags",
                           "parameters": {"add_tags": [ziel_id], "remove_tags": doppel_ids}}
            elif art == "correspondents":
                koerper = {"documents": teil, "method": "set_correspondent", "parameters": {"correspondent": ziel_id}}
            else:
                koerper = {"documents": teil, "method": "set_document_type", "parameters": {"document_type": ziel_id}}
            los()
            antwort = await _schreiben(anfrage, "POST", "documents/bulk_edit/", koerper, "Dokumente umstellen")
            if isinstance(antwort, dict) and antwort.get("task_id"):
                aufgaben.append(str(antwort["task_id"]))
        # Paperless 3 arbeitet den Bulk-Edit als Aufgabe ab: warten, bis kein Dokument mehr ein Doppel trägt
        ende = uhr() + warten_s
        while True:
            rest = len(await _dokumente_mit(anfrage, art, a["filter"], menge))
            if not rest:
                break
            fehler = await _aufgaben_fehler(anfrage, aufgaben)
            if fehler:
                raise PaperlessFehler(f"Paperless konnte die Dokumente nicht umstellen ({fehler}).")
            if uhr() >= ende:
                raise PaperlessFehler(f"Nach {int(warten_s)} s tragen noch {_dok(rest)} ein Doppel – Paperless "
                                      "arbeitet wohl noch daran. Nichts gelöscht; „Zusammenführen“ später noch einmal "
                                      "tippen, dann geht es dort weiter.")
            await schlafen(takt_s)
        fehlen = set(doks) - set(await _dokumente_mit(anfrage, art, a["ziel_filter"], {ziel_id}))
        if fehlen:
            raise PaperlessFehler(f"{_dok(len(fehlen))} tragen „{zname}“ nicht, obwohl sie umgestellt sein sollten.")
        erledigt.append(f"{_dok(len(doks))} umgestellt")

    if regel:
        los()
        await _schreiben(anfrage, "PATCH", f"{art}/{ziel_id}/", regel, f"Zuweisungsregel von „{zname}“")
        erledigt.append("Zuweisungsregel ergänzt")
    for v in ansichten:
        los()
        await _schreiben(anfrage, "PATCH", f"saved_views/{v['id']}/", {"filter_rules": v["filter_rules"]},
                         f"Gespeicherte Ansicht „{v['name']}“")
        erledigt.append(f"Ansicht „{v['name']}“ umgestellt")
    for m in mailregeln:
        los()
        await _schreiben(anfrage, "PATCH", f"mail_rules/{m['id']}/", m["felder"], f"Mailregel „{m['name']}“")
        erledigt.append(f"Mailregel „{m['name']}“ umgestellt")
    for t in workflow_teile:
        los()
        await _schreiben(anfrage, "PATCH", t["pfad"], t["felder"], f"Workflow „{t['name']}“ ({t['teil']})")
        erledigt.append(f"Workflow „{t['name']}“ umgestellt")

    geloescht: list[str] = erg.setdefault("geloescht", [])
    for d in doppel:
        los()
        st, antwort = await anfrage("DELETE", f"{art}/{d['id']}/", None, None)
        if st >= 400 and st != 404:
            raise PaperlessFehler(f"„{d.get('name')}“ ließ sich nicht löschen ({st}: {_kurz(antwort)}).")
        geloescht.append(str(d.get("name")))
    for d in doppel:
        st, _ = await anfrage("GET", f"{art}/{d['id']}/", None, None)
        if st != 404:
            warnungen.append(f"„{d.get('name')}“ ist in Paperless noch zu sehen.")
    erledigt.append(f"gelöscht: {', '.join(f'„{n}“' for n in geloescht)}")
    erg["ok"] = True
    erg["text"] = (f"Zusammengeführt: {dnamen} → „{zname}“ – {_dok(len(doks))} umgestellt, "
                   f"{len(geloescht)} {a['einzahl'] if len(geloescht) == 1 else a['mehrzahl']} gelöscht.")


# ---------------------------------------------------------------- Unbenutzte Tags und Dokumenttypen (ab 1.15.0)

UNBENUTZT_ARTEN = {"tag": "tags", "typ": "document_types"}
UNBENUTZT_MAX = 60  # Einträge je Aufruf
SICHERUNG_FELDER = ("name", "color", "match", "matching_algorithm", "is_insensitive", "parent")


async def _verweise(anfrage: Anfrage, art: str, nr: int) -> list[str]:
    """Wo ein Tag bzw. Dokumenttyp noch eingetragen ist: gespeicherte Ansichten, Mailregeln, Workflows."""
    menge = {nr}
    aus: list[str] = []
    for v in await alle(anfrage, "saved_views/"):
        if any(_int(r.get("rule_type")) in ARTEN[art]["ansicht_regeln"] and _int(r.get("value")) == nr
               for r in v.get("filter_rules") or [] if isinstance(r, dict)):
            aus.append(f"Ansicht „{v.get('name')}“")
    for m in await alle(anfrage, "mail_rules/"):
        if aenderungen(m, art, menge, nr):
            aus.append(f"Mailregel „{m.get('name')}“")
    for w in await alle(anfrage, "workflows/"):
        if any(aenderungen(t, art, menge, nr) for t in [*(w.get("triggers") or []), *(w.get("actions") or [])]):
            aus.append(f"Workflow „{w.get('name')}“")
    return aus


async def unbenutzt_pruefen(anfrage: Anfrage, art: str, nr: int) -> dict[str, Any]:
    """Darf ein unbenutzter Tag bzw. Dokumenttyp weg? Frisch aus Paperless geprüft: kein Dokument trägt ihn, er ist kein
    Posteingangs-Tag, hat keine Unter-Tags, keine Ansicht, Mailregel oder kein Workflow nutzt ihn, und der Zugang darf
    ihn ändern. Ergebnis: ok, objekt (wie Paperless ihn liefert), gruende (warum nicht)."""
    pfad = UNBENUTZT_ARTEN.get(art)
    if pfad is None:
        raise PaperlessFehler(f"Unbekannte Art „{art}“ – tag oder typ.")
    obj = await _holen(anfrage, f"{pfad}/{int(nr)}/", fehlend_ok=True)
    if not obj:
        return {"ok": False, "objekt": None, "gruende": ["gibt es in Paperless nicht mehr"]}
    gruende: list[str] = []
    n = len(await _dokumente_mit(anfrage, pfad, ARTEN[pfad]["filter"], {int(nr)}))
    if n:
        gruende.append(f"{_dok(n)} {'trägt' if n == 1 else 'tragen'} ihn")
    if art == "tag" and obj.get("is_inbox_tag"):
        gruende.append("ist der Posteingangs-Tag")
    if art == "tag" and obj.get("children"):
        gruende.append("hat Unter-Tags")
    if obj.get("user_can_change") is False:
        gruende.append("der Paperless-Zugang darf ihn nicht ändern")
    try:
        verweise = await _verweise(anfrage, pfad, int(nr))
    except PaperlessFehler as err:
        verweise = [f"Verweise nicht prüfbar ({err})"]
    if verweise:
        gruende.append("wird noch verwendet: " + ", ".join(verweise))
    return {"ok": not gruende, "objekt": obj, "gruende": gruende}


async def _admin_pruefen(anfrage: Anfrage) -> str | None:
    st, ui = await anfrage("GET", "ui_settings/", None)
    ich = (ui or {}).get("user") if st < 400 and isinstance(ui, dict) else None
    if isinstance(ich, dict) and not ich.get("is_superuser"):
        return (f"Der Paperless-Zugang von Home Assistant („{ich.get('username')}“) ist kein Administrator – er sieht "
                "womöglich nicht alle Dokumente. Löschen geht nur mit einem Administrator-Zugang.")
    return None


async def unbenutzt_loeschen(anfrage: Anfrage, eintraege: list[dict[str, Any]], *, vorschau: bool = False
                             ) -> dict[str, Any]:
    """Unbenutzte Tags bzw. Dokumenttypen löschen – jeder wird vorher frisch geprüft (unbenutzt_pruefen); was doch
    verwendet wird, bleibt mit Grund stehen. Je gelöschtem Eintrag eine Sicherung (Name, Farbe, Zuweisungsregel,
    übergeordneter Tag) zum Wiederherstellen. vorschau=True ändert nichts."""
    erg: dict[str, Any] = {"ok": True, "vorschau": vorschau, "ergebnisse": [], "text": ""}
    hindernis = await _admin_pruefen(anfrage)
    if hindernis:
        return {**erg, "ok": False, "text": hindernis}
    for e in eintraege[:UNBENUTZT_MAX]:
        art, nr = str(e.get("art") or ""), _int(e.get("id"))
        if art not in UNBENUTZT_ARTEN or nr is None:
            erg["ergebnisse"].append({"art": art, "id": e.get("id"), "name": e.get("name"), "geloescht": False,
                                      "grund": "unbekannter Eintrag"})
            continue
        p = await unbenutzt_pruefen(anfrage, art, nr)
        obj = p["objekt"] or {}
        eintrag = {"art": art, "id": nr, "name": obj.get("name") or e.get("name"), "geloescht": False}
        if not p["ok"]:
            erg["ergebnisse"].append({**eintrag, "grund": "; ".join(p["gruende"])})
            continue
        if vorschau:
            erg["ergebnisse"].append({**eintrag, "loeschbar": True})
            continue
        st, antwort = await anfrage("DELETE", f"{UNBENUTZT_ARTEN[art]}/{nr}/", None, None)
        if st >= 400 and st != 404:
            erg["ergebnisse"].append({**eintrag, "grund": f"Paperless lehnt ab ({st}: {_kurz(antwort)})"})
            continue
        erg["ergebnisse"].append({**eintrag, "geloescht": True,
                                  "sicherung": {k: obj.get(k) for k in SICHERUNG_FELDER if obj.get(k) is not None}})
    weg = [x for x in erg["ergebnisse"] if x.get("geloescht")]
    bleibt = [x for x in erg["ergebnisse"] if not x.get("geloescht") and not x.get("loeschbar")]
    if vorschau:
        n = len([x for x in erg["ergebnisse"] if x.get("loeschbar")])
        gesamt = len(erg["ergebnisse"])
        if gesamt == 1:
            x = erg["ergebnisse"][0]
            erg["text"] = (f"„{x['name']}“ lässt sich löschen." if n else
                           f"„{x['name']}“ lässt sich nicht löschen: {x.get('grund') or 'unbekannt'}.")
            erg["ok"] = bool(n)
            return erg
        erg["text"] = f"{n} von {gesamt} {'lässt' if n == 1 else 'lassen'} sich löschen."
    else:
        erg["text"] = ("Gelöscht: " + ", ".join("„" + str(x["name"]) + "“" for x in weg) + "." if weg
                       else "Nichts gelöscht.")
    if bleibt:
        erg["text"] += " Bleibt: " + "; ".join(f"„{x['name']}“ ({x['grund']})" for x in bleibt) + "."
    erg["ok"] = not bleibt
    return erg


async def wiederherstellen(anfrage: Anfrage, art: str, sicherung: dict[str, Any]) -> dict[str, Any]:
    """Gelöschten Tag bzw. Dokumenttyp aus der Sicherung neu anlegen (gibt es den Namen inzwischen, gilt der)."""
    pfad = UNBENUTZT_ARTEN.get(art)
    name = str((sicherung or {}).get("name") or "").strip()
    if pfad is None or not name:
        raise PaperlessFehler("Zum Wiederherstellen fehlen Art oder Name.")
    vorhanden = [o for o in await alle(anfrage, f"{pfad}/", {"name__iexact": name}) if o.get("name") == name]
    if vorhanden:
        return {"ok": True, "id": int(vorhanden[0]["id"]), "name": name, "text": f"„{name}“ gibt es schon wieder."}
    daten = {k: v for k, v in sicherung.items() if k in SICHERUNG_FELDER and k != "parent" and v is not None}
    if art == "tag" and _int(sicherung.get("parent")) is not None:
        if await _holen(anfrage, f"tags/{int(sicherung['parent'])}/", fehlend_ok=True):
            daten["parent"] = int(sicherung["parent"])
    neu = await _schreiben(anfrage, "POST", f"{pfad}/", daten, f"„{name}“ wiederherstellen")
    return {"ok": True, "id": _int((neu or {}).get("id")), "name": name, "text": f"„{name}“ ist wieder da."}
