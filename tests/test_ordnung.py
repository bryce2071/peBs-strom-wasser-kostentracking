"""Paperless-Ordnung: fast gleiche Einträge finden und zusammenführen (ab 1.12.0) – mit erfundenen Beispielen."""

from __future__ import annotations

import asyncio
import importlib
import importlib.util
import sys
import types

import pytest
from conftest import HEUTE

from custom_components.pebs_strom_wasser import ordnung


def inventar():
    docs = [
        {"id": 1, "title": "Abschlag Strom", "created": "2025-05-01", "added": "2025-05-02", "correspondent": 1,
         "document_type": 1, "tags": [1], "original_file_name": "a.pdf"},
        {"id": 2, "title": "Jahresrechnung Strom", "created": "2025-06-01", "added": "2025-06-02", "correspondent": 1,
         "document_type": 1, "tags": [1], "original_file_name": "b.pdf"},
        {"id": 3, "title": "Zählerwechsel", "created": "2025-07-01", "added": "2025-07-02", "correspondent": 2,
         "document_type": 2, "tags": [2], "original_file_name": "c.pdf"},
    ]
    return {"url": "https://paperless.example", "dokumente": docs,
            "tags": [{"id": 1, "name": "Photovoltaik", "is_inbox_tag": False},
                     {"id": 2, "name": "PV", "is_inbox_tag": False}],
            "typen": [{"id": 1, "name": "Rechnung"}, {"id": 2, "name": "Rechnungen"}],
            "korrespondenten": [{"id": 1, "name": "Stadtwerke Musterstadt"}, {"id": 2, "name": "Stadtwerk Musterstadt"}],
            "felder": [], "speicherpfade": [], "ansichten": []}


def test_gruppen_haben_kennung_und_art():
    befunde = {b["id"]: b for b in ordnung.analysieren(inventar(), HEUTE)["befunde"]}
    tags = befunde["ordnung_aehnliche_tags"]["gruppen"]
    assert tags == [[{"name": "Photovoltaik", "anzahl": 2, "id": 1, "art": "tag"},
                     {"name": "PV", "anzahl": 1, "id": 2, "art": "tag"}]]
    namen = befunde["ordnung_aehnliche_namen"]
    assert namen["anzahl"] == 2
    arten = {g[0]["art"]: g for g in namen["gruppen"]}
    assert set(arten) == {"typ", "korrespondent"}
    assert [(x["id"], x["anzahl"]) for x in arten["korrespondent"]] == [(1, 2), (2, 1)]
    assert all(x["art"] == g[0]["art"] for g in namen["gruppen"] for x in g)


def test_objekt_finden():
    objekte = [{"id": 1, "name": "Stadtwerke Musterstadt"}, {"id": 2, "name": "stadtwerk musterstadt"},
               {"id": 3, "name": "2024"}, {"id": 2024, "name": "Anderes"}]
    assert ordnung.objekt_finden(objekte, "#2")["name"] == "stadtwerk musterstadt"
    assert ordnung.objekt_finden(objekte, "Stadtwerk Musterstadt")["id"] == 2  # ohne Groß-/Kleinschreibung
    assert ordnung.objekt_finden(objekte, "2024")["id"] == 3  # ohne # ist es ein Name, keine Kennung
    assert ordnung.objekt_finden(objekte, "#2024")["id"] == 2024
    with pytest.raises(ordnung.OrdnungsFehler, match="nicht \\(mehr\\)"):
        ordnung.objekt_finden(objekte, "Musterwerke")
    with pytest.raises(ordnung.OrdnungsFehler):
        ordnung.objekt_finden(objekte, "")
    doppelt = [{"id": 5, "name": "Bank"}, {"id": 6, "name": "Bank"}]
    with pytest.raises(ordnung.OrdnungsFehler, match="nicht eindeutig"):
        ordnung.objekt_finden(doppelt, "Bank")


def test_pruefen_schuetzt_posteingang_und_gleiche():
    a, b = {"id": 1, "name": "Posteingang", "is_inbox_tag": True}, {"id": 2, "name": "Eingang", "is_inbox_tag": False}
    with pytest.raises(ordnung.OrdnungsFehler, match="Posteingangs-Tag"):
        ordnung.zusammenfuehren_pruefen("tag", a, b)
    ordnung.zusammenfuehren_pruefen("tag", b, a)  # in den Posteingangs-Tag hinein ist erlaubt
    with pytest.raises(ordnung.OrdnungsFehler, match="soll bleiben"):
        ordnung.zusammenfuehren_pruefen("korrespondent", b, dict(b))
    with pytest.raises(ordnung.OrdnungsFehler, match="Unbekannte Art"):
        ordnung.zusammenfuehren_pruefen("speicherpfad", a, b)


