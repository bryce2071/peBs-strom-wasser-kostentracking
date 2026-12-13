"""Sensoren: Strompreis, Strom-/Wasserkosten, Verbrauch, Grundsteuer, Hauskosten, Sparpotenzial, offene Hinweise,
nächste Frist, Vorsorge und Status."""

from __future__ import annotations

import datetime as dt
from typing import Any

from homeassistant.components.sensor import SensorDeviceClass, SensorEntity, SensorStateClass
from homeassistant.config_entries import ConfigEntry
from homeassistant.const import MATCH_ALL, EntityCategory, UnitOfEnergy, UnitOfVolume
from homeassistant.core import HomeAssistant, callback
from homeassistant.helpers.dispatcher import async_dispatcher_connect
from homeassistant.helpers.entity_platform import AddConfigEntryEntitiesCallback

from .auswertung import HAUS_BEREICHE
from .const import DOMAIN, SIGNAL_NEU
from .koordinator import Uebersicht

EURO = "€"


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry, async_add_entities: AddConfigEntryEntitiesCallback
                            ) -> None:
    u: Uebersicht = entry.runtime_data
    async_add_entities([
        Strompreis(u), Stromkosten(u), Stromverbrauch(u), Stromabschlag(u), Wasserkosten(u), Wasserverbrauch(u),
        Grundsteuer(u), Hauskosten(u), Sparpotenzial(u), OffeneHinweise(u), NaechsteFrist(u), Vorsorge(u),
        Status(u),
    ])


class Basis(SensorEntity):
    _attr_has_entity_name = True
    _attr_should_poll = False
    _unrecorded_attributes = frozenset({MATCH_ALL})

    def __init__(self, u: Uebersicht, key: str, name: str, icon: str) -> None:
        self.u = u
        self._attr_unique_id = f"{DOMAIN}_{key}"
        self.entity_id = f"sensor.pebs_strom_wasser_{key}"
        self._attr_name = name
        self._attr_icon = icon
        self._attr_device_info = u.geraet_info()

    async def async_added_to_hass(self) -> None:
        self.async_on_remove(async_dispatcher_connect(self.hass, SIGNAL_NEU, self._neu))

    @callback
    def _neu(self) -> None:
        self.async_write_ha_state()

    @property
    def e(self) -> dict[str, Any]:
        return self.u.ergebnis or {}

    @property
    def kz(self) -> dict[str, Any]:
        return self.e.get("kennzahlen") or {}

    @property
    def available(self) -> bool:
        return bool(self.u.ergebnis)


class Geld(Basis):
    _attr_device_class = SensorDeviceClass.MONETARY
    _attr_native_unit_of_measurement = EURO
    _attr_suggested_display_precision = 2


class Strompreis(Basis):
    _attr_native_unit_of_measurement = "EUR/kWh"
    _attr_suggested_display_precision = 4

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "strompreis", "Strompreis", "mdi:cash-multiple")

    @property
    def native_value(self) -> float | None:
        ct = self.kz.get("strompreis_ct")
        return round(ct / 100, 5) if ct else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        a = (self.e.get("strom") or {}).get("aktuell") or {}
        return {"lieferant": a.get("lieferant"), "tarif": a.get("tarif"), "arbeitspreis_ct": a.get("ap_ct_brutto"),
                "grundpreis_monat": a.get("gp_monat_brutto"), "bonus": a.get("bonus_eur"),
                "preisgarantie_bis": a.get("preisgarantie_bis"), "kuendigen_bis": a.get("kuendigen_bis"),
                "seit": a.get("von")}


class Stromkosten(Geld):
    _attr_state_class = SensorStateClass.TOTAL

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "stromkosten_jahr", "Stromkosten pro Jahr", "mdi:lightning-bolt-circle")

    @property
    def native_value(self) -> float | None:
        return self.kz.get("strom_kosten_jahr")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        p = (self.e.get("strom") or {}).get("prognose") or {}
        return {"monatlich": p.get("monat"), "erstes_jahr_mit_bonus": p.get("kosten_jahr1"),
                "ct_effektiv": p.get("ct_effektiv"), "steuer2027": p.get("steuer2027"),
                "jahre": [{"jahr": j["jahr"], "kwh": j["menge"], "kosten": j.get("kosten")}
                          for j in (self.e.get("strom") or {}).get("jahre") or []]}


class Stromverbrauch(Basis):
    # ohne state_class: ein rollierender Jahreswert ist kein Zählerstand und gehört nicht ins Energie-Dashboard
    _attr_device_class = SensorDeviceClass.ENERGY
    _attr_native_unit_of_measurement = UnitOfEnergy.KILO_WATT_HOUR

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "stromverbrauch_jahr", "Stromverbrauch letzte 365 Tage", "mdi:transmission-tower-import")

    @property
    def native_value(self) -> float | None:
        return self.kz.get("strom_kwh_jahr")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        s = self.e.get("strom") or {}
        return {"quelle": s.get("kwh_jahr_quelle"), "zeitraum": s.get("rollierend")}


class Stromabschlag(Geld):
    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "stromabschlag", "Stromabschlag", "mdi:calendar-month")

    @property
    def native_value(self) -> float | None:
        return self.kz.get("strom_abschlag")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return dict((self.e.get("strom") or {}).get("abschlag") or {})


