"""Finanzguru-Export lesen und auswerten (ohne Home Assistant, ohne Zusatzpakete).

Mit Finanzguru PLUS lassen sich alle Buchungen aller verbundenen Konten als Excel-Datei exportieren
(„JJJJMMTT-Export-Alle_Buchungen.xlsx“). Gelesen wird das erste Tabellenblatt; die Spalten werden über ihre
Überschriften gefunden, die Reihenfolge ist egal. Kontonummern und IBANs werden nicht übernommen (nur eine
Prüfsumme als Kennung).

Diese Datei ist in den peBs-Integrationen „Kontoauszüge“, „Strom & Wasser“ und „Versicherungen & Verträge“ gleich.
"""

from __future__ import annotations

import datetime as dt
import hashlib
import io
import re
import statistics
import xml.etree.ElementTree as ET
import zipfile
from typing import Any

_NS = "{http://schemas.openxmlformats.org/spreadsheetml/2006/main}"
_REL = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}"
_PAKET_REL = "{http://schemas.openxmlformats.org/package/2006/relationships}"

# Überschrift im Export (klein, ohne Umlaute) → Feld
SPALTEN = {
    "buchungstag": "datum",
    "name referenzkonto": "konto",
    "betrag": "betrag",
    "kontostand": "kontostand",
    "beguenstigter/auftraggeber": "gegenpartei",
    "verwendungszweck": "zweck",
    "glaeubiger-id": "glaeubiger",
    "analyse-hauptkategorie": "haupt",
    "analyse-unterkategorie": "unter",
    "analyse-vertrag": "vertrag",
    "analyse-vertragsturnus": "turnus",
    "analyse-vertrags-id": "vertrag_id",
    "analyse-umbuchung": "umbuchung",
    "analyse-umsatzart": "umsatzart",
    "split-typ": "split",
    # weitere Spalten (für peBs Kontoauszüge; die anderen Integrationen brauchen sie nicht)
    "buchungs-id": "id",
    "referenz-original-id": "original_id",
    "mandatsreferenz": "mandat",
    "e-ref": "eref",
    "waehrung": "waehrung",
    "analyse-vom frei verfuegbaren einkommen ausgeschlossen": "ausgeschlossen",
    "analyse-betrag": "analyse_betrag",
    "tags": "tags",
    "notiz": "notiz",
    # IBANs werden nicht gespeichert – nur eine Kennung (Prüfsumme), um Umbuchungen und Gegenparteien zu erkennen
    "iban beguenstigter/auftraggeber": "iban_gegen",
    "referenzkonto": "iban_konto",
}
ZUSATZ = {"id", "original_id", "mandat", "eref", "waehrung", "ausgeschlossen", "analyse_betrag", "tags", "notiz",
          "iban_gegen", "iban_konto"}
PFLICHT = ("datum", "betrag")
TURNUS = {"monatlich": "monatlich", "zweimonatlich": "zweimonatlich", "vierteljaehrlich": "vierteljährlich",
          "vierteljährlich": "vierteljährlich", "halbjaehrlich": "halbjährlich", "halbjährlich": "halbjährlich",
          "jaehrlich": "jährlich", "jährlich": "jährlich", "woechentlich": "wöchentlich"}
TURNUS_MONATE = {"monatlich": 1, "zweimonatlich": 2, "vierteljährlich": 3, "halbjährlich": 6, "jährlich": 12}
JE_JAHR = {"monatlich": 12, "zweimonatlich": 6, "vierteljährlich": 4, "halbjährlich": 2, "jährlich": 1}

DATEI = re.compile(r"export[-_ ]?alle[-_ ]?buchungen[^/]*\.xlsx$|finanzguru[^/]*\.xlsx$", re.IGNORECASE)
MAX_GROESSE = 40 * 1024 * 1024
MAX_PROBLEME = 50  # so viele Zeilen mit Problem werden je Datei mit ihren Daten gemerkt (gezählt werden alle)
# ab 1.65.0: Zeilen ohne Buchung werden alle gemerkt (nie still weglassen), nur gegen ganz kaputte Dateien begrenzt
MAX_OHNE = 1000


class ExportFehler(Exception):
    """Die Datei ist kein lesbarer Finanzguru-Export."""


# ---------------------------------------------------------------- Datei finden

def ist_export(pfad: str | None) -> bool:
    name = str(pfad or "").rstrip("/").rsplit("/", 1)[-1]
    return bool(DATEI.search(name)) and not name.startswith(("~$", ".", "#"))


def export_datum(pfad: str | None) -> str | None:
    """Datum aus dem Dateinamen („20260115-Export-…“ → 2026-01-15)."""
    m = re.match(r"(\d{4})(\d{2})(\d{2})", str(pfad or "").rstrip("/").rsplit("/", 1)[-1])
    if not m:
        return None
    try:
        return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3))).isoformat()
    except ValueError:
        return None


def neuester(dateien: list[dict[str, Any]]) -> dict[str, Any] | None:
    """Jüngster Export aus einer WebDAV-Liste (``pfad``, ``geaendert``): Datum im Namen, sonst Änderungszeit."""
    kandidaten = [d for d in dateien if ist_export(d.get("pfad")) and (d.get("groesse") or 0) <= MAX_GROESSE]
    if not kandidaten:
        return None

    def schluessel(d: dict[str, Any]) -> tuple[str, str]:
        return (export_datum(d["pfad"]) or "", _http_datum(d.get("geaendert")) or "")

    return max(kandidaten, key=schluessel)


