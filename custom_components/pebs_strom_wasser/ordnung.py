"""Ordnung in Paperless: zählen, auseinandernehmen, Lücken und Unordnung finden, Vorschläge machen.

Grundlage sind nur die Metadaten (Titel, Datum, Korrespondent, Typ, Tags) – keine Inhalte.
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
SYNONYME = {"pv": "photovoltaik", "photovoltaikanlage": "photovoltaik", "solaranlage": "photovoltaik",
            "eauto": "elektroauto", "emobilitaet": "elektroauto", "kfz": "auto", "pkw": "auto"}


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


def analysieren(inv: dict[str, Any], heute_iso: str) -> dict[str, Any]:
    heute = dt.date.fromisoformat(heute_iso)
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
    ohne_tag = [dk for dk in docs if not dk.get("tags")]
    ohne_typ = [dk for dk in docs if not dk.get("document_type")]
    ohne_korr = [dk for dk in docs if not dk.get("correspondent")]
    im_eingang = [dk for dk in docs if set(dk.get("tags") or []) & set(posteingang)]
    dateinamen = [dk for dk in docs if DATEINAME.search((dk.get("title") or "").strip())]
    unplausibel = []
    for dk in docs:
        c = str(dk.get("created") or "")[:10]
        try:
            tag = dt.date.fromisoformat(c)
        except ValueError:
            continue
        if tag.year < 1990 or tag > heute + dt.timedelta(days=31):
            unplausibel.append(dk)
    titel_datum = Counter((_norm(dk.get("title") or ""), str(dk.get("created") or "")[:10]) for dk in docs)
    doppelt = [dk for dk in docs if titel_datum[(_norm(dk.get("title") or ""), str(dk.get("created") or "")[:10])] > 1
               and _norm(dk.get("title") or "")]
    dateiname_doppelt = Counter((dk.get("original_file_name") or "").lower() for dk in docs if dk.get("original_file_name"))
    doppelt += [dk for dk in docs if dateiname_doppelt[(dk.get("original_file_name") or "").lower()] > 1
                and dk not in doppelt]
    leere_tags = [t for t in tags.values() if not tag_zahl.get(t["id"]) and not t.get("is_inbox_tag")]
    leere_typen = [t for t in typen.values() if not je_typ.get(t["name"])]
    aehnl_tags = aehnliche([{"id": t["id"], "name": t["name"], "anzahl": tag_zahl.get(t["id"], 0)}
                            for t in tags.values()])
    aehnl_typen = aehnliche([{"id": t["id"], "name": t["name"], "anzahl": je_typ.get(t["name"], 0)}
                             for t in typen.values()])
    aehnl_korr = aehnliche([{"id": k["id"], "name": k["name"], "anzahl": je_korr.get(k["name"], 0)}
                            for k in korr.values()])
    sensibel_typen = [t for t in typen.values() if SENSIBEL.search(t["name"])]
    sensibel_tags = [t for t in tags.values() if SENSIBEL.search(t["name"])]
    sensibel_docs = [dk for dk in docs if SENSIBEL.search(dk.get("title") or "")
                     or (dk.get("document_type") in {t["id"] for t in sensibel_typen})
                     or (set(dk.get("tags") or []) & {t["id"] for t in sensibel_tags})]
    befunde: list[dict[str, Any]] = []

    def befund(bid: str, titel: str, text: str, liste: list[Any], schwere: str = "niedrig",
               beispiele: list[dict[str, Any]] | None = None) -> None:
        if liste:
            befunde.append({"id": f"ordnung_{bid}", "titel": titel, "text": text, "anzahl": len(liste),
                            "schwere": schwere, "beispiele": (beispiele or [])[:8]})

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
           "(Absender, Art, Zeitraum) macht die Suche leichter – eine Speicherpfad-/Titel-Vorlage kann das künftig "
           "automatisch erledigen.", dateinamen, "niedrig", [ref(x) for x in dateinamen])
    befund("doppelt", "Mögliche Doppel", "Gleicher Titel und gleiches Datum oder gleicher Dateiname.", doppelt,
           "niedrig", [ref(x) for x in doppelt])
    befund("ohne_typ", "Ohne Dokumenttyp", "Ohne Typ fehlt die wichtigste Sortierung (Rechnung, Vertrag, Bescheid …).",
           ohne_typ, "niedrig", [ref(x) for x in ohne_typ])
    befund("ohne_korr", "Ohne Korrespondent", "Absender fehlt – Auswertungen je Versorger/Versicherer bleiben "
           "lückenhaft.", ohne_korr, "niedrig", [ref(x) for x in ohne_korr])
    befund("ohne_tag", "Ohne Tag", "Dokumente ganz ohne Tag.", ohne_tag, "niedrig", [ref(x) for x in ohne_tag])
    if aehnl_tags:
        befunde.append({"id": "ordnung_aehnliche_tags", "titel": "Fast gleiche Tags",
                        "text": "Diese Tags meinen wohl dasselbe – zusammenlegen spart Pflegeaufwand.",
                        "anzahl": len(aehnl_tags), "schwere": "niedrig",
                        "gruppen": [[{"name": x["name"], "anzahl": x["anzahl"]} for x in g] for g in aehnl_tags]})
    if aehnl_typen or aehnl_korr:
        befunde.append({"id": "ordnung_aehnliche_namen", "titel": "Fast gleiche Typen oder Korrespondenten",
                        "text": "Doppelte Schreibweisen zusammenführen.", "anzahl": len(aehnl_typen) + len(aehnl_korr),
                        "schwere": "niedrig",
                        "gruppen": [[{"name": x["name"], "anzahl": x["anzahl"]} for x in g]
                                    for g in aehnl_typen + aehnl_korr]})
    if leere_tags or leere_typen:
        befunde.append({"id": "ordnung_leer", "titel": "Unbenutzte Tags und Typen",
                        "text": "Werden von keinem Dokument genutzt – löschen oder bewusst behalten.",
                        "anzahl": len(leere_tags) + len(leere_typen), "schwere": "niedrig",
                        "namen": [t["name"] for t in leere_tags + leere_typen][:30]})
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
    vorschlaege.append("Workflows: Rechnungen von Versorgern automatisch mit Typ „Rechnung“, "
                       "Tag „Haus/Energie“ und Korrespondent versehen.")
    if any(je_typ.get(n) for n in je_typ if "grundsteuer" in n.lower()) is False:
        vorschlaege.append("Dokumenttyp „Bescheid“ und Tag „Grundsteuer“ anlegen und die Bescheide von Finanzamt "
                           "und Gemeinde ablegen.")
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
        "befunde": befunde, "vorschlaege": vorschlaege,
        "ordnungsgrad": round(100 * (1 - (len(ohne_typ) + len(ohne_korr) + len(dateinamen)) / max(1, 3 * len(docs)))),
    }
