"""Ordnung in Paperless: zählen, auseinandernehmen, Lücken und Unordnung finden, Vorschläge machen.

Grundlage sind nur die Metadaten (Titel, Datum, Korrespondent, Typ, Tags) – keine Inhalte. Dazu die reine Logik fürs
Zusammenführen fast gleicher Einträge (ab 1.12.0): Eintrag finden, prüfen, Aufträge für Paperless, Rückmeldung.

Ab 1.15.0: Befunde, die Claude erledigen kann, tragen ``aktion`` (was der Knopf beim peBs Assistenten bestellt, Dienst
``pebs_assistent.paperless_auftrag``), mögliche Doppel ``doppel_gruppen``. „So lassen“ (``ausnahmen`` je Befund) nimmt
Dokumente aus einem Befund; unbenutzte Tags und Typen haben Kennungen (``eintraege``) – was ein aktiver Workflow
vergibt oder für einen offenen Vorschlag angelegt ist (Grundsteuer), gilt als vorbereitet, „Behalten“ merkt sich der
Rest (``behalten``).
"""

from __future__ import annotations

import datetime as dt
import re
from collections import Counter
from difflib import SequenceMatcher
from typing import Any

DATEINAME = re.compile(r"^(?:\d{4}-\d{2}-\d{2}[ _]\d{2}[-_]\d{2}(?:[-_]\d{2})?|img[_-]|pxl[_-]|doc-\d|scan|download|"
                       r"\d{8}[_-]|_?\d{9,}|screenshot|dok\d|dsc\d|file|unbenannt)|\.(?:pdf|jpe?g|png|docx?)$", re.I)
SENSIBEL = re.compile(r"passw|kennw|zugangsdaten|\bpin\b|\btan\b|login", re.I)
DOKUMENTE_MAX = 200  # Dokumente je Befund in „dokumente“ (die Karte lädt sie mit)
SYNONYME = {"pv": "photovoltaik", "photovoltaikanlage": "photovoltaik", "solaranlage": "photovoltaik",
            "eauto": "elektroauto", "emobilitaet": "elektroauto", "kfz": "auto", "pkw": "auto"}
# Knöpfe „von Claude erledigen lassen“ (ab 1.15.0): Befund → was (Dienst pebs_assistent.paperless_auftrag) und Text
AKTIONEN = {
    "ordnung_posteingang": {"was": "posteingang", "knopf": "Fehlendes ergänzen"},
    "ordnung_unplausibel": {"was": "datum", "knopf": "Datum prüfen"},
    "ordnung_dateiname": {"was": "titel", "knopf": "Titel vergeben"},
    "ordnung_doppelt": {"was": "doppel", "knopf": "Doppel prüfen"},
    "ordnung_ohne_typ": {"was": "dokumenttyp", "knopf": "Dokumenttypen zuordnen"},
    "ordnung_ohne_korr": {"was": "korrespondent", "knopf": "Korrespondenten zuordnen"},
    "ordnung_ohne_tag": {"was": "tags", "knopf": "Tags vergeben"},
}
DOPPEL_GRUPPEN_MAX = 100
# Zusammenführen: Art → (Pfad in der Paperless-API, Filter für deren Dokumente, Satzteil für die Rückmeldung)
ARTEN = {
    "korrespondent": ("correspondents", "correspondent__id", "den Korrespondenten"),
    "typ": ("document_types", "document_type__id", "den Dokumenttyp"),
    "tag": ("tags", "tags__id__all", "den Tag"),
}


class OrdnungsFehler(ValueError):
    """Zusammenführen geht so nicht (Eintrag fehlt, ist nicht eindeutig oder darf nicht weg)."""


def _norm(name: str) -> str:
    n = name.lower().replace("ä", "ae").replace("ö", "oe").replace("ü", "ue").replace("ß", "ss")
    n = re.sub(r"[^a-z0-9]", "", n)
    n = SYNONYME.get(n, n)
    for endung in ("en", "e", "n", "s"):
        if len(n) > 5 and n.endswith(endung):
            n = n[: -len(endung)]
            break
    return SYNONYME.get(n, n)


