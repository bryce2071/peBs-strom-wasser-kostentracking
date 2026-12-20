"""peBs-Verbund (ab 1.20.0): Hinweise für die Zentrale – erfundene Daten."""

from custom_components.pebs_strom_wasser import verbund

ERG = {
    "strom": {"aktuell": {"lieferant": "Stadtwerke  Musterstadt"}},
    "hinweise": [
        {"id": "strom_abschlag:stadtwerke", "bereich": "strom", "titel": "Abschlag zu niedrig", "text": "…",
         "schwere": "mittel", "frist": "2027-01-15"},
        {"id": "ordnung_doppelt", "bereich": "ordnung", "titel": "Paperless: Doppelte Tags (2)", "text": "…",
         "schwere": "mittel", "beispiele": [{"id": 41, "titel": "Muster"}, {"id": "x"}],
         "antwort": {"art": "erledigt", "zeit": "2026-12-20T10:00:00"}},
    ],
}


def test_eintraege():
    e = verbund.eintraege(ERG)
    assert e[0]["thema"] == "sw_strom" and e[0]["status"] == "offen" and e[0]["datum"] == "2027-01-15"
    assert e[0]["bezuege"] == ["haendler:stadtwerke musterstadt"]
    assert e[0]["link"] == {"karte": "custom:pebs-strom-wasser-karte", "parameter": {"pebs_hinweis": e[0]["id"]}}
    assert e[1]["bezuege"] == ["paperless:41"] and e[1]["status"] == "erledigt"
    assert e[1]["link"]["karte"] == "custom:pebs-paperless-ordnung-karte"
    assert e[1]["schluessel"] == verbund.wg_schluessel(verbund.QUELLE_NAME, "hinweis:ordnung_doppelt")
    assert verbund.status({"art": "ignorieren"}) == "ignoriert" and verbund.status({"art": "notiz"}) == "offen"
