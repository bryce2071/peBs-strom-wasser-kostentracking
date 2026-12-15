"""Datenquellen in Home Assistant: Paperless-ngx, Synology Drive (WebDAV), Mails (IMAP) und Börsenstrompreise.

Es werden keine eigenen Zugangsdaten gespeichert – die Integration nutzt die Zugänge der vorhandenen Integrationen
Paperless-ngx, WebDAV und IMAP. Alles wird nur gelesen (Mails mit BODY.PEEK und ``readonly``, nichts wird verschoben
oder als gelesen markiert). Einzige Ausnahme: ``paperless_zusammenfuehren`` (ab 1.12.0) schreibt in Paperless – nur auf
ausdrücklichen Wunsch (Knopf „Zusammenführen“ in der Paperless-Ordnung oder Dienstaufruf).
"""

from __future__ import annotations

import asyncio
import datetime as dt
import email
import html as html_mod
import logging
import re
import xml.etree.ElementTree as ET
from email.header import decode_header, make_header
from email.utils import parsedate_to_datetime
from io import BytesIO
from typing import Any
from urllib.parse import quote, unquote, urlsplit

from homeassistant.config_entries import ConfigEntryState
from homeassistant.core import HomeAssistant
from homeassistant.helpers.aiohttp_client import async_get_clientsession

from . import finanzguru, ordnung
from .const import (
    DRIVE_ENDUNGEN,
    DRIVE_MAX_DATEIEN,
    DRIVE_MAX_GROESSE,
    DRIVE_TIEFE,
    IMAP_DOMAIN,
    IMAP_MAX_ANHANG,
    IMAP_MAX_NEU,
    IMAP_SUCHEN_GMAIL,
    KEIN,
    PAPERLESS_DOMAIN,
    PAPERLESS_MAX,
    PAPERLESS_SEITE,
    SPOT_URL,
    SPOT_ZONE,
    WEBDAV_DOMAIN,
    ZEITLIMIT_S,
)

_LOGGER = logging.getLogger(__name__)


class QuellenFehler(Exception):
    """Eine Quelle ist nicht erreichbar oder liefert Unerwartetes."""


def _eintrag(hass: HomeAssistant, domain: str, wahl: str | None):
    """Gewählter Eintrag einer Integration, sonst der erste geladene."""
    if wahl == KEIN:
        return None
    eintraege = [e for e in hass.config_entries.async_entries(domain) if not getattr(e, "disabled_by", None)]
    if wahl:
        return next((e for e in eintraege if e.entry_id == wahl), None)
    eintraege.sort(key=lambda e: getattr(e, "state", None) is not ConfigEntryState.LOADED)
    return eintraege[0] if eintraege else None


# ---------------------------------------------------------------- Paperless-ngx

def paperless_zugang(hass: HomeAssistant, wahl: str | None) -> dict[str, Any] | None:
    e = _eintrag(hass, PAPERLESS_DOMAIN, wahl)
    if not e:
        return None
    d = dict(e.data or {})
    url = str(d.get("url") or "").strip().rstrip("/")
    token = str(d.get("api_key") or d.get("token") or "").strip()
    if not url or not token:
        return None
    return {"url": url, "token": token, "ssl": bool(d.get("verify_ssl", True)), "titel": e.title}


async def _json(session: Any, url: str, kopf: dict[str, str], params: dict[str, Any] | None = None) -> Any:
    async with asyncio.timeout(ZEITLIMIT_S):
        async with session.get(url, headers=kopf, params=params) as antwort:
            if antwort.status in (401, 403):
                raise QuellenFehler(f"Paperless lehnt den Zugang ab ({antwort.status}) – Token prüfen.")
            if antwort.status >= 400:
                raise QuellenFehler(f"Paperless antwortet mit Fehler {antwort.status} ({url}).")
            return await antwort.json(content_type=None)


def _kopf(zugang: dict[str, Any]) -> dict[str, str]:
    return {"Authorization": f"Token {zugang['token']}", "Accept": "application/json"}


async def _alle(session: Any, zugang: dict[str, Any], pfad: str, params: dict[str, Any] | None = None,
                grenze: int = 5000) -> list[dict[str, Any]]:
    aus: list[dict[str, Any]] = []
    url: str | None = f"{zugang['url']}/api/{pfad}/"
    p: dict[str, Any] | None = {"page_size": PAPERLESS_SEITE, **(params or {})}
    while url and len(aus) < grenze:
        daten = await _json(session, url, _kopf(zugang), p)
        aus += list((daten or {}).get("results") or [])
        url = (daten or {}).get("next")
        p = None  # „next“ enthält schon alle Parameter
    return aus