def aehnliche(namen: list[dict[str, Any]]) -> list[list[dict[str, Any]]]:
    """Gruppen von Tags/Typen mit fast gleichem Namen (Schreibweise, Mehrzahl, Synonyme)."""
    gruppen: list[list[dict[str, Any]]] = []
    for x in namen:
        nx = _norm(x["name"])
        if not nx:
            continue
        for g in gruppen:
            ng = _norm(g[0]["name"])
            kurz, lang = sorted((nx, ng), key=len)
            if nx == ng or SequenceMatcher(None, nx, ng).ratio() >= 0.9 or (
                    len(kurz) >= 5 and lang.startswith(kurz) and len(kurz) / len(lang) >= 0.7):
                g.append(x)
                break
        else:
            gruppen.append([x])
    return [g for g in gruppen if len(g) > 1]


def workflows_kurz(roh: list[dict[str, Any]] | None) -> list[dict[str, Any]]:
    """Paperless-Workflows auf das kürzen, was die Vorschläge brauchen: aktiv? welche Typen und Tags werden gesetzt?"""
    aus = []
    for w in roh or []:
        aktionen = [a for a in w.get("actions") or [] if isinstance(a, dict)]
        aus.append({"id": w.get("id"), "name": str(w.get("name") or ""), "aktiv": bool(w.get("enabled", True)),
                    "typen": sorted({a["assign_document_type"] for a in aktionen if a.get("assign_document_type")}),
                    "tags": sorted({t for a in aktionen for t in a.get("assign_tags") or []})})
    return aus


def _vorschlaege_erledigt_pruefen(inv: dict[str, Any], docs: list[dict[str, Any]], tags: dict[Any, dict[str, Any]],
                                  typen: dict[Any, dict[str, Any]]) -> list[str]:
    """Vorschläge zu Workflows und Grundsteuer – nur solange sie in Paperless nicht erledigt sind (ab 1.12.2).

    Workflows: erledigt, sobald ein aktiver Workflow einen Typ „Rechnung“ setzt. Ohne gelesene Workflows (ältere
    Übersicht, Token ohne Recht darauf) bleibt der Vorschlag stehen.
    Grundsteuer: erledigt, sobald ein Dokument den Tag „Grundsteuer“ (oder einen Typ mit Grundsteuer) hat. Sind Typ
    „Bescheid“ und Tag schon angelegt, fehlen nur noch die Bescheide – dann sagt der Vorschlag genau das.
    """
    def name(o: dict[str, Any]) -> str:
        return str(o.get("name") or "").strip().lower()

    aus = []
    workflows = inv.get("workflows")
    rechnung = {i for i, t in typen.items() if "rechnung" in name(t)}
    if workflows is None or not any(w.get("aktiv") and set(w.get("typen") or []) & rechnung for w in workflows):
        aus.append("Workflows: Rechnungen von Versorgern automatisch mit Typ „Rechnung“, "
                   "Tag „Haus/Energie“ und Korrespondent versehen.")
    gs_tags = {i for i, t in tags.items() if "grundsteuer" in name(t)}
    gs_typen = {i for i, t in typen.items() if "grundsteuer" in name(t)}
    if not any(set(dk.get("tags") or []) & gs_tags or dk.get("document_type") in gs_typen for dk in docs):
        if gs_tags and any(name(t) in ("bescheid", "bescheide") for t in typen.values()):
            aus.append("Grundsteuer: Typ „Bescheid“ und Tag „Grundsteuer“ sind angelegt, aber noch kein Bescheid in "
                       "Paperless – die Bescheide vom Finanzamt (Grundsteuerwert, Messbetrag) und den "
                       "Grundsteuerbescheid der Gemeinde einscannen und importieren.")
        else:
            aus.append("Dokumenttyp „Bescheid“ und Tag „Grundsteuer“ anlegen und die Bescheide von Finanzamt "
                       "und Gemeinde ablegen.")
    return aus


