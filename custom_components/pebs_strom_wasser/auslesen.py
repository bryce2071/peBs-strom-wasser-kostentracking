"""Dokumenttext → Fakten: Strom-, Wasser-, Gas- und Einspeiseabrechnungen, Verträge, Zählerstände, Grundsteuer,
Abfall, KfW-Zusagen, Finanzguru-Vorschau und Vorsorgedokumente.

Reine Logik ohne Home Assistant. Die Muster sind auf typische Rechnungen deutscher Versorger und auf Texte aus
Texterkennung (OCR) ausgelegt; was nicht sicher erkannt wird, bleibt leer statt geraten.
"""

from __future__ import annotations

import datetime as dt
import re
from typing import Any

from .wissen import VORSORGE_PUNKTE

_Z = r"(?:-?\d{1,3}(?:\.\d{3})*(?:,\d+)?|-?\d+(?:,\d+)?)"  # deutsche Zahl
_B = r"\d{1,3}(?:\.\d{3})*,\d{2}"  # Geldbetrag mit zwei Nachkommastellen
_D = r"\d{1,2}\.\d{1,2}\.\d{2,4}"  # Datum
_I = re.IGNORECASE

LIEFERANTEN: list[tuple[str, str]] = [
    (r"enercity", "enercity"),
    (r"gr[üu]{2,3}n\b|m[üu]nch energie|nat[üu]{2,3}rlich", "grüüün"),
    (r"gr[üu]nwelt", "Grünwelt"),
    (r"badenova", "badenova"),
    (r"extrastrom", "extrastrom"),
    (r"tibber", "Tibber"),
    (r"ostrom", "Ostrom"),
    (r"octopus energy", "Octopus Energy"),
    (r"\benbw\b", "EnBW"),
    (r"vattenfall", "Vattenfall"),
    (r"\be\.on\b|\beon energie", "E.ON"),
    (r"gemeindewerke sinzheim|gw[- ]sinzheim|gws gemeindewerke", "GWS Sinzheim"),
    (r"stadtwerke [a-zäöüß-]+", ""),
]


# ---------------------------------------------------------------- Grundbausteine

def zahl(s: str | None) -> float | None:
    """Deutsche Zahl lesen: „1.234,56“, „1.756“ (Tausenderpunkt), „0,2950125“, „-45,00“."""
    if s is None:
        return None
    s = str(s).strip().replace(" ", "").replace("−", "-")
    neg = s.startswith("-")
    s = s.lstrip("+-")
    if not s:
        return None
    if "," in s:
        s = s.replace(".", "").replace(",", ".")
    elif re.fullmatch(r"\d{1,3}(?:\.\d{3})+", s):
        s = s.replace(".", "")
    try:
        wert = float(s)
    except ValueError:
        return None
    return -wert if neg else wert


def datum(s: str | None) -> str | None:
    """„27.03.2026“ oder „27.03.26“ → ISO-Datum."""
    if not s:
        return None
    m = re.search(r"(\d{1,2})\.(\d{1,2})\.(\d{2,4})", s)
    if not m:
        return None
    t, mo, j = int(m.group(1)), int(m.group(2)), int(m.group(3))
    if j < 100:
        j += 2000
    try:
        return dt.date(j, mo, t).isoformat()
    except ValueError:
        return None


def normalisieren(text: str) -> str:
    """Typische OCR-Fehler glätten (m³, kWh, Leerzeichen in Zahlen)."""
    t = text.replace(" ", " ").replace(" ", " ").replace(" ", " ")
    t = re.sub(r"(\d)\s*m\s?(?:3|³|\?|!|º|°)(?![\d,])", r"\1 m³", t)
    t = re.sub(r"(\d)\s*m²", r"\1 m²", t)
    t = re.sub(r"k\s?V?W\s?h\b", "kWh", t, flags=_I)
    t = re.sub(r"(\d)\s*EUR\s*/\s*KWh", r"\1 EUR/kWh", t)
    t = re.sub(r"[ \t]+", " ", t)
    return t


def zaehler_norm(nummer: str | None) -> str | None:
    """Zählernummern vergleichbar machen (OCR verwechselt O/0 und I/1)."""
    if not nummer:
        return None
    n = re.sub(r"[^0-9A-Za-z]", "", str(nummer)).upper().replace("O", "0").replace("I", "1")
    return n or None


def _erstes(muster: str, text: str, gruppe: int = 1, flags: int = _I) -> str | None:
    m = re.search(muster, text, flags)
    return m.group(gruppe) if m else None


def _betrag(muster: str, text: str) -> float | None:
    return zahl(_erstes(muster, text))


def _zeitraum(text: str) -> tuple[str | None, str | None]:
    for muster in (rf"vom\s+({_D})\s+bis\s+(?:zum\s+)?({_D})",
                   rf"Zeitraum(?: von - bis)?:?\s+({_D})\s*[–-]\s*({_D})",
                   rf"({_D})\s*[–-]\s*({_D})"):
        m = re.search(muster, text, _I)
        if m:
            von, bis = datum(m.group(1)), datum(m.group(2))
            if von and bis and von <= bis:
                return von, bis
    return None, None


def lieferant(text: str, titel: str = "") -> str | None:
    t = f"{titel}\n{text}".lower()
    for muster, name in LIEFERANTEN:
        m = re.search(muster, t)
        if m:
            return name or m.group(0).title()
    return None


def belegdatum(text: str) -> str | None:
    for muster in (rf"Rechnungsdatum:?\s*({_D})", rf"Sinzheim, den\s*({_D})", rf"\b(?:Datum|den):?\s*({_D})"):
        d = datum(_erstes(muster, text))
        if d:
            return d
    return None