# Titel, Korrespondent oder Dokumenttyp, die zu Strom, Wasser, Abgaben oder Vorsorge passen (ergänzt die Suche)
META_MUSTER = re.compile(
    r"strom|wasser|einspeis|grundsteuer|abfall|m[üu]ll|erdgas|\bgas\b|z[äa]hler|abschlag|gemeindewerke|stadtwerke|"
    r"\bgws\b|gw-|enercity|gr[üu]nwelt|gr[üu]{2,}n|m[üu]nch energie|badenova|extrastrom|tibber|ostrom|vattenfall|"
    r"\bpv\b|photovoltaik|w[äa]rmepumpe|14a|kfw|testament|erbvertrag|vorsorge|patientenverf|betreuungsverf|"
    r"sorgerecht|organspende|erbschein|nachlass|\berbe\b|finanzguru",
    re.IGNORECASE)
_FELDER = "id,title,created,modified,correspondent,document_type"


async def paperless_liste(hass: HomeAssistant, zugang: dict[str, Any], suche: str) -> list[dict[str, Any]]:
    """Kandidaten (ohne Inhalt): Treffer der Volltextsuche plus passende Titel, Korrespondenten oder Typen."""
    session = async_get_clientsession(hass, verify_ssl=zugang["ssl"])
    namen: dict[str, dict[int, str]] = {}
    for art in ("correspondents", "document_types"):
        daten = await _json(session, f"{zugang['url']}/api/{art}/", _kopf(zugang), {"page_size": 1000})
        namen[art] = {int(x["id"]): str(x.get("name") or "") for x in (daten or {}).get("results") or []}

    def eintrag(x: dict[str, Any]) -> dict[str, Any]:
        return {
            "id": int(x["id"]), "titel": str(x.get("title") or ""), "datum": str(x.get("created") or "")[:10],
            "geaendert": str(x.get("modified") or ""),
            "korrespondent": namen["correspondents"].get(x.get("correspondent") or -1),
            "typ": namen["document_types"].get(x.get("document_type") or -1),
            "url": f"{zugang['url']}/documents/{x['id']}/details",
        }

    gefunden: dict[int, dict[str, Any]] = {}
    if suche.strip():
        try:
            for x in await _alle(session, zugang, "documents", {"query": suche, "fields": _FELDER}, PAPERLESS_MAX * 2):
                d = eintrag(x)
                gefunden[d["id"]] = d
        except QuellenFehler as err:
            if "Zugang" in str(err):
                raise
            _LOGGER.warning("Paperless-Suche fehlgeschlagen (%s) – es zählen nur Titel/Korrespondent/Typ", err)
    for x in await _alle(session, zugang, "documents", {"ordering": "-modified", "fields": _FELDER},
                         PAPERLESS_MAX * 4):
        d = eintrag(x)
        if d["id"] not in gefunden and META_MUSTER.search(" ".join(str(d.get(k) or "") for k in
                                                                   ("titel", "korrespondent", "typ"))):
            gefunden[d["id"]] = d
    return sorted(gefunden.values(), key=lambda d: d["geaendert"], reverse=True)[:PAPERLESS_MAX]


async def paperless_inhalt(hass: HomeAssistant, zugang: dict[str, Any], dok_id: int) -> str:
    session = async_get_clientsession(hass, verify_ssl=zugang["ssl"])
    daten = await _json(session, f"{zugang['url']}/api/documents/{dok_id}/", _kopf(zugang))
    return str((daten or {}).get("content") or "")