def doppel_gruppen(docs: list[dict[str, Any]]) -> list[list[int]]:
    """Mögliche Doppel als Gruppen: gleicher Titel und gleiches Datum oder gleicher Dateiname – wer über einen der
    beiden Wege zusammenhängt, steht in einer Gruppe (häufige Dateinamen wie „scan.pdf“ zählen nur mit gleichem
    Datum)."""
    eltern: dict[int, int] = {}

    def wurzel(x: int) -> int:
        while eltern.setdefault(x, x) != x:
            eltern[x] = eltern[eltern[x]]
            x = eltern[x]
        return x

    schluessel: dict[tuple[str, ...], list[int]] = {}
    for dk in docs:
        nr = int(dk["id"])
        titel = _norm(dk.get("title") or "")
        datum = str(dk.get("created") or "")[:10]
        datei = (dk.get("original_file_name") or "").lower()
        if titel:
            schluessel.setdefault(("t", titel, datum), []).append(nr)
        if datei:
            schluessel.setdefault(("d", datei), []).append(nr)
    for ids in schluessel.values():
        for nr in ids[1:]:
            eltern[wurzel(nr)] = wurzel(ids[0])
    gruppen: dict[int, list[int]] = {}
    for ids in schluessel.values():
        if len(ids) > 1:
            for nr in ids:
                g = gruppen.setdefault(wurzel(nr), [])
                if nr not in g:
                    g.append(nr)
    return sorted((sorted(g) for g in gruppen.values() if len(g) > 1), key=lambda g: -g[-1])[:DOPPEL_GRUPPEN_MAX]


def _int(x: Any) -> int | None:
    try:
        return int(x)
    except (TypeError, ValueError):
        return None


def _vorbereitet(inv: dict[str, Any], tags: dict[Any, dict[str, Any]], typen: dict[Any, dict[str, Any]],
                 vorschlaege_offen: list[str]) -> dict[tuple[str, int], str]:
    """Tags und Typen, die mit Absicht (noch) kein Dokument tragen (ab 1.15.0): ein aktiver Workflow vergibt sie, oder
    sie sind für einen offenen Vorschlag angelegt (Grundsteuer: Tag „Grundsteuer“ und Typ „Bescheid“, bis der erste
    Bescheid da ist). Sie zählen nicht als unbenutzt und lassen sich nicht über die Karte löschen."""
    aus: dict[tuple[str, int], str] = {}
    for w in inv.get("workflows") or []:
        if not w.get("aktiv"):
            continue
        for t in w.get("tags") or []:
            if _int(t) is not None:
                aus.setdefault(("tag", int(t)), f"Workflow „{w.get('name')}“ vergibt ihn")
        for t in w.get("typen") or []:
            if _int(t) is not None:
                aus.setdefault(("typ", int(t)), f"Workflow „{w.get('name')}“ vergibt ihn")
    if any(v.startswith("Grundsteuer:") for v in vorschlaege_offen):
        for nr, t in tags.items():
            if "grundsteuer" in str(t.get("name") or "").lower():
                aus.setdefault(("tag", nr), "für die Grundsteuer-Bescheide angelegt (Vorschlag unten)")
        for nr, t in typen.items():
            if str(t.get("name") or "").strip().lower() in ("bescheid", "bescheide"):
                aus.setdefault(("typ", nr), "für die Grundsteuer-Bescheide angelegt (Vorschlag unten)")
    return aus