def test_bulk_auftraege():
    assert ordnung.bulk_auftraege("korrespondent", [3, 4, 5], 2, 1, je=2) == [
        {"documents": [3, 4], "method": "set_correspondent", "parameters": {"correspondent": 1}},
        {"documents": [5], "method": "set_correspondent", "parameters": {"correspondent": 1}}]
    assert ordnung.bulk_auftraege("typ", [7], 2, 1) == [
        {"documents": [7], "method": "set_document_type", "parameters": {"document_type": 1}}]
    assert ordnung.bulk_auftraege("tag", [7, 8], 2, 1) == [
        {"documents": [7, 8], "method": "modify_tags", "parameters": {"add_tags": [1], "remove_tags": [2]}}]
    assert ordnung.bulk_auftraege("tag", [], 2, 1) == []


def test_zusammenfassung():
    e = {"von": "Stadtwerk Musterstadt", "nach": "Stadtwerke Musterstadt"}
    assert ordnung.zusammenfassung("korrespondent", [{**e, "dokumente": 1, "geloescht": True}]) == (
        "1 Dokument hat jetzt den Korrespondenten „Stadtwerke Musterstadt“, „Stadtwerk Musterstadt“ ist gelöscht.")
    assert "3 Dokumente haben jetzt den Tag" in ordnung.zusammenfassung("tag", [{**e, "dokumente": 3, "geloescht": True}])
    assert "hatte keine Dokumente und ist gelöscht" in ordnung.zusammenfassung(
        "typ", [{**e, "dokumente": 0, "geloescht": True}])
    assert ordnung.zusammenfassung("typ", [{**e, "dokumente": 2}], probelauf=True).startswith(
        "Probelauf: 2 Dokumente würden den Dokumenttyp „Stadtwerke Musterstadt“ bekommen")
    assert "bleibt deshalb stehen" in ordnung.zusammenfassung("korrespondent", [{**e, "dokumente": 2, "rest": 1}])
    assert ordnung.zusammenfassung("tag", [{**e, "fehler": "Paperless antwortet mit Fehler 500."}]) == (
        "„Stadtwerk Musterstadt“: Paperless antwortet mit Fehler 500.")


# ---------------------------------------------------------------- Zusammenführen gegen ein nachgebautes Paperless

class _Antwort:
    def __init__(self, status: int, daten=None, text: str = ""):
        self.status, self._daten, self._text = status, daten, text

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args):
        return False

    async def json(self, content_type=None):
        return self._daten

    async def text(self):
        return self._text


class _Paperless:
    """Kleines Paperless im Speicher: Korrespondenten, Tags und Dokumente; merkt sich alle Änderungen."""

    URL = "https://paperless.example"

    def __init__(self, wirkt: bool = True, fehler_bulk: int | None = None):
        self.objekte = {
            "correspondents": [{"id": 1, "name": "Stadtwerke Musterstadt"}, {"id": 2, "name": "Stadtwerk Musterstadt"}],
            "tags": [{"id": 1, "name": "Posteingang", "is_inbox_tag": True},
                     {"id": 2, "name": "Eingang", "is_inbox_tag": False}],
            "document_types": [],
        }
        self.docs = {10: {"correspondent": 2, "tags": [2]}, 11: {"correspondent": 1, "tags": [1]},
                     12: {"correspondent": 2, "tags": []}}
        self.wirkt, self.fehler_bulk = wirkt, fehler_bulk
        self.aenderungen: list[tuple[str, str, object]] = []

    def get(self, url, headers=None, params=None):
        assert headers["Authorization"] == "Token geheim"
        pfad = url.removeprefix(f"{self.URL}/api/").strip("/")
        p = params or {}
        if pfad == "documents":
            if "correspondent__id" in p:
                ids = [i for i, d in self.docs.items() if d["correspondent"] == p["correspondent__id"]]
            else:
                ids = [i for i, d in self.docs.items() if p["tags__id__all"] in d["tags"]]
            return _Antwort(200, {"results": [{"id": i} for i in ids], "next": None})
        return _Antwort(200, {"results": list(self.objekte[pfad]), "next": None})

    def request(self, methode, url, headers=None, json=None):
        self.aenderungen.append((methode, url.removeprefix(self.URL), json))
        if methode == "POST":
            if self.fehler_bulk:
                return _Antwort(self.fehler_bulk, text="Keine Berechtigung")
            if self.wirkt:
                for i in json["documents"]:
                    if json["method"] == "set_correspondent":
                        self.docs[i]["correspondent"] = json["parameters"]["correspondent"]
                    else:
                        tags = self.docs[i]["tags"]
                        tags[:] = [t for t in tags if t not in json["parameters"]["remove_tags"]]
                        tags += [t for t in json["parameters"]["add_tags"] if t not in tags]
            return _Antwort(200, {"result": "OK"})
        art, oid = url.removeprefix(f"{self.URL}/api/").strip("/").split("/")
        self.objekte[art] = [o for o in self.objekte[art] if str(o["id"]) != oid]
        return _Antwort(204)