# ---------------------------------------------------------------- Strom

GAS_MUSTER = r"abrechnung für erdgas|erdgasverbrauch|für erdgas beträgt|zustandszahl|kwh/m³|gasrechnung"


def ist_gas(tl: str) -> bool:
    return bool(re.search(GAS_MUSTER, tl))


def strom_rechnung(t: str) -> dict[str, Any] | None:
    tl = t.lower()
    if "kwh" not in tl or ist_gas(tl):
        return None
    if not re.search(r"rechnung|abrechnung|rechnungsbetrag|verbrauch und ihre kosten", tl):
        return None
    if re.search(r"einspeisung vom|abrechnung einspeisung|verg\. einspeisung", tl):
        return None
    von, bis = _zeitraum(t)
    s: dict[str, Any] = {"von": von, "bis": bis}
    m = re.search(rf"(?<![A-Za-zäöü])Strom\s+({_Z})\s*kWh\s+({_B})\s*EUR", t)
    if m:
        s["kwh"], s["brutto"] = zahl(m.group(1)), zahl(m.group(2))
    m = re.search(rf"Stromkosten\s+({_Z})\s*kWh\s+({_B})\s*€\s+({_B})\s*€", t)
    if m:
        s["kwh"], s["netto"], s["brutto"] = zahl(m.group(1)), zahl(m.group(2)), zahl(m.group(3))
    if not s.get("kwh"):
        for muster in (rf"Ihr Gesamtverbrauch\s+({_Z})\s*kWh", rf"Dein Verbrauch\s+({_Z})\s*kWh",
                       rf"Abrechnungszeitraum \(\d+ Tage\) beträgt\s+({_Z})\s*kWh",
                       rf"Gesamtverbrauch:?\s*({_Z})\s*kWh"):
            k = _betrag(muster, t)
            if k:
                s["kwh"] = k
                break
    m = re.search(rf"Strom\s+netto:?\s*({_B})\s*EUR\s*USt\.?\s*19\s*%:?\s*({_B})\s*EUR\s+({_B})\s*EUR", t, _I)
    if m:
        s["netto"], s["brutto"] = zahl(m.group(1)), zahl(m.group(3))
    if not s.get("brutto"):
        for muster in (rf"Rechnungsbetrag brutto\s+({_B})", rf"Summe Stromkosten \(brutto\)\s+({_B})",
                       rf"Ihre Stromkosten\s+({_B})", rf"(?:Ihr )?Rechnungsbetrag:?\s+({_B})\s*(?:EUR|€)"):
            b = _betrag(muster, t)
            if b:
                s["brutto"] = b
                break
    if not s.get("kwh") or not s.get("brutto"):
        return None
    # Arbeitspreis: netto aus den Positionen, brutto aus der Preisspalte
    for m in re.finditer(rf"({_Z})\s*kWh\s+(\d,\d{{2,8}})\s*EUR/\s*kWh([^\n]{{0,40}})", t):
        wert = zahl(m.group(2))
        if wert and wert >= 0.05 and "steuer" not in m.group(3).lower():
            s["ap_ct_netto"] = round(wert * 100, 4)
            break
    if "ap_ct_netto" not in s:
        ct = _betrag(rf"Verbrauchspreis\s+{_Z}\s*kWh\s+(\d{{1,2}},\d{{1,4}})\s*ct/kWh", t)
        if ct:
            s["ap_ct_netto"] = ct
    brutto = _betrag(r"Verbrauchspreis(?:\s+ET-Wirk)?\s+(\d,\d{3,7})\s*EUR/", t)
    if brutto:
        s["ap_ct_brutto"] = round(brutto * 100, 4)
    else:
        ct = _betrag(r"(?:Aktuell gültiger )?Arbeitspreis brutto:?\s*(\d{1,2},\d{1,4})\s*ct", t)
        if ct:
            s["ap_ct_brutto"] = ct
    if "ap_ct_brutto" not in s and s.get("ap_ct_netto"):
        s["ap_ct_brutto"] = round(s["ap_ct_netto"] * 1.19, 4)
    # Grundpreis (GWS: fester Leistungspreis + Verrechnungspreis, brutto je Jahr)
    lp = _betrag(r"Fester Leistungspreis\s+(\d{1,4},\d{2,4})\s*EUR/Jahr", t)
    vp = _betrag(r"Verrechnungspreis\s+(\d{1,4},\d{2,4})\s*EUR/Jahr", t)
    if lp or vp:
        s["gp_monat_brutto"] = round(((lp or 0) + (vp or 0)) / 12, 4)
    else:
        gp = _betrag(r"Grundpreis brutto:?\s*(\d{1,3},\d{2})\s*€\s*(?:pro |/\s*)Monat", t)
        if gp:
            s["gp_monat_brutto"] = gp
    if "gp_monat_brutto" not in s:
        gp_jahr = _betrag(r"Grundpreis[^\n]{0,60}?(\d{1,4},\d{2,8})\s*EUR/Jahr", t)
        if gp_jahr:
            s["gp_monat_brutto"] = round(gp_jahr * 1.19 / 12, 4)
    netto_monat = _betrag(r"\((\d{1,3},\d{2})\s*€/Monat\)", t)
    if netto_monat:
        s["gp_monat_netto"] = netto_monat
    if "gp_monat_brutto" not in s and netto_monat:
        s["gp_monat_brutto"] = round(netto_monat * 1.19, 4)
    s["abschlag_neu"] = (_betrag(rf"Neuer monatlicher Abschlagsbetrag(?: \(brutto\))?\s+({_B})", t)
                         or _betrag(rf"monatlicher Abschlag\s+auf\s+({_B})\s*€", t))
    s["abschlaege"] = (_betrag(rf"Geleisteter Abschlag\s+-?({_B})", t)
                       or _betrag(rf"abzüglich (?:Ihrer Zahlungen|geleisteter Abschlagszahlungen)[^\d\n-]*-?({_B})", t)
                       or _betrag(rf"Zahlungen, Guthaben und sonstige Forderungen\s+-?({_B})", t))
    guthaben = _betrag(rf"(?:Ihr|Dein) Guthaben\s+({_B})", t)
    nach = (_betrag(rf"(?:Deine|Ihre) Nachzahlung\s+({_B})", t) or _betrag(rf"Zu zahlender Betrag\s+({_B})", t)
            or _betrag(rf"Forderu?r?ng\s+({_B})", t))
    if guthaben:
        s["ergebnis"] = -guthaben
    elif nach:
        s["ergebnis"] = nach
    s["sonderzahlungen"] = _betrag(rf"Summe Sonderzahlungen\s+-?({_B})", t)
    vj = re.search(rf"Vorjahresverbrauch(?: betrug)?:?\s*({_Z})\s*kWh(?!\s*\()", t, _I)
    if vj and von and von[5:] == "01-01":
        s["vorjahr_kwh"] = zahl(vj.group(1))
    s["schluss"] = bool(re.search(r"schlussrechnung|schlussabrechnung|abschlussrechnung|endabrechnung", tl))
    s["netzentgelt"] = _betrag(rf"Netzentgelte in Höhe von\s+({_B})", t) or _betrag(rf"Netznutzung\s+({_B})", t)
    bonus = _betrag(rf"(?:Sofortbonus|Neukundenbonus|Bonus) in Höhe von\s+({_B})", t)
    if bonus:
        s["bonus"] = bonus
    if re.search(r"§\s*14a|modul 1|netzentgeltreduzierung|steuerbare verbrauchseinrichtung", tl):
        s["modul1"] = _betrag(rf"(?:Modul 1|§\s*14a|Netzentgeltreduzierung)[^\n]{{0,60}}?-\s*({_B})", t) or True
    return {k: v for k, v in s.items() if v not in (None, False) or k == "schluss"}


