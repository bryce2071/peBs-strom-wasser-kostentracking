"""Kasten „Für dich“: Baustein einmal da, eingebunden, nur die drei bekannten Arten."""

import re
from pathlib import Path

KARTE = (Path(__file__).parent.parent / "custom_components" / "pebs_strom_wasser" / "frontend" / "pebs-strom-wasser-karte.js").read_text(encoding="utf-8")


def test_baustein_einmal_und_eingebunden():
    assert KARTE.count("class PebsFuerDich") == 1
    assert KARTE.count("PebsFuerDich.anbinden(this.shadowRoot)") == 1


def test_nur_bekannte_arten():
    arten = re.findall(r'PebsFuerDich\.html\("(\w+)"', KARTE)
    assert len(arten) >= 2
    assert set(arten) <= {"nichts", "kann", "frage"}


def test_erklaert_in_der_hilfe():
    assert "Kasten „Für dich“ (neu in " in KARTE
