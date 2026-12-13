"""Zusammenlegen fast gleicher Tags, Typen und Korrespondenten – gegen ein Paperless im Speicher (erfundene Daten)."""

from __future__ import annotations

import asyncio
from typing import Any

import pytest
from paperless_fake import FakePaperless

from custom_components.pebs_strom_wasser import aufraeumen

def _lauf(fake: FakePaperless, art: str, ziel: int, doppel: list[int], *, vorschau: bool = False,
          **kw: Any) -> dict[str, Any]:
    geschlafen: list[float] = []

    async def schlafen(s: float) -> None:
        geschlafen.append(s)

    erg = asyncio.run(aufraeumen.zusammenfuehren(fake, art, ziel, doppel, vorschau=vorschau, schlafen=schlafen, **kw))
    erg["_geschlafen"] = geschlafen
    return erg


@pytest.fixture
def eauto() -> tuple[FakePaperless, dict[str, int]]:
    """E-Auto (4 Dokumente) und ElektroAuto (12, eines davon auch mit E-Auto) – mit Verweisen und einem Unter-Tag."""
    f = FakePaperless()
    k = {
        "eauto": f.objekt("tags", "E-Auto"),
        "elektro": f.objekt("tags", "ElektroAuto", matching_algorithm=1, match="Wallbox Ladekarte"),
        "rechnung": f.objekt("tags", "Rechnung"),
    }
    k["kind"] = f.objekt("tags", "Ladekarten", parent=k["elektro"])
    k["d_beide"] = f.dok([k["eauto"], k["elektro"]])
    for _ in range(3):
        f.dok([k["eauto"]])
    for _ in range(11):
        f.dok([k["elektro"], k["rechnung"]])
    k["d_kind"] = f.dok([k["kind"], k["elektro"]])
    f.ansichten[1] = {"id": 1, "name": "Auto", "filter_rules": [{"rule_type": 6, "value": str(k["elektro"])},
                                                                 {"rule_type": 22, "value": str(k["eauto"])},
                                                                 {"rule_type": 22, "value": str(k["elektro"])}]}
    f.ansichten[2] = {"id": 2, "name": "Rechnungen", "filter_rules": [{"rule_type": 6, "value": str(k["rechnung"])}]}
    f.mailregeln[1] = {"id": 1, "name": "Leasing-Mails", "assign_tags": [k["elektro"], k["rechnung"]],
                       "assign_correspondent": None}
    f.ausloeser[1] = {"id": 1, "type": 1, "filter_filename": "*.pdf", "filter_path": None, "filter_mailrule": None,
                      "filter_has_tags": [k["elektro"]]}
    f.aktionen[1] = {"id": 1, "type": 1, "assign_tags": [k["elektro"]], "assign_correspondent": None}
    f.workflows[1] = {"id": 1, "name": "Autos", "triggers": [1], "actions": [1]}
    return f, k


def test_vorschau_aendert_nichts(eauto):
    f, k = eauto
    erg = _lauf(f, "tags", k["eauto"], [k["elektro"]], vorschau=True)
    assert erg["ok"] and erg["vorschau"] and not erg["ausgefuehrt"], erg
    assert f.schreiben == [] and k["elektro"] in f.tags
    assert erg["dokumente"] == 13 and erg["ziel"]["anzahl"] == 4
    text = " ".join(erg["schritte"])
    assert "13 Dokumente" in text and "12 davon neu" in text and "„Ladekarten“" in text
    assert "Ansicht „Auto“" in text and "Mailregel „Leasing-Mails“" in text and "Workflow „Autos“" in text
    assert "Ansicht „Rechnungen“" not in text


