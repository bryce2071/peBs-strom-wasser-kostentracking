"""Kalender „Fristen“: Schlussrechnungen, Guthaben, Boni, Preisgarantien, Kündigungsfristen, Grundsteuer, Förderung."""

from __future__ import annotations

import datetime as dt

from homeassistant.components.calendar import CalendarEntity, CalendarEvent
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .const import DOMAIN, SIGNAL_NEU
from .koordinator import Uebersicht


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
                            ) -> None:
    async_add_entities([Fristen(entry.runtime_data)])


class Fristen(CalendarEntity):
    _attr_has_entity_name = True
    _attr_name = "Fristen"
    _attr_icon = "mdi:calendar-clock"

    def __init__(self, u: Uebersicht) -> None:
        self.u = u
        self._attr_unique_id = f"{DOMAIN}_fristen"
        self.entity_id = "calendar.pebs_strom_wasser_fristen"
        self._attr_device_info = u.geraet_info()

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_NEU, self._neu))

    @callback
    def _neu(self) -> None:
        self.async_write_ha_state()

    def _termine(self) -> list[CalendarEvent]:
        aus = []
        for f in (self.u.ergebnis or {}).get("fristen") or []:
            tag = dt.date.fromisoformat(f["datum"])
            aus.append(CalendarEvent(start=tag, end=tag + dt.timedelta(days=1), summary=f["titel"],
                                     description=f.get("text") or "", uid=f"{f['art']}:{f['bereich']}:{f['datum']}"))
        return aus

    @property
    def event(self) -> CalendarEvent | None:
        heute = dt.date.fromisoformat(self.u._heute())
        kommend = [t for t in self._termine() if t.end > heute]
        return kommend[0] if kommend else None

    async def async_get_events(self, hass: HomeAssistant, start_date: dt.datetime, end_date: dt.datetime
                               ) -> list[CalendarEvent]:
        von, bis = start_date.date(), end_date.date()
        return [t for t in self._termine() if t.end > von and t.start <= bis]
