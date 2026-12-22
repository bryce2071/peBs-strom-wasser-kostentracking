"""Ablauf in Home Assistant: Dokumente, Mails, Paperless-Inventar, Statistiken und Börsenpreise holen, auswerten,
speichern und den Entitäten melden."""

from __future__ import annotations

import asyncio
import copy
import datetime as dt
import logging
import re
import uuid
from typing import Any

from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant
from homeassistant.helpers.device_registry import DeviceEntryType, DeviceInfo
from homeassistant.helpers.dispatcher import async_dispatcher_send
from homeassistant.helpers.event import async_call_later, async_track_time_interval
from homeassistant.helpers.storage import Store
from homeassistant.util import dt as dt_util

from . import ablageorte, auslesen, finanzguru, gesamt, markt, ordnung, quellen, verbund
from .const import (
    VERBUND_EREIGNIS,
    VERBUND_ZENTRALE,
    DRIVE_THEMEN,
    ZWISCHENSPEICHERN_JE,
    CONF_BEZUG,
    CONF_BODENRICHTWERT,
    CONF_DRIVE_ORDNER,
    CONF_DYN_AUFSCHLAG,
    CONF_DYN_GRUNDPREIS,
    CONF_EINSPEISUNG,
    CONF_GARTEN,
    CONF_GRUNDSTUECK,
    CONF_HEBESATZ,
    CONF_IMAP,
    CONF_INTERVALL,
    CONF_KINDER,
    CONF_ORDNUNG,
    CONF_PAPERLESS,
    CONF_PAPERLESS_SUCHE,
    CONF_PERSONEN,
    CONF_POOL,
    CONF_PREIS_HELFER,
    CONF_PREIS_SYNC,
    CONF_PV,
    CONF_SPOT,
    CONF_VERSIEGELT,
    CONF_WALLBOX,
    CONF_WEBDAV,
    CONF_WOHNFLAECHE,
    CONF_WP_STROM,
    CONF_WP_WAERME,
    DOMAIN,
    FINANZGURU_VERSION,
    LESER_VERSION,
    NAME,
    REPO,
    SIGNAL_NEU,
    SPEICHER_VERSION,
    SPOT_TAGE,
    STANDARD,
    START_VERZOEGERUNG_S,
    VERSION,
)

_LOGGER = logging.getLogger(__name__)

LEER: dict[str, Any] = {
    "belege": {},  # Quelle:ID → {geaendert, leser, meta, relevant, beleg}
    "mail_uids": [],
    "eingaben": {"tarife": [], "zaehler": [], "abrechnungen": [], "grundsteuer": [], "checkliste": {}},
    "antworten": {},
    "spot": {},  # Stunde (UTC, Sekunden, als Text) → €/MWh
    "spot_abruf": None,
    "inventar": None,
    "inventar_zeit": None,
    "hinweis_historie": {},
    "verlauf": {},
    "drive_gefunden": {},
    "preis_sync": None,
    "finanzguru": None,  # Auswertung des neuesten Finanzguru-Exports (ohne einzelne Buchungen)
    "finanzguru_ordner": {},
    # Paperless-Ordnung (ab 1.15.0): bewusst behaltene unbenutzte Tags/Typen, gelöschte (zum Wiederherstellen) und
    # Dokumente, die je Befund so bleiben sollen („So lassen“)
    "ordnung_behalten": [],
    "ordnung_geloescht": [],
    "ordnung_ausnahmen": {},
}
ORDNUNG_GELOESCHT_MAX = 30
ORDNUNG_AUSNAHMEN_MAX = 500  # Dokumente je Befund
EREIGNIS_ASSISTENT = "pebs_assistent_paperless_geaendert"  # peBs Assistent hat in Paperless aufgeräumt (ab 1.39.0)
NACH_AENDERUNG_S = 20  # so lange sammeln, dann die Paperless-Übersicht neu lesen
HISTORIE_MAX = 300
WP_WAERME = re.compile(r"(produced|erzeugt)", re.I)
# Smart Meter des Wechselrichters: anderer Zähler, aber derselbe Verlauf (für Tage ohne Sensor am Hauszähler)
VERGLEICH = {"bezug": re.compile(r"smart_?meter.*(bezogene_wirkenergie|real_energy_consumed|energy_real_consumed)$"),
             "einspeisung": re.compile(r"smart_?meter.*(eingespeiste_wirkenergie|real_energy_produced|"
                                       r"energy_real_produced)$")}
ZAEHLER_TAGE = 5 * 366
UNPASSEND = re.compile(r"today|heute|24_h|12_monate|letzte|vorherige|_total$|stunde|tag$|monat|jahr", re.I)