def vertrag_lesen(t: str, titel: str = "") -> dict[str, Any] | None:
    """Tarifdaten aus Vertragsbestätigungen, Portalansichten, Mails und Rechnungsanhängen."""
    v: dict[str, Any] = {}
    tarif = (_erstes(r"Tarifname:?\s*([^\n]{2,40})", t) or _erstes(r"Ihr gewähltes Produkt:?\s*([^\n]{2,50})", t)
             or _erstes(r"\bTarif:\s*([^\n]{2,40})", t) or _erstes(r"\bTarif\s+((?:Strom|Öko|Fix|Natur)[^\n]{1,30})", t)
             or _erstes(r"(enercity\s+[A-Za-zÄÖÜäöü]*Strom[^\n|]{0,20}?)(?:\s{2,}|\n|,| zählernummer| Kundennr|$)", t))
    if tarif:
        v["tarif"] = re.sub(r"\s+", " ", tarif).strip(" :*")
    beginn = (_erstes(rf"(?:Lieferbeginn bestätigt zum|Versorgung ab dem|Vertragsbeginn|Lieferbeginn)"
                      rf":?\s*(?:zum\s+)?({_D})", t)
              or _erstes(rf"Ab dem\s+({_D})\s+(?:versorgen|erhalten|beliefern)", t))
    if not beginn:
        beginn = _erstes(rf"Vorauss\. Lieferbeginn:?\s*({_D})", t)
    if beginn:
        v["beginn"] = datum(beginn)
    ap = (_erstes(r"Arbeitspreis(?: HT)?(?: brutto)?(?: pro kWh)?:?\s*(\d{1,2},\d{1,4})\s*(?:ct|Cent)", t)
          or _erstes(r"Aktuell gültiger Arbeitspreis brutto:?\s*(\d{1,2},\d{1,4})", t))
    if ap and not re.search(r"Arbeitspreis[^\n]{0,15}netto", t, _I):
        v["ap_ct_brutto"] = zahl(ap)
    m = (re.search(r"Grundpreis(?: brutto)?(?: pro (Monat|Jahr))?:?\s*(\d{1,4},\d{2})\s*(?:€|EUR)"
                   r"(?:\s*(?:pro |/\s*)(Monat|Jahr))?", t, _I))
    if m:
        wert = zahl(m.group(2))
        einheit = (m.group(1) or m.group(3) or "").lower()
        if wert:
            if einheit == "jahr" or (not einheit and wert > 40):
                v["gp_monat_brutto"] = round(wert / 12, 4)
            else:
                v["gp_monat_brutto"] = wert
    m = re.search(rf"({_D})\s+({_B})\s+(?:Einmalbonus|Sofortbonus|Neukundenbonus|Bonus)", t, _I)
    if m:
        v["bonus_datum"], v["bonus_eur"] = datum(m.group(1)), zahl(m.group(2))
    else:
        b = (_betrag(rf"(?:Sofortbonus|Neukundenbonus|Einmalbonus|Wechselbonus)\*?:?\s*({_B})\s*(?:€|EUR)", t)
             or _betrag(rf"Bonus für Strom in Höhe von\s*({_B})", t))
        if b:
            v["bonus_eur"] = b
            bd = _erstes(rf"(?:Bonus[^\n]{{0,80}}?(?:am|zum)\s+({_D}))|(?:Bonus wird am\s+({_D}))", t)
            if bd:
                v["bonus_datum"] = datum(bd)
    pg = _erstes(rf"Preisgarantie[^\n]{{0,30}}?bis(?: zum)?\s*({_D})", t)
    if pg:
        v["preisgarantie_bis"] = datum(pg)
    else:
        mon = _erstes(r"Preisgarantie[^\n\d]{0,40}?(\d{1,2})\s*Monate", t)
        if mon:
            v["preisgarantie_monate"] = int(mon)
    if re.search(r"eingeschränkte preisgarantie|mit ausnahme der (?:mehrwert|umsatz)steuer|ausgenommen sind änderungen",
                 t, _I):
        v["preisgarantie_steuern_ausgenommen"] = True
    lz = _erstes(r"(?:Vertragslaufzeit|Mindestlaufzeit|Erstlaufzeit)[^\n\d]{0,30}?(\d{1,2})\s*Monat", t)
    if lz:
        v["laufzeit_monate"] = int(lz)
    elif v.get("tarif") and re.search(r"\b(12|24)\b", v["tarif"]):
        v["laufzeit_monate"] = int(re.search(r"\b(12|24)\b", v["tarif"]).group(1))
        v["laufzeit_geschaetzt"] = True
    m = (re.search(r"Kündigungsfrist[^\n\d]{0,30}?(\d{1,2})\s*(Monat|Woche)", t, _I)
         or re.search(r"(\d{1,2})\s*(Monat)e?\s+vor\s+Ende\s+des\s+Vertrags", t, _I))
    if m:
        v["kuendigungsfrist_monate"] = int(m.group(1)) if m.group(2).lower().startswith("monat") \
            else round(int(m.group(1)) / 4.345, 2)
    nk = _erstes(rf"Nächstmögliche[rs]? Kündigungs(?:datum|termin):?\s*({_D})", t)
    if nk:
        v["naechste_kuendigung"] = datum(nk)
    ab = _betrag(rf"Abschlagsbetrag brutto:?\s*({_B})", t)
    if ab:
        v["abschlag_eur"] = ab
    if re.search(r"Abschlag ändern", t, _I):
        m = re.search(r"^\s*(\d{2,4}(?:,\d{2})?)\s*€\s*$", t, re.M)
        if m:
            v["abschlag_eur"] = zahl(m.group(1))
        emp = _betrag(rf"Abschlagsempfehlung[^\d\n]{{0,25}}({_B})", t)
        if emp:
            v["abschlag_empfehlung"] = emp
    jv = _erstes(r"(?:erwarteten |Vorauss\. )?Jahresverbrauch(?: HT)?(?: von)?:?\s*(\d{1,3}(?:\.\d{3})*|\d+)\s*kWh", t)
    if jv:
        v["jahresverbrauch_kalk"] = zahl(jv)
    gj = _betrag(rf"Gesamtpreis pro Jahr\s+({_B})", t)
    if gj:
        v["gesamtpreis_jahr"] = gj
    vn = _erstes(r"Vertrags-?(?:nummer|nr\.?):?\s*([A-Za-z0-9-]*\d[A-Za-z0-9-]{3,})", t)
    if vn:
        v["vertragsnummer"] = vn
    kn = _erstes(r"Kunden-?(?:nummer|nr\.?):?\s*([A-Za-z0-9/-]*\d[A-Za-z0-9/-]{3,})", t)
    if kn:
        v["kundennummer"] = kn
    wichtig = {"ap_ct_brutto", "tarif", "gp_monat_brutto", "preisgarantie_bis", "preisgarantie_monate"}
    if not (wichtig & set(v)):
        return None
    return v