def _http_datum(wert: Any) -> str | None:
    """„Thu, 15 Jan 2026 10:45:00 GMT“ → „2026-01-15T10:45:00“ (zum Sortieren)."""
    s = str(wert or "")
    m = re.search(r"(\d{1,2}) (\w{3}) (\d{4}) (\d{2}:\d{2}:\d{2})", s)
    if not m:
        return s[:19] or None
    monate = {"jan": 1, "feb": 2, "mar": 3, "apr": 4, "may": 5, "jun": 6, "jul": 7, "aug": 8, "sep": 9, "oct": 10,
              "nov": 11, "dec": 12}
    mo = monate.get(m.group(2).lower()[:3])
    if not mo:
        return None
    return f"{m.group(3)}-{mo:02d}-{int(m.group(1)):02d}T{m.group(4)}"


# ---------------------------------------------------------------- Excel lesen

def _kopf(s: Any) -> str:
    t = str(s or "").strip().lower()
    for a, b in (("ä", "ae"), ("ö", "oe"), ("ü", "ue"), ("ß", "ss")):
        t = t.replace(a, b)
    return re.sub(r"\s+", " ", t)


def _spalte(ref: str) -> int:
    n = 0
    for ch in ref:
        if not ch.isalpha():
            break
        n = n * 26 + (ord(ch.upper()) - 64)
    return n - 1