@pytest.fixture
def quellen(monkeypatch):
    """quellen.py ohne Home Assistant laden – die wenigen HA-Teile werden nachgebildet."""
    sitzung: dict[str, _Paperless] = {}
    stubs = {
        "homeassistant": types.ModuleType("homeassistant"),
        "homeassistant.config_entries": types.SimpleNamespace(ConfigEntryState=types.SimpleNamespace(LOADED="loaded")),
        "homeassistant.core": types.SimpleNamespace(HomeAssistant=object),
        "homeassistant.helpers": types.ModuleType("homeassistant.helpers"),
        "homeassistant.helpers.aiohttp_client": types.SimpleNamespace(
            async_get_clientsession=lambda hass, verify_ssl=True: sitzung["paperless"]),
    }
    if importlib.util.find_spec("aiohttp") is None:
        stubs["aiohttp"] = types.SimpleNamespace(ClientError=type("ClientError", (Exception,), {}))
    for name, modul in stubs.items():
        monkeypatch.setitem(sys.modules, name, modul)
    monkeypatch.delitem(sys.modules, "custom_components.pebs_strom_wasser.quellen", raising=False)
    modul = importlib.import_module("custom_components.pebs_strom_wasser.quellen")
    monkeypatch.delitem(sys.modules, "custom_components.pebs_strom_wasser.quellen", raising=False)
    return modul, sitzung


ZUGANG = {"url": _Paperless.URL, "token": "geheim", "ssl": True}


def test_zusammenfuehren_stellt_um_und_loescht(quellen):
    q, sitzung = quellen
    p = sitzung["paperless"] = _Paperless()
    erg = asyncio.run(q.paperless_zusammenfuehren(None, ZUGANG, "korrespondent", ["#2"], "Stadtwerke Musterstadt"))
    assert erg == [{"art": "korrespondent", "von": "Stadtwerk Musterstadt", "von_id": 2, "nach": "Stadtwerke Musterstadt",
                    "nach_id": 1, "geloescht": True, "dokumente": 2}]
    assert p.aenderungen == [
        ("POST", "/api/documents/bulk_edit/",
         {"documents": [10, 12], "method": "set_correspondent", "parameters": {"correspondent": 1}}),
        ("DELETE", "/api/correspondents/2/", None)]
    assert {d["correspondent"] for d in p.docs.values()} == {1}


def test_probelauf_aendert_nichts(quellen):
    q, sitzung = quellen
    p = sitzung["paperless"] = _Paperless()
    erg = asyncio.run(q.paperless_zusammenfuehren(None, ZUGANG, "korrespondent", ["Stadtwerk Musterstadt"], "#1",
                                                  probelauf=True))
    assert erg[0]["dokumente"] == 2 and not erg[0]["geloescht"] and not p.aenderungen


def test_bleibt_stehen_wenn_dokumente_nicht_umgestellt_wurden(quellen):
    q, sitzung = quellen
    p = sitzung["paperless"] = _Paperless(wirkt=False)
    erg = asyncio.run(q.paperless_zusammenfuehren(None, ZUGANG, "korrespondent", ["#2"], "#1"))
    assert erg[0]["rest"] == 2 and not erg[0]["geloescht"]
    assert [a[0] for a in p.aenderungen] == ["POST"]  # kein DELETE


def test_fehler_von_paperless_loescht_nichts(quellen):
    q, sitzung = quellen
    p = sitzung["paperless"] = _Paperless(fehler_bulk=500)
    erg = asyncio.run(q.paperless_zusammenfuehren(None, ZUGANG, "korrespondent", ["#2"], "#1"))
    assert "Fehler 500" in erg[0]["fehler"] and "Keine Berechtigung" in erg[0]["fehler"]
    assert [a[0] for a in p.aenderungen] == ["POST"]
    p = sitzung["paperless"] = _Paperless(fehler_bulk=403)
    erg = asyncio.run(q.paperless_zusammenfuehren(None, ZUGANG, "korrespondent", ["#2"], "#1"))
    assert "Rechte des Tokens" in erg[0]["fehler"]