class Wasserkosten(Geld):
    _attr_state_class = SensorStateClass.TOTAL

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "wasserkosten_jahr", "Wasser & Abwasser pro Jahr", "mdi:water-circle")

    @property
    def native_value(self) -> float | None:
        return self.kz.get("wasser_kosten_jahr")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        w = self.e.get("wasser") or {}
        return {"aufteilung": (w.get("prognose") or {}).get("teile"), "tarif": w.get("tarif"),
                "fehlende_jahre": w.get("luecken")}


class Wasserverbrauch(Basis):
    _attr_device_class = SensorDeviceClass.WATER
    _attr_native_unit_of_measurement = UnitOfVolume.CUBIC_METERS

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "wasserverbrauch_jahr", "Wasserverbrauch pro Jahr", "mdi:water")

    @property
    def native_value(self) -> float | None:
        return self.kz.get("wasser_m3_jahr")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        p = (self.e.get("wasser") or {}).get("prognose") or {}
        return {"liter_je_person_und_tag": p.get("liter_person_tag"), "quelle": p.get("quelle")}


class Grundsteuer(Geld):
    _attr_state_class = SensorStateClass.TOTAL

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "grundsteuer_jahr", "Grundsteuer pro Jahr", "mdi:home-city-outline")

    @property
    def native_value(self) -> float | None:
        return self.kz.get("grundsteuer_jahr")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        g = (self.e.get("abgaben") or {}).get("grundsteuer") or {}
        return {"objekte": [{"name": o["name"], "jahr": o.get("jahresbetrag")} for o in g.get("objekte") or []],
                "naechste_raten": g.get("faelligkeiten")}


class Hauskosten(Geld):
    _attr_state_class = SensorStateClass.TOTAL

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "hauskosten_monat", "Laufende Hauskosten pro Monat", "mdi:home-currency-usd")

    @property
    def native_value(self) -> float | None:
        return self.kz.get("hauskosten_monat")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        h = (self.e.get("abgaben") or {}).get("hauskosten") or {}
        return {"posten": h.get("posten"), "jahr": h.get("summe_jahr"), "je_m2_monat": h.get("je_m2_monat")}


class Sparpotenzial(Geld):
    _attr_state_class = SensorStateClass.TOTAL

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "sparpotenzial", "Sparpotenzial pro Jahr", "mdi:piggy-bank-outline")

    @property
    def native_value(self) -> float | None:
        return self.kz.get("sparpotenzial")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        return {"posten": [{"titel": h["titel"], "ersparnis": h["ersparnis"]} for h in self.e.get("hinweise") or []
                           if h.get("offen") and h.get("ersparnis")],
                "hinweis": "Schätzungen aus Verträgen, Verbrauch und Richtwerten – keine Beratung."}


class OffeneHinweise(Basis):
    _attr_state_class = SensorStateClass.MEASUREMENT

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "offene_hinweise", "Offene Hinweise", "mdi:clipboard-alert-outline")

    @property
    def native_value(self) -> int | None:
        return self.kz.get("hinweise_offen")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        # Zustand und Titel nur rund ums Haus; Erbe & Vorsorge und Paperless-Ordnung stehen getrennt daneben (ab 1.11.0)
        return {"wichtig": self.kz.get("hinweise_hoch"),
                "titel": [h["titel"] for h in self.e.get("hinweise") or []
                          if h.get("offen") and h["schwere"] in ("hoch", "mittel")
                          and h.get("bereich") in HAUS_BEREICHE][:8],
                "erbe_vorsorge": (self.kz.get("vorsorge") or {}).get("hinweise_offen"),
                "paperless_ordnung": (self.kz.get("ordnung") or {}).get("hinweise_offen")}


class NaechsteFrist(Basis):
    _attr_device_class = SensorDeviceClass.DATE

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "naechste_frist", "Nächste Frist", "mdi:calendar-alert")

    @property
    def native_value(self) -> dt.date | None:
        f = self.kz.get("naechste_frist")
        return dt.date.fromisoformat(f["datum"]) if f else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        f = self.kz.get("naechste_frist") or {}
        return {"titel": f.get("titel"), "text": f.get("text"), "bereich": f.get("bereich")}


class Vorsorge(Basis):
    _attr_native_unit_of_measurement = "%"

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "vorsorge", "Vorsorge erledigt", "mdi:shield-home-outline")

    @property
    def native_value(self) -> int | None:
        v = self.kz.get("vorsorge") or {}
        return round(100 * (v.get("erfuellt") or 0) / v["gesamt"]) if v.get("gesamt") else None

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        v = self.e.get("vorsorge") or {}
        return {"punkte": {p["titel"]: p["status"] for p in v.get("punkte") or []},
                "offen_wichtig": v.get("offen_wichtig"),
                "offene_hinweise": (self.kz.get("vorsorge") or {}).get("hinweise_offen")}


class Status(Basis):
    _attr_entity_category = EntityCategory.DIAGNOSTIC
    _attr_device_class = SensorDeviceClass.ENUM
    _attr_options = ["startet", "holt", "ok", "fehler"]

    def __init__(self, u: Uebersicht) -> None:
        super().__init__(u, "status", "Status", "mdi:information-outline")

    @property
    def available(self) -> bool:
        return True

    @property
    def native_value(self) -> str | None:
        return self.u.status.get("zustand")

    @property
    def extra_state_attributes(self) -> dict[str, Any]:
        s = self.u.status
        return {"letzter_lauf": s.get("letzter_lauf"), "letzter_abruf": s.get("letzter_abruf"),
                "meldungen": s.get("meldungen"), "quellen": s.get("quellen"),
                "dokumente": len(self.e.get("dokumente") or []), "energiezaehler": self.e.get("quellen_ha")}