async def paperless_inventar(hass: HomeAssistant, zugang: dict[str, Any]) -> dict[str, Any]:
    """Nur Metadaten aller Dokumente, dazu Tags, Typen, Korrespondenten, Felder, Speicherpfade, Ansichten und (ab
    1.12.2, nur gelesen) die Workflows."""
    session = async_get_clientsession(hass, verify_ssl=zugang["ssl"])
    felder = "id,title,created,added,correspondent,document_type,tags,original_file_name"
    docs = await _alle(session, zugang, "documents", {"fields": felder, "ordering": "-added"}, 20000)

    async def liste(pfad: str, schluessel: tuple[str, ...]) -> list[dict[str, Any]]:
        try:
            roh = await _alle(session, zugang, pfad, None, 5000)
        except QuellenFehler as err:
            if "Zugang" in str(err):
                raise
            return []
        return [{k: x.get(k) for k in schluessel} for x in roh]

    async def workflows() -> list[dict[str, Any]] | None:
        """Für die Vorschläge. Ohne Recht darauf oder bei einem Fehler: None – dann bleibt der Vorschlag stehen."""
        try:
            return ordnung.workflows_kurz(await _alle(session, zugang, "workflows", None, 500))
        except Exception as err:  # noqa: BLE001 – Workflows sind ein Zusatz, die Übersicht soll trotzdem kommen
            _LOGGER.debug("Paperless-Workflows nicht lesbar: %s", err)
            return None

    return {
        "url": zugang["url"],
        "dokumente": [{k: x.get(k) for k in felder.split(",")} for x in docs],
        "tags": await liste("tags", ("id", "name", "is_inbox_tag", "document_count")),
        "typen": await liste("document_types", ("id", "name", "document_count")),
        "korrespondenten": await liste("correspondents", ("id", "name", "document_count")),
        "felder": await liste("custom_fields", ("id", "name", "data_type")),
        "speicherpfade": await liste("storage_paths", ("id", "name", "document_count")),
        "ansichten": await liste("saved_views", ("id", "name")),
        "workflows": await workflows(),
    }


def paperless_anfrage(hass: HomeAssistant, zugang: dict[str, Any]) -> Any:
    """Anfragen für ``aufraeumen.zusammenfuehren`` (lesen und – nur dort – ändern):
    ``anfrage(methode, pfad, params=None, daten=None)`` → ``(status, antwort)``, Pfad relativ zu /api/."""
    import json as json_mod  # noqa: PLC0415

    import aiohttp  # noqa: PLC0415

    from .aufraeumen import PaperlessFehler  # noqa: PLC0415

    session = async_get_clientsession(hass, verify_ssl=zugang["ssl"])

    async def anfrage(methode: str, pfad: str, params: dict[str, Any] | None = None, daten: Any = None
                      ) -> tuple[int, Any]:
        url = f"{zugang['url']}/api/{pfad.lstrip('/')}"
        werte = {k: str(v) for k, v in (params or {}).items() if v is not None}
        try:
            async with asyncio.timeout(ZEITLIMIT_S):
                async with session.request(methode, url, headers=_kopf(zugang), params=werte or None,
                                           json=daten) as antwort:
                    text = await antwort.text()
                    try:
                        inhalt = json_mod.loads(text) if text else None
                    except ValueError:
                        inhalt = re.sub(r"\s+", " ", text[:300]).strip()
                    return antwort.status, inhalt
        except (aiohttp.ClientError, TimeoutError, OSError) as err:
            raise PaperlessFehler(f"Paperless ist nicht erreichbar ({err.__class__.__name__}).") from err

    return anfrage