def analysieren(inv: dict[str, Any], heute_iso: str, behalten: list[dict[str, Any]] | None = None,
                ausnahmen: dict[str, list[int]] | None = None) -> dict[str, Any]:
    """behalten (ab 1.15.0): unbenutzte Tags/Typen, die bleiben sollen ({art: tag|typ, id, name, zeit});
    ausnahmen: Befund → Dokumente, die so bleiben sollen („So lassen“) – sie zählen dort nicht mehr."""
    heute = dt.date.fromisoformat(heute_iso)
    ausnahmen = {k: {int(x) for x in v} for k, v in (ausnahmen or {}).items() if isinstance(v, list)}

    def ohne(bid: str, liste: list[dict[str, Any]]) -> list[dict[str, Any]]:
        weg = ausnahmen.get(f"ordnung_{bid}") or set()
        return [dk for dk in liste if int(dk["id"]) not in weg]

    docs = inv.get("dokumente") or []
    tags = {t["id"]: t for t in inv.get("tags") or []}
    typen = {t["id"]: t for t in inv.get("typen") or []}
    korr = {k["id"]: k for k in inv.get("korrespondenten") or []}
    url = (inv.get("url") or "").rstrip("/")

    def ref(dk: dict[str, Any]) -> dict[str, Any]:
        return {"id": dk["id"], "titel": dk.get("title") or "", "datum": str(dk.get("created") or "")[:10],
                "url": f"{url}/documents/{dk['id']}/details" if url else None}

    je_jahr = Counter(str(dk.get("created") or "")[:4] for dk in docs if dk.get("created"))
    je_monat = Counter(str(dk.get("added") or "")[:7] for dk in docs if dk.get("added"))
    je_typ = Counter(typen.get(dk.get("document_type"), {}).get("name") or "ohne Typ" for dk in docs)
    je_korr = Counter(korr.get(dk.get("correspondent"), {}).get("name") or "ohne Korrespondent" for dk in docs)
    tag_zahl = Counter(t for dk in docs for t in dk.get("tags") or [])
    posteingang = [t["id"] for t in tags.values() if t.get("is_inbox_tag")]
    ohne_tag = ohne("ohne_tag", [dk for dk in docs if not dk.get("tags")])
    ohne_typ = ohne("ohne_typ", [dk for dk in docs if not dk.get("document_type")])
    ohne_korr = ohne("ohne_korr", [dk for dk in docs if not dk.get("correspondent")])
    im_eingang = ohne("posteingang", [dk for dk in docs if set(dk.get("tags") or []) & set(posteingang)])
    dateinamen = ohne("dateiname", [dk for dk in docs if DATEINAME.search((dk.get("title") or "").strip())])
    unplausibel = []
    for dk in docs:
        c = str(dk.get("created") or "")[:10]
        try:
            tag = dt.date.fromisoformat(c)
        except ValueError:
            continue
        if tag.year < 1990 or tag > heute + dt.timedelta(days=31):
            unplausibel.append(dk)
    unplausibel = ohne("unplausibel", unplausibel)
    titel_datum = Counter((_norm(dk.get("title") or ""), str(dk.get("created") or "")[:10]) for dk in docs)
    doppelt = [dk for dk in docs if titel_datum[(_norm(dk.get("title") or ""), str(dk.get("created") or "")[:10])] > 1
               and _norm(dk.get("title") or "")]
    dateiname_doppelt = Counter((dk.get("original_file_name") or "").lower() for dk in docs if dk.get("original_file_name"))
    doppelt += [dk for dk in docs if dateiname_doppelt[(dk.get("original_file_name") or "").lower()] > 1
                and dk not in doppelt]
    # „So lassen“ bei Doppeln: diese Dokumente zählen nicht mehr – und eine Gruppe braucht mindestens zwei
    gruppen_doppel = doppel_gruppen(ohne("doppelt", doppelt))
    in_gruppen = {nr for g in gruppen_doppel for nr in g}
    doppelt = [dk for dk in doppelt if int(dk["id"]) in in_gruppen]
    vorschlaege_offen = _vorschlaege_erledigt_pruefen(inv, docs, tags, typen)
    vorbereitet = _vorbereitet(inv, tags, typen, vorschlaege_offen)
    bleibt = {(str(b.get("art")), _int(b.get("id"))) for b in behalten or [] if isinstance(b, dict)}
    leere_tags = [t for t in tags.values() if not tag_zahl.get(t["id"]) and not t.get("is_inbox_tag")
                  and ("tag", t["id"]) not in vorbereitet and ("tag", t["id"]) not in bleibt]
    leere_typen = [t for t in typen.values() if not je_typ.get(t["name"])
                   and ("typ", t["id"]) not in vorbereitet and ("typ", t["id"]) not in bleibt]
    # Kennung und Art je Eintrag: damit führt die Karte die Gruppe zusammen (ab 1.12.0)
    aehnl_tags = aehnliche([{"id": t["id"], "name": t["name"], "anzahl": tag_zahl.get(t["id"], 0), "art": "tag"}
                            for t in tags.values()])
    aehnl_typen = aehnliche([{"id": t["id"], "name": t["name"], "anzahl": je_typ.get(t["name"], 0), "art": "typ"}
                             for t in typen.values()])
    aehnl_korr = aehnliche([{"id": k["id"], "name": k["name"], "anzahl": je_korr.get(k["name"], 0),
                             "art": "korrespondent"} for k in korr.values()])
    sensibel_typen = [t for t in typen.values() if SENSIBEL.search(t["name"])]
    sensibel_tags = [t for t in tags.values() if SENSIBEL.search(t["name"])]
    sensibel_docs = [dk for dk in docs if SENSIBEL.search(dk.get("title") or "")
                     or (dk.get("document_type") in {t["id"] for t in sensibel_typen})
                     or (set(dk.get("tags") or []) & {t["id"] for t in sensibel_tags})]
    befunde: list[dict[str, Any]] = []

    def befund(bid: str, titel: str, text: str, liste: list[Any], schwere: str = "niedrig",
               beispiele: list[dict[str, Any]] | None = None) -> None:
        # beispiele: die ersten 8 (Hinweise, Karte zugeklappt); dokumente: alle (bis DOKUMENTE_MAX) – zum Aufklappen
        # in der Karte und für Claude im Chat (Dienst daten mit bereich „ordnung“), um sie aufzuräumen
        if liste:
            b = {"id": f"ordnung_{bid}", "titel": titel, "text": text, "anzahl": len(liste), "schwere": schwere,
                 "beispiele": (beispiele or [])[:8], "dokumente": (beispiele or [])[:DOKUMENTE_MAX]}
            if b["id"] in AKTIONEN:
                b["aktion"] = dict(AKTIONEN[b["id"]])
            befunde.append(b)
        if ausnahmen.get(f"ordnung_{bid}") and befunde and befunde[-1]["id"] == f"ordnung_{bid}":
            befunde[-1]["ausgenommen"] = len(ausnahmen[f"ordnung_{bid}"])

    befund("sensibel", "Passwörter oder Zugangsdaten als Dokument",
           "In Paperless liegen Dokumente, die nach Zugangsdaten aussehen. Paperless ist kein Tresor: Volltextsuche, "
           "Vorschaubilder und Backups machen sie leicht auffindbar. Besser in den Passwortmanager übernehmen und hier "
           "löschen.", sensibel_docs, "hoch", [ref(x) for x in sensibel_docs])
    befund("posteingang", "Dokumente im Posteingang", "Noch nicht abgearbeitete Dokumente (Posteingangs-Tag).",
           im_eingang, "mittel", [ref(x) for x in im_eingang])
    befund("unplausibel", "Unplausibles Ausstellungsdatum",
           "Datum vor 1990 oder in der Zukunft – meist hat die Texterkennung ein falsches Datum übernommen. "
           "Das stört Sortierung und Fristen.", unplausibel, "mittel", [ref(x) for x in unplausibel])
    befund("dateiname", "Titel sieht aus wie ein Dateiname",
           "Titel wie „2025-04-23 10-02“ oder „PXL_…“ sagen nichts über den Inhalt. Ein sprechender Titel "
           "(Absender, Art, Zeitraum) macht die Suche leichter. Was über peBs Assistent kommt, bekommt ihn schon "
           "beim Import von Claude; die älteren hier benennt Claude im Chat um, wenn du ihm diesen Befund gibst "
           "(Kopieren oder Teilen).", dateinamen, "niedrig", [ref(x) for x in dateinamen])
    befund("doppelt", "Mögliche Doppel", "Gleicher Titel und gleiches Datum oder gleicher Dateiname.", doppelt,
           "niedrig", [ref(x) for x in doppelt])
    if doppelt:
        befunde[-1]["doppel_gruppen"] = gruppen_doppel
    befund("ohne_typ", "Ohne Dokumenttyp", "Ohne Typ fehlt die wichtigste Sortierung (Rechnung, Vertrag, Bescheid …).",
           ohne_typ, "niedrig", [ref(x) for x in ohne_typ])
    befund("ohne_korr", "Ohne Korrespondent", "Absender fehlt – Auswertungen je Versorger/Versicherer bleiben "
           "lückenhaft.", ohne_korr, "niedrig", [ref(x) for x in ohne_korr])
    befund("ohne_tag", "Ohne Tag", "Dokumente ganz ohne Tag.", ohne_tag, "niedrig", [ref(x) for x in ohne_tag])
    def gruppen(gs: list[list[dict[str, Any]]]) -> list[list[dict[str, Any]]]:
        return [[{"name": x["name"], "anzahl": x["anzahl"], "id": x["id"], "art": x["art"]} for x in g] for g in gs]

    if aehnl_tags:
        befunde.append({"id": "ordnung_aehnliche_tags", "titel": "Fast gleiche Tags",
                        "text": "Diese Tags meinen wohl dasselbe – zusammenlegen spart Pflegeaufwand.",
                        "anzahl": len(aehnl_tags), "schwere": "niedrig", "gruppen": gruppen(aehnl_tags)})
    if aehnl_typen or aehnl_korr:
        befunde.append({"id": "ordnung_aehnliche_namen", "titel": "Fast gleiche Typen oder Korrespondenten",
                        "text": "Doppelte Schreibweisen zusammenführen.", "anzahl": len(aehnl_typen) + len(aehnl_korr),
                        "schwere": "niedrig", "gruppen": gruppen(aehnl_typen + aehnl_korr)})
    if leere_tags or leere_typen:
        eintraege = [{"art": "tag", "id": t["id"], "name": t["name"]} for t in leere_tags] + \
                    [{"art": "typ", "id": t["id"], "name": t["name"]} for t in leere_typen]
        befunde.append({"id": "ordnung_leer", "titel": "Unbenutzte Tags und Typen",
                        "text": "Werden von keinem Dokument genutzt – löschen oder bewusst behalten.",
                        "anzahl": len(eintraege), "schwere": "niedrig",
                        "namen": [e["name"] for e in eintraege][:30], "eintraege": eintraege[:60]})
    vorschlaege = []
    if not inv.get("felder"):
        vorschlaege.append("Benutzerdefinierte Felder anlegen (z. B. „Betrag“, „Fällig am“, „Vertragsnummer“, "
                           "„Zeitraum“) – dann lassen sich Rechnungen summieren und Fristen anzeigen.")
    if not inv.get("speicherpfade"):
        vorschlaege.append("Speicherpfade nutzen (z. B. {correspondent}/{created_year}/{title}) – dann liegt auch das "
                           "Archiv auf der NAS sauber sortiert.")
    if len(inv.get("ansichten") or []) < 5:
        vorschlaege.append("Gespeicherte Ansichten für wiederkehrende Fragen anlegen: „Strom & Wasser“, "
                           "„Steuer {Jahr}“, „Verträge mit Kündigungsfrist“, „Posteingang“.")
    vorschlaege += vorschlaege_offen
    namen_je = {"tag": tags, "typ": typen}
    unbenutzt = {
        "vorbereitet": [{"art": art, "id": nr, "name": namen_je[art][nr]["name"], "grund": grund}
                        for (art, nr), grund in sorted(vorbereitet.items(), key=lambda x: str(x[1]))
                        if nr in namen_je[art] and not (tag_zahl.get(nr) if art == "tag"
                                                        else je_typ.get(namen_je[art][nr]["name"]))],
        "behalten": [{**b, "name": namen_je.get(str(b.get("art")), {}).get(_int(b.get("id")), {}).get("name")
                      or b.get("name")} for b in behalten or [] if isinstance(b, dict)],
    }
    return {
        "anzahl": len(docs), "url": url,
        "je_jahr": [{"jahr": j, "anzahl": n} for j, n in sorted(je_jahr.items()) if j],
        "je_monat": [{"monat": m, "anzahl": n} for m, n in sorted(je_monat.items())[-24:] if m],
        "je_typ": [{"name": n, "anzahl": a} for n, a in je_typ.most_common(12)],
        "je_korrespondent": [{"name": n, "anzahl": a} for n, a in je_korr.most_common(12)],
        "tags": [{"name": tags[t]["name"], "anzahl": n} for t, n in tag_zahl.most_common(15) if t in tags],
        "kennzahlen": {"tags": len(tags), "typen": len(typen), "korrespondenten": len(korr),
                       "felder": len(inv.get("felder") or []), "speicherpfade": len(inv.get("speicherpfade") or []),
                       "ansichten": len(inv.get("ansichten") or []), "ohne_tag": len(ohne_tag),
                       "ohne_typ": len(ohne_typ), "ohne_korrespondent": len(ohne_korr),
                       "posteingang": len(im_eingang), "dateinamen": len(dateinamen),
                       "unplausibel": len(unplausibel), "doppelt": len(doppelt), "sensibel": len(sensibel_docs)},
        "befunde": befunde, "vorschlaege": vorschlaege, "unbenutzt": unbenutzt,
        "ausnahmen": {k: sorted(v) for k, v in ausnahmen.items() if v},
        "ordnungsgrad": round(100 * (1 - (len(ohne_typ) + len(ohne_korr) + len(dateinamen)) / max(1, 3 * len(docs)))),
    }