def _vortag(iso_tag: str | None) -> str | None:
    if not iso_tag:
        return None
    return (dt.date.fromisoformat(iso_tag) - dt.timedelta(days=1)).isoformat()


def ablesebestaetigung(t: str) -> list[dict[str, Any]]:
    """Bestätigung eines Ableseportals: je Zählwerk Energieart, Zählernummer (teils mit *), OBIS-Kennzahl und Stand."""
    tag = datum(_erstes(rf"Ablesedatum:?\s*({_D})", t))
    if not tag:
        return []
    aus = []
    for m in re.finditer(rf"Energieart:?\s*(Strom|Wasser)\s+Z[äa]hlernummer:?\s*([0-9A-Z*]{{3,20}})([^\n]*)\n\s*"
                         r"Z[äa]hlerstand:?\s*(\d[\d.]*(?:,\d+)?)", t, _I):
        z = {"datum": tag, "stand": zahl(m.group(4)), "zaehler": m.group(2), "art": "kunde",
             "einheit": "m³" if m.group(1).lower() == "wasser" else "kWh"}
        obis = _erstes(r"\b([12]\.8\.\d)\b", m.group(3))
        if obis:
            z["obis"] = obis
        aus.append(z)
    return aus


def _staende_spalten(t: str) -> list[dict[str, Any]]:
    """Wasserrechnung mit mehreren Zeiträumen nebeneinander (abgelesen bis Dezember, Rest des Jahres gerechnet)."""
    m = re.search(rf"((?:{_D}\s*[-–]\s*{_D}\s+){{2,4}})[\s\S]{{0,200}}?Z[äa]hlerstand alt\s+((?:{_Z}\s*m³\s*){{2,4}})"
                  rf"[\s\S]{{0,60}}?Z[äa]hlerstand neu\s+((?:{_Z}\s*m³\s*){{2,4}})", t, _I)
    if not m:
        return []
    zeiten = re.findall(rf"({_D})\s*[-–]\s*({_D})", m.group(1))
    alt, neu = ([zahl(x) for x in re.findall(rf"({_Z})\s*m³", g)] for g in (m.group(2), m.group(3)))
    if not len(zeiten) == len(alt) == len(neu):
        return []
    nr = _erstes(r"Z[äa]hlernummer:?\s*([0-9A-Z]{5,16})", t)
    aus = [{"datum": _vortag(datum(zeiten[0][0])), "stand": alt[0], "zaehler": nr, "einheit": "m³"}]
    gerechnet = re.search(r"rechnerisch ermittelt", t[m.end():m.end() + 300], _I)
    for i, (_, bis) in enumerate(zeiten):
        z = {"datum": datum(bis), "stand": neu[i], "zaehler": nr, "einheit": "m³"}
        if gerechnet:
            z["art"] = "geschaetzt" if i == len(zeiten) - 1 else "abgelesen"
        aus.append(z)
    return aus


