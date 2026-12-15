"""Ein kleines Paperless (API wie 3.x) im Speicher für die Tests des Zusammenführens – erfundene Daten."""

from __future__ import annotations

import itertools
import json
import re
from typing import Any

from custom_components.pebs_strom_wasser import aufraeumen

ARTEN_MODELL = {"tags": "tags", "correspondents": "korr", "document_types": "typen"}


class FakePaperless:
    """Kleines Paperless (API wie 3.x): Listen mit Seiten, Bulk-Edit als Aufgabe im Hintergrund, Unter-Tags werden
    beim Löschen mitgelöscht, Auslöser „Verarbeitung gestartet“ brauchen Dateiname, Pfad oder Mailregel."""

    def __init__(self, *, admin: bool = True, verzoegerung: int = 2, bulk_fehler: bool = False,
                 filter_kaputt: bool = False, bulk_status: int | None = None) -> None:
        self.admin = admin
        self.bulk_status = bulk_status  # Paperless lehnt den Bulk-Edit gleich ab (z. B. 403 oder 500)
        self.verzoegerung = verzoegerung
        self.bulk_fehler = bulk_fehler
        self.filter_kaputt = filter_kaputt
        self.tags: dict[int, dict[str, Any]] = {}
        self.korr: dict[int, dict[str, Any]] = {}
        self.typen: dict[int, dict[str, Any]] = {}
        self.docs: dict[int, dict[str, Any]] = {}
        self.ansichten: dict[int, dict[str, Any]] = {}
        self.mailregeln: dict[int, dict[str, Any]] = {}
        self.workflows: dict[int, dict[str, Any]] = {}
        self.ausloeser: dict[int, dict[str, Any]] = {}
        self.aktionen: dict[int, dict[str, Any]] = {}
        self.aufgaben: dict[str, dict[str, Any]] = {}
        self.schreiben: list[tuple[str, str, Any]] = []
        self.bulk: list[dict[str, Any]] = []
        self._nr = itertools.count(1000)

    # ---------------- Aufbau
    def objekt(self, art: str, name: str, **felder: Any) -> int:
        nr = next(self._nr)
        getattr(self, ARTEN_MODELL[art])[nr] = {"id": nr, "name": name, "match": "", "matching_algorithm": 0,
                                                 "is_insensitive": True, "user_can_change": True, **felder}
        if art == "tags":
            self.tags[nr].setdefault("parent", None)
            self.tags[nr].setdefault("is_inbox_tag", False)
        return nr

    def dok(self, tags: list[int] | None = None, korr: int | None = None, typ: int | None = None) -> int:
        nr = next(self._nr)
        self.docs[nr] = {"id": nr, "tags": set(tags or []), "correspondent": korr, "document_type": typ}
        return nr

    def mit_tag(self, tag: int) -> set[int]:
        return {d for d, x in self.docs.items() if tag in x["tags"]}

    # ---------------- Hilfen
    def _ticken(self) -> None:
        for a in self.aufgaben.values():
            if a["status"] != "pending":
                continue
            a["rest"] -= 1
            if a["rest"] <= 0:
                if self.bulk_fehler:
                    a["status"] = "failure"
                    a["result_data"] = {"error_message": "Testfehler"}
                else:
                    a["ausfuehren"]()
                    a["status"] = "success"

    def _seite(self, liste: list[dict[str, Any]], params: dict[str, Any]) -> dict[str, Any]:
        groesse = int(params.get("page_size") or 25)
        seite = int(params.get("page") or 1)
        teil = liste[(seite - 1) * groesse: seite * groesse]
        return {"count": len(liste), "next": "weiter" if seite * groesse < len(liste) else None, "results": teil}

    def _tag_aus(self, t: dict[str, Any]) -> dict[str, Any]:
        kinder = [{"id": k["id"], "name": k["name"]} for k in self.tags.values() if k["parent"] == t["id"]]
        return {**t, "children": kinder, "document_count": len(self.mit_tag(t["id"]))}

    def _dok_aus(self, d: dict[str, Any], felder: str | None) -> dict[str, Any]:
        voll = {"id": d["id"], "tags": sorted(d["tags"]), "correspondent": d["correspondent"],
                "document_type": d["document_type"], "title": f"Dokument {d['id']}"}
        if not felder:
            return voll
        return {k: voll[k] for k in felder.split(",") if k in voll}

    def _dokumente(self, params: dict[str, Any]) -> list[dict[str, Any]]:
        docs = list(self.docs.values())
        if self.filter_kaputt:
            return docs

        def zahlen(wert: str) -> list[int]:
            return [int(x) for x in str(wert).split(",")]

        for k, v in params.items():
            if k == "tags__id__in":
                docs = [d for d in docs if d["tags"] & set(zahlen(v))]
            elif k == "tags__id__all":
                docs = [d for d in docs if set(zahlen(v)) <= d["tags"]]
            elif k in ("correspondent__id__in", "correspondent__id"):
                docs = [d for d in docs if d["correspondent"] in zahlen(v)]
            elif k in ("document_type__id__in", "document_type__id"):
                docs = [d for d in docs if d["document_type"] in zahlen(v)]
        return docs

    def _modell(self, art: str) -> dict[int, dict[str, Any]]:
        return getattr(self, ARTEN_MODELL[art])

    # ---------------- API
    async def __call__(self, methode: str, pfad: str, params: dict[str, Any] | None = None, daten: Any = None
                       ) -> tuple[int, Any]:
        self._ticken()
        params = dict(params or {})
        if methode != "GET":
            self.schreiben.append((methode, pfad, daten))
        if pfad == "ui_settings/":
            return 200, {"user": {"id": 1, "username": "ha", "is_superuser": self.admin}, "settings": {"version": "3.6.0"},
                         "permissions": []}
        m = re.fullmatch(r"(tags|correspondents|document_types)/(?:(\d+)/)?", pfad)
        if m:
            art, nr = m.group(1), m.group(2)
            modell = self._modell(art)
            if nr is None and methode == "GET":
                liste = list(modell.values())
                if "name__iexact" in params:
                    liste = [x for x in liste if x["name"].lower() == str(params["name__iexact"]).lower()]
                aus = [self._tag_aus(x) if art == "tags" else x for x in liste]
                return 200, self._seite(aus, params)
            if nr is None and methode == "POST":  # anlegen (Wiederherstellen, ab 1.15.0)
                if any(x["name"].lower() == str(daten.get("name")).lower() for x in modell.values()):
                    return 400, {"name": ["gibt es schon"]}
                neu = self.objekt(art, daten["name"], **{k: v for k, v in daten.items() if k != "name"})
                return 201, modell[neu]
            nr = int(nr)
            if nr not in modell:
                return 404, {"detail": "Nicht gefunden."}
            if methode == "GET":
                return 200, self._tag_aus(modell[nr]) if art == "tags" else modell[nr]
            if methode == "PATCH":
                if art == "tags" and "parent" in daten:
                    neu = daten["parent"]
                    if neu == nr or (neu is not None and neu not in self.tags):
                        return 400, {"parent": ["ungültig"]}
                    if neu is not None:  # Paperless gibt Dokumenten mit dem Tag auch den neuen übergeordneten
                        for d in self.mit_tag(nr):
                            self.docs[d]["tags"].add(neu)
                modell[nr].update(daten)
                return 200, modell[nr]
            if methode == "DELETE":
                weg = {nr}
                if art == "tags":  # Unter-Tags werden mitgelöscht (on_delete=CASCADE)
                    while True:
                        mehr = {t for t, x in self.tags.items() if x["parent"] in weg} - weg
                        if not mehr:
                            break
                        weg |= mehr
                for w in weg:
                    modell.pop(w, None)
                    for d in self.docs.values():
                        d["tags"].discard(w)
                        if d["correspondent"] == w and art == "correspondents":
                            d["correspondent"] = None
                        if d["document_type"] == w and art == "document_types":
                            d["document_type"] = None
                return 204, None
        if pfad == "documents/" and methode == "GET":
            return 200, self._seite([self._dok_aus(d, params.get("fields")) for d in self._dokumente(params)], params)
        if pfad == "documents/bulk_edit/" and methode == "POST":
            if self.bulk_status:
                return self.bulk_status, "Keine Berechtigung"
            self.bulk.append(daten)
            ids, p = list(daten["documents"]), daten["parameters"]
            if daten["method"] == "modify_tags":
                if "add_tags" not in p or "remove_tags" not in p:
                    return 400, {"parameters": ["add_tags/remove_tags fehlen"]}

                def ausfuehren() -> None:
                    for d in ids:
                        self.docs[d]["tags"] -= set(p["remove_tags"])
                        self.docs[d]["tags"] |= set(p["add_tags"])
            elif daten["method"] == "set_correspondent":
                def ausfuehren() -> None:
                    for d in ids:
                        self.docs[d]["correspondent"] = p["correspondent"]
            elif daten["method"] == "set_document_type":
                def ausfuehren() -> None:
                    for d in ids:
                        self.docs[d]["document_type"] = p["document_type"]
            else:
                return 400, {"method": ["unbekannt"]}
            tid = f"aufgabe-{len(self.aufgaben) + 1}"
            self.aufgaben[tid] = {"status": "pending", "rest": self.verzoegerung, "ausfuehren": ausfuehren}
            return 200, {"result": "OK", "task_id": tid}
        if pfad == "tasks/" and methode == "GET":
            a = self.aufgaben.get(params.get("task_id"))
            liste = [] if not a else [{"task_id": params["task_id"], "status": a["status"],
                                       "result_data": a.get("result_data")}]
            return 200, {"count": len(liste), "next": None, "results": liste}
        for name, modell in (("saved_views", self.ansichten), ("mail_rules", self.mailregeln)):
            m = re.fullmatch(rf"{name}/(?:(\d+)/)?", pfad)
            if m:
                if m.group(1) is None:
                    return 200, self._seite(list(modell.values()), params)
                modell[int(m.group(1))].update(daten)
                return 200, modell[int(m.group(1))]
        if pfad == "workflows/":
            aus = [{**w, "triggers": [self.ausloeser[t] for t in w["triggers"]],
                    "actions": [self.aktionen[x] for x in w["actions"]]} for w in self.workflows.values()]
            return 200, self._seite(aus, params)
        m = re.fullmatch(r"workflow_(triggers|actions)/(\d+)/", pfad)
        if m and methode == "PATCH":
            nr = int(m.group(2))
            if m.group(1) == "triggers":
                t = self.ausloeser[nr]
                if t["type"] == 1 and not any(daten.get(k) for k in aufraeumen.AUSLOESER_PFLICHT):
                    return 400, ["File name, path or mail rule filter are required"]
                t.update(daten)
                return 200, t
            self.aktionen[nr].update(daten)
            return 200, self.aktionen[nr]
        return 404, {"detail": f"unbekannt: {methode} {pfad}"}


class Sitzung:
    """Wie eine aiohttp-Sitzung von Home Assistant, aber gegen FakePaperless (für ``quellen.paperless_anfrage``)."""

    def __init__(self, fake: FakePaperless, url: str) -> None:
        self.fake, self.url, self.koepfe = fake, url, []

    def request(self, methode, url, headers=None, params=None, json=None):  # noqa: A002 – wie aiohttp
        self.koepfe.append(headers)
        return _Antwort(self.fake, methode, url.removeprefix(f"{self.url}/api/"), params, json)


class _Antwort:
    def __init__(self, fake, methode, pfad, params, daten):
        self.fake, self.methode, self.pfad, self.params, self.daten = fake, methode, pfad, params, daten

    async def __aenter__(self):
        self.status, self._inhalt = await self.fake(self.methode, self.pfad, self.params, self.daten)
        return self

    async def __aexit__(self, *args):
        return False

    async def text(self):
        if isinstance(self._inhalt, str):
            return self._inhalt
        return "" if self._inhalt is None else json.dumps(self._inhalt)