def test_tags_zusammenlegen_mit_allen_verweisen(eauto):
    f, k = eauto
    vorher = f.mit_tag(k["elektro"]) | f.mit_tag(k["eauto"])
    rechnung_vorher = f.mit_tag(k["rechnung"])
    erg = _lauf(f, "tags", k["eauto"], [k["elektro"]])
    assert erg["ok"], erg
    assert erg["geloescht"] == ["ElektroAuto"] and k["elektro"] not in f.tags
    assert f.mit_tag(k["eauto"]) == vorher  # kein Dokument verliert das Thema
    assert erg["_geschlafen"]  # der Bulk-Edit lief im Hintergrund – es wurde gewartet
    assert f.tags[k["kind"]]["parent"] == k["eauto"]  # Unter-Tag hängt um statt mitgelöscht zu werden
    assert k["eauto"] in f.docs[k["d_kind"]]["tags"] and k["kind"] in f.docs[k["d_kind"]]["tags"]
    assert f.mit_tag(k["rechnung"]) == rechnung_vorher  # andere Tags der Dokumente bleiben
    # Zuweisungsregel: E-Auto hatte keine → die von ElektroAuto gilt
    assert (f.tags[k["eauto"]]["matching_algorithm"], f.tags[k["eauto"]]["match"]) == (1, "Wallbox Ladekarte")
    regeln = f.ansichten[1]["filter_rules"]
    assert {"rule_type": 6, "value": str(k["eauto"])} in regeln
    assert [r for r in regeln if r["rule_type"] == 22] == [{"rule_type": 22, "value": str(k["eauto"])}]
    assert f.ansichten[2]["filter_rules"] == [{"rule_type": 6, "value": str(k["rechnung"])}]
    assert f.mailregeln[1]["assign_tags"] == [k["eauto"], k["rechnung"]]
    assert f.ausloeser[1]["filter_has_tags"] == [k["eauto"]] and f.ausloeser[1]["filter_filename"] == "*.pdf"
    assert f.aktionen[1]["assign_tags"] == [k["eauto"]]
    # Reihenfolge: erst umhängen, ganz am Ende löschen
    methoden = [(m, p) for m, p, _ in f.schreiben]
    assert methoden[-1] == ("DELETE", f"tags/{k['elektro']}/")
    assert methoden.index(("POST", "documents/bulk_edit/")) < len(methoden) - 1
    assert "Zusammengeführt" in erg["text"]


def test_mehrere_doppel_auf_einmal():
    f = FakePaperless(verzoegerung=1)
    pv = f.objekt("tags", "PV")
    foto = f.objekt("tags", "Photovoltaik")
    anlage = f.objekt("tags", "Photovoltaikanlage", matching_algorithm=6)
    a = {f.dok([pv]) for _ in range(2)} | {f.dok([foto]) for _ in range(3)} | {f.dok([anlage, foto])}
    erg = _lauf(f, "tags", pv, [foto, anlage])
    assert erg["ok"], erg
    assert f.mit_tag(pv) == a and foto not in f.tags and anlage not in f.tags
    assert f.tags[pv]["matching_algorithm"] == 6  # PV hatte keine Regel → automatisch wie Photovoltaikanlage
    assert {x["name"]: x["anzahl"] for x in erg["doppel"]} == {"Photovoltaik": 4, "Photovoltaikanlage": 1}


def test_fehlgeschlagener_bulk_edit_loescht_nichts(eauto):
    f, k = eauto
    f.bulk_fehler = True
    erg = _lauf(f, "tags", k["eauto"], [k["elektro"]])
    assert not erg["ok"] and erg["ausgefuehrt"]
    assert "Testfehler" in erg["fehler"] and "Nichts gelöscht" in erg["fehler"]
    assert k["elektro"] in f.tags and k["kind"] in f.tags
    assert not any(m == "DELETE" for m, _, _ in f.schreiben)


def test_zeitueberschreitung_loescht_nichts(eauto):
    f, k = eauto
    f.verzoegerung = 10_000
    zeit = iter(range(0, 10_000, 10))
    erg = _lauf(f, "tags", k["eauto"], [k["elektro"]], warten_s=30, uhr=lambda: next(zeit))
    assert not erg["ok"] and "arbeitet wohl noch" in erg["fehler"]
    assert k["elektro"] in f.tags and not any(m == "DELETE" for m, _, _ in f.schreiben)


def test_unlesbarer_filter_aendert_nur_dokumente_mit_doppel():
    """Paperless übergeht einen Filter, den es nicht lesen kann, und liefert alle Dokumente."""
    f = FakePaperless(filter_kaputt=True, verzoegerung=1)
    ziel = f.objekt("tags", "Mautbox")
    weg = f.objekt("tags", "Mautobox")
    fremd = f.objekt("tags", "Urlaub")
    d_weg = f.dok([weg])
    d_fremd = {f.dok([fremd]) for _ in range(5)}
    erg = _lauf(f, "tags", ziel, [weg])
    assert erg["ok"], erg
    assert [b["documents"] for b in f.bulk] == [[d_weg]]
    assert all(ziel not in f.docs[d]["tags"] for d in d_fremd)


def test_ohne_administrator_nur_hinweis(eauto):
    f, k = eauto
    f.admin = False
    for vorschau in (True, False):
        erg = _lauf(f, "tags", k["eauto"], [k["elektro"]], vorschau=vorschau)
        assert not erg["ok"] and "kein Administrator" in erg["fehler"]
        assert erg["schritte"]  # die Vorschau zeigt trotzdem, was passieren würde
    assert f.schreiben == []