async def paperless_zusammenfuehren(hass: HomeAssistant, zugang: dict[str, Any], art: str, von: list[str],
                                    nach: str, probelauf: bool = False) -> dict[str, Any]:
    """Fast gleiche Einträge zusammenführen – die einzige Stelle, an der die Integration in Paperless schreibt, nur auf
    ausdrücklichen Wunsch. Ab 1.12.3 über ``aufraeumen.zusammenfuehren``: Unter-Tags umhängen, auf Paperless warten,
    Zuweisungsregel, Ansichten, Mailregeln und Workflows mitnehmen, erst dann löschen.

    Ergebnis: ``ergebnisse`` (eines je Wert in ``von`` wie bis 1.12.1, Fehler unter „fehler“) und ``gesamt`` (das
    Ergebnis von ``aufraeumen.zusammenfuehren`` mit Schritten, Erledigtem und Warnungen).
    """
    from . import aufraeumen  # noqa: PLC0415

    pfad = ordnung.ARTEN[art][0]
    anfrage = paperless_anfrage(hass, zugang)
    try:
        objekte = await aufraeumen.alle(anfrage, f"{pfad}/")
    except aufraeumen.PaperlessFehler as err:
        raise QuellenFehler(str(err)) from err
    try:
        ziel = ordnung.objekt_finden(objekte, nach)
    except ordnung.OrdnungsFehler as err:
        raise QuellenFehler(str(err)) from err
    gefunden: dict[str, dict[str, Any]] = {}
    vorab: dict[str, str] = {}  # Werte, die schon vor Paperless scheitern (unbekannt, Posteingang, Ziel selbst)
    for wert in von:
        try:
            quelle = ordnung.objekt_finden(objekte, wert)
            ordnung.zusammenfuehren_pruefen(art, quelle, ziel)
            gefunden[str(wert)] = quelle
        except ordnung.OrdnungsFehler as err:
            vorab[str(wert)] = str(err)
    gesamt: dict[str, Any] = {}
    if gefunden:
        gesamt = await aufraeumen.zusammenfuehren(anfrage, pfad, int(ziel["id"]),
                                                  [int(q["id"]) for q in gefunden.values()], vorschau=probelauf)
    anzahl = {int(d["id"]): d.get("anzahl") for d in gesamt.get("doppel") or []}
    geloescht = set(gesamt.get("geloescht") or [])
    ergebnisse: list[dict[str, Any]] = []
    for wert in von:
        erg: dict[str, Any] = {"art": art, "von": str(wert), "nach": ziel["name"], "nach_id": ziel["id"]}
        if str(wert) in vorab:
            erg["fehler"] = vorab[str(wert)]
        else:
            quelle = gefunden[str(wert)]
            erg.update({"von": quelle["name"], "von_id": quelle["id"], "geloescht": quelle["name"] in geloescht,
                        "dokumente": anzahl.get(int(quelle["id"]), 0)})
            if not gesamt.get("ok"):
                erg["fehler"] = gesamt.get("fehler") or "Nicht zusammengeführt."
        ergebnisse.append(erg)
    if gesamt.get("fehler"):
        _LOGGER.warning("Paperless: %s nicht in „%s“ zusammengeführt: %s", art, ziel["name"], gesamt["text"])
    elif gesamt and not probelauf:
        _LOGGER.info("Paperless: %s", gesamt.get("text"))
    for wert, grund in vorab.items():
        _LOGGER.warning("Paperless: „%s“ nicht in „%s“ zusammengeführt: %s", wert, ziel["name"], grund)
    return {"ergebnisse": ergebnisse, "gesamt": gesamt}


async def paperless_unbenutzt(hass: HomeAssistant, zugang: dict[str, Any], aktion: str, *,
                              eintraege: list[dict[str, Any]] | None = None, art: str = "",
                              sicherung: dict[str, Any] | None = None) -> dict[str, Any]:
    """Unbenutzte Tags und Dokumenttypen (ab 1.15.0): pruefen, loeschen (frisch geprüft, mit Sicherung) oder aus der
    Sicherung wiederherstellen – nur auf Knopfdruck in der Karte Paperless-Ordnung."""
    from . import aufraeumen  # noqa: PLC0415

    anfrage = paperless_anfrage(hass, zugang)
    try:
        if aktion == "wiederherstellen":
            return await aufraeumen.wiederherstellen(anfrage, art, sicherung or {})
        return await aufraeumen.unbenutzt_loeschen(anfrage, eintraege or [], vorschau=aktion == "pruefen")
    except aufraeumen.PaperlessFehler as err:
        raise QuellenFehler(str(err)) from err


# ---------------------------------------------------------------- Synology Drive über WebDAV

def webdav_zugang(hass: HomeAssistant, wahl: str | None) -> dict[str, Any] | None:
    if wahl == KEIN:
        return None
    e = _eintrag(hass, WEBDAV_DOMAIN, wahl)
    if not e:
        return None
    d = dict(e.data or {})
    url = str(d.get("url") or "").strip().rstrip("/")
    if not url:
        return None
    return {"url": url, "user": d.get("username") or "", "pw": d.get("password") or "",
            "ssl": bool(d.get("verify_ssl", True)), "titel": e.title}


_DAV = "{DAV:}"


def _propfind_lesen(xml_text: str) -> list[dict[str, Any]]:
    aus = []
    try:
        wurzel = ET.fromstring(xml_text)
    except ET.ParseError as err:
        raise QuellenFehler(f"WebDAV-Antwort nicht lesbar: {err}") from err
    for r in wurzel.findall(f"{_DAV}response"):
        href = unquote(r.findtext(f"{_DAV}href") or "")
        prop = r.find(f"{_DAV}propstat/{_DAV}prop")
        if prop is None:
            continue
        ordner = prop.find(f"{_DAV}resourcetype/{_DAV}collection") is not None
        aus.append({"pfad": urlsplit(href).path if "://" in href else href, "ordner": ordner,
                    "etag": (prop.findtext(f"{_DAV}getetag") or "").strip('"'),
                    "geaendert": prop.findtext(f"{_DAV}getlastmodified") or "",
                    "groesse": int(prop.findtext(f"{_DAV}getcontentlength") or 0)})
    return aus