def einspeise_staende(t: str) -> list[dict[str, Any]]:
    """Stände des Zählwerks 2.8.0 aus einer Einspeiseabrechnung („Zeitraum, Stand alt, Stand neu, Differenz“)."""
    t = re.sub(r"\bi?O\s?kWh", "0 kWh", t)
    nr = _erstes(r"Z[äa]hlernummer:?\s*([0-9A-Z]{6,16})", t)
    rechnerisch = _erstes(r"\*\s?(\d{2})\s+rechnerisch ermittelt", t)
    aus: list[dict[str, Any]] = []
    for m in re.finditer(rf"({_D})\s*[-–]\s*({_D})\s+({_Z})\s*kWh\s+({_Z})\s*kWh\s+({_Z})\s*kWh(?:\s+(\d{{2}})\s?\*)?", t):
        von, bis = datum(m.group(1)), datum(m.group(2))
        alt, neu, diff = zahl(m.group(3)), zahl(m.group(4)), zahl(m.group(5))
        if not von or not bis or alt is None or neu is None or diff is None or abs(neu - alt - diff) > 1.5:
            continue
        ende = {"datum": bis, "stand": neu, "zaehler": nr, "einheit": "kWh", "obis": "2.8.0"}
        if m.group(6):
            ende["art"] = "geschaetzt" if m.group(6) == rechnerisch else "abgelesen"
        if not any(z["datum"] == _vortag(von) for z in aus):
            aus.append({"datum": _vortag(von), "stand": alt, "zaehler": nr, "einheit": "kWh", "obis": "2.8.0"})
        aus.append(ende)
    return aus


def zaehlerstaende(t: str) -> list[dict[str, Any]]:
    """Zählerstände mit Datum: Tabellen (Zähler, Zeitraum, Anfangs-/Endstand), GWS-Blöcke, Portalansichten."""
    aus: list[dict[str, Any]] = []
    ablesung = ablesebestaetigung(t)
    if ablesung:
        return ablesung
    for m in re.finditer(rf"\b([0-9A-Z]{{6,16}})\s+(?:Einfachtarif|ET|HT|Eintarif)\s+({_D})\s*[-–]?\s*({_D})\s+"
                         rf"({_Z})(?:\s*kWh)?(?:\s*\(\d+\))?\s+({_Z})(?:\s+{_Z}\s+\d{{1,3}}\s+([AKSH])\b)?", t):
        nr = m.group(1)
        if not re.search(r"\d", nr):
            continue
        # Der Anfangsstand gilt zu Beginn des ersten Tags, also am Ende des Vortags
        aus.append({"datum": _vortag(datum(m.group(2))), "stand": zahl(m.group(4)), "zaehler": nr, "einheit": "kWh"})
        ende = {"datum": datum(m.group(3)), "stand": zahl(m.group(5)), "zaehler": nr, "einheit": "kWh"}
        # Ableseart in der Tabelle: A Netzbetreiber/Versorger, K Kunde, S maschinelle Schätzung, H Hochrechnung
        if m.group(6):
            ende["art"] = {"A": "abgelesen", "K": "kunde"}.get(m.group(6), "geschaetzt")
        aus.append(ende)
    if not aus:
        aus += _staende_spalten(t)
    if not aus:
        for einheit in ("kWh", "m³"):
            alt = _erstes(rf"Z[äa]hlerstand alt\s+({_Z})\s*{einheit}", t)
            neu = _erstes(rf"Z[äa]hlerstand neu\s+({_Z})\s*{einheit}", t)
            if not (alt and neu):
                continue
            von, bis = None, None
            m = re.search(rf"\(({_D})\s*-\s*({_D})\)", t)
            if m:
                von, bis = datum(m.group(1)), datum(m.group(2))
            if not bis:
                von, bis = _zeitraum(t)
            nr = _erstes(r"Z[äa]hlernummer:?\s*([0-9A-Z]{5,16})", t)
            if von:
                aus.append({"datum": _vortag(von), "stand": zahl(alt), "zaehler": nr, "einheit": einheit})
            if bis:
                aus.append({"datum": bis, "stand": zahl(neu), "zaehler": nr, "einheit": einheit})
    for m in re.finditer(rf"({_D})\s+(?:Ihnen|Netzbetreiber|uns|Kunde)\s+({_Z})", t):
        st = zahl(m.group(2))
        if st and st > 10:
            aus.append({"datum": datum(m.group(1)), "stand": st, "zaehler": None, "einheit": "kWh"})
    gesehen = set()
    eindeutig = []
    for z in aus:
        schluessel = (z["datum"], z["stand"], z["einheit"], z.get("obis"))
        if z["datum"] and z["stand"] is not None and schluessel not in gesehen:
            gesehen.add(schluessel)
            eindeutig.append(z)
    return eindeutig


