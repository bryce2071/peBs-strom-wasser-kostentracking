"""Logik-Module ohne Home Assistant laden: das Paket wird ohne __init__.py (HA-Teil) registriert."""

from __future__ import annotations

import sys
import types
from pathlib import Path

PAKET = Path(__file__).resolve().parents[1] / "custom_components" / "pebs_strom_wasser"

_cc = sys.modules.get("custom_components") or types.ModuleType("custom_components")
_cc.__path__ = [str(PAKET.parent)]  # type: ignore[attr-defined]
sys.modules["custom_components"] = _cc
_pv = types.ModuleType("custom_components.pebs_strom_wasser")
_pv.__path__ = [str(PAKET)]  # type: ignore[attr-defined]
sys.modules["custom_components.pebs_strom_wasser"] = _pv

HEUTE = "2026-12-05"

# Erfundene Beispieltexte im Aufbau typischer Versorgerdokumente (keine echten Daten)
SCHLUSSRECHNUNG = """Stadtwerke Musterstadt
Rechnungsdatum: 14.04.2025
Schlussrechnung Strom
Abrechnungszeitraum vom 01.01.2025 bis 31.03.2025
Zählernummer 1ABC0012345678
1ABC0012345678 Einfachtarif 01.01.2025 - 31.03.2025 1.200 5.000
Strom 3.800 kWh 1.444,00 EUR
Verbrauchspreis 3.800 kWh 0,2900 EUR/ kWh
Verbrauchspreis 0,3451000 EUR/kWh
Fester Leistungspreis 100,00 EUR/Jahr
Verrechnungspreis 20,00 EUR/Jahr
Zu zahlender Betrag 45,67
"""

JAHRESRECHNUNG = """Ostrom GmbH
Deine Stromrechnung
Rechnungsdatum: 15.05.2026
Abrechnungszeitraum vom 01.04.2025 bis 31.03.2026
1ABC0012345678 ET 01.04.2025 - 31.03.2026 5.000 13.000
Stromkosten 8.000 kWh 2.003,36 € 2.384,00 €
Arbeitspreis brutto: 28,00 ct
Grundpreis brutto: 12,00 € pro Monat
Neuer monatlicher Abschlagsbetrag 220,00
Deine Nachzahlung 123,45
"""

VERTRAG = """Octopus Energy Germany
Vertragsbestätigung Strom
Tarifname: Octopus 12M Fix
Lieferbeginn: 01.09.2026
Arbeitspreis brutto: 33,50 ct/kWh
Grundpreis brutto: 12,50 € pro Monat
Sofortbonus: 120,00 €
Der Bonus wird am 31.12.2026 ausgezahlt.
Preisgarantie bis 31.08.2027
Eingeschränkte Preisgarantie
Kündigungsfrist: 1 Monat
Abschlagsbetrag brutto: 99,00 €
Jahresverbrauch: 3.500 kWh
Vertragsnummer: VN-0000123
Kundennummer: KD-99999
"""

ZAEHLER_PORTAL = """Kundenportal
Zählerstände Strom
15.11.2026 Ihnen 15.500
01.09.2026 Netzbetreiber 14.000
"""

WASSER_JAHR = """Gemeindewerke Musterdorf
Jahresabrechnung Wasser
Abrechnungszeitraum vom 01.01.2023 bis 31.12.2023
Zählernummer: 12345678
Wasser 150 m³ 450,00 EUR
Schmutzwasser 150 m³ 370,50 EUR
Niederschlagswasser 120 m² 21,60 EUR
150 m³ 2,80 EUR/ m³
Verrechnungspreis 52,00 EUR/Jahr
0,18 EUR/m²/Jahr
Neuer monatlicher Abschlagsbetrag 75,00
Ihr Guthaben 12,34
Gebühren der Gemeinde Musterdorf 842,10
"""

EINSPEISUNG = """Stadtwerke Musterstadt
Abrechnung Einspeisung
Abrechnungszeitraum vom 01.01.2025 bis 31.12.2025
Installierte Leistung: 9,90 kWp
IBN 15.03.2024
3.000 kWh 0,0811 EUR/ kWh -243,30 EUR < Vergütung
1.000 kWh 0,0703 EUR/ kWh -70,30 EUR < Vergütung
Strom netto: -313,60 EUR USt. 0 %
Neuer monatlicher Abschlagsbetrag -26,00
"""

GRUNDSTEUER = """Gemeinde Musterdorf
Grundsteuerbescheid für das Kalenderjahr 2025
Hebesatz: 250 %
Steuermessbetrag 88,40 EUR
Jahresbetrag Grundsteuer B 221,00 EUR
Fälligkeiten: 15.02. 55,25
"""

KFW = """KfW Zusage
Zuschuss: Heizungsförderung für Privatpersonen - Wohngebäude (458)
Wir gewähren Ihnen einen Zuschuss in Höhe von maximal 12.345,00 EUR.
Sie müssen die Rechnungen innerhalb von 6 Monaten ab dem Datum der letzten Rechnung einreichen.
Spätestens muss die Einreichung der Rechnungen am 30.06.2027 erfolgen.
"""

FINANZGURU = """dein@finanzguru.de
Deine Finanzguru Vorschau
Im Februar fällig
Grundsteuer Gemeinde Musterdorf
vierteljährlich am 15.2.
- 55,25 €
Grundsteuer Gemeinde Musterdorf
vierteljährlich am 15.2.
- 12,10 €
Rundfunkbeitrag ARD ZDF?
vierteljährlich am 15.2.
- 55,08 €
"""