async def webdav_liste(hass: HomeAssistant, zugang: dict[str, Any], ordner: list[str],
                       fehlend: list[str] | None = None) -> list[dict[str, Any]]:
    """PDF-/Textdateien unter den Ordnern (bis DRIVE_TIEFE Ebenen). Ordner, die es nicht (mehr) gibt, kommen nach
    ``fehlend`` – ein Fehler ist es erst, wenn keiner der Ordner da ist."""
    import aiohttp  # noqa: PLC0415

    session = async_get_clientsession(hass, verify_ssl=zugang["ssl"])
    auth = aiohttp.BasicAuth(zugang["user"], zugang["pw"])
    basis = urlsplit(zugang["url"])
    wurzel_pfad = basis.path.rstrip("/")
    dateien: list[dict[str, Any]] = []
    gesehen: set[str] = set()
    weg: list[str] = []
    offen = [(("/" + o.strip().strip("/")) if o.strip() else "", 0) for o in ordner]
    koerper = ('<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getetag/>'
               '<d:getlastmodified/><d:getcontentlength/></d:prop></d:propfind>')
    while offen and len(dateien) < DRIVE_MAX_DATEIEN:
        pfad, tiefe = offen.pop(0)
        voll = pfad if pfad.startswith(wurzel_pfad) and wurzel_pfad else wurzel_pfad + pfad
        if voll in gesehen:
            continue
        gesehen.add(voll)
        url = f"{basis.scheme}://{basis.netloc}{quote(voll + '/')}"
        async with asyncio.timeout(ZEITLIMIT_S):
            async with session.request("PROPFIND", url, auth=auth, data=koerper,
                                       headers={"Depth": "1", "Content-Type": "application/xml"}) as antwort:
                if antwort.status in (401, 403):
                    raise QuellenFehler("WebDAV lehnt den Zugang ab – Benutzer/Passwort der WebDAV-Integration prüfen.")
                if antwort.status == 404:
                    if tiefe == 0:
                        weg.append(pfad)
                    continue
                if antwort.status >= 400:
                    raise QuellenFehler(f"WebDAV antwortet mit Fehler {antwort.status} für „{pfad}“.")
                text = await antwort.text()
        for e in _propfind_lesen(text):
            if e["pfad"].rstrip("/") == voll.rstrip("/"):
                continue
            name = e["pfad"].rstrip("/").rsplit("/", 1)[-1]
            if name.startswith(("#", ".", "@")):
                continue
            if e["ordner"]:
                if tiefe + 1 < DRIVE_TIEFE:
                    offen.append((e["pfad"].rstrip("/"), tiefe + 1))
            elif e["pfad"].lower().endswith(DRIVE_ENDUNGEN) and 0 < e["groesse"] <= DRIVE_MAX_GROESSE:
                dateien.append(e)
    if fehlend is not None:
        fehlend.extend(weg)
    if weg and len(weg) >= len([o for o in ordner if o.strip()]):
        raise QuellenFehler(f"Ordner „{weg[0]}“ gibt es auf dem WebDAV-Server nicht."
                            + (f" (auch {len(weg) - 1} weitere nicht)" if len(weg) > 1 else ""))
    return dateien


# Ordnernamen, unter denen Energie-, Haus- und Vorsorgeunterlagen typischerweise liegen
ORDNER_MUSTER = re.compile(r"strom|wasser|energie|nebenkosten|grundsteuer|verm[öo]gen|vorsorge|testament|erb|notar|"
                           r"abgaben|versorger", re.IGNORECASE)
ABSTIEG_MUSTER = re.compile(r"haus|wohnung|gemeinsam|dokumente|unterlagen|drive|privat|familie", re.IGNORECASE)
ORDNER_START = ("/home/Drive", "/home", "")