# ---------------------------------------------------------------- Zusammenführen (ab 1.12.0)

def objekt_finden(objekte: list[dict[str, Any]], wert: Any) -> dict[str, Any]:
    """Eintrag zu „#12“ (Kennung) oder einem Namen – erst genau, sonst ohne Groß-/Kleinschreibung, wenn eindeutig."""
    w = str(wert if wert is not None else "").strip()
    if re.fullmatch(r"#\d+", w):
        treffer = [o for o in objekte if str(o.get("id")) == w[1:]]
    else:
        treffer = [o for o in objekte if str(o.get("name") or "") == w] or \
                  [o for o in objekte if str(o.get("name") or "").casefold() == w.casefold()]
    if not w or not treffer:
        raise OrdnungsFehler(f"„{w}“ gibt es in Paperless nicht (mehr).")
    if len(treffer) > 1:
        raise OrdnungsFehler(f"„{w}“ ist nicht eindeutig – bitte mit Kennung angeben (#{treffer[0].get('id')} …).")
    return treffer[0]


def zusammenfuehren_pruefen(art: str, quelle: dict[str, Any], ziel: dict[str, Any]) -> None:
    if art not in ARTEN:
        raise OrdnungsFehler(f"Unbekannte Art „{art}“ – korrespondent, typ oder tag.")
    if str(quelle.get("id")) == str(ziel.get("id")):
        raise OrdnungsFehler(f"„{ziel.get('name')}“ soll bleiben – zum Zusammenführen einen anderen Eintrag wählen.")
    if art == "tag" and quelle.get("is_inbox_tag") and not ziel.get("is_inbox_tag"):
        raise OrdnungsFehler(f"„{quelle.get('name')}“ ist der Posteingangs-Tag und wird nicht gelöscht – "
                             f"ihn stattdessen behalten.")