class Uebersicht:
    """Hält Daten und Ergebnis der Integration und führt die Läufe aus."""

    def __init__(self, hass: HomeAssistant, entry: ConfigEntry) -> None:
        self.hass = hass
        self.entry = entry
        self.opt: dict[str, Any] = {**STANDARD, **(entry.data or {}), **(entry.options or {})}
        self.speicher: Store[dict[str, Any]] = Store(hass, SPEICHER_VERSION, f"{DOMAIN}.{entry.entry_id}")
        self.daten: dict[str, Any] = _leer()
        self.ergebnis: dict[str, Any] = {}
        self.ha: dict[str, Any] = {}
        self.status: dict[str, Any] = {"zustand": "startet", "letzter_lauf": None, "letzter_abruf": None,
                                       "meldungen": [], "quellen": {}}
        self._sperre = asyncio.Lock()
        self._zusammen_sperre = asyncio.Lock()  # immer nur ein Zusammenführen zur Zeit (ab 1.12.3)
        self._pruef_sperre = asyncio.Lock()  # Paperless-Übersicht nicht doppelt gleichzeitig lesen (ab 1.15.0)
        self._nach_aenderung_timer: Any = None
        self._abmelden: list[Any] = []

    # ------------------------------------------------------------------ Grundlagen

    def geraet_info(self) -> DeviceInfo:
        return DeviceInfo(identifiers={(DOMAIN, self.entry.entry_id)}, name=NAME, manufacturer="peBs",
                          model="Strom, Wasser, Abgaben, Vorsorge", sw_version=VERSION,
                          entry_type=DeviceEntryType.SERVICE, configuration_url=REPO)

    def _heute(self) -> str:
        return dt_util.now().date().isoformat()

    async def async_laden(self) -> None:
        gespeichert = await self.speicher.async_load() or {}
        daten = _leer()
        for k, v in gespeichert.items():
            if k in daten and (daten[k] is None or isinstance(v, type(daten[k]))):
                daten[k] = v
        for k, v in _leer()["eingaben"].items():
            daten["eingaben"].setdefault(k, v)
        self.daten = daten

    async def async_speichern(self) -> None:
        await self.speicher.async_save(self.daten)

    async def _zwischenspeichern(self, neu: int) -> None:
        """Lange Läufe (erstes Lesen vieler Dokumente): alle ZWISCHENSPEICHERN_JE neu gelesenen sichern – ein Neustart
        von Home Assistant mitten im Lauf verliert sonst alles bis dahin Gelesene und fängt von vorn an."""
        if neu and neu % ZWISCHENSPEICHERN_JE == 0:
            await self.async_speichern()

    async def async_start(self) -> None:
        # erste Auswertung im Hintergrund: die Einrichtung wartet nicht auf die Langzeitstatistik
        self.entry.async_create_background_task(self.hass, self.async_aktualisieren("Start", holen=False),
                                                f"{DOMAIN}_start")
        self._abmelden.append(async_call_later(self.hass, START_VERZOEGERUNG_S, self._zeitplan))
        stunden = max(1, int(self.opt.get(CONF_INTERVALL) or 12))
        self._abmelden.append(async_track_time_interval(self.hass, self._zeitplan, dt.timedelta(hours=stunden)))
        # peBs Assistent hat in Paperless aufgeräumt: Übersicht neu, damit erledigte Befunde gleich verschwinden
        self._abmelden.append(self.hass.bus.async_listen(EREIGNIS_ASSISTENT, self._paperless_geaendert))

    async def async_stop(self) -> None:
        for ab in self._abmelden:
            ab()
        self._abmelden.clear()
        if self._nach_aenderung_timer:
            self._nach_aenderung_timer()
            self._nach_aenderung_timer = None
        await self.async_speichern()

    async def _zeitplan(self, _jetzt: Any = None) -> None:
        await self.async_aktualisieren("Zeitplan", holen=True)

    # ------------------------------------------------------------------ Lauf

    async def async_aktualisieren(self, grund: str, holen: bool = True, speichern: bool = True,
                                  uebersicht_neu: bool = False) -> dict[str, Any]:
        """uebersicht_neu (ab 1.14.0): die Paperless-Übersicht der Ordnung sofort neu holen statt höchstens einmal am Tag
        – beim Aktualisieren von Hand (Karte, Knopf, Dienst), damit erledigte Befunde gleich verschwinden."""
        async with self._sperre:
            meldungen: list[str] = []
            if holen:
                self.status["zustand"] = "holt"
                async_dispatcher_send(self.hass, SIGNAL_NEU)
                await self._holen(meldungen, uebersicht_neu)
                self.status["letzter_abruf"] = dt_util.now().isoformat(timespec="seconds")
            else:
                meldungen = list(self.status.get("meldungen") or [])
            try:
                self.ha = await self._ha_daten(mit_stunden=holen or not self.ha)
            except Exception as err:  # noqa: BLE001 – Statistik ist ein Zusatz
                _LOGGER.warning("Statistiken nicht lesbar: %s", err)
                meldungen.append(f"Statistiken: {err}")
            kontext = self._kontext()
            schnappschuss = copy.deepcopy({k: self.daten[k] for k in (
                "belege", "eingaben", "antworten", "inventar", "inventar_zeit", "ordnung_behalten", "ordnung_geloescht",
                "ordnung_ausnahmen")})
            spot = {int(k): v for k, v in (self.daten.get("spot") or {}).items()}
            try:
                ergebnis = await self.hass.async_add_executor_job(self._berechnen, kontext, schnappschuss, self.ha,
                                                                  spot)
            except Exception as err:  # noqa: BLE001 – ein Fehler in einer Regel soll die Integration nicht stoppen
                _LOGGER.exception("Auswertung fehlgeschlagen")
                meldungen.append(f"Auswertung fehlgeschlagen: {err}")
                self.status.update({"zustand": "fehler", "meldungen": meldungen})
                async_dispatcher_send(self.hass, SIGNAL_NEU)
                return {"status": "fehler", "meldungen": meldungen}
            self._historie(ergebnis)
            self.ergebnis = ergebnis
            await self._preis_sync(ergebnis, meldungen)
            self.status.update({"zustand": "ok", "letzter_lauf": dt_util.now().isoformat(timespec="seconds"),
                                "grund": grund, "meldungen": meldungen})
            ergebnis["status"] = dict(self.status)
            if speichern:
                await self.async_speichern()
            async_dispatcher_send(self.hass, SIGNAL_NEU)
            self.hass.bus.async_fire(VERBUND_EREIGNIS, {"herkunft": DOMAIN})  # ab 1.20.0: Zentrale holt neu
            return {"status": self.status["zustand"], "meldungen": meldungen,
                    "hinweise_offen": ergebnis["kennzahlen"]["hinweise_offen"],
                    "strompreis_ct": ergebnis["kennzahlen"]["strompreis_ct"]}

    def _zustand_zahl(self, entity_id: str | None) -> float | None:
        if not entity_id:
            return None
        z = self.hass.states.get(entity_id)
        if not z:
            return None
        try:
            wert = float(z.state)
        except (TypeError, ValueError):
            return None
        if str(z.attributes.get("unit_of_measurement") or "") == "Wh":
            wert /= 1000
        return wert

    def _kontext(self) -> dict[str, Any]:
        """Alles aus Home Assistant und den Einstellungen, was die Berechnung braucht (im Event-Loop gelesen)."""
        krypto = any((self._zustand_zahl(e) or 0) > 0 for e in self.hass.states.async_entity_ids("sensor")
                     if e.startswith("sensor.coinbase_") and e.endswith("_wallet"))
        haus = None
        vers = self.hass.states.get("sensor.pebs_versicherungen_jahresbeitraege")
        if vers:
            for k, v in (vers.attributes.get("je_kategorie") or {}).items():
                if "haus" in str(k).lower():
                    haus = v
        personen = int(self.opt.get(CONF_PERSONEN) or 0) or len(self.hass.states.async_entity_ids("person"))
        return {"heute": self._heute(), "krypto": krypto, "versicherungen_haus": haus,
                "preis_helfer": self._zustand_zahl(self.ha.get("preis_helfer")),
                "tz": dt_util.get_default_time_zone(),
                "opt": {"personen": personen, "kinder": int(self.opt.get(CONF_KINDER) or 0),
                        "wohnflaeche": float(self.opt.get(CONF_WOHNFLAECHE) or 0),
                        "grundstueck": float(self.opt.get(CONF_GRUNDSTUECK) or 0),
                        "bodenrichtwert": float(self.opt.get(CONF_BODENRICHTWERT) or 0),
                        "hebesatz": float(self.opt.get(CONF_HEBESATZ) or 0),
                        "versiegelt": float(self.opt.get(CONF_VERSIEGELT) or 0),
                        "pool": float(self.opt.get(CONF_POOL) or 0), "garten": float(self.opt.get(CONF_GARTEN) or 0),
                        "dyn_aufschlag": float(self.opt.get(CONF_DYN_AUFSCHLAG) or 19.0),
                        "dyn_grundpreis": float(self.opt.get(CONF_DYN_GRUNDPREIS) or 12.0)}}

    # ------------------------------------------------------------------ Home Assistant: Energie-Statistiken

    async def _energiequellen(self) -> dict[str, Any]:
        """Zähler aus dem Energie-Dashboard; Einstellungen der Integration gehen vor."""
        daten: dict[str, Any] = {}
        try:
            from homeassistant.components.energy.data import async_get_manager  # noqa: PLC0415

            manager = await async_get_manager(self.hass)
            daten = dict(manager.data or {})
        except Exception as err:  # noqa: BLE001 – ohne Energie-Dashboard geht es mit den Einstellungen weiter
            _LOGGER.debug("Energie-Dashboard nicht lesbar: %s", err)
        q = daten.get("energy_sources") or []
        netz = next((x for x in q if x.get("type") == "grid"), {}) or {}
        bezug = [netz["stat_energy_from"]] if netz.get("stat_energy_from") else \
            [f.get("stat_energy_from") for f in netz.get("flow_from") or [] if f.get("stat_energy_from")]
        ein = [netz["stat_energy_to"]] if netz.get("stat_energy_to") else \
            [f.get("stat_energy_to") for f in netz.get("flow_to") or [] if f.get("stat_energy_to")]
        preis = netz.get("entity_energy_price") or next((f.get("entity_energy_price") for f in netz.get("flow_from") or []
                                                        if f.get("entity_energy_price")), None)
        pv = [x["stat_energy_from"] for x in q if x.get("type") == "solar" and x.get("stat_energy_from")]
        akku = [x for x in q if x.get("type") == "battery"]
        geraete = daten.get("device_consumption") or []
        wp = [g["stat_consumption"] for g in geraete
              if re.search(r"w[äa]rmepumpe|heizung|warmwasser", str(g.get("name") or ""), re.I)]
        wallbox = [g["stat_consumption"] for g in geraete
                   if re.search(r"wallbox|e-auto|wattpilot|laden", str(g.get("name") or ""), re.I)]
        waerme = list(self.opt.get(CONF_WP_WAERME) or [])
        if not waerme:
            kandidaten = [e for e in self.hass.states.async_entity_ids("sensor")
                          if WP_WAERME.search(e) and re.search(r"heat|heiz|water|wasser", e) and not UNPASSEND.search(e)]
            heizen = [e for e in kandidaten if not re.search(r"water|wasser", e)]
            wasser_ = [e for e in kandidaten if re.search(r"water|wasser", e)]
            waerme = heizen[:1] + wasser_[:1]

        def wahl(conf: str, auto: list[str]) -> list[str]:
            w = self.opt.get(conf)
            if isinstance(w, list):
                return [x for x in w if x] or auto
            return [w] if w else auto

        vergleich = {}
        for name, muster in VERGLEICH.items():
            treffer = [s.entity_id for s in self.hass.states.async_all("sensor") if muster.search(s.entity_id)
                       and s.attributes.get("state_class") in ("total", "total_increasing")]
            vergleich[name] = min(treffer, key=len) if treffer else None
        return {"bezug": wahl(CONF_BEZUG, bezug), "einspeisung": wahl(CONF_EINSPEISUNG, ein), "pv": wahl(CONF_PV, pv),
                "wp_strom": wahl(CONF_WP_STROM, wp), "wp_waerme": waerme, "wallbox": wahl(CONF_WALLBOX, wallbox),
                "laden": [a["stat_energy_to"] for a in akku if a.get("stat_energy_to")],
                "entladen": [a["stat_energy_from"] for a in akku if a.get("stat_energy_from")],
                "preis_helfer": self.opt.get(CONF_PREIS_HELFER) or preis,
                "wasser": [x["stat_energy_from"] for x in q if x.get("type") == "water" and x.get("stat_energy_from")],
                "vergleich": vergleich}

    async def _ha_daten(self, mit_stunden: bool) -> dict[str, Any]:
        from homeassistant.components.recorder import get_instance  # noqa: PLC0415
        from homeassistant.components.recorder.statistics import statistics_during_period  # noqa: PLC0415

        q = await self._energiequellen()
        vergleich = q.pop("vergleich")
        wasser_ids = q.pop("wasser")
        alle = {e for k, v in q.items() if k != "preis_helfer" for e in v}
        jetzt = dt_util.now()
        start = (jetzt.replace(day=1, hour=0, minute=0, second=0, microsecond=0) - dt.timedelta(days=36 * 31)) \
            .replace(day=1)
        monate: dict[str, dict[str, float]] = {}
        if alle:
            stat = await get_instance(self.hass).async_add_executor_job(
                statistics_during_period, self.hass, start, None, alle, "month", {"energy": "kWh"}, {"change"})
            for gruppe, ids in q.items():
                if gruppe == "preis_helfer":
                    continue
                for eid in ids:
                    for zeile in stat.get(eid) or []:
                        if zeile.get("change") is None:
                            continue
                        beginn = zeile["start"]
                        zeit = dt_util.as_local(dt_util.utc_from_timestamp(beginn if isinstance(beginn, (int, float))
                                                                          else beginn.timestamp()))
                        m = monate.setdefault(zeit.strftime("%Y-%m"), {})
                        m[gruppe] = round(m.get(gruppe, 0.0) + max(0.0, float(zeile["change"])), 3)
        stunden = self.ha.get("stunden_bezug") or {}
        if mit_stunden and q["bezug"]:
            stat = await get_instance(self.hass).async_add_executor_job(
                statistics_during_period, self.hass, jetzt - dt.timedelta(days=370), None, set(q["bezug"]), "hour",
                {"energy": "kWh"}, {"change"})
            stunden = {}
            for eid in q["bezug"]:
                for zeile in stat.get(eid) or []:
                    if zeile.get("change") is None:
                        continue
                    beginn = zeile["start"]
                    h = int(beginn if isinstance(beginn, (int, float)) else beginn.timestamp())
                    stunden[h] = stunden.get(h, 0.0) + max(0.0, float(zeile["change"]))
        zaehler_tage = self.ha.get("zaehler_tage") or {}
        if mit_stunden:
            try:
                zaehler_tage = await self._zaehler_tage({
                    "bezug": (q["bezug"] or [None])[0], "einspeisung": (q["einspeisung"] or [None])[0],
                    "wasser": (wasser_ids or [None])[0], "bezug_vergleich": vergleich.get("bezug"),
                    "einspeisung_vergleich": vergleich.get("einspeisung")})
            except Exception as err:  # noqa: BLE001 – ohne Tagesstände bleiben die Ablesungen
                _LOGGER.warning("Tagesstände der Zähler nicht lesbar: %s", err)
        zaehler = None
        if q["bezug"]:
            stand = self._zustand_zahl(q["bezug"][0])
            if stand is not None:
                zaehler = {"stand": round(stand, 1), "datum": self._heute(), "entity": q["bezug"][0]}
        return {"monate": monate, "stunden_bezug": stunden, "zaehler_strom": zaehler, "quellen": q,
                "preis_helfer": q.get("preis_helfer"), "zaehler_tage": zaehler_tage}

    async def _zaehler_tage(self, ids: dict[str, str | None]) -> dict[str, dict[str, Any]]:
        """Stand am Ende jedes Tages (Langzeitstatistik, bis fünf Jahre) je Zähler, heute der aktuelle Stand."""
        from homeassistant.components.recorder import get_instance  # noqa: PLC0415
        from homeassistant.components.recorder.statistics import statistics_during_period  # noqa: PLC0415

        ids = {k: v for k, v in ids.items() if v and not (k.endswith("_vergleich") and v in (ids.get("bezug"),
                                                                                             ids.get("einspeisung")))}
        if not ids:
            return {}
        start = dt_util.start_of_local_day() - dt.timedelta(days=ZAEHLER_TAGE)
        stat = await get_instance(self.hass).async_add_executor_job(
            statistics_during_period, self.hass, start, None, set(ids.values()), "day",
            {"energy": "kWh", "volume": "m³"}, {"state"})
        aus: dict[str, dict[str, Any]] = {}
        for name, eid in ids.items():
            werte: dict[str, float] = {}
            for zeile in stat.get(eid) or []:
                if zeile.get("state") is None:
                    continue
                beginn = zeile["start"]
                zeit = dt_util.as_local(dt_util.utc_from_timestamp(beginn if isinstance(beginn, (int, float))
                                                                  else beginn.timestamp()))
                werte[zeit.date().isoformat()] = round(float(zeile["state"]), 3)
            if werte:
                aus[name] = {"entity": eid, "werte": werte}
        return aus

    async def _preis_sync(self, ergebnis: dict[str, Any], meldungen: list[str]) -> None:
        """Preis-Helfer des Energie-Dashboards auf den aktuellen Arbeitspreis setzen (nur wenn eingeschaltet)."""
        helfer = self.ha.get("preis_helfer")
        ap = (ergebnis.get("kennzahlen") or {}).get("strompreis_ct")
        if not self.opt.get(CONF_PREIS_SYNC) or not helfer or not ap or not str(helfer).startswith("input_number."):
            return
        aktuell = self._zustand_zahl(helfer)
        ziel = round(ap / 100, 4)
        if aktuell is not None and abs(aktuell - ziel) < 0.0005:
            return
        try:
            await self.hass.services.async_call("input_number", "set_value", {"entity_id": helfer, "value": ziel},
                                                blocking=True)
            self.daten["preis_sync"] = {"zeit": dt_util.now().isoformat(timespec="seconds"), "wert": ziel}
        except Exception as err:  # noqa: BLE001
            meldungen.append(f"Preis-Helfer nicht gesetzt: {err}")

    # ------------------------------------------------------------------ Holen

    async def _holen(self, meldungen: list[str], uebersicht_neu: bool = False) -> None:
        await self._paperless(meldungen)
        await self._drive(meldungen)
        await self._finanzguru(meldungen)
        await self._mails(meldungen)
        await self._inventar(meldungen, erzwingen=uebersicht_neu)
        await self._spot(meldungen)

    async def _beleg(self, meta: dict[str, Any], text: str) -> dict[str, Any]:
        dok = {"id": meta["id"], "titel": meta.get("titel"), "datum": meta.get("datum"), "text": text}
        beleg = await self.hass.async_add_executor_job(auslesen.beleg_lesen, dok)
        relevant = auslesen.relevant(beleg)
        return {"geaendert": meta.get("geaendert"), "leser": LESER_VERSION, "meta": meta, "relevant": relevant,
                "beleg": beleg if relevant else None}

    async def _paperless(self, meldungen: list[str]) -> None:
        zugang = quellen.paperless_zugang(self.hass, self.opt.get(CONF_PAPERLESS))
        if not zugang:
            self.status["quellen"]["paperless"] = {"zustand": "nicht eingerichtet"}
            return
        try:
            liste = await quellen.paperless_liste(self.hass, zugang, self.opt.get(CONF_PAPERLESS_SUCHE) or "")
        except (quellen.QuellenFehler, TimeoutError, OSError) as err:
            meldungen.append(f"Paperless: {err}")
            self.status["quellen"]["paperless"] = {"zustand": "fehler", "text": str(err)}
            return
        belege = self.daten["belege"]
        neu = 0
        gesehen = set()
        for meta in liste:
            schluessel = f"paperless:{meta['id']}"
            gesehen.add(schluessel)
            alt = belege.get(schluessel)
            if alt and alt.get("geaendert") == meta["geaendert"] and alt.get("leser") == LESER_VERSION:
                alt["meta"] = {**meta, "quelle": "paperless"}
                continue
            try:
                text = await quellen.paperless_inhalt(self.hass, zugang, meta["id"])
            except (quellen.QuellenFehler, TimeoutError, OSError) as err:
                meldungen.append(f"Paperless-Dokument {meta['id']}: {err}")
                continue
            belege[schluessel] = await self._beleg({**meta, "quelle": "paperless"}, text)
            neu += 1
            await self._zwischenspeichern(neu)
        for schluessel in [k for k in belege if k.startswith("paperless:") and k not in gesehen]:
            belege.pop(schluessel)
        self.status["quellen"]["paperless"] = {"zustand": "ok", "treffer": len(liste), "neu_gelesen": neu,
                                               "relevant": sum(1 for k, b in belege.items()
                                                               if k.startswith("paperless:") and b.get("relevant")),
                                               "name": zugang.get("titel")}

    async def _drive(self, meldungen: list[str]) -> None:
        zugang = quellen.webdav_zugang(self.hass, self.opt.get(CONF_WEBDAV))
        if not zugang:
            self.status["quellen"]["drive"] = {"zustand": "nicht eingerichtet"}
            return
        eingetragen = [o.strip() for o in re.split(r"[,;\n]", str(self.opt.get(CONF_DRIVE_ORDNER) or ""))
                       if o.strip()]
        # Ordner zu den Themen aus peBs Ordnerstruktur (zentral), dazu die selbst eingetragenen
        zentral = await ablageorte.ordner_fuer(self.hass, DRIVE_THEMEN)
        ordner = list(dict.fromkeys([*eingetragen, *(zentral or [])]))
        automatisch = False
        if not ordner:
            gemerkt = self.daten.get("drive_gefunden") or {}
            if gemerkt.get("zeit") and gemerkt["zeit"] > (dt_util.now() - dt.timedelta(days=7)).isoformat():
                ordner = list(gemerkt.get("ordner") or [])
            else:
                try:
                    ordner = await quellen.webdav_ordner_finden(self.hass, zugang)
                except Exception as err:  # noqa: BLE001 – Suche ist ein Komfort, kein Muss
                    meldungen.append(f"Synology Drive: Ordnersuche fehlgeschlagen ({err})")
                    ordner = []
                self.daten["drive_gefunden"] = {"zeit": dt_util.now().isoformat(timespec="seconds"), "ordner": ordner}
            automatisch = True
            if not ordner:
                self.status["quellen"]["drive"] = {"zustand": "keine passenden Ordner gefunden",
                                                   "name": zugang.get("titel"), "ordnerstruktur": zentral is not None}
                return
        fehlend: list[str] = []
        try:
            dateien = await quellen.webdav_liste(self.hass, zugang, ordner, fehlend)
        except (quellen.QuellenFehler, TimeoutError, OSError) as err:
            meldungen.append(f"Synology Drive: {err}")
            self.status["quellen"]["drive"] = {"zustand": "fehler", "text": str(err)}
            return
        for o in fehlend:
            meldungen.append(f"Synology Drive: Ordner „{o}“ gibt es nicht (mehr)"
                             + (" – in den Einstellungen austragen." if o in eingetragen else "."))
        belege = self.daten["belege"]
        neu = 0
        gesehen = set()
        for d in dateien:
            schluessel = f"drive:{d['pfad']}"
            gesehen.add(schluessel)
            stand = d.get("etag") or d.get("geaendert")
            alt = belege.get(schluessel)
            if alt and alt.get("geaendert") == stand and alt.get("leser") == LESER_VERSION:
                continue
            try:
                text = await quellen.webdav_text(self.hass, zugang, d["pfad"])
            except (quellen.QuellenFehler, TimeoutError, OSError) as err:
                meldungen.append(f"Synology Drive {d['pfad']}: {err}")
                continue
            titel = d["pfad"].rsplit("/", 1)[-1]
            meta = {"id": d["pfad"], "titel": titel, "datum": _datum_aus_http(d.get("geaendert")), "geaendert": stand,
                    "quelle": "drive", "url": None}
            if not text.strip():
                belege[schluessel] = {"geaendert": stand, "leser": LESER_VERSION, "relevant": False, "beleg": None,
                                      "meta": {**meta, "hinweis": "keine Textebene (Scan ohne Texterkennung)"}}
                continue
            belege[schluessel] = await self._beleg(meta, text)
            neu += 1
            await self._zwischenspeichern(neu)
        for schluessel in [k for k in belege if k.startswith("drive:") and k not in gesehen]:
            belege.pop(schluessel)
        self.status["quellen"]["drive"] = {"zustand": "ok", "dateien": len(dateien), "neu_gelesen": neu,
                                           "name": zugang.get("titel"), "ordner": ordner, "automatisch": automatisch,
                                           "zentral": zentral or [], "ordnerstruktur": zentral is not None,
                                           "fehlend": fehlend,
                                           "relevant": sum(1 for k, b in belege.items()
                                                           if k.startswith("drive:") and b.get("relevant")),
                                           "ohne_text": sum(1 for k, b in belege.items() if k.startswith("drive:")
                                                            and (b.get("meta") or {}).get("hinweis"))}

    async def _finanzguru(self, meldungen: list[str]) -> None:
        """Neuesten Finanzguru-Export aus Synology Drive lesen (nur, wenn er neu ist oder sich geändert hat)."""
        zugang = quellen.webdav_zugang(self.hass, self.opt.get(CONF_WEBDAV))
        if not zugang:
            self.status["quellen"]["finanzguru"] = {"zustand": "nicht eingerichtet"}
            return
        gemerkt = self.daten.get("finanzguru_ordner") or {}
        ordner = list(gemerkt.get("ordner") or [])
        if not ordner or not gemerkt.get("zeit") or gemerkt["zeit"] < (dt_util.now() - dt.timedelta(days=7)).isoformat():
            try:
                ordner = await quellen.webdav_finanzguru_suchen(self.hass, zugang) or ordner
            except Exception as err:  # noqa: BLE001 – Suche ist ein Komfort, kein Muss
                meldungen.append(f"Finanzguru-Export: Suche fehlgeschlagen ({err})")
            self.daten["finanzguru_ordner"] = {"zeit": dt_util.now().isoformat(timespec="seconds"), "ordner": ordner}
        if not ordner:
            self.status["quellen"]["finanzguru"] = {"zustand": "kein Export gefunden"}
            return
        try:
            datei = finanzguru.neuester(await quellen.webdav_exporte(self.hass, zugang, ordner))
        except (quellen.QuellenFehler, TimeoutError, OSError) as err:
            meldungen.append(f"Finanzguru-Export: {err}")
            self.status["quellen"]["finanzguru"] = {"zustand": "fehler", "text": str(err)}
            return
        if not datei:
            self.daten["finanzguru_ordner"] = {}  # beim nächsten Abruf neu suchen
            self.status["quellen"]["finanzguru"] = {"zustand": "kein Export gefunden", "ordner": ordner}
            return
        stand = datei.get("etag") or datei.get("geaendert")
        alt = self.daten.get("finanzguru") or {}
        if not (alt.get("pfad") == datei["pfad"] and alt.get("geaendert") == stand
                and alt.get("leser") == FINANZGURU_VERSION):
            try:
                inhalt = await quellen.webdav_datei(self.hass, zugang, datei["pfad"])
                erg = await self.hass.async_add_executor_job(_finanzguru_lesen, inhalt, datei["pfad"])
            except (quellen.QuellenFehler, finanzguru.ExportFehler, TimeoutError, OSError) as err:
                meldungen.append(f"Finanzguru-Export: {err}")
                self.status["quellen"]["finanzguru"] = {"zustand": "fehler", "text": str(err)}
                return
            self.daten["finanzguru"] = alt = {"pfad": datei["pfad"], "geaendert": stand, "leser": FINANZGURU_VERSION,
                                              **erg}
        self.status["quellen"]["finanzguru"] = {"zustand": "ok", "datei": datei["pfad"].rsplit("/", 1)[-1],
                                                "ordner": ordner, "stand": alt.get("stand"),
                                                "buchungen": alt.get("anzahl"), "konten": len(alt.get("konten") or [])}

    async def _mails(self, meldungen: list[str]) -> None:
        zugang = quellen.imap_zugang(self.hass, self.opt.get(CONF_IMAP))
        if not zugang:
            self.status["quellen"]["mail"] = {"zustand": "nicht eingerichtet"}
            return
        bekannt = [u for u in self.daten["mail_uids"]]
        try:
            erg = await self.hass.async_add_executor_job(quellen.mails_holen, zugang, bekannt)
        except Exception as err:  # noqa: BLE001 – IMAP wirft viele Fehlerarten
            meldungen.append(f"Mails: {err}")
            self.status["quellen"]["mail"] = {"zustand": "fehler", "text": str(err)}
            return
        belege = self.daten["belege"]
        neu = 0
        for uid, m in erg["neu"].items():
            datum = (m.get("datum") or "")[:10] or None
            teile = [("text", m["betreff"], m["text"])] + [(f"a{i}", a["name"], a["text"])
                                                         for i, a in enumerate(m.get("anhaenge") or []) if a["text"]]
            for kennung, titel, text in teile:
                meta = {"id": f"{uid}:{kennung}", "titel": titel or m["betreff"], "datum": datum, "geaendert": uid,
                        "quelle": "mail", "absender": m.get("absender")}
                eintrag = await self._beleg(meta, f"{m.get('absender') or ''}\n{text}")
                if eintrag["relevant"]:
                    belege[f"mail:{uid}:{kennung}"] = eintrag
                    neu += 1
        self.daten["mail_uids"] = sorted(set(self.daten["mail_uids"]) | set(erg["neu"]),
                                         key=lambda u: int(u) if str(u).isdigit() else 0)[-3000:]
        self.status["quellen"]["mail"] = {"zustand": "ok", "treffer": len(erg["uids"]), "neu_relevant": neu,
                                          "name": zugang.get("titel"),
                                          "relevant": sum(1 for k in belege if k.startswith("mail:"))}

    async def _inventar(self, meldungen: list[str], erzwingen: bool = False) -> None:
        """Paperless-Metadaten für den Bereich Ordnung – nach Zeitplan höchstens einmal am Tag, beim Aktualisieren von
        Hand immer (``erzwingen``, ab 1.14.0)."""
        if not self.opt.get(CONF_ORDNUNG, True):
            return
        zeit = self.daten.get("inventar_zeit")
        # ab 1.12.2 gehören die Workflows dazu – eine ältere Übersicht ohne sie gleich neu holen
        if not erzwingen and zeit and "workflows" in (self.daten.get("inventar") or {}) \
                and zeit > (dt_util.now() - dt.timedelta(hours=20)).isoformat():
            return
        zugang = quellen.paperless_zugang(self.hass, self.opt.get(CONF_PAPERLESS))
        if not zugang:
            return
        try:
            self.daten["inventar"] = await quellen.paperless_inventar(self.hass, zugang)
            self.daten["inventar_zeit"] = dt_util.now().isoformat(timespec="seconds")
        except (quellen.QuellenFehler, TimeoutError, OSError) as err:
            meldungen.append(f"Paperless-Übersicht: {err}")

    async def _spot(self, meldungen: list[str]) -> None:
        if not self.opt.get(CONF_SPOT, True):
            return
        heute = dt_util.now().date()
        spot = {int(k): v for k, v in (self.daten.get("spot") or {}).items()}
        spot = markt.kuerzen(spot, heute, SPOT_TAGE)
        abgerufen = 0
        # neueste Tage zuerst: sie überschneiden sich mit den vorhandenen Stundenwerten des Netzbezugs
        for nr, (von, bis) in enumerate(list(reversed(markt.fehlende_tage(spot, heute, SPOT_TAGE)))[:16]):
            if nr:
                await asyncio.sleep(2)  # Energy-Charts begrenzt die Zahl der Abrufe
            try:
                unix, preise = await quellen.spot_holen(self.hass, von, bis)
            except (quellen.QuellenFehler, TimeoutError, OSError, ValueError) as err:
                meldungen.append(f"Börsenstrompreise: {err}")
                break
            spot.update(markt.stunden_aus_api(unix, preise))
            abgerufen += 1
        self.daten["spot"] = {str(k): v for k, v in spot.items()}
        if abgerufen:
            self.daten["spot_abruf"] = dt_util.now().isoformat(timespec="seconds")
        self.status["quellen"]["spot"] = {"zustand": "ok", "stunden": len(spot), "abrufe": abgerufen}

    # ------------------------------------------------------------------ Berechnen (Executor)

    @staticmethod
    def _berechnen(k: dict[str, Any], daten: dict[str, Any], ha: dict[str, Any], spot: dict[int, float]
                   ) -> dict[str, Any]:
        return gesamt.berechnen(k, daten, ha, spot, VERSION, dt_util.now().isoformat(timespec="seconds"))

    def _historie(self, ergebnis: dict[str, Any]) -> None:
        """Hinweise: erstmals/zuletzt gesehen; Monatsstand der wichtigsten Zahlen für den langen Verlauf."""
        jetzt = self._heute()
        hist = self.daten["hinweis_historie"]
        aktuell = set()
        for h in ergebnis["hinweise"]:
            aktuell.add(h["id"])
            e = hist.setdefault(h["id"], {"erstmals": jetzt})
            e.update({"zuletzt": jetzt, "titel": h["titel"], "schwere": h["schwere"], "erledigt": None})
            h["erstmals"] = e["erstmals"]
        for hid, e in hist.items():
            if hid not in aktuell and not e.get("erledigt"):
                e["erledigt"] = jetzt
        if len(hist) > HISTORIE_MAX:
            for hid in sorted(hist, key=lambda i: hist[i].get("zuletzt") or "")[: len(hist) - HISTORIE_MAX]:
                hist.pop(hid)
        ergebnis["hinweis_verlauf"] = sorted(({"id": i, **e} for i, e in hist.items() if e.get("erledigt")),
                                             key=lambda e: e.get("erledigt") or "", reverse=True)[:60]
        kz = ergebnis["kennzahlen"]
        self.daten["verlauf"][jetzt[:7]] = {k: kz.get(k) for k in ("strompreis_ct", "strom_kosten_jahr",
                                                                   "strom_kwh_jahr", "wasser_kosten_jahr",
                                                                   "grundsteuer_jahr", "hauskosten_monat",
                                                                   "hinweise_offen")}
        ergebnis["verlauf"] = dict(sorted(self.daten["verlauf"].items())[-60:])

    # ------------------------------------------------------------------ Eingaben (Dienste)

    async def async_liste(self, art: str, felder: dict[str, Any], loeschen: str | None) -> dict[str, Any]:
        """Handeinträge (tarife, zaehler, abrechnungen, grundsteuer) anlegen, ändern oder löschen."""
        liste = self.daten["eingaben"].setdefault(art, [])
        if loeschen:
            self.daten["eingaben"][art] = [x for x in liste if x.get("id") != loeschen]
            await self.async_aktualisieren(f"{art} gelöscht", holen=False)
            return {"geloescht": loeschen}
        eid = felder.pop("id", None) or f"h_{uuid.uuid4().hex[:8]}"
        bestehend = next((x for x in liste if x.get("id") == eid), None)
        sauber = {k: v for k, v in felder.items() if v not in (None, "")}
        if bestehend:
            bestehend.update(sauber)
        else:
            liste.append({"id": eid, **sauber})
        await self.async_aktualisieren(f"{art} gespeichert", holen=False)
        return {"id": eid}

    async def async_beantworten(self, hid: str, antwort: str, notiz: str | None,
                                verbund_von: dict[str, Any] | None = None) -> dict[str, Any]:
        antworten = self.daten["antworten"]
        vorher = verbund.status(antworten.get(hid))
        if antwort == "zuruecksetzen":
            antworten.pop(hid, None)
        else:
            alt = antworten.get(hid) or {}
            antworten[hid] = {"art": antwort if antwort != "notiz" else (alt.get("art") or "notiz"),
                              "notiz": notiz if notiz is not None else alt.get("notiz", ""),
                              "zeit": dt_util.now().isoformat(timespec="seconds")}
            if verbund_von:  # aus der Zentrale (ab 1.20.0): wer es wo erledigt hat
                antworten[hid]["verbund"] = verbund_von
        await self.async_aktualisieren(f"Antwort {antwort}", holen=False)
        nachher = verbund.status(antworten.get(hid))
        if not verbund_von and nachher != vorher:
            self.hass.async_create_task(self._verbund_melden(hid, nachher))
        return {"hinweis": hid, "antwort": antworten.get(hid)}

    # ------------------------------------------------------------------ peBs-Verbund (ab 1.20.0)

    def verbund_eintraege(self) -> dict[str, Any]:
        return {"ok": True, "name": verbund.QUELLE_NAME, "karte": verbund.KARTE,
                "eintraege": verbund.eintraege(self.ergebnis or {})}

    async def async_verbund_status(self, hid: str, status: str, von: str, von_name: str | None) -> dict[str, Any]:
        """Stand aus der Zentrale: in einer anderen Integration erledigt, ignoriert oder wieder geöffnet."""
        a = self.daten["antworten"].get(hid) or {}
        if not a and not any(h.get("id") == hid for h in (self.ergebnis or {}).get("hinweise") or []):
            return {"ok": False, "fehler": "Hinweis nicht gefunden"}
        if verbund.status(a) == status or status == "spaeter":
            return {"ok": True, "unveraendert": True}
        name = von_name or von
        if status == "offen":
            if not a.get("verbund"):  # nur zurücknehmen, was die Zentrale gesetzt hat
                return {"ok": True, "unveraendert": True}
            await self.async_beantworten(hid, "zuruecksetzen", None, verbund_von={"von": von})
            return {"ok": True}
        await self.async_beantworten(
            hid, "erledigt" if status == "erledigt" else "ignorieren",
            f"In {name} {'erledigt' if status == 'erledigt' else 'ignoriert'}",
            verbund_von={"von": von, "von_name": name, "status": status,
                         "zeit": dt_util.now().isoformat(timespec="seconds")})
        return {"ok": True}

    async def _verbund_melden(self, hid: str, status: str) -> None:
        """Eigene Antwort an die Zentrale (peBs Assistent ab 1.69.0) – dort schließen Fragen und Aufgaben dazu."""
        if not self.hass.services.has_service(VERBUND_ZENTRALE, "verbund_status"):
            return
        e = next((x for x in verbund.eintraege(self.ergebnis or {}) if x["id"] == hid), None)
        if not e:
            return
        try:
            await self.hass.services.async_call(VERBUND_ZENTRALE, "verbund_status", {
                "herkunft": DOMAIN, "id": hid, "status": status, "titel": e["titel"], "schluessel": e["schluessel"],
                "bezuege": e["bezuege"]}, blocking=True)
        except Exception as err:  # noqa: BLE001 – die Zentrale ist Zusatz
            _LOGGER.debug("Zentrale nicht erreicht: %s", err)

    async def async_checkliste(self, punkt: str, status: str, notiz: str | None) -> dict[str, Any]:
        liste = self.daten["eingaben"].setdefault("checkliste", {})
        if status == "zuruecksetzen":
            liste.pop(punkt, None)
        else:
            liste[punkt] = {"status": status, "notiz": notiz or (liste.get(punkt) or {}).get("notiz"),
                            "zeit": dt_util.now().isoformat(timespec="seconds")}
        await self.async_aktualisieren("Checkliste", holen=False)
        return {"punkt": punkt, "eintrag": liste.get(punkt)}

    async def async_zusammenfuehren(self, art: str, von: list[str], nach: str, probelauf: bool = False
                                    ) -> dict[str, Any]:
        """Paperless-Ordnung: fast gleiche Einträge zusammenführen (ab 1.12.0) – schreibt in Paperless, nur auf Wunsch.

        Danach wird die Paperless-Übersicht sofort neu geholt, damit der Befund aus der Karte verschwindet."""
        zugang = quellen.paperless_zugang(self.hass, self.opt.get(CONF_PAPERLESS))
        if not zugang:
            raise quellen.QuellenFehler("Kein Paperless-Zugang – in den Optionen die Paperless-ngx-Integration wählen.")
        if self._zusammen_sperre.locked():
            raise quellen.QuellenFehler("Gerade läuft schon ein Zusammenführen – gleich noch einmal versuchen.")
        async with self._zusammen_sperre:
            aus = await quellen.paperless_zusammenfuehren(self.hass, zugang, art, von, nach, probelauf)
        ergebnisse, gesamt = aus["ergebnisse"], aus.get("gesamt") or {}
        # ab 1.12.3: geändert, sobald Paperless irgendetwas übernommen hat – auch wenn danach ein Schritt abbrach
        geaendert = not probelauf and bool(gesamt.get("ausgefuehrt"))
        if geaendert:
            try:
                inventar = await quellen.paperless_inventar(self.hass, zugang)
                self.daten["inventar"] = inventar
                self.daten["inventar_zeit"] = dt_util.now().isoformat(timespec="seconds")
                # Befunde sofort neu, damit die Karte gleich stimmt (ab 1.12.1); die ganze Auswertung dauert und wartet
                # auf einen laufenden Abruf – sie läuft deshalb im Hintergrund nach.
                await self._ordnung_neu()
            except (quellen.QuellenFehler, TimeoutError, OSError) as err:
                _LOGGER.warning("Paperless-Übersicht nach dem Zusammenführen nicht neu geholt: %s", err)
            self.entry.async_create_background_task(
                self.hass, self.async_aktualisieren(f"Paperless: {art} zusammengeführt", holen=False),
                f"{DOMAIN}_zusammenfuehren")
        ok = all(not e.get("fehler") and (probelauf or e.get("geloescht")) for e in ergebnisse)
        # Meldung: Gründe, die schon vorher feststanden (unbekannt, Posteingang …), dann das Gesamtergebnis
        vorab = [f"„{e['von']}“: {e['fehler']}" for e in ergebnisse if e.get("fehler") and "von_id" not in e]
        meldung = " ".join([*vorab, gesamt.get("text") or ""]).strip() or ordnung.zusammenfassung(art, ergebnisse,
                                                                                                   probelauf)
        return {"ok": ok, "art": art, "probelauf": probelauf, "ergebnisse": ergebnisse, "meldung": meldung,
                "schritte": gesamt.get("schritte") or [], "erledigt": gesamt.get("erledigt") or [],
                "warnungen": gesamt.get("warnungen") or []}

    # ------------------------------------------------------------------ Paperless-Ordnung (ab 1.15.0)

    async def _ordnung_neu(self) -> None:
        """Befunde der Paperless-Ordnung sofort aus der vorhandenen Übersicht neu berechnen (die ganze Auswertung
        dauert und wartet auf einen laufenden Abruf – sie läuft danach im Hintergrund nach)."""
        if not self.ergebnis or not self.daten.get("inventar"):
            return
        o = await self.hass.async_add_executor_job(
            ordnung.analysieren, self.daten["inventar"], self._heute(), copy.deepcopy(self.daten["ordnung_behalten"]),
            copy.deepcopy(self.daten["ordnung_ausnahmen"]))
        o.update(stand=self.daten.get("inventar_zeit"), geloescht=copy.deepcopy(self.daten["ordnung_geloescht"]))
        self.ergebnis["ordnung"] = o
        async_dispatcher_send(self.hass, SIGNAL_NEU)

    def _nachrechnen(self, grund: str) -> None:
        self.entry.async_create_background_task(self.hass, self.async_aktualisieren(grund, holen=False),
                                                f"{DOMAIN}_ordnung")

    async def async_ordnung_pruefen(self, grund: str = "Nochmals prüfen") -> dict[str, Any]:
        """„Nochmals prüfen“: die Paperless-Übersicht sofort neu lesen und die Befunde neu berechnen – schneller als
        „Aktualisieren“ (keine Dokumente, Mails, Preise)."""
        zugang = quellen.paperless_zugang(self.hass, self.opt.get(CONF_PAPERLESS))
        if not zugang:
            raise quellen.QuellenFehler("Kein Paperless-Zugang – in den Optionen die Paperless-ngx-Integration wählen.")
        async with self._pruef_sperre:
            inventar = await quellen.paperless_inventar(self.hass, zugang)
            self.daten["inventar"] = inventar
            self.daten["inventar_zeit"] = dt_util.now().isoformat(timespec="seconds")
            await self._ordnung_neu()
        self._nachrechnen(grund)
        o = (self.ergebnis or {}).get("ordnung") or {}
        befunde = {b["id"]: b["anzahl"] for b in o.get("befunde") or []}
        return {"ok": True, "stand": self.daten["inventar_zeit"], "befunde": befunde,
                "text": "Paperless neu geprüft: " + (", ".join(f"{b['titel']} {b['anzahl']}"
                                                              for b in o.get("befunde") or []) or "alles ordentlich")}

    def _paperless_geaendert(self, _ereignis: Any = None) -> None:
        """Ereignis von peBs Assistent: kurz sammeln (mehrere Teilaufträge), dann neu prüfen."""
        if self._nach_aenderung_timer:
            self._nach_aenderung_timer()
        self._nach_aenderung_timer = async_call_later(self.hass, NACH_AENDERUNG_S, self._nach_aenderung)

    async def _nach_aenderung(self, _jetzt: Any = None) -> None:
        self._nach_aenderung_timer = None
        try:
            await self.async_ordnung_pruefen("Paperless geändert (peBs Assistent)")
        except (quellen.QuellenFehler, TimeoutError, OSError) as err:
            _LOGGER.warning("Paperless-Übersicht nach dem Aufräumen nicht neu geholt: %s", err)

    async def async_unbenutzt(self, aktion: str, art: str = "", nr: int | None = None, name: str = "",
                              alle: bool = False) -> dict[str, Any]:
        """Unbenutzte Tags und Dokumenttypen: pruefen, loeschen (einzeln oder alle), behalten, nicht_behalten,
        wiederherstellen."""
        jetzt = dt_util.now().isoformat(timespec="seconds")
        if aktion in ("behalten", "nicht_behalten"):
            liste = [b for b in self.daten["ordnung_behalten"] if (b.get("art"), b.get("id")) != (art, nr)]
            if aktion == "behalten":
                liste.append({"art": art, "id": nr, "name": name, "zeit": jetzt})
            self.daten["ordnung_behalten"] = liste
            await self._ordnung_neu()
            self._nachrechnen(f"Paperless-Ordnung: {aktion}")
            return {"ok": True, "text": f"„{name or nr}“ " + ("bleibt – zählt nicht mehr als unbenutzt."
                                                               if aktion == "behalten" else "zählt wieder mit.")}
        zugang = quellen.paperless_zugang(self.hass, self.opt.get(CONF_PAPERLESS))
        if not zugang:
            raise quellen.QuellenFehler("Kein Paperless-Zugang – in den Optionen die Paperless-ngx-Integration wählen.")
        if aktion == "wiederherstellen":
            alt = next((g for g in self.daten["ordnung_geloescht"] if (g.get("art"), g.get("id")) == (art, nr)), None)
            if alt is None:
                raise quellen.QuellenFehler("Dazu gibt es keine Sicherung (mehr).")
            erg = await quellen.paperless_unbenutzt(self.hass, zugang, "wiederherstellen", art=art,
                                                    sicherung=alt.get("sicherung") or {"name": alt.get("name")})
            self.daten["ordnung_geloescht"] = [g for g in self.daten["ordnung_geloescht"] if g is not alt]
            await self.async_ordnung_pruefen("Paperless-Ordnung: wiederhergestellt")
            return erg
        if alle:
            befund = next((b for b in ((self.ergebnis or {}).get("ordnung") or {}).get("befunde") or []
                           if b.get("id") == "ordnung_leer"), None)
            eintraege = list((befund or {}).get("eintraege") or [])
        else:
            eintraege = [{"art": art, "id": nr, "name": name}]
        if not eintraege:
            return {"ok": False, "text": "Keine unbenutzten Tags oder Typen."}
        erg = await quellen.paperless_unbenutzt(self.hass, zugang, "pruefen" if aktion == "pruefen" else "loeschen",
                                                eintraege=eintraege)
        weg = [x for x in erg.get("ergebnisse") or [] if x.get("geloescht")]
        if weg:
            self.daten["ordnung_geloescht"] = ([{**x, "zeit": jetzt} for x in weg]
                                               + self.daten["ordnung_geloescht"])[:ORDNUNG_GELOESCHT_MAX]
            _LOGGER.info("Paperless: unbenutzt gelöscht: %s", ", ".join(str(x.get("name")) for x in weg))
            await self.async_ordnung_pruefen("Paperless-Ordnung: unbenutzte gelöscht")
        return erg

    async def async_ausnahme(self, aktion: str, befund: str, dokumente: list[int]) -> dict[str, Any]:
        """„So lassen“: Dokumente aus einem Befund nehmen (ausnehmen) oder wieder mitzählen (einbeziehen)."""
        if not re.fullmatch(r"ordnung_[a-z_]{2,30}", befund or ""):
            raise quellen.QuellenFehler("Unbekannter Befund.")
        alt = set(self.daten["ordnung_ausnahmen"].get(befund) or [])
        neu = alt | set(dokumente) if aktion == "ausnehmen" else (alt - set(dokumente) if dokumente else set())
        if neu:
            self.daten["ordnung_ausnahmen"][befund] = sorted(neu)[:ORDNUNG_AUSNAHMEN_MAX]
        else:
            self.daten["ordnung_ausnahmen"].pop(befund, None)
        await self._ordnung_neu()
        self._nachrechnen(f"Paperless-Ordnung: {aktion}")
        n = len(neu) if aktion == "ausnehmen" else len(alt - neu)
        return {"ok": True, "anzahl": n,
                "text": (f"{n} Dokument{'' if n == 1 else 'e'} bleib{'t' if n == 1 else 'en'} so – "
                         f"zähl{'t' if n == 1 else 'en'} nicht mehr mit." if aktion == "ausnehmen"
                         else f"{n} Dokument{'' if n == 1 else 'e'} zähl{'t' if n == 1 else 'en'} wieder mit.")}

    async def async_probelauf(self, text: str, titel: str) -> dict[str, Any]:
        beleg = await self.hass.async_add_executor_job(
            auslesen.beleg_lesen, {"id": "probe", "titel": titel, "datum": self._heute(), "text": text})
        return {"beleg": beleg, "relevant": auslesen.relevant(beleg)}


def _finanzguru_lesen(inhalt: bytes, pfad: str) -> dict[str, Any]:
    """Export lesen und auswerten (im Executor). Gespeichert wird nur die Auswertung, keine einzelnen Buchungen."""
    buchungen = finanzguru.lesen(inhalt)["buchungen"]
    erg = finanzguru.fuer_strom_wasser(buchungen, finanzguru.stand(buchungen, pfad))
    for k in erg["konten"]:
        k.pop("kontostand", None)
    return erg


def _leer() -> dict[str, Any]:
    return copy.deepcopy(LEER)


def _datum_aus_http(wert: str | None) -> str | None:
    if not wert:
        return None
    try:
        from email.utils import parsedate_to_datetime  # noqa: PLC0415

        return parsedate_to_datetime(wert).date().isoformat()
    except (TypeError, ValueError):
        return None