def _zahl(v: Any) -> float | None:
    if v is None or v == "":
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).strip().replace(" ", "").replace(" ", "").replace("€", "")
    if re.fullmatch(r"-?\d{1,3}(\.\d{3})*,\d+|-?\d+,\d+", s):
        s = s.replace(".", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def _datum(v: Any) -> str | None:
    if isinstance(v, (int, float)):
        if 20000 < v < 80000:  # Excel-Seriennummer (Tage seit 30.12.1899)
            return (dt.date(1899, 12, 30) + dt.timedelta(days=int(v))).isoformat()
        return None
    s = str(v or "").strip()
    m = re.match(r"(\d{4})-(\d{2})-(\d{2})", s)
    if m:
        try:
            return dt.date(int(m.group(1)), int(m.group(2)), int(m.group(3))).isoformat()
        except ValueError:
            return None
    m = re.fullmatch(r"(\d{1,2})\.(\d{1,2})\.(\d{2}|\d{4})", s)
    if m:
        j = int(m.group(3))
        j = j + 2000 if j < 100 else j
        try:
            return dt.date(j, int(m.group(2)), int(m.group(1))).isoformat()
        except ValueError:
            return None
    n = _zahl(s)
    return _datum(n) if n is not None else None


def _erstes_blatt(z: zipfile.ZipFile, namen: set[str]) -> str:
    try:
        wb = ET.fromstring(z.read("xl/workbook.xml"))
        rels = ET.fromstring(z.read("xl/_rels/workbook.xml.rels"))
        ziele = {r.get("Id"): r.get("Target") for r in rels.iter(_PAKET_REL + "Relationship")}
        blatt = next(iter(wb.iter(_NS + "sheet")), None)
        ziel = ziele.get(blatt.get(_REL + "id")) if blatt is not None else None
        if ziel:
            pfad = ziel.lstrip("/") if ziel.startswith("/") else "xl/" + ziel
            if pfad in namen:
                return pfad
    except (KeyError, ET.ParseError):
        pass
    for pfad in sorted(namen):
        if pfad.startswith("xl/worksheets/") and pfad.endswith(".xml"):
            return pfad
    raise ExportFehler("Kein Tabellenblatt in der Datei.")


def _zeilen(datei: Any, strings: list[str]):
    """Zeilen des Tabellenblatts als (Zeilennummer wie in Excel, {Spalte: Wert})."""
    nr = 0
    for _ereignis, el in ET.iterparse(datei, events=("end",)):
        if el.tag != _NS + "row":
            continue
        eigene = el.get("r") or ""
        nr = int(eigene) if eigene.isdigit() else nr + 1
        zeile: dict[int, Any] = {}
        pos = 0
        for c in el.iter(_NS + "c"):
            ref = c.get("r")
            i = _spalte(ref) if ref else pos
            pos = i + 1
            art = c.get("t")
            v = c.find(_NS + "v")
            wert: Any = v.text if v is not None else None
            if art == "s":
                try:
                    wert = strings[int(wert)]
                except (TypeError, ValueError, IndexError):
                    wert = None
            elif art == "inlineStr":
                wert = "".join(t.text or "" for t in c.iter(_NS + "t"))
            elif art == "b":
                wert = wert == "1"
            elif art not in ("str", "e") and wert is not None:
                try:
                    wert = float(wert)
                except ValueError:
                    pass
            zeile[i] = wert
        el.clear()
        yield nr, zeile


def konto_name(roh: Any) -> str:
    """Kontoname ohne IBAN und Kontonummern („Bank Giro 1234567“ → „Bank Giro“)."""
    s = str(roh or "")
    s = re.sub(r"\b[A-Z]{2}\d{2}(?: ?[A-Z0-9]){11,30}\b", "", s)
    s = re.sub(r"\d[\d ]{3,}\d", "", s)
    s = re.sub(r"\S+@\S+", "", s)
    return re.sub(r"\s{2,}", " ", s).strip(" -–,") or "Konto"


def _text(v: Any, laenge: int) -> str:
    return re.sub(r"\s+", " ", str(v or "")).strip()[:laenge]


_IBAN = re.compile(r"\b[A-Z]{2}\d{2}(?: ?[0-9]{4}){4}(?: ?[0-9]{1,4}){0,2}\b")


def ohne_iban(s: str) -> str:
    """IBANs im Text verdecken (DE12 3456 … → DE…1234) – Buchungstexte enthalten sie oft."""
    return _IBAN.sub(lambda m: f"{m.group(0)[:2]}…{re.sub(r'\s', '', m.group(0))[-4:]}", s)


def lesen(daten: bytes) -> dict[str, Any]:
    """Excel-Datei → ``{"buchungen": [...], "fehlende_spalten": [...]}``; jede Buchung als Dict der Felder.

    Dazu, was beim Lesen nicht ging: ``zeilen`` (Datenzeilen in der Datei), ``probleme`` (je Zeile Nummer, Grund, Datenzeile,
    höchstens ``MAX_PROBLEME``), ``probleme_anzahl`` und ``nicht_uebernommen`` (Zeilen, aus denen keine Buchung wurde – sie
    stehen alle in ``probleme`` und tragen ``teil``, das Lesbare daraus, für die Frage im Berater).
    """
    if not daten or daten[:2] != b"PK":
        raise ExportFehler("Keine Excel-Datei (xlsx).")
    try:
        with zipfile.ZipFile(io.BytesIO(daten)) as z:
            namen = set(z.namelist())
            strings: list[str] = []
            if "xl/sharedStrings.xml" in namen:
                with z.open("xl/sharedStrings.xml") as f:
                    for _ereignis, el in ET.iterparse(f, events=("end",)):
                        if el.tag == _NS + "si":
                            strings.append("".join(t.text or "" for t in el.iter(_NS + "t")))
                            el.clear()
            with z.open(_erstes_blatt(z, namen)) as f:
                kopf: dict[int, str] | None = None
                titel: dict[int, str] = {}
                buchungen: list[dict[str, Any]] = []
                probleme: list[dict[str, Any]] = []
                zeilen = anzahl = ohne = 0
                gleiche: dict[str, int] = {}  # mehrere Zeilen mit demselben Inhalt bleiben mehrere Fragen
                for nr, zeile in _zeilen(f, strings):
                    if kopf is None:
                        k = {i: SPALTEN[_kopf(w)] for i, w in zeile.items() if _kopf(w) in SPALTEN}
                        if "datum" in k.values() and "betrag" in k.values():
                            kopf = k
                            titel = {i: _text(w, 60) for i, w in zeile.items()}
                        continue
                    if all(w is None or (isinstance(w, str) and not w.strip()) for w in zeile.values()):
                        continue  # leere Zeile (z. B. am Ende)
                    zeilen += 1
                    roh = {feld: zeile.get(i) for i, feld in kopf.items()}
                    b = _buchung(roh)
                    if b:
                        buchungen.append(b)
                    else:
                        ohne += 1
                    gruende = _zeilen_probleme(roh, b is not None)
                    if gruende:
                        anzahl += 1
                        if (ohne <= MAX_OHNE) if b is None else (anzahl - ohne <= MAX_PROBLEME):
                            probleme.append({"zeile": nr, "gruende": gruende, "uebernommen": b is not None,
                                             "daten": _datenzeile(titel, zeile), "kennung": _problem_kennung(roh, gruende),
                                             **({} if b else {"teil": _buchung(roh, teil=True)})})
                            k = probleme[-1]["kennung"]
                            gleiche[k] = gleiche.get(k, 0) + 1
                            if not b and gleiche[k] > 1:
                                probleme[-1]["kennung"] = f"{k}-{gleiche[k]}"
    except (zipfile.BadZipFile, ET.ParseError, KeyError) as err:
        raise ExportFehler(f"Datei nicht lesbar ({err}).") from err
    if kopf is None:
        raise ExportFehler("Keine Spalten „Buchungstag“ und „Betrag“ gefunden.")
    fehlend = sorted(set(SPALTEN.values()) - set(kopf.values()) - ZUSATZ)
    buchungen.sort(key=lambda b: b["datum"])
    return {"buchungen": buchungen, "fehlende_spalten": fehlend, "zeilen": zeilen, "probleme": probleme,
            "probleme_anzahl": anzahl, "nicht_uebernommen": ohne}


def _zeilen_probleme(roh: dict[str, Any], uebernommen: bool) -> list[str]:
    """Was an einer Datenzeile nicht stimmt. Ohne Tag oder Betrag wird daraus keine Buchung, beim Rest fehlt nur die Angabe."""
    def leer(v: Any) -> bool:
        return v is None or not str(v).strip()

    aus = []
    if not uebernommen and not _datum(roh.get("datum")):
        aus.append("Buchungstag fehlt" if leer(roh.get("datum")) else
                   f"Buchungstag nicht lesbar („{_text(roh.get('datum'), 40)}“)")
    if not uebernommen and _zahl(roh.get("betrag")) is None:
        aus.append("Betrag fehlt" if leer(roh.get("betrag")) else f"Betrag nicht lesbar („{_text(roh.get('betrag'), 40)}“)")
    if "konto" in roh and leer(roh.get("konto")):
        aus.append("Name des Kontos fehlt")
    stand_roh = roh.get("kontostand")
    # „-“ oder „n/a“ heißt nur: kein Kontostand
    if not leer(stand_roh) and _zahl(stand_roh) is None and re.search(r"[\d#]", str(stand_roh)):
        aus.append(f"Kontostand nicht lesbar („{_text(stand_roh, 40)}“)")
    return aus


def _datenzeile(titel: dict[int, str], zeile: dict[int, Any]) -> list[list[str]]:
    """Die Zeile der Datei zum Nachsehen als [Überschrift, Wert] – leere Felder fehlen, IBANs und Kontonummern verdeckt."""
    aus = []
    for i, wert in sorted(zeile.items()):
        if wert is None or wert == "":
            continue
        name = titel.get(i) or f"Spalte {i + 1}"
        k = _kopf(name)
        if "iban" in k or k == "referenzkonto":
            s = re.sub(r"\s+", "", str(wert))
            text = f"{s[:2]}…{s[-4:]}" if len(s) > 8 else "…"
        elif k == "name referenzkonto":
            text = konto_name(wert)
        elif k.endswith("tag") and _datum(wert):
            j, m, t = _datum(wert).split("-")
            text = f"{t}.{m}.{j}"
        elif isinstance(wert, bool):
            text = "ja" if wert else "nein"
        elif isinstance(wert, float):
            text = f"{wert:.10g}".replace(".", ",")
        else:
            text = ohne_iban(_text(wert, 300))
        aus.append([name, text])
    return aus


def _problem_kennung(roh: dict[str, Any], gruende: list[str]) -> str:
    """Kennung eines Problems ohne Zeilennummer: Jeder Export enthält alle Buchungen von Anfang an – dieselbe Zeile steht im
    nächsten wieder drin, meist an anderer Stelle."""
    teile = [str(roh.get("id") or "")] if roh.get("id") else [
        str(roh.get(f) or "") for f in ("datum", "betrag", "konto", "gegenpartei", "zweck")]
    return hashlib.sha256("|".join([*gruende, *teile]).encode()).hexdigest()[:12]


def _buchung(roh: dict[str, Any], teil: bool = False) -> dict[str, Any] | None:
    """Eine Zeile als Buchung – None ohne lesbaren Tag oder Betrag; mit ``teil`` trotzdem das, was lesbar ist."""
    datum = _datum(roh.get("datum"))
    betrag = _zahl(roh.get("betrag"))
    if not teil and (not datum or betrag is None):
        return None
    turnus = _kopf(roh.get("turnus"))
    return {
        "datum": datum, "betrag": None if betrag is None else round(betrag, 2), "konto": konto_name(roh.get("konto")),
        "kontostand": _zahl(roh.get("kontostand")), "gegenpartei": ohne_iban(_text(roh.get("gegenpartei"), 80)),
        "zweck": ohne_iban(_text(roh.get("zweck"), 300)), "glaeubiger": _text(roh.get("glaeubiger"), 40),
        "haupt": _text(roh.get("haupt"), 60), "unter": _text(roh.get("unter"), 60),
        "vertrag": _kopf(roh.get("vertrag")) in ("ja", "true", "1"), "turnus": TURNUS.get(turnus, turnus or ""),
        "vertrag_id": _text(roh.get("vertrag_id"), 60), "umbuchung": _kopf(roh.get("umbuchung")) in ("ja", "true", "1"),
        "umsatzart": _text(roh.get("umsatzart"), 30), "split": _text(roh.get("split"), 20),
        "id": _text(roh.get("id"), 80), "original_id": _text(roh.get("original_id"), 80),
        "mandat": _text(roh.get("mandat"), 60), "eref": _text(roh.get("eref"), 80),
        "waehrung": _text(roh.get("waehrung"), 5).upper() or "EUR",
        "ausgeschlossen": _kopf(roh.get("ausgeschlossen")) in ("ja", "true", "1"),
        "analyse_betrag": _zahl(roh.get("analyse_betrag")), "analyse_art": _analyse_art(roh.get("analyse_betrag")),
        "tags": _text(roh.get("tags"), 120), "notiz": _text(roh.get("notiz"), 300),
        "gegen_kennung": kennung(roh.get("iban_gegen")), "konto_kennung": kennung(roh.get("iban_konto")),
    }


def kennung(iban: Any) -> str:
    """Prüfsumme statt IBAN: gleich für gleiche Konten, aber nicht zurückzurechnen."""
    s = re.sub(r"\s+", "", str(iban or "")).upper()
    if not re.fullmatch(r"[A-Z]{2}\d{2}[A-Z0-9]{8,30}", s):
        return ""
    return hashlib.sha256(f"pebs:{s}".encode()).hexdigest()[:12]


def _analyse_art(v: Any) -> str:
    """Spalte „Analyse-Betrag“ enthält je nach Version eine Zahl oder „Einnahmen“/„Ausgaben“."""
    if v is None or isinstance(v, (int, float)) or _zahl(v) is not None:
        return ""
    return _kopf(v)[:20]


def stand(buchungen: list[dict[str, Any]], pfad: str | None = None) -> str | None:
    """Stand des Exports: Datum im Dateinamen, sonst die jüngste Buchung."""
    return export_datum(pfad) or (max(b["datum"] for b in buchungen) if buchungen else None)


def _echt(b: dict[str, Any]) -> bool:
    """Ohne die Teile aufgeteilter Buchungen (das Original zählt) – für alles, was mit der Bank abgeglichen wird."""
    return b.get("split") not in ("Teilbuchung", "Restbetrag")


def _tag(iso: str) -> dt.date:
    return dt.date.fromisoformat(iso[:10])


def konten(buchungen: list[dict[str, Any]], stand_iso: str | None = None) -> list[dict[str, Any]]:
    """Konten mit Zeitraum, Anzahl und letztem Kontostand."""
    je: dict[str, dict[str, Any]] = {}
    for b in buchungen:
        e = je.setdefault(b["konto"], {"name": b["konto"], "von": b["datum"], "bis": b["datum"], "buchungen": 0,
                                       "kontostand": None})
        e["buchungen"] += 1
        e["von"] = min(e["von"], b["datum"])
        if b["datum"] >= e["bis"]:
            e["bis"] = b["datum"]
            if b.get("kontostand") is not None:
                e["kontostand"] = b["kontostand"]
    return sorted(je.values(), key=lambda e: -e["buchungen"])


# ---------------------------------------------------------------- Versicherungen & Verträge

def auszuege(buchungen: list[dict[str, Any]], stand_iso: str | None = None) -> list[dict[str, Any]]:
    """Je Konto ein „Auszug“ wie aus einem PDF-Kontoauszug: Zeitraum und Abbuchungen mit Empfänger und Zweck.

    Nur Abbuchungen, in deren Text eine längere Nummer steht (Verträge werden über die Vertragsnummer zugeordnet);
    Kartenzahlungen und Barabhebungen bleiben weg.
    """
    je: dict[str, dict[str, Any]] = {}
    for b in buchungen:
        if not _echt(b):
            continue
        e = je.setdefault(b["konto"], {"konto": b["konto"], "von": b["datum"], "bis": b["datum"], "abbuchungen": []})
        e["von"] = min(e["von"], b["datum"])
        e["bis"] = max(e["bis"], b["datum"])
        if b["betrag"] >= 0 or b["umsatzart"] in ("Kartenzahlung", "Barentnahme"):
            continue
        text = f"{b['gegenpartei']} {b['zweck']}"
        if not re.search(r"\d{5}", text):
            continue
        e["abbuchungen"].append({"datum": b["datum"], "betrag": round(-b["betrag"], 2),
                                 "empfaenger": b["gegenpartei"], "zweck": b["zweck"][:200], "kategorie": b["haupt"]})
    aus = []
    for e in je.values():
        bis = e["bis"]
        # Ein Konto, das bis kurz vor dem Export Buchungen hat, gilt bis zum Exportdatum als lückenlos
        if stand_iso and (_tag(stand_iso) - _tag(bis)).days <= 45:
            bis = max(bis, stand_iso)
        aus.append({"zeitraum": {"von": e["von"], "bis": bis}, "abbuchungen": e["abbuchungen"], "konto": e["konto"],
                    "quelle": "finanzguru"})
    return aus


KRYPTO = re.compile(r"coinbase|bitpanda|kraken|binance|bison|bitvavo|bitstamp|crypto\.com|relai|pocket bitcoin|"
                    r"21bitcoin|bitwala|nuri|trade republic.*krypto", re.IGNORECASE)


def krypto_zahlungen(buchungen: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Zahlungen an bzw. von Krypto-Börsen (Käufe und Verkäufe in Euro).

    Läuft ein Kauf über PayPal, steht er zweimal im Export: als Zahlung im PayPal-Konto und als Umbuchung vom
    Girokonto. Gezählt wird die Zahlung; eine Umbuchung nur, wenn es keine passende Zahlung gibt.
    """
    echte, umbuchungen = [], []
    for b in buchungen:
        if not _echt(b) or not b["betrag"]:
            continue
        m = KRYPTO.search(f"{b['gegenpartei']} {b['zweck']}")
        if not m or re.search(r"wallet|depot", b["konto"], re.IGNORECASE):
            continue
        z = {"datum": b["datum"], "betrag_eur": round(abs(b["betrag"]), 2), "art": "kauf" if b["betrag"] < 0 else
             "verkauf", "anbieter": m.group(0).strip().title(), "konto": b["konto"]}
        (umbuchungen if b["umbuchung"] else echte).append(z)
    aus = list(echte)
    for u in umbuchungen:
        if not any(e["betrag_eur"] == u["betrag_eur"] and e["art"] == u["art"]
                   and abs((_tag(e["datum"]) - _tag(u["datum"])).days) <= 6 for e in echte):
            aus.append(u)
    return sorted(aus, key=lambda z: z["datum"])


# ---------------------------------------------------------------- Strom & Wasser

def _rhythmus_aus_abstand(tage: list[int]) -> str | None:
    if not tage:
        return None
    m = statistics.median(tage)
    for name, monate in (("monatlich", 1), ("zweimonatlich", 2), ("vierteljährlich", 3), ("halbjährlich", 6),
                         ("jährlich", 12)):
        if abs(m - monate * 30.4) <= max(6, monate * 30.4 * 0.25):
            return name
    return None


def vertraege(buchungen: list[dict[str, Any]], stand_iso: str | None) -> list[dict[str, Any]]:
    """Laufende Verträge mit Ausgaben (wie von Finanzguru erkannt): Name, Rhythmus, Tag, Betrag, Jahresbetrag."""
    if not stand_iso:
        return []
    heute = _tag(stand_iso)
    gruppen: dict[str, list[dict[str, Any]]] = {}
    for b in buchungen:
        if not b["vertrag"] or b["split"] == "Original" or b["umbuchung"]:
            continue
        gruppen.setdefault(b["vertrag_id"] or f"{b['gegenpartei']}|{b['konto']}", []).append(b)
    aus = []
    for liste in gruppen.values():
        liste.sort(key=lambda b: b["datum"])
        letzte = liste[-1]
        if letzte["betrag"] >= 0:
            continue
        rhythmus = letzte["turnus"] or _rhythmus_aus_abstand(
            [(_tag(b["datum"]) - _tag(a["datum"])).days for a, b in zip(liste, liste[1:], strict=False)]) or ""
        monate = TURNUS_MONATE.get(rhythmus)
        if not monate or (heute - _tag(letzte["datum"])).days > monate * 31 + 25:
            continue  # beendet
        jahr = round(-letzte["betrag"] * JE_JAHR[rhythmus], 2)
        aus.append({"name": letzte["gegenpartei"] or letzte["unter"] or "Vertrag", "rhythmus": rhythmus,
                    "tag": f"{letzte['datum'][8:10]}.{letzte['datum'][5:7]}.", "betrag": round(-letzte["betrag"], 2),
                    "jahr": jahr, "fraglich": False, "letzte": letzte["datum"], "seit": liste[0]["datum"],
                    "kategorie": f"{letzte['haupt']}/{letzte['unter']}".strip("/"), "konto": letzte["konto"],
                    "quelle": "export"})
    return sorted(aus, key=lambda p: -p["jahr"])


def _kassenzeichen(text: str) -> str | None:
    m = re.search(r"(\d(?:[ .]?\d){8,15})\s*/?\s*grundsteuer", text, re.IGNORECASE) or re.search(
        r"grundsteuer\D{0,30}?(\d(?:[ .]?\d){8,15})", text, re.IGNORECASE)
    return re.sub(r"\D", "", m.group(1)) if m else None


def grundsteuer(buchungen: list[dict[str, Any]], stand_iso: str | None) -> dict[str, Any]:
    """Grundsteuer je Kassenzeichen (Zahlungen je Jahr, aktuelle Rate) und Erstattungen von Dritten."""
    zahl: dict[str, list[dict[str, Any]]] = {}
    erst = []
    for b in buchungen:
        if not _echt(b) or b["umbuchung"]:
            continue
        text = f"{b['gegenpartei']} {b['zweck']}"
        if not re.search(r"grundsteuer", f"{text} {b['unter']}", re.IGNORECASE):
            continue
        kz = _kassenzeichen(text)
        if b["betrag"] < 0:
            zahl.setdefault(kz or b["gegenpartei"] or "Grundsteuer", []).append(b)
        elif b["betrag"] > 0:
            erst.append({"datum": b["datum"], "betrag": b["betrag"], "von": b["gegenpartei"],
                         "zweck": b["zweck"][:120], "kassenzeichen": kz})
    heute = _tag(stand_iso) if stand_iso else None
    objekte = []
    for schluessel, liste in zahl.items():
        liste.sort(key=lambda b: b["datum"])
        jahre: dict[int, float] = {}
        anzahl: dict[int, int] = {}
        for b in liste:
            j = int(b["datum"][:4])
            jahre[j] = round(jahre.get(j, 0) - b["betrag"], 2)
            anzahl[j] = anzahl.get(j, 0) + 1
        letzte = liste[-1]
        abstaende = [(_tag(b["datum"]) - _tag(a["datum"])).days for a, b in zip(liste, liste[1:], strict=False)
                     if (_tag(b["datum"]) - _tag(a["datum"])).days > 20]
        rhythmus = _rhythmus_aus_abstand(abstaende) or "vierteljährlich"
        je = JE_JAHR.get(rhythmus, 4)
        voll = [j for j in sorted(jahre) if anzahl[j] >= je]
        jahresbetrag = jahre[voll[-1]] if voll and voll[-1] >= int(letzte["datum"][:4]) - 1 else round(
            -letzte["betrag"] * je, 2)
        if voll and voll[-1] < int(letzte["datum"][:4]):
            jahresbetrag = round(-letzte["betrag"] * je, 2)  # die Rate hat sich seitdem geändert
        aktiv = heute is None or (heute - _tag(letzte["datum"])).days <= TURNUS_MONATE.get(rhythmus, 3) * 31 + 45
        objekte.append({"kassenzeichen": schluessel if schluessel.isdigit() else None, "name": letzte["gegenpartei"],
                        "rate": round(-letzte["betrag"], 2), "rhythmus": rhythmus,
                        "tag": f"{letzte['datum'][8:10]}.{letzte['datum'][5:7]}.", "letzte": letzte["datum"],
                        "jahresbetrag": jahresbetrag, "jahre": {str(j): v for j, v in sorted(jahre.items())},
                        "aktiv": aktiv})
    erst.sort(key=lambda e: e["datum"])
    erst_jahre: dict[str, float] = {}
    for e in erst:
        erst_jahre[e["datum"][:4]] = round(erst_jahre.get(e["datum"][:4], 0) + e["betrag"], 2)
    return {"objekte": sorted(objekte, key=lambda o: (not o["aktiv"], -o["jahresbetrag"])),
            "erstattungen": erst[-20:], "erstattungen_jahre": erst_jahre}


_NICHT_VERSORGER = re.compile(r"aquar|wasserflora|wasserfilter|mineralwasser|wasserkocher|wasserbett|sprudel",
                              re.IGNORECASE)


def _sparte(b: dict[str, Any]) -> str | None:
    z = b["zweck"]
    if b["betrag"] > 0 and (re.search(r"photovoltaik|einspeis", b["unter"], re.IGNORECASE)
                            or re.search(r"\bpv[- ]?anlage|einspeis", z, re.IGNORECASE)):
        return "einspeisung"
    if b["haupt"].lower() != "wohnen" or _NICHT_VERSORGER.search(f"{b['gegenpartei']} {z}"):
        return None
    wasser = re.search(r"wasser", z, re.IGNORECASE)
    strom = re.search(r"strom", z, re.IGNORECASE)
    if wasser and not strom:
        return "wasser"
    if strom and not wasser:
        return "strom"
    if strom and wasser:
        return None  # Sammelabschlag – nicht eindeutig
    u = b["unter"].lower()
    if u == "strom":
        return "strom"
    if u == "gas":
        return "gas"
    if "wasser" in u and "strom" not in u:
        return "wasser"
    return None


def _anbieter(b: dict[str, Any]) -> str:
    return b["gegenpartei"] or b["glaeubiger"] or "Versorger"


def _vorgang(b: dict[str, Any], ueblich: float | None) -> str:
    z = b["zweck"].lower()
    if re.search(r"jahresabrechnung|schlussrechnung|korrekturrechnung|abrechnung|ford|nachzahl|guthaben|erstatt|"
                 r"rechnung r\d|rechnungsnr", z) or b["betrag"] > 0:
        return "abrechnung"
    if re.search(r"abschla", z):
        return "abschlag"
    if ueblich and abs(-b["betrag"] - ueblich) <= max(15, ueblich * 0.35):
        return "abschlag"
    return "abrechnung" if ueblich else "zahlung"


def versorger(buchungen: list[dict[str, Any]], stand_iso: str | None) -> dict[str, Any]:
    """Zahlungen an Strom-, Gas- und Wasserversorger und Einspeise-Gutschriften je Sparte.

    Je Sparte: Anbieter mit Zeitraum, aktuellem Abschlag und Abrechnungen, gezahlte Summe je Kalenderjahr und – für
    Wasser, das nach Kalenderjahren abgerechnet wird – die Kosten je Abrechnungsjahr (Abschläge des Jahres plus
    Nachzahlung bzw. minus Guthaben aus der Abrechnung Anfang des Folgejahres).
    """
    zeilen: dict[str, list[dict[str, Any]]] = {}
    for b in buchungen:
        if not _echt(b) or b["umbuchung"] or not b["betrag"]:
            continue
        s = _sparte(b)
        if s:
            zeilen.setdefault(s, []).append(b)
    # Anbieter, die Finanzguru mal als Strom, mal als Gas einordnet: nach der Mehrheit
    je_anbieter: dict[str, dict[str, int]] = {}
    for s in ("strom", "gas"):
        for b in zeilen.get(s, []):
            je_anbieter.setdefault(_anbieter(b), {}).setdefault(s, 0)
            je_anbieter[_anbieter(b)][s] += 1
    for name, zaehl in je_anbieter.items():
        if len(zaehl) < 2:
            continue
        mehr = max(zaehl, key=zaehl.get)
        if zaehl[mehr] >= 2 * min(zaehl.values()):
            weg = "gas" if mehr == "strom" else "strom"
            wechsel = [b for b in zeilen.get(weg, []) if _anbieter(b) == name and not re.search(
                weg, b["zweck"], re.IGNORECASE)]
            zeilen[weg] = [b for b in zeilen.get(weg, []) if b not in wechsel]
            zeilen.setdefault(mehr, []).extend(wechsel)
    heute = _tag(stand_iso) if stand_iso else None
    aus: dict[str, Any] = {}
    for sparte, liste in zeilen.items():
        if sparte == "einspeisung":
            # Gutschriften wie Zahlungen behandeln (Vorzeichen umgedreht), damit Abschläge erkannt werden
            liste = [{**b, "betrag": -b["betrag"]} for b in liste]
        liste.sort(key=lambda b: b["datum"])
        anbieter: dict[str, dict[str, Any]] = {}
        for b in liste:
            name = _anbieter(b)
            a = anbieter.setdefault(name, {"name": name, "von": b["datum"], "bis": b["datum"], "zeilen": []})
            a["bis"] = b["datum"]
            a["zeilen"].append(b)
        gezahlt: dict[str, float] = {}
        abrechnungen = []
        abschlaege_jahr: dict[int, float] = {}
        abschlaege_anzahl: dict[int, int] = {}
        abrechnung_jahr: dict[int, float] = {}
        for a in anbieter.values():
            markiert = [-b["betrag"] for b in a["zeilen"] if b["betrag"] < 0 and re.search(
                r"abschla", b["zweck"], re.IGNORECASE)]
            haeufig = [-b["betrag"] for b in a["zeilen"] if b["betrag"] < 0]
            ueblich = statistics.median(markiert[-6:]) if markiert else (
                statistics.median(haeufig[-6:]) if len(haeufig) >= 3 else None)
            a["abschlaege"] = 0
            for b in a["zeilen"]:
                art = _vorgang(b, ueblich)
                j = b["datum"][:4]
                gezahlt[j] = round(gezahlt.get(j, 0) - b["betrag"], 2)
                tag = _tag(b["datum"])
                if art == "abschlag":
                    a["abschlaege"] += 1
                    if a.get("abschlag") != round(-b["betrag"], 2):
                        a["abschlag_seit"] = b["datum"]
                    a["abschlag"] = round(-b["betrag"], 2)
                    # die Abschläge Anfang Januar gehören meist noch zum Vorjahr
                    jj = (tag - dt.timedelta(days=10)).year
                    abschlaege_jahr[jj] = round(abschlaege_jahr.get(jj, 0) - b["betrag"], 2)
                    abschlaege_anzahl[jj] = abschlaege_anzahl.get(jj, 0) + 1
                elif art == "abrechnung":
                    # Abrechnungen in den ersten Monaten betreffen das Vorjahr
                    jj = tag.year - 1 if tag.month <= 4 else tag.year
                    abrechnung_jahr[jj] = round(abrechnung_jahr.get(jj, 0) - b["betrag"], 2)
                    abrechnungen.append({"datum": b["datum"], "anbieter": a["name"], "betrag": round(-b["betrag"], 2),
                                         "art": "guthaben" if b["betrag"] > 0 else "nachzahlung", "jahr": jj,
                                         "text": _abrechnung_text(b["zweck"])})
            a.pop("zeilen")
        reihe = sorted(anbieter.values(), key=lambda a: a["bis"])
        aktuell = reihe[-1] if reihe else None
        if aktuell and heute and (heute - _tag(aktuell["bis"])).days > 75:
            aktuell = None  # seit Monaten keine Zahlung mehr
        e: dict[str, Any] = {"anbieter": reihe, "aktuell": aktuell["name"] if aktuell else None,
                             "abschlag": (aktuell or {}).get("abschlag"),
                             "abschlag_seit": (aktuell or {}).get("abschlag_seit"),
                             "gezahlt": dict(sorted(gezahlt.items())),
                             "abrechnungen": abrechnungen[-12:], "von": liste[0]["datum"], "bis": liste[-1]["datum"]}
        if sparte in ("wasser", "gas"):
            jahre = []
            for j in sorted(abschlaege_jahr):
                # nur ganze Jahre (Abschläge Februar bis Dezember) und nur, wenn die Abrechnung schon da ist
                if j not in abrechnung_jahr or abschlaege_anzahl.get(j, 0) < 10:
                    continue
                jahre.append({"jahr": j, "abschlaege": abschlaege_jahr[j], "abrechnung": abrechnung_jahr[j],
                              "kosten": round(abschlaege_jahr[j] + abrechnung_jahr[j], 2)})
            e["jahre"] = jahre
        if sparte == "einspeisung":
            e["erhalten"] = e.pop("gezahlt")
            for a in e["abrechnungen"]:
                a["betrag"] = -a["betrag"]
                a["art"] = "nachzahlung" if a["art"] == "guthaben" else "gutschrift"
            e["abrechnungen"] = e["abrechnungen"]
        aus[sparte] = e
    return aus


def _abrechnung_text(zweck: str) -> str:
    z = re.sub(r"\b[A-Z]{2}\d{2}[A-Z0-9]{11,30}\b", "", zweck)
    z = re.sub(r"\d{6,}", "", z)
    return re.sub(r"\s{2,}", " ", z).strip(" ,-")[:90]


def fuer_strom_wasser(buchungen: list[dict[str, Any]], stand_iso: str | None) -> dict[str, Any]:
    """Alles, was „Strom & Wasser“ aus dem Export braucht – ohne die einzelnen Buchungen."""
    return {"stand": stand_iso, "anzahl": len(buchungen), "konten": konten(buchungen, stand_iso),
            "vertraege": vertraege(buchungen, stand_iso), "grundsteuer": grundsteuer(buchungen, stand_iso),
            "versorger": versorger(buchungen, stand_iso)}