def zusammenfassung(art: str, ergebnisse: list[dict[str, Any]], probelauf: bool = False) -> str:
    """Rückmeldung in einem Satz je zusammengeführtem Eintrag."""
    satz = ARTEN.get(art, ("", "", "den Eintrag"))[2]
    teile = []
    for e in ergebnisse:
        von, nach = e.get("von") or "?", e.get("nach") or "?"
        if e.get("fehler"):
            teile.append(f"„{von}“: {e['fehler']}")
            continue
        n = int(e.get("dokumente") or 0)
        dok = f"{n} Dokument" if n == 1 else f"{n} Dokumente"
        if probelauf:
            teile.append(f"Probelauf: {dok} {'würde' if n == 1 else 'würden'} {satz} „{nach}“ bekommen, danach würde "
                         f"„{von}“ gelöscht." if n else f"Probelauf: „{von}“ hat keine Dokumente und würde gelöscht.")
        elif e.get("geloescht"):
            teile.append(f"{dok} {'hat' if n == 1 else 'haben'} jetzt {satz} „{nach}“, „{von}“ ist gelöscht." if n
                         else f"„{von}“ hatte keine Dokumente und ist gelöscht.")
        else:
            rest = int(e.get("rest") or 0)
            teile.append(f"„{von}“: {rest} {'Dokument ließ' if rest == 1 else 'Dokumente ließen'} sich nicht umstellen – "
                         f"„{von}“ bleibt deshalb stehen.")
    return " ".join(teile)
