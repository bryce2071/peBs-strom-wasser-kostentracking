"""Diagnose: Einstellungen, Status der Quellen, Zahl der Belege (ohne Zugangsdaten und Dokumentinhalte)."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import VERSION


async def async_get_config_entry_diagnostics(hass: HomeAssistant, entry: ConfigEntry) -> dict[str, Any]:
    u = entry.runtime_data
    belege = u.daten.get("belege") or {}
    arten: dict[str, int] = {}
    for b in belege.values():
        for a in ((b.get("beleg") or {}).get("arten") or []):
            arten[a] = arten.get(a, 0) + 1
    e = u.ergebnis or {}
    return {
        "version": VERSION,
        "optionen": {k: v for k, v in dict(entry.options or {}).items() if k != "paperless_suche"},
        "status": u.status,
        "belege": {"gesamt": len(belege), "relevant": sum(1 for b in belege.values() if b.get("relevant")),
                   "arten": arten},
        "vertraege": [{"lieferant": v.get("lieferant"), "von": v.get("von"), "bis": v.get("bis"),
                       "status": v.get("status")} for v in (e.get("strom") or {}).get("vertraege") or []],
        "hinweise": [{"id": h["id"], "schwere": h["schwere"], "offen": h.get("offen")} for h in e.get("hinweise") or []],
        "energiezaehler": e.get("quellen_ha"),
        "spot_stunden": len(u.daten.get("spot") or {}),
    }