async def webdav_ordner_finden(hass: HomeAssistant, zugang: dict[str, Any], max_abfragen: int = 120) -> list[str]:
    """Ordner mit passenden Namen suchen (alle Startpunkte, bis zu vier Ebenen über „Haus“-ähnliche Ordner)."""
    import aiohttp  # noqa: PLC0415

    session = async_get_clientsession(hass, verify_ssl=zugang["ssl"])
    auth = aiohttp.BasicAuth(zugang["user"], zugang["pw"])
    basis = urlsplit(zugang["url"])
    wurzel = basis.path.rstrip("/")
    koerper = '<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/></d:prop></d:propfind>'
    gefunden: list[str] = []
    gesehen: set[str] = set()
    abfragen = 0
    for start in ORDNER_START:
        offen = [(wurzel + start, 0)]
        while offen and abfragen < max_abfragen:
            pfad, tiefe = offen.pop(0)
            if pfad in gesehen:
                continue
            gesehen.add(pfad)
            abfragen += 1
            url = f"{basis.scheme}://{basis.netloc}{quote(pfad + '/')}"
            try:
                async with asyncio.timeout(ZEITLIMIT_S):
                    async with session.request("PROPFIND", url, auth=auth, data=koerper,
                                               headers={"Depth": "1", "Content-Type": "application/xml"}) as antwort:
                        if antwort.status >= 400:
                            continue
                        text = await antwort.text()
            except (TimeoutError, aiohttp.ClientError):
                continue
            for e in _propfind_lesen(text):
                kind = e["pfad"].rstrip("/")
                if not e["ordner"] or kind == pfad.rstrip("/") or kind in gesehen:
                    continue
                name = kind.rsplit("/", 1)[-1]
                if name.startswith(("#", ".", "@")):
                    continue
                if ORDNER_MUSTER.search(name):
                    if not any(kind.startswith(g + "/") or kind == g for g in gefunden):
                        gefunden.append(kind[len(wurzel):] if wurzel and kind.startswith(wurzel) else kind)
                elif tiefe + 1 < 2 or (tiefe + 1 < 4 and ABSTIEG_MUSTER.search(name)):
                    offen.append((kind, tiefe + 1))
    return gefunden[:12]


async def webdav_datei(hass: HomeAssistant, zugang: dict[str, Any], pfad: str) -> bytes:
    """Inhalt einer Datei aus Synology Drive (WebDAV)."""
    import aiohttp  # noqa: PLC0415

    session = async_get_clientsession(hass, verify_ssl=zugang["ssl"])
    basis = urlsplit(zugang["url"])
    url = f"{basis.scheme}://{basis.netloc}{quote(pfad)}"
    async with asyncio.timeout(ZEITLIMIT_S * 2):
        async with session.get(url, auth=aiohttp.BasicAuth(zugang["user"], zugang["pw"])) as antwort:
            if antwort.status >= 400:
                raise QuellenFehler(f"WebDAV: {pfad} nicht lesbar ({antwort.status}).")
            return await antwort.read()


async def _propfind(hass: HomeAssistant, zugang: dict[str, Any], pfad: str) -> list[dict[str, Any]] | None:
    """Einträge eines Ordners (Tiefe 1); None, wenn der Ordner nicht lesbar ist."""
    import aiohttp  # noqa: PLC0415

    session = async_get_clientsession(hass, verify_ssl=zugang["ssl"])
    basis = urlsplit(zugang["url"])
    koerper = ('<?xml version="1.0"?><d:propfind xmlns:d="DAV:"><d:prop><d:resourcetype/><d:getetag/>'
               '<d:getlastmodified/><d:getcontentlength/></d:prop></d:propfind>')
    url = f"{basis.scheme}://{basis.netloc}{quote(pfad.rstrip('/') + '/')}"
    try:
        async with asyncio.timeout(ZEITLIMIT_S):
            async with session.request("PROPFIND", url, auth=aiohttp.BasicAuth(zugang["user"], zugang["pw"]),
                                       data=koerper, headers={"Depth": "1", "Content-Type": "application/xml"}) as a:
                if a.status in (401, 403):
                    raise QuellenFehler("WebDAV lehnt den Zugang ab – Benutzer/Passwort der WebDAV-Integration prüfen.")
                if a.status >= 400:
                    return None
                text = await a.text()
    except (TimeoutError, aiohttp.ClientError):
        return None
    return [e for e in _propfind_lesen(text) if e["pfad"].rstrip("/") != pfad.rstrip("/")]


# Freigaben, in denen kein Finanzguru-Export liegt (spart Abfragen bei der Suche)
_FG_AUSLASSEN = re.compile(r"^(?:docker|_?backup|#recycle|@.*|\..*|immich|photos?|video|music|web|web_packages|"
                           r"surveillance|homes|activebackupforbusiness|netbackup|usbshare\d*)$", re.IGNORECASE)


