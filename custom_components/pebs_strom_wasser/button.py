"""Knopf: Dokumente, Mails, Preise und die Paperless-Übersicht jetzt neu holen und alles neu auswerten."""

from __future__ import annotations

from homeassistant.components.button import ButtonEntity
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .const import DOMAIN
from .koordinator import Uebersicht


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
                            ) -> None:
    async_add_entities([Aktualisieren(entry.runtime_data)])


class Aktualisieren(ButtonEntity):
    _attr_has_entity_name = True
    _attr_name = "Jetzt aktualisieren"
    _attr_icon = "mdi:file-refresh-outline"

    def __init__(self, u: Uebersicht) -> None:
        self.u = u
        self._attr_unique_id = f"{DOMAIN}_aktualisieren"
        self.entity_id = "button.pebs_strom_wasser_aktualisieren"
        self._attr_device_info = u.geraet_info()

    async def async_press(self) -> None:
        await self.u.async_aktualisieren("Knopf", holen=True, uebersicht_neu=True)
