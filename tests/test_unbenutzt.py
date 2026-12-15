"""Paperless-Ordnung ab 1.15.0: Knöpfe „von Claude erledigen lassen“, Doppel-Gruppen, „So lassen“, vorbereitete
und bewusst behaltene Einträge sowie das sichere Löschen und Wiederherstellen unbenutzter Tags und Typen – erfundene
Daten."""

from __future__ import annotations

import asyncio

from conftest import HEUTE
from paperless_fake import FakePaperless

from custom_components.pebs_strom_wasser import aufraeumen, ordnung


def _inventar(**extra):
    docs = [
        {"id": 1, "title": "Arztbrief", "created": "2026-03-10", "added": "2026-03-11", "correspondent": None,
         "document_type": 1, "tags": [], "original_file_name": "brief.pdf"},
        {"id": 2, "title": "Arztbrief", "created": "2026-03-10", "added": "2026-03-12", "correspondent": None,
         "document_type": 1, "tags": [1], "original_file_name": "brief2.pdf"},
        {"id": 3, "title": "Rechnung Musterladen", "created": "2026-04-01", "added": "2026-04-02", "correspondent": 1,
         "document_type": 1, "tags": [], "original_file_name": "brief2.pdf"},
        {"id": 4, "title": "Foto Garten", "created": "2026-05-01", "added": "2026-05-02", "correspondent": None,
         "document_type": 2, "tags": [1], "original_file_name": "IMG_1.jpg"},
        {"id": 5, "title": "Lohn", "created": "2026-06-01", "added": "2026-06-02", "correspondent": 1,
         "document_type": 2, "tags": [1], "original_file_name": "lohn.pdf"},
    ]
    return {"url": "https://paperless.example", "dokumente": docs,
            "tags": [{"id": 1, "name": "Haus", "is_inbox_tag": False}, {"id": 2, "name": "Grundsteuer"},
                     {"id": 3, "name": "Alt"}, {"id": 4, "name": "Strom"}],
            "typen": [{"id": 1, "name": "Rechnung"}, {"id": 2, "name": "Foto"}, {"id": 3, "name": "Bescheid"},
                      {"id": 4, "name": "Kochrezept"}],
            "korrespondenten": [{"id": 1, "name": "Musterladen"}], "felder": [], "speicherpfade": [], "ansichten": [],
            "workflows": [{"id": 1, "name": "Strom", "aktiv": True, "typen": [1], "tags": [4]}], **extra}


def test_aktionen_und_doppel_gruppen():
    o = ordnung.analysieren(_inventar(), HEUTE)
    b = {x["id"]: x for x in o["befunde"]}
    assert b["ordnung_ohne_tag"]["aktion"] == {"was": "tags", "knopf": "Tags vergeben"}
    assert b["ordnung_ohne_korr"]["aktion"]["was"] == "korrespondent"
    assert b["ordnung_doppelt"]["aktion"]["was"] == "doppel"
    # 1 und 2: gleicher Titel und Datum; 2 und 3: gleicher Dateiname → eine Gruppe
    assert b["ordnung_doppelt"]["doppel_gruppen"] == [[1, 2, 3]]
    assert "aktion" not in b.get("ordnung_sensibel", {})
    assert ordnung.doppel_gruppen([{"id": 7, "title": "A", "created": "2026-01-01"},
                                   {"id": 8, "title": "a", "created": "2026-01-01"},
                                   {"id": 9, "title": "A", "created": "2026-01-02"}]) == [[7, 8]]


def test_so_lassen_nimmt_dokumente_aus_dem_befund():
    o = ordnung.analysieren(_inventar(), HEUTE, ausnahmen={"ordnung_ohne_korr": [4], "ordnung_doppelt": [3]})
    b = {x["id"]: x for x in o["befunde"]}
    assert b["ordnung_ohne_korr"]["anzahl"] == 2 and b["ordnung_ohne_korr"]["ausgenommen"] == 1
    assert [d["id"] for d in b["ordnung_ohne_korr"]["dokumente"]] == [1, 2]
    assert b["ordnung_doppelt"]["doppel_gruppen"] == [[1, 2]] and b["ordnung_doppelt"]["anzahl"] == 2
    assert o["kennzahlen"]["ohne_korrespondent"] == 2 and o["ausnahmen"] == {"ordnung_doppelt": [3],
                                                                             "ordnung_ohne_korr": [4]}
    alle_doppel = ordnung.analysieren(_inventar(), HEUTE, ausnahmen={"ordnung_doppelt": [1, 2, 3]})
    assert "ordnung_doppelt" not in {x["id"] for x in alle_doppel["befunde"]}