async def webdav_finanzguru_suchen(hass: HomeAssistant, zugang: dict[str, Any], max_abfragen: int = 250
                                   ) -> list[str]:
    """Ordner mit Finanzguru-Exporten suchen: Ordnername mit „finanzguru“ oder ein Export liegt darin.

    Gesucht wird in den Freigaben (Team-Ordner) und in „Meine Dateien“ von Synology Drive, bis vier Ebenen tief.
    """
    wurzel = urlsplit(zugang["url"]).path.rstrip("/")
    gefunden: list[str] = []
    gesehen: set[str] = set()
    offen = [(wurzel + s, 0) for s in ("", "/home/Drive")]
    abfragen = 0
    while offen and abfragen < max_abfragen and len(gefunden) < 5:
        pfad, tiefe = offen.pop(0)
        if pfad in gesehen:
            continue
        gesehen.add(pfad)
        abfragen += 1
        eintraege = await _propfind(hass, zugang, pfad)
        if not eintraege:
            continue
        kurz = pfad[len(wurzel):] if wurzel and pfad.startswith(wurzel) else pfad
        if any(not e["ordner"] and finanzguru.ist_export(e["pfad"]) for e in eintraege):
            gefunden.append(kurz or "/")
            continue
        for e in eintraege:
            kind = e["pfad"].rstrip("/")
            name = kind.rsplit("/", 1)[-1]
            if not e["ordner"] or kind in gesehen or _FG_AUSLASSEN.match(name):
                continue
            if re.search(r"finanzguru", name, re.IGNORECASE):
                offen.insert(0, (kind, tiefe + 1))  # zuerst hineinschauen
            elif tiefe + 1 <= 3:
                offen.append((kind, tiefe + 1))
    return gefunden


async def webdav_exporte(hass: HomeAssistant, zugang: dict[str, Any], ordner: list[str]) -> list[dict[str, Any]]:
    """Finanzguru-Exporte direkt in den Ordnern (ohne Unterordner)."""
    wurzel = urlsplit(zugang["url"]).path.rstrip("/")
    aus: list[dict[str, Any]] = []
    for o in ordner:
        pfad = o if wurzel and o.startswith(wurzel) else wurzel + ("/" + o.strip("/") if o.strip("/") else "")
        for e in await _propfind(hass, zugang, pfad) or []:
            if not e["ordner"] and finanzguru.ist_export(e["pfad"]):
                aus.append(e)
    return aus


async def webdav_text(hass: HomeAssistant, zugang: dict[str, Any], pfad: str) -> str:
    daten = await webdav_datei(hass, zugang, pfad)
    if pfad.lower().endswith(".txt"):
        return daten.decode("utf-8", errors="replace")
    return await hass.async_add_executor_job(pdf_text, daten)


def pdf_text(daten: bytes) -> str:
    """Text einer PDF mit erhaltenem Layout (auch unsichtbare OCR-Textebenen von Scan-Apps).

    Portal-Ausdrucke stellen Bezeichnung und Wert sonst auseinander; die Layout-Auswertung hält sie in einer Zeile.
    """
    try:
        import pypdf  # noqa: PLC0415

        leser = pypdf.PdfReader(BytesIO(daten))
        seiten = leser.pages[:40]
        try:
            text = "\n".join((s.extract_text(extraction_mode="layout") or "") for s in seiten)
            text = re.sub(r"[ \t]{2,}", "  ", text)
        except Exception:  # noqa: BLE001 – ältere pypdf ohne Layout-Modus
            text = ""
        if len(text.strip()) < 40:
            text = "\n".join((s.extract_text() or "") for s in seiten)
        return text
    except Exception as err:  # noqa: BLE001 – kaputte PDFs sollen den Lauf nicht abbrechen
        _LOGGER.debug("PDF nicht lesbar: %s", err)
        return ""


# ---------------------------------------------------------------- Mails (IMAP)

def imap_zugang(hass: HomeAssistant, wahl: str | None) -> dict[str, Any] | None:
    if wahl == KEIN:
        return None
    for e in hass.config_entries.async_entries(IMAP_DOMAIN):
        d = e.data
        if (wahl and e.entry_id == wahl) or (not wahl and "gmail" in str(d.get("server", "")).lower()):
            return {"server": d.get("server"), "port": int(d.get("port", 993)), "user": d.get("username"),
                    "pw": d.get("password"), "titel": e.title}
    return None


def _dek(x: Any) -> str:
    try:
        return str(make_header(decode_header(x or "")))
    except Exception:  # noqa: BLE001
        return str(x or "")