def test_posteingangs_tag_nicht_mit_normalem():
    f = FakePaperless()
    ziel = f.objekt("tags", "Neu")
    eingang = f.objekt("tags", "Posteingang", is_inbox_tag=True)
    erg = _lauf(f, "tags", ziel, [eingang])
    assert not erg["ok"] and "Posteingangs-Tag" in erg["fehler"] and f.schreiben == []


def test_ziel_unter_doppel_wird_hochgehaengt():
    f = FakePaperless(verzoegerung=0)
    oben = f.objekt("tags", "Haus")
    doppel = f.objekt("tags", "Energie", parent=oben)
    ziel = f.objekt("tags", "Energie & Strom", parent=doppel)
    d = f.dok([doppel])
    erg = _lauf(f, "tags", ziel, [doppel])
    assert erg["ok"], erg
    assert ziel in f.tags and f.tags[ziel]["parent"] == oben and doppel not in f.tags
    assert ziel in f.docs[d]["tags"]


def test_korrespondenten_zusammenlegen():
    f = FakePaperless(verzoegerung=1)
    ziel = f.objekt("correspondents", "Stadtwerke Musterstadt")
    weg = f.objekt("correspondents", "Stadtwerke Musterstadt GmbH", matching_algorithm=3, match="Stadtwerke")
    docs = {f.dok(korr=weg) for _ in range(3)}
    f.ansichten[1] = {"id": 1, "name": "Strom", "filter_rules": [{"rule_type": 3, "value": str(weg)},
                                                                  {"rule_type": 6, "value": str(weg)}]}
    f.mailregeln[1] = {"id": 1, "name": "Versorger", "assign_tags": [], "assign_correspondent": weg}
    f.ausloeser[1] = {"id": 1, "type": 3, "filter_filename": None, "filter_path": None, "filter_mailrule": None,
                      "filter_has_correspondent": weg, "filter_has_tags": [weg]}
    f.aktionen[1] = {"id": 1, "type": 1, "assign_correspondent": weg, "assign_tags": []}
    f.workflows[1] = {"id": 1, "name": "Versorger", "triggers": [1], "actions": [1]}
    erg = _lauf(f, "correspondents", ziel, [weg])
    assert erg["ok"], erg
    assert all(f.docs[d]["correspondent"] == ziel for d in docs) and weg not in f.korr
    # Regel 6 meint einen Tag mit derselben Nummer – sie bleibt; ebenso filter_has_tags
    assert f.ansichten[1]["filter_rules"] == [{"rule_type": 3, "value": str(ziel)}, {"rule_type": 6, "value": str(weg)}]
    assert f.mailregeln[1]["assign_correspondent"] == ziel
    assert f.ausloeser[1]["filter_has_correspondent"] == ziel and f.ausloeser[1]["filter_has_tags"] == [weg]
    assert f.aktionen[1]["assign_correspondent"] == ziel
    assert (f.korr[ziel]["matching_algorithm"], f.korr[ziel]["match"]) == (3, "Stadtwerke")


def test_dokumenttypen_zusammenlegen():
    f = FakePaperless(verzoegerung=1)
    ziel = f.objekt("document_types", "Rechnung")
    weg = f.objekt("document_types", "Rechnungen")
    d = f.dok(typ=weg)
    erg = _lauf(f, "document_types", ziel, [weg])
    assert erg["ok"] and f.docs[d]["document_type"] == ziel and weg not in f.typen
    assert erg["schritte"][0] == "1 Dokument mit „Rechnungen“ bekommt den Dokumenttyp „Rechnung“"
    assert f.bulk[0]["method"] == "set_document_type"


def test_ohne_dokumente_nur_loeschen():
    f = FakePaperless()
    ziel = f.objekt("tags", "Wasserfilter")
    weg = f.objekt("tags", "wasserfilter")
    erg = _lauf(f, "tags", ziel, [weg])
    assert erg["ok"] and weg not in f.tags and f.bulk == []
    assert "Kein Dokument" in erg["schritte"][0]


def test_unsinnige_eingaben():
    f = FakePaperless()
    t = f.objekt("tags", "A")
    assert "Nichts zum Zusammenführen" in _lauf(f, "tags", t, [t])["fehler"]
    assert "Unbekannte Art" in _lauf(f, "farben", t, [t + 1])["fehler"]
    assert "gibt es in Paperless nicht" in _lauf(f, "tags", t, [99999])["fehler"]
    assert f.schreiben == []