def test_unbenutzt_vorbereitet_und_behalten():
    o = ordnung.analysieren(_inventar(), HEUTE)
    leer = {x["id"]: x for x in o["befunde"]}["ordnung_leer"]
    # Strom vergibt ein Workflow, Grundsteuer und Bescheid warten auf die Bescheide (Vorschlag offen)
    assert leer["eintraege"] == [{"art": "tag", "id": 3, "name": "Alt"}, {"art": "typ", "id": 4, "name": "Kochrezept"}]
    assert leer["namen"] == ["Alt", "Kochrezept"]
    vorbereitet = {(v["art"], v["name"]) for v in o["unbenutzt"]["vorbereitet"]}
    assert vorbereitet == {("tag", "Strom"), ("tag", "Grundsteuer"), ("typ", "Bescheid")}
    assert any(v.startswith("Grundsteuer: Typ „Bescheid“") for v in o["vorschlaege"])
    behalten = [{"art": "typ", "id": 4, "name": "Kochrezept", "zeit": "2026-12-01T10:00:00"}]
    o = ordnung.analysieren(_inventar(), HEUTE, behalten=behalten)
    leer = {x["id"]: x for x in o["befunde"]}["ordnung_leer"]
    assert leer["eintraege"] == [{"art": "tag", "id": 3, "name": "Alt"}]
    assert o["unbenutzt"]["behalten"] == behalten
    # ohne offenen Vorschlag (ein Bescheid ist da) gelten Grundsteuer und Bescheid nicht mehr als vorbereitet
    inv = _inventar()
    inv["dokumente"].append({"id": 6, "title": "Grundsteuerbescheid", "created": "2026-01-01", "added": "2026-01-02",
                             "correspondent": 1, "document_type": 3, "tags": [2], "original_file_name": "gs.pdf"})
    o = ordnung.analysieren(inv, HEUTE)
    assert {(v["art"], v["name"]) for v in o["unbenutzt"]["vorbereitet"]} == {("tag", "Strom")}


def _paperless():
    p = FakePaperless(verzoegerung=0)
    k = {"leer": p.objekt("tags", "Abfall", color="#ff0000", match="muell", matching_algorithm=1),
         "eingang": p.objekt("tags", "Posteingang", is_inbox_tag=True),
         "benutzt": p.objekt("tags", "Haus"), "eltern": p.objekt("tags", "Oben"),
         "ansicht": p.objekt("tags", "Ansichtstag"), "regel": p.objekt("document_types", "Mailtyp"),
         "typ": p.objekt("document_types", "Kochrezept"), "flow": p.objekt("document_types", "Workflowtyp")}
    p.objekt("tags", "Unten", parent=k["eltern"])
    p.dok([k["benutzt"]])
    p.ansichten[1] = {"id": 1, "name": "Meine Ansicht", "filter_rules": [{"rule_type": 6, "value": str(k["ansicht"])}]}
    p.mailregeln[1] = {"id": 1, "name": "Rechnungen", "assign_document_type": k["regel"]}
    p.aktionen[1] = {"id": 1, "assign_document_type": k["flow"]}
    p.workflows[1] = {"id": 1, "name": "Neu", "triggers": [], "actions": [1]}
    return p, k


def test_unbenutzt_pruefen_nennt_gruende():
    p, k = _paperless()
    pruefen = lambda art, nr: asyncio.run(aufraeumen.unbenutzt_pruefen(p, art, nr))  # noqa: E731
    assert pruefen("tag", k["leer"])["ok"]
    assert pruefen("typ", k["typ"])["ok"]
    assert "1 Dokument trägt ihn" in pruefen("tag", k["benutzt"])["gruende"]
    assert "ist der Posteingangs-Tag" in pruefen("tag", k["eingang"])["gruende"]
    assert "hat Unter-Tags" in pruefen("tag", k["eltern"])["gruende"]
    assert "Ansicht „Meine Ansicht“" in pruefen("tag", k["ansicht"])["gruende"][0]
    assert "Mailregel „Rechnungen“" in pruefen("typ", k["regel"])["gruende"][0]
    assert "Workflow „Neu“" in pruefen("typ", k["flow"])["gruende"][0]
    assert pruefen("tag", 99999)["gruende"] == ["gibt es in Paperless nicht mehr"]


def test_unbenutzt_loeschen_und_wiederherstellen():
    p, k = _paperless()
    eintraege = [{"art": "tag", "id": k["leer"], "name": "Abfall"}, {"art": "typ", "id": k["typ"]},
                 {"art": "tag", "id": k["benutzt"]}]
    vorschau = asyncio.run(aufraeumen.unbenutzt_loeschen(p, eintraege, vorschau=True))
    assert [x.get("loeschbar", False) for x in vorschau["ergebnisse"]] == [True, True, False]
    assert k["leer"] in p.tags and not [s for s in p.schreiben if s[0] == "DELETE"]
    erg = asyncio.run(aufraeumen.unbenutzt_loeschen(p, eintraege))
    assert not erg["ok"] and erg["text"].startswith("Gelöscht: „Abfall“, „Kochrezept“.") and "Bleibt: „Haus“" in \
        erg["text"]
    assert k["leer"] not in p.tags and k["typ"] not in p.typen and k["benutzt"] in p.tags
    sicherung = erg["ergebnisse"][0]["sicherung"]
    assert sicherung == {"name": "Abfall", "color": "#ff0000", "match": "muell", "matching_algorithm": 1,
                         "is_insensitive": True}
    wieder = asyncio.run(aufraeumen.wiederherstellen(p, "tag", sicherung))
    neu = p.tags[wieder["id"]]
    assert wieder["ok"] and neu["name"] == "Abfall" and neu["match"] == "muell" and neu["color"] == "#ff0000"
    assert asyncio.run(aufraeumen.wiederherstellen(p, "tag", sicherung))["text"] == "„Abfall“ gibt es schon wieder."
    # ohne Administrator wird nichts gelöscht
    q, kk = _paperless()
    q.admin = False
    nein = asyncio.run(aufraeumen.unbenutzt_loeschen(q, [{"art": "tag", "id": kk["leer"]}]))
    assert not nein["ok"] and "kein Administrator" in nein["text"] and kk["leer"] in q.tags
