/* peBs Strom & Wasser – Karten (werden von der Integration ausgeliefert, keine Dashboard-Ressource nötig)
 * custom:pebs-strom-wasser-karte – rund ums Haus: Überblick, Strom, Heizung & PV, Wasser, Grundsteuer & Abgaben, Fristen.
 * custom:pebs-vorsorge-karte – Erbe & Vorsorge (eigene Karte ab 1.11.0, vorher ein Bereich der Haus-Karte).
 * custom:pebs-paperless-ordnung-karte – Paperless-Ordnung (eigene Karte ab 1.11.0, vorher Bereich „Ordnung“).
 * Alle drei holen dieselben Daten per Dienst pebs_strom_wasser.daten; Eingaben gehen über die Dienste der Integration.
 */

const VERSION = "1.21.2";
const DOMAIN = "pebs_strom_wasser";
const HERKUNFT = "peBs Strom & Wasser";
const ASSISTENT = "pebs_assistent";
// Paperless aufräumen lassen (ab 1.15.0): was Claude je Befund erledigt – Rückfrage vor dem Start
const PL_FRAGE = {
  tags: (n) => `Claude vergibt ${n} Dokument${n === 1 ? "" : "en"} passende Tags – nur vorhandene, es kommt nur etwas dazu. Neue Tags schlägt Claude nur vor; die legst du hier mit „Übernehmen“ an.`,
  korrespondent: (n) => `Claude ordnet ${n} Dokument${n === 1 ? "" : "en"} den Absender zu – vorhandene Korrespondenten zuerst, neue nur bei eindeutigem Absender (mit Zuweisung „Automatisch“). Nichts wird überschrieben; eigene Fotos oder Notizen ohne Absender schlägt Claude zum „So lassen“ vor.`,
  dokumenttyp: (n) => `Claude ordnet ${n} Dokument${n === 1 ? "" : "en"} einen vorhandenen Dokumenttyp zu. Nichts wird überschrieben; neue Typen schlägt Claude nur vor.`,
  titel: (n) => `Claude gibt ${n} Dokument${n === 1 ? "" : "en"} einen sprechenden Titel (Absender, Art, Zeitraum).`,
  datum: (n) => `Claude liest bei ${n} Dokument${n === 1 ? "" : "en"} das Ausstellungsdatum aus dem Text und trägt es ein, wenn es eindeutig ist.`,
  posteingang: (n) => `Claude ergänzt bei ${n} Dokument${n === 1 ? "" : "en"} im Posteingang, was fehlt (Korrespondent, Typ, Tags, Titel). Vorhandenes bleibt; danach nimmt Home Assistant sie von selbst aus dem Posteingang.`,
  doppel: (n) => `Claude vergleicht ${n} Gruppe${n === 1 ? "" : "n"} möglicher Doppel am Inhalt und schlägt vor, welches Dokument bleibt. Gelöscht wird erst, wenn du hier „Übernehmen“ drückst.`,
};
const PL_OFFEN = ["geplant", "faellig", "laeuft"];
// Von Hand zuordnen (ab 1.16.0, Dokumenttypen ab 1.17.0): Befund-Aktion → was die Karte selbst zuordnen lässt
// (pebs_assistent.paperless_auftrag mit aktion zuordnen, ab peBs Assistent 1.44.0). feld = Feld im Dienst, namen = Liste
// aus pebs_assistent.paperless_liste (namen: true); akk/dem für die Texte („einen …“, „… zuordnen“).
const PL_HAND = {
  korrespondent: { wort: "Korrespondent", akk: "Korrespondenten", dem: "dem Korrespondenten", mehrzahl: "Korrespondenten", feld: "korrespondent", namen: "korrespondenten", icon: "mdi:account-arrow-right-outline" },
  dokumenttyp: { wort: "Dokumenttyp", akk: "Dokumenttyp", dem: "dem Dokumenttyp", mehrzahl: "Dokumenttypen", feld: "dokumenttyp", namen: "dokumenttypen", icon: "mdi:file-document-edit-outline" },
};
// Namen vergleichen wie der Assistent (logik._norm) – und für die Suche zusätzlich ohne Umlaute
const plNorm = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9äöüß]+/g, " ").trim();
const plFalt = (s) => plNorm(s).replace(/ä/g, "ae").replace(/ö/g, "oe").replace(/ü/g, "ue").replace(/ß/g, "ss");
// Treffer für die Suche: gleich, beginnt so, Wortanfang, enthält, ohne Leerzeichen, alle Wörter – dann die meisten Dokumente
const plSuchen = (liste, text) => {
  const q = plFalt(text);
  if (!q) return [];
  const qk = q.replace(/ /g, "");
  const woerter = q.split(" ");
  const bewertet = [];
  for (const x of liste || []) {
    const n = plFalt(x.name);
    let rang = -1;
    if (n === q) rang = 0;
    else if (n.startsWith(q)) rang = 1;
    else if (` ${n}`.includes(` ${q}`)) rang = 2;
    else if (n.includes(q)) rang = 3;
    else if (qk.length >= 3 && n.replace(/ /g, "").includes(qk)) rang = 4;
    else if (woerter.length > 1 && woerter.every((w) => n.includes(w))) rang = 5;
    if (rang >= 0) bewertet.push([rang, x]);
  }
  return bewertet.sort((a, b) => a[0] - b[0] || (b[1].anzahl || 0) - (a[1].anzahl || 0) || String(a[1].name).localeCompare(String(b[1].name), "de")).map((e) => e[1]);
};
const BEFUND_NAMEN = { ordnung_posteingang: "Dokumente im Posteingang", ordnung_unplausibel: "Unplausibles Ausstellungsdatum", ordnung_dateiname: "Titel sieht aus wie ein Dateiname", ordnung_doppelt: "Mögliche Doppel", ordnung_ohne_typ: "Ohne Dokumenttyp", ordnung_ohne_korr: "Ohne Korrespondent", ordnung_ohne_tag: "Ohne Tag" };
const STATUS_SENSOR = "sensor.pebs_strom_wasser_status";

// Feste Farbe je Sache (Farbe folgt der Bedeutung, nie dem Rang)
const FARBEN = {
  hell: ["#257de0", "#f47230", "#00b894", "#f2a600", "#ee7fac", "#008a17", "#6a4ce2", "#ec4647"],
  dunkel: ["#338ced", "#e76624", "#00a888", "#d28e05", "#e24d8b", "#0aac23", "#9887ef", "#eb6263"],
};
const F = { strom: 0, gas: 1, wasser: 2, pv: 3, wallbox: 4, einspeisung: 5, wp: 6, steuer: 7 };
const STATUS_FARBE = { hoch: "#dc3c3d", mittel: "#f18a59", niedrig: "#2f8fd8", info: "#8a8a8a", gut: "#0aac23" };
const SCHWERE_TEXT = { hoch: "Wichtig", mittel: "Prüfen", niedrig: "Tipp", info: "Info" };
const SCHWERE_ICON = { hoch: "mdi:alert-circle", mittel: "mdi:alert", niedrig: "mdi:lightbulb-on-outline", info: "mdi:information-outline" };
const BEREICH_ICON = { strom: "mdi:lightning-bolt", energie: "mdi:solar-power-variant", wasser: "mdi:water", abgaben: "mdi:home-city", vorsorge: "mdi:shield-home", ordnung: "mdi:folder-search" };
const VORSORGE_TEXT = { gefunden: "gefunden", erledigt: "erledigt", offen: "offen", nicht_relevant: "nicht relevant" };
// Tabs der Haus-Karte. Erbe & Vorsorge und die Paperless-Ordnung haben seit 1.11.0 eigene Karten (KARTEN).
const TABS = [
  ["uebersicht", "Überblick", "mdi:view-dashboard-outline"], ["strom", "Strom", "mdi:lightning-bolt-outline"],
  ["energie", "Heizung & PV", "mdi:solar-power-variant-outline"], ["wasser", "Wasser", "mdi:water-outline"],
  ["z180", "1.8.0 Bezug", "mdi:transmission-tower-import"], ["z280", "2.8.0 Einspeisung", "mdi:transmission-tower-export"],
  ["zwasser", "Wasserzähler", "mdi:gauge"],
  ["abgaben", "Grundsteuer & Abgaben", "mdi:home-city-outline"], ["fristen", "Fristen", "mdi:calendar-clock"],
];
// Hinweise, die in die Haus-Karte gehören (wie HAUS_BEREICHE in auswertung.py)
const HAUS_BEREICHE = ["strom", "energie", "wasser", "abgaben"];
// Die drei Karten: welcher Inhalt, welche Überschrift. Die Haus-Karte hat Tabs, die beiden anderen zeigen nur ihren Bereich.
const KARTEN = {
  haus: { titel: "Strom, Wasser &amp; Haus" },
  vorsorge: { titel: "Erbe &amp; Vorsorge", tab: "vorsorge" },
  ordnung: { titel: "Paperless-Ordnung", tab: "ordnung" },
};
// Zähler-Tabs (ab 1.21.0): Wörter, Farbe und Sparte je Zählwerk
const ZAEHLER = {
  bezug: { kurz: "1.8.0", lang: "Zähler 1.8.0 (Netzbezug)", menge: "Netzbezug", einheit: "kWh", farbe: "strom", sparte: "strom", icon: "mdi:transmission-tower-import" },
  einspeisung: { kurz: "2.8.0", lang: "Zähler 2.8.0 (Einspeisung)", menge: "Einspeisung", einheit: "kWh", farbe: "einspeisung", sparte: "einspeisung", icon: "mdi:transmission-tower-export" },
  wasser: { kurz: "Wasser", lang: "Wasserzähler", menge: "Verbrauch", einheit: "m³", farbe: "wasser", sparte: "wasser", icon: "mdi:water" },
};
const MONATE = ["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"];
const TAGE = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const HERKUNFT_TEXT = { m: "gemessen", r: "rekonstruiert", s: "nach Jahreszeit geschätzt" };
const VERWANDT = [["ehegatte", "Ehepartner"], ["kind", "Kind"], ["enkel", "Enkel"], ["eltern", "Eltern"], ["klasse2", "Geschwister, Nichte, Neffe"], ["klasse3", "Sonstige"]];

const fmtEur = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR" });
const fmtEur0 = new Intl.NumberFormat("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const fmtZahl = (x, n = 2) => new Intl.NumberFormat("de-DE", { maximumFractionDigits: n }).format(x);
const leer = (x) => x === null || x === undefined || Number.isNaN(x);
const eur = (x) => (leer(x) ? "–" : fmtEur.format(x));
const eur0 = (x) => (leer(x) ? "–" : fmtEur0.format(x));
const ct = (x) => (leer(x) ? "–" : `${fmtZahl(x, 2)} ct`);
const kwh = (x) => (leer(x) ? "–" : `${fmtZahl(x, 0)} kWh`);
const m3 = (x) => (leer(x) ? "–" : `${fmtZahl(x, 0)} m³`);
const proz = (x) => (leer(x) ? "–" : `${fmtZahl(x * 100, 0)} %`);
const datum = (iso) => {
  if (!iso) return "–";
  const t = String(iso).slice(0, 10).split("-");
  return t.length === 3 ? `${t[2]}.${t[1]}.${t[0]}` : String(iso);
};
const monat = (ym) => { const [j, m] = String(ym).split("-"); return `${["Jan", "Feb", "Mär", "Apr", "Mai", "Jun", "Jul", "Aug", "Sep", "Okt", "Nov", "Dez"][Number(m) - 1] || m} ${String(j).slice(2)}`; };
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
const tageBis = (iso) => Math.round((new Date(String(iso).slice(0, 10)) - new Date(new Date().toISOString().slice(0, 10))) / 86400000);
const bruch = (s) => { if (!s) return 0; const [a, b] = String(s).split("/").map(Number); return b ? a / b : a; };
const bruchText = (s) => ({ "1/2": "½", "1/4": "¼", "3/4": "¾", "1/8": "⅛", "1/3": "⅓", "1/6": "⅙" }[s] || s);

// ------------------------------------------------------------------ Position halten (gleich in allen peBs-Karten)
// Was man antippt, bleibt beim Neuzeichnen der Karte genau an seiner Stelle auf dem Bildschirm – auch wenn sie kurz
// nachlädt (solange hält die Karte ihre Höhe). Verschwindet es (z. B. ein erledigter Eintrag), rückt das Nächste an
// seine Stelle. Zeichnet die Karte ohne Tippen neu (neue Daten), bleibt stehen, was oben im Bild ist. Rollt man selbst
// (Wischen, Mausrad, Tasten), tippt man außerhalb der Karte oder ändert sich die Größe des Bildes (Tastatur auf dem
// Handy), hält der Baustein nichts mehr fest; Elemente in einem Fenster über der Seite hält er nie. Von selbst rollt
// eine Karte nie mehr ganz nach oben: PebsPosition.zeigen(el) bringt Aufgeklapptes nur so weit ins Bild, dass sein
// Anfang zu sehen ist ({ ganz: true }: das ganze Element, wenn es passt); nur Sprünge aus einer anderen Karte dürfen
// mit { oben: true } an den oberen Rand. Erkannt werden Elemente am Merkmal (data-…, id, name, for, href; sonst Tag und
// Klassen) und ihrer Nummer darunter – so übersteht der Halt das Neuzeichnen (innerHTML).
// Einbinden: PebsPosition.anbinden(this.shadowRoot) direkt nach attachShadow; mehrfaches Anbinden schadet nicht.
class PebsPosition {
  static anbinden(wurzel) {
    if (!wurzel || typeof MutationObserver === "undefined" || typeof wurzel.addEventListener !== "function") return null;
    let p = PebsPosition.gebunden.get(wurzel);
    if (!p) {
      try {
        p = new PebsPosition(wurzel);
      } catch (_e) {
        return null; // Tests ohne echtes DOM: ohne Halt
      }
      PebsPosition.gebunden.set(wurzel, p);
    }
    return p;
  }

  // Element ins Bild bringen, ohne zu springen: nur wenn sein Anfang nicht zu sehen ist, und nur so weit wie nötig.
  static zeigen(el, { oben = false, ganz = false, glatt = true } = {}) {
    if (!el?.isConnected || typeof el.getBoundingClientRect !== "function") return;
    for (const w of [el.shadowRoot, el.getRootNode?.()]) {
      const p = w && PebsPosition.gebunden.get(w);
      if (!p) continue;
      p.loslassen(); // die Karte will selbst dorthin – nichts mehr festhalten …
      p.frei = Date.now() + 1200; // … auch nicht beim gleich folgenden Neuzeichnen
    }
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) return;
    const kopf = PebsPosition.kopf(el);
    const hoehe = window.innerHeight || document.documentElement.clientHeight || 0;
    let dy = 0;
    if (oben || r.top < kopf) dy = r.top - kopf - 8;
    else {
      // so viel vom Anfang soll zu sehen sein: ein Drittel des Bildes – mit ganz das ganze Element, wenn es passt
      const passt = ganz && r.height <= hoehe - kopf - 16;
      const anfang = passt ? r.height : Math.min(r.height, Math.max(80, (hoehe - kopf) * 0.33));
      if (r.top + anfang > hoehe) dy = Math.min(r.top + anfang - hoehe + 8, r.top - kopf - 8);
    }
    if (Math.abs(dy) >= 1) PebsPosition.rollen(el, dy, glatt);
  }

  // Unterkante der Kopfleiste von Home Assistant (Titel und Tabs) – darunter beginnt das Sichtbare
  static kopf(start) {
    let n = start;
    for (let i = 0; i < 40 && n; i += 1) {
      const host = n.getRootNode?.()?.host;
      if (!host) break;
      if (host.localName === "hui-root") {
        const r = host.shadowRoot?.querySelector(".header")?.getBoundingClientRect();
        if (r) return r.height > 0 ? Math.max(0, r.bottom) : 0;
        break;
      }
      n = host;
    }
    try {
      const h = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--header-height"));
      return Number.isFinite(h) && h > 0 ? h : 56;
    } catch (_e) {
      return 56;
    }
  }

  // Der Bereich, in dem die Karte rollt (in Home Assistant meist die ganze Seite)
  static rollbar(start) {
    for (let n = start; n;) {
      n = n.assignedSlot || n.parentElement || n.parentNode?.host || null;
      if (!n || n === document.body || n === document.documentElement) break;
      let oy = "";
      try {
        oy = getComputedStyle(n).overflowY;
      } catch (_e) {
        oy = "";
      }
      if (["auto", "scroll", "overlay"].includes(oy) && n.scrollHeight > n.clientHeight + 1) return n;
    }
    return document.scrollingElement || document.documentElement;
  }

  // Rollen; gibt den Bereich zurück und wie weit er sich (sofort) bewegt hat
  static rollen(start, dy, glatt = false) {
    const s = PebsPosition.rollbar(start);
    const vorher = s.scrollTop;
    let ruhig = false;
    try {
      ruhig = matchMedia("(prefers-reduced-motion: reduce)").matches;
    } catch (_e) {
      ruhig = false;
    }
    try {
      s.scrollBy({ top: dy, behavior: glatt && !ruhig ? "smooth" : "instant" });
    } catch (_e) {
      s.scrollTop += dy;
    }
    return { s, bewegt: s.scrollTop - vorher };
  }

  // Merkmal eines Elements, das das Neuzeichnen übersteht (leer: keins)
  static merkmal(el) {
    if (!el || el.nodeType !== 1 || !el.attributes) return "";
    const teile = [];
    for (const a of el.attributes) {
      const stark = (a.name.startsWith("data-") && !a.name.startsWith("data-pebs")) ||
        ["id", "name", "for", "href"].includes(a.name);
      if (stark && a.value.length <= 300) teile.push(`[${a.name}="${window.CSS.escape(a.value)}"]`);
    }
    if (teile.length) return el.localName + teile.join("");
    const klassen = [...(el.classList || [])].filter((k) => !/^(auf|zu|offen|aktiv|an|aus|busy|laeuft|neu|gewaehlt|markiert)$/.test(k));
    return klassen.length ? el.localName + klassen.map((k) => `.${window.CSS.escape(k)}`).join("") : "";
  }

  static global() {
    if (PebsPosition.angemeldet) return;
    PebsPosition.angemeldet = true;
    const nutzer = () => {
      const t = Date.now();
      for (const p of PebsPosition.alle) {
        if (!p.wurzel.host?.isConnected) PebsPosition.alle.delete(p); // kommt beim nächsten Tippen wieder dazu
        p.bewegt = t;
        p.loslassen();
      }
    };
    let startY = null;
    window.addEventListener("wheel", nutzer, { passive: true, capture: true });
    window.addEventListener("touchstart", (ev) => { startY = ev.touches?.[0]?.clientY ?? null; }, { passive: true, capture: true });
    window.addEventListener("touchmove", (ev) => {
      const y = ev.touches?.[0]?.clientY;
      if (startY === null || y === undefined || Math.abs(y - startY) > 10) nutzer(); // kleines Zittern beim Tippen zählt nicht
    }, { passive: true, capture: true });
    window.addEventListener("keydown", (ev) => {
      const t = ev.composedPath?.()[0];
      if (t && (t.isContentEditable || ["input", "textarea", "select"].includes(t.localName))) return;
      if (["PageDown", "PageUp", "ArrowDown", "ArrowUp", "Home", "End", " "].includes(ev.key)) nutzer();
    }, true);
    // Ein Tipp außerhalb einer Karte (auch auf die Bildlaufleiste) beendet ihren Halt
    window.addEventListener("pointerdown", (ev) => {
      const pfad = ev.composedPath?.() || [];
      for (const p of PebsPosition.alle) if (!pfad.includes(p.wurzel)) p.loslassen();
    }, { passive: true, capture: true });
    // Tastatur auf dem Handy, Drehen, anderes Fenster: das Bild ändert sich – der Browser rollt dann selbst
    window.addEventListener("resize", nutzer, { passive: true });
    window.visualViewport?.addEventListener("resize", nutzer, { passive: true });
  }

  constructor(wurzel) {
    this.wurzel = wurzel;
    this.halt = null; // nach dem Tippen: { kette, seit, ende, max, hoehe }
    this.oben = null; // ohne Tippen: was oben im Bild ist
    this.bewegt = 0;
    this.gerollt = 0;
    this.min = null;
    this.box = null;
    this.uhr = null;
    this.bild = 0;
    this.frei = 0; // bis dahin hält der Baustein nichts fest (die Karte rollt selbst, zeigen)
    const merken = (ev) => this.tippen(ev);
    wurzel.addEventListener("pointerdown", merken, true);
    wurzel.addEventListener("click", merken, true);
    wurzel.addEventListener("change", merken, true);
    wurzel.addEventListener("keydown", (ev) => { if (ev.key === "Enter" || ev.key === " ") merken(ev); }, true);
    PebsPosition.global();
    this.zeichnenAbfangen();
    this.beob = new MutationObserver(() => this.neu());
    this.beob.observe(wurzel, { childList: true, subtree: true });
  }

  // Zeichnet die Karte alles neu (wurzel.innerHTML = …), ist die neue ha-card einen Moment lang leer. Der Browser
  // rollte dann ganz nach oben. Deshalb vorher die Höhe festhalten; neu() gibt sie wieder frei.
  zeichnenAbfangen() {
    const art = typeof ShadowRoot === "undefined" ? null : Object.getOwnPropertyDescriptor(ShadowRoot.prototype, "innerHTML")
      || Object.getOwnPropertyDescriptor(window.Element?.prototype || {}, "innerHTML");
    if (!art?.set || !(this.wurzel instanceof ShadowRoot)) return;
    const p = this;
    Object.defineProperty(this.wurzel, "innerHTML", {
      configurable: true,
      get() { return art.get.call(this); },
      set(html) {
        const host = this.host;
        if (!p.min && host?.isConnected && host.style) {
          const h = host.getBoundingClientRect().height;
          if (h && PebsPosition.rollbar(host).scrollTop >= 1) {
            p.min = { alt: host.style.minHeight };
            host.style.minHeight = `${Math.round(h)}px`;
          }
        }
        art.set.call(this, html);
      },
    });
  }

  // Die neue ha-card, solange sie ihren Inhalt noch nicht zeigt (Lit zeichnet erst im nächsten Schritt)
  unfertig() {
    const k = this.wurzel.querySelector("ha-card");
    return k?.shadowRoot && !k.shadowRoot.querySelector("slot") ? k : null;
  }

  tippen(ev) {
    const jetzt = Date.now();
    if (ev.type !== "pointerdown" && this.halt && jetzt - this.halt.seit < 800) return; // schon gemerkt
    const host = this.wurzel.host;
    if (!host?.isConnected) return;
    const pfad = ev.composedPath?.() || [];
    const ziel = pfad.find((n) => n?.nodeType === 1 && n.getRootNode?.() === this.wurzel);
    const kette = [];
    for (let el = ziel; el && kette.length < 8; el = el.parentElement) {
      const k = this.eintrag(el);
      if (k) kette.push(k);
    }
    // Eindeutige Merkmale (data-…, id) zuerst: Klassen allein treffen nach dem Aufklappen leicht die nächste Zeile
    kette.sort((a, b) => b.sel.includes("[") - a.sel.includes("["));
    const oben = this.obenFinden();
    if (oben) kette.push(oben); // zur Not: was oben im Bild ist
    if (!kette.length) return;
    PebsPosition.alle.add(this);
    this.anschliessen();
    this.mindestEnde();
    this.halt = { kette, seit: jetzt, ende: jetzt + PebsPosition.FENSTER, max: jetzt + PebsPosition.MAX,
      hoehe: host.getBoundingClientRect().height || 0 };
    this.wecker();
  }

  eintrag(el) {
    const sel = PebsPosition.merkmal(el);
    if (!sel) return null;
    const r = el.getBoundingClientRect();
    if (!r.height && !r.width) return null;
    return { sel, nr: this.nummer(el, sel), top: r.top, danach: this.nachbar(el, "nextElementSibling"),
      davor: this.nachbar(el, "previousElementSibling") };
  }

  nachbar(el, richtung) {
    let n = el[richtung];
    for (let i = 0; n && i < 6; i += 1, n = n[richtung]) {
      const sel = PebsPosition.merkmal(n);
      const r = n.getBoundingClientRect();
      if (sel && (r.height || r.width)) return { sel, nr: this.nummer(n, sel), top: r.top };
    }
    return null;
  }

  nummer(el, sel) {
    try {
      return Math.max(0, [...this.wurzel.querySelectorAll(sel)].indexOf(el));
    } catch (_e) {
      return 0;
    }
  }

  finden(sel, nr) {
    try {
      return this.wurzel.querySelectorAll(sel)[nr] || null;
    } catch (_e) {
      return null;
    }
  }

  // Nach dem Neuzeichnen (MutationObserver – noch vor dem nächsten Bild)
  neu(versuch = 0) {
    const jetzt = Date.now();
    if (this.halt && jetzt > this.halt.ende) this.loslassen(false);
    const host = this.wurzel.host;
    if (!host?.isConnected) {
      this.mindestEnde();
      return;
    }
    const karte = versuch < 5 ? this.unfertig() : null;
    if (karte) { // erst messen, wenn die ha-card fertig ist – noch vor dem nächsten Bild, notfalls im nächsten
      const weiter = () => this.neu(versuch + 1);
      if (versuch < 4) Promise.resolve(karte.updateComplete).then(weiter, weiter);
      else requestAnimationFrame(weiter);
      return;
    }
    PebsPosition.alle.add(this);
    this.anschliessen(); // ab jetzt merkt sich der Baustein beim Rollen, was oben im Bild ist
    if (jetzt < this.frei) {
      // die Karte rollt gerade selbst (zeigen) – nichts festhalten
    } else if (this.halt) {
      this.halt.ende = Math.min(this.halt.max, Math.max(this.halt.ende, jetzt + PebsPosition.NACHLAUF));
      this.mindestHalten(); // erst die Höhe halten, dann messen – sonst rollt der Browser schon nach oben
      if (this.halten(this.halt.kette, true)) this.mindestEnde();
      this.wecker();
    } else if (this.oben && jetzt - this.bewegt > 400 && jetzt - this.gerollt > 200) {
      this.halten([this.oben], false); // nicht, während die Seite noch rollt (Schwung nach dem Wischen)
    }
    if (!this.halt) this.mindestEnde();
    this.oben = this.obenFinden();
  }

  halten(kette, tipp) {
    for (const k of kette) {
      let el = this.finden(k.sel, k.nr);
      let soll = k.top;
      if (!el && k.danach) el = this.finden(k.danach.sel, k.danach.nr); // das Nächste rückt an die Stelle
      if (!el && k.davor) {
        el = this.finden(k.davor.sel, k.davor.nr);
        soll = k.davor.top;
      }
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (!r.height && !r.width) continue;
      const dy = r.top - soll;
      if (Math.abs(dy) < 1) return true;
      const { s, bewegt } = PebsPosition.rollen(this.wurzel.host, dy, false);
      if (Math.abs(bewegt) >= 1 && Math.abs(el.getBoundingClientRect().top - r.top) < 0.5) {
        // bleibt beim Rollen stehen (z. B. in einem Fenster über der Seite): zurück, das Nächste versuchen
        try {
          s.scrollBy({ top: -bewegt, behavior: "instant" });
        } catch (_e) {
          s.scrollTop -= bewegt;
        }
        continue;
      }
      return true;
    }
    return !tipp;
  }

  // Was oben im Bild ist (nur wenn die Karte oben aus dem Bild ragt)
  obenFinden() {
    const host = this.wurzel.host;
    if (!host?.isConnected || typeof this.wurzel.elementFromPoint !== "function") return null;
    const kopf = PebsPosition.kopf(host);
    const h = host.getBoundingClientRect();
    if (h.top >= kopf || h.bottom <= kopf + 20) return null;
    const x = Math.min(Math.max(h.left + h.width / 2, 1), (window.innerWidth || 1) - 1);
    let el = this.wurzel.elementFromPoint(x, kopf + 12);
    for (; el && el.getRootNode?.() === this.wurzel; el = el.parentElement) {
      const k = this.eintrag(el);
      if (k) return k;
    }
    return null;
  }

  anschliessen() {
    const s = PebsPosition.rollbar(this.wurzel.host);
    if (s === this.box) return;
    const auf = s === document.scrollingElement || s === document.documentElement ? window : s;
    if (this.box) (this.box === document.scrollingElement || this.box === document.documentElement ? window : this.box)
      .removeEventListener("scroll", this.beimRollen);
    this.beimRollen = this.beimRollen || (() => {
      this.gerollt = Date.now();
      if (this.bild) return;
      this.bild = requestAnimationFrame(() => {
        this.bild = 0;
        if (!this.halt) this.oben = this.obenFinden();
      });
    });
    auf.addEventListener("scroll", this.beimRollen, { passive: true });
    this.box = s;
  }

  mindestHalten() {
    const host = this.wurzel.host;
    if (this.min || !host?.style || !this.halt?.hoehe) return;
    this.min = { alt: host.style.minHeight };
    host.style.minHeight = `${Math.round(this.halt.hoehe)}px`;
  }

  mindestEnde() {
    const host = this.wurzel.host;
    if (!this.min) return;
    if (host?.style) host.style.minHeight = this.min.alt;
    this.min = null;
  }

  wecker() {
    clearTimeout(this.uhr);
    const h = this.halt;
    if (!h) return;
    this.uhr = setTimeout(() => {
      if (this.halt === h && Date.now() >= h.ende) this.loslassen();
      else if (this.halt === h) this.wecker();
    }, Math.max(50, h.ende - Date.now() + 20));
  }

  loslassen(freigeben = true) {
    this.halt = null;
    clearTimeout(this.uhr);
    if (freigeben) this.mindestEnde();
  }
}
PebsPosition.gebunden = new WeakMap();
PebsPosition.alle = new Set();
PebsPosition.angemeldet = false;
PebsPosition.FENSTER = 2500; // so lange nach dem Tippen hält der Baustein fest …
PebsPosition.NACHLAUF = 1500; // … und nach jedem Neuzeichnen noch so lange (die Antwort des Diensts kommt später) …
PebsPosition.MAX = 10000; // … höchstens aber so lange

// ------------------------------------------------------------------ Rückmeldung beim Speichern (gleich in allen peBs-Karten)
// Der gedrückte Knopf blinkt „Wird gespeichert …“, danach steht dort „✓ Gespeichert“ oder „✗ Nicht gespeichert“ mit dem
// Grund darunter. Der Zustand hängt am Merkmal des Knopfs (Aktion, Formular, Kennung, Beschriftung) und übersteht so
// das Neuzeichnen der Karte. arbeit() meldet: false = nicht gespeichert, Text = nicht gespeichert mit Grund,
// Fehler werfen = nicht gespeichert mit Fehlertext, null = abgebrochen bzw. Rückfrage (keine Anzeige),
// alles andere = gespeichert.
class PebsSpeichern {
  constructor(wurzel) {
    this.wurzel = wurzel;
    this.stand = null;
    this.geaendert = new Set();
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(PebsSpeichern.STIL);
      wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
    } catch (e) {
      /* ohne eigenen Stil: nur der Text am Knopf wechselt */
    }
    this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
  }

  static merkmal(knopf) {
    const attr = (el) => [...el.attributes]
      .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name))
      .map((a) => `${a.name}=${a.value}`).join(",");
    const teile = [`${knopf.tagName}[${attr(knopf)}]`];
    const form = knopf.closest("form");
    if (form) {
      teile.push(`form[${attr(form)}]`);
      form.querySelectorAll('input[type="hidden"]').forEach((i) => teile.push(`${i.name}=${i.value}`));
    }
    for (let el = knopf.parentElement; el; el = el.parentElement) {
      const d = el.dataset || {};
      if (el !== form && (d.id || d.key || d.uid)) {
        teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
        break;
      }
    }
    teile.push(knopf._pebsSp ? knopf._pebsSp.text : (knopf.textContent || "").trim());
    return teile.join("|");
  }

  // arbeit ausführen und den Stand am Knopf zeigen; texte: {laeuft, ok, fehler} ersetzt die Standardtexte
  async speichern(knopf, arbeit, texte = {}) {
    if (!knopf || !knopf.isConnected) return arbeit();
    const merkmal = PebsSpeichern.merkmal(knopf);
    if (this.stand && this.stand.merkmal === merkmal && this.stand.phase === "laeuft") return undefined; // läuft schon
    this.beenden();
    const s = {
      merkmal, phase: "laeuft", grund: "",
      texte: { laeuft: "Wird gespeichert …", ok: "✓ Gespeichert", fehler: "✗ Nicht gespeichert", ...texte },
    };
    this.stand = s;
    this.anwenden();
    const beginn = Date.now();
    let ergebnis;
    let grund = "";
    try {
      ergebnis = await arbeit();
    } catch (e) {
      ergebnis = false;
      grund = String(e?.message || e || "");
    }
    if (ergebnis === null && !grund) {
      if (this.stand === s) this.beenden();
      return null;
    }
    if (typeof ergebnis === "string") grund = ergebnis;
    const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
    const rest = 450 - (Date.now() - beginn); // „Wird gespeichert …“ kurz sichtbar lassen
    if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
    if (this.stand !== s) return ergebnis;
    s.phase = ok ? "ok" : "fehler";
    s.grund = ok ? "" : grund;
    this.anwenden();
    clearTimeout(this.uhr);
    this.uhr = setTimeout(() => {
      if (this.stand === s) this.beenden();
    }, ok ? 2500 : 6000);
    return ergebnis;
  }

  anwenden() {
    const s = this.stand;
    if (!s || !this.wurzel) return;
    this.beobachter?.disconnect();
    try {
      for (const k of this.wurzel.querySelectorAll("button")) {
        const merk = k._pebsSp ? k._pebsSp.merkmal : PebsSpeichern.merkmal(k);
        if (merk === s.merkmal) this.zeigen(k, s);
      }
    } finally {
      this.beobachter?.observe(this.wurzel, { childList: true, subtree: true });
    }
  }

  zeigen(k, s) {
    if (!k._pebsSp) {
      k._pebsSp = { merkmal: s.merkmal, html: k.innerHTML, text: (k.textContent || "").trim(), phase: "" };
      this.geaendert.add(k);
    }
    if (k._pebsSp.phase === s.phase) return;
    k._pebsSp.phase = s.phase;
    k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
    k.classList.add(`pebs-sp-${s.phase}`);
    k.textContent = s.texte[s.phase];
    if (s.phase === "laeuft") k.setAttribute("aria-busy", "true");
    else k.removeAttribute("aria-busy");
    // Liegt der Knopf nach dem Neuzeichnen in einem zugeklappten Bereich, steht der Stand an dessen Überschrift
    let zu = null;
    for (let el = k.parentElement; el && el !== this.wurzel; el = el.parentElement) {
      if (el.tagName === "DETAILS" && !el.open) zu = el;
    }
    const ueberschrift = zu && zu.querySelector(":scope > summary");
    k._pebsSpMarke?.remove();
    k._pebsSpMarke = null;
    if (ueberschrift) {
      const m = document.createElement("span");
      m.className = `pebs-sp-marke pebs-sp-${s.phase}`;
      m.textContent = s.texte[s.phase];
      ueberschrift.appendChild(m);
      k._pebsSpMarke = m;
    }
    k._pebsSpGrund?.remove();
    if (s.phase === "fehler" && s.grund) {
      const g = document.createElement("span");
      g.className = "pebs-sp-grund";
      g.setAttribute("role", "alert");
      g.textContent = s.grund;
      if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
      else k.insertAdjacentElement("afterend", g);
      k._pebsSpGrund = g;
    }
  }

  beenden() {
    clearTimeout(this.uhr);
    this.stand = null;
    this.beobachter?.disconnect();
    for (const k of this.geaendert) {
      k._pebsSpGrund?.remove();
      k._pebsSpMarke?.remove();
      if (k.isConnected && k._pebsSp) {
        k.innerHTML = k._pebsSp.html;
        k.classList.remove("pebs-sp-laeuft", "pebs-sp-ok", "pebs-sp-fehler");
        k.removeAttribute("aria-busy");
      }
      delete k._pebsSp;
      delete k._pebsSpGrund;
      delete k._pebsSpMarke;
    }
    this.geaendert.clear();
  }
}
PebsSpeichern.STIL = `
  .pebs-sp-laeuft { pointer-events:none; cursor:progress; animation:pebs-sp-blinken .9s ease-in-out infinite; }
  .pebs-sp-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
  .pebs-sp-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important; }
  .pebs-sp-marke { display:inline-block; margin-left:8px; padding:1px 8px; border-radius:10px; font-size:.78rem; font-weight:600; vertical-align:middle; }
  .pebs-sp-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
  @keyframes pebs-sp-blinken { 50% { opacity:.35; } }
  @media (prefers-reduced-motion: reduce) { .pebs-sp-laeuft { animation:none; opacity:.6; } }
`;

// ------------------------------------------------------------------ Animierter Aktualisieren-Knopf (gleich in allen peBs-Karten)
// Knöpfe, die Daten neu holen, tragen data-pebs-ak. Gedrückt dreht sich das ⟳, ein Lichtstreifen läuft über den Knopf und
// dort steht „Wird aktualisiert …“; danach steht kurz „Aktualisiert“ mit ✓ (grün) oder „Nicht aktualisiert“ (rot, Grund
// darunter). Läuft eine Aktualisierung im Hintergrund (Zeitplan, anderes Gerät), setzt die Karte data-pebs-ak="laeuft" –
// dann dreht sich der Knopf ebenso (ohne ✓ am Ende). Der Zustand hängt am Merkmal des Knopfs (Aktion,
// Kennung, Beschriftung) und übersteht das Neuzeichnen der Karte; die Drehung läuft dabei ohne Sprung weiter. Eigene
// Texte: data-pebs-ak-text="Wird eingelesen …|Eingelesen|Nicht eingelesen" am Knopf oder optionen beim Drücken.
// Einbinden: PebsAktualisieren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
// Drücken: PebsAktualisieren.anbinden(wurzel).aktualisieren(knopf, arbeit, optionen). arbeit() meldet: false = nicht
// aktualisiert, Text = nicht aktualisiert mit Grund, Fehler werfen = nicht aktualisiert mit Fehlertext, null = abgebrochen
// (keine Anzeige), alles andere = aktualisiert. optionen: { laeuft, ok, fehler } ersetzt die Texte; warten (ms, Standard
// 15 s): so lange weiterdrehen, wie die Karte den Knopf danach noch als laufend zeigt.
class PebsAktualisieren {
  static anbinden(wurzel) {
    if (!wurzel) return null;
    let a = PebsAktualisieren.gebunden.get(wurzel);
    if (!a) {
      a = new PebsAktualisieren(wurzel);
      PebsAktualisieren.gebunden.set(wurzel, a);
    }
    return a;
  }

  constructor(wurzel) {
    this.wurzel = wurzel;
    this.staende = new Map(); // Merkmal → { phase, beginn, texte, grund }
    this.extern = new Map(); // Merkmal → Beginn einer Aktualisierung, die die Karte als laufend zeigt
    this.geaendert = new Set();
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(PebsAktualisieren.STIL);
      wurzel.adoptedStyleSheets = [...wurzel.adoptedStyleSheets, blatt];
    } catch (e) {
      /* ohne eigenen Stil: nur Symbol und Text wechseln */
    }
    this.beobachter = typeof MutationObserver === "undefined" ? null : new MutationObserver(() => this.anwenden());
    this.anwenden();
  }

  static merkmal(knopf) {
    if (knopf._pebsAk) return knopf._pebsAk.merkmal;
    const attr = (el) => [...el.attributes]
      .filter((a) => /^(data-|id$|name$|value$|type$)/.test(a.name) && !a.name.startsWith("data-pebs-"))
      .map((a) => `${a.name}=${a.value}`).join(",");
    const teile = [`${knopf.tagName}[${attr(knopf)}]`];
    for (let el = knopf.parentElement; el; el = el.parentElement) {
      const d = el.dataset || {};
      if (d.id || d.key || d.uid) {
        teile.push(`${el.tagName}[${d.id || ""},${d.key || ""},${d.uid || ""}]`);
        break;
      }
    }
    teile.push((knopf.textContent || "").trim());
    return teile.join("|");
  }

  static texte(knopf, s) {
    const [laeuft, ok, fehler] = String(knopf.getAttribute("data-pebs-ak-text") || "").split("|");
    const eigen = Object.fromEntries(Object.entries({ laeuft, ok, fehler }).filter(([, t]) => t));
    return { ...PebsAktualisieren.TEXTE, ...eigen, ...(s ? s.texte : {}) };
  }

  // Zeigt die Karte den Knopf (nach dem Neuzeichnen) als laufend?
  laeuftExtern(merkmal) {
    if (typeof this.wurzel.querySelectorAll !== "function") return false;
    return [...this.wurzel.querySelectorAll('[data-pebs-ak="laeuft"]')].some((k) => PebsAktualisieren.merkmal(k) === merkmal);
  }

  // arbeit ausführen und den Stand am Knopf zeigen
  async aktualisieren(knopf, arbeit, optionen = {}) {
    if (!knopf || !knopf.isConnected) return arbeit();
    if (!knopf.hasAttribute("data-pebs-ak")) knopf.setAttribute("data-pebs-ak", "");
    const merkmal = PebsAktualisieren.merkmal(knopf);
    const alt = this.staende.get(merkmal);
    if (alt && alt.phase === "laeuft") return undefined; // läuft schon
    clearTimeout(alt?.uhr);
    const { warten = 15000, ...texte } = optionen || {};
    const s = { merkmal, phase: "laeuft", beginn: this.extern.get(merkmal) ?? Date.now(), grund: "", texte };
    this.staende.set(merkmal, s);
    this.anwenden();
    const start = Date.now();
    let ergebnis;
    let grund = "";
    try {
      ergebnis = await arbeit();
    } catch (e) {
      ergebnis = false;
      grund = String(e?.message || e || "");
    }
    if (ergebnis === null && !grund) {
      if (this.staende.get(merkmal) === s) this.loesen(merkmal);
      return null;
    }
    if (typeof ergebnis === "string") grund = ergebnis;
    const ok = ergebnis !== false && typeof ergebnis !== "string" && !grund;
    const rest = 1000 - (Date.now() - start); // mindestens eine Umdrehung – man sieht, dass der Druck ankam
    if (rest > 0) await new Promise((fertig) => setTimeout(fertig, rest));
    // Zeigt die Karte noch „läuft“ (Arbeit im Hintergrund), weiterdrehen, bis sie fertig meldet
    const bis = Date.now() + warten;
    while (ok && this.staende.get(merkmal) === s && Date.now() < bis && this.laeuftExtern(merkmal)) {
      await new Promise((fertig) => setTimeout(fertig, 250));
    }
    if (this.staende.get(merkmal) !== s) return ergebnis;
    this.extern.delete(merkmal); // das ✓ kommt von hier, nicht noch einmal vom Ende im Hintergrund
    s.phase = ok ? "ok" : "fehler";
    s.grund = ok ? "" : grund;
    this.anwenden();
    s.uhr = setTimeout(() => {
      if (this.staende.get(merkmal) === s) this.loesen(merkmal);
    }, ok ? 2200 : 6000);
    return ergebnis;
  }

  loesen(merkmal) {
    clearTimeout(this.staende.get(merkmal)?.uhr);
    this.staende.delete(merkmal);
    this.anwenden();
  }

  anwenden() {
    if (!this.wurzel || typeof this.wurzel.querySelectorAll !== "function") return;
    this.beobachter?.disconnect();
    try {
      const jetzt = Date.now();
      const knoepfe = [...this.wurzel.querySelectorAll("[data-pebs-ak]")];
      const gesehen = new Map(); // Merkmal → läuft laut Karte
      for (const k of knoepfe) {
        const m = PebsAktualisieren.merkmal(k);
        gesehen.set(m, gesehen.get(m) || k.getAttribute("data-pebs-ak") === "laeuft");
      }
      // Lauf im Hintergrund zu Ende (oder Knopf nicht mehr zu sehen): einfach wieder normal – das ✓ gibt es nur nach dem Drücken
      for (const m of this.extern.keys()) {
        if (!gesehen.get(m)) this.extern.delete(m);
      }
      for (const [m, laeuft] of gesehen) {
        if (laeuft && !this.extern.has(m)) this.extern.set(m, this.staende.get(m)?.beginn ?? jetzt);
      }
      for (const k of this.geaendert) {
        if (!k.isConnected) {
          k._pebsAkGrund?.remove();
          this.geaendert.delete(k);
        }
      }
      for (const k of knoepfe) {
        const m = PebsAktualisieren.merkmal(k);
        const s = this.staende.get(m);
        const phase = s ? s.phase : this.extern.has(m) ? "laeuft" : "";
        this.zeigen(k, phase, s, s?.beginn ?? this.extern.get(m) ?? jetzt);
      }
    } finally {
      this.beobachter?.observe(this.wurzel, { childList: true, subtree: true, attributes: true, attributeFilter: ["data-pebs-ak"] });
    }
  }

  zeigen(k, phase, s, beginn) {
    if (!phase) {
      if (k._pebsAk) this.zuruecksetzen(k);
      return;
    }
    const grund = phase === "fehler" && s ? s.grund : "";
    if (!k._pebsAk) {
      k._pebsAk = {
        merkmal: PebsAktualisieren.merkmal(k), html: k.innerHTML, phase: "", grund: "",
        titel: k.getAttribute("title"), aria: k.getAttribute("aria-label"),
      };
      this.geaendert.add(k);
    }
    if (k._pebsAk.phase === phase && k._pebsAk.grund === grund) return;
    if (phase === "laeuft" && k._pebsAk.phase !== "laeuft") {
      k.style.setProperty("--pebs-ak-phase", `-${(Date.now() - beginn) % 1000}ms`); // Drehung ohne Sprung fortsetzen
    }
    k._pebsAk.phase = phase;
    k._pebsAk.grund = grund;
    const texte = PebsAktualisieren.texte(k, s);
    const vorlage = document.createElement("template");
    vorlage.innerHTML = k._pebsAk.html;
    const inhalt = vorlage.content;
    const symbol = { laeuft: "mdi:refresh", ok: "mdi:check", fehler: "mdi:alert-circle-outline" }[phase];
    let ikon = inhalt.querySelector("ha-icon");
    if (!ikon) {
      ikon = document.createElement("ha-icon");
      const anderes = inhalt.querySelector("ha-svg-icon, svg");
      if (anderes) anderes.replaceWith(ikon);
      else inhalt.prepend(ikon);
    }
    ikon.setAttribute("icon", symbol);
    ikon.classList.add("pebs-ak-ikon");
    // Beschriftung: der erste Text außerhalb des Symbols bekommt den neuen Text (Leerzeichen davor und danach bleiben),
    // weitere Texte werden leer
    let beschriftet = false;
    const gang = document.createTreeWalker(inhalt, NodeFilter.SHOW_TEXT);
    for (let t = gang.nextNode(); t; t = gang.nextNode()) {
      if (ikon.contains(t) || !t.nodeValue.trim()) continue;
      const [, vor, , nach] = t.nodeValue.match(/^(\s*)([\s\S]*?)(\s*)$/);
      t.nodeValue = beschriftet ? "" : vor + texte[phase] + nach;
      beschriftet = true;
    }
    k.replaceChildren(inhalt);
    k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler");
    k.classList.add(`pebs-ak-${phase}`);
    k.classList.toggle("pebs-ak-rund", !beschriftet);
    if (phase === "laeuft") k.setAttribute("aria-busy", "true");
    else k.removeAttribute("aria-busy");
    const titel = grund ? `${texte[phase]}: ${grund}` : texte[phase];
    k.setAttribute("title", titel);
    if (!beschriftet) k.setAttribute("aria-label", titel);
    k._pebsAkGrund?.remove();
    k._pebsAkGrund = null;
    if (grund && beschriftet) {
      const g = document.createElement("span");
      g.className = "pebs-ak-grund";
      g.setAttribute("role", "alert");
      g.textContent = grund;
      if (k.parentElement) k.parentElement.appendChild(g); // unter die Knopfreihe, nicht zwischen die Knöpfe
      else k.insertAdjacentElement("afterend", g);
      k._pebsAkGrund = g;
    }
  }

  zuruecksetzen(k) {
    const a = k._pebsAk;
    k._pebsAkGrund?.remove();
    k.innerHTML = a.html;
    k.classList.remove("pebs-ak-laeuft", "pebs-ak-ok", "pebs-ak-fehler", "pebs-ak-rund");
    k.removeAttribute("aria-busy");
    k.style.removeProperty("--pebs-ak-phase");
    if (a.titel === null) k.removeAttribute("title");
    else k.setAttribute("title", a.titel);
    if (a.aria === null) k.removeAttribute("aria-label");
    else k.setAttribute("aria-label", a.aria);
    delete k._pebsAk;
    delete k._pebsAkGrund;
    this.geaendert.delete(k);
  }
}
PebsAktualisieren.gebunden = new WeakMap();
PebsAktualisieren.TEXTE = { laeuft: "Wird aktualisiert …", ok: "Aktualisiert", fehler: "Nicht aktualisiert" };
PebsAktualisieren.STIL = `
  [data-pebs-ak] { transition:transform .12s ease, background-color .25s ease, border-color .25s ease, color .25s ease; }
  [data-pebs-ak]:active { transform:scale(.94); }
  [data-pebs-ak] ha-icon { display:inline-flex; transition:transform .45s ease; }
  @media (hover: hover) {
    [data-pebs-ak]:not(.pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler, :disabled):hover ha-icon { transform:rotate(180deg); }
  }
  .pebs-ak-laeuft, .pebs-ak-ok, .pebs-ak-fehler { position:relative; overflow:hidden; opacity:1 !important; }
  .pebs-ak-laeuft { pointer-events:none; cursor:progress; }
  .pebs-ak-laeuft .pebs-ak-ikon { animation:pebs-ak-drehen 1s linear infinite; animation-delay:var(--pebs-ak-phase, 0ms); }
  .pebs-ak-laeuft:not(.pebs-ak-rund)::after {
    content:""; position:absolute; inset:0; border-radius:inherit; pointer-events:none;
    background:linear-gradient(105deg, transparent 30%, rgba(255,255,255,.5) 50%, transparent 70%) no-repeat;
    background:linear-gradient(105deg, transparent 30%, color-mix(in srgb, currentColor 40%, transparent) 50%, transparent 70%) no-repeat;
    background-size:250% 100%; animation:pebs-ak-streifen 1.4s ease-in-out infinite;
  }
  .pebs-ak-laeuft.pebs-ak-rund { color:var(--primary-color, #03a9f4) !important; animation:pebs-ak-puls 1.2s ease-out infinite; }
  .pebs-ak-ok { background:var(--success-color, #43a047) !important; border-color:var(--success-color, #43a047) !important; color:#fff !important; }
  .pebs-ak-fehler { background:var(--error-color, #db4437) !important; border-color:var(--error-color, #db4437) !important; color:#fff !important;
    animation:pebs-ak-wackeln .45s ease-in-out; }
  .pebs-ak-ok .pebs-ak-ikon { animation:pebs-ak-hupf .5s cubic-bezier(.3, 1.6, .5, 1) both; }
  .pebs-ak-grund { display:block; flex-basis:100%; margin-top:4px; color:var(--error-color, #db4437); font-size:.8rem; line-height:1.3; }
  @keyframes pebs-ak-drehen { to { transform:rotate(360deg); } }
  @keyframes pebs-ak-streifen { from { background-position:130% 0; } to { background-position:-30% 0; } }
  @keyframes pebs-ak-puls {
    from { box-shadow:0 0 0 0 rgba(3, 169, 244, .45); box-shadow:0 0 0 0 color-mix(in srgb, var(--primary-color, #03a9f4) 45%, transparent); }
    to { box-shadow:0 0 0 10px rgba(3, 169, 244, 0); box-shadow:0 0 0 10px color-mix(in srgb, var(--primary-color, #03a9f4) 0%, transparent); }
  }
  @keyframes pebs-ak-hupf { from { transform:scale(.2) rotate(-120deg); opacity:0; } to { transform:none; opacity:1; } }
  @keyframes pebs-ak-wackeln { 20%, 60% { transform:translateX(-3px); } 40%, 80% { transform:translateX(3px); } }
  @media (prefers-reduced-motion: reduce) {
    .pebs-ak-laeuft .pebs-ak-ikon { animation-duration:2.5s; }
    .pebs-ak-laeuft::after, .pebs-ak-laeuft.pebs-ak-rund, .pebs-ak-ok .pebs-ak-ikon, .pebs-ak-fehler { animation:none; }
  }
`;
// ------------------------------------------------------------------ Ende „Animierter Aktualisieren-Knopf“

// ------------------------------------------------------------------ ✕ zum Leeren (gleich in allen peBs-Karten)
// Jedes Eingabe- und Suchfeld (Text, Zahl, Suche, E-Mail, Telefon, Passwort, mehrzeilig) zeigt rechts ein ✕, sobald etwas
// drinsteht: in Suchfeldern immer, in den anderen Feldern, solange man darin schreibt (am Rechner auch beim Darüberfahren).
// Ein Tipp aufs ✕ leert das Feld und meldet das der Karte wie getippt: „input“ sofort, „change“ beim Verlassen des Felds –
// oder sofort, wenn das Feld nicht ausgewählt war. Ein Suchfeld, das nicht ausgewählt war, wird dabei nicht ausgewählt
// (am Handy geht keine Tastatur auf). Strg+Z direkt danach holt den Text zurück. Am Aufbau der Karte ändert sich nichts:
// Das ✕ ist ein Hintergrundbild im Feld, ein Tipp in seinen Bereich wird abgefangen. Ohne ✕ bleiben Datum und Uhrzeit,
// schreibgeschützte Felder und Felder mit data-pebs-x="aus" (z. B. mit eigenem Knopf zum Leeren).
// Einbinden: PebsLeeren.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
class PebsLeeren {
  static anbinden(wurzel) {
    if (!wurzel) return null;
    let l = PebsLeeren.gebunden.get(wurzel);
    if (!l) {
      l = new PebsLeeren(wurzel);
      PebsLeeren.gebunden.set(wurzel, l);
    }
    return l;
  }

  constructor(wurzel) {
    this.wurzel = wurzel;
    this.treffer = null;
    this.ueber = null;
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(PebsLeeren.stil());
      wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
    } catch (e) {
      return; // ältere Browser oder Tests ohne echtes DOM: ohne ✕
    }
    if (typeof wurzel.addEventListener !== "function") return;
    this.markieren(wurzel);
    if (typeof MutationObserver !== "undefined") {
      new MutationObserver((liste) => {
        for (const m of liste) for (const n of m.addedNodes) if (n.nodeType === 1) this.markieren(n);
      }).observe(wurzel, { childList: true, subtree: true });
    }
    const an = (art, f) => wurzel.addEventListener(art, f, true);
    an("pointerdown", (e) => this.runter(e));
    an("mousedown", (e) => {
      if (this.treffer && this.treffer.el === e.target) e.preventDefault(); // Fokus und Einfügemarke bleiben, wo sie sind
    });
    an("click", (e) => this.klick(e));
    an("pointerover", (e) => {
      if (e.pointerType === "mouse") this.breite(e.target);
    });
    an("pointermove", (e) => this.zeiger(e));
    an("pointerout", (e) => {
      if (e.target === this.ueber) this.zeiger(null);
    });
    an("focusin", (e) => this.breite(e.target));
    an("focusout", (e) => this.verlassen(e.target));
    an("input", (e) => {
      if (e.isTrusted && e.target) delete e.target._pebsLeerAlt; // danach selbst getippt: Strg+Z wie gewohnt
      if (e.target && e.target.localName === "textarea") this.breite(e.target); // Rollbalken kann dazukommen
    });
    an("change", (e) => {
      if (e.target) delete e.target._pebsLeerOffen;
    });
    an("keydown", (e) => this.taste(e));
  }

  static feld(el) {
    if (!el || el.nodeType !== 1) return false;
    if (el.localName === "textarea") return true;
    return el.localName === "input" && PebsLeeren.TYPEN.includes(el.type);
  }

  static suche(el) {
    if (el.type === "search" || el.getAttribute("role") === "searchbox") return true;
    const d = el.dataset ? Object.values(el.dataset) : [];
    const text = [el.name, el.getAttribute("class"), el.getAttribute("aria-label"), el.getAttribute("placeholder"), ...d].join(" ");
    return /such|search|filter/i.test(text);
  }

  // Felder kennzeichnen; ohne Platzhalter bekommen sie einen leeren, damit :placeholder-shown „leer“ anzeigt
  markieren(knoten) {
    const liste = PebsLeeren.feld(knoten) ? [knoten] : knoten.querySelectorAll ? knoten.querySelectorAll("input, textarea") : [];
    for (const el of liste) {
      if (!PebsLeeren.feld(el) || el.hasAttribute("data-pebs-x")) continue;
      const suche = PebsLeeren.suche(el);
      el.setAttribute("data-pebs-x", suche ? "suche" : "");
      if (!(el.getAttribute("placeholder") || "").trim()) el.setAttribute("placeholder", " ");
      if (suche && el.isConnected) this.breite(el);
    }
  }

  aktiv(el) {
    const a = el && el.getAttribute("data-pebs-x");
    return a !== null && a !== undefined && a !== "aus";
  }

  // Schmale Felder bekommen ein kleineres ✕; in mehrzeiligen Feldern rückt es links neben den Rollbalken
  breite(el) {
    if (!PebsLeeren.feld(el) || !this.aktiv(el)) return;
    if (el.localName === "textarea") {
      const st = getComputedStyle(el);
      const rb = el.offsetWidth - el.clientWidth - (parseFloat(st.borderLeftWidth) || 0) - (parseFloat(st.borderRightWidth) || 0);
      const neu = rb > 0 ? `${rb}px` : "";
      if (el.style.getPropertyValue("--pebs-x-rb") !== neu) {
        if (neu) el.style.setProperty("--pebs-x-rb", neu);
        else el.style.removeProperty("--pebs-x-rb");
      }
      return;
    }
    const w = el.offsetWidth;
    if (w) el.toggleAttribute("data-pebs-x-eng", w < 110);
  }

  leer(el) {
    try {
      return el.matches(":placeholder-shown");
    } catch (e) {
      return !el.value;
    }
  }

  // Ist das ✕ gerade zu sehen?
  sichtbar(el, e) {
    if (!this.aktiv(el) || el.readOnly || el.disabled || this.leer(el)) return false;
    if (el.getAttribute("data-pebs-x") === "suche" || this.wurzel.activeElement === el) return true;
    if (!e || e.pointerType !== "mouse") return false;
    try {
      return matchMedia("(any-hover: hover)").matches;
    } catch (x) {
      return true;
    }
  }

  // Liegt der Zeiger auf dem ✕? Rechts im Feld, bei mehrzeiligen Feldern oben rechts
  imX(el, e) {
    const r = el.getBoundingClientRect();
    if (!r.width) return false;
    const st = getComputedStyle(el);
    const rechts = el.localName === "textarea" // mehrzeilig: links vom Rollbalken
      ? r.left + (parseFloat(st.borderLeftWidth) || 0) + el.clientWidth
      : r.right - (parseFloat(st.borderRightWidth) || 0);
    const breite = el.hasAttribute("data-pebs-x-eng") ? 26 : 34;
    if (e.clientX < rechts - breite || e.clientX > rechts + 1) return false;
    if (el.localName === "textarea") return e.clientY <= r.top + (parseFloat(st.borderTopWidth) || 0) + 34;
    return true;
  }

  runter(e) {
    this.treffer = null;
    const el = e.target;
    if (e.button || !PebsLeeren.feld(el) || !this.sichtbar(el, e) || !this.imX(el, e)) return;
    this.treffer = { el, fokus: this.wurzel.activeElement === el, zeit: Date.now() };
  }

  klick(e) {
    const t = this.treffer;
    this.treffer = null;
    if (!t || t.el !== e.target || e.button || Date.now() - t.zeit > 2500 || !this.imX(t.el, e)) return;
    e.preventDefault();
    e.stopImmediatePropagation();
    this.leeren(t.el, t.fokus);
  }

  leeren(el, fokus) {
    el._pebsLeerAlt = el.value;
    el.value = "";
    this.melden(el, fokus);
    if (fokus && !el.isConnected) this.wiederfinden(el); // die Karte hat das Feld neu gezeichnet: dort weiterschreiben
  }

  // input sofort; change beim Verlassen des Felds wie beim Tippen – oder sofort, wenn es nicht ausgewählt ist
  melden(el, fokus) {
    let ereignis;
    try {
      ereignis = new InputEvent("input", { bubbles: true, composed: true, inputType: "deleteContentBackward" });
    } catch (x) {
      ereignis = new Event("input", { bubbles: true, composed: true });
    }
    el.dispatchEvent(ereignis);
    if (fokus && el.isConnected && this.wurzel.activeElement === el) el._pebsLeerOffen = true;
    else el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  verlassen(el) {
    if (!el || !el._pebsLeerOffen) return;
    delete el._pebsLeerOffen;
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  wiederfinden(alt) {
    const merkmal = (el) => [el.localName, el.type, el.name, el.getAttribute("class"),
      ...[...el.attributes].filter((a) => a.name.startsWith("data-") && !a.name.startsWith("data-pebs-x")).map((a) => `${a.name}=${a.value}`)].join("|");
    const m = merkmal(alt);
    const gleich = [...this.wurzel.querySelectorAll("input, textarea")].filter((el) => merkmal(el) === m);
    if (gleich.length === 1) {
      try {
        gleich[0].focus({ preventScroll: true });
      } catch (x) {
        /* nichts */
      }
    }
  }

  // Strg+Z gleich nach dem Leeren holt den Text zurück
  taste(e) {
    const el = e.target;
    if (!el || el._pebsLeerAlt === undefined || el.value !== "") return;
    if (!(e.ctrlKey || e.metaKey) || e.shiftKey || e.altKey || String(e.key).toLowerCase() !== "z") return;
    e.preventDefault();
    const alt = el._pebsLeerAlt;
    delete el._pebsLeerAlt;
    el.value = alt;
    const offen = el._pebsLeerOffen;
    delete el._pebsLeerOffen;
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    if (!offen) el.dispatchEvent(new Event("change", { bubbles: true })); // war das Leeren schon gemeldet, auch das Zurückholen
  }

  // Maus über dem ✕: Hand als Zeiger, ✕ dunkler
  zeiger(e) {
    const el = e && e.pointerType === "mouse" && PebsLeeren.feld(e.target) && this.sichtbar(e.target, e) && this.imX(e.target, e)
      ? e.target : null;
    if (el === this.ueber) return;
    if (this.ueber) this.ueber.removeAttribute("data-pebs-x-ueber");
    this.ueber = el;
    if (el) el.setAttribute("data-pebs-x-ueber", "");
  }

  static stil() {
    const bild = (deckung) => `url("data:image/svg+xml,${encodeURIComponent(
      `<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24'><circle cx='12' cy='12' r='10' fill='#7a7a7a' fill-opacity='${deckung}'/>`
      + "<path d='M8.2 8.2l7.6 7.6M15.8 8.2l-7.6 7.6' stroke='#fff' stroke-width='2.2' stroke-linecap='round'/></svg>")}")`;
    const v = '[data-pebs-x]:not([data-pebs-x="aus"]):not(:placeholder-shown):read-write';
    const zu = (z) => [`${v}:is(:focus, [data-pebs-x="suche"])${z}`];
    const ueber = (z) => [`${v}:hover${z}`];
    const regel = (sel, inhalt) => `${sel.join(", ")} { ${inhalt} }`;
    const an = `padding-right:30px !important; background-image:${bild(0.6)} !important; background-repeat:no-repeat !important;
      background-size:18px 18px !important; background-position:right 7px center !important; background-origin:padding-box !important;`;
    const eng = "padding-right:24px !important; background-size:15px 15px !important; background-position:right 5px center !important;";
    const oben = "background-position:right calc(7px + var(--pebs-x-rb, 0px)) top 7px !important;";
    const ohneDreher = "-webkit-appearance:none; appearance:none; margin:0;";
    return `
      ${regel(zu(""), an)}
      ${regel(zu("[data-pebs-x-eng]"), eng)}
      ${regel(zu("").map((s) => `textarea${s}`), oben)}
      ${regel(zu("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
      @media (any-hover: hover) {
        ${regel(ueber(""), an)}
        ${regel(ueber("[data-pebs-x-eng]"), eng)}
        ${regel(ueber("").map((s) => `textarea${s}`), oben)}
        ${regel(ueber("[data-pebs-x-eng]").map((s) => `input[type="number"]${s}::-webkit-inner-spin-button`), ohneDreher)}
        ${v}[data-pebs-x-ueber] { cursor:pointer !important; background-image:${bild(0.9)} !important; }
      }
      textarea[data-pebs-x]:not([data-pebs-x="aus"]):read-write { padding-right:30px !important; }
      input[type="search"][data-pebs-x]:not([data-pebs-x="aus"])::-webkit-search-cancel-button { -webkit-appearance:none; appearance:none; display:none; }
    `;
  }
}
PebsLeeren.TYPEN = ["text", "search", "number", "email", "url", "tel", "password"];
PebsLeeren.gebunden = new WeakMap();
// ------------------------------------------------------------------ Ende „✕ zum Leeren“

// ------------------------------------------------------------------ Markieren und kopieren (gleich in allen peBs-Karten)
// Home Assistant sperrt im Dashboard das Markieren (hui-root: user-select:none). Der Baustein macht Texte und Zahlen der
// Karte wieder markierbar (am Handy lange drücken, am Rechner ziehen oder doppelklicken); Knöpfe, Reiter und Schalter
// bleiben ausgenommen. Solange etwas markiert oder ein Zettel offen ist, hält halten() das Neuzeichnen an und holt es
// danach nach. Der Klick am Ende einer Markierung löst nichts aus. In Diagrammen öffnet ein Tipp auf einen Teil mit
// data-tip (HTML) oder SVG-<title> einen Zettel mit den Werten: Er bleibt stehen, bis woanders getippt wird, lässt sich
// markieren und kopiert mit „Kopieren“ alles. zeigen(html|{text}, ereignis, element[, behaelter]) öffnet ihn auch für eigene Tooltips.
// Optionen: nurIn = nur diese Teile markierbar, tips = eigene Tooltips der Karte (bei offenem Zettel ausgeblendet),
// aktionen = weitere Teile, die selbst etwas tun (dort kein Zettel), titel = auch der Hinweistext (title) von HTML-Teilen.
class PebsMarkieren {
  constructor(wurzel, optionen = {}) {
    this.wurzel = wurzel;
    this.opt = optionen;
    this.wartet = new Map(); // aufgeschobenes Neuzeichnen, je Aufruf nur das letzte
    this.zettelEl = null;
    this.tippsBlatt = null;
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(PebsMarkieren.stil(optionen));
      const neu = [blatt];
      if (optionen.tips) {
        this.tippsBlatt = new CSSStyleSheet();
        this.tippsBlatt.replaceSync(`${optionen.tips} { visibility:hidden !important; }`);
        this.tippsBlatt.disabled = true;
        neu.push(this.tippsBlatt);
      }
      wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), ...neu];
    } catch (e) {
      /* ältere Browser: ohne eigenen Stil */
    }
    if (!wurzel || typeof wurzel.addEventListener !== "function") return; // ohne echtes DOM (Tests)
    wurzel.addEventListener("pointerdown", (e) => this._runter(e), true);
    wurzel.addEventListener("click", (e) => this._klickVorher(e), true);
    wurzel.addEventListener("click", (e) => this._klickNachher(e));
    PebsMarkieren.global();
  }

  static stil(o) {
    return `${o.nurIn || ":host"} { -webkit-user-select:text; user-select:text; -webkit-touch-callout:default; }
    ${PebsMarkieren.NICHT_MARKIERBAR} { -webkit-user-select:none; user-select:none; }
    input, textarea, [contenteditable]:not([contenteditable="false"]) { -webkit-user-select:text; user-select:text; }
    .pebs-mk-zettel { position:absolute; z-index:30; box-sizing:border-box; min-width:130px; max-width:min(300px, calc(100% - 8px));
      padding:8px 10px 6px; border-radius:10px; border:1px solid var(--divider-color, #ddd); text-align:left; white-space:normal;
      background:var(--card-background-color, var(--ha-card-background, #fff)); color:var(--primary-text-color, #212121);
      box-shadow:0 4px 14px rgba(0,0,0,.22); font-size:.82rem; line-height:1.4; font-weight:normal; letter-spacing:normal;
      -webkit-user-select:text; user-select:text; pointer-events:auto; cursor:auto; }
    .pebs-mk-inhalt { overflow-wrap:anywhere; }
    .pebs-mk-inhalt.pebs-mk-text { white-space:pre-line; }
    .pebs-mk-leiste { display:flex; justify-content:flex-end; gap:6px; margin-top:6px; }
    .pebs-mk-zettel button { all:unset; display:inline-flex; align-items:center; box-sizing:border-box; padding:3px 10px; min-height:26px;
      border-radius:13px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.78rem; line-height:1.2;
      color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
    .pebs-mk-zettel button:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
    .pebs-mk-zettel button.pebs-mk-zu { color:var(--secondary-text-color, #727272); }`;
  }

  // Markierter Text in dieser Karte?
  markiert() {
    let s = null;
    try {
      s = this.wurzel.getSelection ? this.wurzel.getSelection() : document.getSelection();
    } catch (e) {
      s = null;
    }
    if (!s || s.isCollapsed || !s.rangeCount || !String(s).trim()) return false;
    const drin = (n) => !!n && (n === this.wurzel.host || this.wurzel.contains(n));
    if (drin(s.anchorNode) || drin(s.focusNode)) return true;
    try {
      const r = s.getComposedRanges ? s.getComposedRanges({ shadowRoots: [this.wurzel] })[0] : null;
      return !!r && (drin(r.startContainer) || drin(r.endContainer));
    } catch (e) {
      return false;
    }
  }

  belegt() {
    if (this.zettelEl && !this.zettelEl.isConnected) this.zettelZu(false);
    return !!this.zettelEl || this.markiert();
  }

  // Am Anfang des Neuzeichnens: if (this._mk.halten(() => this._render())) return; – später kommt jeder Aufruf einmal dran
  halten(weiter) {
    if (!this.belegt()) return false;
    const k = String(weiter);
    this.wartet.delete(k);
    this.wartet.set(k, weiter);
    PebsMarkieren.wartende.add(this);
    return true;
  }

  nachholen() {
    if (PebsMarkieren.unten || this.belegt()) return;
    PebsMarkieren.wartende.delete(this);
    const alle = [...this.wartet.values()];
    this.wartet.clear();
    alle.forEach((f) => {
      try {
        f();
      } catch (e) {
        console.error(e);
      }
    });
  }

  // Knopf antippen beendet die Markierung, damit er wirkt; in Text tippen erledigt der Browser selbst
  _runter(e) {
    if (e.button || !this.markiert()) return;
    let weg = !!this.opt.nurIn;
    for (const el of e.composedPath()) {
      if (el === this.wurzel) break;
      if (!el || el.nodeType !== 1) continue;
      if (el.matches(PebsMarkieren.STEUERUNG)) {
        weg = true;
        break;
      }
      const st = getComputedStyle(el);
      const us = st.userSelect || st.webkitUserSelect;
      if (us && us !== "auto") {
        weg = us === "none";
        break;
      }
    }
    if (weg) {
      try {
        document.getSelection().removeAllRanges();
      } catch (e2) {
        /* nichts */
      }
    }
  }

  // Ende einer Markierung (ziehen, doppelt oder dreifach klicken): nicht auf- und zuklappen oder auswählen
  _klickVorher(e) {
    if (e.button || !this.markiert()) return;
    let zusammenfassung = false;
    for (const el of e.composedPath()) {
      if (el === this.wurzel) break;
      if (!el || el.nodeType !== 1) continue;
      if (el.matches(PebsMarkieren.STEUERUNG)) return;
      if (el.localName === "summary") zusammenfassung = true;
    }
    e.stopImmediatePropagation();
    e.stopPropagation();
    if (zusammenfassung) e.preventDefault();
  }

  _klickNachher(e) {
    if (e.button || this.markiert()) return;
    let quelle = null;
    for (const el of e.composedPath()) {
      if (el === this.wurzel) break;
      if (!el || el.nodeType !== 1) continue;
      if (el.classList.contains("pebs-mk-zettel") || el.matches(PebsMarkieren.AKTION)) return;
      if (this.opt.aktionen && el.matches(this.opt.aktionen)) return;
      if (!quelle) quelle = PebsMarkieren.quelle(el, this.opt.titel);
    }
    if (!quelle) return;
    // erst nach den Klick-Handlern der Karte: zeichnet sie dabei neu, war es eine Aktion – dann kein Zettel
    const pfad = e.composedPath();
    const ort = { clientX: e.clientX, clientY: e.clientY, composedPath: () => pfad };
    setTimeout(() => {
      if (quelle.el.isConnected && !this.markiert()) {
        this.zeigen(quelle.html != null ? quelle.html : { text: quelle.text }, ort, quelle.el);
      }
    }, 0);
  }

  static quelle(el, mitTitel) {
    const tip = el.getAttribute("data-tip");
    if (tip && tip.trim()) return { el, html: tip };
    if (typeof SVGElement !== "undefined" && el instanceof SVGElement) {
      const t = [...el.children].find((k) => k.localName === "title");
      const text = t ? t.textContent.trim() : "";
      if (text) return { el, text };
    }
    const titel = mitTitel ? (el.getAttribute("title") || "").trim() : "";
    return titel ? { el, text: titel } : null;
  }

  // Zettel mit den Werten (html: Text mit HTML der Karte, sonst { text }); behaelter: wohin (auch die Wurzel selbst)
  zeigen(inhaltWert, ereignis, el, behaelter) {
    this.zettelZu(false);
    const pfad = ereignis && ereignis.composedPath ? ereignis.composedPath() : [];
    // Kind ohne eigenes Schatten-DOM (dort würde der Zettel nicht gezeigt), sonst die Wurzel selbst
    const ohne = (x) => x && x.nodeType === 1 && !x.shadowRoot && !/^(style|link|script|template)$/.test(x.localName);
    behaelter = behaelter
      || pfad.find((x) => x && x.localName === "ha-card" && this.wurzel.contains(x))
      || (el && el.closest && el.closest("ha-card"))
      || this.wurzel.querySelector("ha-card")
      || [...this.wurzel.children].find(ohne)
      || this.wurzel;
    const mass = behaelter.host || behaelter; // an der Wurzel selbst: an der Karte messen
    const z = document.createElement("div");
    z.className = "pebs-mk-zettel";
    z.setAttribute("role", "dialog");
    z.setAttribute("aria-label", "Werte");
    z.innerHTML = '<div class="pebs-mk-inhalt"></div><div class="pebs-mk-leiste">'
      + '<button type="button" class="pebs-mk-kopieren">Kopieren</button>'
      + '<button type="button" class="pebs-mk-zu" title="Schließen" aria-label="Schließen">✕</button></div>';
    const inhalt = z.firstElementChild;
    if (typeof inhaltWert === "string") inhalt.innerHTML = inhaltWert;
    else {
      inhalt.textContent = (inhaltWert && inhaltWert.text) || "";
      inhalt.classList.add("pebs-mk-text");
    }
    z.querySelector(".pebs-mk-kopieren").addEventListener("click", async (ev) => {
      ev.stopPropagation();
      const k = ev.currentTarget;
      const ok = await PebsMarkieren.kopieren(inhalt.innerText.trim());
      k.textContent = ok ? "✓ Kopiert" : "✗ Nicht kopiert";
      clearTimeout(k._uhr);
      k._uhr = setTimeout(() => { k.textContent = "Kopieren"; }, 1800);
    });
    z.querySelector(".pebs-mk-zu").addEventListener("click", (ev) => {
      ev.stopPropagation();
      this.zettelZu();
    });
    if (getComputedStyle(mass).position === "static") mass.style.position = "relative";
    behaelter.appendChild(z);
    this.zettelEl = z;
    PebsMarkieren.offen.add(this);
    if (this.tippsBlatt) this.tippsBlatt.disabled = false;
    this._legen(z, mass, ereignis, el);
  }

  _legen(z, b, e, el) {
    const er = el && el.getBoundingClientRect ? el.getBoundingClientRect() : b.getBoundingClientRect();
    const x = e && e.clientX ? e.clientX : er.left + er.width / 2;
    const y = e && e.clientY ? e.clientY : er.top + er.height / 2;
    const br = b.getBoundingClientRect();
    const ox = br.left + b.clientLeft;
    const oy = br.top + b.clientTop;
    const zb = z.offsetWidth;
    const zh = z.offsetHeight;
    const bb = b.clientWidth;
    const bh = b.clientHeight;
    const links = Math.max(4, Math.min(x - ox - zb / 2, bb - zb - 4));
    let oben = y - oy + 16;
    if (oben + zh > bh - 4 && y - oy - zh - 16 >= 4) oben = y - oy - zh - 16;
    const st = getComputedStyle(b);
    const schneidet = st.overflowX !== "visible" || st.overflowY !== "visible";
    if (schneidet && (oben + zh > bh - 2 || oben < 2 || zb > bb - 8)) {
      // Karte zu klein und schneidet ab: über allem am Bildschirm festmachen
      z.style.position = "fixed";
      const fl = Math.max(4, Math.min(x - zb / 2, window.innerWidth - zb - 4));
      const fo = y + 16 + zh > window.innerHeight - 4 ? Math.max(4, y - zh - 16) : y + 16;
      z.style.left = `${fl}px`;
      z.style.top = `${fo}px`;
      const ist = z.getBoundingClientRect(); // ein Vorfahr mit transform verschiebt „fixed“ – ausgleichen
      z.style.left = `${2 * fl - ist.left}px`;
      z.style.top = `${2 * fo - ist.top}px`;
      return;
    }
    z.style.left = `${links}px`;
    z.style.top = `${oben}px`;
  }

  zettelZu(nachholen = true) {
    if (this.zettelEl) this.zettelEl.remove();
    this.zettelEl = null;
    PebsMarkieren.offen.delete(this);
    if (this.tippsBlatt) this.tippsBlatt.disabled = true;
    if (nachholen) PebsMarkieren.spaeter();
  }

  static async kopieren(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (e) {
      /* weiter mit dem alten Weg */
    }
    const feld = document.createElement("textarea");
    feld.value = text;
    feld.setAttribute("readonly", "");
    feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
    document.body.appendChild(feld);
    feld.select();
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (e) {
      ok = false;
    }
    feld.remove();
    return ok;
  }

  static spaeter(ms = 150) {
    clearTimeout(PebsMarkieren.uhr);
    PebsMarkieren.uhr = setTimeout(() => [...PebsMarkieren.wartende].forEach((m) => m.nachholen()), ms);
  }

  static global() {
    if (PebsMarkieren.bereit || typeof document === "undefined" || typeof document.addEventListener !== "function") return;
    PebsMarkieren.bereit = true;
    document.addEventListener("selectionchange", () => PebsMarkieren.spaeter());
    window.addEventListener("pointerdown", (e) => {
      PebsMarkieren.unten = true;
      const pfad = e.composedPath();
      [...PebsMarkieren.offen].forEach((m) => {
        if (!pfad.includes(m.zettelEl)) m.zettelZu();
      });
      // Tipp außerhalb einer wartenden Karte beendet deren Markierung – wo nichts markierbar ist, hebt der Browser
      // sie sonst nicht auf und die Karte bliebe angehalten
      if (!e.button) {
        [...PebsMarkieren.wartende].forEach((m) => {
          if (!pfad.includes(m.wurzel.host) && m.markiert()) {
            try {
              document.getSelection().removeAllRanges();
            } catch (e2) {
              /* nichts */
            }
          }
        });
      }
    }, true);
    const hoch = () => {
      PebsMarkieren.unten = false;
      PebsMarkieren.spaeter(300);
    };
    window.addEventListener("pointerup", hoch, true);
    window.addEventListener("pointercancel", hoch, true);
    window.addEventListener("keydown", (e) => {
      if (e.key === "Escape") [...PebsMarkieren.offen].forEach((m) => m.zettelZu());
    }, true);
  }
}
PebsMarkieren.wartende = new Set();
PebsMarkieren.offen = new Set();
PebsMarkieren.unten = false;
PebsMarkieren.LEER = { halten: () => false, zeigen() {}, zettelZu() {}, markiert: () => false };
PebsMarkieren.STEUERUNG = "button, a[href], input, select, textarea, label, option, [role=tab], [role=link], [role=menuitem], "
  + "[role=option], [role=checkbox], [role=switch], [role=slider], [contenteditable]:not([contenteditable=false]), ha-icon-button, "
  + "ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-select, ha-textfield, ha-slider, ha-formfield";
PebsMarkieren.AKTION = `${PebsMarkieren.STEUERUNG}, summary, [role=button], [data-aktion], [data-action], [data-a], [data-tab], [data-pick], [onclick]`;
PebsMarkieren.NICHT_MARKIERBAR = "button, label, select, option, [role=tab], [role=switch], [role=checkbox], [draggable=true], "
  + "ha-icon, ha-svg-icon, ha-state-icon, ha-icon-button, ha-button, mwc-button, ha-switch, ha-checkbox, ha-radio, ha-slider, ha-select";
// ------------------------------------------------------------------ Ende „Markieren und kopieren“

// ------------------------------------------------------------------ Weitergeben (gleich in allen peBs-Karten)
// Unter jeder Einschätzung und jedem Eintrag – Befunden, Hinweisen, Empfehlungen, Fristen, Buchungen, Antworten von
// Claude … – stehen vier Knöpfe: „Kopieren“ legt Titel und Text in die Zwischenablage (auch ohne HTTPS). „Teilen“ schickt
// sie an eine App: in der Android-App von Home Assistant über die Android-Auswahl „Teilen mit …“ (ein intent:-Link, den
// die App an Android weiterreicht), im Browser mit HTTPS über die Teilen-Funktion des Systems, sonst wird kopiert.
// „Als Aufgabe“ öffnet das Formular „Neue Aufgabe“ von peBs Familienaufgaben vorausgefüllt über der Seite (ohne
// Familienaufgaben fehlt der Knopf). „Claude fragen“ schickt eine Frage samt Text des Eintrags an den peBs Assistenten
// (Dienst frage); dieselbe Claude-Aufgabe, die dort die Dokumente auswertet, beantwortet sie. Frage, Stand und Antwort
// stehen danach unter dem Eintrag (Websocket pebs_assistent/fragen) – die Antwort wieder mit Kopieren, Teilen, Als
// Aufgabe. Unter der letzten Antwort steht „Antworten“: Das Feld öffnet sich genau dort, die Antwort geht mit
// antwort_auf als weitere Frage zum selben Eintrag (Assistent ab 1.68.0). Mit erledigen = { domain, ziel, was } – nur
// bei Einträgen, die sich abhaken lassen, z. B. offenen Hinweisen – darf Claude den Eintrag abhaken, wenn die Frage
// sagt, dass er erledigt ist: Der Assistent ruft dann <domain>.eintrag_erledigt auf (ziel, auftrag, grund, antwort →
// ok, text, ziele); das Ergebnis steht unter der Antwort, mit „Rückgängig“ (Dienst auftrag, aktion erledigt_zurueck).
// Angelegte Aufgaben merkt sich peBs Familienaufgaben (ab 1.13.0, Feld „verweis“ = Schlüssel des Eintrags,
// Dienst verweise): Unter dem Eintrag steht dann auf jedem Gerät „Als Aufgabe angelegt: …“ mit Link, erledigte mit
// „erledigt“, gelöschte nicht mehr (bei älteren Fassungen nur auf dem Gerät, das sie angelegt hat).
// Karte: PebsWeitergeben.knoepfe(this, { id, titel, text, quelle, tags, aufgabe, notiz, kopieren, betreff, frist,
// geplant, fragen, dom }[, { klasse, kompakt }]) gibt die Leiste als HTML zurück – id = fester Schlüssel des Eintrags
// (sonst der Titel), quelle = Name der Integration, aufgabe = Titel der Aufgabe (sonst titel), notiz = Notiz der Aufgabe
// (sonst Titel, Text und Herkunft), kopieren = nur dieser Text beim Kopieren, frist bzw. geplant = Frist bzw. Termin der
// Aufgabe (JJJJ-MM-TT; vergangene Daten bleiben leer), fragen: false = ohne „Claude fragen“ (z. B. wo die Karte eigene
// Rückfragen hat), dom: true bzw. ein CSS-Selektor = den Text erst beim Tippen aus dem umgebenden Bereich lesen (was
// dort zu sehen ist, ohne Knöpfe und Eingabefelder) – für Abschnitte, deren Text sich schwer zusammensetzen lässt.
// Klicks und Eingaben fängt der Baustein selbst an this.shadowRoot ab, in der Erfassungsphase – so klappt ein
// umgebender Klick-Bereich nichts auf oder zu. PebsWeitergeben.text(...teile) setzt Zeilen ohne leere Teile zusammen.
class PebsWeitergeben {
  static knoepfe(karte, e, opt = {}) {
    if (!karte || !e || !(e.titel || e.text)) return "";
    const k = PebsWeitergeben.schluessel(e);
    PebsWeitergeben.ablegen(karte, k, e);
    PebsWeitergeben.binden(karte);
    if (!PebsWeitergeben.karten) PebsWeitergeben.karten = new Set();
    PebsWeitergeben.karten.add(karte);
    PebsWeitergeben.verweiseLaden(karte);
    const esc = PebsWeitergeben.esc;
    const knopf = (art, icon, text, hinweis) => `<button type="button" class="pebs-wg-knopf" data-pebs-wg="${art}" data-pebs-wg-k="${k}" title="${esc(hinweis)}"><ha-icon icon="${icon}"></ha-icon><span>${text}</span></button>`;
    const fragen = PebsWeitergeben.fragenDa(karte, e);
    if (fragen) PebsWeitergeben.fragenLaden(karte, e.quelle);
    const klassen = ["pebs-wg", opt.klasse || "", opt.kompakt ? "pebs-wg-kompakt" : ""].filter(Boolean).join(" ");
    return `<div class="${esc(klassen)}" data-pebs-wg-leiste="${k}">`
      + knopf("kopieren", "mdi:content-copy", "Kopieren", "Text in die Zwischenablage kopieren")
      + knopf("teilen", "mdi:share-variant", "Teilen", "An eine App senden, z. B. WhatsApp oder E-Mail")
      + (PebsWeitergeben.aufgabenDa(karte) ? knopf("aufgabe", "mdi:clipboard-plus-outline", "Als Aufgabe", "Als Aufgabe in peBs Familienaufgaben anlegen – das Formular öffnet sich vorausgefüllt") : "")
      + (fragen ? knopf("fragen", "mdi:chat-question-outline", "Claude fragen", "Frage zu diesem Eintrag an Claude – die Antwort erscheint hier") : "")
      + `<div class="pebs-wg-unten" data-pebs-wg-unten="${k}">${PebsWeitergeben.untenHtml(karte, k, e)}</div></div>`;
  }

  // Zeilen zusammensetzen: leere Teile fallen weg, Listen werden aufgelöst
  static text(...teile) {
    return teile.flat(3).map((t) => (t === null || t === undefined || t === false ? "" : String(t).trim())).filter(Boolean).join("\n");
  }

  static schluessel(e) {
    const s = `${e.quelle || ""}|${e.id || e.titel || e.text || ""}`;
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return `w${h.toString(36)}`;
  }

  static ablegen(karte, k, e) {
    if (!karte.__pebsWg) karte.__pebsWg = new Map();
    const m = karte.__pebsWg;
    m.delete(k);
    m.set(k, e);
    if (m.size > 800) [...m.keys()].slice(0, 400).forEach((alt) => m.delete(alt));
  }

  static binden(karte) {
    const w = karte.shadowRoot;
    if (!w || typeof w.addEventListener !== "function") return;
    if (!w.__pebsWgBlatt) {
      try {
        w.__pebsWgBlatt = new CSSStyleSheet();
        w.__pebsWgBlatt.replaceSync(PebsWeitergeben.STIL);
      } catch (x) {
        w.__pebsWgBlatt = "ohne"; // ältere Browser: ohne eigenen Stil
      }
    }
    // Setzt eine Karte ihre Stile später neu, den eigenen wieder dazunehmen
    if (w.__pebsWgBlatt !== "ohne" && Array.isArray(w.adoptedStyleSheets) && !w.adoptedStyleSheets.includes(w.__pebsWgBlatt)) {
      try {
        w.adoptedStyleSheets = [...w.adoptedStyleSheets, w.__pebsWgBlatt];
      } catch (x) {
        /* ohne eigenen Stil */
      }
    }
    if (w.__pebsWgAn) return;
    w.__pebsWgAn = true;
    w.addEventListener("click", (ev) => {
      const el = ev.target && ev.target.closest ? ev.target.closest("[data-pebs-wg]") : null;
      if (el) {
        ev.preventDefault();
        ev.stopPropagation();
        PebsWeitergeben.klick(karte, el);
      } else if (ev.target && ev.target.closest && ev.target.closest(".pebs-wg-form")) {
        ev.stopPropagation(); // Tipp ins Frage-Feld: nichts auf- oder zuklappen
      }
    }, true);
    // Eingaben im Frage-Feld merken (übersteht das Neuzeichnen der Karte) und nicht an die Karte weitergeben
    const eingabe = (ev) => {
      const el = ev.target;
      if (!el || !el.dataset || !el.dataset.pebsWgFeld) return;
      ev.stopPropagation();
      const f = karte.__pebsWgFrage;
      if (f) f[el.dataset.pebsWgFeld] = el.value;
      PebsWeitergeben.schreibmarke(karte, el);
    };
    w.addEventListener("input", eingabe, true);
    w.addEventListener("change", eingabe, true);
    w.addEventListener("keydown", (ev) => {
      if (ev.target && ev.target.dataset && ev.target.dataset.pebsWgFeld) ev.stopPropagation();
    }, true);
    ["focusin", "keyup", "pointerup"].forEach((art) => w.addEventListener(art, (ev) => PebsWeitergeben.schreibmarke(karte, ev.target), true));
    // Verlässt man das Frage-Feld selbst (es ist danach noch da), bleibt es beim Neuzeichnen unausgewählt
    w.addEventListener("focusout", (ev) => {
      const el = ev.target;
      if (!el || !el.dataset || el.dataset.pebsWgFeld !== "text") return;
      setTimeout(() => {
        const f = karte.__pebsWgFrage;
        if (f && el.isConnected && w.activeElement !== el) f.tippt = 0;
      }, 0);
    }, true);
    // Zeichnet die Karte neu, während im Frage-Feld getippt wird: Feld wieder auswählen, Schreibmarke an dieselbe Stelle
    if (!w.__pebsWgBeobachter && typeof MutationObserver === "function") {
      w.__pebsWgBeobachter = new MutationObserver(() => {
        const f = karte.__pebsWgFrage;
        if (!f || !f.tippt || Date.now() - f.tippt > 300000) return;
        const feld = w.querySelector(`[data-pebs-wg-unten="${f.k}"] textarea`);
        if (!feld || w.activeElement === feld || (w.activeElement && w.activeElement !== feld)) return;
        const pos = Math.min(typeof f.pos === "number" ? f.pos : feld.value.length, feld.value.length);
        try {
          feld.focus({ preventScroll: true }); // löst „focusin“ aus und würde die Stelle überschreiben – daher vorher gemerkt
          feld.setSelectionRange(pos, pos);
          f.pos = pos;
        } catch (x) {
          /* Feld nicht auswählbar */
        }
      });
      w.__pebsWgBeobachter.observe(w, { childList: true, subtree: true });
    }
  }

  // Merkt, dass im Frage-Feld getippt wird, und wo die Schreibmarke steht
  static schreibmarke(karte, el) {
    if (!el || !el.dataset || el.dataset.pebsWgFeld !== "text") return;
    const f = karte.__pebsWgFrage;
    if (!f) return;
    f.tippt = Date.now();
    if (typeof el.selectionStart === "number") f.pos = el.selectionStart;
  }

  static async klick(karte, el) {
    const art = el.dataset.pebsWg;
    if (art === "oeffnen") {
      PebsWeitergeben.navigieren(el.getAttribute("href"));
      return;
    }
    if (el.disabled) return;
    const k = el.dataset.pebsWgK;
    const e = karte.__pebsWg && karte.__pebsWg.get(k);
    if (art === "frage-weg") {
      await PebsWeitergeben.frageWeg(karte, el);
      return;
    }
    if (art === "erledigt-zurueck") {
      await PebsWeitergeben.erledigtZurueck(karte, el);
      return;
    }
    if (!e) return;
    if (e.dom) {
      e.text = PebsWeitergeben.bereichText(el, e);
      if (e.text.startsWith(`${e.titel}\n`)) e.text = e.text.slice(e.titel.length + 1);
    }
    if (art === "kopieren") {
      const ok = await PebsWeitergeben.kopieren(PebsWeitergeben.kopierText(e));
      PebsWeitergeben.meldung(karte, el, ok ? "Kopiert" : "Kopieren ging nicht", ok);
    } else if (art === "teilen") {
      await PebsWeitergeben.teilen(karte, el, e);
    } else if (art === "aufgabe") {
      await PebsWeitergeben.alsAufgabe(karte, el, e, k);
    } else if (art === "fragen") {
      PebsWeitergeben.fragenFormular(karte, k);
    } else if (art === "antworten") {
      PebsWeitergeben.fragenFormular(karte, k, el.dataset.pebsWgQ || "");
    } else if (art === "fragen-zu") {
      karte.__pebsWgFrage = null;
      PebsWeitergeben.aktualisieren(karte, k);
    } else if (art === "senden") {
      await PebsWeitergeben.fragenSenden(karte, el, e, k);
    }
  }

  // Sichtbarer Text des Bereichs um die Leiste (ohne Knöpfe, Felder, Symbole und Erklärungen)
  static bereichText(el, e) {
    const leiste = el && el.closest ? el.closest("[data-pebs-wg-leiste]") : null;
    if (!leiste) return e.text || "";
    const wurzel = (typeof e.dom === "string" && leiste.closest(e.dom)) || leiste.parentElement;
    return PebsWeitergeben.domText(wurzel);
  }

  static domText(wurzel) {
    if (!wurzel) return "";
    const BLOCK = /^(DIV|P|LI|TR|H[1-6]|SECTION|TABLE|THEAD|TBODY|UL|OL|DL|DT|DD|DETAILS|SUMMARY|FIGURE|ARTICLE|HEADER|FOOTER|BLOCKQUOTE|PRE|HA-CARD)$/;
    const WEG = /^(BUTTON|SELECT|OPTION|INPUT|TEXTAREA|SCRIPT|STYLE|SVG|HA-ICON|DATALIST|TEMPLATE|CANVAS|IMG)$/;
    // Anzeigeart laut Stil: Ausgeblendetes fällt weg; Kästchen in der Zeile (Chips, Marken) bekommen Abstand
    const anzeige = (n) => {
      try {
        return typeof getComputedStyle === "function" && n.isConnected ? getComputedStyle(n).display || "" : "";
      } catch (_) {
        return "";
      }
    };
    let aus = "";
    const gehe = (n) => {
      if (n.nodeType === 3) {
        aus += n.nodeValue.replace(/\s+/g, " ");
        return;
      }
      if (n.nodeType !== 1) return;
      const t = String(n.tagName).toUpperCase();
      const kl = n.classList;
      if (WEG.test(t) || (kl && (kl.contains("pebs-wg") || kl.contains("pebs-hilfe") || kl.contains("pebs-mk-zettel")))) return;
      if (t === "BR") {
        aus += "\n";
        return;
      }
      const d = n === wurzel ? "" : anzeige(n);
      if (d === "none") return;
      const block = BLOCK.test(t);
      const kaestchen = !block && d !== "" && d !== "inline" && d !== "contents" && !/^table-/.test(d);
      if (block) aus += "\n";
      else if (kaestchen) aus += " ";
      if (t === "DETAILS" && !n.open) {
        const kopf = [...n.children].find((c) => String(c.tagName).toUpperCase() === "SUMMARY");
        if (kopf) gehe(kopf);
        aus += "\n";
        return;
      }
      n.childNodes.forEach(gehe);
      if (t === "TH") aus += ": ";
      else if (t === "TD") aus += "  ";
      if (block) aus += "\n";
      else if (kaestchen) aus += " ";
    };
    gehe(wurzel);
    return aus.split("\n").map((z) => z.replace(/[ \t]+/g, " ").trim()).filter(Boolean).join("\n");
  }

  static kopierText(e) {
    if (e.kopieren !== undefined && e.kopieren !== null) return String(e.kopieren);
    return [e.titel, e.text].map((x) => String(x || "").trim()).filter(Boolean).join("\n\n");
  }

  static teilText(e) {
    const teile = [e.titel, e.text].map((x) => String(x || "").trim()).filter(Boolean);
    if (e.quelle) teile.push(`– aus ${e.quelle} (Home Assistant)`);
    return teile.join("\n\n");
  }

  static kuerzen(t, n) {
    const x = String(t || "").trim();
    return x.length <= n ? x : `${x.slice(0, n - 1).trimEnd()}…`;
  }

  // Zwischenablage – ohne HTTPS (lokale Adresse, VPN) gibt es navigator.clipboard nicht, dann über ein Textfeld
  static async kopieren(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (x) {
      /* weiter mit dem alten Weg */
    }
    const feld = document.createElement("textarea");
    feld.value = text;
    feld.setAttribute("readonly", "");
    feld.style.cssText = "position:fixed;top:0;left:0;width:1px;height:1px;opacity:0;";
    document.body.appendChild(feld);
    feld.select();
    try {
      feld.setSelectionRange(0, text.length);
    } catch (x) {
      /* nicht überall nötig */
    }
    let ok = false;
    try {
      ok = document.execCommand("copy");
    } catch (x) {
      ok = false;
    }
    feld.remove();
    return ok;
  }

  // Android-App von Home Assistant (WebView mit der Schnittstelle „externalApp“)
  static androidApp() {
    const ua = (typeof navigator !== "undefined" && navigator.userAgent) || "";
    return !!window.externalApp || (/Android/i.test(ua) && /Home ?Assistant\//i.test(ua));
  }

  // Die WebView der Android-App kennt navigator.share nicht – dort öffnet ein intent:-Link die Auswahl „Teilen mit …“
  static async teilen(karte, el, e) {
    const titel = e.betreff || e.titel || "";
    const text = PebsWeitergeben.teilText(e);
    if (PebsWeitergeben.androidApp()) {
      const k = encodeURIComponent;
      window.location.href = `intent:#Intent;action=android.intent.action.SEND;type=text/plain;S.android.intent.extra.SUBJECT=${k(titel)};S.android.intent.extra.TEXT=${k(text)};end`;
      return;
    }
    if (navigator.share) {
      try {
        await navigator.share({ title: titel, text });
        return;
      } catch (err) {
        if (err && err.name === "AbortError") return; // Auswahl geschlossen
      }
    }
    const ok = await PebsWeitergeben.kopieren(text);
    PebsWeitergeben.meldung(karte, el, ok ? "Kopiert – in der App einfügen" : "Teilen geht hier nicht", ok);
  }

  static aufgabenDa(karte) {
    const h = karte && karte._hass;
    return !!((h && h.services && h.services.familienaufgaben)
      || (typeof customElements !== "undefined" && customElements.get(PebsWeitergeben.FA_KARTE)));
  }

  // Sprunglink zur Aufgabe auf der Seite mit der Karte von peBs Familienaufgaben (Option „Link“ der Integration)
  static faLink(hass, id) {
    const st = (hass && hass.states) || {};
    let s = st["sensor.familienaufgaben"];
    if (!s) {
      const n = Object.keys(st).find((x) => x.startsWith("sensor.familienaufgaben") && "in_planung" in ((st[x] && st[x].attributes) || {}));
      s = n ? st[n] : null;
    }
    const basis = (s && s.attributes && s.attributes.link) || "/familienaufgaben";
    return `${basis}${basis.includes("?") ? "&" : "?"}aufgabe=${encodeURIComponent(id)}`;
  }

  // Formular von peBs Familienaufgaben vorausgefüllt über dieser Seite (ab Familienaufgaben 1.10.0); ältere Fassungen
  // legen nach Rückfrage direkt an. Abbrechen, Schließen oder die Zurück-Taste legen nichts an.
  static async alsAufgabe(karte, el, e, k) {
    const hass = karte._hass;
    const vorlage = {
      titel: PebsWeitergeben.kuerzen(String(e.aufgabe || e.titel || e.text || "").replace(/\s+/g, " "), 120),
      notiz: PebsWeitergeben.kuerzen(e.notiz || PebsWeitergeben.teilText(e), 5000),
      tags: Array.isArray(e.tags) ? e.tags : e.tags ? [e.tags] : [],
      quelle: e.quelle || "",
      verweis: k,
    };
    const tag = (x) => (/^\d{4}-\d{2}-\d{2}$/.test(String(x || "")) ? String(x) : "");
    if (tag(e.frist)) vorlage.frist = tag(e.frist);
    if (tag(e.geplant)) vorlage.geplant = tag(e.geplant);
    const K = typeof customElements !== "undefined" ? customElements.get(PebsWeitergeben.FA_KARTE) : null;
    let r = null;
    el.disabled = true;
    try {
      if (K && typeof K.neueAufgabe === "function") {
        r = await K.neueAufgabe(hass, vorlage); // null = abgebrochen
      } else if (hass && hass.services && hass.services.familienaufgaben && hass.services.familienaufgaben.speichern) {
        // eslint-disable-next-line no-alert
        if (!confirm(`Aufgabe „${vorlage.titel}“ in peBs Familienaufgaben anlegen?`)) return;
        const aufgabe = { titel: vorlage.titel, notiz: vorlage.notiz, tags: vorlage.tags, verweis: k };
        if (vorlage.frist && vorlage.frist >= PebsWeitergeben.heute()) aufgabe.frist = vorlage.frist;
        if (vorlage.geplant && vorlage.geplant >= PebsWeitergeben.heute()) aufgabe.geplant = vorlage.geplant;
        const w = await hass.callWS({ type: "call_service", domain: "familienaufgaben", service: "speichern", service_data: { aufgabe }, return_response: true });
        const a = (w && w.response) || {};
        if (!a.ok || !a.aufgabe) throw new Error(a.fehler || "Speichern ging nicht.");
        r = { id: a.aufgabe.id, titel: a.aufgabe.titel };
        PebsWeitergeben.meldung(karte, el, "Aufgabe angelegt", true);
      } else {
        PebsWeitergeben.meldung(karte, el, "peBs Familienaufgaben fehlt", false);
      }
    } catch (err) {
      PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
    } finally {
      el.disabled = false;
    }
    if (r && r.id) {
      const mitVerweis = !!(hass && hass.services && hass.services.familienaufgaben && hass.services.familienaufgaben.verweise);
      PebsWeitergeben.merken(k, { id: r.id, titel: r.titel || vorlage.titel, link: r.link || PebsWeitergeben.faLink(hass, r.id), verweis: mitVerweis });
      PebsWeitergeben.aktualisieren(karte, k);
      PebsWeitergeben.verweiseLaden(karte, true);
    }
  }

  static heute() {
    const d = new Date();
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  }

  // Angelegte Aufgaben aus peBs Familienaufgaben (ab 1.13.0): Verweis → { id, titel, status, link } – für alle Karten
  // der Seite zusammen, höchstens einmal je Minute (sofort = nach dem Anlegen); ohne den Dienst bleibt es beim Gerät
  static async verweiseLaden(karte, sofort = false) {
    const hass = karte && karte._hass;
    if (!hass || !hass.services || !hass.services.familienaufgaben || !hass.services.familienaufgaben.verweise) return;
    if (typeof hass.callWS !== "function") return;
    const s = PebsWeitergeben.server || (PebsWeitergeben.server = { zeit: 0, laeuft: null, liste: null });
    if (s.laeuft) {
      if (!sofort) return;
      await s.laeuft;
    }
    if (!sofort && Date.now() - s.zeit < 60000) return;
    const start = Date.now();
    s.zeit = start;
    s.laeuft = (async () => {
      try {
        const w = await hass.callWS({ type: "call_service", domain: "familienaufgaben", service: "verweise", service_data: {}, return_response: true });
        const v = w && w.response && w.response.verweise;
        if (v && typeof v === "object") {
          s.liste = v;
          s.stand = start;
        }
      } catch (x) {
        /* ohne Liste: nur, was dieses Gerät sich gemerkt hat */
      }
    })();
    await s.laeuft;
    s.laeuft = null;
    for (const kk of [...(PebsWeitergeben.karten || [])]) {
      if (!kk.isConnected) PebsWeitergeben.karten.delete(kk);
      else if (kk.shadowRoot && typeof kk.shadowRoot.querySelectorAll === "function") {
        kk.shadowRoot.querySelectorAll("[data-pebs-wg-unten]").forEach((u) => PebsWeitergeben.angelegtZeigen(kk, u.dataset.pebsWgUnten));
      }
    }
  }

  // Aufgabe zu einem Eintrag: aus peBs Familienaufgaben (jedes Gerät), sonst was sich dieses Gerät gemerkt hat
  static angelegt(k) {
    const liste = PebsWeitergeben.server && PebsWeitergeben.server.liste;
    const a = liste && liste[k];
    if (a && a.id) return { id: a.id, titel: a.titel, link: a.link, erledigt: a.status === "erledigt" };
    const g = PebsWeitergeben.gemerkt()[k] || null;
    // mit Verweis angelegt, laut der Liste (geholt nach dem Anlegen) aber nicht mehr da: inzwischen gelöscht
    if (g && (g.verweis || g.server) && liste && (PebsWeitergeben.server.stand || 0) > (g.zeit || 0)) return null;
    return g;
  }

  static angelegtHtml(k) {
    const a = PebsWeitergeben.angelegt(k);
    if (!a || !a.link) return "";
    const esc = PebsWeitergeben.esc;
    return `<span class="pebs-wg-angelegt"><ha-icon icon="mdi:clipboard-check-outline"></ha-icon><span>Als Aufgabe angelegt: <a href="${esc(a.link)}" data-pebs-wg="oeffnen" title="In peBs Familienaufgaben öffnen">${esc(a.titel || "öffnen")}</a>${a.erledigt ? " · erledigt" : ""}</span></span>`;
  }

  // Nur den Hinweis „Als Aufgabe angelegt“ unter einer Leiste erneuern (das Frage-Feld bleibt, wie es ist)
  static angelegtZeigen(karte, k) {
    const w = karte.shadowRoot;
    if (!w || typeof w.querySelectorAll !== "function") return;
    const neu = PebsWeitergeben.angelegtHtml(k);
    w.querySelectorAll(`[data-pebs-wg-unten="${k}"]`).forEach((u) => {
      const alt = u.querySelector(".pebs-wg-angelegt");
      if ((alt ? alt.outerHTML : "") === neu) return;
      if (alt) alt.remove();
      if (neu) u.insertAdjacentHTML("afterbegin", neu);
    });
  }

  // Angelegte Aufgaben je Eintrag auf diesem Gerät (Browser bzw. App) – peBs Familienaufgaben gleicht den Speicher ab,
  // daher nach 20 Sekunden neu lesen
  static gemerkt() {
    if (!PebsWeitergeben.liste || Date.now() - (PebsWeitergeben.listeZeit || 0) > 20000) {
      PebsWeitergeben.listeZeit = Date.now();
      let d = {};
      try {
        d = JSON.parse(window.localStorage.getItem(PebsWeitergeben.SPEICHER) || "{}") || {};
      } catch (x) {
        d = {};
      }
      PebsWeitergeben.liste = d && typeof d === "object" ? d : {};
    }
    return PebsWeitergeben.liste;
  }

  static merken(k, a) {
    PebsWeitergeben.liste = null; // andere Karten haben vielleicht inzwischen etwas gemerkt
    const d = PebsWeitergeben.gemerkt();
    d[k] = { ...a, zeit: Date.now() };
    const alle = Object.entries(d);
    if (alle.length > 300) alle.sort((x, y) => (x[1].zeit || 0) - (y[1].zeit || 0)).slice(0, alle.length - 300).forEach(([n]) => delete d[n]);
    try {
      window.localStorage.setItem(PebsWeitergeben.SPEICHER, JSON.stringify(d));
    } catch (x) {
      /* ohne Speicher nur bis zum Neuladen */
    }
  }

  // Unter den Knöpfen: angelegte Aufgabe, Hinweis nach dem Senden, Frage-Feld, Fragen mit Antworten
  static untenHtml(karte, k, e) {
    const esc = PebsWeitergeben.esc;
    let html = PebsWeitergeben.angelegtHtml(k);
    if (!e || e.fragen === false) return html;
    const h = PebsWeitergeben.hinweise.get(k);
    if (h && Date.now() - h.zeit < 120000) html += `<div class="pebs-wg-klein">${esc(h.text)}</div>`;
    const f = karte.__pebsWgFrage;
    if (f && f.k === k && !f.auf) html += PebsWeitergeben.formularHtml(f, k, e); // „Antworten“: unter der Antwort
    return html + PebsWeitergeben.fragenHtml(karte, k, e);
  }

  // Nach einer Änderung nur die Teile unter den Knöpfen neu zeichnen (die Karte selbst bleibt, wie sie ist)
  static aktualisieren(karte, k) {
    const w = karte.shadowRoot;
    if (!w || typeof w.querySelectorAll !== "function") return;
    const e = karte.__pebsWg && karte.__pebsWg.get(k);
    w.querySelectorAll(`[data-pebs-wg-unten="${k}"]`).forEach((u) => {
      u.innerHTML = PebsWeitergeben.untenHtml(karte, k, e);
    });
  }

  // ---- Claude fragen (über den peBs Assistenten)

  static fragenDa(karte, e) {
    if (!e || e.fragen === false || !e.quelle) return false;
    const h = karte && karte._hass;
    if (!(h && h.services && h.services.pebs_assistent && h.services.pebs_assistent.frage)) return false;
    const c = PebsWeitergeben.fragenCache.get(e.quelle);
    return !(c && c.darf === false);
  }

  static fragenLaden(karte, herkunft, jetzt = false) {
    const hass = karte && karte._hass;
    if (!hass || typeof hass.callWS !== "function") return Promise.resolve();
    let c = PebsWeitergeben.fragenCache.get(herkunft);
    if (!c) {
      c = { zeit: 0, liste: [], darf: true, laedt: null, karten: new Set() };
      PebsWeitergeben.fragenCache.set(herkunft, c);
    }
    c.karten.add(karte);
    if (c.laedt) return c.laedt;
    if (!jetzt && Date.now() - c.zeit < 120000) return Promise.resolve();
    c.laedt = hass.callWS({ type: "pebs_assistent/fragen", herkunft }).then((r) => {
      c.liste = (r && r.fragen) || [];
      c.sofort = !!(r && r.sofort);
      c.naechster = (r && r.naechster_lauf) || "";
      c.darf = true;
    }).catch((err) => {
      if (err && (err.code === "unauthorized" || /unauthori/i.test(String(err.message || err.code || "")))) c.darf = false;
    }).finally(() => {
      c.zeit = Date.now();
      c.laedt = null;
      [...c.karten].forEach((kt) => {
        if (kt.isConnected === false) {
          c.karten.delete(kt);
          return;
        }
        (kt.__pebsWg ? [...kt.__pebsWg.entries()] : []).forEach(([k, e]) => {
          if (e.quelle === herkunft) PebsWeitergeben.aktualisieren(kt, k);
        });
      });
      // Offene Fragen: in einer Minute wieder nachsehen
      clearTimeout(c.uhr);
      if (c.karten.size && c.liste.some((f) => (f.auftraege || []).some((x) => PebsWeitergeben.OFFEN.includes(x.status)))) {
        c.uhr = setTimeout(() => {
          const kt = [...c.karten].find((x) => x.isConnected !== false);
          if (kt) PebsWeitergeben.fragenLaden(kt, herkunft, true);
        }, 60000);
      }
    });
    return c.laedt;
  }

  // auf = Kennung der Antwort von Claude, auf die man antwortet („Antworten“) – das Feld steht dann unter ihr
  static fragenFormular(karte, k, auf = "") {
    const alt = karte.__pebsWgFrage;
    karte.__pebsWgFrage = alt && alt.k === k && (alt.auf || "") === auf ? null : { k, text: "", wann: "sofort", auf };
    if (alt && alt.k !== k) PebsWeitergeben.aktualisieren(karte, alt.k);
    PebsWeitergeben.aktualisieren(karte, k);
    if (karte.__pebsWgFrage) {
      const feld = karte.shadowRoot && karte.shadowRoot.querySelector(`[data-pebs-wg-unten="${k}"] textarea`);
      if (feld) feld.focus();
    }
  }

  static formularHtml(f, k, e) {
    const esc = PebsWeitergeben.esc;
    const c = PebsWeitergeben.fragenCache.get(e.quelle) || {};
    const optionen = [["sofort", c.sofort === false ? "Sofort (ohne Token: beim nächsten Lauf)" : "Sofort"], ["stunden:1", "In 1 Stunde"],
      ["stunden:3", "In 3 Stunden"], ["morgen", "Morgen früh"], ["lauf", "Mit dem nächsten Lauf"]];
    const platz = f.auf ? "Deine Antwort – z. B. „Passt so, ist für mich in Ordnung“"
      : "Frage an Claude zu diesem Eintrag – z. B. „Was ist das?“ oder „Was soll ich tun?“";
    const abhaken = e.erledigen ? " Schreibst du, dass die Sache für dich erledigt oder in Ordnung ist, hakt Claude den Eintrag selbst ab – mit „Rückgängig“ darunter." : "";
    return `<div class="pebs-wg-form${f.auf ? " pebs-wg-antwort" : ""}"><textarea data-pebs-wg-feld="text" rows="2" placeholder="${esc(platz)}">${esc(f.text || "")}</textarea>`
      + `<div class="pebs-wg-zeile"><select data-pebs-wg-feld="wann">${optionen.map(([w, t]) => `<option value="${w}"${w === f.wann ? " selected" : ""}>${esc(t)}</option>`).join("")}</select>`
      + `<button type="button" class="pebs-wg-knopf" data-pebs-wg="senden" data-pebs-wg-k="${k}"><ha-icon icon="mdi:send"></ha-icon><span>Senden</span></button>`
      + `<button type="button" class="pebs-wg-knopf pebs-wg-leise" data-pebs-wg="fragen-zu" data-pebs-wg-k="${k}"><span>Abbrechen</span></button></div>`
      + `<div class="pebs-wg-klein">${f.auf ? "Claude sieht dazu seine Antwort darüber und den Text dieses Eintrags." : "Claude bekommt dazu den Text dieses Eintrags (wie bei „Kopieren“) und kann in peBs Kontoauszüge und Paperless nachsehen – nur lesend."}${abhaken} Beantwortet wird über die Claude-Aufgabe des peBs Assistenten.</div></div>`;
  }

  static async fragenSenden(karte, el, e, k) {
    const f = karte.__pebsWgFrage || {};
    const feld = karte.shadowRoot && karte.shadowRoot.querySelector(`[data-pebs-wg-unten="${k}"] textarea`);
    const text = String((feld && feld.value) || f.text || "").trim();
    if (!text) {
      PebsWeitergeben.meldung(karte, el, "Bitte eine Frage eingeben", false);
      return;
    }
    const [wann, stunden] = String(f.wann || "sofort").split(":");
    if (e.dom) e.text = PebsWeitergeben.bereichText(el, e);
    el.disabled = true;
    try {
      const r = await karte._hass.callWS({
        type: "call_service", domain: "pebs_assistent", service: "frage", return_response: true,
        service_data: {
          herkunft: e.quelle, schluessel: k, titel: PebsWeitergeben.kuerzen(e.titel || "", 160),
          kontext: PebsWeitergeben.kuerzen([e.titel, e.text].filter(Boolean).join("\n\n"), 4000), text, wann,
          ...(stunden ? { stunden: Number(stunden) } : {}), pfad: `${window.location.pathname}${window.location.search}`.slice(0, 300),
          ...(f.auf ? { antwort_auf: f.auf } : {}), ...(e.erledigen ? { erledigen: e.erledigen } : {}),
        },
      });
      const a = (r && r.response) || {};
      if (!a.ok) throw new Error(a.fehler || "Senden ging nicht.");
      karte.__pebsWgFrage = null;
      PebsWeitergeben.hinweise.set(k, { text: a.hinweis || "Gesendet.", zeit: Date.now() });
      PebsWeitergeben.aktualisieren(karte, k);
      await PebsWeitergeben.fragenLaden(karte, e.quelle, true);
    } catch (err) {
      PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
    } finally {
      el.disabled = false;
    }
  }

  static zeitText(iso) {
    if (!iso) return "";
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return "";
    const heute = new Date();
    const uhr = d.toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
    if (d.toDateString() === heute.toDateString()) return `heute ${uhr}`;
    const morgen = new Date(heute.getTime() + 86400000);
    if (d.toDateString() === morgen.toDateString()) return `morgen ${uhr}`;
    return `${d.toLocaleDateString("de-DE", { day: "2-digit", month: "2-digit" })} ${uhr}`;
  }

  static fragenHtml(karte, k, e) {
    const c = PebsWeitergeben.fragenCache.get(e.quelle);
    const f = c && (c.liste || []).find((x) => x.schluessel === k);
    if (!f || !(f.auftraege || []).length) return "";
    const esc = PebsWeitergeben.esc;
    const zt = PebsWeitergeben.zeitText;
    const lauf = `beim nächsten Lauf${c.naechster ? ` (${zt(c.naechster)})` : ""}`;
    const liste = f.auftraege.slice(-5);
    const offenesFeld = karte.__pebsWgFrage && karte.__pebsWgFrage.k === k ? karte.__pebsWgFrage : null;
    return liste.map((x, i) => {
      const stand = {
        geplant: `geplant für ${zt(x.faellig)}`,
        faellig: x.wann === "lauf" || !c.sofort ? `kommt ${lauf} dran` : "Claude wird gestartet …",
        laeuft: `Claude arbeitet daran${x.gestartet ? ` (seit ${zt(x.gestartet)})` : ""}`,
        beantwortet: `beantwortet ${zt(x.beantwortet)}`,
        abgebrochen: "abgebrochen",
        fehler: x.fehler || "nicht beantwortet",
      }[x.status] || x.status;
      const neu = x.status === "beantwortet" && (!x.gelesen || PebsWeitergeben.neuGezeigt.has(x.id));
      if (x.status === "beantwortet" && !x.gelesen && !PebsWeitergeben.neuGezeigt.has(x.id)) {
        PebsWeitergeben.neuGezeigt.add(x.id);
        karte._hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "auftrag", service_data: { aktion: "gelesen", auftrag: x.id } }).catch(() => {});
      }
      const offen = PebsWeitergeben.OFFEN.includes(x.status);
      let html = `<div class="pebs-wg-auftrag${neu ? " pebs-wg-neu" : ""}"><div class="pebs-wg-q"><ha-icon icon="mdi:account-question-outline"></ha-icon><div><div class="pebs-wg-text">${esc(x.text)}</div><div class="pebs-wg-klein">${esc(stand)}${neu ? " · <b>neu</b>" : ""}</div></div></div>`;
      if (x.antwort) {
        const quellen = (x.quellen || []).map((q) => q.titel || (q.paperless_id ? `Paperless #${q.paperless_id}` : "")).filter(Boolean);
        const wg = PebsWeitergeben.knoepfe(karte, {
          id: `antwort:${x.id}`, titel: `Antwort von Claude: ${e.titel || ""}`, fragen: false, quelle: e.quelle, tags: e.tags,
          aufgabe: `${e.titel || ""}: ${String(x.text || "").split("\n")[0]}`, kopieren: x.antwort,
          text: [`Frage (${zt(x.erstellt)}):\n${x.text}`, `Antwort von Claude (${zt(x.beantwortet)}):\n${x.antwort}`, x.erledigt && x.erledigt.ok && !x.erledigt.zurueck ? `Von Claude abgehakt: ${x.erledigt.text}` : "", quellen.length ? `Quellen:\n${quellen.map((q) => `• ${q}`).join("\n")}` : "", `Zum Eintrag:\n${e.text || ""}`].filter(Boolean).join("\n\n"),
        }, { kompakt: true });
        html += `<div class="pebs-wg-a"><ha-icon icon="mdi:robot-outline"></ha-icon><div><div class="pebs-wg-text">${esc(x.antwort)}</div>${quellen.length ? `<div class="pebs-wg-klein">Quellen: ${esc(quellen.join(" · "))}</div>` : ""}${PebsWeitergeben.erledigtHtml(k, x)}${wg}</div></div>`;
      }
      // „Antworten“ nur unter der letzten Antwort – das Feld öffnet sich direkt darunter
      const antworten = i === liste.length - 1 && x.status === "beantwortet" ? `<button type="button" class="pebs-wg-knopf" data-pebs-wg="antworten" data-pebs-wg-k="${k}" data-pebs-wg-q="${esc(x.id)}" title="Claude auf diese Antwort antworten – direkt hier"><ha-icon icon="mdi:reply-outline"></ha-icon><span>Antworten</span></button>` : "";
      html += `<div class="pebs-wg-zeile">${antworten}<button type="button" class="pebs-wg-knopf pebs-wg-leise" data-pebs-wg="frage-weg" data-pebs-wg-k="${k}" data-pebs-wg-q="${esc(x.id)}" data-pebs-wg-aktion="${offen ? "abbrechen" : "entfernen"}"><span>${offen ? "Abbrechen" : "Entfernen"}</span></button></div>`;
      if (offenesFeld && offenesFeld.auf === x.id) html += PebsWeitergeben.formularHtml(offenesFeld, k, e);
      return `${html}</div>`;
    }).join("");
  }

  static async frageWeg(karte, el) {
    const k = el.dataset.pebsWgK;
    const e = karte.__pebsWg && karte.__pebsWg.get(k);
    el.disabled = true;
    try {
      await karte._hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "auftrag", return_response: true, service_data: { aktion: el.dataset.pebsWgAktion, auftrag: el.dataset.pebsWgQ } });
    } catch (err) {
      PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
    }
    if (e) await PebsWeitergeben.fragenLaden(karte, e.quelle, true);
  }

  // Ab Assistent 1.68.0: Claude hat den Eintrag abgehakt (bzw. es ging nicht, bzw. es ist zurückgenommen)
  static erledigtHtml(k, x) {
    const r = x && x.erledigt;
    if (!r || !r.text) return "";
    const esc = PebsWeitergeben.esc;
    const zt = PebsWeitergeben.zeitText;
    if (r.zurueck) return `<div class="pebs-wg-erl pebs-wg-erl-zurueck"><ha-icon icon="mdi:undo-variant"></ha-icon><span>${esc(r.zurueck_text || "Abhaken zurückgenommen")} · ${esc(zt(r.zurueck))}</span></div>`;
    if (!r.ok) return `<div class="pebs-wg-erl pebs-wg-erl-fehler"><ha-icon icon="mdi:alert-circle-outline"></ha-icon><span>Nicht abgehakt: ${esc(r.text)}</span></div>`;
    return `<div class="pebs-wg-erl"><ha-icon icon="mdi:check-circle-outline"></ha-icon><span>${esc(String(r.text).replace(/\.\s*$/, ""))} – von Claude${r.zeit ? `, ${esc(zt(r.zeit))}` : ""}</span>`
      + `<button type="button" class="pebs-wg-knopf pebs-wg-leise" data-pebs-wg="erledigt-zurueck" data-pebs-wg-k="${k}" data-pebs-wg-q="${esc(x.id)}" title="Den Eintrag wieder öffnen"><ha-icon icon="mdi:undo-variant"></ha-icon><span>Rückgängig</span></button></div>`;
  }

  static async erledigtZurueck(karte, el) {
    const k = el.dataset.pebsWgK;
    const e = karte.__pebsWg && karte.__pebsWg.get(k);
    el.disabled = true;
    try {
      const r = await karte._hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "auftrag", return_response: true, service_data: { aktion: "erledigt_zurueck", auftrag: el.dataset.pebsWgQ } });
      const a = (r && r.response) || {};
      if (!a.ok) throw new Error(a.fehler || "Zurücknehmen ging nicht.");
      PebsWeitergeben.hinweise.set(k, { text: a.text || "Zurückgenommen.", zeit: Date.now() });
    } catch (err) {
      PebsWeitergeben.meldung(karte, el, `Ging nicht: ${(err && err.message) || err}`, false);
    } finally {
      el.disabled = false;
    }
    if (e) await PebsWeitergeben.fragenLaden(karte, e.quelle, true);
  }

  // Kurze Rückmeldung am Knopf (ist er inzwischen neu gezeichnet, am neuen)
  static meldung(karte, el, text, ok = true) {
    const w = karte.shadowRoot;
    if (el && !el.isConnected && w && typeof w.querySelector === "function") {
      el = w.querySelector(`[data-pebs-wg="${el.dataset.pebsWg}"][data-pebs-wg-k="${el.dataset.pebsWgK}"]`) || el;
    }
    if (!el || !el.isConnected) return;
    if (el.__pebsWgVorher === undefined) el.__pebsWgVorher = el.innerHTML;
    el.innerHTML = `<ha-icon icon="${ok ? "mdi:check" : "mdi:alert-circle-outline"}"></ha-icon><span>${PebsWeitergeben.esc(text)}</span>`;
    el.classList.toggle("pebs-wg-ok", !!ok);
    el.classList.toggle("pebs-wg-fehler", !ok);
    clearTimeout(el.__pebsWgUhr);
    el.__pebsWgUhr = setTimeout(() => {
      el.innerHTML = el.__pebsWgVorher;
      el.__pebsWgVorher = undefined;
      el.classList.remove("pebs-wg-ok", "pebs-wg-fehler");
    }, 2500);
  }

  static navigieren(pfad) {
    if (!pfad) return;
    if (/^https?:/i.test(pfad)) {
      window.open(pfad, "_blank", "noopener");
      return;
    }
    window.history.pushState(null, "", pfad);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }

  static esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
}
PebsWeitergeben.FA_KARTE = "familienaufgaben-karte";
PebsWeitergeben.SPEICHER = "pebs-weitergeben-aufgaben";
PebsWeitergeben.OFFEN = ["geplant", "faellig", "laeuft"];
PebsWeitergeben.liste = null;
PebsWeitergeben.fragenCache = new Map(); // Herkunft → { zeit, liste, darf, sofort, naechster, laedt, karten, uhr }
PebsWeitergeben.hinweise = new Map(); // Schlüssel → Hinweis nach dem Senden
PebsWeitergeben.neuGezeigt = new Set(); // Antworten, die beim Zeigen neu waren (bleiben bis zum Neuladen markiert)
PebsWeitergeben.STIL = `.pebs-wg { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:8px 0 2px; }
  .pebs-wg .pebs-wg-knopf.pebs-wg-knopf { all:unset; box-sizing:border-box; display:inline-flex; align-items:center; gap:5px; min-height:30px;
    padding:4px 12px; margin:0; border-radius:16px; border:1px solid var(--divider-color, #ddd); font:inherit; font-size:.85rem; line-height:1.2;
    white-space:nowrap; color:var(--primary-color, #03a9f4); background:transparent; cursor:pointer; -webkit-user-select:none; user-select:none; }
  .pebs-wg .pebs-wg-knopf.pebs-wg-knopf ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:0; color:inherit; }
  .pebs-wg .pebs-wg-knopf.pebs-wg-knopf:hover { background:rgba(var(--rgb-primary-color, 3, 169, 244), .08); }
  .pebs-wg .pebs-wg-knopf.pebs-wg-knopf:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
  .pebs-wg .pebs-wg-knopf.pebs-wg-knopf[disabled] { opacity:.55; cursor:progress; }
  .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-ok { color:var(--success-color, #43a047); border-color:currentColor; }
  .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-fehler { color:var(--error-color, #db4437); border-color:currentColor; white-space:normal; }
  .pebs-wg .pebs-wg-knopf.pebs-wg-knopf.pebs-wg-leise { color:var(--secondary-text-color, #727272); }
  .pebs-wg.pebs-wg-kompakt { margin:6px 0 0; gap:4px; }
  .pebs-wg.pebs-wg-kompakt .pebs-wg-knopf.pebs-wg-knopf { min-height:26px; padding:2px 9px; font-size:.78rem; }
  .pebs-wg.pebs-wg-kompakt .pebs-wg-knopf.pebs-wg-knopf ha-icon { --mdc-icon-size:16px; width:16px; height:16px; }
  .pebs-wg .pebs-wg-unten { flex-basis:100%; min-width:0; display:flex; flex-direction:column; gap:6px; }
  .pebs-wg .pebs-wg-unten:empty { display:none; }
  .pebs-wg .pebs-wg-angelegt { display:flex; align-items:center; gap:6px; font-size:.82rem; color:var(--secondary-text-color, #727272); }
  .pebs-wg .pebs-wg-angelegt ha-icon { --mdc-icon-size:16px; width:16px; height:16px; display:inline-flex; flex:none; margin:0; color:var(--success-color, #43a047); }
  .pebs-wg .pebs-wg-angelegt a { color:var(--primary-color, #03a9f4); cursor:pointer; text-decoration:none; }
  .pebs-wg .pebs-wg-klein { font-size:.78rem; line-height:1.35; color:var(--secondary-text-color, #727272); }
  .pebs-wg .pebs-wg-form { display:flex; flex-direction:column; gap:6px; padding:8px; border:1px solid var(--divider-color, #ddd); border-radius:10px; }
  .pebs-wg .pebs-wg-form textarea { box-sizing:border-box; width:100%; min-height:54px; resize:vertical; margin:0; font:inherit; font-size:.9rem;
    padding:6px 8px; border-radius:8px; border:1px solid var(--divider-color, #ddd); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
  .pebs-wg .pebs-wg-form select { box-sizing:border-box; max-width:100%; margin:0; font:inherit; font-size:.85rem; padding:4px 6px; border-radius:8px;
    border:1px solid var(--divider-color, #ddd); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
  .pebs-wg .pebs-wg-zeile { display:flex; flex-wrap:wrap; align-items:center; gap:6px; }
  .pebs-wg .pebs-wg-auftrag { border:1px solid var(--divider-color, #ddd); border-radius:10px; padding:6px 10px; font-size:.88rem; line-height:1.4; }
  .pebs-wg .pebs-wg-auftrag.pebs-wg-neu { border-color:var(--success-color, #43a047); }
  .pebs-wg .pebs-wg-q, .pebs-wg .pebs-wg-a { display:flex; align-items:flex-start; gap:8px; }
  .pebs-wg .pebs-wg-q > div, .pebs-wg .pebs-wg-a > div { min-width:0; flex:1; }
  .pebs-wg .pebs-wg-a { margin-top:6px; padding-top:6px; border-top:1px dashed var(--divider-color, #ddd); }
  .pebs-wg .pebs-wg-q > ha-icon, .pebs-wg .pebs-wg-a > ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:1px 0 0; color:var(--secondary-text-color, #727272); }
  .pebs-wg .pebs-wg-a > ha-icon { color:var(--primary-color, #03a9f4); }
  .pebs-wg .pebs-wg-text { white-space:pre-line; overflow-wrap:anywhere; }
  .pebs-wg .pebs-wg-auftrag .pebs-wg-zeile { margin-top:4px; }
  .pebs-wg .pebs-wg-auftrag .pebs-wg-form.pebs-wg-antwort { margin-top:6px; }
  .pebs-wg .pebs-wg-erl { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin-top:6px; padding:4px 8px; border-radius:8px;
    font-size:.85rem; line-height:1.35; background:rgba(67, 160, 71, .1); }
  .pebs-wg .pebs-wg-erl > span { flex:1; min-width:160px; overflow-wrap:anywhere; }
  .pebs-wg .pebs-wg-erl > ha-icon { --mdc-icon-size:18px; width:18px; height:18px; display:inline-flex; flex:none; margin:0; color:var(--success-color, #43a047); }
  .pebs-wg .pebs-wg-erl.pebs-wg-erl-fehler { background:rgba(219, 68, 55, .08); }
  .pebs-wg .pebs-wg-erl.pebs-wg-erl-fehler > ha-icon { color:var(--error-color, #db4437); }
  .pebs-wg .pebs-wg-erl.pebs-wg-erl-zurueck { background:transparent; padding-left:0; color:var(--secondary-text-color, #727272); }
  .pebs-wg .pebs-wg-erl.pebs-wg-erl-zurueck > ha-icon { color:inherit; }
  @media print { .pebs-wg { display:none !important; } }`;
// ------------------------------------------------------------------ Ende „Weitergeben“

// ------------------------------------------------------------------ Verbund (gleich in allen peBs-Karten)
// peBs-Verbund: Unter jedem Eintrag (Meldung, Hinweis, Aufgabe, Frage …) steht eingeklappt eine Kurzzeile „Dazu in
// anderen Integrationen: …“ – was die Zentrale im peBs Assistenten (Dienst zusammenhang, ab Assistent 1.69.0) zu
// diesem Eintrag in den anderen peBs-Integrationen findet: dieselbe Sache dort (mit Stand), Buchungen, Bestellungen,
// Dokumente, Mails, Claude-Fragen und Aufgaben. Antippen klappt alles auf, „Öffnen“ springt zum Eintrag. Wurde
// dieselbe Sache woanders erledigt, steht darunter „Erledigt in … am …“. Ohne die Zentrale fehlt die Zeile; findet
// sie nichts, auch.
// Karte: PebsVerbund.html(karte, { herkunft, id, schluessel, bezuege }) gibt die Zeile als HTML zurück – herkunft =
// Domain der Integration, id = Kennung des Eintrags dort, schluessel = Schlüssel aus „Weitergeben“
// (PebsWeitergeben.schluessel, daran hängen Claude-Fragen und Aufgaben), bezuege = Liste „art:wert“ (buchung:…,
// vertrag:…, bestellnr:…, vertragsnr:…, paperless:…, mail:…; Beschreibung in docs/verbund.md im Repo
// peBs-Assistent). Die Kurzzeilen aller gezeigten Einträge holt der Baustein gesammelt mit einem Aufruf kurz nach
// dem Zeichnen (gemerkt PebsVerbund.MERKEN_MS), das Aufgeklappte beim Antippen. Er zeichnet nur seine eigene Zeile
// neu – die Karte muss dafür nichts tun. Klicks fängt er an this.shadowRoot ab (Erfassungsphase).
class PebsVerbund {
  static html(karte, e) {
    if (!karte || !e || !e.herkunft || !e.id || !PebsVerbund.da(karte)) return "";
    const k = PebsVerbund.schluessel(e);
    PebsVerbund.eintraege.set(k, {
      herkunft: String(e.herkunft), id: String(e.id), schluessel: e.schluessel ? String(e.schluessel) : "",
      bezuege: (Array.isArray(e.bezuege) ? e.bezuege : []).map(String).slice(0, 80),
    });
    PebsVerbund.binden(karte);
    PebsVerbund.planen(karte, k);
    return `<div class="pebs-vb" data-pebs-vb="${k}">${PebsVerbund.zeile(k)}</div>`;
  }

  static da(karte) {
    const s = karte && karte._hass && karte._hass.services;
    return !!(s && s.pebs_assistent && s.pebs_assistent.zusammenhang);
  }

  static schluessel(e) {
    const s = `${e.herkunft}|${e.id}`;
    let h = 0x811c9dc5;
    for (let i = 0; i < s.length; i += 1) {
      h ^= s.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return `v${h.toString(36)}`;
  }

  // Kurzzeile (zugeklappt) bzw. alles (aufgeklappt)
  static zeile(k) {
    const esc = PebsVerbund.esc;
    const r = PebsVerbund.cache.get(k);
    if (!r || !r.daten) return "";
    const d = r.daten;
    const erledigt = d.erledigt && d.erledigt.text
      ? `<div class="pebs-vb-erledigt"><ha-icon icon="mdi:check-circle-outline"></ha-icon><span>${esc(d.erledigt.text)}</span></div>` : "";
    if (!d.anzahl) return erledigt;
    const auf = PebsVerbund.offen.has(k);
    const kopf = `<div class="pebs-vb-kopf" data-pebs-vb-auf="${k}" role="button" tabindex="0" title="${auf ? "Zuklappen" : "Alles zeigen, was die anderen peBs-Integrationen dazu wissen"}">`
      + `<ha-icon icon="mdi:link-variant"></ha-icon><span><b>Dazu in anderen Integrationen:</b> ${esc(d.kurz || `${d.anzahl} Treffer`)}</span>`
      + `<ha-icon class="pebs-vb-pfeil" icon="mdi:chevron-${auf ? "up" : "down"}"></ha-icon></div>`;
    return kopf + erledigt + (auf ? `<div class="pebs-vb-inhalt">${PebsVerbund.voll(k)}</div>` : "");
  }

  static voll(k) {
    const esc = PebsVerbund.esc;
    const r = PebsVerbund.cache.get(k);
    const v = r && r.voll;
    if (!v) return `<div class="pebs-vb-klein">${r && r.vollFehler ? esc(r.vollFehler) : "Wird geladen …"}</div>`;
    const gruppen = v.gruppen || [];
    if (!gruppen.length) return `<div class="pebs-vb-klein">Nichts mehr gefunden.</div>`;
    return gruppen.map((g) => `<div class="pebs-vb-gruppe"><div class="pebs-vb-gname">${g.icon ? `<ha-icon icon="${esc(g.icon)}"></ha-icon>` : ""}${esc(g.name || g.domain || "")}</div>`
      + (g.treffer || []).map((t) => {
        const stand = t.status_text ? `<span class="pebs-vb-stand${t.status && t.status !== "offen" ? " zu" : ""}">${esc(t.status_text)}</span>` : "";
        const link = t.link && t.link.pfad ? `<a href="#" data-pebs-vb-link="${esc(t.link.pfad)}" title="Dort öffnen">Öffnen</a>` : "";
        return `<div class="pebs-vb-treffer"><div class="pebs-vb-titel">${esc(t.titel || "")}${stand}${link}</div>${t.text ? `<div class="pebs-vb-text">${esc(t.text)}</div>` : ""}</div>`;
      }).join("") + "</div>").join("");
  }

  // Kurzzeilen gesammelt holen: alle Einträge der Karte ohne frische Antwort mit einem Aufruf
  static planen(karte, k) {
    const r = PebsVerbund.cache.get(k);
    if (r && (r.laedt || Date.now() - r.zeit < PebsVerbund.MERKEN_MS)) return;
    PebsVerbund.wartend.add(k);
    PebsVerbund.karteZuletzt = karte;
    clearTimeout(PebsVerbund.uhr);
    PebsVerbund.uhr = setTimeout(() => PebsVerbund.laden(), 80);
  }

  static async laden() {
    const karte = PebsVerbund.karteZuletzt;
    const hass = karte && karte._hass;
    const keys = [...PebsVerbund.wartend].slice(0, 120);
    PebsVerbund.wartend.clear();
    if (!hass || typeof hass.callWS !== "function" || !keys.length) return;
    const liste = keys.map((k) => ({ ref: k, ...PebsVerbund.eintraege.get(k) })).filter((e) => e.herkunft);
    keys.forEach((k) => PebsVerbund.cache.set(k, { ...(PebsVerbund.cache.get(k) || {}), laedt: true, zeit: Date.now() }));
    let antwort = null;
    try {
      const w = await hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "zusammenhang", service_data: { eintraege: liste }, return_response: true });
      antwort = (w && w.response && w.response.eintraege) || {};
    } catch (x) {
      antwort = {};
    }
    keys.forEach((k) => {
      const alt = PebsVerbund.cache.get(k) || {};
      PebsVerbund.cache.set(k, { ...alt, laedt: false, zeit: Date.now(), daten: antwort[k] || { anzahl: 0 }, voll: alt.voll && antwort[k] ? alt.voll : null });
      PebsVerbund.zeichnen(k);
    });
  }

  static async vollLaden(karte, k) {
    const hass = karte && karte._hass;
    const e = PebsVerbund.eintraege.get(k);
    if (!hass || !e) return;
    try {
      const w = await hass.callWS({ type: "call_service", domain: "pebs_assistent", service: "zusammenhang", service_data: { eintraege: [{ ref: k, ...e }], voll: true }, return_response: true });
      const d = w && w.response && w.response.eintraege && w.response.eintraege[k];
      const alt = PebsVerbund.cache.get(k) || {};
      PebsVerbund.cache.set(k, { ...alt, daten: d || alt.daten, voll: d || { gruppen: [] }, vollFehler: "", zeit: Date.now() });
    } catch (x) {
      const alt = PebsVerbund.cache.get(k) || {};
      PebsVerbund.cache.set(k, { ...alt, vollFehler: `Nicht geladen: ${x.message || x}` });
    }
    PebsVerbund.zeichnen(k);
  }

  // nur die eigene Zeile neu zeichnen – in allen Karten, die sie zeigen
  static zeichnen(k) {
    for (const karte of PebsVerbund.karten) {
      const w = karte.shadowRoot;
      if (!w || typeof w.querySelectorAll !== "function") continue;
      w.querySelectorAll(`[data-pebs-vb="${k}"]`).forEach((el) => { el.innerHTML = PebsVerbund.zeile(k); });
    }
  }

  static binden(karte) {
    PebsVerbund.karten.add(karte);
    const w = karte.shadowRoot;
    if (!w || typeof w.addEventListener !== "function") return;
    if (!w.__pebsVbBlatt) {
      try {
        w.__pebsVbBlatt = new CSSStyleSheet();
        w.__pebsVbBlatt.replaceSync(PebsVerbund.STIL);
      } catch (x) {
        w.__pebsVbBlatt = "ohne";
      }
    }
    if (w.__pebsVbBlatt !== "ohne" && Array.isArray(w.adoptedStyleSheets) && !w.adoptedStyleSheets.includes(w.__pebsVbBlatt)) {
      try {
        w.adoptedStyleSheets = [...w.adoptedStyleSheets, w.__pebsVbBlatt];
      } catch (x) {
        /* ohne eigenen Stil */
      }
    }
    if (w.__pebsVbAn) return;
    w.__pebsVbAn = true;
    const handeln = (ev) => {
      const t = ev.target && ev.target.closest ? ev.target : null;
      if (!t) return;
      const link = t.closest("[data-pebs-vb-link]");
      const auf = link ? null : t.closest("[data-pebs-vb-auf]");
      if (!link && !auf) return;
      if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      ev.stopPropagation();
      if (link) {
        PebsVerbund.navigieren(link.dataset.pebsVbLink);
        return;
      }
      const k = auf.dataset.pebsVbAuf;
      if (PebsVerbund.offen.has(k)) PebsVerbund.offen.delete(k);
      else {
        PebsVerbund.offen.add(k);
        const r = PebsVerbund.cache.get(k);
        if (!r || !r.voll) PebsVerbund.vollLaden(karte, k);
      }
      PebsVerbund.zeichnen(k);
    };
    w.addEventListener("click", handeln, true);
    w.addEventListener("keydown", handeln, true);
  }

  static navigieren(pfad) {
    if (!pfad) return;
    window.history.pushState(null, "", pfad);
    window.dispatchEvent(new CustomEvent("location-changed", { detail: { replace: false } }));
  }

  // nach einer eigenen Antwort (Erledigt, Ignorieren …): Kurzzeilen neu holen
  static vergessen() {
    PebsVerbund.cache.clear();
  }

  static esc(s) {
    return String(s === null || s === undefined ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  }
}
PebsVerbund.MERKEN_MS = 120000;
PebsVerbund.eintraege = new Map(); // Schlüssel → { herkunft, id, schluessel, bezuege }
PebsVerbund.cache = new Map(); // Schlüssel → { zeit, laedt, daten, voll, vollFehler }
PebsVerbund.offen = new Set();
PebsVerbund.wartend = new Set();
PebsVerbund.karten = new Set();
PebsVerbund.karteZuletzt = null;
PebsVerbund.uhr = null;
PebsVerbund.STIL = `.pebs-vb { margin:6px 0 0; font-size:.85rem; line-height:1.35; }
  .pebs-vb:empty { display:none; }
  .pebs-vb .pebs-vb-kopf { display:flex; align-items:flex-start; gap:6px; padding:5px 8px; border-radius:8px; cursor:pointer;
    border:1px dashed var(--divider-color, #ddd); color:var(--secondary-text-color, #727272); -webkit-user-select:none; user-select:none; }
  .pebs-vb .pebs-vb-kopf:hover { background:rgba(var(--rgb-primary-color, 3, 169, 244), .06); }
  .pebs-vb .pebs-vb-kopf:focus-visible { outline:2px solid var(--primary-color, #03a9f4); outline-offset:1px; }
  .pebs-vb .pebs-vb-kopf b { color:var(--primary-text-color, #212121); font-weight:600; }
  .pebs-vb .pebs-vb-kopf > span { flex:1; min-width:0; overflow-wrap:anywhere; }
  .pebs-vb ha-icon { --mdc-icon-size:16px; width:16px; height:16px; display:inline-flex; flex:none; margin:1px 0 0; }
  .pebs-vb .pebs-vb-kopf > ha-icon:first-child { color:var(--primary-color, #03a9f4); }
  .pebs-vb .pebs-vb-erledigt { display:flex; align-items:center; gap:6px; margin:4px 2px 0; color:var(--success-color, #43a047); font-size:.82rem; }
  .pebs-vb .pebs-vb-inhalt { margin:4px 0 0 10px; padding-left:10px; border-left:2px solid var(--divider-color, #ddd); display:flex; flex-direction:column; gap:8px; }
  .pebs-vb .pebs-vb-gname { display:flex; align-items:center; gap:5px; font-weight:600; font-size:.8rem; color:var(--secondary-text-color, #727272);
    text-transform:none; margin-bottom:2px; }
  .pebs-vb .pebs-vb-treffer { padding:3px 0; }
  .pebs-vb .pebs-vb-titel { display:flex; flex-wrap:wrap; align-items:baseline; gap:6px; color:var(--primary-text-color, #212121); overflow-wrap:anywhere; }
  .pebs-vb .pebs-vb-titel a { color:var(--primary-color, #03a9f4); text-decoration:none; font-size:.8rem; cursor:pointer; }
  .pebs-vb .pebs-vb-text { font-size:.8rem; color:var(--secondary-text-color, #727272); white-space:pre-line; overflow-wrap:anywhere; }
  .pebs-vb .pebs-vb-stand { font-size:.72rem; padding:0 6px; border-radius:8px; border:1px solid var(--warning-color, #ffa600); color:var(--warning-color, #ffa600); }
  .pebs-vb .pebs-vb-stand.zu { border-color:var(--success-color, #43a047); color:var(--success-color, #43a047); }
  .pebs-vb .pebs-vb-klein { font-size:.8rem; color:var(--secondary-text-color, #727272); }
  @media print { .pebs-vb { display:none !important; } }`;
// ------------------------------------------------------------------ Ende „Verbund“

class PebsStromWasserKarte extends HTMLElement {
  // Rückmeldung beim Speichern (Knopf blinkt, dann ✓ oder ✗)
  get _sp() {
    if (!this.__sp) this.__sp = new PebsSpeichern(this.shadowRoot);
    return this.__sp;
  }

  constructor() {
    super();
    this.attachShadow({ mode: "open" });
    PebsPosition.anbinden(this.shadowRoot);
    this._mk = new PebsMarkieren(this.shadowRoot, { tips: ".tooltip" });
    PebsLeeren.anbinden(this.shadowRoot); // ✕ zum Leeren in allen Eingabe- und Suchfeldern
    PebsAktualisieren.anbinden(this.shadowRoot); // animierte Aktualisieren-Knöpfe
    this._tab = "uebersicht";
    this._offen = new Set();
    this._d = null;
    this._fehler = null;
    this._breite = 600;
    this._rechner = {};
    // „Von Hand zuordnen“ (ab 1.16.0): Häkchen, Filter, Suche und Trefferliste ändern nur ihren Teil der Karte
    this.shadowRoot.addEventListener("change", (ev) => this._plHandAenderung(ev));
    this.shadowRoot.addEventListener("input", (ev) => this._plHandEingabe(ev));
    this.shadowRoot.addEventListener("click", (ev) => this._plHandKlick(ev));
  }

  static getStubConfig() { return {}; }

  // Welche der drei Karten (KARTEN): Die Karten „Erbe & Vorsorge“ und „Paperless-Ordnung“ legen es fest. Bei der
  // Haus-Karte führen die alten Einstellungen „tab: vorsorge“ bzw. „tab: ordnung“ (bis 1.10) ebenfalls dorthin.
  static get KARTE() { return "haus"; }

  setConfig(config) {
    this._config = config || {};
    const fest = this.constructor.KARTE;
    const alt = ["vorsorge", "ordnung"].includes(this._config.tab) ? this._config.tab : null;
    this._karte = KARTEN[fest] && fest !== "haus" ? fest : alt || "haus";
    const hausTab = (t) => TABS.some(([k]) => k === t);
    if (this._karte !== "haus") this._tab = KARTEN[this._karte].tab;
    else if (hausTab(this._config.tab)) this._tab = this._config.tab;
    else if (!hausTab(this._tab)) this._tab = "uebersicht";
  }

  get _haus() { return this._karte !== "vorsorge" && this._karte !== "ordnung"; }

  getCardSize() { return 14; }

  connectedCallback() {
    // ab 1.20.0 (peBs-Verbund): Link aus einer anderen peBs-Karte – Hinweis zeigen
    if (!this._ortHoerer) this._ortHoerer = () => setTimeout(() => this._sprungLesen(), 0);
    window.addEventListener("location-changed", this._ortHoerer);
    window.addEventListener("popstate", this._ortHoerer);
    this._sprungLesen();
    if (!this._beobachter) {
      this._beobachter = new ResizeObserver((e) => {
        const b = Math.floor(e[0].contentRect.width);
        if (b > 0 && Math.abs(b - this._breite) > 24) {
          this._breite = b;
          clearTimeout(this._rz);
          this._rz = setTimeout(() => this._render(), 150);
        }
      });
      this._beobachter.observe(this);
    }
  }

  _sprungLesen() {
    const id = new URLSearchParams(location.search).get("pebs_hinweis");
    const k = id ? location.pathname + location.search : "";
    if (!k || k === this._sprungZuletzt) return;
    this._sprungZuletzt = k;
    this._sprung = id;
    this._sprungAusfuehren();
  }

  _sprungAusfuehren() {
    const id = this._sprung;
    if (!id || !this._d) return;
    this._sprung = null;
    const h = (this._d.hinweise || []).find((x) => x.id === id);
    if (h && HAUS_BEREICHE.includes(h.bereich) && TABS.some(([k]) => k === h.bereich)) { this._tab = h.bereich; this._render(); }
    const ziel = [...this.shadowRoot.querySelectorAll("[data-hinweis-id]")].find((x) => x.dataset.hinweisId === id);
    if (!ziel) return;
    for (let p = ziel.parentElement; p; p = p.parentElement) if (p.tagName === "DETAILS") p.open = true;
    requestAnimationFrame(() => PebsPosition.zeigen(ziel, { oben: true }));
  }

  disconnectedCallback() {
    if (this._ortHoerer) {
      window.removeEventListener("location-changed", this._ortHoerer);
      window.removeEventListener("popstate", this._ortHoerer);
    }
    if (this._beobachter) { this._beobachter.disconnect(); this._beobachter = null; }
  }

  // Aktualisieren-Knopf: holt die Integration gerade Daten (auch nach Zeitplan oder von einem anderen Gerät aus), dreht er sich
  _akLaeuft(an) {
    const wert = an ? "laeuft" : "";
    this.shadowRoot?.querySelectorAll?.('[data-aktion="aktualisieren"][data-pebs-ak]').forEach((k) => {
      if (k.getAttribute("data-pebs-ak") !== wert) k.setAttribute("data-pebs-ak", wert);
    });
  }

  set hass(hass) {
    const erst = !this._hass;
    this._hass = hass;
    this._akLaeuft(hass.states[STATUS_SENSOR]?.state === "holt");
    const stand = hass.states[STATUS_SENSOR]?.attributes?.letzter_lauf;
    const dunkel = !!hass.themes?.darkMode;
    if (dunkel !== this._dunkel) { this._dunkel = dunkel; if (this._d) this._render(); }
    if (erst || (stand && stand !== this._stand)) {
      this._stand = stand;
      this._laden();
    }
  }

  get _farben() { return this._dunkel ? FARBEN.dunkel : FARBEN.hell; }
  _f(name) { return this._farben[F[name] ?? 7]; }

  async _laden() {
    if (!this._hass || this._laedt) return;
    this._laedt = true;
    try {
      const r = await this._hass.callWS({ type: "call_service", domain: DOMAIN, service: "daten", service_data: {}, return_response: true });
      this._d = r.response || r;
      this._fehler = null;
      this._plHandAufraeumen();
      if (this._karte === "ordnung") this._plFragenLaden(); // Aufträge an Claude (ab 1.15.0), läuft nebenher
    } catch (err) {
      this._fehler = err?.message || String(err);
    }
    this._laedt = false;
    this._render();
    if (this._sprung) this._sprungAusfuehren();  // ab 1.20.0: Link wartete auf die Daten
  }

  async _dienst(service, daten, neuLaden = true) {
    try {
      await this._hass.callWS({ type: "call_service", domain: DOMAIN, service, service_data: daten, return_response: true });
      if (neuLaden) await this._laden();
      return true;
    } catch (err) {
      this._letzterFehler = `Fehler: ${err?.message || err}`;
      this._meldung(this._letzterFehler);
      return false;
    }
  }

  _meldung(text) {
    const m = this.shadowRoot.querySelector(".meldung");
    if (!m) return;
    m.textContent = text;
    m.hidden = false;
    clearTimeout(this._mt);
    this._mt = setTimeout(() => { m.hidden = true; }, 6000);
  }

  // ------------------------------------------------------------------ Rahmen

  _render() {
    if (this._mk.halten(() => this._render())) return;
    if (this._plHandTippt()) return; // wird gerade getippt: nach dem Verlassen des Felds
    const d = this._d;
    const status = this._hass?.states[STATUS_SENSOR];
    let inhalt;
    if (this._fehler) inhalt = `<div class="leer">Daten konnten nicht geladen werden: ${esc(this._fehler)}</div>`;
    else if (!d || !d.kennzahlen) inhalt = `<div class="leer">Lade Daten … (Status: ${esc(status?.state || "–")})</div>`;
    else {
      try { inhalt = this[`_tab_${this._tab}`]?.() ?? ""; } catch (err) { inhalt = `<div class="leer">Anzeige fehlgeschlagen: ${esc(err?.message || err)}</div>`; }
    }
    // Nur die Haus-Karte hat Tabs (und den Druck der Übersicht); Erbe & Vorsorge und Paperless-Ordnung zeigen nur ihren Bereich
    const haus = this._haus;
    const tabs = haus ? TABS.map(([k, t, i]) => `<button class="tab ${k === this._tab ? "an" : ""}" data-tab="${k}"><ha-icon icon="${i}"></ha-icon><span>${t}</span></button>`).join("") : "";
    const zustand = status?.state || "–";
    const meldungen = status?.attributes?.meldungen || [];
    this.shadowRoot.innerHTML = `
      <style>${this._css()}</style>
      <ha-card>
        <div class="kopf">
          <div><div class="titel">${(KARTEN[this._karte] || KARTEN.haus).titel}</div>
            <div class="unter">Stand ${esc(d?.stand ? `${datum(d.stand)} ${String(d.stand).slice(11, 16)}` : "–")} · ${esc(zustand)}${meldungen.length ? ` · <span class="warn" title="${esc(meldungen.join(" | "))}">${esc(meldungen[0])}${meldungen.length > 1 ? ` (+${meldungen.length - 1})` : ""}</span>` : ""}</div></div>
          <div class="knoepfe">
            ${haus ? `<button class="knopf flach" data-aktion="drucken" title="Übersicht drucken"><ha-icon icon="mdi:printer-outline"></ha-icon></button>` : ""}
            <button class="knopf" data-aktion="aktualisieren" data-pebs-ak${zustand === "holt" ? '="laeuft"' : ""} title="Dokumente, Mails, Preise und Paperless-Übersicht neu holen"><ha-icon icon="mdi:refresh"></ha-icon><span>Aktualisieren</span></button>
          </div>
        </div>
        ${d && d.kennzahlen ? this._hilfeAllgemein() : ""}
        ${haus ? `<nav class="tabs">${tabs}</nav>` : ""}
        <div class="meldung" hidden></div>
        <div class="inhalt">${d && d.kennzahlen ? this._hilfeTab(this._tab) : ""}${inhalt}</div>
        <div class="tooltip" hidden></div>
        <div class="fuss">${{ vorsorge: "Sachliche Übersicht mit Quellen – keine Rechts- oder Steuerberatung", ordnung: "Gezählt und gelesen – in Paperless geändert wird nur auf deinen Knopfdruck: Zusammenführen, Löschen, Zuordnen, Aufträge an Claude" }[this._karte] || "Sachliche Übersicht mit Quellen – keine Rechts-, Steuer- oder Energieberatung"} · peBs Strom &amp; Wasser v${VERSION}</div>
      </ha-card>`;
    this._verdrahten();
    // Bei vielen Tabs auf dem Handy: der gewählte bleibt im Bild
    const an = this.shadowRoot.querySelector(".tab.an"); const nav = an?.parentElement;
    if (nav && nav.scrollWidth > nav.clientWidth) nav.scrollLeft = an.offsetLeft - nav.offsetLeft - (nav.clientWidth - an.offsetWidth) / 2;
  }

  /* Zugeklappte Erklärung; ob offen oder zu, bleibt beim Neuzeichnen erhalten. Leere Punkte (false, "") fallen weg. */
  _hilfe(key, titel, punkte, nachsatz = "") {
    this._offenMerken();
    return `<details class="pebs-hilfe" data-hilfe="${key}"${this._hilfeOffen.has(key) ? " open" : ""}><summary><ha-icon icon="mdi:help-circle-outline"></ha-icon><span>${titel}</span><ha-icon class="pebs-hilfe-pfeil" icon="mdi:chevron-down"></ha-icon></summary><div class="pebs-hilfe-text"><ul>${punkte.filter(Boolean).map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div></details>`;
  }

  /* Merkt, welche <details data-hilfe="…"> offen sind (Erklärungen, „alle zeigen“ bei Befunden). */
  _offenMerken() {
    if (!this._hilfeOffen) {
      this._hilfeOffen = new Set();
      const wurzel = this.shadowRoot || this;
      // Der Klick merkt den neuen Zustand sofort (falls gleich neu gezeichnet wird), „toggle“ gleicht danach ab.
      wurzel.addEventListener("click", (ev) => {
        const el = ev.target.closest?.("summary")?.parentElement;
        if (el?.dataset?.hilfe) { if (el.open) this._hilfeOffen.delete(el.dataset.hilfe); else this._hilfeOffen.add(el.dataset.hilfe); }
      }, true);
      wurzel.addEventListener("toggle", (ev) => {
        const el = ev.target;
        if (el?.dataset?.hilfe) { if (el.open) this._hilfeOffen.add(el.dataset.hilfe); else this._hilfeOffen.delete(el.dataset.hilfe); }
      }, true);
    }
  }

  _hilfeAllgemein() {
    // Bedienung – gleich in allen drei Karten
    const bedienung = [
      "<b>Dazu in anderen Integrationen (neu in 1.20):</b> Unter jedem Hinweis steht zugeklappt „Dazu in anderen Integrationen: …“, wenn die Zentrale im peBs Assistenten (ab 1.69) etwas dazu findet – Abbuchungen des Stromlieferanten in peBs Kontoauszüge, Dokumente, Claude-Fragen und Aufgaben. Antippen zeigt alles, „Öffnen“ springt hin. „Erledigt“ oder „Ignorieren“ gilt über die Zentrale auch für die Claude-Fragen und Aufgaben (aus „Als Aufgabe“), die aus dem Hinweis entstanden sind; „Zurücksetzen“ öffnet sie wieder.",
      "<b>Speichern:</b> Der gedrückte Knopf blinkt „Wird gespeichert …“ und zeigt danach „✓ Gespeichert“ – klappt es nicht, steht dort rot „✗ Nicht gespeichert“ mit dem Grund darunter. Klappt das Eingabefeld nach dem Speichern zu, steht der Stand an seiner Überschrift.",
      "<b>Markieren und kopieren:</b> Texte und Zahlen lange antippen (Handy, Tablet) oder mit der Maus ziehen bzw. doppelt klicken – dann wie gewohnt kopieren. Solange etwas markiert ist, aktualisiert sich die Karte nicht, damit die Markierung bleibt; danach holt sie es nach. In Diagrammen zeigt ein Tipp auf einen Balken, Punkt oder ein Stück die Werte in einem Zettel: Er bleibt stehen, bis du daneben tippst, lässt sich markieren und hat „Kopieren“ für alles.",
      "<b>✕ zum Leeren:</b> Steht in einem Such- oder Eingabefeld etwas, zeigt es rechts ein ✕ – in Suchfeldern immer, in den anderen Feldern, während du darin schreibst (am Rechner auch beim Darüberfahren). Ein Tipp darauf leert das Feld; ein Suchfeld leert sich, ohne dass die Tastatur aufgeht. Strg+Z holt den Text gleich danach zurück. Datum und Uhrzeit haben kein ✕.",
      "<b>Aktualisieren:</b> Drückst du oben „Aktualisieren“, dreht sich das ⟳ und ein Lichtstreifen läuft über den Knopf („Wird aktualisiert …“), bis Dokumente, Mails und Preise neu geholt sind – dazu die Paperless-Übersicht der Paperless-Ordnung (ohne den Knopf nur einmal am Tag). Danach steht dort kurz „Aktualisiert“ mit ✓ (grün) – klappt es nicht, „Nicht aktualisiert“ (rot) mit dem Grund darunter. Holt die Integration gerade von selbst neue Daten (Zeitplan), dreht sich der Knopf ebenfalls.",
    ];
    const weitergeben = (wo) => `<b>Weitergeben und fragen:</b> ${wo} stehen <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b>. Teilen schickt den Text an eine App (in der Android-App von Home Assistant „Teilen mit …“, dort „Nur einmal“ wählen), Als Aufgabe öffnet das Formular von peBs Familienaufgaben vorausgefüllt (danach steht „Als Aufgabe angelegt: …“ auf jedem Gerät – ab peBs Familienaufgaben 1.13.0; erledigt mit „erledigt“ dahinter, gelöscht ohne Hinweis), Claude fragen schickt die Frage samt Text an den peBs Assistenten – die Antwort steht darunter. Unter der letzten Antwort von Claude steht <b>Antworten</b> (neu in 1.19): Das Feld öffnet sich genau dort, und Claude sieht beim Antworten seine Antwort davor.`;
    const quelleDaten = "Die Daten kommen aus der Integration peBs Strom &amp; Wasser, die auch die Karte „Strom, Wasser &amp; Haus“ füllt – „Aktualisieren“ holt dort alles neu, für alle Karten.";
    if (this._karte === "vorsorge") {
      return this._hilfe("allgemein", "Wichtig zu wissen", [
        "<b>Nach einem Neustart (neu in 1.21.2):</b> Neu eingelesen wird erst, wenn Home Assistant fertig gestartet ist – ein paar Minuten danach ist alles aktuell. So hält das Einlesen den Start nicht auf.",
        "<b>Sachliche Übersicht mit Quellen</b> – keine Rechts- oder Steuerberatung. Freibeträge, Steuersätze und Fristen stehen mit Stand und Quelle in der Integration. Für Testament, Erbvertrag und Vollmachten lohnt ein Termin beim Notar oder einer Fachanwältin für Erbrecht.",
        "Vorsorge-Dokumente werden nur an Titel und Überschrift in Paperless-ngx und Synology Drive erkannt (in Drive z. B. im Ordner Recht &amp; Vorsorge, den peBs Ordnerstruktur nennt) – ihr Inhalt wird nie ausgewertet oder angezeigt. Die Integration liest nur und speichert keine Zugangsdaten.",
        "Liegt etwas nur auf Papier im Ordner, den Punkt von Hand als erledigt markieren und in der Notiz festhalten, wo es liegt.",
        quelleDaten,
        ...bedienung,
        weitergeben("Unter jedem aufgeklappten Vorsorge-Punkt, jedem Hinweis und jedem Begriff"),
        "<b>Ansicht bleibt stehen (neu in 1.18):</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Verschwindet es (etwa weil es erledigt ist), rückt das Nächste an seinen Platz. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist – nie mehr von selbst ganz nach oben. Sobald du selbst rollst, hält die Karte nichts mehr fest.",
      ]);
    }
    if (this._karte === "ordnung") {
      return this._hilfe("allgemein", "Wichtig zu wissen", [
        "<b>Nach einem Neustart (neu in 1.21.2):</b> Neu eingelesen wird erst, wenn Home Assistant fertig gestartet ist – ein paar Minuten danach ist alles aktuell. So hält das Einlesen den Start nicht auf.",
        "Gezählt werden nur die Metadaten in Paperless-ngx – Titel, Datum, Typ, Korrespondent und Tags –, einmal am Tag beim Abruf (Einstellung „Paperless-Ordnung auswerten“ von peBs Strom &amp; Wasser). Inhalte werden nicht gelesen; auch „Zugangsdaten als Dokument“ wird nur am Titel erkannt.",
        "In Paperless geändert wird nur auf deinen Knopfdruck: <b>Zusammenführen</b> fast gleicher Einträge, <b>Löschen</b> unbenutzter Tags und Typen, die <b>Aufträge an Claude</b> („Claude: Tags vergeben“ usw., ab 1.15) und <b>Von Hand zuordnen</b> (ab 1.16). Claude entscheidet dabei nur – eingetragen wird vom peBs Assistenten, geprüft: Tags nur dazu, nichts überschreiben. Die Dokumente unter einem Befund öffnen sich in Paperless.",
        quelleDaten,
        ...bedienung,
        weitergeben("Unter jedem Befund und unter den Vorschlägen"),
        "<b>Ansicht bleibt stehen (neu in 1.18):</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Verschwindet es (etwa weil es erledigt ist), rückt das Nächste an seinen Platz. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist – nie mehr von selbst ganz nach oben. Sobald du selbst rollst, hält die Karte nichts mehr fest.",
      ]);
    }
    return this._hilfe("allgemein", "Wichtig zu wissen", [
      "<b>Nach einem Neustart (neu in 1.21.2):</b> Neu eingelesen wird erst, wenn Home Assistant fertig gestartet ist – ein paar Minuten danach ist alles aktuell. So hält das Einlesen den Start nicht auf.",
      "<b>Sachliche Übersicht mit Quellen</b> – keine Rechts-, Steuer- oder Energieberatung. Richtwerte, Tarife und Steuersätze stehen mit Stand und Quelle in der Integration.",
      "Die Zahlen kommen von selbst aus Rechnungen, Verträgen und Bescheiden in Paperless-ngx, Synology Drive und dem Mailpostfach, dazu die Zähler aus dem Energie-Dashboard und – falls vorhanden – der neueste Finanzguru-Export („laut Konto“). „Aktualisieren“ holt Dokumente, Mails und Preise sofort.",
      "Zählerstände aus Home Assistant zählen im Bereich Strom nur als Differenz seit der letzten Ablesung – welchen Zähler Home Assistant misst, spielt also keine Rolle. In den Zähler-Bereichen (1.8.0, 2.8.0, Wasserzähler) gilt der Stand des Sensors selbst, wenn er mit deinen Ablesungen übereinstimmt.",
      "<b>Zähler-Bereiche (neu in 1.21):</b> „1.8.0 Bezug“, „2.8.0 Einspeisung“ und „Wasserzähler“ zeigen alle Stände, Diagramme und eine Prognose mit mittleren Werten je Monat.",
      "Die Integration liest nur – Paperless, Drive und Mails, ohne Markierungen zu ändern – und speichert keine Zugangsdaten.",
      "<b>Erbe &amp; Vorsorge und Paperless-Ordnung (neu in 1.11):</b> Beides hat jetzt eine eigene Karte und einen eigenen Tab – „Erbe &amp; Vorsorge“ im Dashboard Finanzen, „Paperless-Ordnung“ im Dashboard Persönlicher Assistent (neben „Ordnerstruktur“). Diese Karte zeigt nur noch, was ums Haus geht: Strom, Heizung &amp; PV, Wasser, Grundsteuer &amp; Abgaben und Fristen. „Das Wichtigste jetzt“, die Kachel Sparpotenzial und der Sensor „Offene Hinweise“ zählen nur diese Hinweise; Testament, Vollmachten oder Zugangsdaten in Paperless stehen nur noch in ihrer eigenen Karte. Im Fenster „Karte hinzufügen“ heißen die beiden „peBs Erbe &amp; Vorsorge“ und „peBs Paperless-Ordnung“.",
      `<b>Ordner in Synology Drive (neu in 1.10):</b> Welche Ordner gelesen werden, sagt peBs Ordnerstruktur – Strom &amp; Gas, Heizung &amp; Energie, Nebenkosten &amp; Gemeinde, Kauf &amp; Grundbuch sowie Recht &amp; Vorsorge (für die Karte Erbe &amp; Vorsorge) aus ihrer angelegten Struktur, in allen Bereichen (z. B. „Meine Dateien“ und ein gemeinsamer Ordner). Hat ein Bereich noch keine Struktur (etwa ein gemeinsamer Ordner vor dem Aufräumen), nennt peBs Ordnerstruktur dort die vorhandenen Ordner, die zu diesen Themen passen; Ordner mit unklarem Inhalt bleiben außen vor. Benennst oder verschiebst du dort einen dieser Ordner, liest diese Integration von selbst den neuen. Eigene Ordner aus den Einstellungen kommen dazu; ohne peBs Ordnerstruktur sucht sie wie bisher selbst. Ordner, die es nicht mehr gibt, werden übersprungen und oben als Meldung genannt.${this._driveOrdnerText()}`,
      "Jeder Hinweis hat eine Quelle und lässt sich als erledigt, ignoriert oder mit Notiz beantworten. Alle Fristen stehen auch im Kalender „peBs Strom &amp; Wasser Fristen“.",
      ...bedienung,
      weitergeben("Unter jedem Hinweis, dem Stromvertrag und der Prognose, der Schlussrechnung, „Fest oder dynamisch?“, jeder Grundsteuer und jeder Frist"),
      "<b>Ansicht bleibt stehen (neu in 1.18):</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Verschwindet es (etwa weil es erledigt ist), rückt das Nächste an seinen Platz. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist – nie mehr von selbst ganz nach oben. Sobald du selbst rollst, hält die Karte nichts mehr fest.",
    ]);
  }

  // Welche Drive-Ordner gerade gelesen werden (für die Erklärung „Ordner in Synology Drive“)
  _driveOrdnerText() {
    const q = this._d?.status?.quellen?.drive || this._d?.quellen_status?.drive || null;
    if (!q || !(q.ordner || []).length) return "";
    const z = q.zentral || [];
    return ` Gerade gelesen: ${q.ordner.map((o) => `${esc(o)}${z.includes(o) ? " (peBs Ordnerstruktur)" : ""}`).join(", ")}${q.automatisch ? " (automatisch gefunden)" : ""}.`;
  }

  _hilfeTab(tab) {
    const titel = "So funktioniert's";
    const texte = {
      uebersicht: [
        "Kacheln für Strompreis, Stromkosten und Abschlag, Wasser, Grundsteuer, laufende Hauskosten, Sparpotenzial, Autarkie und die nächste Frist – antippen führt in den passenden Bereich.",
        "„Was kostet das Haus im Monat?“, „Das Wichtigste jetzt“, die nächsten 12 Monate und die Energie- und Wasserkosten je Jahr.",
        "<b>Neu in 1.11:</b> Die Kachel Vorsorge ist weg; „Das Wichtigste jetzt“ und die Zahl der offenen Hinweise zeigen nur noch Hinweise rund ums Haus. Wo Erbe &amp; Vorsorge und die Paperless-Ordnung jetzt stehen, steht oben unter „Wichtig zu wissen“.",
        "Das Drucker-Symbol oben druckt die Übersicht.",
        "Unter jedem Hinweis in „Das Wichtigste jetzt“: <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b>.",
      ],
      strom: [
        "Verträge mit Lieferant, Tarif, Arbeits- und Grundpreis, Bonus, Preisgarantie, Kündigungsfrist und letztem Kündigungstag; Lieferanten im Zeitverlauf und Preisstufen aus den Rechnungen.",
        "Verbrauch und Kosten je Kalenderjahr: Rechnungen werden nach Verbrauch aufgeteilt, Lücken mit dem Preis des jeweiligen Tages geschätzt. Dazu Prognose, <b>Abschlag-Check</b> und die erwartete Schlussrechnung des alten Lieferanten.",
        "„Fest oder dynamisch?“ rechnet deinen Stundenverbrauch mit Börsenpreisen nach; „Angebot prüfen“ vergleicht ein Angebot mit dem jetzigen Tarif.",
        "Zählerstand und Tarif lassen sich unten von Hand eintragen oder korrigieren.",
        "<b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b> unter dem aktuellen Vertrag, der Prognose (mit Abschlag-Check), jeder Schlussrechnung, „Fest oder dynamisch?“ und jedem Hinweis – z. B. „Lohnt sich ein Wechsel?“ an Claude.",
      ],
      energie: [
        "Woher der Strom kommt (Netz oder PV), Autarkie, Eigenverbrauch und was er spart, Einspeisung mit Vergütung und Ende der EEG-Förderung.",
        "Wärmepumpe je Monat mit Arbeitszahl, Heizkosten Gas gegen Wärmepumpe je Heizperiode und der Strom der Wallbox.",
        "Unter jedem Hinweis: <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b>.",
      ],
      wasser: [
        "Abrechnungen, Verbrauch je Person und Tag, Preis je m³ und wofür die Rechnung bezahlt wird: Trinkwasser, Schmutzwasser, Grundgebühr, Niederschlagswasser.",
        "Abschlag-Check, Kosten laut Konto und ein Rechner, ob sich ein Gartenwasserzähler lohnt.",
        "Fehlende Abrechnungen nachtragen und den Wasserzähler ablesen geht unten von Hand.",
        "Unter jedem Hinweis: <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b>.",
      ],
      z180: [
        "1.8.0 ist das Zählwerk für Strom, den du aus dem Netz beziehst. Kosten sind mit dem Arbeits- und Grundpreis des jeweiligen Vertrags gerechnet, künftige mit dem heutigen.",
        "<b>Neu in 1.21:</b> Eigener Bereich für den Zähler mit allen Ständen, Diagrammen und Prognose. Die Stände kommen aus Rechnungen, Ablesebestätigungen und Ablesungen in Paperless, Drive und Mails, aus deinen Einträgen und aus Home Assistant.",
        "<b>Herkunft:</b> „Gemessen“ kommt vom Sensor am Zähler. „Rekonstruiert“ heißt: Die Menge zwischen zwei Ablesungen ist echt, auf die Tage verteilt nach dem Smart Meter des Wechselrichters. „Nach Jahreszeit geschätzt“ ist nur nach typischem Jahresverlauf verteilt.",
        "<b>Prognose:</b> Sie nimmt für jeden Kalendermonat den mittleren Tag der letzten gut drei Jahre (neuere zählen mehr) und passt ihn an die letzten 45 Tage an; das läuft nach einigen Wochen aus. So wird ein Winter mit hohem Verbrauch nie aufs ganze Jahr hochgerechnet, ein Sommer auch nicht. Die Spanne kommt aus den Unterschieden der Jahre. „Probe“ zeigt, wie gut dieselbe Rechnung vor einem Jahr gelegen hätte.",
        "<b>⚠ hinter einem Stand:</b> Er passt nicht zum Verlauf, vermutlich hat der Versorger geschätzt. Jahreswerte hier können deshalb von „Verbrauch und Kosten je Jahr“ im Bereich Strom abweichen – dort zählt, was abgerechnet wurde.",
        "Unten lässt sich ein Stand eintragen, auch mit älterem Datum. Bei einem Zählerwechsel den Endstand des alten mit seiner Nummer und den Anfangsstand des neuen eintragen.",
      ],
      z280: [
        "2.8.0 ist das Zählwerk für Strom, den du ins Netz einspeist. Kosten heißt hier Vergütung, mit dem mittleren Satz aus der letzten Abrechnung.",
        "<b>Neu in 1.21:</b> Eigener Bereich für den Zähler mit allen Ständen, Diagrammen und Prognose. Die Stände kommen aus Rechnungen, Ablesebestätigungen und Ablesungen in Paperless, Drive und Mails, aus deinen Einträgen und aus Home Assistant.",
        "<b>Herkunft:</b> „Gemessen“ kommt vom Sensor am Zähler. „Rekonstruiert“ heißt: Die Menge zwischen zwei Ablesungen ist echt, auf die Tage verteilt nach dem Smart Meter des Wechselrichters. „Nach Jahreszeit geschätzt“ ist nur nach typischem Jahresverlauf verteilt.",
        "<b>Prognose:</b> Sie nimmt für jeden Kalendermonat den mittleren Tag der letzten gut drei Jahre (neuere zählen mehr) und passt ihn an die letzten 45 Tage an; das läuft nach einigen Wochen aus. So wird ein Winter mit hohem Verbrauch nie aufs ganze Jahr hochgerechnet, ein Sommer auch nicht. Die Spanne kommt aus den Unterschieden der Jahre. „Probe“ zeigt, wie gut dieselbe Rechnung vor einem Jahr gelegen hätte.",
        "<b>⚠ hinter einem Stand:</b> Er passt nicht zum Verlauf, vermutlich hat der Versorger geschätzt. Jahreswerte hier können deshalb von „Verbrauch und Kosten je Jahr“ im Bereich Strom abweichen – dort zählt, was abgerechnet wurde.",
        "Unten lässt sich ein Stand eintragen, auch mit älterem Datum. Bei einem Zählerwechsel den Endstand des alten mit seiner Nummer und den Anfangsstand des neuen eintragen.",
      ],
      zwasser: [
        "Alle Stände des Wasserzählers. Ohne Sensor am Zähler gibt es keine echten Tageswerte; Monate sind nach typischem Jahresverlauf verteilt. Je öfter du abliest, desto genauer wird es. Ein Wassersensor im Energie-Dashboard wird von selbst mitgelesen.",
        "<b>Neu in 1.21:</b> Eigener Bereich für den Zähler mit allen Ständen, Diagrammen und Prognose. Die Stände kommen aus Rechnungen, Ablesebestätigungen und Ablesungen in Paperless, Drive und Mails, aus deinen Einträgen und aus Home Assistant.",
        "<b>Herkunft:</b> „Gemessen“ kommt vom Sensor am Zähler. „Rekonstruiert“ heißt: Die Menge zwischen zwei Ablesungen ist echt, auf die Tage verteilt nach dem Smart Meter des Wechselrichters. „Nach Jahreszeit geschätzt“ ist nur nach typischem Jahresverlauf verteilt.",
        "<b>Prognose:</b> Sie nimmt für jeden Kalendermonat den mittleren Tag der letzten gut drei Jahre (neuere zählen mehr) und passt ihn an die letzten 45 Tage an; das läuft nach einigen Wochen aus. So wird ein Winter mit hohem Verbrauch nie aufs ganze Jahr hochgerechnet, ein Sommer auch nicht. Die Spanne kommt aus den Unterschieden der Jahre. „Probe“ zeigt, wie gut dieselbe Rechnung vor einem Jahr gelegen hätte.",
        "<b>⚠ hinter einem Stand:</b> Er passt nicht zum Verlauf, vermutlich hat der Versorger geschätzt. Jahreswerte hier können deshalb von „Verbrauch und Kosten je Jahr“ im Bereich Strom abweichen – dort zählt, was abgerechnet wurde.",
        "Unten lässt sich ein Stand eintragen, auch mit älterem Datum. Bei einem Zählerwechsel den Endstand des alten mit seiner Nummer und den Anfangsstand des neuen eintragen.",
      ],
      abgaben: [
        "Grundsteuer je Objekt mit Raten und Fälligkeiten – die echten Abbuchungen laut Konto gehen vor der Vorschau-Mail. Ein Objekt lässt sich eintragen, umbenennen oder einer Abbuchung zuordnen.",
        "Erklärung und Rechner für das baden-württembergische Modell, dazu Abfall, Rundfunkbeitrag und Abbuchungen rund ums Haus.",
        "<b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b> unter jeder Grundsteuer (je Objekt) und jedem Hinweis.",
      ],
      vorsorge: [
        "Checkliste: Testament, Vorsorgevollmacht, Patientenverfügung, Sorgerechts- und Betreuungsverfügung, digitaler Nachlass und mehr – erkannt nur an Titeln; abhaken und Notizen gehen von Hand.",
        "Wer ohne Testament erbt, die wichtigsten Begriffe, ein <b>Erbschaftsteuer-Rechner</b> mit Freibeträgen, Versorgungsfreibetrag und Familienheim sowie Schritte und Fristen im Erbfall.",
        "Unter jedem aufgeklappten Vorsorge-Punkt und jedem Begriff: <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b> (Tag #Vorsorge).",
        "<b>Neu in 1.11 – eigene Karte:</b> Erbe &amp; Vorsorge war bisher ein Bereich der Karte Strom &amp; Wasser und steht jetzt für sich: Karte „peBs Erbe &amp; Vorsorge“ (<code>type: custom:pebs-vorsorge-karte</code>), im Dashboard Finanzen als eigener Tab „Erbe &amp; Vorsorge“. Die Hinweise zu Testament, Vorsorgevollmacht, Sorgerechtsverfügung und Co. stehen nur noch hier, nicht mehr in „Das Wichtigste jetzt“ von Strom &amp; Wasser. Häkchen, Notizen, Antworten und angelegte Aufgaben sind dieselben wie vorher.",
      ],
      ordnung: [
        "Paperless durchgezählt – je Jahr, Monat, Typ und Korrespondent – mit dem Ordnungsgrad.",
        "<b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b> unter jedem Befund und unter den Vorschlägen.",
        "Befunde und Vorschläge: Zugangsdaten als Dokument, volle Posteingänge, unplausible Daten, Titel wie Dateinamen, mögliche Doppel, fehlende Typen, Korrespondenten oder Tags, fast gleiche Tags, Typen und Korrespondenten. Geändert wird in Paperless nur auf deinen Knopfdruck (Zusammenführen, Löschen, Zuordnen, Aufträge an Claude).",
        "<b>Neu in 1.17 – auch für Dokumenttypen:</b> „Von Hand zuordnen“ gibt es jetzt genauso unter <b>„Ohne Dokumenttyp“</b> – mit allen Dokumenttypen aus Paperless zum Suchen; ein neuer bekommt die Zuweisung „Automatisch“, nichts wird überschrieben, „Rückgängig“ steht beim Befund. Der Befund erscheint nur, wenn es Dokumente ohne Typ gibt.",
        "<b>Neu in 1.16 – Von Hand zuordnen:</b> Unter „Ohne Korrespondent“ steht neben „Claude: Korrespondenten zuordnen“ der Knopf <b>„Von Hand zuordnen“</b>. Er zeigt alle Dokumente des Befunds mit Häkchen: <b>1.</b> einzeln antippen oder <b>„Alle markieren“</b> – tippst du oben etwas ins Filterfeld (z. B. einen Herstellernamen), stehen nur passende Titel da, und „Alle markieren“ nimmt alle angezeigten. Wo Claude zum „So lassen“ geraten hat, steht es klein darunter; ↗ öffnet das Dokument in Paperless. <b>2.</b> Im Suchfeld darunter tippen: Es sucht unter <b>allen Korrespondenten in Paperless</b> (mit Zahl ihrer Dokumente, auch Teile eines Namens) – antippen wählt ihn, ein genau getippter Name ist gleich gewählt. Gibt es ihn noch nicht, legt <b>„… neu anlegen“</b> ihn an (Zuweisung „Automatisch“, wie in Paperless; ist er anders geschrieben schon da, wird der vorhandene genommen). „Ändern“ wählt neu. <b>3.</b> <b>„Zuordnen“</b> fragt kurz nach und lässt den peBs Assistenten eintragen (ab 1.44) – wie bei Claude wird nichts überschrieben. Die zugeordneten Dokumente bekommen ein ✓ und verschwinden gleich aus dem Befund; das Ergebnis steht als <b>„Von Hand: …“</b> beim Befund, mit <b>„Rückgängig“</b> (ein neu angelegter Korrespondent bleibt dabei in Paperless). „Auswahl schließen“ klappt alles wieder zu; Markierungen, Filter und Suche bleiben bis dahin stehen, auch wenn sich die Karte zwischendurch aktualisiert. Bewusst so gelassene Dokumente stehen nicht in der Liste – „Wieder zeigen“ (unten) holt sie zurück.",
        "<b>Neu in 1.15 – Claude erledigt es:</b> Befunde, die sich aufräumen lassen, haben einen Knopf <b>„Claude: …“</b> – Tags vergeben, Korrespondenten oder Dokumenttypen zuordnen, Titel vergeben, Datum prüfen, Posteingang ergänzen, Doppel prüfen. Er fragt kurz nach und gibt die Dokumente des Befunds als Auftrag an den peBs Assistenten (ab 1.39; je 20 Dokumente ein Teil). Mit Sofort-Start fängt Claude gleich an, sonst beim nächsten geplanten Lauf. Darunter siehst du den Stand („Claude arbeitet daran …“), dann Claudes Antwort und was eingetragen wurde (aufklappbar, jedes Dokument mit Link). Claude entscheidet nur, eintragen tut der Assistent – geprüft: nur Dokumente des Befunds, vorhandene Namen, Tags nur dazu, nichts überschreiben, Posteingangs- und Sondertags nie. <b>Vorschläge</b> (neue Tags oder Typen, Doppel löschen) setzt erst <b>„Übernehmen“</b> um, „Verwerfen“ lässt sie fallen. Doppel kommen in den Papierkorb von Paperless (30 Tage wiederherstellbar); Tags, Notizen und fehlende Angaben gehen vorher ans behaltene Dokument, Dokumente mit Archivnummer oder vom Assistenten geführte werden nie gelöscht. <b>„Rückgängig“</b> nimmt alles zurück, was seitdem niemand von Hand geändert hat, und holt gelöschte Doppel zurück. Ist ein Befund danach ganz erledigt, steht sein Auftrag weiter unten unter <b>„Von Claude erledigt“</b> – mit Ergebnis und „Rückgängig“, bis du ihn entfernst.",
        "<b>Neu in 1.15 – So lassen:</b> Schlägt Claude vor, Dokumente so zu lassen (z. B. eigene Fotos ohne Absender, „Doppel“, die keine sind), nimmt <b>„So lassen“</b> sie aus dem Befund – sie zählen dort nicht mehr. Unter „Bewusst so gelassen“ (unten) holt „Wieder zeigen“ sie zurück.",
        "<b>Neu in 1.15 – Nochmals prüfen:</b> Der Knopf über den Befunden (und unter jedem Auftrag) liest nur die Paperless-Übersicht neu – schneller als „Aktualisieren“ – und zählt die Befunde sofort neu. Nach jedem Auftrag an Claude passiert das von selbst.",
        "<b>Neu in 1.15 – unbenutzte Tags und Typen:</b> Jeder Eintrag hat <b>Löschen</b> und <b>Behalten</b>, dazu <b>Alle löschen</b>. Vor dem Löschen prüft die Integration frisch in Paperless: kein Dokument, kein Posteingangs-Tag, keine Unter-Tags, keine Ansicht, Mailregel oder kein Workflow nutzt ihn, der Zugang ist Administrator – erst dann kommt die Rückfrage. Was ein aktiver Workflow vergibt oder für einen offenen Vorschlag angelegt ist (z. B. „Grundsteuer“ und „Bescheid“, bis der erste Bescheid da ist), zählt gar nicht erst als unbenutzt. Gelöschte stehen unter „Zuletzt gelöscht“ mit „Wiederherstellen“ (Name, Farbe und Zuweisungsregel), behaltene unter „Bewusst behalten“.",
        "<b>Neu in 1.14 – Aktualisieren holt die Paperless-Übersicht sofort:</b> Von selbst liest die Integration die Paperless-Übersicht nur einmal am Tag. Drückst du „Aktualisieren“ (oder ruft Claude den Dienst „aktualisieren“ auf), wird sie gleich neu geholt – was in Paperless erledigt ist, zum Beispiel umbenannte Titel, verschwindet dann sofort aus den Befunden.",
        "<b>Neu in 1.13 – alle Dokumente je Befund:</b> Unter jedem Befund stehen die ersten acht Dokumente, „Alle … zeigen“ klappt den Rest auf (jeder Titel öffnet das Dokument in Paperless). Aufgeklappt gehen alle Titel auch beim Kopieren und Teilen mit. <b>Aufräumen lassen:</b> Befund kopieren oder teilen und Claude im Chat geben – Claude holt sich die vollständige Liste (Dienst „daten“ mit Bereich „ordnung“) und ändert über peBs Assistent zum Beispiel Absender und Typ (ab 1.33) oder Titel (ab 1.34). „Claude fragen“ geht an die Claude-Aufgabe des Assistenten; die darf in Paperless nichts ändern.",
        "<b>Neu in 1.12.2 – Vorschläge mit Prüfung:</b> Jeder Vorschlag verschwindet, sobald er in Paperless erledigt ist – jetzt auch <b>Workflows</b> (ein aktiver Workflow setzt den Typ „Rechnung“) und <b>Grundsteuer</b> (ein Dokument hat den Tag „Grundsteuer“). Sind Typ „Bescheid“ und Tag „Grundsteuer“ schon angelegt, aber noch kein Bescheid da, sagt der Vorschlag genau das. Die Paperless-Übersicht wird höchstens einmal am Tag neu geholt – direkt nach dem Update einmal sofort.",
        "<b>Neu in 1.12 – Zusammenführen:</b> Unter „Fast gleiche Tags“ und „Fast gleiche Typen oder Korrespondenten“ steht bei jeder Gruppe, welcher Eintrag bleibt – vorgeschlagen ist der mit den meisten Dokumenten, die Auswahl davor ändert das. „Zusammenführen“ fragt noch einmal nach; dann bekommen alle Dokumente der anderen Schreibweisen den Eintrag, der bleibt, und die anderen werden in Paperless gelöscht – erst, wenn kein Dokument sie mehr hat. Der Posteingangs-Tag wird nie gelöscht. Danach holt die Karte die Paperless-Übersicht sofort neu, der Befund verschwindet. Nur für Administratoren; für Automationen und Claude gibt es den Dienst <code>pebs_strom_wasser.paperless_zusammenfuehren</code> (mit Probelauf).",
        "<b>Neu in 1.12.3 – sicherer zusammenführen:</b> „Zusammenführen“ macht zuerst einen Probelauf (blinkt „Wird geprüft …“, ändert nichts) und zeigt in der Rückfrage alles, was passiert. Dann: Unter-Tags der alten Schreibweise hängen unter den Eintrag, der bleibt (Paperless würde sie sonst mitlöschen); die Dokumente bekommen den Eintrag – Paperless 3 macht das im Hintergrund, es wird gewartet, bis alle umgestellt sind; hat der bleibende Eintrag keine Zuweisungsregel, übernimmt er die der alten Schreibweise („eines der Wörter“ und reguläre Ausdrücke werden zusammengelegt); gespeicherte Ansichten, Mailregeln und Workflows zeigen danach auf ihn. Erst ganz am Ende wird gelöscht. Klappt ein Schritt nicht, wird nichts gelöscht – ein neuer Versuch macht dort weiter. Zusammenführen geht nur, wenn der Paperless-Zugang der Paperless-ngx-Integration in Paperless Administrator ist (sonst sieht er womöglich nicht alle Dokumente).",
        "<b>Neu in 1.11 – eigene Karte:</b> Die Paperless-Ordnung war bisher der Bereich „Ordnung“ der Karte Strom &amp; Wasser und steht jetzt für sich: Karte „peBs Paperless-Ordnung“ (<code>type: custom:pebs-paperless-ordnung-karte</code>), im Dashboard Persönlicher Assistent als eigener Tab „Paperless-Ordnung“ neben „Ordnerstruktur“. Die wichtigen Befunde – etwa Zugangsdaten als Dokument – stehen nicht mehr in „Das Wichtigste jetzt“ von Strom &amp; Wasser. <b>Erledigt</b>, <b>Ignorieren</b> und <b>Notiz</b> gibt es jetzt direkt unter diesen Befunden; ein erledigter oder ignorierter Befund wird blass, „Zurücksetzen“ holt ihn zurück.",
      ],
      fristen: [
        "Alle Fristen nach Datum – Kündigung, Schlussrechnung, Raten und mehr – mit ihrer Quelle; wichtige sind hervorgehoben.",
        "Unter jeder Frist <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b> – z. B. als Aufgabe mit Erinnerung anlegen. Als Aufgabe übernimmt das Datum der Frist als Frist der Aufgabe (ab peBs Familienaufgaben 1.13.0; vergangene Daten bleiben leer).",
        "Darunter der verwendete Finanzguru-Export und die gefundenen Unterlagen.",
      ],
    };
    return texte[tab] ? this._hilfe(`tab:${tab}`, titel, texte[tab]) : "";
  }

  _verdrahten() {
    const root = this.shadowRoot;
    root.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { this._tab = b.dataset.tab; this._render(); }));
    root.querySelectorAll("[data-aktion]").forEach((b) => b.addEventListener("click", (ev) => this._aktion(b, ev)));
    root.querySelectorAll("form[data-form]").forEach((f) => f.addEventListener("submit", (ev) => { ev.preventDefault(); this._formular(f, ev.submitter); }));
    root.querySelectorAll("[data-rechner]").forEach((f) => {
      const neu = () => this._rechnen(f);
      f.addEventListener("input", neu);
      f.addEventListener("change", neu);
      neu();
    });
    const tip = root.querySelector(".tooltip");
    root.querySelectorAll("[data-tip]").forEach((el) => {
      el.addEventListener("mousemove", (ev) => {
        const karte = root.querySelector("ha-card").getBoundingClientRect();
        tip.innerHTML = el.dataset.tip;
        tip.hidden = false;
        const x = ev.clientX - karte.left + 14;
        tip.style.left = `${Math.min(x, karte.width - 250)}px`;
        tip.style.top = `${ev.clientY - karte.top + 14}px`;
      });
      el.addEventListener("mouseleave", () => { tip.hidden = true; });
    });
    // „Von Hand zuordnen“: „Alle markieren“ (auch halb), Zähler und Knopf nach dem Neuzeichnen richtig setzen
    for (const [bid, st] of Object.entries(this._plHand || {})) if (st.offen) this._plHandAuffrischen(bid);
  }

  async _aktion(el) {
    const a = el.dataset.aktion;
    if (a === "aktualisieren") {
      // Animierter Knopf: ⟳ dreht sich, bis Dokumente, Mails und Preise neu geholt sind, danach ✓ bzw. Grund
      return PebsAktualisieren.anbinden(this.shadowRoot).aktualisieren(el, async () => (await this._dienst("aktualisieren", {})) || this._letzterFehler || false);
    }
    if (a === "drucken") return this._drucken();
    if (a === "aufklappen") {
      const id = el.dataset.id;
      if (this._offen.has(id)) this._offen.delete(id); else this._offen.add(id);
      return this._render();
    }
    if (a === "zu-tab") { this._tab = el.dataset.ziel; return this._render(); }
    // „Notiz speichern“ zeigt am Knopf, ob es geklappt hat
    const mitRueckmeldung = (dienst, daten) => (/speichern/i.test(el.textContent || "")
      ? this._sp.speichern(el, async () => {
        this._letzterFehler = "";
        return (await this._dienst(dienst, daten)) || this._letzterFehler || false;
      })
      : this._dienst(dienst, daten));
    if (a === "antwort") {
      const daten = { hinweis_id: el.dataset.hinweis, antwort: el.dataset.antwort };
      if (el.dataset.antwort === "notiz") daten.notiz = this.shadowRoot.querySelector(`textarea[data-notiz="${CSS.escape(el.dataset.hinweis)}"]`)?.value || "";
      return mitRueckmeldung("hinweis_beantworten", daten);
    }
    if (a === "check") {
      const daten = { punkt: el.dataset.punkt, status: el.dataset.status };
      const notiz = this.shadowRoot.querySelector(`textarea[data-checknotiz="${CSS.escape(el.dataset.punkt)}"]`)?.value;
      if (notiz) daten.notiz = notiz;
      return mitRueckmeldung("checkliste_setzen", daten);
    }
    if (a === "zusammenfuehren") return this._zusammenfuehren(el);
    if (a === "pl-pruefen") return this._plPruefen(el);
    if (a === "pl-claude") return this._plStarten(el);
    if (a === "pl-auftrag") return this._plAuftrag(el);
    if (a === "pl-weg") return this._plWeg(el);
    if (a === "pl-so-lassen") return this._plSoLassen(el);
    if (a === "pl-wieder") return this._plWiederZeigen(el);
    if (a === "pl-leer") return this._plUnbenutzt(el);
    if (a === "pl-hand-auf") return this._plHandUmschalten(el);
    if (a === "pl-hand-zuordnen") return this._plHandZuordnen(el);
    if (a === "loeschen") {
      if (!confirm("Eintrag löschen?")) return undefined;
      return this._dienst(el.dataset.dienst, { loeschen: el.dataset.id });
    }
    return undefined;
  }

  // Speichern zeigt am Knopf „Wird gespeichert …“, dann „✓ Gespeichert“ oder „✗ Nicht gespeichert“ mit Grund
  async _formular(f, knopf) {
    return this._sp.speichern(knopf || f.querySelector('[type="submit"]'), () => this._formularSpeichern(f));
  }

  // Ergebnis: true = gespeichert, Text = nicht gespeichert (mit Grund), false = Fehler (steht in der Meldung)
  async _formularSpeichern(f) {
    const art = f.dataset.form;
    const w = (n) => f.querySelector(`[name="${n}"]`)?.value?.trim();
    const zahl = (n) => { const v = w(n); return v === undefined || v === "" ? undefined : Number(String(v).replace(/\./g, "").replace(",", ".")); };
    const daten = {};
    const setze = (namen, alsZahl = false) => namen.forEach((n) => { const v = alsZahl ? zahl(n) : w(n); if (v !== undefined && v !== "" && !Number.isNaN(v)) daten[n] = v; });
    const fehlt = (text) => { this._meldung(text); return text; };
    const speichern = async (dienst, text) => {
      this._letzterFehler = "";
      if (await this._dienst(dienst, daten)) { this._meldung(text); return true; }
      return this._letzterFehler || false;
    };
    if (art === "zaehler") {
      setze(["sparte", "datum", "zaehler", "notiz"]); setze(["stand"], true);
      if (!daten.datum || daten.stand === undefined) return fehlt("Bitte Datum und Stand angeben.");
      return speichern("zaehlerstand_eintragen", "Zählerstand gespeichert.");
    }
    if (art === "abrechnung") {
      setze(["sparte", "von", "bis", "lieferant", "notiz"]); setze(["menge", "kosten", "abschlag_neu"], true);
      if (!daten.von || !daten.bis || daten.menge === undefined) return fehlt("Bitte Zeitraum und Menge angeben.");
      return speichern("abrechnung_eintragen", "Abrechnung gespeichert.");
    }
    if (art === "tarif") {
      setze(["sparte", "lieferant", "tarif", "beginn", "ende", "bonus_datum", "preisgarantie_bis", "notiz"]);
      setze(["ap_ct_brutto", "gp_monat_brutto", "bonus_eur", "laufzeit_monate", "kuendigungsfrist_monate", "abschlag_eur"], true);
      if (!daten.lieferant || !daten.beginn) return fehlt("Bitte Lieferant und Beginn angeben.");
      return speichern("tarif_eintragen", "Tarif gespeichert.");
    }
    if (art === "grundsteuer") {
      setze(["objekt", "abbuchung", "notiz"]); setze(["jahresbetrag", "flaeche", "bodenrichtwert", "hebesatz", "anteil"], true);
      if (!daten.objekt) return fehlt("Bitte das Objekt angeben.");
      return speichern("grundsteuer_eintragen", "Grundsteuer gespeichert.");
    }
    return undefined;
  }

  // ------------------------------------------------------------------ Rechner (im Browser, ohne Speichern)

  _rechnen(f) {
    const art = f.dataset.rechner;
    const z = (n) => { const v = f.querySelector(`[name="${n}"]`)?.value; return v === undefined || v === "" ? 0 : Number(String(v).replace(/\./g, "").replace(",", ".")) || 0; };
    const aus = f.querySelector(".ergebnis");
    if (!aus) return;
    if (art === "angebot") {
      const s = this._d.strom || {}; const p = s.prognose || {};
      const kw = z("kwh") || s.kwh_jahr || 0;
      if (!z("ap") || !kw) { aus.innerHTML = `<div class="klein">Arbeitspreis${kw ? "" : " und Verbrauch"} des Angebots eintragen – der Vergleich erscheint sofort.</div>`; return; }
      const jahr = kw * z("ap") / 100 + 12 * z("gp");
      const j1 = jahr - z("bonus");
      const jetzt = p.ap_ct ? kw * p.ap_ct / 100 + 12 * (p.gp_monat || 0) : null;
      const gv = (s.vergleich || {}).grundversorgung;
      const gvJahr = gv ? kw * gv.ap_ct / 100 + 12 * gv.gp_monat : null;
      aus.innerHTML = `<table class="fakten"><tr><th>Angebot im 1. Jahr</th><td class="zahl"><b>${eur0(j1)}</b> (${ct(kw ? j1 / kw * 100 : null)}/kWh)</td></tr>
        <tr><th>Angebot ab dem 2. Jahr</th><td class="zahl">${eur0(jahr)}</td></tr>
        ${jetzt !== null ? `<tr><th>Aktueller Tarif ohne Bonus</th><td class="zahl">${eur0(jetzt)} <span class="${jahr < jetzt ? "runter" : "rauf"}">(${jahr < jetzt ? "–" : "+"}${eur0(Math.abs(jahr - jetzt))})</span></td></tr>` : ""}
        ${gvJahr !== null ? `<tr><th>${esc(gv.name)}</th><td class="zahl">${eur0(gvJahr)}</td></tr>` : ""}</table>`;
    } else if (art === "grundsteuer") {
      const t = this._d.tabellen?.grundsteuer || { messzahl_promille: 1.3, wohnen_abschlag: 0.3, hebesatz_b: 250 };
      const wohnen = f.querySelector('[name="wohnen"]')?.checked;
      if (!z("flaeche") || !z("brw")) { aus.innerHTML = `<div class="klein">Grundstücksfläche und Bodenrichtwert eintragen.</div>`; return; }
      const wert = z("flaeche") * z("brw");
      const mz = t.messzahl_promille / 1000 * (wohnen ? 1 - t.wohnen_abschlag : 1);
      const mess = wert * mz; const steuer = mess * (z("hebesatz") || t.hebesatz_b) / 100;
      aus.innerHTML = `<table class="fakten"><tr><th>Grundsteuerwert</th><td class="zahl">${eur0(wert)}</td></tr><tr><th>Messbetrag (${fmtZahl(mz * 1000, 2)} ‰)</th><td class="zahl">${eur(mess)}</td></tr>
        <tr><th>Grundsteuer im Jahr</th><td class="zahl"><b>${eur(steuer)}</b></td></tr><tr><th>Je Rate (vierteljährlich)</th><td class="zahl">${eur(steuer / 4)}</td></tr></table>`;
    } else if (art === "erbschaft") {
      const e = this._d.tabellen?.erbschaftsteuer;
      if (!e) return;
      const rel = f.querySelector('[name="verwandt"]')?.value || "kind";
      const klasse = e.klassen[rel] || 3; const frei = e.freibetraege[rel] ?? e.freibetraege.klasse3;
      let vers = 0;
      if (rel === "ehegatte") vers = e.versorgung_ehegatte;
      if (rel === "kind" && f.querySelector('[name="alter"]')?.value !== "") {
        const alter = z("alter"); const st = e.versorgung_kind.find((x) => alter < x.bis_alter); vers = st ? st.wert : 0;
      }
      const vermietet = z("vermietet") * (1 - e.vermietet_ansatz);
      const wert = Math.max(0, z("wert") - z("heim") - vermietet);
      const pflichtig = Math.floor(Math.max(0, wert - frei - vers) / 100) * 100;
      const satz = (b) => { let vorher = null; for (const [g, s] of e.stufen) { if (g === null || b <= g) return [s[klasse - 1], vorher]; vorher = g; } return [e.stufen[e.stufen.length - 1][1][klasse - 1], vorher]; };
      const [p, vorher] = satz(pflichtig);
      let steuer = pflichtig * p / 100; let haerte = false;
      if (vorher && pflichtig > vorher) {
        const [pv] = satz(vorher); const grenz = vorher * pv / 100 + (p <= 30 ? 0.5 : 0.75) * (pflichtig - vorher);
        if (grenz < steuer) { steuer = grenz; haerte = true; }
      }
      aus.innerHTML = `<table class="fakten"><tr><th>Steuerklasse</th><td class="zahl">${["", "I", "II", "III"][klasse]}</td></tr><tr><th>Freibetrag</th><td class="zahl">${eur0(frei)}</td></tr>
        ${vers ? `<tr><th>Versorgungsfreibetrag</th><td class="zahl">${eur0(vers)}</td></tr>` : ""}${vermietet ? `<tr><th>Abschlag vermietete Wohnungen (10 %)</th><td class="zahl">${eur0(vermietet)}</td></tr>` : ""}
        <tr><th>Steuerpflichtig</th><td class="zahl">${eur0(pflichtig)}</td></tr><tr><th>Steuersatz</th><td class="zahl">${p} %</td></tr>
        <tr><th>Erbschaftsteuer</th><td class="zahl"><b>${eur0(steuer)}</b>${haerte ? " (mit Härteausgleich)" : ""}</td></tr></table>`;
    } else if (art === "garten") {
      const t = this._d.wasser?.tarif || {};
      const menge = z("m3"); const spar = menge * (t.schmutz_m3 || 0); const einmal = z("kosten") || 150;
      aus.innerHTML = `<table class="fakten"><tr><th>Ersparnis Abwassergebühr je Jahr</th><td class="zahl"><b>${eur(spar)}</b></td></tr><tr><th>Einmalige Kosten (Zähler, Einbau)</th><td class="zahl">${eur0(einmal)}</td></tr>
        <tr><th>Amortisiert nach</th><td class="zahl">${spar ? `${fmtZahl(einmal / spar, 1)} Jahren` : "–"}</td></tr></table>`;
    }
  }

  // ------------------------------------------------------------------ Bausteine

  _kachel(titel, wert, unter = "", icon = "", ziel = "") {
    return `<div class="kachel${ziel ? " klick" : ""}"${ziel ? ` data-aktion="zu-tab" data-ziel="${ziel}"` : ""}>${icon ? `<ha-icon icon="${icon}"></ha-icon>` : ""}<div class="k-titel">${esc(titel)}</div><div class="k-wert">${wert}</div>${unter ? `<div class="k-unter">${unter}</div>` : ""}</div>`;
  }

  _schwere(s) {
    return `<span class="schwere" style="--f:${STATUS_FARBE[s] || STATUS_FARBE.info}"><ha-icon icon="${SCHWERE_ICON[s] || SCHWERE_ICON.info}"></ha-icon>${SCHWERE_TEXT[s] || s}</span>`;
  }

  _quellen(qs) {
    if (!qs || !qs.length) return "";
    return `<div class="quellen">Quellen: ${qs.map((q) => (q.url ? `<a href="${esc(q.url)}" target="_blank" rel="noopener">${esc(q.titel)}</a>` : esc(q.titel))).join(" · ")}</div>`;
  }

  _doks(docs) {
    if (!docs || !docs.length) return "";
    return `<div class="quellen">Dokumente: ${docs.slice(0, 6).map((x) => (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.titel || x.id)}</a>` : `<span title="${esc(x.quelle)}">${esc(x.titel || x.id)}</span>`)).join(" · ")}${docs.length > 6 ? ` (+${docs.length - 6})` : ""}</div>`;
  }

  _legende(eintraege) {
    return `<div class="legende">${eintraege.map(([name, farbe, hell]) => `<span><i style="background:${farbe}${hell ? ";opacity:.45" : ""}"></i>${esc(name)}</span>`).join("")}</div>`;
  }

  _tabelle(kopf, zeilen, offen = false) {
    // Spalten mit Zahlen (auch mit €, kWh, ct, %) rechtsbündig, Text links
    const text = (x) => String(x ?? "").replace(/<[^>]+>/g, "").trim();
    const leerZelle = (t) => t === "" || t === "–";
    const zahl = (t) => leerZelle(t) || /^[-+]?[\d.]+(,\d+)?(\s?(€|kWh|ct|%|m³|l))?$/.test(t);
    const rechts = kopf.map((_, i) => i > 0 && zeilen.length > 0 && zeilen.every((z) => zahl(text(z[i]))) && zeilen.some((z) => !leerZelle(text(z[i]))));
    const kl = (i) => (rechts[i] ? ' class="zahl"' : "");
    return `<details class="tabelle"${offen ? " open" : ""}><summary>Tabelle</summary><table><thead><tr>${kopf.map((k, i) => `<th${kl(i)}>${esc(k)}</th>`).join("")}</tr></thead><tbody>${zeilen.map((z) => `<tr>${z.map((x, i) => `<td${kl(i)}>${x}</td>`).join("")}</tr>`).join("")}</tbody></table></details>`;
  }

  // Deine Antwort auf einen Hinweis (Erledigt, Ignoriert, Notiz) – unter jedem Hinweis und unter den Paperless-Befunden
  _antwortText(h) {
    const a = h.antwort;
    return a ? `<div class="antwort"><ha-icon icon="mdi:comment-check-outline"></ha-icon> ${esc({ erledigt: "Erledigt", ignorieren: "Ignoriert", notiz: "Notiz" }[a.art] || a.art)} am ${datum(a.zeit)}${a.notiz ? `: ${esc(a.notiz)}` : ""}</div>` : "";
  }

  _antwortKnoepfe(h) {
    const a = h.antwort;
    return `<div class="knoepfe klein">
      ${!a || a.art === "notiz" ? `<button class="knopf flach" data-aktion="antwort" data-hinweis="${esc(h.id)}" data-antwort="erledigt">Erledigt</button><button class="knopf flach" data-aktion="antwort" data-hinweis="${esc(h.id)}" data-antwort="ignorieren">Ignorieren</button>` : `<button class="knopf flach" data-aktion="antwort" data-hinweis="${esc(h.id)}" data-antwort="zuruecksetzen">Zurücksetzen</button>`}
      <details class="notiz"><summary>Notiz</summary><textarea data-notiz="${esc(h.id)}" rows="2">${esc(a?.notiz || "")}</textarea><button class="knopf flach" data-aktion="antwort" data-hinweis="${esc(h.id)}" data-antwort="notiz">Notiz speichern</button></details></div>`;
  }

  _hinweis(h, kompakt = false) {
    const antwortText = this._antwortText(h);
    const knoepfe = kompakt ? "" : this._antwortKnoepfe(h);
    const beispiele = !kompakt && h.beispiele?.length ? `<div class="klein">${h.beispiele.slice(0, 5).map((b) => (b.url ? `<a href="${esc(b.url)}" target="_blank" rel="noopener">${esc(b.titel)}</a>` : esc(b.titel))).join(" · ")}</div>` : "";
    return `<div class="befund ${h.offen ? "" : "erledigt"}" data-hinweis-id="${esc(h.id)}">
      <div class="b-kopf">${this._schwere(h.schwere)}<ha-icon class="bereich" icon="${BEREICH_ICON[h.bereich] || "mdi:circle-small"}"></ha-icon><b>${esc(h.titel)}</b></div>
      <div class="b-zahlen">${h.ersparnis ? `<span class="spar">bis ${eur0(h.ersparnis)}/Jahr</span>` : ""}${h.betrag ? `<span class="spar">${eur0(h.betrag)}</span>` : ""}${h.frist ? `<span class="frist">Frist ${datum(h.frist)}${tageBis(h.frist) >= 0 ? ` (in ${tageBis(h.frist)} Tagen)` : " (vorbei)"}</span>` : ""}${h.erstmals ? `<span class="seit">seit ${datum(h.erstmals)}</span>` : ""}</div>
      ${kompakt ? "" : `<p>${esc(h.text)}</p>`}${beispiele}${kompakt ? "" : this._quellen(h.quellen)}${antwortText}${kompakt ? "" : this._hinweisWg(h) + this._verbundHinweis(h)}${knoepfe}</div>`;
  }

  // ------------------------------------------------------------------ Weitergeben: Kopieren, Teilen, Als Aufgabe, Claude fragen

  _quellenZeilen(qs) {
    const z = (qs || []).filter(Boolean).map((q) => `• ${q.name || q.titel || ""}${q.url ? `: ${q.url}` : ""}`);
    return z.length ? `Quellen:\n${z.join("\n")}` : "";
  }

  // peBs-Verbund (ab 1.20.0): „Dazu in anderen Integrationen“ – Bezüge: Dokumente aus Paperless (Beispiele) und der
  // Stromlieferant (Buchungen in peBs Kontoauszüge); der Schlüssel ist der aus „Weitergeben“
  _verbundHinweis(h) {
    const bez = (h.beispiele || []).slice(0, 10).filter((b) => /^\d+$/.test(String(b.id ?? ""))).map((b) => `paperless:${b.id}`);
    const lief = h.bereich === "strom" ? String(this._d?.strom?.aktuell?.lieferant || "").replace(/\s+/g, " ").trim().toLowerCase().slice(0, 60) : "";
    if (lief) bez.push(`haendler:${lief}`);
    return PebsVerbund.html(this, { herkunft: DOMAIN, id: h.id, schluessel: PebsWeitergeben.schluessel({ quelle: HERKUNFT, id: `hinweis:${h.id}` }), bezuege: bez });
  }

  _hinweisWg(h) {
    const zahlen = [h.ersparnis ? `bis ${eur0(h.ersparnis)}/Jahr` : "", h.betrag ? eur0(h.betrag) : "", h.frist ? `Frist ${datum(h.frist)}` : "", h.erstmals ? `seit ${datum(h.erstmals)}` : ""].filter(Boolean).join(" · ");
    const a = h.antwort;
    const antwort = a ? `Deine Antwort: ${{ erledigt: "Erledigt", ignorieren: "Ignoriert", notiz: "Notiz" }[a.art] || a.art} am ${datum(a.zeit)}${a.notiz ? ` – ${a.notiz}` : ""}` : "";
    const beispiele = (h.beispiele || []).slice(0, 5).map((b) => `• ${b.titel}${b.url ? `: ${b.url}` : ""}`);
    const text = [zahlen, h.text, beispiele.length ? `Beispiele:\n${beispiele.join("\n")}` : "", this._quellenZeilen(h.quellen), antwort].filter(Boolean).join("\n\n");
    return PebsWeitergeben.knoepfe(this, { id: `hinweis:${h.id}`, titel: `${{ hoch: "Wichtig", mittel: "Prüfen", info: "Hinweis" }[h.schwere] || "Hinweis"}: ${h.titel}`, aufgabe: h.titel, text, quelle: HERKUNFT, tags: ["Haus"] });
  }

  // Abschnitt mit sichtbarem Text (z. B. Vertrag, Prognose, Objekt) – der Text wird beim Tippen gelesen
  _bereichWg(id, titel, bereich = ".karte") {
    return PebsWeitergeben.knoepfe(this, { id, titel, dom: bereich, quelle: HERKUNFT, tags: ["Haus"] });
  }

  _hinweise(bereich) {
    const hs = (this._d.hinweise || []).filter((h) => h.bereich === bereich);
    if (!hs.length) return "";
    const offen = hs.filter((h) => h.offen); const zu = hs.filter((h) => !h.offen);
    return `<h3>Hinweise</h3>${offen.map((h) => this._hinweis(h)).join("")}${zu.length ? `<details><summary>${zu.length} erledigt oder ignoriert</summary>${zu.map((h) => this._hinweis(h)).join("")}</details>` : ""}`;
  }

  // ------------------------------------------------------------------ Diagramme (SVG)

  get _w() { return Math.max(280, Math.min(this._breite - 32, 1100)); }

  _achse(max, min = 0) {
    const spanne = max - min;
    if (!spanne || spanne <= 0) return { max: max || 1, min, schritte: [min, max || 1] };
    const roh = spanne / 4;
    const p = 10 ** Math.floor(Math.log10(roh));
    const s = [1, 2, 2.5, 5, 10].map((x) => x * p).find((x) => x >= roh) || roh;
    const oben = Math.ceil(max / s) * s; const unten = Math.floor(min / s) * s;
    const schritte = [];
    for (let v = unten; v <= oben + 1e-9; v += s) schritte.push(Math.round(v * 1e6) / 1e6);
    return { max: oben, min: unten, schritte };
  }

  _saeulen({ labels, reihen, hoehe = 230, markiere = -1, kurz = (v) => eur0(v), lang = (v) => eur(v), tipZusatz = null, gruppiert = false }) {
    const W = this._w; const links = 58; const rechts = 8; const oben = 18; const unten = 26;
    const H = hoehe; const ih = H - oben - unten; const iw = W - links - rechts;
    const summen = labels.map((_, i) => reihen.reduce((a, r) => a + Math.max(0, r.werte[i] || 0), 0));
    const maxWert = gruppiert ? Math.max(...reihen.flatMap((r) => r.werte.map((v) => v || 0)), 0) : Math.max(...summen, 0);
    const ax = this._achse(maxWert);
    const band = iw / Math.max(labels.length, 1);
    const bw = gruppiert ? Math.min(18, (band * 0.75) / Math.max(1, reihen.length)) : Math.min(26, band * 0.62);
    const y = (v) => oben + ih - (v / ax.max) * ih;
    let s = `<svg class="diagramm" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`;
    for (const t of ax.schritte) s += `<line x1="${links}" x2="${W - rechts}" y1="${y(t)}" y2="${y(t)}" class="gitter"/><text x="${links - 6}" y="${y(t) + 4}" class="achse" text-anchor="end">${esc(kurz(t))}</text>`;
    s += `<line x1="${links}" x2="${W - rechts}" y1="${y(0)}" y2="${y(0)}" class="basis"/>`;
    const schritt = Math.ceil(labels.length / Math.max(1, Math.floor(iw / 46)));
    labels.forEach((lab, i) => {
      const mitte = links + band * i + band / 2;
      if (gruppiert) {
        const breite = bw * reihen.length + 2 * (reihen.length - 1);
        reihen.forEach((r, j) => {
          const v = Math.max(0, r.werte[i] || 0); if (!v) return;
          const x = mitte - breite / 2 + j * (bw + 2);
          s += `<rect x="${x}" y="${y(v)}" width="${bw}" height="${Math.max(0, y(0) - y(v))}" rx="3" fill="${r.farbe}"${r.hell ? ' fill-opacity="0.45"' : ""}/>`;
        });
      } else {
        const x = mitte - bw / 2;
        let basis = 0;
        const sichtbar = reihen.filter((r) => (r.werte[i] || 0) > 0);
        sichtbar.forEach((r, j) => {
          const v = r.werte[i] || 0;
          const y0 = y(basis); const y1 = y(basis + v);
          const h = Math.max(0, y0 - y1 - (j > 0 ? 2 : 0));
          const oberstes = j === sichtbar.length - 1;
          const deck = (i === markiere ? 0.55 : 1) * (r.hell ? 0.45 : 1);
          const muster = deck < 1 ? ` fill-opacity="${deck}"` : "";
          if (oberstes && h > 4) {
            const r4 = 4; const yb = y0 - (j > 0 ? 2 : 0);
            s += `<path d="M${x},${yb} V${y1 + r4} Q${x},${y1} ${x + r4},${y1} H${x + bw - r4} Q${x + bw},${y1} ${x + bw},${y1 + r4} V${yb} Z" fill="${r.farbe}"${muster}/>`;
          } else if (h > 0) s += `<rect x="${x}" y="${y1}" width="${bw}" height="${h}" fill="${r.farbe}"${muster}/>`;
          basis += v;
        });
        const labelSchritt = band < 46 ? Math.ceil(46 / band) : 1;
        if (summen[i] > 0 && i % labelSchritt === 0) s += `<text x="${mitte}" y="${y(summen[i]) - 5}" class="wert" text-anchor="middle">${esc(kurz(summen[i]))}</text>`;
      }
      if (i % schritt === 0) s += `<text x="${mitte}" y="${H - 8}" class="achse" text-anchor="middle">${esc(lab)}${i === markiere ? "*" : ""}</text>`;
      const tip = `<b>${esc(lab)}${i === markiere ? " (laufend)" : ""}</b><br>${reihen.filter((r) => !leer(r.werte[i])).slice().reverse().map((r) => `<i style="background:${r.farbe}"></i>${esc(r.name)}: ${esc(lang(r.werte[i]))}`).join("<br>")}${!gruppiert && reihen.length > 1 ? `<br><b>Summe: ${esc(lang(summen[i]))}</b>` : ""}${tipZusatz ? tipZusatz(i) : ""}`;
      s += `<rect x="${links + band * i}" y="${oben}" width="${band}" height="${ih}" fill="transparent" data-tip="${esc(tip)}"/>`;
    });
    return s + "</svg>";
  }

  // Breite einer Spalte im zweispaltigen Raster (.zwei, Spalten ab 300 px)
  get _wHalb() { return this._w >= 640 ? Math.floor((this._w - 10) / 2) - 24 : this._w - 24; }

  _balkenH(zeilen, { kurz = (v) => eur0(v), breiteName = 170, halb = false } = {}) {
    if (!zeilen.length) return "";
    const W = halb ? this._wHalb : this._w; const zh = 30; const H = zeilen.length * zh + 8;
    const links = Math.min(breiteName, W * 0.42); const rechts = 80;
    const max = Math.max(...zeilen.map((z) => Math.abs(z.wert)), 1);
    const iw = W - links - rechts;
    let s = `<svg class="diagramm" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`;
    zeilen.forEach((z, i) => {
      const y = 4 + i * zh; const b = Math.max(2, (Math.abs(z.wert) / max) * iw); const bh = 16;
      const name = z.name.length > 30 ? `${z.name.slice(0, 29)}…` : z.name;
      s += `<text x="${links - 8}" y="${y + bh / 2 + 5}" class="achse" text-anchor="end">${esc(name)}</text>`;
      s += `<path d="M${links},${y + 4} H${links + b - 4} Q${links + b},${y + 4} ${links + b},${y + 8} V${y + bh} Q${links + b},${y + bh + 4} ${links + b - 4},${y + bh + 4} H${links} Z" fill="${z.farbe}"${z.wert < 0 ? ' fill-opacity="0.45"' : ""}/>`;
      s += `<text x="${links + b + 6}" y="${y + bh / 2 + 5}" class="wert">${esc(kurz(z.wert))}</text>`;
      s += `<rect x="0" y="${y}" width="${W}" height="${zh}" fill="transparent" data-tip="${esc(z.tip || `<b>${esc(z.name)}</b><br>${esc(kurz(z.wert))}`)}"/>`;
    });
    return s + "</svg>";
  }

  _linien({ reihen, referenz = [], hoehe = 240, einheit = "", treppe = false, minY = null }) {
    const W = this._w; const links = 48; const rechts = 12; const oben = 14; const unten = 26;
    const H = hoehe; const ih = H - oben - unten; const iw = W - links - rechts;
    const alle = reihen.flatMap((r) => r.punkte).concat(referenz.flatMap((r) => r.punkte));
    if (!alle.length) return "";
    const t = (p) => new Date(p.datum).getTime();
    const t0 = Math.min(...alle.map(t)); const t1 = Math.max(...alle.map(t)) || t0 + 1;
    const werte = alle.map((p) => p.wert);
    const lo = minY ?? Math.min(...werte); const hi = Math.max(...werte);
    const ax = this._achse(hi, Math.min(lo, hi - 1));
    const yv = (v) => oben + ih - ((v - ax.min) / Math.max(ax.max - ax.min, 1e-9)) * ih;
    const xt = (ms) => links + ((ms - t0) / Math.max(t1 - t0, 1)) * iw;
    let s = `<svg class="diagramm" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`;
    for (const st of ax.schritte) s += `<line x1="${links}" x2="${W - rechts}" y1="${yv(st)}" y2="${yv(st)}" class="gitter"/><text x="${links - 6}" y="${yv(st) + 4}" class="achse" text-anchor="end">${esc(fmtZahl(st, 1))}${esc(einheit)}</text>`;
    const j0 = new Date(t0).getFullYear(); const j1 = new Date(t1).getFullYear();
    const jahrSchritt = Math.max(1, Math.ceil((j1 - j0 + 1) / Math.max(1, Math.floor(iw / 60))));
    for (let j = j0; j <= j1 + 1; j += 1) {
      const ms = new Date(`${j}-01-01`).getTime();
      if (ms < t0 || ms > t1) continue;
      s += `<line x1="${xt(ms)}" x2="${xt(ms)}" y1="${oben}" y2="${oben + ih}" class="gitter"/>`;
      if ((j - j0) % jahrSchritt === 0) s += `<text x="${xt(ms)}" y="${H - 8}" class="achse" text-anchor="middle">${j}</text>`;
    }
    const pfad = (punkte) => punkte.map((p, i) => {
      if (!i) return `M${xt(t(p))},${yv(p.wert)}`;
      return treppe ? `H${xt(t(p))} V${yv(p.wert)}` : `L${xt(t(p))},${yv(p.wert)}`;
    }).join(" ");
    referenz.forEach((r) => { if (r.punkte.length > 1) s += `<path d="${pfad(r.punkte)}" class="referenz" style="stroke:${r.farbe || "var(--ink2)"}"/>`; });
    reihen.forEach((r) => {
      if (r.punkte.length > 1) s += `<path d="${pfad(r.punkte)}" fill="none" stroke="${r.farbe}" stroke-width="2.2" stroke-linejoin="round" stroke-linecap="round"/>`;
      r.punkte.filter((p) => !p.ohnePunkt).forEach((p) => {
        s += `<circle cx="${xt(t(p))}" cy="${yv(p.wert)}" r="4" fill="${r.farbe}" class="ring"/>`;
        s += `<circle cx="${xt(t(p))}" cy="${yv(p.wert)}" r="12" fill="transparent" data-tip="${esc(`<b>${esc(r.name)}</b><br>${datum(p.datum)}: ${esc(p.text || fmtZahl(p.wert, 2) + einheit)}`)}"/>`;
      });
    });
    return s + "</svg>";
  }

  _gantt(vertraege) {
    const vs = vertraege.filter((v) => v.von);
    if (!vs.length) return "";
    const W = this._w; const links = 10; const rechts = 10; const zh = 26; const oben = 6; const H = oben + vs.length * zh + 26;
    const heute = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const t = (iso) => new Date(String(iso).slice(0, 10)).getTime();
    const t0 = Math.min(...vs.map((v) => t(v.von))); const t1 = Math.max(heute + 120 * 86400000, ...vs.map((v) => (v.bis ? t(v.bis) : heute)));
    const iw = W - links - rechts; const x = (ms) => links + ((ms - t0) / Math.max(t1 - t0, 1)) * iw;
    const namen = [...new Set(vs.map((v) => v.lieferant))];
    let s = `<svg class="diagramm" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`;
    const j0 = new Date(t0).getFullYear(); const j1 = new Date(t1).getFullYear();
    for (let j = j0 + 1; j <= j1; j += 1) {
      const ms = new Date(`${j}-01-01`).getTime();
      s += `<line x1="${x(ms)}" x2="${x(ms)}" y1="${oben}" y2="${H - 22}" class="gitter"/><text x="${x(ms)}" y="${H - 8}" class="achse" text-anchor="middle">${j}</text>`;
    }
    s += `<line x1="${x(heute)}" x2="${x(heute)}" y1="${oben}" y2="${H - 22}" class="heute"/>`;
    vs.forEach((v, i) => {
      const y = oben + i * zh;
      const a = x(t(v.von)); const b = x(v.bis ? t(v.bis) : t1);
      const farbe = this._farben[namen.indexOf(v.lieferant) % 8];
      const breite = Math.max(3, b - a);
      s += `<rect x="${a}" y="${y + 4}" width="${breite}" height="${zh - 8}" rx="5" fill="${farbe}"${v.status === "beendet" ? ' fill-opacity="0.55"' : ""}/>`;
      const text = `${v.lieferant}${v.ap_ct_brutto ? ` · ${fmtZahl(v.ap_ct_brutto, 2)} ct` : ""}`;
      const textBreite = text.length * 6.2 + 8;
      if (breite > textBreite) s += `<text x="${a + 6}" y="${y + zh / 2 + 4}" class="innen">${esc(text)}</text>`;
      else if (b + textBreite < W - rechts) s += `<text x="${b + 5}" y="${y + zh / 2 + 4}" class="wert">${esc(text)}</text>`;
      else s += `<text x="${a - 5}" y="${y + zh / 2 + 4}" class="wert" text-anchor="end">${esc(text)}</text>`;
      const tip = `<b>${esc(v.lieferant)}</b>${v.tarif ? ` – ${esc(v.tarif)}` : ""}<br>${datum(v.von)} – ${v.bis ? datum(v.bis) : "laufend"}${v.ap_ct_brutto ? `<br>Arbeitspreis ${ct(v.ap_ct_brutto)}` : ""}${v.gp_monat_brutto ? `<br>Grundpreis ${eur(v.gp_monat_brutto)}/Monat` : ""}${v.kwh ? `<br>${kwh(v.kwh)}, ${eur0(v.kosten)}` : ""}`;
      s += `<rect x="${a}" y="${y}" width="${breite}" height="${zh}" fill="transparent" data-tip="${esc(tip)}"/>`;
    });
    return s + "</svg>";
  }

  _zeitleiste(fristen) {
    const W = this._w; const H = 96; const links = 10; const rechts = 10; const iw = W - links - rechts;
    const heute = new Date(new Date().toISOString().slice(0, 10)).getTime();
    const ende = heute + 365 * 86400000;
    const x = (ms) => links + ((ms - heute) / (ende - heute)) * iw;
    const farbe = { strom: this._f("strom"), energie: this._f("pv"), wasser: this._f("wasser"), abgaben: this._f("steuer"), vorsorge: this._f("wp") };
    let s = `<svg class="diagramm" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img"><line x1="${links}" x2="${W - rechts}" y1="48" y2="48" class="basis"/>`;
    for (let m = 0; m <= 12; m += 1) {
      const d = new Date(heute); d.setMonth(d.getMonth() + m, 1);
      if (d.getTime() > ende) break;
      s += `<line x1="${x(d.getTime())}" x2="${x(d.getTime())}" y1="44" y2="52" class="basis"/>`;
      if (m % (W < 500 ? 3 : 2) === 0) s += `<text x="${x(d.getTime())}" y="70" class="achse" text-anchor="${m === 0 ? "start" : "middle"}">${d.toLocaleDateString("de-DE", { month: "short", year: "2-digit" })}</text>`;
    }
    const belegt = {};
    fristen.filter((f) => { const ms = new Date(f.datum).getTime(); return ms >= heute && ms <= ende; }).forEach((f) => {
      const ms = new Date(f.datum).getTime(); const px = Math.round(x(ms) / 8);
      belegt[px] = (belegt[px] || 0) + 1;
      const y = 48 - (belegt[px] - 1) * 10;
      s += `<circle cx="${x(ms)}" cy="${y}" r="${f.wichtig ? 6 : 4}" fill="${farbe[f.bereich] || this._farben[6]}" class="ring"/>`;
      s += `<circle cx="${x(ms)}" cy="${y}" r="12" fill="transparent" data-tip="${esc(`<b>${datum(f.datum)}</b><br>${esc(f.titel)}`)}"/>`;
    });
    s += `<text x="${links}" y="20" class="achse">heute</text></svg>`;
    return s + this._legende([["Strom", farbe.strom], ["Heizung & PV", farbe.energie], ["Wasser", farbe.wasser], ["Grundsteuer", farbe.abgaben]]);
  }

  _anteile(teile) {
    // Gestapelter 100-%-Balken, z. B. Erbquoten
    const W = this._w; const H = 54; const iw = W - 20;
    let s = `<svg class="diagramm" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`;
    let x = 10;
    teile.forEach((t, i) => {
      const b = iw * t.anteil;
      s += `<rect x="${x + (i ? 2 : 0)}" y="8" width="${Math.max(0, b - (i ? 2 : 0))}" height="26" rx="5" fill="${t.farbe}"/>`;
      if (b > 60) s += `<text x="${x + b / 2}" y="26" class="innen" text-anchor="middle">${esc(t.name)} ${esc(t.text)}</text>`;
      s += `<rect x="${x}" y="8" width="${b}" height="26" fill="transparent" data-tip="${esc(`<b>${esc(t.name)}</b><br>${esc(t.text)}`)}"/>`;
      x += b;
    });
    return s + "</svg>";
  }

  // ------------------------------------------------------------------ Tab: Überblick

  _tab_uebersicht() {
    const d = this._d; const k = d.kennzahlen; const s = d.strom || {};
    const ab = s.abschlag || {};
    const frist = k.naechste_frist;
    const kacheln = [
      this._kachel("Strompreis", ct(k.strompreis_ct), `${esc(k.lieferant || "kein Vertrag")}${k.grundpreis_monat ? ` · ${eur(k.grundpreis_monat)}/Monat` : ""}`, "mdi:lightning-bolt", "strom"),
      this._kachel("Stromkosten im Jahr", eur0(k.strom_kosten_jahr), `${kwh(k.strom_kwh_jahr)}${k.strom_kosten_jahr1 ? ` · 1. Jahr ${eur0(k.strom_kosten_jahr1)}` : ""}`, "mdi:cash", "strom"),
      this._kachel("Stromabschlag", eur0(k.strom_abschlag), ab.bewertung ? `${{ passt: "passt", zu_hoch: "etwas hoch", zu_niedrig: "zu niedrig" }[ab.bewertung]} (Soll ${eur0(ab.soll_monat)})` : "", "mdi:calendar-month", "strom"),
      this._kachel("Wasser & Abwasser", eur0(k.wasser_kosten_jahr), `${m3(k.wasser_m3_jahr)} im Jahr`, "mdi:water", "wasser"),
      this._kachel("Grundsteuer", eur0(k.grundsteuer_jahr), "im Jahr", "mdi:home-city", "abgaben"),
      this._kachel("Laufende Hauskosten", eur0(k.hauskosten_monat), `pro Monat · ${eur0(k.hauskosten_jahr)} im Jahr`, "mdi:home-currency-usd", "abgaben"),
      this._kachel("Sparpotenzial", eur0(k.sparpotenzial), `${k.hinweise_offen} offene Hinweise${k.hinweise_hoch ? `, ${k.hinweise_hoch} wichtig` : ""}`, "mdi:piggy-bank-outline"),
      k.autarkie_12m !== null && k.autarkie_12m !== undefined ? this._kachel("Autarkie (12 Monate)", proz(k.autarkie_12m), k.jaz_12m ? `Wärmepumpe JAZ ${fmtZahl(k.jaz_12m, 1)}` : "", "mdi:solar-power-variant", "energie") : "",
      frist ?this._kachel("Nächste Frist", datum(frist.datum), `${esc(frist.titel)} (in ${tageBis(frist.datum)} Tagen)`, "mdi:calendar-alert", "fristen") : "",
    ].join("");
    const haus = (d.abgaben?.hauskosten?.posten || []).map((p) => ({ name: p.name, wert: p.monat, farbe: this._f({ Strom: "strom", "Wasser & Abwasser": "wasser", Grundsteuer: "steuer", Einspeisevergütung: "einspeisung", Abfall: "gas", Rundfunkbeitrag: "wp", "Haus-Versicherungen": "wallbox" }[p.name] || "steuer"), tip: `<b>${esc(p.name)}</b><br>${eur(p.monat)} im Monat<br>${eur0(p.jahr)} im Jahr<br><small>${esc(p.quelle)}</small>` }));
    // Nur Hinweise rund ums Haus – Erbe & Vorsorge und Paperless-Ordnung haben eigene Karten (ab 1.11.0)
    const top = (d.hinweise || []).filter((h) => h.offen && HAUS_BEREICHE.includes(h.bereich)).slice(0, 6);
    // Kosten je Jahr: Strom, Gas, Wasser (Einspeisung im Tooltip)
    const jahre = new Set();
    const strom = {}; const gas = {}; const wasser = {}; const ein = {};
    (s.jahre || []).forEach((j) => { if (j.kosten) { strom[j.jahr] = j.kosten; jahre.add(j.jahr); } });
    (d.energie?.gas?.abrechnungen || []).forEach((r) => { const j = Number(String(r.bis).slice(0, 4)); if (r.brutto) { gas[j] = (gas[j] || 0) + r.brutto; jahre.add(j); } });
    (d.wasser?.jahre || []).forEach((j) => { if (j.gesamt) { wasser[j.jahr] = j.gesamt; jahre.add(j.jahr); } });
    (d.energie?.einspeisung?.jahre || []).forEach((j) => { ein[j.jahr] = j.betrag; });
    const js = [...jahre].sort();
    const kosten = js.length > 1 ? this._saeulen({ labels: js.map(String), markiere: js.indexOf(new Date().getFullYear()), reihen: [
      { name: "Strom", farbe: this._f("strom"), werte: js.map((j) => strom[j] || 0) },
      { name: "Gas", farbe: this._f("gas"), werte: js.map((j) => gas[j] || 0) },
      { name: "Wasser & Abwasser", farbe: this._f("wasser"), werte: js.map((j) => wasser[j] || 0) },
    ], tipZusatz: (i) => (ein[js[i]] ? `<br><i style="background:${this._f("einspeisung")}"></i>Einspeisevergütung: −${eur(ein[js[i]])}` : "") }) + this._legende([["Strom", this._f("strom")], ["Gas", this._f("gas")], ["Wasser & Abwasser", this._f("wasser")]]) + `<div class="klein">Jahre ohne Rechnung fehlen; das laufende Jahr (*) ist teilweise geschätzt.</div>` : "";
    return `<section class="kacheln">${kacheln}</section>
      ${haus.length ? `<h3>Was kostet das Haus im Monat?</h3>${this._balkenH(haus, { kurz: (v) => eur0(v) })}<div class="klein">Summe ${eur0(d.abgaben.hauskosten.summe_monat)} im Monat${d.abgaben.hauskosten.je_m2_monat ? ` · ${eur(d.abgaben.hauskosten.je_m2_monat)} je m² Wohnfläche` : ""}. Ohne Kredit, Instandhaltung und Internet.</div>` : ""}
      <h3>Das Wichtigste jetzt</h3>${top.length ? top.map((h) => this._hinweis(h)).join("") : `<div class="leer klein">Keine offenen Hinweise.</div>`}
      <h3>Die nächsten 12 Monate</h3>${this._zeitleiste(d.fristen || [])}
      ${kosten ? `<h3>Energie- und Wasserkosten je Jahr</h3>${kosten}` : ""}`;
  }

  // ------------------------------------------------------------------ Tab: Strom

  _tab_strom() {
    const d = this._d; const s = d.strom || {}; const v = s.aktuell; const p = s.prognose || {}; const ab = s.abschlag;
    let teil = "";
    if (v) {
      const zeilen = [
        ["Lieferant / Tarif", `${esc(v.lieferant)}${v.tarif ? ` – ${esc(v.tarif)}` : ""}`], ["Seit", datum(v.von)],
        ["Arbeitspreis", `${ct(v.ap_ct_brutto)}/kWh brutto`], ["Grundpreis", v.gp_monat_brutto ? `${eur(v.gp_monat_brutto)}/Monat` : "–"],
        v.bonus_eur ? ["Bonus", `${eur(v.bonus_eur)}${v.bonus_datum ? ` am ${datum(v.bonus_datum)}` : ""}`] : null,
        ["Preisgarantie bis", v.preisgarantie_bis ? `${datum(v.preisgarantie_bis)}${v.preisgarantie_steuern_ausgenommen ? " (Steuern ausgenommen)" : ""}` : "–"],
        v.mindestlaufzeit_bis ? ["Mindestlaufzeit bis", `${datum(v.mindestlaufzeit_bis)}${v.laufzeit_geschaetzt ? " (aus dem Tarifnamen)" : ""}`] : null,
        ["Kündigen bis", v.monatlich_kuendbar ? `jederzeit mit ${v.kuendigungsfrist_monate || 1} Monat Frist` : (v.kuendigen_bis ? `${datum(v.kuendigen_bis)} zum ${datum(v.naechstes_ende)}` : "–")],
        ["Abschlag", v.abschlag_aktuell ? `${eur(v.abschlag_aktuell)}/Monat${v.abschlag_empfehlung ? ` (Empfehlung Versorger ${eur0(v.abschlag_empfehlung)})` : ""}` : "–"],
        v.vertragsnummer || v.kundennummer ? ["Nummern", `<small>${esc([v.vertragsnummer && `Vertrag ${v.vertragsnummer}`, v.kundennummer && `Kunde ${v.kundennummer}`].filter(Boolean).join(" · "))}</small>`] : null,
      ].filter(Boolean);
      teil += `<div class="zwei"><div class="karte"><h4>Aktueller Vertrag</h4><table class="fakten">${zeilen.map(([a, b]) => `<tr><th>${a}</th><td>${b}</td></tr>`).join("")}</table>${this._doks(v.dokumente)}${this._bereichWg("strom:vertrag", `Stromvertrag: ${v.lieferant || ""}${v.tarif ? ` – ${v.tarif}` : ""}`)}</div>
        <div class="karte"><h4>Prognose für ein Jahr</h4><table class="fakten">
          <tr><th>Verbrauch</th><td>${kwh(s.kwh_jahr)} <small>(${esc({ zaehler: "letzte 365 Tage am Zähler", home_assistant: "letzte 12 Monate", vertrag: "laut Vertrag" }[s.kwh_jahr_quelle] || "–")})</small></td></tr>
          <tr><th>Kosten</th><td><b>${eur0(p.kosten_jahr)}</b> (${eur(p.monat)}/Monat)</td></tr>
          ${p.kosten_jahr1 ? `<tr><th>1. Jahr mit Bonus</th><td>${eur0(p.kosten_jahr1)} (${ct(p.ct_effektiv_jahr1)}/kWh effektiv)</td></tr>` : ""}
          <tr><th>Effektiv je kWh</th><td>${ct(p.ct_effektiv)}</td></tr>
          ${p.steuer2027 ? `<tr><th>Ab 01.01.2027</th><td>Arbeitspreis ≈ ${ct(p.steuer2027.ap_neu_ct)} (Stromsteuer), spart ≈ ${eur0(p.steuer2027.ersparnis_jahr)}/Jahr</td></tr>` : ""}
          ${s.vergleich?.grundversorgung ? `<tr><th>Zum Vergleich</th><td>${esc(s.vergleich.grundversorgung.name)}: ${eur0(s.vergleich.grundversorgung.kosten_jahr)} <small>(Stand ${esc(s.vergleich.grundversorgung.stand)})</small></td></tr>` : ""}
        </table>
        ${ab ? `<h4>Abschlag-Check</h4>${this._balkenH([{ name: "Abschläge im Jahr", wert: ab.jahr, farbe: this._f("strom") }, { name: "Erwartete Kosten", wert: ab.soll_jahr, farbe: this._f("einspeisung") }].concat(ab.empfehlung_jahr ? [{ name: "Empfehlung Versorger", wert: ab.empfehlung_jahr, farbe: STATUS_FARBE.hoch }] : []), { breiteName: 150, halb: true })}<div class="klein">${{ passt: "Der Abschlag passt.", zu_hoch: `Etwa ${eur0(ab.differenz_jahr)} im Jahr zu viel – kommt mit der Jahresrechnung zurück.`, zu_niedrig: `Etwa ${eur0(-ab.differenz_jahr)} Nachzahlung zu erwarten.` }[ab.bewertung]}${ab.bonus_separat ? ` Der Bonus (${eur0(ab.bonus_separat.betrag)}) wird separat ausgezahlt.` : ""}</div>` : ""}${this._bereichWg("strom:prognose", "Strom: Prognose für ein Jahr")}</div></div>`;
    } else teil += `<div class="leer klein">Kein laufender Vertrag erkannt – Vertragsbestätigung in Paperless ablegen oder unten von Hand eintragen.</div>`;
    for (const sr of s.schlussrechnungen || []) {
      teil += `<div class="hinweis"><b>Schlussrechnung ${esc(sr.lieferant)}:</b> Lieferende ${datum(sr.lieferende)}, fällig bis ${datum(sr.frist)}${sr.ueberfaellig ? " – <span class=\"warn\">überfällig</span>" : ""}.${sr.ergebnis !== null && sr.ergebnis !== undefined ? ` Schätzung: ${kwh(sr.kwh)} kosten ≈ ${eur0(sr.kosten)}, gezahlt ${eur0(sr.abschlaege)} → <b>${sr.ergebnis < 0 ? `≈ ${eur0(-sr.ergebnis)} Guthaben` : `≈ ${eur0(sr.ergebnis)} Nachzahlung`}</b>.` : ""} ${esc(sr.hinweis || "")}${this._bereichWg(`strom:schluss:${sr.lieferant}:${sr.lieferende}`, `Schlussrechnung ${sr.lieferant}`, ".hinweis")}</div>`;
    }
    teil += this._hinweise("strom");
    const vs = s.vertraege || [];
    if (vs.length) teil += `<h3>Lieferanten im Zeitverlauf</h3>${this._gantt(vs)}`;
    const preise = (s.preise || []).filter((x) => x.ap_ct && x.von && x.bis);
    if (preise.length) {
      const namen = [...new Set((s.vertraege || []).map((v) => v.lieferant).concat(preise.map((p) => p.lieferant)))];
      const farbe = (n) => this._farben[Math.max(0, namen.indexOf(n)) % 8];
      const reihen = preise.map((p) => ({ name: p.lieferant || "Arbeitspreis", farbe: farbe(p.lieferant), punkte: [
        { datum: p.von, wert: p.ap_ct, text: `${fmtZahl(p.ap_ct, 2)} ct ab ${datum(p.von)}${p.gp_monat ? `, Grundpreis ${eur(p.gp_monat)}/Monat` : ""}${p.aus === "rechnung" ? " (laut Rechnung)" : ""}` },
        { datum: p.bis, wert: p.ap_ct, ohnePunkt: true }] }));
      const gv = s.vergleich?.grundversorgung;
      const ref = gv ? [{ farbe: "var(--ink2)", punkte: [{ datum: preise[0].von, wert: gv.ap_ct }, { datum: preise[preise.length - 1].bis, wert: gv.ap_ct }] }] : [];
      const alle = preise.map((p) => p.ap_ct).concat(gv ? [gv.ap_ct] : []);
      const legende = [...new Set(preise.map((p) => p.lieferant))].map((n) => [n || "Arbeitspreis", farbe(n)]);
      if (gv) legende.push([`${gv.name} heute (gestrichelt)`, "var(--ink2)"]);
      teil += `<h3>Arbeitspreis je kWh (brutto)</h3>${this._linien({ reihen, referenz: ref, einheit: " ct", minY: Math.max(0, Math.floor(Math.min(...alle) / 5) * 5 - 5) })}${this._legende(legende)}`;
    }
    const jahre = s.jahre || [];
    if (jahre.length) {
      const jetzt = new Date().getFullYear();
      const ART = { rechnung: "Rechnungen", rechnung_und_schaetzung: "Rechnungen + Schätzung", geschaetzt: "geschätzt" };
      const ganz = (j) => j.vollstaendig && !j.laufend;
      teil += `<h3>Verbrauch und Kosten je Jahr</h3>${this._saeulen({ labels: jahre.map((j) => String(j.jahr)), markiere: jahre.findIndex((j) => j.jahr === jetzt), kurz: (x) => fmtZahl(x, 0), lang: (x) => kwh(x), reihen: [
        { name: "Netzbezug", farbe: this._f("strom"), werte: jahre.map((j) => (ganz(j) ? j.menge : 0)) },
        { name: "Netzbezug (Jahr nicht vollständig)", farbe: this._f("strom"), hell: true, werte: jahre.map((j) => (ganz(j) ? 0 : j.menge)) },
      ], tipZusatz: (i) => `${jahre[i].kosten ? `<br>Kosten ${eur0(jahre[i].kosten)} (${ART[jahre[i].kosten_art] || "–"})` : ""}${jahre[i].ct_effektiv ? `<br>${ct(jahre[i].ct_effektiv)}/kWh` : ""}${jahre[i].vollstaendig ? "" : `<br>nur ${jahre[i].tage} Tage belegt`}${jahre[i].quelle === "vorjahresangabe" ? "<br>Vorjahresangabe einer Rechnung" : ""}` })}
        ${this._legende([["ganzes Jahr belegt", this._f("strom")], ["laufend oder nur teilweise belegt", this._f("strom"), true]])}
        ${this._tabelle(["Jahr", "kWh", "Kosten", "ct/kWh", "Grundlage"], jahre.map((j) => [String(j.jahr), fmtZahl(j.menge, 0), eur0(j.kosten), j.ct_effektiv ? fmtZahl(j.ct_effektiv, 2) : "–", esc(ART[j.kosten_art] || (j.quelle === "vorjahresangabe" ? "Vorjahresangabe" : "Zählerstände"))]))}`;
    }
    const monate = (d.energie?.monate || []).filter((m) => m.bezug !== undefined).slice(-24);
    if (monate.length > 2) {
      teil += `<h3>Netzbezug je Monat</h3>${this._saeulen({ labels: monate.map((m) => monat(m.monat)), kurz: (x) => fmtZahl(x, 0), lang: (x) => kwh(x), reihen: [{ name: "Netzbezug", farbe: this._f("strom"), werte: monate.map((m) => m.bezug || 0) }], tipZusatz: (i) => (monate[i].kosten_bezug ? `<br>≈ ${eur0(monate[i].kosten_bezug)}` : "") })}`;
    }
    const dyn = d.dynamisch;
    if (dyn) {
      const ms = dyn.monate || [];
      teil += `<h3>Fest oder dynamisch?</h3><p class="klein">Ihr stündlicher Netzbezug an ${dyn.tage} Tagen, für die Stundenwerte und Börsenpreise vorliegen – einmal zum festen Preis (${ct(dyn.ap_fix_ct)}), einmal zum Börsenpreis + ${ct(dyn.aufschlag_ct)} Aufschlag und ${eur0(dyn.grundpreis)} Grundpreis. Ihr Lastprofil zahlt ${dyn.profilfaktor ? `${fmtZahl(dyn.profilfaktor * 100, 0)} %` : "–"} des mittleren Börsenpreises.</p>
        ${this._saeulen({ labels: ms.map((m) => monat(m.monat)), gruppiert: true, reihen: [{ name: "fester Tarif", farbe: this._f("strom"), werte: ms.map((m) => m.fix) }, { name: "dynamisch", farbe: this._f("einspeisung"), werte: ms.map((m) => m.dynamisch) }] })}
        ${this._legende([["fester Tarif", this._f("strom")], ["dynamischer Tarif", this._f("einspeisung")]])}
        <div class="klein">Hochgerechnet aufs Jahr: dynamisch ${dyn.hochgerechnet_jahr < 0 ? `<span class="runter">${eur0(-dyn.hochgerechnet_jahr)} günstiger</span>` : `<span class="rauf">${eur0(dyn.hochgerechnet_jahr)} teurer</span>`} – ohne Verschieben von Laden und Heizen. Günstigste Stunden: ${(dyn.guenstigste_stunden || []).map((h) => `${h} Uhr`).join(", ")}.</div>
        ${this._saeulen({ labels: (dyn.je_stunde || []).map((x) => String(x.stunde)), hoehe: 170, kurz: (x) => fmtZahl(x, 0), lang: (x) => `${fmtZahl(x, 1)} ct netto`, reihen: [{ name: "Börsenpreis Ø", farbe: this._f("pv"), werte: (dyn.je_stunde || []).map((x) => Math.max(0, x.spot_ct)) }] })}
        <div class="klein">Mittlerer Börsenpreis je Tagesstunde (ct/kWh netto). ${this._quellen([d.quellen?.spot].filter(Boolean)).replace('<div class="quellen">', "").replace("</div>", "")}</div>
        ${PebsWeitergeben.knoepfe(this, { id: "strom:dynamisch", titel: "Strom: fester oder dynamischer Tarif?", quelle: HERKUNFT, tags: ["Haus"], text: [
          `Stündlicher Netzbezug an ${dyn.tage} Tagen – fest ${ct(dyn.ap_fix_ct)} gegen Börsenpreis + ${ct(dyn.aufschlag_ct)} Aufschlag und ${eur0(dyn.grundpreis)} Grundpreis.`,
          dyn.profilfaktor ? `Das Lastprofil zahlt ${fmtZahl(dyn.profilfaktor * 100, 0)} % des mittleren Börsenpreises.` : "",
          `Hochgerechnet aufs Jahr: dynamisch ${dyn.hochgerechnet_jahr < 0 ? `${eur0(-dyn.hochgerechnet_jahr)} günstiger` : `${eur0(dyn.hochgerechnet_jahr)} teurer`} – ohne Verschieben von Laden und Heizen.`,
          (dyn.guenstigste_stunden || []).length ? `Günstigste Stunden: ${dyn.guenstigste_stunden.map((h) => `${h} Uhr`).join(", ")}.` : "",
          ms.length ? `Je Monat (fest / dynamisch):\n${ms.map((m) => `• ${monat(m.monat)}: ${eur0(m.fix)} / ${eur0(m.dynamisch)}`).join("\n")}` : "",
        ].filter(Boolean).join("\n") })}`;
    }
    teil += `<h3>Angebot prüfen</h3><form class="formular" data-rechner="angebot">
        <label>Arbeitspreis (ct/kWh brutto)<input name="ap" inputmode="decimal" placeholder="${v?.ap_ct_brutto ? `jetzt ${fmtZahl(v.ap_ct_brutto, 2)}` : "z. B. 30,5"}"></label>
        <label>Grundpreis (€/Monat)<input name="gp" inputmode="decimal" value="${v?.gp_monat_brutto ? fmtZahl(v.gp_monat_brutto, 2) : ""}"></label>
        <label>Bonus (€)<input name="bonus" inputmode="decimal" value="0"></label>
        <label>Verbrauch (kWh/Jahr)<input name="kwh" inputmode="decimal" value="${s.kwh_jahr || ""}"></label>
        <div class="ergebnis"></div></form>`;
    const rech = s.abrechnungen || [];
    if (rech.length) teil += `<h3>Abrechnungen</h3>${this._tabelle(["Zeitraum", "Lieferant", "kWh", "Betrag", "ct/kWh", "Ergebnis", "Dokument"], rech.slice().reverse().map((r) => [`${datum(r.von)} – ${datum(r.bis)}${r.schluss ? " (Schluss)" : ""}${r.korrigiert ? " <small>(korrigierte Fassung)</small>" : ""}`, esc(r.lieferant || ""), fmtZahl(r.kwh || 0, 0), eur(r.brutto), r.ct_effektiv ? fmtZahl(r.ct_effektiv, 2) : "–", r.ergebnis ? (r.ergebnis < 0 ? `<span class="runter">${eur(-r.ergebnis)} Guthaben</span>` : `<span class="rauf">${eur(r.ergebnis)}</span>`) : "–", (r.dokumente || []).map((x) => (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">öffnen</a>` : esc(x.quelle || ""))).join(" ")]))}`;
    const ko = s.konto;
    if (ko && (ko.anbieter || []).length) {
      teil += `<h3>Laut Konto (Finanzguru-Export)</h3>${this._tabelle(["Anbieter", "Zeitraum", "Abschlag", "Abschläge"], ko.anbieter.slice().reverse().map((a) => [`${esc(a.name)}${a.name === ko.aktuell ? ' <span class="chip">aktuell</span>' : ""}`, `${datum(a.von)} – ${datum(a.bis)}`, a.abschlag ? eur(a.abschlag) : "–", String(a.abschlaege || 0)]))}
        ${Object.keys(ko.gezahlt || {}).length ? `<div class="klein">Gezahlt je Kalenderjahr: ${Object.entries(ko.gezahlt).map(([j, v]) => `${j}: ${eur0(v)}`).join(" · ")}</div>` : ""}
        ${(ko.abrechnungen || []).length ? this._tabelle(["Datum", "Anbieter", "Abrechnung", "Text"], ko.abrechnungen.slice().reverse().map((a) => [datum(a.datum), esc(a.anbieter), a.betrag < 0 ? `<span class="runter">${eur(-a.betrag)} Guthaben</span>` : `<span class="rauf">${eur(a.betrag)} Nachzahlung</span>`, esc(a.text || "")])) : ""}`;
    }
    const zs = (s.zaehler || []).slice(-14).reverse();
    teil += `<h3>Zählerstände</h3>${zs.length ? this._tabelle(["Datum", "Stand", "Zähler", "Quelle"], zs.map((z) => [datum(z.datum), `${fmtZahl(z.stand, 0)} kWh`, esc(z.nummer || z.zaehler || ""), `${esc({ paperless: "Paperless", drive: "Synology Drive", mail: "Mail", hand: "von Hand", home_assistant: z.fortgeschrieben ? `Home Assistant (seit ${datum(z.seit)} fortgeschrieben)` : "Home Assistant" }[z.quelle] || z.quelle || "")}${z.ersetzt ? ` <small>(ersetzt ${fmtZahl(z.ersetzt, 0)} aus einer älteren Fassung)</small>` : ""}${z.quelle === "hand" && z.id ? ` <a data-aktion="loeschen" data-dienst="zaehlerstand_eintragen" data-id="${esc(z.id)}">löschen</a>` : ""}`])) : ""}
      <details class="neu"><summary>Zählerstand eintragen</summary><form class="formular reihe" data-form="zaehler"><input type="hidden" name="sparte" value="strom">
        <label>Datum<input type="date" name="datum" value="${new Date().toISOString().slice(0, 10)}"></label><label>Stand (kWh)<input name="stand" inputmode="decimal"></label><label>Zählernummer<input name="zaehler"></label>
        <div class="knoepfe"><button class="knopf" type="submit">Speichern</button></div></form></details>
      <details class="neu"><summary>Tarif von Hand eintragen oder korrigieren</summary><form class="formular" data-form="tarif"><input type="hidden" name="sparte" value="strom">
        <label>Lieferant<input name="lieferant"></label><label>Tarif<input name="tarif"></label><label>Beginn<input type="date" name="beginn"></label><label>Ende<input type="date" name="ende"></label>
        <label>Arbeitspreis (ct/kWh brutto)<input name="ap_ct_brutto" inputmode="decimal"></label><label>Grundpreis (€/Monat)<input name="gp_monat_brutto" inputmode="decimal"></label>
        <label>Bonus (€)<input name="bonus_eur" inputmode="decimal"></label><label>Bonus am<input type="date" name="bonus_datum"></label><label>Preisgarantie bis<input type="date" name="preisgarantie_bis"></label>
        <label>Mindestlaufzeit (Monate)<input name="laufzeit_monate" inputmode="numeric"></label><label>Kündigungsfrist (Monate)<input name="kuendigungsfrist_monate" inputmode="numeric"></label><label>Abschlag (€)<input name="abschlag_eur" inputmode="decimal"></label>
        <div class="knoepfe"><button class="knopf" type="submit">Speichern</button></div></form></details>
      <h3>Gut zu wissen</h3><ul class="tipps">${(d.texte?.strom || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      ${this._quellen(["enwg_40c", "enwg_41", "bgb_309", "stromsteuer_2027", "enwg_14a"].map((q) => d.quellen?.[q]).filter(Boolean))}`;
    return teil;
  }

  // ------------------------------------------------------------------ Tab: Heizung & PV

  _tab_energie() {
    const d = this._d; const e = d.energie || {}; const l = e.letzte12 || {}; const wp = e.waermepumpe; const ein = e.einspeisung || {};
    const kacheln = [
      l.pv ? this._kachel("PV-Erzeugung (12 Mon.)", kwh(l.pv), `davon selbst genutzt ${proz(l.eigenquote)}`, "mdi:solar-power-variant") : "",
      l.autarkie !== undefined && l.autarkie !== null ? this._kachel("Autarkie", proz(l.autarkie), `Netzbezug ${kwh(l.bezug)}`, "mdi:home-lightning-bolt") : "",
      l.einspeisung ? this._kachel("Einspeisung (12 Mon.)", kwh(l.einspeisung), l.erloes ? `≈ ${eur0(l.erloes)} Vergütung` : "", "mdi:transmission-tower-export") : "",
      l.ersparnis_eigen ? this._kachel("Ersparnis Eigenverbrauch", eur0(l.ersparnis_eigen), "12 Monate, zum jeweiligen Strompreis", "mdi:piggy-bank") : "",
      wp ? this._kachel("Wärmepumpe JAZ", fmtZahl(wp.jaz_12m || 0, 2), `${kwh(wp.strom_12m)} Strom → ${kwh(wp.waerme_12m)} Wärme${wp.monate && wp.monate < 12 ? ` (${wp.monate} von 12 Monaten)` : ""}`, "mdi:heat-pump") : "",
      wp?.kosten_12m ? this._kachel("Heizstrom (12 Mon.)", eur0(wp.kosten_12m), wp.ersparnis_12m ? `≈ ${eur0(wp.ersparnis_12m)} weniger als mit Gas` : "", "mdi:radiator") : "",
      e.wallbox ? this._kachel("Wallbox (12 Mon.)", kwh(e.wallbox.kwh_12m), [e.wallbox.kosten_12m ? `≈ ${eur0(e.wallbox.kosten_12m)}` : "", e.wallbox.km_12m ? `≈ ${fmtZahl(e.wallbox.km_12m, 0)} km (18 kWh/100 km)` : ""].filter(Boolean).join(" · "), "mdi:ev-station") : "",
    ].join("");
    let teil = kacheln ? `<section class="kacheln">${kacheln}</section>` : `<div class="leer klein">Keine verwertbaren Statistiken aus dem Energie-Dashboard gefunden.</div>`;
    const weg = e.verworfen?.monate || [];
    if (weg.length || e.verworfen?.stunden || (l.monate_gueltig && Object.values(l.monate_gueltig).some((n) => n && n < 12))) {
      const gruppen = {};
      weg.forEach((x) => { (gruppen[`${x.name} (${x.grund})`] = gruppen[`${x.name} (${x.grund})`] || []).push(monat(x.monat)); });
      teil += `<div class="hinweis"><b>Langzeitstatistik mit Lücken:</b> ${Object.entries(gruppen).map(([k, ms]) => `${esc(k)}: ${ms.slice(-8).join(", ")}${ms.length > 8 ? ` (+${ms.length - 8})` : ""}`).join(" · ") || "einzelne Monate unvollständig"}.
        ${e.verworfen?.stunden ? ` ${e.verworfen.stunden} Stundenwerte mit unmöglichen Sprüngen ausgelassen.` : ""} Diese Monate fehlen in den Diagrammen; Kennzahlen für 12 Monate erscheinen erst, wenn mindestens 10 Monate stimmig sind. Ursache sind meist Zähler, die kurz 0 melden; einzelne Ausreißer lassen sich unter Werkzeuge → Statistik korrigieren.</div>`;
    }
    teil += this._hinweise("energie");
    const ms = (e.monate || []).slice(-24);
    if (ms.some((m) => m.pv || m.bezug)) {
      teil += `<h3>Woher kommt der Strom?</h3>${this._saeulen({ labels: ms.map((m) => monat(m.monat)), kurz: (x) => fmtZahl(x, 0), lang: (x) => kwh(x), reihen: [
        { name: "Netzbezug", farbe: this._f("strom"), werte: ms.map((m) => m.bezug || 0) },
        { name: "PV selbst genutzt", farbe: this._f("pv"), werte: ms.map((m) => m.eigen || 0) },
      ], tipZusatz: (i) => `${ms[i].einspeisung ? `<br>Einspeisung ${kwh(ms[i].einspeisung)}` : ""}${ms[i].autarkie !== undefined ? `<br>Autarkie ${proz(ms[i].autarkie)}` : ""}` })}${this._legende([["Netzbezug", this._f("strom")], ["PV selbst genutzt", this._f("pv")]])}`;
    }
    if (ms.some((m) => m.wp_strom)) {
      teil += `<h3>Wärmepumpe je Monat</h3>${this._saeulen({ labels: ms.map((m) => monat(m.monat)), gruppiert: true, kurz: (x) => fmtZahl(x, 0), lang: (x) => kwh(x), reihen: [
        { name: "Strom", farbe: this._f("wp"), werte: ms.map((m) => m.wp_strom || 0) },
        { name: "Wärme", farbe: this._f("gas"), werte: ms.map((m) => m.wp_waerme || 0), hell: true },
      ], tipZusatz: (i) => (ms[i].jaz ? `<br>Arbeitszahl ${fmtZahl(ms[i].jaz, 2)}` : "") })}${this._legende([["Strom", this._f("wp")], ["erzeugte Wärme", this._f("gas"), true]])}`;
    }
    const per = e.heizperioden || [];
    if (per.length) {
      const gruppen = new Map();
      per.forEach((p) => {
        const g = gruppen.get(p.periode) || { periode: p.periode, gas: 0, wp: 0, gleich: 0, teile: [] };
        if (p.art === "gas") g.gas += p.kosten || 0; else { g.wp += p.kosten || 0; g.gleich += p.gas_gleichwertig_kosten || 0; }
        g.teile.push(p);
        gruppen.set(p.periode, g);
      });
      const gs = [...gruppen.values()].sort((a, b) => a.periode.localeCompare(b.periode));
      const teilText = (p) => (p.art === "gas"
        ? `<br>Gas ${datum(p.von)} – ${datum(p.bis)}: ${kwh(p.kwh)}, ${eur0(p.kosten)}`
        : `<br>Wärmepumpe ${p.monate} Monate: ${kwh(p.kwh_strom)} Strom → ${kwh(p.kwh_waerme)} Wärme, JAZ ${fmtZahl(p.jaz || 0, 2)}${p.laufend ? " (laufend)" : ""}`);
      teil += `<h3>Heizkosten: Gas gegen Wärmepumpe</h3>${this._saeulen({ labels: gs.map((g) => g.periode), gruppiert: true, reihen: [
        { name: "Gas", farbe: this._f("gas"), werte: gs.map((g) => g.gas) },
        { name: "Wärmepumpe (Strom)", farbe: this._f("wp"), werte: gs.map((g) => g.wp) },
        { name: "So viel hätte Gas gekostet", farbe: this._f("gas"), hell: true, werte: gs.map((g) => g.gleich) },
      ], tipZusatz: (i) => gs[i].teile.map(teilText).join("") })}
        ${this._legende([["Gas", this._f("gas")], ["Wärmepumpe (Strom)", this._f("wp")], ["Gas für dieselbe Wärme", this._f("gas"), true]])}
        <div class="klein">Wärmepumpe je Heizperiode Oktober bis September, Gas je Abrechnungsjahr. Gas zum letzten bezahlten Preis (${ct(e.gas?.preis_ct)}/kWh inkl. Grundpreis), Wirkungsgrad 92 %. ${esc(wp?.hinweis || "")}</div>`;
    }
    const ej = ein.jahre || [];
    if (ej.length) {
      teil += `<h3>Einspeisung</h3>${this._tabelle(["Jahr", "kWh", "Vergütung", "Grundlage"], ej.map((j) => [String(j.jahr), fmtZahl(j.kwh, 0), eur(j.betrag), esc({ abrechnung: "Abrechnung", geschaetzt: "geschätzt", laufend: "laufendes Jahr" }[j.quelle] || j.quelle)]), true)}
        <div class="klein">${ein.kwp ? `${fmtZahl(ein.kwp, 2)} kWp · ` : ""}${ein.inbetriebnahme ? `in Betrieb seit ${datum(ein.inbetriebnahme)} · ` : ""}Ø ${ct(ein.ct_mittel)}/kWh netto${ein.eeg_ende ? ` · EEG-Vergütung bis ${datum(ein.eeg_ende)}` : ""}${ein.abschlag ? ` · monatlicher Abschlag ${eur(Math.abs(ein.abschlag))}` : ""}${ein.ust === 0 ? " · ohne Umsatzsteuer (Kleinunternehmer)" : ""}</div>`;
    }
    const ek = ein.konto;
    if (ek && Object.keys(ek.erhalten || {}).length) teil += `<div class="klein">Gutschriften laut Konto (Finanzguru-Export): ${Object.entries(ek.erhalten).map(([j, v]) => `${j}: ${eur(v)}`).join(" · ")}${ek.abschlag ? ` · aktueller Abschlag ${eur(ek.abschlag)} seit ${datum(ek.abschlag_seit)}` : ""}</div>`;
    if (e.kfw) teil += `<div class="hinweis"><b>Förderung:</b> ${esc(e.kfw.programm || "KfW")} – bis ${eur0(e.kfw.zuschuss_max)}; Rechnungen spätestens bis ${datum(e.kfw.frist_rechnungen)} einreichen. ${this._doks([e.kfw.dokument].filter(Boolean)).replace('<div class="quellen">', "").replace("</div>", "")}</div>`;
    if (e.paragraph14a) teil += `<div class="hinweis"><b>§ 14a EnWG:</b> Wärmepumpe als steuerbare Verbrauchseinrichtung (Modul 1) angemeldet – der Netzbetreiber darf die Leistung in Engpässen kurz begrenzen, dafür sinkt das Netzentgelt pauschal.</div>`;
    return teil;
  }

  // ------------------------------------------------------------------ Tab: Wasser

  _tab_wasser() {
    const d = this._d; const w = d.wasser || {}; const p = w.prognose || {}; const t = w.tarif || {}; const ab = w.abschlag;
    const kacheln = [
      this._kachel("Kosten im Jahr", eur0(p.kosten_jahr), `${eur(p.monat)}/Monat`, "mdi:cash"),
      this._kachel("Verbrauch", m3(p.m3_jahr), p.quelle === "zaehler" ? "letzte 365 Tage" : "Ø der letzten Abrechnungen", "mdi:water"),
      p.liter_person_tag ? this._kachel("Je Person und Tag", `${fmtZahl(p.liter_person_tag, 0)} l`, `Richtwert ${w.richtwert_liter} l · ${w.personen} Personen`, "mdi:account-group") : "",
      this._kachel("Preis je m³", eur(t.m3_alles), `${eur(t.wasser_m3)} Trinkwasser + ${eur(t.schmutz_m3)} Abwasser`, "mdi:water-pump"),
      ab ? this._kachel("Abschlag", `${eur0(ab.abschlag)}/Monat`, `${{ passt: "passt", zu_hoch: "etwas hoch", zu_niedrig: "zu niedrig" }[ab.bewertung]} (Soll ${eur0(ab.soll_jahr / 12)})`, "mdi:calendar-month") : "",
    ].join("");
    let teil = `<section class="kacheln">${kacheln}</section>`;
    const teile = p.teile || {};
    if (Object.keys(teile).length) {
      teil += `<h3>Wofür die Wasserrechnung bezahlt wird</h3>${this._balkenH([
        { name: "Trinkwasser", wert: teile.trinkwasser, farbe: this._f("wasser") }, { name: "Schmutzwasser", wert: teile.schmutzwasser, farbe: this._f("gas") },
        { name: "Grundgebühr Zähler", wert: teile.grundgebuehr, farbe: this._f("steuer") }, { name: "Niederschlagswasser", wert: teile.niederschlag, farbe: this._f("strom") },
      ].filter((x) => x.wert))}<div class="klein">Niederschlagswasser: ${t.versiegelt_m2 ? `${fmtZahl(t.versiegelt_m2, 0)} m² versiegelte Fläche × ${eur(t.niederschlag_m2_jahr)}` : "Fläche unbekannt"}. Gebühren ${t.quelle === "rechnung" ? "aus der letzten Abrechnung" : `laut Satzung ab ${datum(t.ab)}`}.</div>`;
    }
    teil += this._hinweise("wasser");
    const js = w.jahre || [];
    if (js.length) {
      teil += `<h3>Verbrauch je Jahr</h3>${this._saeulen({ labels: js.map((j) => String(j.jahr)), kurz: (x) => fmtZahl(x, 0), lang: (x) => m3(x), reihen: [{ name: "Wasser", farbe: this._f("wasser"), werte: js.map((j) => j.m3) }], tipZusatz: (i) => `${js[i].liter_person_tag ? `<br>${js[i].liter_person_tag} l je Person und Tag` : ""}${js[i].gesamt ? `<br>${eur0(js[i].gesamt)} gesamt` : ""}` })}
        ${(w.luecken || []).length ? `<div class="klein">Ohne Abrechnung: ${w.luecken.join(", ")}.</div>` : ""}`;
    }
    const wk = w.konto;
    if (wk && ((wk.jahre || []).length || wk.abschlag)) {
      teil += `<h3>Kosten laut Konto (Finanzguru-Export)</h3>${(wk.jahre || []).length ? this._tabelle(["Jahr", "Abschläge", "Abrechnung", "Kosten"], wk.jahre.slice().reverse().map((j) => [String(j.jahr), eur(j.abschlaege), j.abrechnung < 0 ? `<span class="runter">${eur(-j.abrechnung)} Guthaben</span>` : `<span class="rauf">${eur(j.abrechnung)} Nachzahlung</span>`, eur0(j.kosten)])) : ""}
        <div class="klein">${wk.abschlag ? `Aktueller Abschlag ${eur(wk.abschlag)} im Monat seit ${datum(wk.abschlag_seit)}${wk.aktuell ? ` (${esc(wk.aktuell)})` : ""}. ` : ""}Kosten = Abschläge des Jahres plus Nachzahlung bzw. minus Guthaben aus der Abrechnung Anfang des Folgejahres. Die Kubikmeter stehen nur in der Rechnung.</div>`;
    }
    teil += `<h3>Garten- und Poolwasser absetzen</h3><p class="klein">Wasser, das nicht in den Kanal fließt, kostet über einen geeichten Zwischenzähler keine Schmutzwassergebühr (${eur(t.schmutz_m3)}/m³).</p>
      <form class="formular" data-rechner="garten"><label>Garten + Pool (m³/Jahr)<input name="m3" inputmode="decimal" value="${w.absetzung?.m3 || 30}"></label><label>Zähler + Einbau (€)<input name="kosten" inputmode="decimal" value="150"></label><div class="ergebnis"></div></form>`;
    const rech = w.abrechnungen || [];
    if (rech.length) teil += `<h3>Abrechnungen</h3>${this._tabelle(["Zeitraum", "m³", "Trinkwasser", "Schmutzwasser", "Niederschlag", "Gesamt", "Abschlag neu"], rech.slice().reverse().map((r) => [`${datum(r.von)} – ${datum(r.bis)}${r.quelle === "hand" ? ` (von Hand <a data-aktion="loeschen" data-dienst="abrechnung_eintragen" data-id="${esc(r.id)}">löschen</a>)` : ""}`, fmtZahl(r.m3 || 0, 0), eur(r.wasser_brutto), eur(r.schmutzwasser), eur(r.niederschlag), eur(r.gesamt), eur(r.abschlag_neu)]), true)}`;
    teil += `<details class="neu"><summary>Fehlende Abrechnung nachtragen</summary><form class="formular" data-form="abrechnung"><input type="hidden" name="sparte" value="wasser">
        <label>Von<input type="date" name="von"></label><label>Bis<input type="date" name="bis"></label><label>Verbrauch (m³)<input name="menge" inputmode="decimal"></label><label>Gesamtbetrag (€)<input name="kosten" inputmode="decimal"></label><label>Neuer Abschlag (€)<input name="abschlag_neu" inputmode="decimal"></label>
        <div class="knoepfe"><button class="knopf" type="submit">Speichern</button></div></form></details>
      <details class="neu"><summary>Wasserzähler ablesen</summary><form class="formular reihe" data-form="zaehler"><input type="hidden" name="sparte" value="wasser">
        <label>Datum<input type="date" name="datum" value="${new Date().toISOString().slice(0, 10)}"></label><label>Stand (m³)<input name="stand" inputmode="decimal"></label>
        <div class="knoepfe"><button class="knopf" type="submit">Speichern</button></div></form><div class="klein">Mit zwei Ablesungen im Abstand von ein paar Monaten rechnet die Integration den Jahresverbrauch aktuell hoch.</div></details>`;
    return teil;
  }

  // ------------------------------------------------------------------ Tabs: Zähler 1.8.0, 2.8.0 und Wasser (ab 1.21.0)

  _tab_z180() { return this._zaehlerTab("bezug"); }
  _tab_z280() { return this._zaehlerTab("einspeisung"); }
  _tab_zwasser() { return this._zaehlerTab("wasser"); }

  // Säulen (Rückblick und Prognose) mit Spanne; punkte: [{label, ist, soll, unten, oben, tip}]
  _saeulenSpanne(punkte, farbe, mittel = null, hoehe = 230) {
    const W = this._w; const links = 48; const rechts = 8; const oben = 16; const unten = 26; const ih = hoehe - oben - unten; const iw = W - links - rechts;
    const ax = this._achse(Math.max(...punkte.map((p) => Math.max((p.ist || 0) + (p.soll || 0), p.oben || 0)), mittel || 0, 0.1));
    const y = (v) => oben + ih - (v / ax.max) * ih; const band = iw / punkte.length; const bw = Math.min(26, band * 0.62);
    const schritt = Math.max(1, Math.ceil(38 / band));
    let s = `<svg class="diagramm" width="${W}" height="${hoehe}" viewBox="0 0 ${W} ${hoehe}" role="img">`;
    for (const t of ax.schritte) s += `<line x1="${links}" x2="${W - rechts}" y1="${y(t)}" y2="${y(t)}" class="gitter"/><text x="${links - 6}" y="${y(t) + 4}" class="achse" text-anchor="end">${fmtZahl(t, ax.max < 5 ? 1 : 0)}</text>`;
    punkte.forEach((p, i) => {
      const m = links + band * (i + 0.5); const x = m - bw / 2; const a = p.ist || 0; const b = p.soll || 0;
      if (a) s += `<rect x="${x}" y="${y(a)}" width="${bw}" height="${y(0) - y(a)}" rx="2" fill="${farbe}"/>`;
      if (b) s += `<rect x="${x}" y="${y(a + b)}" width="${bw}" height="${Math.max(0, y(a) - y(a + b))}" rx="2" fill="${farbe}" fill-opacity="0.38"/>`;
      if (!leer(p.oben) && p.oben > p.unten) s += `<path d="M${m},${y(p.oben)} V${y(p.unten)} M${m - 3},${y(p.oben)} h6 M${m - 3},${y(p.unten)} h6" fill="none" class="spanne"/>`;
      if (i % schritt === 0) s += `<text x="${m}" y="${hoehe - 8}" class="achse" text-anchor="middle">${esc(p.label)}</text>`;
      s += `<rect x="${links + band * i}" y="${oben}" width="${band}" height="${ih}" fill="transparent" data-tip="${esc(p.tip)}"/>`;
    });
    if (mittel) s += `<line x1="${links}" x2="${W - rechts}" y1="${y(mittel)}" y2="${y(mittel)}" class="referenz" style="stroke:var(--ink2)"/>`;
    return `${s}<line x1="${links}" x2="${W - rechts}" y1="${y(0)}" y2="${y(0)}" class="basis"/></svg>`;
  }

  // Zählerstand: Verlauf der letzten 12 Monate, gestrichelt die Prognose mit Spanne
  _standVorschau(z, farbe, einheit) {
    const p = z.prognose; const W = this._w; const H = 260; const links = 54; const rechts = 12; const oben = 14; const unten = 26; const ih = H - oben - unten; const iw = W - links - rechts;
    const t = (iso) => new Date(iso).getTime(); const heute = t(z.stand_datum);
    const vor = (z.verlauf || []).filter(([x]) => heute - t(x) <= 366 * 864e5);
    const ende = (m) => { const [j, mm] = m.split("-").map(Number); return new Date(Date.UTC(j, mm, 0)).toISOString().slice(0, 10); };
    const nach = p.monate.slice(0, 13).map((m) => ({ d: ende(m.monat), ...m }));
    if (!nach.length) return "";
    const start = { d: z.stand_datum, stand: z.stand, stand_unten: z.stand, stand_oben: z.stand };
    const t0 = vor.length ? t(vor[0][0]) : heute; const t1 = t(nach[nach.length - 1].d);
    const lo = vor.length ? vor[0][1] : z.stand; const ax = this._achse(nach[nach.length - 1].stand_oben, lo);
    const x = (ms) => links + ((ms - t0) / Math.max(1, t1 - t0)) * iw; const y = (v) => oben + ih - ((v - ax.min) / Math.max(1e-9, ax.max - ax.min)) * ih;
    const linie = (ps) => ps.map(([a, b], i) => `${i ? "L" : "M"}${x(t(a)).toFixed(1)},${y(b).toFixed(1)}`).join(" ");
    let s = `<svg class="diagramm" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`;
    for (const st of ax.schritte) s += `<line x1="${links}" x2="${W - rechts}" y1="${y(st)}" y2="${y(st)}" class="gitter"/><text x="${links - 6}" y="${y(st) + 4}" class="achse" text-anchor="end">${fmtZahl(st, 0)}</text>`;
    const d0 = new Date(t0); const alle = Math.max(1, Math.ceil(52 / (iw / 24)));
    for (let i = 1; i <= 26; i += 1) {
      const ms = Date.UTC(d0.getUTCFullYear(), d0.getUTCMonth() + i, 1); if (ms > t1) break;
      if (i % alle === 0) s += `<text x="${x(ms)}" y="${H - 8}" class="achse" text-anchor="middle">${monat(new Date(ms).toISOString().slice(0, 7))}</text>`;
    }
    const ps = [start, ...nach];
    s += `<path d="${linie(ps.map((q) => [q.d, q.stand_oben]))} ${linie(ps.slice().reverse().map((q) => [q.d, q.stand_unten])).replace("M", "L")} Z" fill="${farbe}" fill-opacity="0.16"/>`;
    if (vor.length > 1) s += `<path d="${linie(vor)}" fill="none" stroke="${farbe}" stroke-width="2.2" stroke-linejoin="round"/>`;
    s += `<path d="${linie(ps.map((q) => [q.d, q.stand]))}" class="referenz" style="stroke:${farbe}"/>`;
    s += `<line x1="${x(heute)}" x2="${x(heute)}" y1="${oben}" y2="${oben + ih}" class="heute"/><circle cx="${x(heute)}" cy="${y(z.stand)}" r="4.5" fill="${farbe}" class="ring"/>`;
    const punkte = [...vor.map(([a, b]) => [a, `<b>${datum(a)}</b><br>Stand ${fmtZahl(b, 0)} ${einheit}`]), ...nach.map((q) => [q.d, `<b>Prognose ${datum(q.d)}</b><br>Stand ≈ ${fmtZahl(q.stand, 0)} ${einheit}<br>Spanne ${fmtZahl(q.stand_unten, 0)} – ${fmtZahl(q.stand_oben, 0)}`])];
    punkte.forEach(([a, tip], i) => {
      const l = i ? (x(t(punkte[i - 1][0])) + x(t(a))) / 2 : links; const r = i < punkte.length - 1 ? (x(t(punkte[i + 1][0])) + x(t(a))) / 2 : W - rechts;
      s += `<rect x="${l}" y="${oben}" width="${Math.max(1, r - l)}" height="${ih}" fill="transparent" data-tip="${esc(tip)}"/>`;
    });
    return `${s}</svg>`;
  }

  // Ein Kästchen je Tag, eine Spalte je Woche (letzte 53 Wochen)
  _tageskarte(z, farbe, zahl) {
    const { start, werte, art } = z.tage; const n = Math.min(werte.length, 371); const ab = werte.length - n;
    const t0 = new Date(`${start}T00:00:00Z`).getTime() + ab * 864e5; const versatz = (new Date(t0).getUTCDay() + 6) % 7;
    const spalten = Math.ceil((n + versatz) / 7); const W = this._w; const links = 22; const g = Math.min(17, (W - links) / spalten); const oben = 14; const H = oben + g * 7 + 4;
    const max = [...werte.slice(ab)].filter((v) => !leer(v)).sort((a, b) => a - b); const spitze = max[Math.floor(max.length * 0.98)] || 1;
    let s = `<svg class="diagramm" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img">`;
    ["Mo", "", "Mi", "", "Fr", "", "So"].forEach((w, i) => { if (w) s += `<text x="0" y="${oben + g * i + g * 0.8}" class="achse" style="font-size:9px">${w}</text>`; });
    let mAlt = -1; let xAlt = -99;
    for (let i = 0; i < n; i += 1) {
      const dt = new Date(t0 + i * 864e5); const sp = Math.floor((i + versatz) / 7); const ze = (i + versatz) % 7; const v = werte[ab + i]; const x = links + sp * g;
      if (dt.getUTCMonth() !== mAlt && dt.getUTCDate() <= 7) { mAlt = dt.getUTCMonth(); if (x - xAlt > 24) { s += `<text x="${x}" y="9" class="achse" style="font-size:9px">${MONATE[mAlt]}</text>`; xAlt = x; } }
      const d = leer(v) ? 0 : 0.08 + 0.92 * Math.sqrt(Math.min(1, Math.max(0, v) / spitze));
      s += `<rect x="${x}" y="${oben + ze * g}" width="${g - 1}" height="${g - 1}" rx="${g > 9 ? 2 : 1}" fill="${leer(v) ? "var(--gitter)" : farbe}" fill-opacity="${leer(v) ? 0.5 : d.toFixed(2)}" data-tip="${esc(`<b>${TAGE[ze]}, ${datum(dt.toISOString())}</b><br>${leer(v) ? "keine Daten" : `${zahl(v)} – ${HERKUNFT_TEXT[art[ab + i]] || ""}`}`)}"/>`;
    }
    return `${s}</svg>`;
  }

  _zaehlerTab(name) {
    const D = this._d; const z = (D.zaehler || {})[name]; const Z = ZAEHLER[name];
    const eintragen = `<details class="neu"><summary>Zählerstand eintragen</summary><form class="formular reihe" data-form="zaehler"><input type="hidden" name="sparte" value="${Z.sparte}">
      <label>Datum<input type="date" name="datum" value="${new Date().toISOString().slice(0, 10)}"></label><label>Stand (${Z.einheit})<input name="stand" inputmode="decimal"></label><label>Zählernummer (bei altem oder neuem Zähler)<input name="zaehler"></label><label>Notiz<input name="notiz"></label>
      <div class="knoepfe"><button class="knopf" type="submit">Speichern</button></div></form></details>`;
    if (!z || !(z.ablesungen || []).length) return `<div class="leer klein">Noch keine Zählerstände gefunden. Trag unten den ersten ein – mit dem zweiten beginnt die Auswertung.</div>${eintragen}`;
    const wasser = name === "wasser"; const farbe = this._f(Z.farbe); const e = Z.einheit; const p = z.prognose; const n0 = 0; const n1 = wasser ? 2 : 1;
    const q = (x) => (leer(x) ? "–" : `${fmtZahl(x, n0)} ${e}`); const tg = (x) => (leer(x) ? "–" : `${fmtZahl(x, n1)} ${e}`);
    const geld = (x) => (leer(x) ? "" : `≈ ${eur0(x)}`); const wort = Z.menge; const plus = name === "einspeisung";
    const wechsel = (a, b) => { if (leer(a) || leer(b) || !b) return ""; const f = (a - b) / b; if (Math.abs(f) < 0.005) return "wie im Vorjahr"; return `<span class="${(f > 0) === plus ? "runter" : "rauf"}">${f > 0 ? "+" : "−"}${fmtZahl(Math.abs(f) * 100, 0)} %</span> zum Vorjahr`; };
    const echt = /[mr]/.test(z.tage?.art || ""); const zt = z.zeitraeume || {}; const jahr = (z.jahre || []).find((j) => j.laufend); const s = z.saison || {};
    const herkunft = (h) => Object.entries(h || {}).sort((a, b) => b[1] - a[1]).map(([k, v]) => `${v >= 0.995 ? "" : `${fmtZahl(v * 100, 0)} % `}${HERKUNFT_TEXT[k]}`).join(", ");
    const STAND = { sensor: "live vom Zähler", fortgeschrieben: "seit der letzten Ablesung fortgeschrieben", ablesung: "abgelesen", geschaetzt: "seit der letzten Ablesung nach Jahreszeit geschätzt" };
    let t = `<section class="kacheln">${[
      this._kachel(`Stand ${Z.kurz}`, q(z.stand), `${datum(z.stand_datum)} · ${STAND[z.stand_art] || ""}`, Z.icon),
      jahr ? this._kachel(`${wort} ${jahr.jahr} bisher`, q(jahr.menge), [geld(jahr.kosten), `Ø ${tg(jahr.pro_tag)} am Tag`].filter(Boolean).join(" · "), "mdi:calendar-today") : "",
      zt["30"] ? this._kachel("Letzte 30 Tage", q(zt["30"].menge), echt ? wechsel(zt["30"].menge, zt["30"].vorjahr) : "nach Jahreszeit geschätzt", "mdi:calendar-month") : "",
      zt["365"] ? this._kachel("Letzte 365 Tage", q(zt["365"].menge), echt ? wechsel(zt["365"].menge, zt["365"].vorjahr) : "aus den Ablesungen gerechnet", "mdi:calendar-sync") : "",
      p ? this._kachel("Nächste 12 Monate", q(p.zwoelf.menge), `${q(p.zwoelf.unten)} bis ${q(p.zwoelf.oben)}${p.zwoelf.kosten ? ` · ${geld(p.zwoelf.kosten)}` : ""}`, "mdi:crystal-ball") : "",
      p ? this._kachel(`Stand am 31.12.${p.jahr.jahr}`, q(p.jahr.stand), `${wort} im Jahr dann ${q(p.jahr.menge)}`, "mdi:flag-checkered") : "",
    ].join("")}</section>`;
    // Was noch fehlt oder nicht passt
    const w = z.wechsel;
    if (w) t += `<div class="hinweis"><b>Zählerwechsel ohne Einbaudatum:</b> Der alte Zähler stand am ${datum(w.alt_datum)} bei ${q(w.alt_stand)}, der neue am ${datum(w.neu_datum)} bei ${q(w.neu_stand)}. Gerechnet ist, dass der neue bei 0 begann und etwa am ${datum(w.einbau)} eingebaut wurde. Genau wird es, wenn du unten den Endstand des alten Zählers (mit seiner Nummer) und den Stand 0 des neuen am Einbautag einträgst.</div>`;
    const auff = z.ablesungen.filter((a) => a.auffaellig && !leer(a.eher) && Math.abs(a.eher - a.stand) > Math.max(20, 0.02 * a.stand));
    if (auff.length) t += `<div class="hinweis"><b>Stände, die nicht zum Verlauf passen:</b> ${auff.map((a) => `${datum(a.datum)} – ${fmtZahl(a.stand, 0)}, nach dem Verlauf eher ${fmtZahl(a.eher, 0)}`).join(" · ")}. Vermutlich hat der Versorger geschätzt. Die Summe über mehrere Rechnungen stimmt trotzdem, nur die Aufteilung auf die Zeiträume davor und danach nicht. In den Auswertungen hier zählen sie nicht.</div>`;
    // Prognose
    if (p) {
      const rb = p.rueckblick; const ein = p.einfach || {};
      t += `<h3>Vorschau: Zählerstand</h3>${this._standVorschau(z, farbe, e)}${this._legende([["bisher", farbe], ["Prognose (gestrichelt) mit Spanne", farbe, true]])}`;
      const monate = (z.monate || []).filter((m) => !m.laufend).slice(-12).map((m) => ({ label: monat(m.monat), ist: m.menge, tip: `<b>${monat(m.monat)}</b><br>${wort}: ${tg(m.menge)}<br>${herkunft(m.herkunft)}${m.kosten ? `<br>${geld(m.kosten)}` : ""}` }));
      const lauf = (z.monate || []).find((m) => m.laufend);
      p.monate.slice(0, lauf ? 13 : 12).forEach((m) => {
        const ist = lauf && lauf.monat === m.monat ? lauf.menge : 0;
        monate.push({ label: monat(m.monat), ist, soll: m.menge, unten: ist + m.unten, oben: ist + m.oben, tip: `<b>${monat(m.monat)}</b><br>${ist ? `bisher ${tg(ist)}<br>noch ≈ ${tg(m.menge)}` : `Prognose ≈ ${q(m.menge)}`}<br>Spanne ${q(ist + m.unten)} – ${q(ist + m.oben)}${m.kosten ? `<br>${geld(m.kosten)}` : ""}` });
      });
      t += `<h3>${wort} je Monat: Rückblick und Prognose</h3>${this._saeulenSpanne(monate, farbe)}${this._legende([["bisher", farbe], ["Prognose, Strich = Spanne", farbe, true]])}`;
      const vgl = [{ name: "mittlere Monate", wert: p.zwoelf.menge, farbe }];
      if (!leer(ein.winter)) vgl.push({ name: "nur Winter", wert: ein.winter, farbe: STATUS_FARBE.info });
      if (!leer(ein.sommer)) vgl.push({ name: "nur Sommer", wert: ein.sommer, farbe: STATUS_FARBE.info });
      if (!leer(ein.aus30)) vgl.push({ name: "letzte 30 Tage", wert: ein.aus30, farbe: STATUS_FARBE.info });
      t += `<div class="zwei"><div class="karte"><h4>Prognose</h4><table class="fakten">
        <tr><th>Ganzes Jahr ${p.jahr.jahr}</th><td><b>${q(p.jahr.menge)}</b>${p.jahr.kosten ? ` · ${geld(p.jahr.kosten)}` : ""}</td></tr>
        <tr><th>Nächste 12 Monate</th><td><b>${q(p.zwoelf.menge)}</b> (${fmtZahl(p.zwoelf.unten, 0)} – ${fmtZahl(p.zwoelf.oben, 0)})${p.zwoelf.kosten ? ` · ${geld(p.zwoelf.kosten)}` : ""}</td></tr>
        <tr><th>Ganzes Jahr ${p.naechstes_jahr.jahr}</th><td><b>${q(p.naechstes_jahr.menge)}</b> (${fmtZahl(p.naechstes_jahr.unten, 0)} – ${fmtZahl(p.naechstes_jahr.oben, 0)})${p.naechstes_jahr.kosten ? ` · ${geld(p.naechstes_jahr.kosten)}` : ""}</td></tr>
        <tr><th>Stand am 31.12.${p.naechstes_jahr.jahr}</th><td>${q(p.naechstes_jahr.stand)}</td></tr>
        ${Math.abs(p.niveau - 1) >= 0.03 ? `<tr><th>Zurzeit</th><td>${fmtZahl(Math.abs(p.niveau - 1) * 100, 0)} % ${p.niveau > 1 ? "über" : "unter"} dem Mittel dieser Jahreszeit</td></tr>` : ""}
        ${rb ? `<tr><th>Probe</th><td>Vor einem Jahr hätte sie ${q(rb.prognose)} gesagt, es wurden ${q(rb.ist)} (${rb.abweichung > 0 ? "+" : "−"}${fmtZahl(Math.abs(rb.abweichung) * 100, 0)} %)</td></tr>` : ""}</table>${this._bereichWg(`zaehler:${name}:prognose`, `${Z.lang}: Prognose`)}</div>
        <div class="karte"><h4>Warum mittlere Werte?</h4>${this._balkenH(vgl, { kurz: (v) => fmtZahl(v, 0), breiteName: 130, halb: true })}<div class="klein">Menge für 12 Monate in ${e}, je nachdem, womit man hochrechnet.</div></div></div>`;
      if ((p.marken || []).length) t += `<div class="klein"><b>Nächste runde Stände:</b> ${p.marken.slice(0, 6).map((m) => `${fmtZahl(m.stand, 0)} etwa am ${datum(m.datum)}`).join(" · ")}</div>`;
      t += this._tabelle(["Monat", "Menge", "von", "bis", "Stand am Ende", "Kosten"], p.monate.map((m) => [monat(m.monat) + (m.tage < 28 ? " (Rest)" : ""), fmtZahl(m.menge, 0), fmtZahl(m.unten, 0), fmtZahl(m.oben, 0), fmtZahl(m.stand, 0), leer(m.kosten) ? "–" : eur0(m.kosten)]));
    }
    // Mittlere Werte
    if (z.mittel) {
      const mj = z.mittel_jahr / 365;
      t += `<h3>Mittlerer Tag je Kalendermonat</h3>${this._saeulenSpanne(z.mittel.map((m) => ({ label: MONATE[m.monat - 1], ist: m.mittel, unten: m.min, oben: m.max, tip: `<b>${MONATE[m.monat - 1]}</b><br>Mittel ${tg(m.mittel)} am Tag<br>${Object.entries(m.jahre).map(([j, v]) => `${j}: ${tg(v)}`).join("<br>") || "nach typischem Jahresverlauf"}` })), farbe, mj)}
        <div class="klein">${echt ? "Neuere Jahre zählen mehr, der Strich reicht vom kleinsten zum größten Jahr." : "Typischer Jahresverlauf mit der Menge aus deinen Ablesungen – echte Monatswerte gibt es erst, wenn du öfter abliest."} Gestrichelt: Ø über das ganze Jahr, ${tg(mj)} am Tag${wasser && D.wasser?.personen ? ` (${fmtZahl(mj * 1000 / D.wasser.personen, 0)} l je Person)` : ""}.</div>`;
      const sz = [["winter", "Winter (Nov–Feb)"], ["uebergang", "Übergang (Mär, Apr, Okt)"], ["sommer", "Sommer (Mai–Sep)"]].filter(([k]) => s[k]);
      t += this._tabelle(["Jahreszeit", "Ø am Tag", "typischer Tag", "kleinster", "größter"], sz.map(([k, x]) => [x, fmtZahl(s[k].mittel, n1), fmtZahl(s[k].median, n1), leer(s[k].min) ? "–" : fmtZahl(s[k].min, n1), leer(s[k].max) ? "–" : fmtZahl(s[k].max, n1)]), true);
    }
    // Monate im Jahresvergleich
    const js = [...new Set((z.monate || []).map((m) => m.monat.slice(0, 4)))].slice(-3);
    if (echt && js.length > 1) {
      const wert = (j, i) => (z.monate.find((m) => m.monat === `${j}-${String(i + 1).padStart(2, "0")}`) || {}).menge;
      const stufe = ["44", "8c", ""].slice(-js.length);
      t += `<h3>Monate im Jahresvergleich</h3>${this._saeulen({ labels: MONATE, gruppiert: true, kurz: (x) => fmtZahl(x, 0), lang: (x) => tg(x), reihen: js.map((j, k) => ({ name: j, farbe: farbe + stufe[k], werte: MONATE.map((_, i) => wert(j, i)) })) })}${this._legende(js.map((j, k) => [j, farbe + stufe[k]]))}`;
    }
    // Jahre nach Jahreszeit
    const jj = z.jahre || [];
    if (jj.length) t += `<h3>Jahre nach Jahreszeit</h3>${this._saeulen({ labels: jj.map((j) => String(j.jahr)), markiere: jj.findIndex((j) => j.laufend), kurz: (x) => fmtZahl(x, 0), lang: (x) => q(x), reihen: [
      { name: "Winter", farbe: this._f("strom"), werte: jj.map((j) => j.winter) }, { name: "Übergang", farbe: this._f("wasser"), werte: jj.map((j) => j.uebergang) }, { name: "Sommer", farbe: this._f("pv"), werte: jj.map((j) => j.sommer) }], tipZusatz: (i) => `<br>${jj[i].tage} Tage, ${herkunft(jj[i].herkunft)}` })}${this._legende([["Winter", this._f("strom")], ["Übergang", this._f("wasser")], ["Sommer", this._f("pv")]])}
      ${this._tabelle(["Jahr", e, "Ø am Tag", "Winter", "Übergang", "Sommer", "Kosten", "Herkunft"], jj.slice().reverse().map((j) => [`${j.jahr}${j.laufend ? " bisher" : j.voll ? "" : ` (${j.tage} Tage)`}`, fmtZahl(j.menge, 0), fmtZahl(j.pro_tag, n1), fmtZahl(j.winter, 0), fmtZahl(j.uebergang, 0), fmtZahl(j.sommer, 0), leer(j.kosten) ? "–" : eur0(j.kosten), esc(herkunft(j.herkunft))]))}`;
    // Tageswerte – nur, wo es echte gibt
    if (echt) {
      t += `<h3>Jeder Tag</h3>${this._tageskarte(z, farbe, tg)}<div class="klein">Je kräftiger, desto mehr. Antippen zeigt den Wert.</div>`;
      const st = new Date(`${z.tage.start}T00:00:00Z`).getTime(); const v = z.tage.werte; const punkte = [];
      for (let i = 29; i < v.length; i += 5) { const f = v.slice(i - 29, i + 1); if (f.every((x) => !leer(x))) { const m = f.reduce((a, b) => a + b, 0) / 30; punkte.push({ datum: new Date(st + i * 864e5).toISOString().slice(0, 10), wert: m, ohnePunkt: punkte.length % 6 !== 0, text: `Ø ${tg(m)} am Tag (30 Tage)` }); } }
      if (punkte.length > 3) t += `<h3>Gleitendes Mittel über 30 Tage</h3>${this._linien({ reihen: [{ name: wort, farbe, punkte }], minY: 0, hoehe: 200 })}<div class="klein">${e} am Tag</div>`;
      if (z.wochentage) t += `<h3>Wochentage</h3>${this._saeulenSpanne(z.wochentage.map((x, i) => ({ label: TAGE[i], ist: x, tip: `<b>${TAGE[i]}</b><br>Ø ${tg(x)}` })), farbe, null, 170)}<div class="klein">Mittlerer Tag aus gemessenen Tagen der letzten 12 Monate.</div>`;
      if (z.hoechste) t += `<h3>Höchste und niedrigste Tage</h3>${this._tabelle(["Rang", "Höchste", e, "Niedrigste", e], z.hoechste.map(([a, b], i) => [String(i + 1), datum(a), fmtZahl(b, 1), z.niedrigste?.[i] ? datum(z.niedrigste[i][0]) : "–", z.niedrigste?.[i] ? fmtZahl(z.niedrigste[i][1], 1) : "–"]))}`;
    }
    // Alle Stände
    const QUELLE = { paperless: "Paperless", drive: "Synology Drive", mail: "Mail", hand: "von Hand", abrechnung: "aus der Abrechnung", home_assistant: "Home Assistant" };
    const ART = { kunde: "selbst abgelesen", abgelesen: "abgelesen", geschaetzt: "vom Versorger geschätzt", berechnet: "aus Mengen berechnet" };
    t += `<h3>Alle Ablesungen (${z.ablesungen.length})</h3>${this._tabelle(["Datum", `Stand (${e})`, "seit voriger", "Tage", "Ø am Tag", "Zähler", "Herkunft"], z.ablesungen.slice().reverse().map((a) => {
      const dok = a.dokument; const quelle = esc(QUELLE[a.quelle] || a.quelle || "");
      return [datum(a.datum), `${fmtZahl(a.stand, 0)}${a.auffaellig ? ' <span class="warn" title="passt nicht zum Verlauf">⚠</span>' : ""}`, leer(a.menge) ? "–" : fmtZahl(a.menge, 0), leer(a.tage) ? "–" : String(a.tage), leer(a.pro_tag) ? "–" : fmtZahl(a.pro_tag, n1), esc(a.nummer || ""), `${dok?.url ? `<a href="${esc(dok.url)}" target="_blank" rel="noopener">${quelle}</a>` : quelle}${ART[a.art] ? `, ${ART[a.art]}` : ""}${a.auffaellig === "passt_nicht" ? ", vermutlich geschätzt" : ""}${a.notiz ? ` <small>${esc(a.notiz)}</small>` : ""}${a.quelle === "hand" && a.id ? ` <a data-aktion="loeschen" data-dienst="zaehlerstand_eintragen" data-id="${esc(a.id)}">löschen</a>` : ""}`];
    }), true)}`;
    const ends = (z.monate || []).filter((m) => !leer(m.stand_ende));
    if (ends.length) t += `<h3>Stand am Monatsende</h3>${this._tabelle(["Monat", `Stand (${e})`, "Menge", "Ø am Tag", "Kosten", "Herkunft"], ends.slice().reverse().map((m) => [`${monat(m.monat)}${m.laufend ? " bisher" : ""}`, fmtZahl(m.stand_ende, 0), fmtZahl(m.menge, wasser ? 1 : 0), fmtZahl(m.pro_tag, n1), leer(m.kosten) ? "–" : eur0(m.kosten), esc(herkunft(m.herkunft))]))}`;
    if ((z.zaehler || []).length > 1) t += `<h3>Zähler</h3>${this._tabelle(["Nummer", "Ablesungen von", "bis", "erster Stand", "letzter Stand"], z.zaehler.slice().reverse().map((x) => [`${esc(x.nummer || "ohne Nummer")}${x.aktuell ? ' <span class="chip">eingebaut</span>' : ""}`, datum(x.von), datum(x.bis), fmtZahl(x.erster, 0), fmtZahl(x.letzter, 0)]), true)}`;
    return t + eintragen;
  }

  // ------------------------------------------------------------------ Tab: Grundsteuer & Abgaben

  _tab_abgaben() {
    const d = this._d; const a = d.abgaben || {}; const g = a.grundsteuer || {};
    let teil = `<section class="kacheln">${this._kachel("Grundsteuer im Jahr", eur0(g.summe_jahr), `${(g.objekte || []).length} Objekt(e) · Hebesatz ${fmtZahl(g.hebesatz || 0, 0)} %`, "mdi:home-city")}
      ${(g.faelligkeiten || [])[0]?.betrag ? this._kachel("Nächste Rate", datum(g.faelligkeiten[0].datum), eur(g.faelligkeiten[0].betrag), "mdi:calendar") : ""}
      ${a.abfall?.jahr ? this._kachel("Abfall", eur0(a.abfall.jahr), "im Jahr", "mdi:trash-can-outline") : ""}
      ${a.rundfunk ? this._kachel("Rundfunkbeitrag", eur0(a.rundfunk.jahr), `${eur(a.rundfunk.betrag)} ${esc(a.rundfunk.rhythmus)}`, "mdi:radio") : ""}</section>`;
    teil += this._hinweise("abgaben");
    teil += `<h3>Grundsteuer je Objekt</h3>${(g.objekte || []).length ? (g.objekte || []).map((o) => `<div class="karte"><b>${esc(o.name)}</b> <span class="chip">${esc((o.quellen || []).map((q) => ({ abbuchung: "Abbuchung", bescheid: "Bescheid", hand: "von Hand", konto: "Konto" }[q] || q)).join(", "))}</span>
        <table class="fakten"><tr><th>Jahresbetrag</th><td>${eur(o.jahresbetrag)}${o.quartal ? ` (${eur(o.quartal)} je Rate)` : ""}${o.eigener_anteil ? ` · Ihr Anteil ${eur(o.eigener_anteil)}` : ""}</td></tr>
        ${o.flaeche ? `<tr><th>Fläche</th><td>${fmtZahl(o.flaeche, 0)} m²</td></tr>` : ""}${o.bodenrichtwert ? `<tr><th>Bodenrichtwert</th><td>${eur(o.bodenrichtwert)}/m²</td></tr>` : ""}
        ${o.bodenrichtwert_impliziert ? `<tr><th>Rechnerischer Bodenrichtwert</th><td>${eur(o.bodenrichtwert_impliziert)}/m² <small>(aus Betrag und Fläche – mit BORIS-BW vergleichen)</small></td></tr>` : ""}
        ${o.nachgerechnet ? `<tr><th>Nachgerechnet</th><td>${eur(o.nachgerechnet.jahr)}</td></tr>` : ""}${o.abbuchung_tag ? `<tr><th>Abbuchung</th><td>${esc(o.rhythmus)} am ${esc(o.abbuchung_tag)}${o.abbuchung ? ` <small>(„${esc(o.abbuchung)}“)</small>` : ""}</td></tr>` : ""}
        ${o.kassenzeichen ? `<tr><th>Kassenzeichen</th><td>${esc(o.kassenzeichen)}</td></tr>` : ""}
        ${o.zahlungen_jahre && Object.keys(o.zahlungen_jahre).length ? `<tr><th>Gezahlt laut Konto</th><td>${Object.entries(o.zahlungen_jahre).map(([j, v]) => `${j}: ${eur(v)}`).join(" · ")}</td></tr>` : ""}</table>${this._doks(o.dokumente)}${this._bereichWg(`grundsteuer:${o.name}`, `Grundsteuer: ${o.name}`)}</div>`).join("") : `<div class="leer klein">Noch keine Grundsteuer gefunden.</div>`}
      <details class="neu"><summary>Objekt eintragen, umbenennen oder einer Abbuchung zuordnen</summary><form class="formular" data-form="grundsteuer">
        <label>Objekt (z. B. Straße Nr.)<input name="objekt"></label><label>Name der Abbuchung (Finanzguru)<input name="abbuchung" list="abbuchungen"></label>
        <datalist id="abbuchungen">${[...new Set([...(g.objekte || []).flatMap((o) => [o.abbuchung, o.kassenzeichen]), ...(a.finanzguru || []).filter((p) => /grundsteuer/i.test(p.name)).map((p) => p.name)].filter(Boolean))].map((n) => `<option value="${esc(n)}">`).join("")}</datalist>
        <label>Jahresbetrag (€)<input name="jahresbetrag" inputmode="decimal"></label><label>Fläche (m²)<input name="flaeche" inputmode="decimal"></label><label>Bodenrichtwert (€/m²)<input name="bodenrichtwert" inputmode="decimal"></label>
        <label>Hebesatz (%)<input name="hebesatz" inputmode="decimal"></label><label>Eigener Anteil (z. B. 0,25)<input name="anteil" inputmode="decimal"></label>
        <div class="knoepfe"><button class="knopf" type="submit">Speichern</button></div></form></details>`;
    const erst = g.erstattungen || [];
    if (erst.length) teil += `<h3>Erstattungen laut Konto</h3>${this._tabelle(["Datum", "Von", "Betrag", "Verwendungszweck"], erst.slice().reverse().map((e) => [datum(e.datum), esc(e.von || ""), eur(e.betrag), esc(e.zweck || "")]))}<div class="klein">Je Jahr: ${Object.entries(g.erstattungen_jahre || {}).map(([j, v]) => `${j}: ${eur(v)}`).join(" · ")}. Trägt jemand dauerhaft einen Teil, oben beim Objekt den eigenen Anteil eintragen.</div>`;
    teil += `<h3>So wird die Grundsteuer in Baden-Württemberg berechnet</h3><div class="schritte">${(d.texte?.grundsteuer_schritte || []).map((s) => `<div class="schritt"><b>${esc(s.titel)}</b><p>${esc(s.text)}</p></div>`).join("")}</div>`;
    const r = g.rechner || {};
    teil += `<h3>Grundsteuer-Rechner</h3><form class="formular" data-rechner="grundsteuer">
        <label>Grundstücksfläche (m²)<input name="flaeche" inputmode="decimal" value="${r.flaeche ? fmtZahl(r.flaeche, 0) : ""}"></label>
        <label>Bodenrichtwert (€/m²)<input name="brw" inputmode="decimal" value="${r.bodenrichtwert ? fmtZahl(r.bodenrichtwert, 2) : ""}"></label>
        <label>Hebesatz (%)<input name="hebesatz" inputmode="decimal" value="${fmtZahl(g.hebesatz || 250, 0)}"></label>
        <label class="zeile"><input type="checkbox" name="wohnen" checked> überwiegend Wohnen (−30 %)</label><div class="ergebnis"></div></form>
      <div class="klein">Bodenrichtwert zum 01.01.2022 aus <a href="${esc(d.quellen?.boris?.url || "")}" target="_blank" rel="noopener">BORIS-BW</a>.</div>
      <h3>Darauf achten</h3><ul class="tipps">${(d.texte?.grundsteuer_tipps || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      ${this._quellen(["fa_bw_grundsteuer", "bfh_bw", "hebesaetze", "grstg_28"].map((q) => d.quellen?.[q]).filter(Boolean))}`;
    const fg = (a.finanzguru || []).filter((p) => !p.veraltet && p.haus);
    if (fg.length) teil += `<h3>Abbuchungen rund ums Haus (Finanzguru)</h3>${this._tabelle(["Posten", "Rhythmus", "fällig", "Betrag", "im Jahr"], fg.map((p) => [esc(p.name), esc(p.rhythmus), esc(p.tag), eur(p.betrag), eur0(p.jahr)]))}<div class="klein">${a.finanzguru_quelle === "export" ? `Aus dem Finanzguru-Export vom ${datum(fg[0]?.gesehen)} – die zuletzt abgebuchten Beträge.` : `Aus den monatlichen Vorschau-Mails von Finanzguru (zuletzt ${datum(fg[0]?.gesehen)}).`}</div>`;
    const abf = a.abfall?.jahre || [];
    if (abf.length) teil += `<h3>Abfallgebühren</h3>${this._tabelle(["Jahr", "Abrechnung", "Vorauszahlung"], abf.map((j) => [String(j.jahr), eur(j.betrag), eur(j.vorauszahlung)]))}`;
    return teil;
  }

  // ------------------------------------------------------------------ Tab: Erbe & Vorsorge

  _tab_vorsorge() {
    const d = this._d; const v = d.vorsorge || {};
    const anteil = v.gesamt ? v.erfuellt / v.gesamt : 0;
    let teil = `<div class="fortschritt"><div class="balken"><i style="width:${Math.round(anteil * 100)}%;background:${anteil >= 0.8 ? STATUS_FARBE.gut : anteil >= 0.4 ? STATUS_FARBE.mittel : STATUS_FARBE.hoch}"></i></div><span>${v.erfuellt}/${v.gesamt} Vorsorge-Punkte erledigt</span></div>`;
    teil += `<p class="klein">Gesucht wird nach Titeln und Überschriften in Paperless und Synology Drive – Inhalte werden nicht ausgewertet. Liegt etwas im Ordner statt digital, einfach als erledigt markieren und notieren, wo es liegt.</p>`;
    teil += (v.punkte || []).map((p) => {
      const offen = this._offen.has(`v_${p.id}`);
      const farbe = { gefunden: STATUS_FARBE.gut, erledigt: STATUS_FARBE.gut, offen: p.wichtig ? STATUS_FARBE.hoch : STATUS_FARBE.mittel, nicht_relevant: STATUS_FARBE.info }[p.status];
      return `<div class="vertrag"><div class="v-kopf" data-aktion="aufklappen" data-id="v_${esc(p.id)}"><span class="kat" style="background:${farbe}"></span>
        <div class="v-name"><b>${esc(p.titel)}</b><div class="v-unter">${esc(p.warum).slice(0, 110)}${p.warum.length > 110 ? "…" : ""}</div></div>
        <div class="v-rechts"><span class="chip" style="color:${farbe};border-color:${farbe}">${esc(VORSORGE_TEXT[p.status] || p.status)}</span><ha-icon icon="mdi:chevron-${offen ? "up" : "down"}"></ha-icon></div></div>
        ${offen ? `<div class="v-detail"><p><b>Warum:</b> ${esc(p.warum)}</p><p><b>Wie:</b> ${esc(p.wie)}</p>${this._doks(p.dokumente)}${this._quellen(p.quellen)}${p.notiz ? `<div class="antwort">Notiz: ${esc(p.notiz)}</div>` : ""}
          ${PebsWeitergeben.knoepfe(this, { id: `vorsorge:${p.id}`, titel: `Vorsorge: ${p.titel}`, aufgabe: p.titel, quelle: HERKUNFT, tags: ["Haus", "Vorsorge"], text: [`Stand: ${VORSORGE_TEXT[p.status] || p.status}${p.wichtig ? " (wichtig)" : ""}`, `Warum: ${p.warum}`, `Wie: ${p.wie}`, p.notiz ? `Notiz: ${p.notiz}` : "", this._quellenZeilen(p.quellen)].filter(Boolean).join("\n\n") })}
          <div class="knoepfe klein"><button class="knopf flach" data-aktion="check" data-punkt="${esc(p.id)}" data-status="erledigt">Erledigt</button><button class="knopf flach" data-aktion="check" data-punkt="${esc(p.id)}" data-status="nicht_relevant">Nicht relevant</button><button class="knopf flach" data-aktion="check" data-punkt="${esc(p.id)}" data-status="zuruecksetzen">Zurücksetzen</button>
          <details class="notiz"><summary>Notiz</summary><textarea data-checknotiz="${esc(p.id)}" rows="2">${esc(p.notiz || "")}</textarea><button class="knopf flach" data-aktion="check" data-punkt="${esc(p.id)}" data-status="${p.status === "nicht_relevant" ? "nicht_relevant" : p.status === "offen" ? "offen" : "erledigt"}">Notiz speichern</button></details></div></div>` : ""}</div>`;
    }).join("");
    const q = v.erbquoten || {};
    if (q.ehegatte && q.kind) {
      const kinder = v.kinder || 2;
      const teile = [{ name: "Ehepartner", anteil: bruch(q.ehegatte), text: bruchText(q.ehegatte), farbe: this._f("strom") }];
      for (let i = 0; i < kinder; i += 1) teile.push({ name: `Kind ${i + 1}`, anteil: bruch(q.kind), text: bruchText(q.kind), farbe: this._farben[[2, 3, 4, 5][i % 4]] });
      teil += `<h3>Wer erbt ohne Testament?</h3>${this._anteile(teile)}<p class="klein">Verheiratet (Zugewinngemeinschaft) mit ${kinder} Kindern. Pflichtteil je Kind: ${bruchText(q.pflichtteil_kind)}; bei einem Berliner Testament ${bruchText(q.berliner_pflichtteil_kind)} des Nachlasses.</p>`;
    }
    teil += this._hinweise("vorsorge");
    teil += `<h3>Die wichtigsten Begriffe</h3>${(v.erklaerungen || []).map((x) => `<div class="wissen"><b>${esc(x.titel)}</b><p>${esc(x.text)}</p>${this._quellen(x.quellen)}${PebsWeitergeben.knoepfe(this, { id: `begriff:${x.titel}`, titel: `Erbe & Vorsorge: ${x.titel}`, text: [x.text, this._quellenZeilen(x.quellen)].filter(Boolean).join("\n\n"), quelle: HERKUNFT, tags: ["Vorsorge"] }, { kompakt: true })}</div>`).join("")}`;
    teil += `<h3>Erbschaftsteuer-Rechner</h3><form class="formular" data-rechner="erbschaft">
        <label>Erbe (Wert in €)<input name="wert" inputmode="decimal" value="500000"></label>
        <label>Wer erbt?<select name="verwandt">${VERWANDT.map(([k, t]) => `<option value="${k}"${k === "kind" ? " selected" : ""}>${t}</option>`).join("")}</select></label>
        <label>Alter des Kindes (für Versorgungsfreibetrag)<input name="alter" inputmode="numeric" value=""></label>
        <label>Davon selbst bewohntes Familienheim (steuerfrei, €)<input name="heim" inputmode="decimal" value="0"></label>
        <label>Davon vermietete Wohnungen (€)<input name="vermietet" inputmode="decimal" value="0"></label>
        <div class="ergebnis"></div></form>
      <div class="klein">Familienheim: für Ehepartner unbegrenzt, für Kinder bis 200 m² – jeweils nur bei 10 Jahren Selbstnutzung. Freibeträge gelten je Elternteil und alle 10 Jahre neu.</div>
      ${this._tabelle(["Beispiel", "steuerpflichtig", "Satz", "Steuer"], (v.beispiele || []).map((b) => [esc(b.titel), eur0(b.rechnung.steuerpflichtig), `${b.rechnung.satz} %`, `${eur0(b.rechnung.steuer)}${b.rechnung.haerteausgleich ? " (Härteausgleich)" : ""}`]))}`;
    teil += `<h3>Wenn ihr erbt – Schritte und Fristen</h3><ol class="schritte-liste">${(v.schritte || []).map((s) => `<li><b>${esc(s.titel)}</b> – ${esc(s.text)}</li>`).join("")}</ol>`;
    if ((v.erbfall_dokumente || []).length) teil += `<details><summary>Unterlagen zu einem Erbfall (${v.erbfall_dokumente.length})</summary>${this._doks(v.erbfall_dokumente)}</details>`;
    teil += `<div class="hinweis">Für Testament, Erbvertrag und Vollmachten lohnt ein Termin beim Notar oder einer Fachanwältin für Erbrecht – die Gebühren richten sich nach dem Vermögen und sind oft geringer als gedacht. Diese Übersicht erklärt nur die Grundlagen.</div>`;
    return teil;
  }

  // ------------------------------------------------------------------ Tab: Ordnung (Paperless)

  _tab_ordnung() {
    const o = this._d.ordnung;
    if (!o) return `<div class="leer">Noch keine Paperless-Übersicht – sie entsteht einmal am Tag beim Abruf (Option „Paperless-Ordnung auswerten“).</div>`;
    const k = o.kennzahlen || {};
    let teil = `<section class="kacheln">${this._kachel("Dokumente", fmtZahl(o.anzahl, 0), `${k.typen} Typen · ${k.tags} Tags · ${k.korrespondenten} Korrespondenten`, "mdi:file-document-multiple-outline")}
      ${this._kachel("Ordnungsgrad", `${o.ordnungsgrad} %`, "Typ, Korrespondent und sprechender Titel", "mdi:broom")}
      ${this._kachel("Posteingang", fmtZahl(k.posteingang, 0), "noch zu bearbeiten", "mdi:inbox")}
      ${this._kachel("Ohne Typ / Korrespondent", `${k.ohne_typ} / ${k.ohne_korrespondent}`, `${k.ohne_tag} ohne Tag`, "mdi:tag-off-outline")}
      ${this._kachel("Mögliche Doppel", fmtZahl(k.doppelt, 0), `${k.dateinamen} Titel wie Dateinamen`, "mdi:content-duplicate")}
      ${k.sensibel ? this._kachel("Zugangsdaten als Dokument", fmtZahl(k.sensibel, 0), "besser in den Passwortmanager", "mdi:lock-alert-outline") : ""}</section>`;
    const jj = o.je_jahr || [];
    if (jj.length) teil += `<h3>Dokumente je Ausstellungsjahr</h3>${this._saeulen({ labels: jj.map((j) => j.jahr), kurz: (x) => fmtZahl(x, 0), lang: (x) => fmtZahl(x, 0), reihen: [{ name: "Dokumente", farbe: this._f("strom"), werte: jj.map((j) => j.anzahl) }] })}`;
    const mm = o.je_monat || [];
    if (mm.length) teil += `<h3>Neu abgelegt je Monat</h3>${this._saeulen({ labels: mm.map((m) => monat(m.monat)), hoehe: 180, kurz: (x) => fmtZahl(x, 0), lang: (x) => fmtZahl(x, 0), reihen: [{ name: "abgelegt", farbe: this._f("einspeisung"), werte: mm.map((m) => m.anzahl) }] })}`;
    teil += `<div class="zwei"><div><h4>Häufigste Typen</h4>${this._balkenH((o.je_typ || []).slice(0, 8).map((x) => ({ name: x.name, wert: x.anzahl, farbe: x.name === "ohne Typ" ? STATUS_FARBE.info : this._f("wp") })), { kurz: (x) => fmtZahl(x, 0), breiteName: 140, halb: true })}</div>
      <div><h4>Häufigste Korrespondenten</h4>${this._balkenH((o.je_korrespondent || []).slice(0, 8).map((x) => ({ name: x.name, wert: x.anzahl, farbe: x.name === "ohne Korrespondent" ? STATUS_FARBE.info : this._f("gas") })), { kurz: (x) => fmtZahl(x, 0), breiteName: 140, halb: true })}</div></div>`;
    // Wichtige Befunde sind zugleich Hinweise (gleiche Kennung): Erledigt, Ignorieren und Notiz direkt am Befund (ab 1.11.0)
    const hinweise = new Map((this._d.hinweise || []).filter((h) => h.bereich === "ordnung").map((h) => [h.id, h]));
    // Gerade zusammengeführt (ab 1.12.3): bleibt stehen, auch wenn der Befund danach verschwindet
    const fertig = (this._zfFertig || []).slice(0, 5);
    const meldungen = (this._plMeldungen || []).slice(0, 5);
    teil += `<h3>Was sich aufräumen lässt</h3>${this._plLeiste(o)}${fertig.length ? `<div class="hinweis">${fertig.map((t) => esc(t)).join("<br>")}</div>` : ""}${meldungen.length ? `<div class="hinweis">${meldungen.map((t) => esc(t)).join("<br>")}</div>` : ""}${(o.befunde || []).map((b) => { const h = hinweise.get(b.id); return `<div class="befund${h && !h.offen ? " erledigt" : ""}" data-key="${esc(b.id)}"><div class="b-kopf">${this._schwere(b.schwere)}<b>${esc(b.titel)}</b><span class="chip">${b.anzahl}</span>${b.ausgenommen ? `<span class="klein">· ${b.ausgenommen} bewusst so gelassen</span>` : ""}</div><p>${esc(b.text)}</p>
        ${this._plHandOffen(b) ? "" : this._befundDoks(b)}
        ${(b.gruppen || []).length ? `<ul class="klein gruppen">${b.gruppen.map((g, i) => this._gruppe(b, g, i)).join("")}</ul>` : ""}
        ${(b.eintraege || []).length ? this._plLeer(b) : (b.namen || []).length ? `<div class="klein">${b.namen.map(esc).join(", ")}</div>` : ""}${b.aktion ? this._plKnopf(b) : ""}${this._plHandPanel(b)}${this._plPanel(b)}${h ? this._antwortText(h) : ""}${this._bereichWg(`ordnung:${b.titel}`, `Paperless aufräumen: ${b.titel}`, ".befund")}${h ? this._antwortKnoepfe(h) : ""}</div>`; }).join("") || `<div class="leer klein">Alles ordentlich.</div>`}${this._plErledigt(o)}${this._plVerwaltet(o)}
      <h3>Vorschläge</h3><ul class="tipps">${(o.vorschlaege || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      ${(o.vorschlaege || []).length ? PebsWeitergeben.knoepfe(this, { id: "ordnung:vorschlaege", titel: "Paperless aufräumen: Vorschläge", text: o.vorschlaege.map((t) => `• ${t}`).join("\n"), quelle: HERKUNFT, tags: ["Ordnung"] }) : ""}`;
    return teil;
  }

  // Fast gleiche Einträge: Zeile mit Auswahl „… behalten“ und Knopf „Zusammenführen“ (ab 1.12.0). Vorgeschlagen wird
  // der Eintrag mit den meisten Dokumenten. Ohne Kennungen (alte Daten) nur die Zeile.
  _gruppe(b, g, i) {
    const zeile = g.map((x) => `${esc(x.name)} (${x.anzahl})`).join(" ≈ ");
    const art = g[0]?.art;
    const ARTNAME = { korrespondent: "Korrespondent", typ: "Dokumenttyp", tag: "Tag" };
    if (!ARTNAME[art] || g.some((x) => x.id === undefined || x.id === null)) return `<li>${zeile}</li>`;
    const ziel = g.reduce((a, x) => (x.anzahl > a.anzahl ? x : a), g[0]);
    const schluessel = `${b.id}:${i}`;
    return `<li>${b.id === "ordnung_aehnliche_tags" ? "" : `${ARTNAME[art]}: `}${zeile}
      <div class="zusammen"><select data-ziel="${esc(schluessel)}" title="Dieser Eintrag bleibt, die anderen gehen in ihm auf">${g.map((x) => `<option value="${esc(String(x.id))}"${x === ziel ? " selected" : ""}>${esc(x.name)} behalten</option>`).join("")}</select>
      <button class="knopf flach" data-aktion="zusammenfuehren" data-gruppe="${esc(schluessel)}" data-ids="${esc(g.map((x) => x.id).join(","))}" title="Dokumente umstellen und die übrigen Schreibweisen in Paperless löschen"><ha-icon icon="mdi:call-merge"></ha-icon><span>Zusammenführen</span></button></div></li>`;
  }

  // Ab 1.12.3: erst ein Probelauf (ändert nichts) – die Rückfrage zeigt dann alles, was passiert: Dokumente, Unter-Tags,
  // Zuweisungsregel, Ansichten, Mailregeln, Workflows und was nicht übernommen werden kann. Der Knopf zeigt den Stand
  // („Wird geprüft …“, „Wird zusammengeführt …“, danach ✓ oder ✗ mit Grund).
  async _zusammenfuehren(el) {
    const schluessel = el.dataset.gruppe || "";
    const trenn = schluessel.lastIndexOf(":");
    const befund = (this._d.ordnung?.befunde || []).find((x) => x.id === schluessel.slice(0, trenn));
    const g = befund?.gruppen?.[Number(schluessel.slice(trenn + 1))];
    if (!g || !g.length) return undefined;
    const wahl = this.shadowRoot.querySelector(`select[data-ziel="${CSS.escape(schluessel)}"]`)?.value;
    const ziel = g.find((x) => String(x.id) === wahl) || g[0];
    const andere = g.filter((x) => x !== ziel);
    if (!andere.length) return undefined;
    const daten = { art: ziel.art, von: andere.map((x) => `#${x.id}`), nach: `#${ziel.id}` };
    const dienst = async (probelauf) => {
      const r = await this._hass.callWS({ type: "call_service", domain: DOMAIN, service: "paperless_zusammenfuehren", service_data: { ...daten, probelauf }, return_response: true });
      return r?.response || r || {};
    };
    let plan = null;
    await this._sp.speichern(el, async () => {
      plan = await dienst(true); // wirft bei einem Hindernis – der Grund steht dann am Knopf
      return null; // keine ✓-Anzeige: gleich kommt die Rückfrage
    }, { laeuft: "Wird geprüft …", fehler: "✗ Geht so nicht" });
    if (!plan) return undefined;
    const liste = (xs) => (xs || []).map((t) => `• ${t}`).join("\n");
    const frage = `${andere.map((x) => `„${x.name}“`).join(" und ")} in „${ziel.name}“ zusammenführen?\n\n`
      + `Das passiert:\n${liste(plan.schritte)}${(plan.warnungen || []).length ? `\n\nGut zu wissen:\n${liste(plan.warnungen)}` : ""}`;
    if (!confirm(frage)) return undefined;
    return this._sp.speichern(el, async () => {
      const erg = await dienst(false);
      (this._zfFertig = this._zfFertig || []).unshift(`${erg.ok ? "✓" : "✗"} ${erg.meldung || "Zusammengeführt."}`);
      await this._laden();
      this._meldung(erg.meldung || "Zusammengeführt.");
      return erg.ok ? true : (erg.meldung || false);
    }, { laeuft: "Wird zusammengeführt …", ok: "✓ Zusammengeführt", fehler: "✗ Nicht zusammengeführt" });
  }

  // Dokumente eines Befunds: die ersten 8, der Rest zum Aufklappen (ab 1.12.0 kommen alle mit, vorher nur 8 Beispiele).
  // Aufgeklappt gehen alle Titel auch beim Kopieren und Teilen mit.
  _befundDoks(b) {
    const alle = (b.dokumente && b.dokumente.length ? b.dokumente : b.beispiele) || [];
    if (!alle.length) return "";
    const link = (x) => (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.titel || x.id)}</a>` : esc(x.titel || x.id));
    const rest = alle.slice(8);
    const fehlt = Math.max(0, (b.anzahl || 0) - alle.length);
    const key = `ordnung-alle-${b.id}`;
    this._offenMerken();
    const mehr = rest.length
      ? `<details class="b-alle" data-hilfe="${esc(key)}"${this._hilfeOffen.has(key) ? " open" : ""}><summary>Alle ${b.anzahl} zeigen (+${rest.length + fehlt})</summary>${rest.map(link).join(" · ")}${fehlt ? ` … (+${fehlt})` : ""}</details>`
      : (fehlt ? ` … (+${fehlt})` : "");
    return `<div class="klein">${alle.slice(0, 8).map(link).join(" · ")}${mehr}</div>`;
  }

  // ------------------------------------------------------------------ Paperless aufräumen lassen (ab 1.15.0)
  // Knöpfe „Claude: …“ je Befund geben die Dokumente als Auftrag an den peBs Assistenten (pebs_assistent.paperless_auftrag,
  // Schlüssel pl-<Befund>). Stand, Antwort, Ergebnis und Vorschläge kommen über den Websocket pebs_assistent/fragen.

  async _ruf(domain, service, daten) {
    const r = await this._hass.callWS({ type: "call_service", domain, service, service_data: daten, return_response: true });
    return (r && r.response) || r || {};
  }

  get _plDa() { return !!this._hass?.services?.[ASSISTENT]?.paperless_auftrag; }

  async _plFragenLaden() {
    clearTimeout(this._plUhr);
    if (!this._hass || this._plLaedt || !this._plDa) return;
    this._plLaedt = true;
    let liste = null;
    try {
      const r = await this._hass.callWS({ type: "pebs_assistent/fragen", herkunft: HERKUNFT });
      liste = ((r && r.fragen) || []).filter((f) => String(f.schluessel || "").startsWith("pl-"));
      this._plSofort = r ? r.sofort !== false : true;
      this._plNaechster = (r && r.naechster_lauf) || "";
    } catch (err) {
      liste = null; // ohne Recht (Assistent nur für Administratoren) oder ältere Fassung: kein Bereich
    }
    this._plLaedt = false;
    const neu = JSON.stringify(liste);
    const offen = (liste || []).some((f) => (f.auftraege || []).some((x) => x.paperless && (PL_OFFEN.includes(x.status) || x.paperless_stand === "laeuft")));
    if (neu !== this._plStand) {
      const vorher = this._plStand;
      this._plStand = neu;
      this._plListe = liste;
      if (vorher !== undefined || liste?.length) this._render();
    }
    if (offen && this.isConnected !== false) this._plUhr = setTimeout(() => this._plFragenLaden(), 15000);
  }

  _plFinden(id) {
    for (const f of this._plListe || []) for (const x of f.auftraege || []) if (x.id === id) return x;
    return null;
  }

  // Aufträge zu Befunden, die es nicht mehr gibt (z. B. alle Dokumente haben jetzt Tags): Ergebnis und Rückgängig
  _plErledigt(o) {
    const da = new Set((o.befunde || []).map((b) => `pl-${b.id}`));
    const liste = (this._plListe || []).filter((f) => !da.has(f.schluessel) && (f.auftraege || []).some((x) => x.paperless));
    if (!liste.length) return "";
    const art = (hand) => liste.some((f) => (f.auftraege || []).some((x) => x.paperless && !!x.hand === hand));
    const kopf = art(true) ? (art(false) ? "Von Claude und von Hand erledigt" : "Von Hand erledigt") : "Von Claude erledigt";
    return `<h3>${kopf}</h3>${liste.map((f) => {
      const b = { id: String(f.schluessel).slice(3), titel: "", dokumente: [] };
      return `<div class="befund pl-fertig" data-key="${esc(f.schluessel)}"><div class="b-kopf"><ha-icon icon="mdi:check-circle-outline"></ha-icon><b>${esc(BEFUND_NAMEN[b.id] || String(f.titel || "").replace(/^Paperless aufräumen: /, ""))}</b><span class="klein">· Befund erledigt</span></div>${this._plPanel(b)}</div>`;
    }).join("")}`;
  }

  _plAuftraege(b) {
    const f = (this._plListe || []).find((x) => x.schluessel === `pl-${b.id}`);
    return f ? (f.auftraege || []).filter((x) => x.paperless).slice().reverse() : [];
  }

  _plLeiste(o) {
    const stand = o.stand ? `${datum(o.stand)} ${String(o.stand).slice(11, 16)}` : "";
    return `<div class="pl-leiste"><button class="knopf flach" data-aktion="pl-pruefen" data-pebs-ak data-pebs-ak-text="Wird geprüft …|Geprüft|Nicht geprüft" title="Nur die Paperless-Übersicht neu lesen und die Befunde neu zählen – schneller als Aktualisieren"><ha-icon icon="mdi:refresh"></ha-icon><span>Nochmals prüfen</span></button>${stand ? `<span class="klein">Zuletzt geprüft: ${esc(stand)}</span>` : ""}</div>`;
  }

  _plKnopf(b) {
    if (!this._plDa) return `<div class="klein pl-hinweis">Aufräumen durch Claude braucht peBs Assistent ab 1.39.</div>`;
    const offen = this._plAuftraege(b).some((x) => PL_OFFEN.includes(x.status));
    const n = b.aktion.was === "doppel" ? (b.doppel_gruppen || []).length : (b.dokumente || []).length;
    if (!PL_FRAGE[b.aktion.was]) return "";
    return `<div class="pl-aktion"><button class="knopf" data-aktion="pl-claude" data-befund="${esc(b.id)}"${offen || !n ? " disabled" : ""} title="${esc(offen ? "Claude ist schon beauftragt" : PL_FRAGE[b.aktion.was](n))}"><ha-icon icon="mdi:robot-outline"></ha-icon><span>Claude: ${esc(b.aktion.knopf)}</span></button>${this._plHandKnopf(b)}${offen ? `<span class="klein">Claude ist beauftragt …</span>` : ""}</div>`;
  }

  async _plStarten(el) {
    const b = (this._d.ordnung?.befunde || []).find((x) => x.id === el.dataset.befund);
    if (!b || !b.aktion || !PL_FRAGE[b.aktion.was]) return undefined;
    const doppel = b.aktion.was === "doppel";
    const ids = (b.dokumente || []).map((d) => d.id);
    const n = doppel ? (b.doppel_gruppen || []).length : ids.length;
    const sofort = this._plSofort === false ? "\n\nOhne Token für den Sofort-Start kommt Claude beim nächsten geplanten Lauf dran." : "";
    if (!n || !confirm(`${PL_FRAGE[b.aktion.was](n)}${sofort}\n\nJetzt an Claude geben?`)) return undefined;
    return this._sp.speichern(el, async () => {
      const r = await this._ruf(ASSISTENT, "paperless_auftrag", {
        aktion: "neu", was: b.aktion.was, ...(doppel ? { gruppen: b.doppel_gruppen } : { dokumente: ids }), herkunft: HERKUNFT,
        schluessel: `pl-${b.id}`, titel: `Paperless aufräumen: ${b.titel}`, kontext: `${b.titel}: ${b.text}`,
        pfad: `${window.location.pathname}${window.location.search}`.slice(0, 300), wann: "sofort",
      });
      if (!r.ok) return r.fehler || false;
      this._plMeldung(r.hinweis || "An Claude gegeben.");
      await this._plFragenLaden();
      return true;
    }, { laeuft: "Wird beauftragt …", ok: "✓ Beauftragt", fehler: "✗ Nicht beauftragt" });
  }

  _plMeldung(text) {
    (this._plMeldungen = this._plMeldungen || []).unshift(text);
    this._plMeldungen = this._plMeldungen.slice(0, 5);
    this._render();
  }

  _plStandText(x) {
    const zt = PebsWeitergeben.zeitText;
    if (x.hand) return `von Hand eingetragen ${zt(x.beantwortet)}`; // „Von Hand zuordnen“ (ab 1.16.0)
    if (x.status === "geplant") return `geplant für ${zt(x.faellig)}`;
    if (x.status === "faellig") return this._plSofort === false || x.wann === "lauf" ? `kommt beim nächsten Lauf dran${this._plNaechster ? ` (${zt(this._plNaechster)})` : ""}` : "Claude wird gestartet …";
    if (x.status === "laeuft") return `Claude arbeitet daran${x.gestartet ? ` (seit ${zt(x.gestartet)})` : ""}`;
    if (x.status === "beantwortet") return x.paperless_stand === "laeuft" ? "wird in Paperless eingetragen …" : `erledigt ${zt(x.beantwortet)}`;
    if (x.status === "abgebrochen") return "abgebrochen";
    return x.fehler || "nicht erledigt";
  }

  _plTitel(id) {
    if (!this._plTitelMap) this._plTitelMap = new Map();
    const m = this._plTitelMap;
    if (!m.size || m.__stand !== this._d?.stand) {
      m.clear();
      (this._d.ordnung?.befunde || []).forEach((b) => (b.dokumente || []).forEach((d) => m.set(d.id, d)));
      m.__stand = this._d?.stand;
    }
    return m.get(Number(id)) || null;
  }

  _plDok(id, titel = "", link = "") {
    const d = this._plTitel(id);
    const t = titel || d?.titel || `#${id}`;
    const basis = this._d?.ordnung?.url;
    const url = link || d?.url || (basis ? `${basis}/documents/${Number(id)}/details` : "");
    return url ? `<a href="${esc(url)}" target="_blank" rel="noopener">${esc(t)}</a>` : esc(t);
  }

  _plVorschlag(x, v, i, b) {
    let text = "";
    if (v.art === "tag" || v.art === "dokumenttyp") {
      const n = (v.dokumente || []).length;
      text = `Neuer ${v.art === "tag" ? "Tag" : "Dokumenttyp"} <b>„${esc(v.name)}“</b> für ${n} Dokument${n === 1 ? "" : "e"}: ${(v.dokumente || []).map((d) => this._plDok(d)).join(" · ")}`;
    } else if (v.art === "doppel") {
      text = `Doppel: <b>behalten</b> ${this._plDok(v.behalten)} – <b>in den Papierkorb</b> ${(v.loeschen || []).map((d) => this._plDok(d)).join(", ")}${v.grund ? ` <span class="klein">(${esc(v.grund)})</span>` : ""}`;
    }
    let stand = "";
    if (v.erledigt) stand = `<div class="klein gruen">✓ ${esc(v.ergebnis || "übernommen")}${v.wieder_da ? " – wieder zurückgeholt" : ""}</div>`;
    else if (v.verworfen) stand = `<div class="klein">verworfen</div>`;
    else stand = `<div class="knoepfe klein"><button class="knopf" data-aktion="pl-auftrag" data-pl="uebernehmen" data-auftrag="${esc(x.id)}" data-nr="${i}" data-befund="${esc(b.id)}"><ha-icon icon="mdi:check"></ha-icon><span>Übernehmen</span></button><button class="knopf flach" data-aktion="pl-auftrag" data-pl="verwerfen" data-auftrag="${esc(x.id)}" data-nr="${i}" data-befund="${esc(b.id)}"><span>Verwerfen</span></button></div>`;
    return `<li>${text}${stand}</li>`;
  }

  _plErgebnis(x, b) {
    const pe = x.paperless_ergebnis;
    const plan = x.paperless_plan || {};
    let html = "";
    if (pe) {
      const geaendert = pe.geaendert || [];
      const uebersprungen = pe.uebersprungen || [];
      const fehler = pe.fehler || [];
      const zeile = [`${geaendert.length} Dokument${geaendert.length === 1 ? "" : "e"} geändert`, uebersprungen.length ? `${uebersprungen.length} übersprungen` : "", fehler.length ? `${fehler.length} mit Fehler` : ""].filter(Boolean).join(" · ");
      const key = `pl-erg-${x.id}`;
      this._offenMerken();
      if (geaendert.length || uebersprungen.length || fehler.length) html += `<details class="pl-details" data-hilfe="${esc(key)}"${this._hilfeOffen.has(key) ? " open" : ""}><summary>${geaendert.length ? "✓ " : ""}In Paperless eingetragen: ${esc(zeile)}</summary><ul class="klein">${geaendert.map((g) => `<li${g.zurueck ? ' class="zurueck"' : ""}>${this._plDok(g.paperless_id, g.titel, g.link)} – ${esc(g.text || "")}${g.herkunft ? ` <span class="klein">(${esc(g.herkunft)})</span>` : ""}${g.zurueck ? " <i>(zurückgenommen)</i>" : ""}</li>`).join("")}${uebersprungen.map((u) => `<li class="grau">${this._plDok(u.paperless_id, u.titel)} – übersprungen: ${esc(u.grund || "")}</li>`).join("")}${fehler.map((f) => `<li class="rot">${f.paperless_id ? `${this._plDok(f.paperless_id)}: ` : ""}${esc(f.text || "")}</li>`).join("")}</ul></details>`;
      if ((pe.angelegt || []).length) html += `<div class="klein">Neu angelegt: ${pe.angelegt.map((n) => `„${esc(n)}“`).join(", ")}</div>`;
      if (pe.rueckgaengig) html += `<div class="klein">Rückgängig ${esc(PebsWeitergeben.zeitText(pe.rueckgaengig.zeit))}: ${pe.rueckgaengig.anzahl} zurückgesetzt${(pe.rueckgaengig.bleibt || []).length ? `, ${pe.rueckgaengig.bleibt.length} inzwischen von Hand geändert – so gelassen` : ""}.</div>`;
    }
    if ((x.paperless_hinweise || []).length) html += `<details class="pl-details"><summary class="klein">${x.paperless_hinweise.length} Entscheidung${x.paperless_hinweise.length === 1 ? "" : "en"} nicht übernommen</summary><ul class="klein">${x.paperless_hinweise.map((t) => `<li>${esc(t)}</li>`).join("")}</ul></details>`;
    const vs = plan.vorschlaege || [];
    if (vs.length) {
      const offen = vs.filter((v) => !v.erledigt && !v.verworfen).length;
      html += `<div class="pl-vorschlaege"><b>Vorschläge von Claude</b>${offen > 1 ? ` <button class="knopf flach" data-aktion="pl-auftrag" data-pl="uebernehmen" data-auftrag="${esc(x.id)}" data-nr="alle" data-befund="${esc(b.id)}"><span>Alle übernehmen</span></button>` : ""}<ul class="klein">${vs.map((v, i) => this._plVorschlag(x, v, i, b)).join("")}</ul></div>`;
    }
    const lassen = (plan.so_lassen || []).filter((s) => (b.dokumente || []).some((d) => d.id === s.paperless_id));
    if (lassen.length) html += `<div class="pl-vorschlaege"><b>Claude meint, diese bleiben besser so:</b><ul class="klein">${lassen.map((s) => `<li>${this._plDok(s.paperless_id)}${s.grund ? ` – ${esc(s.grund)}` : ""}</li>`).join("")}</ul><div class="knoepfe klein"><button class="knopf flach" data-aktion="pl-so-lassen" data-befund="${esc(b.id)}" data-ids="${esc(lassen.map((s) => s.paperless_id).join(","))}"><ha-icon icon="mdi:check-all"></ha-icon><span>So lassen (${lassen.length})</span></button></div></div>`;
    return html;
  }

  _plPanel(b) {
    const auftraege = this._plAuftraege(b);
    if (!auftraege.length) return "";
    const zeige = auftraege.slice(0, 4);
    const rest = auftraege.slice(4);
    const eins = (x) => {
      const offen = PL_OFFEN.includes(x.status);
      const neu = x.status === "beantwortet" && (!x.gelesen || PebsWeitergeben.neuGezeigt.has(x.id));
      if (x.status === "beantwortet" && !x.gelesen && !PebsWeitergeben.neuGezeigt.has(x.id)) {
        PebsWeitergeben.neuGezeigt.add(x.id);
        this._hass.callWS({ type: "call_service", domain: ASSISTENT, service: "auftrag", service_data: { aktion: "gelesen", auftrag: x.id } }).catch(() => {});
      }
      const pe = x.paperless_ergebnis || {};
      const zurueck = (pe.geaendert || []).some((g) => !g.zurueck) || ((x.paperless_plan || {}).vorschlaege || []).some((v) => (v.geloescht || []).length && !v.wieder_da);
      return `<div class="pl-auftrag${offen ? " laeuft" : ""}${x.hand ? " hand" : ""}" data-key="${esc(x.id)}"><div class="pl-kopf"><ha-icon icon="${x.hand ? "mdi:account-check-outline" : offen ? "mdi:robot-outline" : "mdi:robot-happy-outline"}"></ha-icon><div><div>${esc(x.text)}</div><div class="klein">${esc(this._plStandText(x))}${neu ? " · <b>neu</b>" : ""}</div></div></div>
        ${x.antwort ? `<div class="pl-antwort">${esc(x.antwort)}</div>` : ""}${x.status === "beantwortet" ? this._plErgebnis(x, b) : ""}
        <div class="knoepfe klein">${zurueck ? `<button class="knopf flach" data-aktion="pl-auftrag" data-pl="rueckgaengig" data-auftrag="${esc(x.id)}" data-befund="${esc(b.id)}"><ha-icon icon="mdi:undo"></ha-icon><span>Rückgängig</span></button>` : ""}${!offen ? `<button class="knopf flach" data-aktion="pl-pruefen" data-pebs-ak data-pebs-ak-text="Wird geprüft …|Geprüft|Nicht geprüft" data-auftrag="${esc(x.id)}"><ha-icon icon="mdi:refresh"></ha-icon><span>Nochmals prüfen</span></button>` : ""}<button class="knopf flach" data-aktion="pl-weg" data-auftrag="${esc(x.id)}" data-pl="${offen ? "abbrechen" : "entfernen"}"><span>${offen ? "Abbrechen" : "Entfernen"}</span></button></div></div>`;
    };
    const key = `pl-alt-${b.id}`;
    this._offenMerken();
    return `<div class="pl-panel">${zeige.map(eins).join("")}${rest.length ? `<details class="pl-details" data-hilfe="${esc(key)}"${this._hilfeOffen.has(key) ? " open" : ""}><summary class="klein">Frühere Aufträge (${rest.length})</summary>${rest.map(eins).join("")}</details>` : ""}</div>`;
  }

  async _plPruefen(el) {
    return PebsAktualisieren.anbinden(this.shadowRoot).aktualisieren(el, async () => {
      const r = await this._ruf(DOMAIN, "paperless_pruefen", {});
      await this._laden();
      if (r.text) this._meldung(r.text);
      return r.ok !== false;
    }, { laeuft: "Wird geprüft …", ok: "Geprüft", fehler: "Nicht geprüft" });
  }

  async _plAuftrag(el) {
    const art = el.dataset.pl;
    const auftrag = el.dataset.auftrag;
    const x = this._plFinden(auftrag);
    if (art === "uebernehmen") {
      const vs = (x?.paperless_plan?.vorschlaege || []);
      const nr = el.dataset.nr;
      const gewaehlt = nr === "alle" ? vs.filter((v) => !v.erledigt && !v.verworfen) : [vs[Number(nr)]].filter(Boolean);
      if (!gewaehlt.length) return undefined;
      const loeschen = gewaehlt.filter((v) => v.art === "doppel").reduce((n, v) => n + (v.loeschen || []).length, 0);
      const neu = gewaehlt.filter((v) => v.art !== "doppel").map((v) => `„${v.name}“`);
      const frage = [neu.length ? `${neu.join(", ")} in Paperless anlegen und zuordnen.` : "", loeschen ? `${loeschen} Kopie${loeschen === 1 ? "" : "n"} in den Papierkorb von Paperless legen (30 Tage wiederherstellbar) – vorher gehen Tags, Notizen und fehlende Angaben ans behaltene Dokument.` : ""].filter(Boolean).join("\n");
      if (!confirm(`${frage}\n\nÜbernehmen?`)) return undefined;
    }
    const handWort = x?.hand ? (PL_HAND[x.paperless?.was]?.wort || "Name") : "";
    if (art === "rueckgaengig" && !confirm(x?.hand
      ? `Diese Zuordnung zurücknehmen? Dokumente, die inzwischen anders zugeordnet wurden, bleiben so; ein dafür neu angelegter ${handWort} bleibt in Paperless.`
      : "Alles zurücknehmen, was dieser Auftrag in Paperless eingetragen hat? Was inzwischen jemand von Hand geändert hat, bleibt so; gelöschte Doppel kommen aus dem Papierkorb zurück.")) return undefined;
    const texte = { uebernehmen: ["Wird übernommen …", "✓ Übernommen", "✗ Nicht übernommen"], verwerfen: ["…", "Verworfen", "✗ Ging nicht"], rueckgaengig: ["Wird zurückgenommen …", "✓ Zurückgenommen", "✗ Nicht zurückgenommen"] }[art] || ["…", "✓", "✗"];
    return this._sp.speichern(el, async () => {
      const r = await this._ruf(ASSISTENT, "paperless_auftrag", { aktion: art, auftrag, ...(el.dataset.nr !== undefined ? { vorschlag: el.dataset.nr } : {}) });
      if (!r.ok) return r.fehler || false;
      if (r.text) this._plMeldung(r.text);
      if (art === "rueckgaengig" && x?.hand) {
        // „Von Hand zuordnen“ zurückgenommen: die Dokumente stehen gleich wieder im Befund (ohne ✓)
        const st = this._plHand?.[el.dataset.befund];
        for (const nr of x.paperless?.dokumente || []) st?.fertig.delete(nr);
        this._ruf(DOMAIN, "paperless_pruefen", {}).catch(() => {}).then(() => this._laden());
      }
      await this._plFragenLaden();
      return true;
    }, { laeuft: texte[0], ok: texte[1], fehler: texte[2] });
  }

  async _plWeg(el) {
    const art = el.dataset.pl;
    if (art === "entfernen" && !confirm("Den Auftrag hier und im peBs Assistenten entfernen? In Paperless ändert sich dadurch nichts.")) return undefined;
    return this._sp.speichern(el, async () => {
      const r = await this._ruf(ASSISTENT, "auftrag", { aktion: art, auftrag: el.dataset.auftrag });
      if (r && r.ok === false) return r.fehler || false;
      await this._plFragenLaden();
      return true;
    });
  }

  async _plSoLassen(el) {
    const ids = String(el.dataset.ids || "").split(",").map(Number).filter(Boolean);
    if (!ids.length) return undefined;
    return this._sp.speichern(el, async () => {
      const r = await this._ruf(DOMAIN, "paperless_aufraeumen", { aktion: "ausnehmen", befund: el.dataset.befund, dokumente: ids });
      if (r.text) this._plMeldung(r.text);
      await this._laden();
      return true;
    }, { laeuft: "Wird gemerkt …", ok: "✓ Bleibt so", fehler: "✗ Ging nicht" });
  }

  async _plWiederZeigen(el) {
    return this._sp.speichern(el, async () => {
      const r = await this._ruf(DOMAIN, "paperless_aufraeumen", { aktion: "einbeziehen", befund: el.dataset.befund });
      if (r.text) this._plMeldung(r.text);
      await this._laden();
      return true;
    }, { laeuft: "…", ok: "✓ Zählt wieder", fehler: "✗ Ging nicht" });
  }

  // ------------------------------------------------------------------ Von Hand zuordnen (ab 1.16.0)
  // Unter „Ohne Korrespondent“: Dokumente markieren (einzeln, alle bzw. alle gefilterten), einen Korrespondenten aus
  // allen in Paperless suchen (pebs_assistent.paperless_liste mit namen) oder neu eingeben, „Zuordnen“. Eingetragen
  // wird vom peBs Assistenten (paperless_auftrag, aktion zuordnen, ab 1.44.0) – ohne zu überschreiben; das Ergebnis
  // steht dann als „Von Hand: …“ beim Befund, mit Rückgängig. Markierung, Filter und Suche stehen je Befund in
  // this._plHand und überstehen das Neuzeichnen; Häkchen, Tippen und Trefferliste ändern nur ihren Teil der Karte.

  get _plHandDa() {
    if (!this._plDa) return false;
    const o = this._hass?.services?.[ASSISTENT]?.paperless_auftrag?.fields?.aktion?.selector?.select?.options;
    if (!Array.isArray(o)) return true; // ohne Beschreibung des Dienstes: er sagt es dann selbst
    return o.some((x) => (x && typeof x === "object" ? x.value : x) === "zuordnen");
  }

  _plHandCfg(b) { return (b && b.aktion && PL_HAND[b.aktion.was]) || null; }

  _plHandBefund(bid) { return (this._d?.ordnung?.befunde || []).find((x) => x.id === bid) || null; }

  _plHandStand(bid) {
    if (!this._plHand) this._plHand = {};
    if (!this._plHand[bid]) this._plHand[bid] = { offen: false, wahl: new Set(), filter: "", suche: "", wert: null, fertig: new Map() };
    return this._plHand[bid];
  }

  _plHandOffen(b) {
    return !!(this._plHandCfg(b) && this._plHandDa && this._plHand?.[b.id]?.offen && (b.dokumente || []).length);
  }

  _plHandKnopf(b) {
    const cfg = this._plHandCfg(b);
    if (!cfg || !(b.dokumente || []).length) return "";
    if (!this._plHandDa) return `<span class="klein">Von Hand zuordnen braucht peBs Assistent ab 1.44.</span>`;
    const offen = this._plHandOffen(b);
    return `<button class="knopf flach${offen ? " an" : ""}" data-aktion="pl-hand-auf" data-befund="${esc(b.id)}" aria-expanded="${offen}" title="Dokumente markieren und einen ${esc(cfg.akk)} aus Paperless wählen oder neu anlegen"><ha-icon icon="${offen ? "mdi:close" : cfg.icon}"></ha-icon><span>${offen ? "Auswahl schließen" : "Von Hand zuordnen"}</span></button>`;
  }

  _plHandUmschalten(el) {
    const st = this._plHandStand(el.dataset.befund);
    st.offen = !st.offen;
    if (st.offen) this._plNamenLaden();
    this._render();
  }

  // Alle Korrespondenten (und Dokumenttypen) aus Paperless mit Zahl der Dokumente – gemerkt für 10 Minuten
  async _plNamenLaden(erzwingen = false) {
    if (!this._hass || this._plNamenLaedt) return;
    const alt = this._plNamen;
    if (!erzwingen && alt && Date.now() - alt.zeit < (alt.fehler ? 30000 : 600000)) return;
    this._plNamenLaedt = true;
    let neu;
    try {
      const r = await this._ruf(ASSISTENT, "paperless_liste", { namen: true });
      if (r.ok === false) throw new Error(r.fehler || "keine Antwort");
      neu = { zeit: Date.now(), korrespondenten: r.korrespondenten || [], dokumenttypen: r.dokumenttypen || [], fehler: "" };
    } catch (err) {
      neu = { korrespondenten: [], dokumenttypen: [], ...(alt || {}), zeit: Date.now(), fehler: String(err?.message || err) };
    }
    this._plNamen = neu;
    this._plNamenLaedt = false;
    for (const [bid, st] of Object.entries(this._plHand || {})) {
      if (!st.offen) continue;
      if (!st.wert) st.wert = this._plHandGenau(this._plHandCfg(this._plHandBefund(bid)), st.suche);
      this._plHandAuffrischen(bid, { treffer: true });
    }
  }

  _plHandListeNamen(cfg) { return (cfg && this._plNamen && this._plNamen[cfg.namen]) || []; }

  // Genau so (ohne Groß-/Kleinschreibung, Satzzeichen und Umlaut-Schreibweise) heißt schon einer: gleich gewählt
  _plHandGenau(cfg, text) {
    const t = String(text || "").trim();
    if (!cfg || !t) return null;
    const liste = this._plHandListeNamen(cfg);
    const x = liste.find((n) => plNorm(n.name) === plNorm(t)) || liste.find((n) => plFalt(n.name) === plFalt(t));
    return x ? { id: x.id, name: x.name, anzahl: x.anzahl, neu: false } : null;
  }

  // Angezeigte Dokumente (Filter: alle Wörter im Titel oder in der Kennung)
  _plHandSichtbar(b) {
    const st = this._plHandStand(b.id);
    const docs = b.dokumente || [];
    const f = plFalt(st.filter);
    if (!f) return docs;
    const woerter = f.split(" ");
    return docs.filter((d) => {
      const t = plFalt(`${d.titel || ""} ${d.id}`);
      return woerter.every((w) => t.includes(w));
    });
  }

  // Nach neuen Daten: Was nicht mehr im Befund steht, braucht kein ✓ mehr (kommt es zurück, etwa nach Rückgängig,
  // ist es wieder normal wählbar)
  _plHandAufraeumen() {
    for (const [bid, st] of Object.entries(this._plHand || {})) {
      const da = new Set(((this._plHandBefund(bid) || {}).dokumente || []).map((d) => d.id));
      for (const nr of [...st.fertig.keys()]) if (!da.has(nr)) st.fertig.delete(nr);
    }
  }

  _plHandMarkiert(b) {
    const st = this._plHandStand(b.id);
    return (b.dokumente || []).map((d) => d.id).filter((nr) => st.wahl.has(nr) && !st.fertig.has(nr));
  }

  // Was Claude zum „So lassen“ vorgeschlagen hat (neuester Auftrag zuerst): Kennung → Grund
  _plHandLassen(b) {
    const m = new Map();
    for (const x of this._plAuftraege(b)) {
      for (const s of (x.paperless_plan || {}).so_lassen || []) if (!m.has(s.paperless_id)) m.set(s.paperless_id, s.grund || "");
    }
    return m;
  }

  _plHandPanel(b) {
    if (!this._plHandOffen(b)) return "";
    const cfg = this._plHandCfg(b);
    const st = this._plHandStand(b.id);
    this._plNamenLaden(); // nur, wenn die Liste fehlt oder alt ist
    const bid = esc(b.id);
    const mehr = Math.max(0, (b.anzahl || 0) - (b.dokumente || []).length);
    return `<div class="pl-hand" data-pl-hand-panel="${bid}">
      <div class="pl-hand-schritt">1. Dokumente markieren</div>
      <input type="search" class="pl-hand-feld" data-pl-hand="filter" data-befund="${bid}" placeholder="Dokumente filtern (Titel)" value="${esc(st.filter)}" autocomplete="off" enterkeyhint="done">
      <label class="pl-hand-alle"><input type="checkbox" data-pl-hand="alle" data-befund="${bid}"><span data-pl-hand-alle="${bid}">Alle markieren</span></label>
      <ul class="pl-hand-liste" data-pl-hand-liste="${bid}">${this._plHandListe(b)}</ul>
      ${mehr ? `<div class="klein">… und ${mehr} weitere – sie stehen hier, sobald die ersten zugeordnet sind.</div>` : ""}
      <div class="pl-hand-schritt">2. ${esc(cfg.akk)} wählen</div>
      <input type="search" class="pl-hand-feld" data-pl-hand="suche" data-befund="${bid}" placeholder="Name suchen oder neu eingeben" value="${esc(st.suche)}" autocomplete="off" enterkeyhint="done">
      <div class="pl-hand-treffer" data-pl-hand-treffer="${bid}">${this._plHandTreffer(b)}</div>
      <div class="pl-hand-schritt">3. Zuordnen</div>
      <div class="pl-hand-fuss"><button class="knopf" data-aktion="pl-hand-zuordnen" data-befund="${bid}"><ha-icon icon="${cfg.icon}"></ha-icon><span>Zuordnen</span></button><span class="klein" data-pl-hand-stand="${bid}"></span></div>
    </div>`;
  }

  _plHandListe(b) {
    const st = this._plHandStand(b.id);
    const docs = this._plHandSichtbar(b);
    if (!docs.length) return `<li class="klein">${st.filter.trim() ? "Kein Titel passt zum Filter." : "Keine Dokumente."}</li>`;
    const lassen = this._plHandLassen(b);
    const basis = this._d?.ordnung?.url;
    return docs.map((d) => {
      const fertig = st.fertig.get(d.id);
      const url = d.url || (basis ? `${basis}/documents/${Number(d.id)}/details` : "");
      const lass = lassen.has(d.id) ? `<span class="klein pl-hand-grund">Claude: so lassen${lassen.get(d.id) ? ` – ${esc(lassen.get(d.id))}` : ""}</span>` : "";
      return `<li${fertig !== undefined ? ' class="fertig"' : ""}><label><input type="checkbox" data-pl-hand="dok" data-befund="${esc(b.id)}" value="${esc(String(d.id))}"${st.wahl.has(d.id) && fertig === undefined ? " checked" : ""}${fertig !== undefined ? " disabled" : ""}><span class="pl-hand-titel">${esc(d.titel || `#${d.id}`)}${d.datum ? ` <span class="klein">${esc(datum(d.datum))}</span>` : ""}${fertig !== undefined ? ` <span class="klein gruen">✓ ${esc(fertig)}</span>` : ""}${lass}</span></label>${url ? `<a class="pl-hand-link" href="${esc(url)}" target="_blank" rel="noopener" title="In Paperless öffnen"><ha-icon icon="mdi:open-in-new"></ha-icon></a>` : ""}</li>`;
    }).join("");
  }

  _plHandTreffer(b) {
    const cfg = this._plHandCfg(b);
    const st = this._plHandStand(b.id);
    const n = this._plNamen;
    const liste = this._plHandListeNamen(cfg);
    const bid = esc(b.id);
    let kopf = "";
    if (this._plNamenLaedt && !liste.length) kopf = `<div class="klein">${esc(cfg.mehrzahl)} werden aus Paperless geladen …</div>`;
    else if (n && n.fehler) kopf = `<div class="klein rot">${esc(cfg.mehrzahl)} nicht geladen (${esc(n.fehler)}) – ein Name geht trotzdem: Gibt es ihn schon, wird der vorhandene genommen.</div>`;
    const w = st.wert;
    if (w) {
      const zusatz = w.neu ? " – wird neu angelegt (Zuweisung „Automatisch“)" : w.anzahl !== undefined ? ` <span class="klein">· bisher ${w.anzahl} Dokument${w.anzahl === 1 ? "" : "e"}</span>` : "";
      return `${kopf}<div class="pl-hand-gewaehlt"><ha-icon icon="${w.neu ? "mdi:plus-circle-outline" : "mdi:check-circle-outline"}"></ha-icon><span><b>${esc(w.name)}</b>${zusatz}</span><button type="button" class="knopf flach" data-pl-hand="aendern" data-befund="${bid}"><span>Ändern</span></button></div>`;
    }
    const text = String(st.suche || "").trim();
    if (!text) return `${kopf}<div class="klein">${liste.length ? `Namen tippen – ${liste.length} ${esc(cfg.mehrzahl)} in Paperless.` : "Namen tippen."}</div>`;
    const treffer = plSuchen(liste, text);
    const zeige = treffer.slice(0, 8);
    let html = `${kopf}<div class="pl-hand-vorschlaege">`;
    html += zeige.map((x) => `<button type="button" class="pl-hand-k" data-pl-hand="wahl" data-befund="${bid}" data-nr="${esc(String(x.id))}"><b>${esc(x.name)}</b><span class="klein">${x.anzahl || 0} Dok.</span></button>`).join("");
    html += `<button type="button" class="pl-hand-k neu" data-pl-hand="neu" data-befund="${bid}"><ha-icon icon="mdi:plus"></ha-icon><span>„${esc(text.replace(/\s+/g, " ").slice(0, 128))}“ neu anlegen</span></button></div>`;
    if (treffer.length > zeige.length) html += `<div class="klein">${treffer.length - zeige.length} weitere – genauer tippen.</div>`;
    else if (!treffer.length) html += `<div class="klein">Kein ${esc(cfg.wort)} passt – neu anlegen oder anders schreiben.</div>`;
    return html;
  }

  // Teile des offenen Bereichs neu setzen, ohne die Karte neu zu zeichnen (Tastatur und Blickposition bleiben)
  _plHandAuffrischen(bid, teile = {}) {
    const root = this.shadowRoot;
    const b = this._plHandBefund(bid);
    const st = this._plHand?.[bid];
    if (!root || !b || !st || !st.offen) return;
    const cfg = this._plHandCfg(b);
    if (!cfg) return;
    const q = CSS.escape(bid);
    if (teile.liste) {
      const ul = root.querySelector(`[data-pl-hand-liste="${q}"]`);
      if (ul) ul.innerHTML = this._plHandListe(b);
    }
    if (teile.treffer) {
      const t = root.querySelector(`[data-pl-hand-treffer="${q}"]`);
      if (t) t.innerHTML = this._plHandTreffer(b);
    }
    const sichtbar = this._plHandSichtbar(b).filter((d) => !st.fertig.has(d.id));
    const drin = sichtbar.filter((d) => st.wahl.has(d.id)).length;
    const markiert = this._plHandMarkiert(b).length;
    const alle = root.querySelector(`input[data-pl-hand="alle"][data-befund="${q}"]`);
    if (alle) {
      alle.checked = sichtbar.length > 0 && drin === sichtbar.length;
      alle.indeterminate = drin > 0 && drin < sichtbar.length;
      alle.disabled = !sichtbar.length;
    }
    const alleText = root.querySelector(`[data-pl-hand-alle="${q}"]`);
    if (alleText) alleText.textContent = `${st.filter.trim() ? `Alle ${sichtbar.length} angezeigten markieren` : "Alle markieren"} · ${markiert} von ${(b.dokumente || []).length} markiert`;
    const stand = root.querySelector(`[data-pl-hand-stand="${q}"]`);
    if (stand) {
      stand.textContent = !markiert ? "Erst oben Dokumente markieren."
        : !st.wert ? `${markiert} markiert – jetzt einen ${cfg.akk} wählen.`
          : `${markiert} Dokument${markiert === 1 ? "" : "e"} → „${st.wert.name}“${st.wert.neu ? " (neu)" : ""}`;
    }
    const knopf = root.querySelector(`button[data-aktion="pl-hand-zuordnen"][data-befund="${q}"]`);
    if (knopf) knopf.classList.toggle("aus", !(markiert && st.wert));
  }

  // Ändern sich Auswahl oder Wahl, gilt ein alter Grund am Knopf („✗ Nichts markiert“) nicht mehr
  _plHandFehlerWeg(bid) {
    const knopf = this.shadowRoot.querySelector(`button[data-aktion="pl-hand-zuordnen"][data-befund="${CSS.escape(bid)}"]`);
    const s = this.__sp?.stand;
    if (knopf && s && s.phase === "fehler" && knopf._pebsSp && knopf._pebsSp.merkmal === s.merkmal) this.__sp.beenden();
  }

  // Häkchen: ein Dokument oder „Alle markieren“ (nur die angezeigten)
  _plHandAenderung(ev) {
    const el = ev.target;
    const art = el?.dataset?.plHand;
    if (art !== "dok" && art !== "alle") return;
    const bid = el.dataset.befund;
    const b = this._plHandBefund(bid);
    if (!b) return;
    const st = this._plHandStand(bid);
    if (art === "dok") {
      const nr = Number(el.value);
      if (el.checked) st.wahl.add(nr);
      else st.wahl.delete(nr);
    } else {
      for (const d of this._plHandSichtbar(b)) {
        if (st.fertig.has(d.id)) continue;
        if (el.checked) st.wahl.add(d.id);
        else st.wahl.delete(d.id);
      }
      this.shadowRoot.querySelectorAll(`input[data-pl-hand="dok"][data-befund="${CSS.escape(bid)}"]`).forEach((c) => {
        if (!c.disabled) c.checked = st.wahl.has(Number(c.value));
      });
    }
    this._plHandFehlerWeg(bid);
    this._plHandAuffrischen(bid);
  }

  // Tippen: Filter der Dokumente bzw. Suche nach dem Namen (ein genau getippter vorhandener ist gleich gewählt)
  _plHandEingabe(ev) {
    const el = ev.target;
    const art = el?.dataset?.plHand;
    if (art !== "filter" && art !== "suche") return;
    const bid = el.dataset.befund;
    const b = this._plHandBefund(bid);
    if (!b) return;
    const st = this._plHandStand(bid);
    if (art === "filter") {
      st.filter = el.value;
      this._plHandAuffrischen(bid, { liste: true });
      return;
    }
    st.suche = el.value;
    if (st.wert && plFalt(st.wert.name) !== plFalt(st.suche)) st.wert = null;
    if (!st.wert) st.wert = this._plHandGenau(this._plHandCfg(b), st.suche);
    this._plHandFehlerWeg(bid);
    this._plHandAuffrischen(bid, { treffer: true });
  }

  // Treffer antippen, „… neu anlegen“ oder „Ändern“
  _plHandKlick(ev) {
    const el = ev.target?.closest?.("[data-pl-hand]");
    const art = el?.dataset?.plHand;
    if (art !== "wahl" && art !== "neu" && art !== "aendern") return;
    const bid = el.dataset.befund;
    const b = this._plHandBefund(bid);
    const cfg = this._plHandCfg(b);
    if (!b || !cfg) return;
    const st = this._plHandStand(bid);
    if (art === "wahl") {
      const x = this._plHandListeNamen(cfg).find((n) => String(n.id) === el.dataset.nr);
      if (!x) return;
      st.wert = { id: x.id, name: x.name, anzahl: x.anzahl, neu: false };
      st.suche = x.name;
    } else if (art === "neu") {
      const name = String(st.suche || "").trim().replace(/\s+/g, " ").slice(0, 128);
      if (!name) return;
      st.wert = this._plHandGenau(cfg, name) || { id: null, name, neu: true };
      st.suche = st.wert.name;
    } else {
      st.wert = null;
      st.suche = "";
    }
    const feld = this.shadowRoot.querySelector(`input[data-pl-hand="suche"][data-befund="${CSS.escape(bid)}"]`);
    if (feld) {
      feld.value = st.suche;
      if (art === "aendern") feld.focus();
    }
    this._plHandFehlerWeg(bid);
    this._plHandAuffrischen(bid, { treffer: true });
  }

  // Während in einem Feld von „Von Hand zuordnen“ getippt wird, wartet das Neuzeichnen (sonst ginge die Tastatur zu);
  // nach dem Verlassen des Felds holt die Karte es nach – kurz verzögert, damit ein Tipp auf einen Treffer noch zählt.
  _plHandTippt() {
    const el = this.shadowRoot?.activeElement;
    if (!el || el.localName !== "input" || el.type !== "search" || !el.dataset?.plHand) return false;
    if (!this._plNachTippen) {
      this._plNachTippen = true;
      el.addEventListener("blur", () => setTimeout(() => {
        this._plNachTippen = false;
        this._render();
      }, 300), { once: true });
    }
    return true;
  }

  async _plHandZuordnen(el) {
    const bid = el.dataset.befund;
    const b = this._plHandBefund(bid);
    const cfg = this._plHandCfg(b);
    if (!b || !cfg) return undefined;
    const st = this._plHandStand(bid);
    const ids = this._plHandMarkiert(b);
    if (!ids.length) return this._sp.speichern(el, async () => "Erst oben Dokumente markieren.", { fehler: "✗ Nichts markiert" });
    if (!st.wert) return this._sp.speichern(el, async () => `Erst einen ${cfg.akk} wählen oder einen neuen Namen eingeben.`, { fehler: `✗ Kein ${cfg.wort}` });
    const w = st.wert;
    const n = ids.length;
    const frage = `${n} Dokument${n === 1 ? "" : "e"} ${cfg.dem} „${w.name}“ zuordnen?`
      + (w.neu ? `\n\n„${w.name}“ wird in Paperless neu angelegt (Zuweisung „Automatisch“) – gibt es ihn anders geschrieben schon, wird der vorhandene genommen.` : "")
      + `\n\nDokumente, die inzwischen einen anderen ${cfg.akk} haben, bleiben so. „Rückgängig“ steht danach beim Befund.`;
    if (!confirm(frage)) return undefined;
    return this._sp.speichern(el, async () => {
      const r = await this._ruf(ASSISTENT, "paperless_auftrag", {
        aktion: "zuordnen", was: b.aktion.was, dokumente: ids, [cfg.feld]: w.id ? `#${w.id}` : w.name, anlegen: !!w.neu,
        herkunft: HERKUNFT, schluessel: `pl-${b.id}`, titel: `Paperless aufräumen: ${b.titel}`, kontext: `${b.titel}: ${b.text}`,
        pfad: `${window.location.pathname}${window.location.search}`.slice(0, 300),
      });
      if ((r.geaendert || []).length || (r.uebersprungen || []).length) this._plHandNachher(st, r);
      if (!r.ok) return r.fehler || false;
      this._plMeldung(`✓ ${r.text || "Zugeordnet."}`);
      await this._plFragenLaden();
      return true;
    }, { laeuft: "Wird zugeordnet …", ok: "✓ Zugeordnet", fehler: "✗ Nicht zugeordnet" });
  }

  // Nach dem Zuordnen: Zugeordnetes mit ✓ zeigen, Auswahl leeren, Paperless gleich neu prüfen (sonst ~20 s später)
  _plHandNachher(st, r) {
    for (const nr of r.geaendert || []) {
      st.wahl.delete(nr);
      st.fertig.set(nr, r.name || st.wert?.name || "");
    }
    if ((r.geaendert || []).length) {
      st.wert = null;
      st.suche = "";
    }
    if ((r.angelegt || []).length) this._plNamen = null; // der neue gehört jetzt zur Liste
    this._ruf(DOMAIN, "paperless_pruefen", {}).catch(() => {}).then(() => this._laden());
  }

  // Unbenutzte Tags und Typen: je Eintrag Löschen und Behalten, dazu Alle löschen
  _plLeer(b) {
    const art = (e) => (e.art === "tag" ? "Tag" : "Dokumenttyp");
    const knopf = (e, aktion, text, flach = true) => `<button class="knopf${flach ? " flach" : ""}" data-aktion="pl-leer" data-pl="${aktion}" data-art="${esc(e.art)}" data-pid="${esc(e.id)}" data-name="${esc(e.name)}"><span>${text}</span></button>`;
    return `<ul class="pl-leer">${b.eintraege.map((e) => `<li><span><b>${esc(e.name)}</b> <span class="klein">${art(e)}</span></span><span class="knoepfe klein">${knopf(e, "loeschen", "Löschen")}${knopf(e, "behalten", "Behalten")}</span></li>`).join("")}</ul>
      ${b.eintraege.length > 1 ? `<div class="knoepfe klein"><button class="knopf flach" data-aktion="pl-leer" data-pl="alle"><ha-icon icon="mdi:delete-sweep-outline"></ha-icon><span>Alle löschen</span></button></div>` : ""}`;
  }

  _plVerwaltet(o) {
    const u = o.unbenutzt || {};
    const art = (e) => (e.art === "tag" ? "Tag" : "Dokumenttyp");
    const teile = [];
    this._offenMerken();
    const block = (key, titel, inhalt) => `<details class="pl-details" data-hilfe="${key}"${this._hilfeOffen.has(key) ? " open" : ""}><summary>${titel}</summary>${inhalt}</details>`;
    if ((u.vorbereitet || []).length) teile.push(`<div class="klein">Zählen nicht als unbenutzt (vorbereitet): ${u.vorbereitet.map((v) => `<b>${esc(v.name)}</b> (${art(v)}) – ${esc(v.grund)}`).join(" · ")}</div>`);
    if ((u.behalten || []).length) teile.push(block("pl-behalten", `Bewusst behalten (${u.behalten.length})`, `<ul class="pl-leer">${u.behalten.map((e) => `<li><span><b>${esc(e.name || e.id)}</b> <span class="klein">${art(e)}${e.zeit ? ` · seit ${datum(e.zeit)}` : ""}</span></span><span class="knoepfe klein"><button class="knopf flach" data-aktion="pl-leer" data-pl="nicht_behalten" data-art="${esc(e.art)}" data-pid="${esc(e.id)}" data-name="${esc(e.name || "")}"><span>Nicht mehr behalten</span></button></span></li>`).join("")}</ul>`));
    if ((o.geloescht || []).length) teile.push(block("pl-geloescht", `Zuletzt gelöscht (${o.geloescht.length})`, `<ul class="pl-leer">${o.geloescht.map((e) => `<li><span><b>${esc(e.name)}</b> <span class="klein">${art(e)}${e.zeit ? ` · ${datum(e.zeit)}` : ""}</span></span><span class="knoepfe klein"><button class="knopf flach" data-aktion="pl-leer" data-pl="wiederherstellen" data-art="${esc(e.art)}" data-pid="${esc(e.id)}" data-name="${esc(e.name || "")}"><ha-icon icon="mdi:restore"></ha-icon><span>Wiederherstellen</span></button></span></li>`).join("")}</ul>`));
    const aus = Object.entries(o.ausnahmen || {}).filter(([, ids]) => (ids || []).length);
    if (aus.length) teile.push(block("pl-gelassen", `Bewusst so gelassen (${aus.reduce((n, [, ids]) => n + ids.length, 0)})`, `<ul class="pl-leer">${aus.map(([bid, ids]) => `<li><span><b>${esc(BEFUND_NAMEN[bid] || bid)}</b> <span class="klein">${ids.length} Dokument${ids.length === 1 ? "" : "e"}</span></span><span class="knoepfe klein"><button class="knopf flach" data-aktion="pl-wieder" data-befund="${esc(bid)}"><span>Wieder zeigen</span></button></span></li>`).join("")}</ul>`));
    return teile.length ? `<div class="pl-verwaltet">${teile.join("")}</div>` : "";
  }

  async _plUnbenutzt(el) {
    const aktion = el.dataset.pl;
    const daten = aktion === "alle" ? { alle: true } : { art: el.dataset.art, id: Number(el.dataset.pid), name: el.dataset.name || "" };
    const name = el.dataset.name ? `„${el.dataset.name}“` : "";
    if (aktion === "behalten" || aktion === "nicht_behalten") {
      return this._sp.speichern(el, async () => {
        const r = await this._ruf(DOMAIN, "paperless_aufraeumen", { aktion, ...daten });
        if (r.text) this._plMeldung(r.text);
        await this._laden();
        return true;
      }, { laeuft: "…", ok: aktion === "behalten" ? "✓ Bleibt" : "✓ Zählt wieder", fehler: "✗ Ging nicht" });
    }
    if (aktion === "wiederherstellen") {
      return this._sp.speichern(el, async () => {
        const r = await this._ruf(DOMAIN, "paperless_aufraeumen", { aktion, ...daten });
        if (r.text) this._plMeldung(r.text);
        await this._laden();
        return r.ok !== false;
      }, { laeuft: "Wird wiederhergestellt …", ok: "✓ Wieder da", fehler: "✗ Nicht wiederhergestellt" });
    }
    // Löschen (einer oder alle): erst frisch prüfen lassen, dann mit Rückfrage
    let plan = null;
    await this._sp.speichern(el, async () => {
      plan = await this._ruf(DOMAIN, "paperless_aufraeumen", { aktion: "pruefen", ...daten });
      const geht = (plan.ergebnisse || []).filter((x) => x.loeschbar);
      if (!geht.length) return plan.text || "Lässt sich nicht löschen.";
      return null; // gleich kommt die Rückfrage
    }, { laeuft: "Wird geprüft …", fehler: "✗ Geht nicht" });
    const geht = (plan?.ergebnisse || []).filter((x) => x.loeschbar);
    if (!geht.length) return undefined;
    const bleibt = (plan.ergebnisse || []).filter((x) => !x.loeschbar);
    const frage = `${aktion === "alle" ? geht.map((x) => `„${x.name}“`).join(", ") : name} in Paperless löschen?\n\nGeprüft: kein Dokument, keine Ansicht, Mailregel oder kein Workflow nutzt ${geht.length === 1 ? "ihn" : "sie"}. Unter „Zuletzt gelöscht“ lässt ${geht.length === 1 ? "er sich" : "sich jeder"} wiederherstellen (Name, Farbe, Zuweisungsregel).${bleibt.length ? `\n\nBleibt: ${bleibt.map((x) => `„${x.name}“ (${x.grund})`).join("; ")}` : ""}`;
    if (!confirm(frage)) return undefined;
    return this._sp.speichern(el, async () => {
      const r = await this._ruf(DOMAIN, "paperless_aufraeumen", { aktion: "loeschen", ...daten });
      if (r.text) this._plMeldung(r.text);
      await this._laden();
      return (r.ergebnisse || []).some((x) => x.geloescht) ? true : (r.text || false);
    }, { laeuft: "Wird gelöscht …", ok: "✓ Gelöscht", fehler: "✗ Nicht gelöscht" });
  }

  // ------------------------------------------------------------------ Tab: Fristen

  _tab_fristen() {
    const d = this._d; const fr = d.fristen || [];
    const heute = new Date().toISOString().slice(0, 10);
    let teil = `${this._zeitleiste(fr)}<div class="liste-tab">${fr.map((f) => `<div class="frist-zeile ${f.datum < heute ? "vorbei" : ""} ${f.wichtig ? "wichtig" : ""}"><div class="f-datum">${datum(f.datum)}<small>${f.datum >= heute ? `in ${tageBis(f.datum)} Tagen` : "vorbei"}</small></div>
      <div><ha-icon icon="${BEREICH_ICON[f.bereich] || "mdi:calendar"}"></ha-icon> <b>${esc(f.titel)}</b>${f.text ? `<div class="klein">${esc(f.text)}</div>` : ""}${PebsWeitergeben.knoepfe(this, { id: `frist:${f.datum}:${f.titel}`, titel: `Frist ${datum(f.datum)}: ${f.titel}`, aufgabe: f.titel, text: f.text || "", frist: String(f.datum || "").slice(0, 10), quelle: HERKUNFT, tags: ["Haus"] }, { kompakt: true })}</div></div>`).join("") || `<div class="leer klein">Keine Fristen.</div>`}</div>
      <div class="klein">Alle Fristen stehen auch im Kalender „peBs Strom &amp; Wasser Fristen“.</div>`;
    const docs = d.dokumente || [];
    if (d.finanzguru) teil += `<div class="klein">Finanzguru-Export: ${esc(d.finanzguru.datei || "")} vom ${datum(d.finanzguru.stand)} · ${d.finanzguru.buchungen || 0} Buchungen aus ${(d.finanzguru.konten || []).length} Konten – Grundsteuer, Rundfunk, Wasser, Strom und Einspeisung laut Konto.</div>`;
    if (docs.length) teil += `<h3>Gefundene Unterlagen (${docs.length})</h3>${this._tabelle(["Dokument", "Datum", "Art", "Quelle"], docs.slice(0, 80).map((x) => [x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener">${esc(x.titel || x.id)}</a>` : esc(x.titel || x.id), datum(x.datum), esc((x.arten || []).join(", ")), esc(x.quelle)]))}`;
    return teil;
  }

  _drucken() {
    const d = this._d; if (!d) return;
    const k = d.kennzahlen || {};
    const fakten = [["Strompreis", ct(k.strompreis_ct)], ["Lieferant", k.lieferant || "–"], ["Stromkosten/Jahr", eur0(k.strom_kosten_jahr)], ["Wasser/Jahr", eur0(k.wasser_kosten_jahr)], ["Grundsteuer/Jahr", eur0(k.grundsteuer_jahr)], ["Hauskosten/Monat", eur0(k.hauskosten_monat)]];
    const hs = (d.hinweise || []).filter((h) => h.offen && HAUS_BEREICHE.includes(h.bereich)).map((h) => `<li><b>${esc(SCHWERE_TEXT[h.schwere] || "")}:</b> ${esc(h.titel)}${h.frist ? ` (bis ${datum(h.frist)})` : ""}</li>`).join("");
    const fr = (d.fristen || []).map((f) => `<tr><td>${datum(f.datum)}</td><td>${esc(f.titel)}</td></tr>`).join("");
    const vs = (d.strom?.vertraege || []).map((v) => `<tr><td>${esc(v.lieferant)}</td><td>${esc(v.tarif || "")}</td><td>${datum(v.von)} – ${v.bis ? datum(v.bis) : "laufend"}</td><td>${ct(v.ap_ct_brutto)}</td></tr>`).join("");
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Strom, Wasser & Haus</title><style>body{font:12px system-ui,sans-serif;margin:24px}table{border-collapse:collapse;width:100%;margin-bottom:12px}td,th{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left}h1{font-size:18px}h2{font-size:14px;margin-top:18px}</style></head><body>
      <h1>Strom, Wasser &amp; Haus – Stand ${datum(d.stand)}</h1><table>${fakten.map(([a, b]) => `<tr><th>${a}</th><td>${b}</td></tr>`).join("")}</table>
      <h2>Offene Hinweise</h2><ul>${hs}</ul><h2>Fristen</h2><table>${fr}</table><h2>Stromverträge</h2><table><tr><th>Lieferant</th><th>Tarif</th><th>Zeitraum</th><th>Arbeitspreis</th></tr>${vs}</table></body></html>`);
    w.document.close();
    w.focus();
    w.print();
  }

  // ------------------------------------------------------------------ Stil

  _css() {
    const dunkel = this._dunkel;
    return `
      :host { display: block; --ink: var(--primary-text-color, ${dunkel ? "#efefef" : "#191919"}); --ink2: var(--secondary-text-color, ${dunkel ? "#9c9c9c" : "#666666"});
        --gitter: ${dunkel ? "#303030" : "#e7e7e7"}; --basis: ${dunkel ? "#474747" : "#c2c2c2"}; --flaeche: var(--card-background-color, ${dunkel ? "#191919" : "#ffffff"});
        --rand: ${dunkel ? "rgba(255,255,255,.10)" : "rgba(11,11,11,.10)"}; --akzent: var(--primary-color, #257de0); }
      ha-card { padding: 12px 16px 8px; position: relative; color: var(--ink); }
      .kopf { display: flex; justify-content: space-between; align-items: flex-start; gap: 8px; }
      .titel { font-size: 20px; font-weight: 600; }
      .unter { color: var(--ink2); font-size: 12px; margin: 2px 0 8px; }
      .warn { color: ${STATUS_FARBE.hoch}; }
      .knoepfe { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; }
      .knopf { display: inline-flex; align-items: center; gap: 4px; border: 1px solid var(--akzent); background: var(--akzent); color: var(--text-primary-color, #fff); border-radius: 18px; padding: 5px 12px; font: inherit; font-size: 13px; cursor: pointer; }
      .knopf.flach { background: transparent; color: var(--akzent); border-color: var(--rand); }
      .knopf ha-icon { --mdc-icon-size: 18px; }
      .knopf.dreht ha-icon { animation: drehen 1s linear infinite; } @keyframes drehen { to { transform: rotate(360deg); } }
      .tabs { display: flex; gap: 4px; overflow-x: auto; padding: 4px 0 8px; border-bottom: 1px solid var(--rand); scrollbar-width: thin; }
      .tab { display: inline-flex; align-items: center; gap: 4px; border: 0; background: transparent; color: var(--ink2); padding: 6px 10px; border-radius: 16px; cursor: pointer; white-space: nowrap; font: inherit; font-size: 13px; }
      .tab.an { background: color-mix(in srgb, var(--akzent) 14%, transparent); color: var(--akzent); font-weight: 600; }
      .tab ha-icon { --mdc-icon-size: 18px; }
      .inhalt { padding-top: 8px; }
      .meldung { background: color-mix(in srgb, var(--akzent) 12%, transparent); padding: 6px 10px; border-radius: 8px; margin-top: 8px; font-size: 13px; }
      .fuss { color: var(--ink2); font-size: 11px; padding-top: 10px; text-align: center; }
      h3 { font-size: 15px; margin: 18px 0 6px; } h4 { font-size: 13px; margin: 6px 0 4px; }
      p { font-size: 13px; }
      .leer { padding: 24px; text-align: center; color: var(--ink2); } .leer.klein { padding: 8px; font-size: 13px; }
      .klein, small { font-size: 12px; color: var(--ink2); }
      .kacheln { display: grid; grid-template-columns: repeat(auto-fill, minmax(155px, 1fr)); gap: 8px; }
      .kachel { border: 1px solid var(--rand); border-radius: 12px; padding: 10px; position: relative; }
      .kachel.klick { cursor: pointer; } .kachel.klick:hover { border-color: var(--akzent); }
      .kachel ha-icon { position: absolute; right: 8px; top: 8px; color: var(--ink2); --mdc-icon-size: 18px; }
      .k-titel { font-size: 12px; color: var(--ink2); padding-right: 22px; } .k-wert { font-size: 20px; font-weight: 600; margin: 2px 0; font-variant-numeric: tabular-nums; } .k-unter { font-size: 11px; color: var(--ink2); }
      .zwei { display: grid; grid-template-columns: repeat(auto-fit, minmax(300px, 1fr)); gap: 10px; }
      .karte { border: 1px solid var(--rand); border-radius: 12px; padding: 8px 10px; margin: 6px 0; }
      .diagramm { display: block; max-width: 100%; overflow: visible; }
      .diagramm text { font-family: system-ui, -apple-system, "Segoe UI", sans-serif; }
      .gitter { stroke: var(--gitter); stroke-width: 1; } .basis { stroke: var(--basis); stroke-width: 1; } .heute { stroke: ${STATUS_FARBE.hoch}; stroke-width: 1; stroke-dasharray: 3 3; }
      .achse { fill: var(--ink2); font-size: 11px; font-variant-numeric: tabular-nums; } .wert { fill: var(--ink); font-size: 11px; font-variant-numeric: tabular-nums; }
      .innen { fill: #fff; font-size: 11px; font-weight: 600; }
      .referenz { fill: none; stroke-width: 2; stroke-dasharray: 5 4; }
      .spanne { stroke: var(--ink2); stroke-width: 1.2; }
      .ring { stroke: var(--flaeche); stroke-width: 2; }
      .legende { display: flex; flex-wrap: wrap; gap: 4px 12px; font-size: 12px; margin: 6px 0; color: var(--ink2); }
      .legende i { display: inline-block; width: 10px; height: 10px; border-radius: 3px; margin-right: 5px; vertical-align: -1px; }
      .tooltip { position: absolute; z-index: 5; max-width: 260px; background: var(--flaeche); color: var(--ink); border: 1px solid var(--rand); border-radius: 8px; padding: 6px 8px; font-size: 12px; box-shadow: 0 2px 8px rgba(0,0,0,.18); pointer-events: none; }
      .tooltip i, .pebs-mk-inhalt i { display: inline-block; width: 8px; height: 8px; border-radius: 2px; margin-right: 4px; }
      section { margin-bottom: 10px; }
      details summary { cursor: pointer; color: var(--akzent); font-size: 12px; margin: 4px 0; }
      details.tabelle { overflow-x: auto; }
      details.b-alle { margin-top: 2px; } details.b-alle > summary { margin: 2px 0; }
      table { border-collapse: collapse; width: 100%; font-size: 12px; } th, td { text-align: left; padding: 3px 6px; border-bottom: 1px solid var(--rand); vertical-align: top; }
      td.zahl, th.zahl { text-align: right; font-variant-numeric: tabular-nums; }
      .fakten th { color: var(--ink2); font-weight: 400; width: 38%; } .fakten td { font-variant-numeric: tabular-nums; }
      .schwere { display: inline-flex; align-items: center; gap: 3px; font-size: 11px; font-weight: 600; color: var(--f); border: 1px solid var(--f); border-radius: 10px; padding: 0 6px 0 3px; white-space: nowrap; }
      .schwere ha-icon { --mdc-icon-size: 14px; } ha-icon.bereich { --mdc-icon-size: 16px; color: var(--ink2); }
      .chip { font-size: 11px; border-radius: 10px; padding: 0 6px; border: 1px solid var(--rand); color: var(--ink2); white-space: nowrap; }
      .befund { border: 1px solid var(--rand); border-radius: 12px; padding: 8px 10px; margin: 6px 0; }
      .pl-leiste { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 2px 0 6px; }
      .pl-aktion { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; margin: 8px 0 2px; }
      .pl-aktion .knopf[disabled] { opacity: .55; cursor: default; }
      .knopf.aus { opacity: .55; } .knopf.aus:is(.pebs-sp-ok, .pebs-sp-fehler) { opacity: 1; } .knopf.flach.an { background: color-mix(in srgb, var(--akzent) 14%, transparent); }
      .pl-hand { border: 1px solid var(--rand); border-radius: 10px; padding: 8px 10px; margin: 8px 0; background: color-mix(in srgb, var(--akzent) 3%, transparent); }
      .pl-hand-schritt { font-size: 13px; font-weight: 600; margin: 10px 0 4px; } .pl-hand-schritt:first-child { margin-top: 0; }
      .pl-hand-feld { width: 100%; margin: 2px 0 6px; padding: 7px 8px; font-size: 14px; }
      .pl-hand-alle { display: flex; align-items: center; gap: 8px; font-size: 13px; padding: 4px 0; cursor: pointer; }
      ul.pl-hand-liste { list-style: none; padding: 0; margin: 0 0 4px; max-height: 360px; overflow-y: auto; border-top: 1px solid var(--rand); }
      ul.pl-hand-liste li { display: flex; align-items: flex-start; gap: 6px; border-bottom: 1px dashed var(--rand); }
      ul.pl-hand-liste li.fertig { opacity: .6; }
      ul.pl-hand-liste label { flex: 1; min-width: 0; display: flex; gap: 8px; align-items: flex-start; padding: 6px 0; cursor: pointer; font-size: 13px; }
      .pl-hand input[type="checkbox"] { width: 18px; height: 18px; margin: 1px 0 0; flex: none; accent-color: var(--akzent); }
      .pl-hand-titel { min-width: 0; overflow-wrap: anywhere; } .pl-hand-grund { display: block; }
      .pl-hand-link { flex: none; padding: 6px 2px; color: var(--ink2); } .pl-hand-link ha-icon { --mdc-icon-size: 16px; }
      .pl-hand-vorschlaege { display: flex; flex-direction: column; gap: 4px; margin: 2px 0 4px; }
      .pl-hand-k { display: flex; justify-content: space-between; align-items: center; gap: 8px; width: 100%; text-align: left; border: 1px solid var(--rand); background: var(--flaeche); color: var(--ink); border-radius: 8px; padding: 7px 10px; font: inherit; font-size: 13px; cursor: pointer; }
      .pl-hand-k:hover { border-color: var(--akzent); } .pl-hand-k ha-icon { --mdc-icon-size: 18px; }
      .pl-hand-k.neu { justify-content: flex-start; color: var(--akzent); border-style: dashed; }
      .pl-hand-gewaehlt { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; padding: 6px 10px; border-radius: 8px; background: color-mix(in srgb, ${STATUS_FARBE.gut} 12%, transparent); font-size: 13px; }
      .pl-hand-gewaehlt > ha-icon { color: ${STATUS_FARBE.gut}; --mdc-icon-size: 20px; } .pl-hand-gewaehlt > span { flex: 1; min-width: 0; }
      .pl-hand-fuss { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
      .pl-auftrag.hand { border-left-color: ${STATUS_FARBE.gut}; } .pl-auftrag.hand .pl-kopf > ha-icon { color: ${STATUS_FARBE.gut}; }
      .pl-hinweis { margin: 6px 0; color: var(--ink2); }
      .pl-panel { margin: 6px 0; }
      .pl-auftrag { border-left: 3px solid var(--akzent); background: color-mix(in srgb, var(--akzent) 5%, transparent); border-radius: 8px; padding: 6px 10px; margin: 6px 0; font-size: 13px; }
      .pl-auftrag.laeuft { border-left-color: ${STATUS_FARBE.mittel}; }
      .pl-kopf { display: flex; gap: 8px; align-items: flex-start; } .pl-kopf > ha-icon { color: var(--akzent); --mdc-icon-size: 20px; }
      .pl-antwort { margin: 6px 0 4px; white-space: pre-wrap; }
      .pl-details { margin: 4px 0; } .pl-details summary { cursor: pointer; font-size: 13px; }
      .pl-details li.zurueck { opacity: .6; } .pl-details li.grau { color: var(--ink2); } .pl-details li.rot, .rot { color: ${STATUS_FARBE.hoch}; }
      .pl-vorschlaege { margin: 6px 0; } .pl-vorschlaege li { margin: 4px 0 6px; }
      .gruen { color: ${STATUS_FARBE.gut}; }
      ul.pl-leer { list-style: none; padding: 0; margin: 6px 0; } ul.pl-leer li { display: flex; justify-content: space-between; align-items: center; gap: 8px; flex-wrap: wrap; padding: 3px 0; border-bottom: 1px dashed var(--rand); }
      .pl-verwaltet { margin: 8px 0; }
      .befund.pl-fertig .b-kopf > ha-icon { color: ${STATUS_FARBE.gut}; --mdc-icon-size: 20px; }
      .befund.erledigt { opacity: .65; }
      ul.gruppen li { margin: 4px 0 8px; } .zusammen { display: flex; gap: 6px; flex-wrap: wrap; align-items: center; margin-top: 4px; }
      .zusammen select { max-width: 100%; } .zusammen .knopf[disabled] { opacity: .6; cursor: progress; }
      .b-kopf { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; } .befund p { margin: 6px 0; font-size: 13px; }
      .b-zahlen { display: flex; gap: 10px; flex-wrap: wrap; font-size: 12px; margin-top: 4px; }
      .spar { color: ${dunkel ? "#53c556" : "#006c10"}; font-weight: 600; } .rauf { color: ${STATUS_FARBE.hoch}; } .runter { color: ${dunkel ? "#53c556" : "#006c10"}; } .frist { color: var(--akzent); } .seit { color: var(--ink2); }
      .quellen { font-size: 11px; color: var(--ink2); margin: 4px 0; } .quellen a, a { color: var(--akzent); cursor: pointer; text-decoration: none; }
      .antwort { font-size: 12px; color: var(--ink2); margin: 4px 0; } .antwort ha-icon { --mdc-icon-size: 14px; }
      .knoepfe.klein .knopf { font-size: 12px; padding: 3px 9px; }
      details.notiz { display: inline-block; } details.notiz textarea { width: 100%; min-width: 220px; }
      select, input, textarea { font: inherit; font-size: 13px; padding: 4px 6px; border: 1px solid var(--rand); border-radius: 6px; background: var(--flaeche); color: var(--ink); box-sizing: border-box; }
      .vertrag { border: 1px solid var(--rand); border-radius: 12px; margin: 6px 0; }
      .v-kopf { display: flex; gap: 10px; align-items: center; padding: 8px 10px; cursor: pointer; }
      .kat { width: 6px; align-self: stretch; border-radius: 3px; flex: none; }
      .v-name { flex: 1; min-width: 0; } .v-name b { display: block; } .v-unter { font-size: 12px; color: var(--ink2); }
      .v-rechts { display: flex; gap: 6px; align-items: center; } .v-detail { padding: 0 10px 10px 26px; }
      ul.klein { padding-left: 18px; margin: 4px 0; } ul.tipps li, ol.schritte-liste li { margin: 4px 0; font-size: 13px; }
      .formular { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 6px 10px; margin: 8px 0; font-size: 12px; }
      .formular label { display: flex; flex-direction: column; gap: 2px; color: var(--ink2); } .formular label.zeile { flex-direction: row; align-items: center; gap: 6px; }
      .formular .knoepfe, .formular .ergebnis { grid-column: 1 / -1; } .formular.reihe { align-items: end; }
      .ergebnis table { max-width: 520px; }
      .hinweis { font-size: 12px; color: var(--ink); background: color-mix(in srgb, var(--akzent) 8%, transparent); border-radius: 8px; padding: 6px 10px; margin: 6px 0; }
      .wissen { border: 1px solid var(--rand); border-radius: 12px; padding: 8px 10px; margin: 6px 0; } .wissen p { margin: 4px 0; }
      .schritte { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; } .schritt { border: 1px solid var(--rand); border-radius: 12px; padding: 8px 10px; } .schritt p { margin: 4px 0; }
      .fortschritt { display: flex; align-items: center; gap: 10px; margin: 4px 0 8px; font-size: 13px; } .balken { flex: 1; height: 10px; border-radius: 5px; background: var(--gitter); overflow: hidden; } .balken i { display: block; height: 100%; border-radius: 5px; }
      .liste-tab { margin: 6px 0; }
      .frist-zeile { display: flex; gap: 12px; padding: 8px 4px; border-bottom: 1px solid var(--rand); } .frist-zeile.vorbei { opacity: .55; }
      .frist-zeile.wichtig .f-datum { color: var(--akzent); font-weight: 600; } .frist-zeile ha-icon { --mdc-icon-size: 16px; color: var(--ink2); }
      .f-datum { min-width: 86px; font-variant-numeric: tabular-nums; } .f-datum small { display: block; }
      details.neu { margin: 10px 0; }
      @media print { .tabs, .knoepfe, details.neu, form, details.pebs-hilfe { display: none; } }
      details.pebs-hilfe { border: 1px dashed var(--divider-color); border-radius: 10px; padding: 6px 10px; margin: 8px 0; }
      details.pebs-hilfe > summary { cursor: pointer; list-style: none; display: flex; gap: 6px; align-items: center; color: var(--akzent); font-size: 13px; font-weight: 500; margin: 0; }
      details.pebs-hilfe > summary::-webkit-details-marker { display: none; }
      details.pebs-hilfe > summary ha-icon { --mdc-icon-size: 18px; flex: none; }
      details.pebs-hilfe .pebs-hilfe-pfeil { margin-left: auto; transition: transform .2s; }
      details.pebs-hilfe[open] .pebs-hilfe-pfeil { transform: rotate(180deg); }
      .pebs-hilfe-text { font-size: 13px; line-height: 1.45; padding-top: 6px; color: var(--primary-text-color); }
      .pebs-hilfe-text ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
      .pebs-hilfe-text p { margin: 6px 0 0; } .pebs-hilfe-text b { font-weight: 600; }
    `;
  }
}

// Eigene Karten für Erbe & Vorsorge und die Paperless-Ordnung (ab 1.11.0) – gleiche Daten, nur ihr Bereich, ohne Tabs
class PebsVorsorgeKarte extends PebsStromWasserKarte {
  static get KARTE() { return "vorsorge"; }
}

class PebsPaperlessOrdnungKarte extends PebsStromWasserKarte {
  static get KARTE() { return "ordnung"; }
}

[
  ["pebs-strom-wasser-karte", PebsStromWasserKarte, "peBs Strom & Wasser", "Rund ums Haus: Strom, Heizung & PV, Wasser, Grundsteuer & Abgaben und Fristen"],
  ["pebs-vorsorge-karte", PebsVorsorgeKarte, "peBs Erbe & Vorsorge", "Vorsorge-Checkliste (Testament, Vollmachten, Verfügungen …), gesetzliche Erbfolge, Erbschaftsteuer-Rechner und Schritte im Erbfall"],
  ["pebs-paperless-ordnung-karte", PebsPaperlessOrdnungKarte, "peBs Paperless-Ordnung", "Paperless durchgezählt mit Ordnungsgrad, Befunden (z. B. Zugangsdaten als Dokument, Doppel) und Aufräumvorschlägen"],
].forEach(([tag, klasse, name, beschreibung]) => {
  if (customElements.get(tag)) return;
  customElements.define(tag, klasse);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: tag, name, description: beschreibung, preview: false });
});