def test_posteingang_und_unbekanntes_ziel(quellen):
    q, sitzung = quellen
    p = sitzung["paperless"] = _Paperless()
    erg = asyncio.run(q.paperless_zusammenfuehren(None, ZUGANG, "tag", ["Posteingang", "#9"], "Eingang"))
    assert "Posteingangs-Tag" in erg[0]["fehler"] and "nicht (mehr)" in erg[1]["fehler"] and not p.aenderungen
    with pytest.raises(q.QuellenFehler, match="nicht \\(mehr\\)"):
        asyncio.run(q.paperless_zusammenfuehren(None, ZUGANG, "tag", ["Eingang"], "Archiv"))
    erg = asyncio.run(q.paperless_zusammenfuehren(None, ZUGANG, "tag", ["Eingang"], "Posteingang"))
    assert erg[0]["geloescht"] and p.docs[10]["tags"] == [1]
    assert p.aenderungen[0][2] == {"documents": [10], "method": "modify_tags",
                                   "parameters": {"add_tags": [1], "remove_tags": [2]}}


# ---------------------------------------------------------------- Vorschläge erst, solange sie nicht erledigt sind (1.12.2)

def _vorschlaege(inv, wort):
    return [v for v in ordnung.analysieren(inv, HEUTE)["vorschlaege"] if wort in v]


def test_workflows_kurz():
    roh = [{"id": 7, "name": "Versorger", "enabled": False, "triggers": [{"type": 2}],
            "actions": [{"type": 1, "assign_document_type": 1, "assign_tags": [2, 1]}, {"type": 1, "assign_tags": [3]}]},
           {"id": 8, "name": None, "actions": None}]
    assert ordnung.workflows_kurz(roh) == [
        {"id": 7, "name": "Versorger", "aktiv": False, "typen": [1], "tags": [1, 2, 3]},
        {"id": 8, "name": "", "aktiv": True, "typen": [], "tags": []}]
    assert ordnung.workflows_kurz(None) == []


def test_vorschlag_workflows_nur_ohne_aktiven_rechnungs_workflow():
    inv = inventar()
    assert _vorschlaege(inv, "Workflows:")  # Workflows nicht gelesen (ältere Übersicht) → Vorschlag bleibt
    inv["workflows"] = []
    assert _vorschlaege(inv, "Workflows:")
    inv["workflows"] = ordnung.workflows_kurz([{"id": 7, "name": "Speicherpfad", "enabled": True,
                                               "actions": [{"type": 1, "assign_storage_path": 4}]}])
    assert _vorschlaege(inv, "Workflows:")  # setzt keinen Typ „Rechnung“
    inv["workflows"] = ordnung.workflows_kurz([{"id": 8, "name": "Stromrechnung", "enabled": True,
                                               "actions": [{"type": 1, "assign_document_type": 1}]}])
    assert not _vorschlaege(inv, "Workflows:")
    inv["workflows"][0]["aktiv"] = False
    assert _vorschlaege(inv, "Workflows:")


def test_vorschlag_grundsteuer_je_nach_stand():
    inv = inventar()
    assert [v[:22] for v in _vorschlaege(inv, "Grundsteuer")] == ["Dokumenttyp „Bescheid“"]
    inv["tags"].append({"id": 9, "name": "Grundsteuer", "is_inbox_tag": False})
    inv["typen"].append({"id": 9, "name": "Bescheid"})
    gs = _vorschlaege(inv, "Grundsteuer")
    assert len(gs) == 1 and "noch kein Bescheid" in gs[0]
    inv["dokumente"].append({"id": 4, "title": "Bescheid Musterdorf", "created": "2025-03-01", "added": "2025-03-02",
                             "correspondent": None, "document_type": 9, "tags": [9], "original_file_name": "d.pdf"})
    assert _vorschlaege(inv, "Grundsteuer") == []


def test_vorschlag_grundsteuer_erledigt_auch_ueber_typ():
    inv = inventar()
    inv["typen"].append({"id": 5, "name": "Grundsteuerbescheid"})
    inv["dokumente"].append({"id": 4, "title": "Messbescheid Musterstadt", "created": "2025-03-01",
                             "added": "2025-03-02", "correspondent": None, "document_type": 5, "tags": [],
                             "original_file_name": "e.pdf"})
    assert _vorschlaege(inv, "Grundsteuer") == []