# ---------------------------------------------------------------- Einspeisung, Wasser, Gas

def einspeisung(t: str) -> dict[str, Any] | None:
    tl = t.lower()
    if not (re.search(r"einspeisung", tl) and re.search(r"verg(?:ü|u)tung|einspeisez[äa]hler|abrechnung einspeisung|"
                                                        r"ihre einspeisung", tl)):
        return None
    von, bis = _zeitraum(t)
    e: dict[str, Any] = {"von": von, "bis": bis}
    m = re.search(rf"(?<![A-Za-zäöü])Strom\s+({_Z})\s*kWh\s+-?({_B})\s*EUR", t)
    if m:
        e["kwh"], e["betrag"] = zahl(m.group(1)), zahl(m.group(2))
    preise = []
    for m in re.finditer(rf"({_Z})\s*kWh\s+(0,\d{{2,5}})\s*EUR/\s*kWh\s+-?({_Z})\s*EUR\s*<?\s*Verg", t, _I):
        preise.append({"kwh": zahl(m.group(1)), "ct": round((zahl(m.group(2)) or 0) * 100, 3),
                       "betrag": abs(zahl(m.group(3)) or 0)})
    if preise:
        e["preise"] = preise
        if not e.get("kwh"):
            e["kwh"] = sum(p["kwh"] or 0 for p in preise)
    if not e.get("betrag") and preise:
        e["betrag"] = round(sum(p["betrag"] for p in preise), 2)
    ust = _erstes(rf"Strom netto:?\s*-?{_Z}\s*EUR\s*USt\.?\s*(\d+)\s*%", t)
    if ust is not None:
        e["ust"] = int(ust)
    e["abschlag_neu"] = _betrag(rf"Neuer monatlicher Abschlagsbetrag\s*-?({_B})", t)
    zahlen = _betrag(rf"Zu zahlender Betrag\s+({_B})", t)
    if zahlen:
        e["ergebnis"] = zahlen
    kwp = _betrag(r"Installierte Leistung:?\s*(\d{1,3},\d{1,3})\s*kW", t)
    if kwp:
        e["kwp"] = kwp
    ibn = _erstes(rf"[I1l]BN\s+({_D})", t)
    if ibn:
        e["inbetriebnahme"] = datum(ibn)
    if not e.get("kwh"):
        return None
    return {k: v for k, v in e.items() if v is not None}


def wasser(t: str) -> dict[str, Any] | None:
    tl = t.lower()
    if not re.search(r"schmutzwasser|wassergeb[üu]hr|trinkwasser|wasserverbrauch", tl):
        return None
    von, bis = _zeitraum(t)
    w: dict[str, Any] = {"von": von, "bis": bis}
    m = re.search(rf"(?<![A-Za-zäöüß])Wasser\s+({_Z})\s*m³\s+({_B})\s*EUR", t)
    if m:
        w["m3"], w["wasser_brutto"] = zahl(m.group(1)), zahl(m.group(2))
    m = re.search(rf"Schmutzwasser\s+({_Z})\s*m³\s+({_B})\s*EUR", t)
    if m:
        w["schmutz_m3"], w["schmutzwasser"] = zahl(m.group(1)), zahl(m.group(2))
        w.setdefault("m3", w["schmutz_m3"])
    m = re.search(rf"Niederschlagswasser\s+({_Z})\s*m[²³]?\s+({_B})\s*EUR", t)
    if m:
        w["niederschlag_m2"], w["niederschlag"] = zahl(m.group(1)), zahl(m.group(2))
    if not w.get("m3"):
        k = _betrag(rf"Abrechnungszeitraum \(\d+ Tage\) beträgt\s+({_Z})\s*m³", t)
        if k:
            w["m3"] = k
    if not w.get("m3"):
        return None
    w["gesamt"] = (_betrag(rf"Geb[üu]hren der Gemeinde [A-Za-zäöüß]+\s+({_B})", t)
                   or round(sum(w.get(k) or 0 for k in ("wasser_brutto", "schmutzwasser", "niederschlag")), 2) or None)
    p = _betrag(rf"{_Z}\s*m³\s+(\d,\d{{2,4}})\s*EUR/\s*m³", t)
    if p:
        w["preis_m3_netto"] = p
    pb = _betrag(r"Verbrauchspreis\s+(\d,\d{2,4})\s*EUR/\s*m", t)
    if pb:
        w["preis_m3_brutto"] = pb
    vp = _betrag(r"Verrechnungspreis\s+(\d{1,4},\d{2,4})\s*EUR/Jahr", t)
    if vp:
        w["grund_jahr_brutto"] = vp
    ns = _betrag(r"(\d,\d{2})\s*EUR/m[²³?]?/Jahr", t)
    if ns:
        w["niederschlag_m2_jahr"] = ns
    if w.get("schmutzwasser") and w.get("schmutz_m3"):
        w["schmutz_m3_preis"] = round(w["schmutzwasser"] / w["schmutz_m3"], 3)
    w["abschlag_neu"] = _betrag(rf"Neuer monatlicher Abschlagsbetrag(?: \(brutto\))?\s+({_B})", t)
    guthaben = _betrag(rf"Ihr Guthaben\s+({_B})", t)
    nach = _betrag(rf"Zu zahlender Betrag\s+({_B})", t)
    if guthaben:
        w["ergebnis"] = -guthaben
    elif nach:
        w["ergebnis"] = nach
    vorjahr = _betrag(rf"Vorjahresverbrauch:?\s*({_Z})\s*m³", t)
    if vorjahr:
        w["vorjahr_m3"] = vorjahr
    nr = _erstes(r"Z[äa]hlernummer:?\s*([0-9A-Z]{4,16})", t)
    if nr:
        w["zaehler"] = nr
    return {k: v for k, v in w.items() if v is not None}