def test_kennungen_nach_namen():
    f = FakePaperless()
    gross = f.objekt("tags", "Wasserfilter")
    klein = f.objekt("tags", "wasserfilter")
    einzig = f.objekt("tags", "Mautbox")
    f.objekt("tags", "Doppelt")
    f.objekt("tags", "doppelt ")

    def kennungen(werte):
        return asyncio.run(aufraeumen.kennungen(f, "tags", werte))

    assert kennungen(["Wasserfilter", "wasserfilter", "mautbox", str(einzig), 7]) == [gross, klein, einzig, einzig, 7]
    with pytest.raises(aufraeumen.PaperlessFehler, match="gibt es nicht"):
        kennungen(["Gibtsnicht"])
    f.objekt("tags", "DOPPELT")
    with pytest.raises(aufraeumen.PaperlessFehler, match="nicht eindeutig"):
        kennungen(["doppelT"])  # kein genauer Treffer, zwei ohne Groß/klein


def test_regeln_zusammenfuehren():
    ziel = {"name": "PV", "matching_algorithm": 1, "match": 'Solar "Fronius Symo"', "is_insensitive": True}
    regel, ok, nicht = aufraeumen.regel_zusammenfuehren(ziel, [
        {"name": "Photovoltaik", "matching_algorithm": 1, "match": "solar Wechselrichter", "is_insensitive": True},
        {"name": "Photovoltaikanlage", "matching_algorithm": 4, "match": r"\bPV\b", "is_insensitive": True},
        {"name": "Leer", "matching_algorithm": 1, "match": "  "},
    ])
    assert regel == {"matching_algorithm": 1, "match": 'Solar "Fronius Symo" Wechselrichter', "is_insensitive": True}
    assert len(ok) == 1 and len(nicht) == 1 and "von Hand" in nicht[0]
    # Ziel ohne Regel übernimmt die erste wirksame; gleiche Regeln ändern nichts
    assert aufraeumen.regel_zusammenfuehren({"matching_algorithm": 0, "match": "x"},
                                            [{"matching_algorithm": 6}])[0]["matching_algorithm"] == 6
    assert aufraeumen.regel_zusammenfuehren(ziel, [dict(ziel)])[0] is None
    regex = aufraeumen.regel_zusammenfuehren({"matching_algorithm": 4, "match": "a+"},
                                             [{"matching_algorithm": 4, "match": "b+"}])[0]
    assert regex["match"] == "(?:a+)|(?:b+)"
    lang = aufraeumen.regel_zusammenfuehren({"matching_algorithm": 1, "match": "a" * 200},
                                            [{"name": "X", "matching_algorithm": 1, "match": "b" * 100}])
    assert lang[0] is None and lang[2]


def test_aenderungen_und_ansichten_rein():
    assert aufraeumen.aenderungen({"assign_tags": [1, 2, 3], "remove_tags": [4]}, "tags", {2, 3}, 9) == \
        {"assign_tags": [1, 9]}
    assert aufraeumen.aenderungen({"assign_tags": [1], "assign_correspondent": 2}, "correspondents", {2}, 9) == \
        {"assign_correspondent": 9}
    assert aufraeumen.aenderungen({"assign_tags": None}, "tags", {2}, 9) == {}
    regeln = [{"rule_type": 22, "value": "9"}, {"rule_type": 22, "value": "2"}, {"rule_type": 17, "value": "2"}]
    assert aufraeumen.regeln_umschreiben(regeln, "tags", {2}, 9) == [{"rule_type": 22, "value": "9"},
                                                                      {"rule_type": 17, "value": "9"}]
    assert aufraeumen.regeln_umschreiben(regeln, "document_types", {2}, 9) is None


def test_unerwarteter_fehler_meldet_stand():
    """Liefert Paperless Unerwartetes mitten im Ablauf, steht im Ergebnis, was schon geändert ist."""
    f = FakePaperless(verzoegerung=0)
    ziel = f.objekt("tags", "Mautbox")
    weg = f.objekt("tags", "Mautobox")
    f.dok([weg])
    echt = f.__call__

    async def kaputt(methode, pfad, params=None, daten=None):
        if pfad == "saved_views/":
            return 200, {"results": [{"id": 1, "name": "X", "filter_rules": "kein-Liste"}], "next": None}
        if methode == "DELETE":
            raise RuntimeError("Verbindung weg")
        return await echt(methode, pfad, params, daten)

    erg = asyncio.run(aufraeumen.zusammenfuehren(kaputt, "tags", ziel, [weg], vorschau=False))
    assert not erg["ok"] and erg["ausgefuehrt"] and "Unerwarteter Fehler" in erg["fehler"]
    assert "1 Dokument umgestellt" in erg["text"] and weg in f.tags