def _nachricht_lesen(roh: bytes) -> dict[str, Any]:
    nachricht = email.message_from_bytes(roh)
    try:
        datum = parsedate_to_datetime(nachricht.get("Date")).astimezone().isoformat()
    except Exception:  # noqa: BLE001
        datum = ""
    texte: list[str] = []
    anhaenge: list[dict[str, str]] = []
    plain = False
    for teil in nachricht.walk():
        if teil.is_multipart():
            continue
        name = _dek(teil.get_filename()) if teil.get_filename() else ""
        art = teil.get_content_type()
        if name or art == "application/pdf":
            if name.lower().endswith(".pdf") or art == "application/pdf":
                daten = teil.get_payload(decode=True) or b""
                if 0 < len(daten) <= IMAP_MAX_ANHANG:
                    anhaenge.append({"name": name or "anhang.pdf", "text": pdf_text(daten)})
            continue
        if art not in ("text/plain", "text/html") or (plain and art == "text/html"):
            continue
        t = (teil.get_payload(decode=True) or b"").decode(teil.get_content_charset() or "utf-8", errors="replace")
        if art == "text/html":
            t = re.sub(r"(?is)<(script|style).*?</\1>", " ", t)
            t = re.sub(r"(?is)<br\s*/?>|</p>|</tr>|</div>|</li>|</td>|</h\d>", "\n", t)
            t = html_mod.unescape(re.sub(r"(?s)<[^>]+>", " ", t))
        else:
            plain = True
        texte.append(t)
    return {"betreff": _dek(nachricht.get("Subject")), "absender": _dek(nachricht.get("From")),
            "text": "\n".join(texte), "datum": datum, "anhaenge": anhaenge}


def mails_holen(zugang: dict[str, Any], bekannte: list[str]) -> dict[str, Any]:
    """Versorger-Mails, Rechnungen und die Finanzguru-Vorschau holen (blockierend, nur lesend).

    Rückgabe {"uids": alle Treffer, "neu": {uid: {betreff, absender, text, datum, anhaenge}}}.
    """
    import imaplib  # noqa: PLC0415

    bek = set(bekannte or [])
    verbindung = imaplib.IMAP4_SSL(zugang["server"], zugang["port"], timeout=60)
    try:
        verbindung.login(zugang["user"], zugang["pw"])
        ordner = "INBOX"
        gmail = "gmail" in str(zugang["server"]).lower()
        if gmail:
            _typ, liste = verbindung.list()
            for z in liste or []:
                zs = z.decode("utf-8", errors="replace") if isinstance(z, bytes) else str(z)
                if "\\All" in zs:
                    m = re.search(r'"([^"]+)"\s*$', zs)
                    if m:
                        ordner = m.group(1)
        verbindung.select('"' + ordner + '"', readonly=True)
        uids: list[str] = []
        if gmail:
            for suche in IMAP_SUCHEN_GMAIL:
                _typ, daten = verbindung.uid("SEARCH", "X-GM-RAW", '"' + suche.replace('"', "") + '"')
                uids += [u.decode() for u in ((daten[0] or b"").split() if daten else [])]
        else:
            for wort in ("finanzguru", "Stromrechnung", "Abschlag", "Grundsteuer"):
                _typ, daten = verbindung.uid("SEARCH", None, "TEXT", f'"{wort}"')
                uids += [u.decode() for u in ((daten[0] or b"").split() if daten else [])]
        uids = sorted(set(uids), key=lambda u: int(u) if u.isdigit() else 0)
        neu: dict[str, dict[str, Any]] = {}
        for uid in reversed(uids):
            if uid in bek or len(neu) >= IMAP_MAX_NEU:
                continue
            _typ, d = verbindung.uid("FETCH", uid, "(BODY.PEEK[])")
            roh = next((teil[1] for teil in d or [] if isinstance(teil, tuple) and len(teil) > 1), None)
            if roh is None:
                continue
            neu[uid] = _nachricht_lesen(roh)
        return {"uids": uids, "neu": neu}
    finally:
        try:
            verbindung.logout()
        except Exception:  # noqa: BLE001
            pass


# ---------------------------------------------------------------- Börsenstrompreise (Energy-Charts)

async def spot_holen(hass: HomeAssistant, von: dt.date, bis: dt.date) -> tuple[list[int], list[float | None]]:
    session = async_get_clientsession(hass)
    params = {"bzn": SPOT_ZONE, "start": von.isoformat(), "end": (bis + dt.timedelta(days=1)).isoformat()}
    async with asyncio.timeout(ZEITLIMIT_S):
        async with session.get(SPOT_URL, params=params) as antwort:
            if antwort.status >= 400:
                raise QuellenFehler(f"Börsenstrompreise nicht abrufbar ({antwort.status}).")
            daten = await antwort.json(content_type=None)
    return list(daten.get("unix_seconds") or []), list(daten.get("price") or [])