def gas(t: str) -> dict[str, Any] | None:
    tl = t.lower()
    if not ist_gas(tl):
        return None
    von, bis = _zeitraum(t)
    g: dict[str, Any] = {"von": von, "bis": bis}
    kwh = _betrag(r"gesamter Erdgasverbrauch\s+(\d{1,3}(?:\.\d{3})*)(?:,\d+)?\s*kWh", t)
    if not kwh:
        summe = 0.0
        for m in re.finditer(r"Verbrauch\s+[\d.,]+\s*m³\s+[\d,]+\s+[\d,]+\s*kWh/m³\s+(\d{1,3}(?:\.\d{3})*),\d+\s*kWh", t):
            summe += zahl(m.group(1)) or 0
        kwh = summe or None
    g["kwh"] = kwh
    g["brutto"] = _betrag(rf"(?:Ihr )?Rechnungsbetrag\s+({_B})", t)
    g["abschlag_neu"] = _betrag(rf"Abschlagsbetrag für Erdgas beträgt\s+({_B})", t)
    g["schluss"] = bool(re.search(r"schlussrechnung|schlussabrechnung", tl))
    if not g.get("kwh") or not g.get("brutto"):
        return None
    return {k: v for k, v in g.items() if v is not None}


# ---------------------------------------------------------------- Grundsteuer, Abfall, KfW

def grundsteuer(t: str, titel: str = "") -> dict[str, Any] | None:
    g: dict[str, Any] = {}
    g["jahresbetrag"] = (_betrag(rf"Jahresbetrag[^\n\d]{{0,30}}({_B})", t)
                         or _betrag(rf"Grundsteuer\s*B?\s*(?:für das (?:Kalender)?jahr \d{{4}})?:?\s+({_B})\s*(?:€|EUR)", t))
    hs = _erstes(r"Hebesatz[^\n\d]{0,15}(\d{2,4})\s*(?:v\.\s*H\.|%)", t)
    g["hebesatz"] = int(hs) if hs else None
    g["messbetrag"] = _betrag(rf"(?:Steuer)?[Mm]essbetrag[^\n\d]{{0,25}}({_B})", t)
    g["grundsteuerwert"] = _betrag(rf"Grundsteuerwert[^\n\d]{{0,30}}({_Z})\s*(?:€|EUR)", t)
    g["flaeche"] = _betrag(rf"(?:Grundstücksfläche|Fläche des Grundstücks|Fläche)[^\n\d]{{0,20}}({_Z})\s*m²", t)
    g["bodenrichtwert"] = _betrag(rf"Bodenrichtwert[^\n\d]{{0,20}}({_Z})\s*(?:€|EUR)\s*/\s*m²", t)
    g["quartal"] = _betrag(rf"15\.0?2\.\s*(?:\d{{4}})?\s+({_B})", t)
    jahr = _erstes(r"(?:für|ab)\s+(?:das\s+)?(?:Kalender)?[Jj]ahr\s+(20\d{2})", t)
    g["jahr"] = int(jahr) if jahr else None
    if not g["jahresbetrag"] and g["quartal"]:
        g["jahresbetrag"] = round(g["quartal"] * 4, 2)
    if not any(g.get(k) for k in ("jahresbetrag", "messbetrag", "grundsteuerwert")):
        return None
    g["art"] = ("wertbescheid" if g.get("grundsteuerwert") and not g.get("jahresbetrag")
                else "messbescheid" if g.get("messbetrag") and not g.get("jahresbetrag") else "bescheid")
    return {k: v for k, v in g.items() if v is not None}


def abfall(t: str, titel: str = "") -> dict[str, Any] | None:
    a: dict[str, Any] = {}
    m = re.search(rf"Endabrechnung f[üu]r (20\d{{2}})\s+({_B})", t, _I)
    if m:
        a["jahr"], a["betrag"] = int(m.group(1)), zahl(m.group(2))
    m = re.search(rf"Vorauszahlung f[üu]r (20\d{{2}})\s+({_B})", t, _I)
    if m:
        a["vorauszahlung_jahr"], a["vorauszahlung"] = int(m.group(1)), zahl(m.group(2))
    einzel = _betrag(rf"zu zahlende Geb[üu]hr\s*(?:EUR)?\s*({_B})", t)
    if einzel:
        a["einzelgebuehr"] = einzel
    if not a:
        return None
    return a


def kfw(t: str) -> dict[str, Any] | None:
    flach = re.sub(r"-\s*\n\s*", "", t)
    flach = re.sub(r"\s+", " ", flach)
    k: dict[str, Any] = {}
    k["zuschuss_max"] = _betrag(rf"Zuschuss in Höhe von (?:maximal |bis zu )?({_B})\s*EUR", flach)
    frist = _erstes(rf"Spätestens muss die Einreichung der Rechnungen am\s*({_D})", flach)
    if frist:
        k["frist_rechnungen"] = datum(frist)
    k["monate_nach_rechnung"] = int(_erstes(r"innerhalb von (\d{1,2}) Monaten ab dem", flach) or 0) or None
    art = _erstes(r"Zuschuss:?\s*([A-ZÄÖÜa-zäöü][^()\n]{5,60})\s*\(\d{3}\)", flach)
    if art:
        k["programm"] = art.strip()
    if not k.get("zuschuss_max") and not k.get("frist_rechnungen"):
        return None
    return {x: y for x, y in k.items() if y is not None}


# ---------------------------------------------------------------- Finanzguru, Vorsorge

def finanzguru(t: str) -> list[dict[str, Any]]:
    """„Im Mai fällig“-Liste der Finanzguru-Mail: Name, Rhythmus, Tag, Betrag."""
    aus = []
    zeilen = [z.strip() for z in t.splitlines() if z.strip()]
    for i, z in enumerate(zeilen):
        m = re.fullmatch(r"(jährlich|halbjährlich|vierteljährlich|monatlich|alle \d+ Monate|zweimonatlich)\s+am\s+"
                         r"(\d{1,2}\.\d{1,2}\.)", z, _I)
        if not m or i == 0 or i + 1 >= len(zeilen):
            continue
        betrag = re.fullmatch(rf"-?\s*({_B})\s*€", zeilen[i + 1])
        if not betrag:
            continue
        aus.append({"name": zeilen[i - 1].rstrip("?").strip(), "fraglich": zeilen[i - 1].endswith("?"),
                    "rhythmus": m.group(1).lower(), "tag": m.group(2), "betrag": zahl(betrag.group(1))})
    return aus


def vorsorge_typen(titel: str, text: str) -> list[str]:
    """Welche Vorsorgedokumente vorliegen – nur am Titel oder an der Überschrift erkannt, Inhalte bleiben außen vor."""
    kopf = text[:700].lower()
    t = titel.lower()
    gefunden = []
    for p in VORSORGE_PUNKTE:
        # Überschrift: kurze Zeile, die mit dem Begriff beginnt („Testament“, „Unsere Vorsorgevollmacht“) –
        # keine Zusammensetzungen wie „Testament-Ordner“ oder „Testamentsvollstreckung“
        if re.search(p["muster"], t) or re.search(
                rf"^\s*(?:(?:mein|meine|unser|unsere|gemeinschaftliches|notarielles|eigenhändiges)\s+){{0,2}}"
                rf"(?:{p['muster']})\b(?![-–])[^\n]{{0,50}}$", kopf, re.M):
            gefunden.append(p["id"])
    if re.search(r"testamentsvollstreck|erbschein|nachlass|\berbe\b|\berben\b|erbfall|erbengemeinschaft", t + " " + kopf):
        gefunden.append("erbfall")
    return gefunden


ARTEN = {
    "strom": "Stromrechnung", "vertrag": "Stromvertrag", "einspeisung": "Einspeisung", "wasser": "Wasser & Abwasser",
    "gas": "Gas", "grundsteuer": "Grundsteuer", "abfall": "Abfall", "kfw": "Förderung", "finanzguru": "Finanzguru",
    "vorsorge": "Vorsorge", "zaehler": "Zählerstand",
}


def beleg_lesen(dok: dict[str, Any]) -> dict[str, Any]:
    """Ein Dokument (Titel, Text, Datum) auswerten. Liefert nur, was sicher erkannt wurde."""
    titel = str(dok.get("titel") or "")
    text = normalisieren(str(dok.get("text") or ""))
    tl = text.lower()
    kopf = (titel + "\n" + text[:2500]).lower()
    b: dict[str, Any] = {"lieferant": lieferant(text, titel), "datum": belegdatum(text) or dok.get("datum"),
                         "arten": []}
    sparten: dict[str, Any] = {}
    e = einspeisung(text)
    if e:
        sparten["einspeisung"] = e
    else:
        s = strom_rechnung(text)
        if s:
            sparten["strom"] = s
        g = gas(text)
        if g:
            sparten["gas"] = g
    w = wasser(text)
    if w:
        sparten["wasser"] = w
    if sparten:
        b["sparten"] = sparten
        b["arten"] += list(sparten)
    gasbeleg = ist_gas(tl)
    if not e and not gasbeleg:
        v = vertrag_lesen(text, titel)
        if v and (re.search(r"strom|kwh", tl) or b.get("lieferant")):
            b["vertrag"] = v
            b["arten"].append("vertrag")
    if e:
        zs = einspeise_staende(text)
        if zs:
            b["zaehler"] = zs
    elif not gasbeleg:
        zs = zaehlerstaende(text)
        if not w and not ablesebestaetigung(text):
            zs = [z for z in zs if z["einheit"] == "kWh"]
        if zs:
            b["zaehler"] = zs
            if not sparten:
                b["arten"].append("zaehler")
    if "grundsteuer" in kopf:
        gs = grundsteuer(text, titel)
        if gs:
            b["grundsteuer"] = gs
            b["arten"].append("grundsteuer")
    if re.search(r"abfallgeb[üu]hr|abfallwirtschaft|wertstoffhof|m[üu]llgeb[üu]hr", kopf):
        a = abfall(text, titel)
        if a:
            b["abfall"] = a
            b["arten"].append("abfall")
    if "kfw" in kopf and "zuschuss" in tl:
        k = kfw(text)
        if k:
            b["kfw"] = k
            b["arten"].append("kfw")
    if "finanzguru" in kopf or re.search(r"verträge buchen|fällige verträge", kopf):
        fg = finanzguru(text)
        if fg:
            b["finanzguru"] = fg
            b["arten"].append("finanzguru")
    if re.search(r"(?:§\s*|\b)14\s?a\b", tl) and re.search(r"modul\s*1|modul1", tl):
        b["paragraph14a"] = {"modul": 1, "waermepumpe": "wärmepumpe" in tl}
        b["arten"].append("paragraph14a")
    vs = vorsorge_typen(titel, text)
    if vs:
        b["vorsorge"] = vs
        b["arten"].append("vorsorge")
    return b


def relevant(beleg: dict[str, Any]) -> bool:
    return bool(beleg.get("arten"))
