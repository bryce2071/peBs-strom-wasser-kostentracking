/* peBs Strom & Wasser – Karten (werden von der Integration ausgeliefert, keine Dashboard-Ressource nötig)
 * custom:pebs-strom-wasser-karte – rund ums Haus: Überblick, Strom, Heizung & PV, Wasser, Grundsteuer & Abgaben, Fristen.
 * custom:pebs-vorsorge-karte – Erbe & Vorsorge (eigene Karte ab 1.11.0, vorher ein Bereich der Haus-Karte).
 * Die Paperless-Ordnung gehört seit 2.0.0 zum peBs Assistenten.
 * Beide holen dieselben Daten per Dienst pebs_strom_wasser.daten; Eingaben gehen über die Dienste der Integration.
 */

const VERSION = "2.12.2";
const DOMAIN = "pebs_strom_wasser";
const HERKUNFT = "peBs Strom & Wasser";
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
// Hinweise abhaken (ab 1.26.0) – dieselben Zustände wie „Zu tun“ im peBs Assistenten, gleich in den peBs-Karten mit
// Hinweisen. Abgeschlossen sind erledigt und die drei ohne Tun (nichts zu tun, nein – mache ich nicht, ignoriert);
// „später“ stellt einen Hinweis bis zu einem Tag zurück.
const AUFGABE_STATUS = [["offen", "offen"], ["zu_pruefen", "zu prüfen"], ["zu_klaeren", "zu klären"], ["wartet", "wartet auf Antwort"], ["erledigt", "erledigt"], ["hat_sich_erledigt", "nichts zu tun"], ["abgelehnt", "nein – mache ich nicht"], ["ignoriert", "ignoriert"], ["falsch", "stimmt nicht"]];
const STATUS_NAME = { ...Object.fromEntries(AUFGABE_STATUS), spaeter: "später" };
const STATUS_ABSCHLUSS = ["erledigt", "hat_sich_erledigt", "abgelehnt", "ignoriert", "falsch"];
const STATUS_OHNE_TUN = { hat_sich_erledigt: "mdi:minus-circle-outline", abgelehnt: "mdi:close-circle-outline", ignoriert: "mdi:cancel", falsch: "mdi:alert-remove-outline" };
const tagIso = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const tagPlus = (n) => { const d = new Date(); d.setHours(12, 0, 0, 0); d.setDate(d.getDate() + n); return tagIso(d); };
const monatPlus = (n) => {
  const d = new Date(); d.setHours(12, 0, 0, 0);
  const t = d.getDate(); d.setDate(1); d.setMonth(d.getMonth() + n);
  d.setDate(Math.min(t, new Date(d.getFullYear(), d.getMonth() + 1, 0).getDate()));
  return tagIso(d);
};
const tagText = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00`).toLocaleDateString("de-DE", { weekday: "short", day: "2-digit", month: "2-digit", year: String(iso).slice(0, 4) === String(new Date().getFullYear()) ? undefined : "2-digit" });
const SPAETER_WAHL = [["Morgen", () => tagPlus(1)], ["In 3 Tagen", () => tagPlus(3)], ["In 1 Woche", () => tagPlus(7)], ["In 2 Wochen", () => tagPlus(14)], ["In 1 Monat", () => monatPlus(1)]];
// Auswahl an jedem Hinweis: was noch zu tun ist (mit „später …“), darunter die Abschlüsse – wie im Assistenten
const EIGENE_ANTWORTEN = new Set();
const stEsc = (t) => String(t == null ? "" : t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
// eigene Antworten (ab 2.5): Wert „eigen:<Text>“, gesammelt aus den Hinweisen, die eine tragen
const statusWahl = (st, spaeter = "", eigen = "") => {
  if (eigen) EIGENE_ANTWORTEN.add(String(eigen));
  const eigene = [...EIGENE_ANTWORTEN].sort((a, b) => a.localeCompare(b, "de")).map((t) => [`eigen:${t}`, t]);
  const wahl = eigen ? `eigen:${eigen}` : st;
  return [
    ["noch zu tun", [...AUFGABE_STATUS.filter(([k]) => !STATUS_ABSCHLUSS.includes(k)), ["spaeter", st === "spaeter" && spaeter ? `später – ab ${tagText(spaeter)}` : "später …"]]],
    ["abschließen", AUFGABE_STATUS.filter(([k]) => STATUS_ABSCHLUSS.includes(k))],
    ...(eigene.length ? [["eigene Antworten", eigene]] : []),
  ].map(([titel, liste]) => `<optgroup label="${titel}">${liste.map(([k, n]) => `<option value="${stEsc(k)}" ${k === wahl ? "selected" : ""}>${stEsc(n)}</option>`).join("")}</optgroup>`).join("");
};
const BEREICH_ICON = { strom: "mdi:lightning-bolt", tarif: "mdi:scale-balance", energie: "mdi:solar-power-variant", wasser: "mdi:water", abgaben: "mdi:home-city", vorsorge: "mdi:shield-home" };
const VORSORGE_TEXT = { gefunden: "gefunden", erledigt: "erledigt", offen: "offen", nicht_relevant: "nicht relevant" };
// Tabs der Haus-Karte. Erbe & Vorsorge hat seit 1.11.0 eine eigene Karte (KARTEN).
const TABS = [
  ["uebersicht", "Überblick", "mdi:view-dashboard-outline"], ["strom", "Strom", "mdi:lightning-bolt-outline"],
  ["tarif", "Tarif-Check", "mdi:scale-balance"],
  ["energie", "Heizung & PV", "mdi:solar-power-variant-outline"], ["wasser", "Wasser", "mdi:water-outline"],
  ["z180", "1.8.0 Bezug", "mdi:transmission-tower-import"], ["z280", "2.8.0 Einspeisung", "mdi:transmission-tower-export"],
  ["zwasser", "Wasserzähler", "mdi:gauge"],
  ["abgaben", "Grundsteuer & Abgaben", "mdi:home-city-outline"], ["fristen", "Fristen", "mdi:calendar-clock"],
];
// Hinweise, die in die Haus-Karte gehören (wie HAUS_BEREICHE in auswertung.py)
const HAUS_BEREICHE = ["strom", "energie", "wasser", "abgaben", "tarif"];
// Die drei Karten: welcher Inhalt, welche Überschrift. Die Haus-Karte hat Tabs, die beiden anderen zeigen nur ihren Bereich.
const KARTEN = {
  haus: { titel: "Strom, Wasser &amp; Haus" },
  vorsorge: { titel: "Erbe &amp; Vorsorge", tab: "vorsorge" },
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
/* Groß ansehen, zoomen und drucken in der gemeinsamen Ansicht des peBs Assistenten (ab dessen 1.122.0; gleich in allen
   peBs-Karten): Merkmal für einen Link, Knopf oder ein Bild, den Tipp fängt der Assistent ab. Ohne ihn bleibt ein Link ein
   gewöhnlicher Link. pebsPaperless: Merkmal für einen Link nach Paperless. */
const pebsAnsehen = (o) => ` data-pebs-ansehen="${esc(JSON.stringify(o))}"`;
/* Liste drucken (ab peBs Assistent 1.124.0, gleich in allen peBs-Karten mit einer Druck-Liste): Seiten in der gemeinsamen
   Ansicht, gleich mit den Druckangaben – geht auch in der App. Ohne den Assistenten false: dann das Browserfenster. */
const pebsListe = (hass, o) => {
  const pa = window.pebsAssistent;
  if (typeof pa?.liste !== "function" || !pa.da(hass)) return false;
  pa.liste(hass, o);
  return true;
};
const pebsPaperless = (link, titel) => {
  const m = /\/documents\/(\d+)\/(?:details|preview)/.exec(link || "");
  return m ? pebsAnsehen({ paperless_id: Number(m[1]), titel: titel || `Paperless #${m[1]}`, link }) : "";
};
// Was du früher zur selben Sache geantwortet hast (lernen.py)
const wissenHtml = (x) => (x?.wissen?.satz ? `<p class="pebs-wissen"><ha-icon icon="mdi:school-outline"></ha-icon><span>${esc(x.wissen.satz)}</span></p>` : "");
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
// „Weitere zeigen“ (Attribut data-pebs-weiter am Knopf, bei Umschaltern nur im zugeklappten Zustand): gehalten wird,
// was über dem Knopf steht, nicht der Knopf oder das Nächste – neue Zeilen wachsen nach unten, die Ansicht bleibt stehen.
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
    const weiter = pfad.find((n) => n?.nodeType === 1 && n.hasAttribute?.("data-pebs-weiter"));
    const fest = weiter ? this.darueber(weiter) : null;
    if (fest) kette.splice(0, kette.length, fest);
    if (!kette.length) return;
    PebsPosition.alle.add(this);
    this.anschliessen();
    this.mindestEnde();
    this.halt = { kette, seit: jetzt, ende: jetzt + PebsPosition.FENSTER, max: jetzt + PebsPosition.MAX,
      hoehe: host.getBoundingClientRect().height || 0 };
    this.wecker();
  }

  // Was über einem Knopf „Weitere zeigen“ steht (am Knopf hochsteigen, bis davor etwas mit Merkmal kommt)
  darueber(knopf) {
    for (let n = knopf; n && n.getRootNode?.() === this.wurzel; n = n.parentElement) {
      const oben = n.getBoundingClientRect().top;
      for (let v = n.previousElementSibling; v; v = v.previousElementSibling) {
        const k = v.getBoundingClientRect().bottom <= oben + 1 ? this.eintrag(v) : null;
        if (k) return { ...k, danach: null, davor: null };
      }
    }
    return null;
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

// ------------------------------------------------------------------ Zeile „Zuletzt aktualisiert“ (gleich in allen peBs-Karten)
// Steht neben jedem Aktualisieren-Knopf: immer mit Datum und Uhrzeit, z. B. „Zuletzt aktualisiert: 27.12.2026, 17:13 Uhr“.
// zeit: ISO-Text, Millisekunden oder leer (dann „noch nie“). Reiner Text ohne HTML.
const pebsStand = (zeit) => {
  const d = new Date(typeof zeit === "string" ? zeit.trim().replace(/^(\d{4}-\d{2}-\d{2}) (?=\d)/, "$1T") : zeit || NaN);
  if (Number.isNaN(d.getTime())) return "Zuletzt aktualisiert: noch nie";
  const z = (n) => String(n).padStart(2, "0");
  return `Zuletzt aktualisiert: ${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}, ${z(d.getHours())}:${z(d.getMinutes())} Uhr`;
};
// ------------------------------------------------------------------ Ende „Animierter Aktualisieren-Knopf“

// ------------------------------------------------------------------ Auswahllisten von A bis Z (gleich in allen peBs-Karten)
// Regel des Nutzers (30.12.2026): Auswahllisten sind alphabetisch von A bis Z sortiert – deutsch, Groß/klein egal, Umlaute
// beim Grundbuchstaben, Zahlen nach ihrem Wert. Sortiert werden alle <datalist> (Vorschläge beim Tippen) und jedes
// <select> mit dem Attribut data-pebs-az. Oben bleiben Einträge mit leerem Wert („alle“, „automatisch“, „bitte wählen“),
// unten Einträge zum Neuanlegen (Wert beginnt mit „+“ oder „__“, oder ist „-“). Die Auswahl bleibt erhalten. Kein
// data-pebs-az bekommen Listen mit eigener Reihenfolge: Zeiträume, Jahre, Sortierung, Zustand, Einheiten, Stufen.
// Eine <datalist> mit eigener Reihenfolge bekommt data-pebs-az="aus".
// Einbinden: PebsAz.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
class PebsAz {
  static vergleich(a, b) {
    return String(a ?? "").localeCompare(String(b ?? ""), "de", { sensitivity: "base", numeric: true });
  }

  static ordnen(wurzel) {
    for (const liste of wurzel.querySelectorAll("select[data-pebs-az], datalist")) {
      if (liste.getAttribute("data-pebs-az") === "aus") continue;
      const wahl = liste.tagName === "SELECT";
      const vorher = wahl ? liste.value : null;
      let bewegt = false;
      for (const eltern of [liste, ...liste.querySelectorAll("optgroup")]) {
        const alt = [...eltern.children].filter((o) => o.tagName === "OPTION");
        if (alt.length < 2) continue;
        const neu = alt.map((o, i) => {
          const wert = o.hasAttribute("value") ? o.getAttribute("value") : o.textContent.trim();
          const rang = !wahl ? 1 : wert === "" ? 0 : /^(\+|__)|^-$/.test(wert) ? 2 : 1;
          return { o, i, rang, text: (wahl ? o.textContent : wert || o.textContent).trim() };
        }).sort((a, b) => a.rang - b.rang || (a.rang === 1 ? PebsAz.vergleich(a.text, b.text) : 0) || a.i - b.i).map((x) => x.o);
        if (neu.every((o, i) => o === alt[i])) continue;
        const platz = alt.map((o) => { const p = document.createComment(""); eltern.replaceChild(p, o); return p; });
        platz.forEach((p, i) => eltern.replaceChild(neu[i], p));
        bewegt = true;
      }
      if (bewegt && wahl && liste.value !== vorher) liste.value = vorher;
    }
  }

  static anbinden(wurzel) {
    if (!wurzel || PebsAz.gebunden.has(wurzel) || typeof MutationObserver === "undefined") return;
    PebsAz.gebunden.add(wurzel);
    const beobachter = new MutationObserver(() => lauf());
    const lauf = () => {
      beobachter.disconnect(); // das eigene Umsortieren nicht wieder beobachten
      try { PebsAz.ordnen(wurzel); } catch (_e) { /* eine Liste, die sich nicht sortieren lässt, bleibt, wie sie ist */ }
      beobachter.observe(wurzel, { childList: true, subtree: true });
    };
    lauf();
  }
}
PebsAz.gebunden = new WeakSet();
// ------------------------------------------------------------------ Ende „Auswahllisten von A bis Z“

// ------------------------------------------------------------------ Auf- und Zuklappen (gleich in allen peBs-Karten)
// Jeder aufklappbare Bereich (<details>) zeigt rechts in seiner Überschrift einen Doppelpfeil als Markierung: nach unten =
// lässt sich aufklappen, nach oben = ist offen. Die ganze Zeile der Überschrift reagiert auf Tipp und Klick, ein Tipp auf
// eine offene Überschrift klappt den Bereich wieder zu. Ist ein Bereich offen, steht an seinem Ende die Zeile „Zuklappen“
// mit Doppelpfeil nach oben – auch sie reagiert auf ganzer Breite. Danach rollt die Überschrift wieder ins Bild, falls sie
// nach oben hinausgeschoben war. Am Aufbau der Karte ändert sich nichts: Pfeil und Zeile unten sind reine Gestaltung
// (::after), der Tipp auf die Zeile unten wird an der Wurzel abgefangen; die Karte erfährt das Zuklappen wie gewohnt über
// „toggle“. Ausnehmen: <details data-pebs-klapp="aus"> (z. B. Menüs, die nur wie ein Aufklapp-Bereich gebaut sind).
// Bereiche mit eigenem Verfahren (die Karte merkt sich selbst, was offen ist, und zeichnet neu; ab 02.01.2027): In die Zeile
// oben kommt ${PebsKlappen.kopf(offen)} – Doppelpfeil rechts, mit kopf(offen, true) steht davor „aufklappen“ bzw.
// „zuklappen“, mit kopf(offen, false, true) sitzt der Pfeil oben (der aufgeklappte Inhalt steckt in derselben Zeile). Ans
// Ende des offenen Bereichs kommt ${PebsKlappen.fuss(`data-aktion="…"`)} mit genau den data-Angaben der Zeile oben: eine
// Zeile über die ganze Breite, die dasselbe auslöst; danach rollt die Zeile oben wieder ins Bild. Ein kleiner Knopf oder Link,
// der darunter etwas aufklappt, bekommt ${PebsKlappen.kopfKlein(offen)}: kleiner Doppelpfeil hinter dem Text.
// Einbinden: PebsKlappen.anbinden(shadowRoot) – auch für Fenster mit eigener Wurzel; mehrfaches Anbinden schadet nicht.
class PebsKlappen {
  static anbinden(wurzel) {
    if (!wurzel) return null;
    let k = PebsKlappen.gebunden.get(wurzel);
    if (!k) {
      k = new PebsKlappen(wurzel);
      PebsKlappen.gebunden.set(wurzel, k);
    }
    return k;
  }

  constructor(wurzel) {
    this.wurzel = wurzel;
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(PebsKlappen.stil());
      wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
    } catch (e) {
      return; // ältere Browser oder Tests ohne echtes DOM: ohne Pfeil und ohne Zeile unten
    }
    if (typeof wurzel.addEventListener !== "function") return;
    wurzel.addEventListener("click", (e) => this.klick(e));
    wurzel.addEventListener("click", (e) => this.fussKlick(e), true);
    wurzel.addEventListener("keydown", (e) => {
      if (e.defaultPrevented || (e.key !== "Enter" && e.key !== " ") || !e.target?.classList?.contains("pebs-klapp-fuss")) return;
      e.preventDefault();
      e.target.click();
    });
  }

  // Angaben für die Zeile oben eines Bereichs mit eigenem Verfahren
  static kopf(auf, wort = false, innen = false) {
    return ` data-pebs-kopf="${auf ? "auf" : "zu"}"${wort ? " data-pebs-wort" : ""}${innen ? " data-pebs-innen" : ""}`;
  }

  // kleiner Doppelpfeil hinter einem Knopf oder Link, der darunter etwas aufklappt
  static kopfKlein(auf) {
    return ` data-pebs-auf="${auf ? "auf" : "zu"}"`;
  }

  // Zeile „Zuklappen“ unten; angaben = dieselben data-Angaben wie in der Zeile oben
  static fuss(angaben, text = "Zuklappen") {
    return `<div class="pebs-klapp-fuss" role="button" tabindex="0" ${angaben}>${text}</div>`;
  }

  // Tipp auf „Zuklappen“ unten: Die Karte klappt selbst zu (gleiche data-Angaben) – hier rollt nur die Zeile oben ins Bild
  fussKlick(e) {
    const f = e.target?.closest?.(".pebs-klapp-fuss");
    if (!f || typeof requestAnimationFrame !== "function") return;
    const daten = [...f.attributes].filter((a) => a.name.startsWith("data-") && !/^data-pebs-(kopf|auf|wort|innen|weiter)$/.test(a.name));
    if (!daten.length) return;
    const passt = (el) => daten.every((a) => el.getAttribute(a.name) === a.value);
    const wahl = daten.map((a) => `[${a.name}]`).join("");
    const zeigen = (rest) => {
      const kopf = [...this.wurzel.querySelectorAll(`[data-pebs-kopf]${wahl}, [data-pebs-auf]${wahl}`)].find(passt);
      if (kopf && (kopf.getAttribute("data-pebs-kopf") || kopf.getAttribute("data-pebs-auf")) === "zu") {
        if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) return PebsPosition.zeigen(kopf);
        const r = kopf.getBoundingClientRect();
        const hoehe = window.innerHeight || document.documentElement.clientHeight;
        if (r.top < 64 || r.top > hoehe - 40) kopf.scrollIntoView({ block: "center", behavior: "auto" });
      } else if (rest) setTimeout(() => zeigen(rest - 1), 120);
    };
    requestAnimationFrame(() => requestAnimationFrame(() => zeigen(5)));
  }

  // Ein Klick, der den Bereich selbst trifft (nicht seinen Inhalt), und zwar in der Zeile ganz unten
  klick(e) {
    const d = e.target;
    if (!d || d.localName !== "details" || !d.open || d.getAttribute("data-pebs-klapp") === "aus") return;
    if (!PebsKlappen.inZeileUnten(d, e.clientY)) return;
    e.preventDefault();
    d.open = false;
    const kopf = d.querySelector(":scope > summary") || d;
    const zeigen = () => {
      const r = kopf.getBoundingClientRect();
      const hoehe = window.innerHeight || document.documentElement.clientHeight;
      if (r.top < 64 || r.bottom > hoehe) kopf.scrollIntoView({ block: "center", behavior: "auto" });
    };
    if (typeof requestAnimationFrame === "function") requestAnimationFrame(zeigen);
    else zeigen();
  }

  static inZeileUnten(d, y) {
    const r = d.getBoundingClientRect();
    let hoehe = 40, rand = 0;
    try {
      const zeile = getComputedStyle(d, "::after"), eigen = getComputedStyle(d);
      const px = (v) => parseFloat(v) || 0;
      hoehe = (px(zeile.height) || 20) + px(zeile.paddingTop) + px(zeile.paddingBottom) + px(zeile.borderTopWidth);
      rand = px(eigen.paddingBottom) + px(eigen.borderBottomWidth);
    } catch (e) {
      /* dann mit den üblichen Maßen */
    }
    return y >= r.bottom - rand - hoehe - 1 && y <= r.bottom;
  }

  static pfeil(pfad) {
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="#8a8a8a" d="${pfad}"/></svg>`;
    return `url("data:image/svg+xml,${encodeURIComponent(svg)}")`;
  }

  static stil() {
    const K = `details:not([data-pebs-klapp="aus"])`;
    const runter = PebsKlappen.pfeil("M16.59,5.59L18,7L12,13L6,7L7.41,5.59L12,10.17L16.59,5.59M16.59,11.59L18,13L12,19L6,13L7.41,11.59L12,16.17L16.59,11.59Z");
    const hoch = PebsKlappen.pfeil("M7.41,18.41L6,17L12,11L18,17L16.59,18.41L12,13.83L7.41,18.41M7.41,12.41L6,11L12,5L18,11L16.59,12.41L12,7.83L7.41,12.41Z");
    return `
      ${K} > summary { cursor: pointer; list-style: none; position: relative; box-sizing: border-box; padding-right: 30px;
        min-height: 28px; -webkit-tap-highlight-color: transparent; }
      ${K} > summary::-webkit-details-marker { display: none; }
      ${K} > summary::marker { content: ""; }
      ${K} > summary::after { content: ""; position: absolute; right: 4px; top: 50%; width: 22px; height: 22px;
        margin: -11px 0 0; padding: 0; border: 0; transform: none; background: ${runter} center / 22px 22px no-repeat; }
      ${K}[open] > summary::after { background-image: ${hoch}; }
      ${K}[open]::after { content: "Zuklappen"; display: block; box-sizing: content-box; height: 20px; line-height: 20px;
        margin: 8px 0 0; padding: 10px 30px 10px 4px; border-top: 1px solid var(--divider-color, rgba(127, 127, 127, 0.3));
        color: var(--secondary-text-color, #727272); font-size: 13px; font-weight: 400; text-align: left; cursor: pointer;
        background: ${hoch} right 4px center / 22px 22px no-repeat; -webkit-tap-highlight-color: transparent; }
      [data-pebs-kopf] { position: relative; box-sizing: border-box; cursor: pointer; padding-right: 34px !important;
        -webkit-tap-highlight-color: transparent; }
      [data-pebs-kopf][data-pebs-innen] { padding-right: 0 !important; }
      [data-pebs-kopf]::after { content: ""; position: absolute; right: 6px; top: 50%; width: 22px; height: 22px; margin: -11px 0 0;
        padding: 0; border: 0; transform: none; background: #8a8a8a; pointer-events: none;
        -webkit-mask: ${runter} center / 22px 22px no-repeat; mask: ${runter} center / 22px 22px no-repeat; }
      [data-pebs-kopf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
      [data-pebs-kopf][data-pebs-innen]::after { top: 10px; margin: 0; }
      [data-pebs-kopf][data-pebs-wort] { padding-right: 112px !important; }
      [data-pebs-kopf][data-pebs-wort]::before { content: "aufklappen"; position: absolute; right: 31px; top: 50%; height: 20px;
        margin: -10px 0 0; line-height: 20px; font-size: 12px; font-weight: 600; color: var(--primary-color, #03a9f4);
        white-space: nowrap; pointer-events: none; }
      [data-pebs-kopf="auf"][data-pebs-wort]::before { content: "zuklappen"; }
      [data-pebs-kopf][data-pebs-wort]::after { background: var(--primary-color, #03a9f4); }
      [data-pebs-auf]::after { content: ""; display: inline-block; flex: none; width: 16px; height: 16px; margin: 0 -2px 0 4px; padding: 0;
        border: 0; vertical-align: -3px; background: currentColor; -webkit-mask: ${runter} center / 16px 16px no-repeat;
        mask: ${runter} center / 16px 16px no-repeat; }
      [data-pebs-auf="auf"]::after { -webkit-mask-image: ${hoch}; mask-image: ${hoch}; }
      :is(.kpi, .kachel)[data-pebs-auf] { position: relative; }
      :is(.kpi, .kachel)[data-pebs-auf]::after { position: absolute; top: 7px; right: 8px; margin: 0; background: #8a8a8a; }
      .pebs-klapp-fuss { display: block; box-sizing: border-box; width: 100%; margin: 8px 0 2px; padding: 8px 34px 8px 10px;
        min-height: 36px; line-height: 20px; border: 0; border-radius: 8px; font-size: 13px; font-weight: 600; text-align: left;
        color: var(--secondary-text-color, #727272); cursor: pointer; user-select: none; -webkit-user-select: none;
        background: ${hoch} right 6px center / 22px 22px no-repeat rgba(127, 127, 127, 0.14);
        -webkit-tap-highlight-color: transparent; }
      @media (max-width: 480px) {
        [data-pebs-kopf][data-pebs-wort] { padding-right: 34px !important; }
        [data-pebs-kopf][data-pebs-wort]::before { display: none; }
      }
    `;
  }
}
PebsKlappen.gebunden = new WeakMap();
// ------------------------------------------------------------------ Ende „Auf- und Zuklappen“

// ------------------------------------------------------------------ An Ort und Stelle aufklappen (gleich in allen peBs-Karten)
// Was früher in einen anderen Reiter oder eine andere Karte sprang, öffnet sich direkt unter der angetippten Stelle (Regel vom
// 02.01.2027: „so wenig wie möglich rumspringen“, springen darf nur der Weg in den Persönlichen Berater). Ein zweiter Tipp oder
// „Zuklappen“ unten schließt wieder. Karte:
// - PebsEinblenden.fuer(this) gibt die Instanz der Karte; im Konstruktor einmal .orte = "…" setzen (Selektoren, hinter deren
//   nächstem Vorfahren des Auslösers der Bereich stehen soll) und .aktionen = (el) => true/false (wer bekommt den Doppelpfeil).
// - Beim Antippen: .umschalten(el, () => html, laden) – html wird bei jedem Zeichnen neu geholt; laden (freiwillig, async) läuft
//   einmal beim Öffnen, danach wird gezeichnet.
// - Nach jedem Zeichnen der Karte, vor dem Anbinden der Klicks: .zeichnen(). Beim Wechsel des Reiters: .leeren().
// Der Auslöser wird an seinen data-Angaben und seiner Nummer unter gleichen wiedererkannt, in Bereichen mit dem äußeren.
class PebsEinblenden {
  static fuer(karte) {
    let e = PebsEinblenden.alle.get(karte);
    if (!e) {
      e = new PebsEinblenden(karte);
      PebsEinblenden.alle.set(karte, e);
    }
    return e;
  }

  constructor(karte) {
    this.karte = karte;
    this.offen = new Map();
    this.nr = 0;
    this.orte = ".knoepfe, .links, .chips, li, .klein, p";
    this.aktionen = null;
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(`.pebs-ein { margin: 6px 0 10px; padding: 8px 10px; border: 2px solid var(--primary-color, #03a9f4); border-radius: 10px;
          background: var(--card-background-color, #fff); color: var(--primary-text-color, #212121); cursor: default; grid-column: 1 / -1; min-width: 0;
          box-sizing: border-box; text-align: left; }
        .pebs-ein .pebs-ein { border-width: 1px; } tr.pebs-ein-zeile > td { padding: 0 !important; }`);
      const w = karte.shadowRoot;
      w.adoptedStyleSheets = [...(w.adoptedStyleSheets || []), blatt];
    } catch (e) {
      /* ohne eigenen Stil (Tests ohne echtes DOM) */
    }
  }

  static daten(el) {
    return [...el.attributes].filter((a) => a.name.startsWith("data-") && !a.name.startsWith("data-pebs")).map((a) => [a.name, a.value]);
  }

  static merkmal(el) {
    return PebsEinblenden.daten(el).map((x) => x.join("=")).join("\n");
  }

  gleiche(innen, merkmal) {
    const w = innen || this.karte.shadowRoot;
    return [...w.querySelectorAll("[data-aktion], [data-a]")].filter((x) => !x.classList.contains("pebs-klapp-fuss") && (x.closest(".pebs-ein") || null) === (innen || null) && PebsEinblenden.merkmal(x) === merkmal);
  }

  neuZeichnen() {
    const k = this.karte;
    const f = k._darstellen || k._render || k._zeichnen;
    if (f) f.call(k);
  }

  zu(nr) {
    const weg = new Set([nr]);
    for (const [k, e] of this.offen) if (weg.has(e.innen)) weg.add(k);
    weg.forEach((k) => this.offen.delete(k));
  }

  leeren() {
    this.offen.clear();
  }

  umschalten(el, inhalt, laden = null) {
    const innen = el.closest(".pebs-ein");
    const in_ = innen ? Number(innen.getAttribute("data-pebs-ein")) : 0;
    if (innen && el.classList.contains("pebs-klapp-fuss")) {
      this.zu(in_);
      this.neuZeichnen();
      return;
    }
    const merkmal = PebsEinblenden.merkmal(el);
    const n = Math.max(0, this.gleiche(innen, merkmal).indexOf(el));
    const da = [...this.offen].find(([, e]) => e.innen === in_ && e.merkmal === merkmal && e.n === n);
    if (da) {
      this.zu(da[0]);
      this.neuZeichnen();
      return;
    }
    this.nr += 1;
    const nr = this.nr;
    this.offen.set(nr, { innen: in_, merkmal, n, inhalt, daten: PebsEinblenden.daten(el) });
    this.neuZeichnen();
    if (typeof PebsPosition !== "undefined") PebsPosition.zeigen(this.karte.shadowRoot.querySelector(`.pebs-ein[data-pebs-ein="${nr}"]`));
    if (laden) Promise.resolve(laden()).then(() => { if (this.offen.has(nr)) this.neuZeichnen(); });
  }

  zeichnen() {
    const w = this.karte.shadowRoot;
    if (!w || typeof w.querySelectorAll !== "function") return;
    w.querySelectorAll(".pebs-ein, tr.pebs-ein-zeile").forEach((x) => x.remove());
    this.marken(w);
    for (const [nr, e] of this.offen) {
      const innen = e.innen ? w.querySelector(`.pebs-ein[data-pebs-ein="${e.innen}"]`) : null;
      if (e.innen && !innen) continue;
      const el = this.gleiche(innen, e.merkmal)[e.n];
      if (!el) continue;
      for (const a of ["data-pebs-kopf", "data-pebs-auf"]) if (el.hasAttribute(a)) el.setAttribute(a, "auf");
      el.setAttribute("aria-expanded", "true");
      let html = "";
      try {
        html = e.inhalt();
      } catch (x) {
        html = `<div>Nicht darstellbar: ${String(x.message || x).replace(/[<&]/g, "")}</div>`;
      }
      const angaben = e.daten.map(([a, v]) => `${a}="${String(v).replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/</g, "&lt;")}"`).join(" ");
      const ruhig = e.daten.some(([a]) => a === "data-a") ? "data-a" : "data-aktion"; // Tipp auf den Inhalt löst außen nichts aus
      const kasten = `<div class="pebs-ein" data-pebs-ein="${nr}" ${ruhig}="nichts">${html}${PebsKlappen.fuss(angaben)}</div>`;
      const zeile = el.closest("tr");
      if (zeile) zeile.insertAdjacentHTML("afterend", `<tr class="pebs-ein-zeile"><td colspan="${zeile.children.length}">${kasten}</td></tr>`);
      else (el.hasAttribute("data-pebs-kopf") ? el : el.closest(this.orte) || el).insertAdjacentHTML("afterend", kasten);
      this.marken(w.querySelector(`.pebs-ein[data-pebs-ein="${nr}"]`));
    }
  }

  marken(ort) {
    if (!this.aktionen || !ort) return;
    for (const el of ort.querySelectorAll("[data-aktion], [data-a]")) {
      if (el.classList.contains("pebs-klapp-fuss") || el.hasAttribute("data-pebs-kopf") || el.hasAttribute("data-pebs-auf") || !this.aktionen(el)) continue;
      el.setAttribute("data-pebs-auf", "zu");
      el.setAttribute("aria-expanded", "false");
    }
  }
}
PebsEinblenden.alle = new WeakMap();
// ------------------------------------------------------------------ Ende „An Ort und Stelle aufklappen“

// ------------------------------------------------------------------ Fragezeichen und Zahnrad (gleich in allen peBs-Karten)
// Über der Karte steht rechts außen eine schmale Zeile mit zwei Zeichen: Fragezeichen = Erklärungen (grün umrandet),
// Zahnrad = Einstellungen (blau umrandet). Nur die Zeichen öffnen (nicht die Zeile, kein Pfeil nach unten); der Bereich
// geht direkt darunter auf und schiebt die Karte nach unten. Oben und unten hat er je eine Zeile in der Rahmenfarbe mit
// Pfeil nach oben, die auf ganzer Breite schließt. Die Erklärungen sind nach Abschnitten gegliedert (Balken über die
// ganze Breite): „Zu den Einstellungen“ (nur solange sie offen sind), „Zum Reiter …“ (nur der gerade offene), „Allgemein“.
// Muster: peBs FRITZ!Box-Infos 1.14.0 (Wünsche des Nutzers vom 30.12.2026); Stand des Bausteins: 30.12.2026.
//
// Einbinden (Karten, die alles neu zeichnen – shadowRoot.innerHTML = …):
//   direkt nach dem Zeichnen, vor dem Anbinden der Klicks:
//     PebsLeiste.zeichnen(this, { hilfe: () => [[titel, html], …], einst: () => html, geaendert: bool, neu: () => this._render() });
//   hilfe  – Abschnitte der Erklärungen; leere fallen weg. Fehlt hilfe, gibt es kein Fragezeichen.
//   einst  – eigene Einstellungen der Karte als HTML (wird in den blauen Bereich gesetzt). Fehlt einst, zeigt die Karte
//            das Zahnrad nur, wenn „peBs Menü-Zahlen“ Schalter für sie hat (es fragt dann pebsEinstellungenPlatz() ab).
//   einstHilfe – Erklärung zu den Einstellungen (HTML), steht bei offenen Einstellungen als erster Abschnitt.
//   geaendert – oranger Punkt am Zahnrad (nicht gespeicherte Änderungen).
//   schonen – true: Erklärungen und Einstellungen nur bei Änderung neu setzen, die Einstellungen nie, während darin
//            getippt wird (für Karten, die nur Teile neu zeichnen und ihre Klicks an der Wurzel abfangen).
//   neu    – zeichnet die Karte neu, wenn ein Bereich auf- oder zugeht. Fehlt neu (Karten, die ihr Gerüst nur einmal bauen),
//            zeichnet nur der Baustein seine Zeile und Bereiche neu.
//   In der Karte außerdem: pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }
// Der Baustein hält seine Zeile und die beiden Bereiche in einem eigenen Knoten und setzt ihn nach jedem Zeichnen wieder
// an den Anfang – so überleben die Schalter von „peBs Menü-Zahlen“ das Neuzeichnen. Offen/zu merkt er sich selbst:
// PebsLeiste.offen(karte, "einst" | "hilfe") und PebsLeiste.oeffnen(karte, name, auf = true, zeichnen = true).
class PebsLeiste {
  static stand(karte) {
    return (karte._pl ||= { hilfe: false, einst: false, mz: 0, knoten: null, opt: {}, gebunden: false });
  }

  static offen(karte, name) { return !!PebsLeiste.stand(karte)[name === "hilfe" ? "hilfe" : "einst"]; }

  static oeffnen(karte, name, auf = true, zeichnen = true) {
    const p = PebsLeiste.stand(karte), n = name === "hilfe" ? "hilfe" : "einst";
    if (p[n] === !!auf) return;
    p[n] = !!auf;
    if (!zeichnen) return;
    if (typeof p.opt.neu === "function") p.opt.neu(); else PebsLeiste.zeichnen(karte, p.opt); // ohne „neu“ zeichnet nur der Baustein neu
  }

  // Für „peBs Menü-Zahlen“ (ab 2.14.0): Platz für seine Schalter, solange die Einstellungen offen sind
  static platz(karte) {
    const p = PebsLeiste.stand(karte), neu = !PebsLeiste.mzDa(p);
    p.mz = Date.now();
    if (neu && p.knoten) PebsLeiste.leiste(karte); // jetzt ist bekannt, dass es Schalter gibt: Zahnrad zeigen
    return p.einst && p.knoten ? p.knoten.querySelector("#pl-mz") : null;
  }

  static mzDa(p) { return Date.now() - p.mz < 20000; }

  static esc(s) { return String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }

  static bauen(karte) {
    const p = PebsLeiste.stand(karte);
    if (p.knoten) return p.knoten;
    const k = p.knoten = document.createElement("div");
    k.id = "pl";
    const zu = (name, icon, text) => `<div id="pl-${name}" class="pl pl-${name}" hidden><button type="button" class="pl-zu" data-pl="${name}-zu" title="${text} schließen"><ha-icon icon="${icon}"></ha-icon><span>${text}</span><i class="pl-version"></i><b>▴</b></button><div id="pl-${name}-inhalt" class="pl-inhalt"></div>${name === "einst" ? `<div id="pl-mz" class="pl-inhalt pl-mz"></div>` : ""}<button type="button" class="pl-zu unten" data-pl="${name}-zu" data-unten="1" title="${text} schließen"><b>▴</b>${text} schließen</button></div>`;
    k.innerHTML = `<style>${PebsLeiste.stil()}</style><div id="pl-leiste"></div>${zu("hilfe", "mdi:help-circle-outline", "Erklärungen")}${zu("einst", "mdi:cog-outline", "Einstellungen")}`;
    return k;
  }

  static binden(karte) {
    const p = PebsLeiste.stand(karte), w = karte.shadowRoot;
    if (p.gebunden || !w || typeof w.addEventListener !== "function") return;
    p.gebunden = true;
    w.addEventListener("click", (ev) => {
      const el = (ev.composedPath?.() || []).find((x) => x?.dataset?.pl);
      if (!el || !p.knoten?.contains(el)) return;
      ev.stopPropagation();
      const a = el.dataset.pl;
      if (a === "hilfe") PebsLeiste.oeffnen(karte, "hilfe", !p.hilfe);
      else if (a === "einst") PebsLeiste.oeffnen(karte, "einst", !p.einst);
      else if (a === "hilfe-zu" || a === "einst-zu") {
        PebsLeiste.oeffnen(karte, a.startsWith("hilfe") ? "hilfe" : "einst", false);
        // unten geschlossen: die Zeile mit den Zeichen wieder ins Bild holen (nur so weit wie nötig)
        if (el.dataset.unten) {
          const z = p.knoten.querySelector("#pl-leiste");
          if (typeof PebsPosition !== "undefined" && PebsPosition.zeigen) PebsPosition.zeigen(z);
        }
      }
    }, true);
  }

  static leiste(karte) {
    const p = PebsLeiste.stand(karte), o = p.opt, ziel = p.knoten.querySelector("#pl-leiste");
    const mitHilfe = typeof o.hilfe === "function", mitEinst = typeof o.einst === "function" || PebsLeiste.mzDa(p);
    if (!mitEinst && p.einst) p.einst = false;
    const html = !mitHilfe && !mitEinst ? "" : `<div class="pl-leiste">${mitHilfe ? `<button type="button" class="pl-knopf pl-k-hilfe${p.hilfe ? " an" : ""}" data-pl="hilfe" aria-expanded="${p.hilfe}" aria-label="Erklärungen" title="Erklärungen zu dem, was gerade offen ist"><ha-icon icon="mdi:help-circle-outline"></ha-icon></button>` : ""}${mitEinst ? `<button type="button" class="pl-knopf pl-k-einst${p.einst ? " an" : ""}" data-pl="einst" aria-expanded="${p.einst}" aria-label="Einstellungen" title="Einstellungen${o.geaendert ? " – nicht gespeicherte Änderungen" : ""}"><ha-icon icon="mdi:cog-outline"></ha-icon>${o.geaendert ? `<span class="pl-punkt">•</span>` : ""}</button>` : ""}</div>`;
    if (p.leisteHtml !== html) { ziel.innerHTML = html; p.leisteHtml = html; }
  }

  static zeichnen(karte, opt = {}) {
    const w = karte.shadowRoot;
    if (!w || typeof document === "undefined" || typeof w.insertBefore !== "function") return; // Tests ohne echtes DOM: ohne Zeile
    const p = PebsLeiste.stand(karte);
    p.opt = opt;
    const k = PebsLeiste.bauen(karte);
    PebsLeiste.binden(karte);
    if (w.firstChild !== k) w.insertBefore(k, w.firstChild);
    // Versionsnummer der Karte rechts in der Kopfzeile beider Bereiche (opt.version), statt unten in den Erklärungen
    k.querySelectorAll(".pl-version").forEach((v) => { const nr = opt.version || karte.pebsVersion; const s = nr ? `Version ${nr}` : ""; if (v.textContent !== s) v.textContent = s; });
    PebsLeiste.leiste(karte);
    const teil = (titel, html) => (html ? `<div class="pl-teil"><div class="pl-titel">${titel}</div>${html}</div>` : "");
    const hilfe = k.querySelector("#pl-hilfe"), einst = k.querySelector("#pl-einst");
    // zuerst die Einstellungen: Ihre Erklärung („Zu den Einstellungen“) kann dabei erst entstehen
    einst.hidden = !p.einst;
    const eigen = p.einst && typeof opt.einst === "function" ? opt.einst() || "" : "";
    const ziel = k.querySelector("#pl-einst-inhalt");
    // schonen: Bereich nur bei Änderung neu setzen und nie, während darin getippt wird (Karten, die nur Teile neu zeichnen)
    const aktiv = w.activeElement, tippt = opt.schonen && aktiv && ziel.contains(aktiv) && /^(INPUT|TEXTAREA|SELECT)$/.test(aktiv.tagName);
    if (!(opt.schonen && (tippt || p.einstHtml === eigen))) { ziel.innerHTML = eigen; p.einstHtml = eigen; }
    ziel.hidden = !eigen;
    const hilfeAuf = p.hilfe && typeof opt.hilfe === "function";
    hilfe.hidden = !hilfeAuf;
    const hilfeHtml = hilfeAuf
      ? (p.einst && opt.einstHilfe ? teil("Zu den Einstellungen", typeof opt.einstHilfe === "function" ? opt.einstHilfe() : opt.einstHilfe) : "")
        + (opt.hilfe() || []).filter(Boolean).map(([t, h]) => teil(t, h)).join("")
      : "";
    // schonen: Aufgeklapptes bleibt offen, solange sich der Text nicht ändert
    if (!(opt.schonen && p.hilfeHtml === hilfeHtml)) { k.querySelector("#pl-hilfe-inhalt").innerHTML = hilfeHtml; p.hilfeHtml = hilfeHtml; }
  }

  static stil() {
    const grund = "var(--card-background-color, var(--ha-card-background, #fff))";
    return `
      #pl { display: block; color: var(--primary-text-color); font-size: 14px; }
      .pl-leiste { display: flex; justify-content: flex-end; align-items: center; gap: 2px; min-height: 32px; padding: 0 8px; }
      .pl-knopf { position: relative; flex: none; display: flex; align-items: center; justify-content: center; width: 40px; height: 32px; padding: 0; border: 0; border-radius: 8px; background: none; color: var(--secondary-text-color); cursor: pointer; --mdc-icon-size: 20px; }
      .pl-knopf:hover, .pl-knopf:focus-visible { color: var(--primary-color); background: color-mix(in srgb, var(--primary-color) 10%, transparent); outline: none; }
      .pl-knopf.pl-k-einst.an { color: #1976d2; } .pl-knopf.pl-k-hilfe.an { color: var(--success-color, #43a047); }
      .pl-punkt { position: absolute; top: -2px; right: 4px; font-size: 20px; line-height: 1; color: var(--accent-color, #ff9800); }
      .pl { --pl-farbe: #1976d2; --pl-grund: color-mix(in srgb, var(--primary-text-color) 7%, ${grund}); --pl-kopf: color-mix(in srgb, var(--primary-text-color) 28%, ${grund});
        margin: 0 8px 8px; border: 2px solid var(--pl-farbe); border-radius: 12px; overflow: hidden; background: var(--pl-grund); color: var(--primary-text-color); }
      .pl[hidden], .pl-inhalt[hidden] { display: none; }
      .pl-hilfe { --pl-farbe: var(--success-color, #43a047); --pl-grund: color-mix(in srgb, var(--success-color, #43a047) 9%, ${grund}); --pl-kopf: color-mix(in srgb, var(--success-color, #43a047) 46%, ${grund}); }
      .pl-zu { display: flex; align-items: center; gap: 8px; width: 100%; min-height: 26px; margin: 0; padding: 2px 12px; border: 0; border-radius: 0; background: var(--pl-farbe); font: inherit; font-size: 13px; font-weight: 600; color: #fff; cursor: pointer; text-align: left; --mdc-icon-size: 16px; }
      .pl-zu span { flex: 1; min-width: 0; } .pl-zu .pl-version { flex: none; font-style: normal; font-weight: 400; font-size: 12px; opacity: .9; } .pl-zu b { flex: none; font-size: 13px; padding: 0 6px; }
      .pl-zu.unten { justify-content: center; font-weight: 500; } .pl-zu.unten b { padding: 0 6px 0 0; }
      .pl-inhalt { padding: 6px 12px 8px; } .pl-mz:empty { display: none; } .pl-inhalt:not([hidden]) + .pl-mz { border-top: 1px solid var(--divider-color); }
      .pl-titel { margin: 10px -12px 4px; padding: 6px 12px; background: var(--pl-kopf); font-size: 12px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--primary-text-color); }
      .pl-hilfe .pl-inhalt { padding-top: 0; } .pl-hilfe .pl-teil:first-child > .pl-titel { margin-top: 0; }
      .pl-einst #pl-einst-inhalt h3, .pl-einst #pl-einst-inhalt h4 { margin: 14px -12px 8px; padding: 6px 12px; background: var(--pl-kopf); font-size: 13.5px; font-weight: 700; display: flex; align-items: center; gap: 6px; }
      .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: -6px; }
      /* Einstellungen, die die Karte bisher als eigenen Kasten (.einst) in sich zeigte: ohne dessen Rahmen */
      #pl .pl-einst .einst { border: 0; border-radius: 0; padding: 0; margin: 0; background: none; }
      /* Einstellungen, die die Karte bisher als Fenster (.dialog) zeigte: hier ohne Kasten, Schatten und feste Breite */
      #pl .pl-einst .dialog { position: static; width: auto; max-width: none; max-height: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; overflow: visible; transform: none; animation: none; }
      /* … oder als Kasten in der Kopfzeile (.panel.settings mit eigener Überschrift .p-title) */
      #pl .pl-einst .panel { max-width: none; margin: 0; padding: 0; border: 0; border-radius: 0; box-shadow: none; background: none; }
      #pl .pl-einst .panel > .p-title:first-child { display: none; }
      /* Erklärungen als Zeilen – gleich, wie die Karte ihre zugeklappten Erklärungen baut (details.pebs-hilfe, .hilfe, .erkl …) */
      #pl .pl-hilfe details { margin: 0; padding: 0; border: 0; border-radius: 0; background: none; box-shadow: none; }
      #pl .pl-hilfe details + details { border-top: 1px solid color-mix(in srgb, var(--pl-farbe) 18%, transparent); }
      #pl .pl-hilfe details > summary { display: flex; align-items: center; gap: 6px; margin: 0; padding: 8px 0; font-size: 14px; font-weight: 400; color: var(--primary-text-color); cursor: pointer; list-style: none; }
      #pl .pl-hilfe details > summary::-webkit-details-marker { display: none; }
      #pl .pl-hilfe details > summary ha-icon { --mdc-icon-size: 18px; flex: none; color: var(--secondary-text-color); transform: none; }
      #pl .pl-hilfe details > summary .pebs-hilfe-pfeil, #pl .pl-hilfe details > summary .pfeil, #pl .pl-hilfe details > summary ha-icon[icon^="mdi:chevron"] { display: none; }
      #pl .pl-hilfe details > :not(summary) { font-size: 13.5px; line-height: 1.45; color: var(--primary-text-color); }
      #pl .pl-hilfe details ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
      #pl .pl-hilfe details p { margin: 6px 0 0; }
      /* Aufklappbare Zeilen hinterlegt: zugeklappt grau, aufgeklappt oben und unten in der Farbe des Bereichs (hellgrün bzw. hellblau) */
      .pl { --pl-zeile: color-mix(in srgb, var(--primary-text-color) 9%, var(--pl-grund)); --pl-zeile-offen: color-mix(in srgb, var(--pl-farbe) 26%, var(--pl-grund)); }
      #pl .pl details > summary { background-color: var(--pl-zeile); }
      #pl .pl details[open] > summary, #pl .pl details[open]::after { background-color: var(--pl-zeile-offen); }
      #pl .pl details[open]::after { border-top: 0; color: var(--primary-text-color); }
      #pl .pl-hilfe details > summary { margin: 0 -12px; padding: 4px 42px 4px 12px; min-height: 0; }
      #pl .pl-hilfe details > summary::after { right: 12px; }
      #pl .pl-hilfe details[open]::after { margin: 10px -12px 0; padding: 2px 42px 2px 12px; background-position: right 12px center; }
      #pl .pl-einst details[open]::after { padding-top: 2px; padding-bottom: 2px; }
      /* Keine feinen Trennlinien zwischen den Abschnitten der Einstellungen: Die Überschriften-Balken trennen schon */
      #pl .pl-einst #pl-einst-inhalt section { border-top: 0; border-bottom: 0; margin: 0; padding: 0; }
      /* Kein Leerraum vor den Überschriften-Balken: oben direkt unter der Kopfzeile, dazwischen nur 6 px Luft zum Inhalt davor */
      #pl .pl-einst .pl-inhalt { padding-top: 0; }
      #pl .pl-einst #pl-einst-inhalt h3, #pl .pl-einst #pl-einst-inhalt h4 { margin-top: 6px; }
      #pl .pl-einst #pl-einst-inhalt > :first-child > h3:first-child, #pl .pl-einst #pl-einst-inhalt > :first-child > h4:first-child, #pl .pl-einst #pl-einst-inhalt > h3:first-child, #pl .pl-einst #pl-einst-inhalt > h4:first-child { margin-top: 0; }
      #pl .pl-einst #pl-einst-inhalt section > :last-child { margin-bottom: 0; }
      #pl .pl-einst #pl-einst-inhalt hr { display: none; }
      #pl .pl-hilfe details > :not(summary) { margin-top: 8px; }
      @media print { #pl { display: none; } }
    `;
  }
}
// ------------------------------------------------------------------ Ende „Fragezeichen und Zahnrad“

// ─── Auswahl als helles Feld mit Liste (gemeinsamer Baustein „PebsAuswahl“, Fassung 2 vom 1.1.2027) ───────────────────────────
// Wunsch des Nutzers (1.1.2027): Auswahlfelder sollen überall aussehen wie „Gerätekategorie“ in peBs Geräteverwaltung –
// helles Feld mit dem jetzigen Wert und Pfeil, antippen klappt darunter die Liste auf (ab 9 Einträgen mit Suchfeld).
// Gleich in allen peBs-Karten; Änderungen in allen Karten mitziehen.
// Einbinden: PebsAuswahl.anbinden(shadowRoot, "select.st-wahl") – das <select> bleibt im HTML der Karte (und in den
// Tests) unverändert; der Baustein blendet es aus, setzt beim Antippen einer Zeile seinen Wert und löst „change“ aus,
// die Karte merkt also nichts. Nach dem Neuzeichnen der Karte wird eine offene Liste wieder geöffnet.
// Fassung 2: (a) auch für <input list="…"> (Feld mit Vorschlägen): die Vorschläge stehen als Liste da, ein neuer Text
// wird über das Suchfeld angelegt („… neu anlegen“), der Baustein setzt den Wert und löst „input“ und „change“ aus
// (data-pebs-aw-neu="aus": nur Vorhandenes). (b) <select data-pebs-aw-neu>: Neues über das Suchfeld – der Baustein hängt
// eine <option> mit dem Text an und wählt sie; der Wert des Attributs nennt eine Option, die dann nicht gezeigt wird
// (z. B. „Neuer Grund …“). (c) Felder ohne st-wahl füllen die Zeile (pebs-aw-feld); data-pebs-aw-schmal: nur so breit
// wie der Text.
class PebsAuswahl {
  static anbinden(wurzel, auswahl = "select[data-pebs-auswahl]") {
    if (!wurzel || typeof wurzel.querySelectorAll !== "function" || typeof document === "undefined") return null;
    if (!wurzel.__pebsAuswahl) wurzel.__pebsAuswahl = new PebsAuswahl(wurzel, auswahl);
    return wurzel.__pebsAuswahl;
  }

  constructor(wurzel, auswahl) {
    this.wurzel = wurzel;
    this.auswahl = auswahl;
    this.offen = null; // { key, text, rollen }
    this.geplant = false;
    const an = (art, f) => { if (typeof wurzel.addEventListener === "function") wurzel.addEventListener(art, f, true); };
    an("click", (e) => this.klick(e));
    an("input", (e) => this.tippen(e));
    an("keydown", (e) => this.taste(e));
    if (typeof MutationObserver === "function") new MutationObserver(() => this.planen()).observe(wurzel, { childList: true, subtree: true });
    this.planen();
  }

  planen() {
    if (this.geplant) return;
    this.geplant = true;
    Promise.resolve().then(() => { this.geplant = false; try { this.pruefen(); } catch (e) { /* die Karte bleibt bedienbar */ } });
  }

  stil() {
    const w = this.wurzel;
    if (w.querySelector && w.querySelector("style[data-pebs-auswahl]")) return;
    const s = document.createElement("style");
    s.setAttribute("data-pebs-auswahl", "");
    s.textContent = PebsAuswahl.CSS;
    w.appendChild(s);
  }

  schluessel(sel, nr) {
    const teile = [...sel.attributes].filter((a) => a.name.startsWith("data-") && !["data-vorher", "data-spaeter", "data-pebs-aw", "data-pebs-x"].includes(a.name)).map((a) => `${a.name}=${a.value}`);
    return `${teile.join("|") || sel.name || sel.className.replace(/\s*pebs-aw-quelle/, "").replace(/\bst-(?!wahl)\S+/g, "").trim()}#${nr}`;
  }

  istFeld(sel) { return sel.tagName === "INPUT"; }

  // Einträge der Quelle: [{ gruppe }] und [{ wert, text, an, aus }]
  eintraege(sel) {
    if (this.istFeld(sel)) {
      const id = sel.getAttribute("list");
      const dl = id ? [...this.wurzel.querySelectorAll("datalist")].find((d) => d.id === id) : null;
      const werte = dl ? [...dl.querySelectorAll("option")].map((o) => o.value).filter(Boolean) : [];
      if (sel.value && !werte.some((w) => w.toLowerCase() === sel.value.toLowerCase())) werte.push(sel.value);
      const leer = sel.value && !sel.required ? [{ wert: "", text: (sel.getAttribute("placeholder") || "").trim() || "– kein Eintrag –", an: false }] : [];
      return [...leer, ...[...new Set(werte)].map((w) => ({ wert: w, text: w, an: w === sel.value }))];
    }
    const weg = sel.hasAttribute("data-pebs-aw-neu") ? sel.getAttribute("data-pebs-aw-neu") : null;
    const aus = [];
    const eine = (o) => { if (!o.hidden && !(weg && o.value === weg)) aus.push({ wert: o.value, text: o.textContent, an: o.selected, aus: o.disabled }); };
    for (const kind of sel.children) {
      if (kind.tagName === "OPTGROUP") { aus.push({ gruppe: kind.label }); [...kind.children].forEach(eine); } else if (kind.tagName === "OPTION") eine(kind);
    }
    return aus;
  }

  neuErlaubt(sel) { return this.istFeld(sel) ? sel.getAttribute("data-pebs-aw-neu") !== "aus" && !sel.readOnly : sel.hasAttribute("data-pebs-aw-neu"); }

  text(sel) {
    if (this.istFeld(sel)) return sel.value;
    const o = sel.options && sel.options[sel.selectedIndex];
    return o ? o.textContent : "";
  }

  pruefen() {
    const w = this.wurzel;
    const alle = [...w.querySelectorAll(this.auswahl)];
    if (!alle.length) { this.offen = null; return; }
    this.stil();
    const zahl = new Map();
    for (const sel of alle) {
      const roh = this.schluessel(sel, 0);
      const nr = zahl.get(roh) || 0;
      zahl.set(roh, nr + 1);
      const key = this.schluessel(sel, nr);
      let k = sel.nextElementSibling;
      if (!k || !k.classList || !k.classList.contains("pebs-aw-knopf")) {
        k = document.createElement("button");
        k.type = "button";
        k.innerHTML = `<span></span><ha-icon icon="mdi:chevron-down"></ha-icon>`;
        sel.classList.add("pebs-aw-quelle");
        sel.after(k);
      }
      const feld = !sel.classList.contains("st-wahl");
      const klassen = `pebs-aw-knopf ${feld ? (sel.hasAttribute("data-pebs-aw-schmal") ? "pebs-aw-schmal" : "pebs-aw-feld") : ""} ${[...sel.classList].filter((c) => /^st-/.test(c) && c !== "st-wahl").join(" ")}`.replace(/\s+/g, " ").trim();
      if (k.className !== klassen) k.className = klassen;
      if (k.dataset.pebsAw !== key) k.dataset.pebsAw = key;
      if (sel.dataset.pebsAw !== key) sel.dataset.pebsAw = key;
      const t = this.text(sel);
      const zeigen = t || (this.istFeld(sel) ? (sel.getAttribute("placeholder") || "").trim() || "Auswählen …" : "");
      if (k.firstElementChild.textContent !== zeigen) k.firstElementChild.textContent = zeigen;
      if (k.firstElementChild.classList.contains("pebs-aw-leer") !== !t) k.firstElementChild.classList.toggle("pebs-aw-leer", !t);
      const titel = sel.getAttribute("aria-label") || sel.title || "Auswahl";
      if (k.title !== (sel.title || "")) k.title = sel.title || "";
      if (k.getAttribute("aria-label") !== `${titel}: ${t}`) k.setAttribute("aria-label", `${titel}: ${t}`);
      if (k.disabled !== !!sel.disabled) k.disabled = !!sel.disabled;
      const auf = !!this.offen && this.offen.key === key;
      if (k.getAttribute("aria-expanded") !== String(auf)) {
        k.setAttribute("aria-expanded", String(auf));
        k.lastElementChild.setAttribute("icon", `mdi:chevron-${auf ? "up" : "down"}`);
      }
      const box = k.nextElementSibling && k.nextElementSibling.classList && k.nextElementSibling.classList.contains("pebs-aw-box") ? k.nextElementSibling : null;
      if (auf && !box) this.kasten(sel, k);
      if (!auf && box) box.remove();
    }
    if (this.offen && !alle.some((s) => s.dataset.pebsAw === this.offen.key)) this.offen = null;
  }

  zeilen(sel, text) {
    const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
    const klein = String(text || "").trim().toLowerCase();
    const alle = this.eintraege(sel);
    let html = "";
    let kopf = "";
    for (const o of alle) {
      if (o.gruppe !== undefined) { kopf = `<div class="pebs-aw-gruppe">${esc(o.gruppe)}</div>`; continue; }
      if (klein && !o.text.toLowerCase().includes(klein)) continue;
      html += `${kopf}<button type="button" class="pebs-aw-zeile${o.an ? " an" : ""}" data-wert="${esc(o.wert)}"${o.aus ? " disabled" : ""}>${esc(o.text)}</button>`;
      kopf = "";
    }
    const neu = String(text || "").trim().replace(/\s+/g, " ");
    if (neu && this.neuErlaubt(sel) && !alle.some((o) => o.gruppe === undefined && o.wert !== "" && o.text.trim().toLowerCase() === klein)) html += `<button type="button" class="pebs-aw-zeile pebs-aw-neu" data-wert="${esc(neu)}" data-neu="1">„${esc(neu)}“ neu anlegen</button>`;
    if (!html && this.istFeld(sel) && !klein) return `<div class="pebs-aw-gruppe">noch nichts vorhanden – oben eintippen</div>`;
    return html || `<div class="pebs-aw-gruppe">nichts gefunden</div>`;
  }

  kasten(sel, k) {
    const o = this.offen;
    const box = document.createElement("div");
    box.className = "pebs-aw-box";
    box.dataset.pebsAwBox = o.key;
    const neu = this.neuErlaubt(sel);
    const viele = neu || this.eintraege(sel).length > 8;
    box.innerHTML = `${viele ? `<input type="search" class="pebs-aw-suche" maxlength="${Number(sel.getAttribute("maxlength")) || 80}" placeholder="${neu ? "Suchen oder neu …" : "Suchen …"}" aria-label="${neu ? "In der Liste suchen oder neu eingeben" : "In der Liste suchen"}" autocomplete="off">` : ""}<div class="pebs-aw-liste"></div>`;
    const liste = box.lastElementChild;
    if (viele) box.firstElementChild.value = o.text || "";
    liste.innerHTML = this.zeilen(sel, o.text);
    k.after(box);
    if (o.rollen) liste.scrollTop = o.rollen;
    liste.addEventListener("scroll", () => { if (this.offen) this.offen.rollen = liste.scrollTop; }, { passive: true });
    if (o.fokus && viele) { try { box.firstElementChild.focus({ preventScroll: true }); } catch (e) { /* ohne Fokus weiter */ } }
  }

  quelle(el) {
    const key = el && el.dataset && (el.dataset.pebsAw || (el.closest(".pebs-aw-box") || {}).dataset?.pebsAwBox);
    return key ? [...this.wurzel.querySelectorAll(this.auswahl)].find((s) => s.dataset.pebsAw === key) : null;
  }

  ziel(e) {
    const weg = typeof e.composedPath === "function" ? e.composedPath() : [e.target];
    for (const el of weg) {
      if (el === this.wurzel) break;
      if (el && el.classList && (el.classList.contains("pebs-aw-knopf") || el.classList.contains("pebs-aw-zeile") || el.classList.contains("pebs-aw-box"))) return el;
    }
    return null;
  }

  klick(e) {
    const el = this.ziel(e);
    if (!el) return;
    e.stopPropagation();
    if (el.classList.contains("pebs-aw-box")) return; // Suchfeld und Zwischenraum: nichts weiter
    e.preventDefault();
    if (el.classList.contains("pebs-aw-knopf")) {
      if (el.disabled) return;
      const key = el.dataset.pebsAw;
      this.offen = this.offen && this.offen.key === key ? null : { key, text: "", rollen: 0 };
      this.pruefen();
      const box = this.offen && el.nextElementSibling;
      if (box && typeof PebsPosition !== "undefined" && typeof PebsPosition.zeigen === "function") { try { PebsPosition.zeigen(box, { ganz: true }); } catch (x) { /* bleibt, wo es ist */ } }
      return;
    }
    const sel = this.quelle(el);
    if (!sel || el.disabled) return;
    this.waehlen(sel, el.dataset.wert);
  }

  waehlen(sel, wert) {
    const anders = sel.value !== wert;
    this.offen = null;
    if (!this.istFeld(sel) && ![...sel.options].some((o) => o.value === wert)) { // neu angelegt
      const o = document.createElement("option");
      o.value = wert;
      o.textContent = wert;
      o.setAttribute("data-pebs-aw-eigen", ""); // die Karte erkennt daran: eben neu angelegt
      sel.appendChild(o);
    }
    sel.value = wert;
    this.pruefen();
    if (anders && this.istFeld(sel)) sel.dispatchEvent(new Event("input", { bubbles: true }));
    if (anders) sel.dispatchEvent(new Event("change", { bubbles: true }));
    this.planen();
  }

  tippen(e) {
    const feld = e.target && e.target.classList && e.target.classList.contains("pebs-aw-suche") ? e.target : (typeof e.composedPath === "function" ? e.composedPath()[0] : null);
    if (!feld || !feld.classList || !feld.classList.contains("pebs-aw-suche") || !this.offen) return;
    e.stopPropagation();
    const sel = this.quelle(feld);
    if (!sel) return;
    this.offen.text = feld.value;
    this.offen.fokus = true;
    this.offen.rollen = 0;
    feld.nextElementSibling.innerHTML = this.zeilen(sel, feld.value);
  }

  taste(e) {
    const feld = typeof e.composedPath === "function" ? e.composedPath()[0] : e.target;
    if (!feld || !feld.classList || !feld.classList.contains("pebs-aw-suche") || !this.offen) return;
    if (e.key === "Escape") { e.stopPropagation(); this.offen = null; this.pruefen(); return; }
    if (e.key !== "Enter") return;
    e.preventDefault();
    e.stopPropagation();
    const z = feld.nextElementSibling.querySelectorAll("button.pebs-aw-zeile:not([disabled])");
    const sel = this.quelle(feld);
    if (z.length === 1 && sel) this.waehlen(sel, z[0].dataset.wert);
  }
}
PebsAuswahl.CSS = `
  select.pebs-aw-quelle, input.pebs-aw-quelle { display:none !important; }
  button.pebs-aw-knopf.pebs-aw-feld { display:flex; width:100%; justify-content:space-between; min-height:36px; font-size:inherit; }
  button.pebs-aw-knopf.pebs-aw-schmal { font-size:inherit; min-height:36px; }
  button.pebs-aw-knopf > span.pebs-aw-leer { color:var(--secondary-text-color, #727272); }
  button.pebs-aw-zeile.pebs-aw-neu { color:var(--primary-color, #257de0); font-weight:600; }
  button.pebs-aw-knopf { display:inline-flex; align-items:center; gap:6px; max-width:100%; min-height:30px; box-sizing:border-box; margin:0; font:inherit; font-size:.86rem; line-height:1.2; font-weight:400; text-align:left; padding:5px 8px 5px 10px; border-radius:10px; border:1px solid var(--divider-color, rgba(127,127,127,.35)); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); cursor:pointer; }
  button.pebs-aw-knopf > span { min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap; }
  button.pebs-aw-knopf ha-icon { --mdc-icon-size:18px; flex:none; color:var(--secondary-text-color, #727272); }
  button.pebs-aw-knopf[disabled] { opacity:.55; cursor:default; }
  button.pebs-aw-knopf:focus-visible, button.pebs-aw-zeile:focus-visible { outline:2px solid var(--primary-color, #257de0); outline-offset:1px; }
  button.pebs-aw-knopf.st-zu_pruefen > span { color: color-mix(in srgb, var(--warning-color, #ffa600) 70%, var(--primary-text-color, #212121)); font-weight:600; }
  button.pebs-aw-knopf.st-zu_klaeren > span { color: color-mix(in srgb, #e65100 75%, var(--primary-text-color, #212121)); font-weight:600; }
  button.pebs-aw-knopf.st-wartet > span, button.pebs-aw-knopf.st-spaeter > span { color: var(--primary-color, #257de0); font-weight:600; }
  button.pebs-aw-knopf.st-erledigt > span { color: var(--success-color, #43a047); }
  .pebs-aw-box { flex:1 1 100%; width:100%; box-sizing:border-box; border:1px solid var(--divider-color, rgba(127,127,127,.35)); border-radius:12px; padding:8px 10px; margin:6px 0; background:var(--secondary-background-color, rgba(127,127,127,.04)); color:var(--primary-text-color, #212121); font-size:.86rem; font-weight:400; font-style:normal; text-align:left; white-space:normal; cursor:default; }
  input.pebs-aw-suche { display:block; width:100%; box-sizing:border-box; font:inherit; font-size:.88rem; padding:7px 9px; margin:0 0 6px; border-radius:10px; border:1px solid var(--divider-color, rgba(127,127,127,.35)); background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
  .pebs-aw-liste { max-height:min(70vh, 560px); overflow-y:auto; overscroll-behavior:contain; }
  button.pebs-aw-zeile { display:block; width:100%; box-sizing:border-box; margin:0; text-align:left; font:inherit; color:inherit; background:none; border:0; border-top:1px solid var(--divider-color, rgba(127,127,127,.35)); border-radius:0; padding:9px 8px; cursor:pointer; overflow-wrap:anywhere; }
  button.pebs-aw-zeile:first-child, .pebs-aw-gruppe + button.pebs-aw-zeile { border-top:0; }
  button.pebs-aw-zeile.an { background:rgba(37,125,224,.12); }
  button.pebs-aw-zeile:hover { background:rgba(127,127,127,.12); }
  button.pebs-aw-zeile[disabled] { opacity:.5; cursor:default; }
  .pebs-aw-gruppe { font-size:.72rem; letter-spacing:.04em; text-transform:uppercase; color:var(--secondary-text-color, #727272); padding:8px 8px 3px; }
`;

// ------------------------------------------------------------------ „Für dich“ (gleich in allen peBs-Karten)
// Kasten unter jedem Abschnitt, der nur etwas auflistet: Was heißt das für mich? Drei Arten: „nichts“ = nichts zu tun
// (grün), „kann“ = freiwillig (blau), „frage“ = wartet auf eine Antwort (orange, immer mit dem Weg dorthin). Davor steht
// im Abschnitt ein Satz, was die Liste zeigt und woher sie kommt.
// Einbinden: PebsFuerDich.anbinden(shadowRoot); im HTML: PebsFuerDich.html("nichts", "Nichts zu tun. …") – der Text ist
// fertiges HTML, Namen aus Daten vorher mit esc() sichern.
class PebsFuerDich {
  static html(art, text) {
    const a = PebsFuerDich.ARTEN[art] ? art : "nichts";
    return `<div class="pebs-fd ${a}"><ha-icon icon="${PebsFuerDich.ARTEN[a]}"></ha-icon><div><b>Für dich:</b> ${text}</div></div>`;
  }

  static anbinden(wurzel) {
    if (!wurzel || PebsFuerDich.gebunden.has(wurzel)) return;
    PebsFuerDich.gebunden.add(wurzel);
    try {
      const blatt = new CSSStyleSheet();
      blatt.replaceSync(PebsFuerDich.stil());
      wurzel.adoptedStyleSheets = [...(wurzel.adoptedStyleSheets || []), blatt];
    } catch (e) {
      // ältere Browser oder Tests ohne echtes DOM: der Text steht da, nur ohne Farbe
    }
  }

  static stil() {
    return `
      .pebs-fd { display: flex; gap: 7px; align-items: flex-start; margin: 8px 0; padding: 6px 9px; border-radius: 8px; font-size: 13px; line-height: 1.45; color: var(--primary-text-color); background: rgba(67, 160, 71, .12); }
      .pebs-fd > ha-icon { --mdc-icon-size: 17px; flex: none; margin-top: 1px; color: #43a047; }
      .pebs-fd > div { min-width: 0; overflow-wrap: anywhere; }
      .pebs-fd.kann { background: rgba(30, 136, 229, .12); }
      .pebs-fd.kann > ha-icon { color: #1e88e5; }
      .pebs-fd.frage { background: rgba(251, 140, 0, .15); }
      .pebs-fd.frage > ha-icon { color: #fb8c00; }
    `;
  }
}
PebsFuerDich.ARTEN = { nichts: "mdi:check-circle-outline", kann: "mdi:pencil-outline", frage: "mdi:help-circle-outline" };
PebsFuerDich.gebunden = new WeakSet();
// ------------------------------------------------------------------ Ende „Für dich“

// ------------------------------------------------------------------ Reiterleiste halten (gleich in allen peBs-Karten damit)
// Passt die Reiterleiste nicht ganz ins Bild, rollt sie waagerecht. Zeichnet die Karte alles neu, ist die Leiste ein neues
// Element und stünde wieder am Anfang – der gerade angetippte Reiter wäre nicht mehr zu sehen. Der Baustein merkt sich, wie
// weit sie gerollt ist, und setzt das vor dem nächsten Bild wieder ein. Nach einem Wechsel des Reiters (auch durch einen
// Sprung) rollt er nur so weit, dass der gewählte ganz zu sehen ist.
// Einbinden: PebsReiter.anbinden(this.shadowRoot) direkt nach attachShadow; mehrfaches Anbinden schadet nicht.
const PebsReiter = {
  gebunden: new WeakSet(),

  anbinden(wurzel, auswahl = ".tabs") {
    if (!wurzel || PebsReiter.gebunden.has(wurzel) || typeof MutationObserver === "undefined" || typeof wurzel.addEventListener !== "function") return;
    PebsReiter.gebunden.add(wurzel);
    let leiste = null; // die Leiste, die gerade im Bild ist
    let links = 0; // wie weit sie gerollt ist
    let reiter = ""; // der gewählte Reiter
    let bild = 0;
    const halten = (nochmal = true) => {
      const l = wurzel.querySelector(auswahl);
      if (!l) return;
      const an = l.querySelector('.an, .aktiv, [aria-selected="true"]');
      const name = an ? an.dataset.tab || an.dataset.wert || an.dataset.aktion || an.textContent : "";
      if (l === leiste && name === reiter) return;
      if (!l.clientWidth) { // ha-card zeigt ihren Inhalt erst im nächsten Schritt
        if (nochmal && !bild) bild = requestAnimationFrame(() => { bild = 0; halten(false); });
        return;
      }
      if (l !== leiste) { leiste = l; l.scrollLeft = links; }
      if (name !== reiter) {
        reiter = name;
        const r = l.getBoundingClientRect(), a = an?.getBoundingClientRect();
        if (a && a.left < r.left + 12) l.scrollLeft -= r.left + 12 - a.left;
        else if (a && a.right > r.right - 12) l.scrollLeft += a.right - r.right + 12;
      }
      links = l.scrollLeft;
    };
    try {
      wurzel.addEventListener("scroll", (ev) => { if (ev.target === leiste) links = leiste.scrollLeft; }, { passive: true, capture: true });
      new MutationObserver(() => halten()).observe(wurzel, { childList: true, subtree: true });
    } catch (_e) { /* Tests ohne echtes DOM: ohne Halt */ }
  },
};
// ------------------------------------------------------------------ Ende „Reiterleiste halten“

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
      // Ohne frisches pointerdown hier prüfen: Am Handy schluckt der Griff zum Vergrößern niedriger Textfelder (unten rechts,
      // für Finger größer) die Berührung, nur mousedown und click kommen an (seit 28.12.2026).
      const t = this.treffer;
      if (!t || t.el !== e.target || Date.now() - t.zeit > 2500) this.runter(e);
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
          ...(PebsWeitergeben.reiterVon(karte) ? { reiter: PebsWeitergeben.reiterVon(karte) } : {}),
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

  // ---- Fragen an Claude zählen (orange Zahl am Eintrag, am Bereich und am Reiter)

  static reiterVon(karte) {
    try {
      const r = karte && typeof karte.pebsReiter === "function" ? karte.pebsReiter() : "";
      const t = String(r || "").trim();
      return /^[^\s<>"'`\\/?#&]{1,40}$/.test(t) ? t : "";
    } catch (x) {
      return "";
    }
  }

  static claudeWerte(karte) {
    const h = karte && karte._hass;
    const st = h && h.states && h.states[PebsWeitergeben.CLAUDE_SENSOR];
    return (st && st.attributes) || {};
  }

  static claudeOffen(karte, ...eintraege) {
    const s = PebsWeitergeben.claudeWerte(karte).claude_schluessel;
    if (!s || typeof s !== "object") return 0;
    return eintraege.flat(4).filter(Boolean).reduce((n, e) => {
      const k = typeof e === "string" ? e : PebsWeitergeben.schluessel(e);
      return n + (Number(s[k]) || 0);
    }, 0);
  }

  static claudeAnzahl(karte, quelle, ...ids) {
    return PebsWeitergeben.claudeOffen(karte, ids.flat(4).filter((id) => id !== undefined && id !== null && id !== "").map((id) => ({ id: String(id), quelle })));
  }

  static claudeJeReiter(karte, quelle, reiter = [], rest = reiter[0]) {
    const r = PebsWeitergeben.claudeWerte(karte).claude_reiter;
    const q = r && typeof r === "object" && r[quelle] && typeof r[quelle] === "object" ? r[quelle] : {};
    const aus = {};
    reiter.forEach((x) => { aus[x] = 0; });
    Object.entries(q).forEach(([x, n]) => {
      const ziel = Object.prototype.hasOwnProperty.call(aus, x) ? x : rest;
      if (ziel !== undefined) aus[ziel] = (aus[ziel] || 0) + (Number(n) || 0);
    });
    return aus;
  }

  static claudeReiter(karte, quelle, reiter) {
    const r = PebsWeitergeben.claudeWerte(karte).claude_reiter;
    const q = r && typeof r === "object" ? r[quelle] : null;
    if (!q || typeof q !== "object") return 0;
    if (reiter === undefined || reiter === null) return Object.values(q).reduce((n, x) => n + (Number(x) || 0), 0);
    return Number(q[String(reiter)]) || 0;
  }

  static claudeZahl(karte, n, opt = {}) {
    const z = Number(n) || 0;
    if (z <= 0) return "";
    if (karte) PebsWeitergeben.binden(karte);
    const titel = opt.titel || `${z === 1 ? "1 Frage" : `${z} Fragen`} an Claude – offen oder die Antwort noch nicht gesehen`;
    return `<span class="pebs-claude-zahl" title="${PebsWeitergeben.esc(titel)}"><ha-icon icon="mdi:chat-question-outline"></ha-icon>${z > 99 ? "99+" : z}</span>`;
  }

  static claudeNeu(karte, hass) {
    const st = hass && hass.states && hass.states[PebsWeitergeben.CLAUDE_SENSOR];
    if (!karte || karte.__pebsClaudeObj === st) return false;
    karte.__pebsClaudeObj = st;
    const a = (st && st.attributes) || {};
    const stand = JSON.stringify([a.claude_schluessel || null, a.claude_reiter || null]);
    const erst = karte.__pebsClaudeStand === undefined;
    if (karte.__pebsClaudeStand === stand) return false;
    karte.__pebsClaudeStand = stand;
    return !erst;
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
PebsWeitergeben.CLAUDE_SENSOR = "sensor.pebs_assistent_in_arbeit"; // Zahlen der Fragen an Claude (Assistent ab 1.97.0)
PebsWeitergeben.STIL = `.pebs-claude-zahl { display:inline-flex; align-items:center; justify-content:center; gap:2px; box-sizing:border-box;
    min-width:20px; height:20px; padding:0 6px 0 4px; margin-inline-start:6px; border-radius:10px; font-size:12px; font-weight:600; line-height:1;
    letter-spacing:0; vertical-align:middle; flex:none; white-space:nowrap; background:var(--accent-color, #ff9800); color:var(--text-accent-color, #fff); }
  .pebs-claude-zahl ha-icon { --mdc-icon-size:13px; width:13px; height:13px; display:inline-flex; flex:none; margin:0; color:inherit; }
  .pebs-wg { display:flex; flex-wrap:wrap; align-items:center; gap:6px; margin:8px 0 2px; }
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
// peBs-ha-assistent). Die Kurzzeilen aller gezeigten Einträge holt der Baustein gesammelt mit einem Aufruf kurz nach
// dem Zeichnen (gemerkt PebsVerbund.MERKEN_MS), das Aufgeklappte beim Antippen. Er zeichnet nur seine eigene Zeile
// neu – die Karte muss dafür nichts tun. Klicks fängt er an this.shadowRoot ab (Erfassungsphase).
// Buchungen an Ort und Stelle (ab 02.01.2027, statt Sprung in die Kontoauszüge): PebsVerbund.buchungen(karte, id, filter,
// text) gibt eine Zeile „Buchungen: <text>“ zurück, die beim Antippen die Buchungen aus peBs Kontoauszüge darunter zeigt –
// filter wie im Dienst „buchungen“ (suche, ids, vertraege …). Fehlt peBs Kontoauszüge, fehlt die Zeile.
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
    const kopf = `<div class="pebs-vb-kopf" data-pebs-vb-auf="${k}"${PebsKlappen.kopf(auf, true)} role="button" tabindex="0" title="${auf ? "Zuklappen" : "Alles zeigen, was die anderen peBs-Integrationen dazu wissen"}">`
      + `<ha-icon icon="mdi:link-variant"></ha-icon><span><b>Dazu in anderen Integrationen:</b> ${esc(d.kurz || `${d.anzahl} Treffer`)}</span></div>`;
    return kopf + erledigt + (auf ? `<div class="pebs-vb-inhalt">${PebsVerbund.voll(k)}</div>${PebsKlappen.fuss(`data-pebs-vb-auf="${k}"`)}` : "");
  }

  // Zeile „Buchungen“, die sich an Ort und Stelle öffnet
  static buchungen(karte, id, filter, text = "") {
    if (!karte?._hass?.services?.pebs_kontoauszuege?.buchungen || !filter) return "";
    const k = `b${PebsVerbund.schluessel({ herkunft: "buchungen", id: `${id}|${JSON.stringify(filter)}` })}`;
    const alt = PebsVerbund.listen.get(k) || {};
    PebsVerbund.listen.set(k, { ...alt, filter, text, zeigen: alt.zeigen || 25 });
    PebsVerbund.binden(karte);
    return `<div class="pebs-vb pebs-vb-b" data-pebs-vb="${k}">${PebsVerbund.buchZeile(k)}</div>`;
  }

  static buchZeile(k) {
    const esc = PebsVerbund.esc;
    const e = PebsVerbund.listen.get(k);
    if (!e) return "";
    const auf = PebsVerbund.offen.has(k);
    const kopf = `<div class="pebs-vb-kopf" data-pebs-vb-auf="${k}"${PebsKlappen.kopf(auf, true)} role="button" tabindex="0" aria-expanded="${auf}"><ha-icon icon="mdi:bank-outline"></ha-icon><span><b>Buchungen:</b> ${esc(e.text || "aus den Kontoauszügen")}</span></div>`;
    if (!auf) return kopf;
    const r = e.r;
    const eur = (v) => `${Number(v || 0).toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} €`;
    const tag = (s) => String(s || "").slice(0, 10).split("-").reverse().join(".");
    const liste = (r && r.buchungen) || [];
    const innen = e.fehler ? `<div class="pebs-vb-klein">${esc(e.fehler)}</div>` : !r ? `<div class="pebs-vb-klein">Buchungen werden geladen …</div>`
      : liste.map((b) => {
        const fund = b.zweck_fund || {};
        return `<div class="pebs-vb-buchung"><div class="pebs-vb-btitel"><b>${esc(b.name_eigen || b.gegenpartei || "Buchung")}</b><b class="${b.betrag < 0 ? "minus" : "plus"}">${eur(b.betrag)}</b></div>`
          + `<div class="pebs-vb-klein">${tag(b.datum)} · ${esc(b.konto || "")} · ${esc(b.kategorie || "")}${b.umbuchung ? " · Umbuchung, zählt nicht mit" : ""}</div>`
          + `<div>${b.betrag > 0 ? "Absender" : "Empfänger"}: <b>${esc(b.empfaenger || b.gegenpartei || "nicht angegeben")}</b></div>`
          + (fund.text ? `<div class="pebs-vb-zweck">${esc(fund.text)}</div>` : "")
          + (b.zweck ? `<div class="${fund.text ? "pebs-vb-klein" : "pebs-vb-zweck"}">${esc(b.zweck)}</div>` : fund.text ? "" : `<div class="minus">Kein Verwendungszweck angegeben</div>`)
          + (b.notiz ? `<div class="pebs-vb-klein">Notiz: ${esc(b.notiz)}</div>` : "") + "</div>";
      }).join("") || `<div class="pebs-vb-klein">Keine passende Buchung in den Kontoauszügen gefunden.</div>`;
    const rest = r ? r.anzahl - liste.length : 0;
    return `${kopf}<div class="pebs-vb-inhalt">${innen}${rest > 0 ? `<div><button type="button" class="pebs-vb-mehr" data-pebs-vb-mehr="${k}" data-pebs-weiter>Weitere ${Math.min(50, rest)} von ${rest} zeigen</button></div>` : ""}</div>${PebsKlappen.fuss(`data-pebs-vb-auf="${k}"`)}`;
  }

  static async buchLaden(karte, k) {
    const e = PebsVerbund.listen.get(k);
    if (!e || !karte?._hass) return;
    try {
      const w = await karte._hass.callWS({ type: "call_service", domain: "pebs_kontoauszuege", service: "buchungen", service_data: { sortierung: "datum_ab", ...e.filter, pro_seite: e.zeigen }, return_response: true });
      PebsVerbund.listen.set(k, { ...PebsVerbund.listen.get(k), r: (w && w.response) || { buchungen: [], anzahl: 0 }, fehler: "" });
    } catch (x) {
      PebsVerbund.listen.set(k, { ...PebsVerbund.listen.get(k), fehler: `Buchungen nicht geladen: ${x.message || x}` });
    }
    PebsVerbund.zeichnen(k);
  }

  // Treffer aus den Kontoauszügen: statt „Öffnen“ die Buchung bzw. die Zahlungen des Vertrags gleich dort
  static buchTreffer(t) {
    const q = new URLSearchParams(String(t.link?.pfad || "").split("?")[1] || "");
    const suche = q.get("pebs_suche"), vertrag = q.get("pebs_vertrag");
    const karte = PebsVerbund.karteZuletzt || [...PebsVerbund.karten][0];
    if ((!suche && !vertrag) || !/kontoausz/i.test(t.domain || "") && !vertrag) return "";
    return PebsVerbund.buchungen(karte, `treffer:${suche || vertrag}`, suche ? { suche } : { vertraege: [vertrag] }, suche ? "diese Buchung ganz" : "alle Zahlungen dieses Vertrags");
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
        const buch = PebsVerbund.buchTreffer({ ...t, domain: g.domain || t.domain || "" });
        const link = !buch && t.link && t.link.pfad ? `<a href="#" data-pebs-vb-link="${esc(t.link.pfad)}" title="Dort öffnen">Öffnen</a>` : "";
        return `<div class="pebs-vb-treffer"><div class="pebs-vb-titel">${esc(t.titel || "")}${stand}${link}</div>${t.text ? `<div class="pebs-vb-text">${esc(t.text)}</div>` : ""}${buch}</div>`;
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
      w.querySelectorAll(`[data-pebs-vb="${k}"]`).forEach((el) => { el.innerHTML = PebsVerbund.listen.has(k) ? PebsVerbund.buchZeile(k) : PebsVerbund.zeile(k); });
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
      const mehr = t.closest("[data-pebs-vb-mehr]");
      const auf = link || mehr ? null : t.closest("[data-pebs-vb-auf]");
      if (!link && !auf && !mehr) return;
      if (ev.type === "keydown" && ev.key !== "Enter" && ev.key !== " ") return;
      ev.preventDefault();
      ev.stopPropagation();
      if (link) {
        PebsVerbund.navigieren(link.dataset.pebsVbLink);
        return;
      }
      if (mehr) {
        const e = PebsVerbund.listen.get(mehr.dataset.pebsVbMehr);
        if (e) e.zeigen += 50;
        PebsVerbund.buchLaden(karte, mehr.dataset.pebsVbMehr);
        return;
      }
      const k = auf.dataset.pebsVbAuf;
      if (PebsVerbund.offen.has(k)) PebsVerbund.offen.delete(k);
      else {
        PebsVerbund.offen.add(k);
        const r = PebsVerbund.cache.get(k);
        if (PebsVerbund.listen.has(k)) PebsVerbund.buchLaden(karte, k);
        else if (!r || !r.voll) PebsVerbund.vollLaden(karte, k);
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
PebsVerbund.listen = new Map(); // Buchungen an Ort und Stelle: Schlüssel → { filter, text, zeigen, r, fehler }
PebsVerbund.offen = new Set();
PebsVerbund.wartend = new Set();
PebsVerbund.karten = new Set();
PebsVerbund.karteZuletzt = null;
PebsVerbund.uhr = null;
PebsVerbund.STIL = `.pebs-vb { margin:6px 0 0; font-size:.85rem; line-height:1.35; }
  .pebs-vb:empty { display:none; }
  .pebs-vb .pebs-vb-kopf { min-height:34px; box-sizing:border-box; }
  .pebs-vb .pebs-vb-buchung { padding:5px 0; border-bottom:1px solid var(--divider-color, #ddd); overflow-wrap:anywhere; color:var(--primary-text-color, #212121); }
  .pebs-vb .pebs-vb-btitel { display:flex; justify-content:space-between; gap:10px; }
  .pebs-vb .pebs-vb-btitel .minus, .pebs-vb .minus { color:var(--error-color, #db4437); } .pebs-vb .plus { color:var(--success-color, #43a047); }
  .pebs-vb .pebs-vb-zweck { color:var(--info-color, #039be5); font-weight:500; }
  .pebs-vb .pebs-vb-mehr { font:inherit; font-size:.8rem; border:1px solid var(--divider-color, #ddd); border-radius:14px; padding:4px 10px; cursor:pointer;
    background:var(--card-background-color, #fff); color:var(--primary-text-color, #212121); }
  .pebs-vb .pebs-vb-kopf { display:flex; align-items:center; gap:6px; padding:5px 8px; border-radius:8px; cursor:pointer;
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
    PebsReiter.anbinden(this.shadowRoot); // Reiterleiste bleibt beim Neuzeichnen, wo sie ist
    PebsFuerDich.anbinden(this.shadowRoot); // Kasten „Für dich“ unter Abschnitten, die nur etwas auflisten
    PebsAuswahl.anbinden(this.shadowRoot, "select.st-wahl"); // Zustand als helles Feld mit Liste
    PebsAz.anbinden(this.shadowRoot); // Auswahllisten von A bis Z
    PebsKlappen.anbinden(this.shadowRoot); // Doppelpfeil und Zeile „Zuklappen“ an allem Aufklappbaren
    PebsEinblenden.fuer(this).aktionen = (el) => el.dataset.aktion === "zu-tab";
    PebsEinblenden.fuer(this).orte = ".kacheln, .g-summe, .knoepfe, li, .klein";
    PebsAktualisieren.anbinden(this.shadowRoot); // animierte Aktualisieren-Knöpfe
    this._tab = "uebersicht";
    this._offen = new Set();
    this._d = null;
    this._fehler = null;
    this._breite = 600;
    this._rechner = {};
  }

  static getStubConfig() { return {}; }

  // Welche der beiden Karten (KARTEN): „Erbe & Vorsorge“ legt es fest. Bei der Haus-Karte führt die alte Einstellung
  // „tab: vorsorge“ (bis 1.10) ebenfalls dorthin.
  static get KARTE() { return "haus"; }

  setConfig(config) {
    this._config = config || {};
    const fest = this.constructor.KARTE;
    const alt = ["vorsorge"].includes(this._config.tab) ? this._config.tab : null;
    this._karte = KARTEN[fest] && fest !== "haus" ? fest : alt || "haus";
    const hausTab = (t) => TABS.some(([k]) => k === t);
    if (this._karte !== "haus") this._tab = KARTEN[this._karte].tab;
    else if (hausTab(this._config.tab)) this._tab = this._config.tab;
    else if (!hausTab(this._tab)) this._tab = "uebersicht";
  }

  get _haus() { return this._karte !== "vorsorge"; }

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
    // ab 1.23.0: Sprung aus „Verarbeitet und weitergeleitet an“ im peBs Assistenten – ?pebs_tab=<Reiter>
    const tab = new URLSearchParams(location.search).get("pebs_tab");
    const kt = tab ? location.pathname + location.search : "";
    if (kt && kt !== this._sprungZuletzt) {
      this._sprungZuletzt = kt;
      if (this._haus && TABS.some(([t]) => t === tab)) { this._tab = tab; if (this._d) this._render(); }
      return;
    }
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
    if (PebsWeitergeben.claudeNeu(this, hass) && !erst && this._d) this._render();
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

  /* Meldung über dem Inhalt; mit aktion = { aktion, text } ein Knopf darin (z. B. „Rückgängig“, ab 1.26.0) – dann
     bleibt sie länger stehen. Sie übersteht das Neuzeichnen und bleibt beim Rollen oben im Bild. */
  _meldung(text, aktion = null) {
    this._mInhalt = { text, aktion, bis: Date.now() + (aktion ? 15000 : 6000) };
    clearTimeout(this._mt);
    this._mt = setTimeout(() => { this._mInhalt = null; this._meldungZeigen(); }, aktion ? 15000 : 6000);
    this._meldungZeigen();
  }

  _meldungZeigen() {
    const m = this.shadowRoot.querySelector(".meldung");
    if (!m) return;
    const i = this._mInhalt;
    if (!i || Date.now() > i.bis) { m.hidden = true; m.textContent = ""; return; }
    m.innerHTML = `${esc(i.text)}${i.aktion ? ` <button class="link meldung-knopf" data-aktion="${esc(i.aktion.aktion)}"><ha-icon icon="mdi:undo-variant"></ha-icon>${esc(i.aktion.text)}</button>` : ""}`;
    m.hidden = false;
    m.querySelector("[data-aktion]")?.addEventListener("click", (ev) => { ev.stopPropagation(); this._aktion(ev.currentTarget, ev); });
  }

  // ------------------------------------------------------------------ Rahmen

  _render() {
    if (this._mk.halten(() => this._render())) return;
    const d = this._d;
    const status = this._hass?.states[STATUS_SENSOR];
    let inhalt;
    if (this._fehler) inhalt = `<div class="leer">Daten konnten nicht geladen werden: ${esc(this._fehler)}</div>`;
    else if (!d || !d.kennzahlen) inhalt = `<div class="leer">Lade Daten … (Status: ${esc(status?.state || "–")})</div>`;
    else {
      try { inhalt = this[`_tab_${this._tab}`]?.() ?? ""; } catch (err) { inhalt = `<div class="leer">Anzeige fehlgeschlagen: ${esc(err?.message || err)}</div>`; }
    }
    // Nur die Haus-Karte hat Tabs (und den Druck der Übersicht); Erbe & Vorsorge zeigt nur ihren Bereich
    const haus = this._haus;
    const tabs = haus ? TABS.map(([k, t, i]) => `<button class="tab ${k === this._tab ? "an" : ""}" data-tab="${k}"><ha-icon icon="${i}"></ha-icon><span>${t}</span>${this._offeneHinweise(k).length ? `<span class="g-zahl" title="${this._offeneHinweise(k).length} offen">${this._offeneHinweise(k).length}</span>` : ""}${PebsWeitergeben.claudeZahl(this, PebsWeitergeben.claudeReiter(this, HERKUNFT, k))}</button>`).join("") : "";
    const zustand = status?.state || "–";
    const meldungen = status?.attributes?.meldungen || [];
    this.shadowRoot.innerHTML = `
      <style>${this._css()}</style>
      <ha-card>
        <div class="kopf">
          <div><div class="titel">${(KARTEN[this._karte] || KARTEN.haus).titel}</div>
            <div class="unter">${pebsStand(d?.stand)} · ${esc(zustand)}${meldungen.length ? ` · <span class="warn" title="${esc(meldungen.join(" | "))}">${esc(meldungen[0])}${meldungen.length > 1 ? ` (+${meldungen.length - 1})` : ""}</span>` : ""}</div></div>
          <div class="knoepfe">
            ${haus ? `<button class="knopf flach" data-aktion="drucken" title="Übersicht drucken"><ha-icon icon="mdi:printer-outline"></ha-icon></button>` : ""}
            <button class="knopf" data-aktion="aktualisieren" data-pebs-ak${zustand === "holt" ? '="laeuft"' : ""} title="Dokumente, Mails, Preise und Paperless-Übersicht neu holen"><ha-icon icon="mdi:refresh"></ha-icon><span>Aktualisieren</span></button>
          </div>
        </div>
        ${haus ? `<nav class="tabs">${tabs}</nav>` : ""}
        <div class="meldung" hidden></div>
        <div class="inhalt">${d && d.kennzahlen ? this._summeOben() : ""}${inhalt}</div>
        <div class="tooltip" hidden></div>
        <div class="fuss">${{ vorsorge: "Sachliche Übersicht mit Quellen – keine Rechts- oder Steuerberatung" }[this._karte] || "Sachliche Übersicht mit Quellen – keine Rechts-, Steuer- oder Energieberatung"} · peBs Strom &amp; Wasser v${VERSION}</div>
      </ha-card>`;
    this._plZeichnen();
    PebsEinblenden.fuer(this).zeichnen(); // Aufgeklapptes an Ort und Stelle, vor dem Anbinden der Klicks
    this._verdrahten();
    this._meldungZeigen();
  }

  /* Zeile mit Fragezeichen und Zahnrad über der Karte (Baustein PebsLeiste, ab 2.2.0): Die Erklärungen stehen nur noch
     hinter dem Fragezeichen – zuerst die zum offenen Reiter, dann die allgemeinen. Hinter dem Zahnrad stehen die
     Einstellungen des Tarif-Checks (nur Haus-Karte; früher unten im Reiter „Tarif-Check“). */
  _plZeichnen() {
    const d = this._d; const da = d && d.kennzahlen && !this._fehler;
    const name = this._haus ? `Zum Reiter „${(TABS.find((t) => t[0] === this._tab) || [])[1] || ""}“` : "Zu dieser Karte";
    PebsLeiste.zeichnen(this, {
      hilfe: da ? () => [[name, this._hilfeTab(this._tab)], ["Allgemein", this._hilfeAllgemein()]] : undefined,
      einst: da && this._haus && d.tarifcheck && !d.tarifcheck.fehler ? () => this._tarifEinstHtml() : undefined,
      einstHilfe: () => this._hilfe("einst", "Was sich hier einstellen lässt", [
        "<b>Tarif-Check:</b> Smart Meter vorhanden (sonst rechnet der dynamische Tarif die Mehrkosten des Messsystems ein), ab welcher Ersparnis „lohnt sich“ gilt und wie viel das Auto je Stunde höchstens lädt. „Speichern“ rechnet den Tarif-Check neu.",
        "<b>Gemeinde &amp; Versorger, Quellen, Haushalt:</b> stehen nicht hier, sondern unter Einstellungen → Geräte &amp; Dienste → peBs Strom &amp; Wasser → Konfigurieren.",
        "<b>Im Menü mitzählen:</b> Die Schalter darunter gehören zu „peBs Menü-Zahlen“ und gelten sofort.",
      ]),
      neu: () => this._render(),
    });
  }

  pebsEinstellungenPlatz() { return PebsLeiste.platz(this); }

  get pebsVersion() { return VERSION; } // steht rechts in der Kopfzeile des grünen und des blauen Bereichs

  // Einstellungen des Tarif-Checks – seit 2.2.0 im blauen Bereich hinter dem Zahnrad
  _tarifEinstHtml() {
    const ein = this._d?.tarifcheck?.einstellungen || {};
    return `<h4>Tarif-Check</h4><form class="formular" data-form="tarifcheck">
        <label>Smart Meter vorhanden?<select name="smart_meter">${[["unbekannt", "weiß nicht"], ["ja", "ja"], ["nein", "nein"]].map(([k, n]) => `<option value="${k}" ${k === (ein.smart_meter || "unbekannt") ? "selected" : ""}>${n}</option>`).join("")}</select></label>
        <label>„Lohnt sich“ ab (€ im Jahr)<input name="schwelle_eur" inputmode="decimal" value="${fmtZahl(ein.schwelle_eur ?? 50, 0)}"></label>
        <label>Auto lädt höchstens (kWh je Stunde)<input name="auto_kwh_h" inputmode="decimal" value="${fmtZahl(ein.auto_kwh_h ?? 10, 1)}"></label>
        <div class="knoepfe"><button class="knopf" type="submit">Speichern</button></div></form>
        <div class="klein">Ohne Smart Meter rechnet der dynamische Tarif die Mehrkosten des Messsystems ein. Die Pauschalen für einen dynamischen Tarif ohne recherchierte Netzentgelte stehen in den Einstellungen der Integration („Dynamischer Tarif“).</div>`;
  }

  /* Zugeklappte Erklärung; ob offen oder zu, bleibt beim Neuzeichnen erhalten. Leere Punkte (false, "") fallen weg. */
  _hilfe(key, titel, punkte, nachsatz = "") {
    this._offenMerken();
    return `<details class="pebs-hilfe" data-hilfe="${key}"${this._hilfeOffen.has(key) ? " open" : ""}><summary><ha-icon icon="mdi:help-circle-outline"></ha-icon><span>${titel}</span></summary><div class="pebs-hilfe-text"><ul>${punkte.filter(Boolean).map((p) => `<li>${p}</li>`).join("")}</ul>${nachsatz ? `<p>${nachsatz}</p>` : ""}</div></details>`;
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
    // Bedienung – gleich in beiden Karten
    const bedienung = [
      "<b>Kasten „Für dich“ (neu in 2.12):</b> Unter Abschnitten, die nur etwas auflisten, steht jetzt, was das für dich heißt. <b>Grün</b>: nichts zu tun. <b>Blau</b>: freiwillig, wenn du magst. <b>Orange</b>: Hier wartet eine Antwort von dir – mit dem Weg dorthin.",
      "<b>Sprung in den Berater – und genau dorthin zurück (neu mit peBs Assistent 1.126):</b> „Im Berater entscheiden“ und „Im Berater ansehen“ landen genau beim betroffenen Eintrag – auch wenn er dort schon zurückgestellt oder erledigt ist. Er ist umrandet und steht oben im Bild. „Zurück zu …“ und die Zurück-Geste führen in denselben Reiter an dieselbe Stelle – mit allem, was dort aufgeklappt, gefiltert oder gesucht war. Ist der Eintrag im Berater inzwischen erledigt oder zurückgestellt, geht es hier beim nächsten weiter. Gemerkt wird das nur auf diesem Gerät.",
      "<b>Fragezeichen und Zahnrad (neu in 2.2):</b> Alle Erklärungen stehen jetzt hinter dem <b>Fragezeichen</b> rechts über der Karte – zuerst die zum gerade offenen Reiter, darunter die allgemeinen. Hinter dem <b>Zahnrad</b> daneben stehen die Einstellungen des Tarif-Checks (früher unten im Reiter „Tarif-Check“) und die Schalter „Im Menü mitzählen“. Beide Bereiche schließt du oben oder unten an der farbigen Zeile.",
      "<b>Auf- und Zuklappen (neu in 2.2):</b> Jede aufklappbare Zeile zeigt rechts einen Doppelpfeil und reagiert auf ganzer Breite. Ist sie offen, steht an ihrem Ende die Zeile „Zuklappen“. Neu in 2.10: Kacheln, „Zum Tarif-Check“ und andere Verweise zeigen ihren Inhalt gleich darunter, ohne Sprung in einen anderen Reiter.",
      "<b>Fragen an Claude als orange Zahl (neu in 1.28):</b> Hast du über „Claude fragen“ etwas gefragt, steht eine orange Zahl mit Sprechblase am Eintrag, am Bereich und am Reiter, an dem du gefragt hast – genauso links im Menü und oben am Tab. Sie zählt vom Absenden, bis du die Antwort gesehen hast. Grau ist sie, wenn „Fragen an Claude“ im Balken über der Karte nicht mitzählt.",
      "<b>Dazu in anderen Integrationen (neu in 1.20):</b> Unter jedem Hinweis steht zugeklappt „Dazu in anderen Integrationen: …“, wenn die Zentrale im peBs Assistenten (ab 1.69) etwas dazu findet – Abbuchungen des Stromlieferanten in peBs Kontoauszüge, Dokumente, Claude-Fragen und Aufgaben. Antippen zeigt alles, „Öffnen“ springt hin. Abhaken gilt über die Zentrale auch für die Claude-Fragen und Aufgaben (aus „Als Aufgabe“), die aus dem Hinweis entstanden sind; „offen“ in der Auswahl öffnet sie wieder.",
      "<b>Hinweise abhaken wie „Zu tun“ (neu in 1.26):</b> Vor jedem Hinweis steht ein Kreis – antippen hakt ihn als erledigt ab, noch einmal antippen öffnet ihn wieder. Darunter die Auswahl wie im peBs Assistenten: <i>offen</i>, <i>zu prüfen</i>, <i>zu klären</i>, <i>wartet auf Antwort</i> und <i>später …</i> (morgen, in 3 Tagen, 1 Woche, 2 Wochen, 1 Monat oder ein eigener Tag), zum Abschließen <i>erledigt</i>, <i>nichts zu tun</i>, <i>nein – mache ich nicht</i> und <i>ignoriert</i>. Nach jeder Änderung steht oben <b>Rückgängig</b>. Zurückgestellte stehen zugeklappt unter „Zurückgestellt“ und kommen am gewählten Tag mit „wieder da“ zurück; Abgeschlossenes steht zugeklappt unter „Erledigt“. Mit zählen nur offene Hinweise (auch „zu prüfen“, „zu klären“, „wartet auf Antwort“). Die Notiz bleibt wie bisher, frühere Antworten gelten weiter.",
      "<b>Speichern:</b> Der gedrückte Knopf blinkt „Wird gespeichert …“ und zeigt danach „✓ Gespeichert“ – klappt es nicht, steht dort rot „✗ Nicht gespeichert“ mit dem Grund darunter. Klappt das Eingabefeld nach dem Speichern zu, steht der Stand an seiner Überschrift.",
      "<b>Markieren und kopieren:</b> Texte und Zahlen lange antippen (Handy, Tablet) oder mit der Maus ziehen bzw. doppelt klicken – dann wie gewohnt kopieren. Solange etwas markiert ist, aktualisiert sich die Karte nicht, damit die Markierung bleibt; danach holt sie es nach. In Diagrammen zeigt ein Tipp auf einen Balken, Punkt oder ein Stück die Werte in einem Zettel: Er bleibt stehen, bis du daneben tippst, lässt sich markieren und hat „Kopieren“ für alles.",
      "<b>Auswahllisten von A bis Z (neu in 2.1):</b> Auswahllisten mit Namen – zum Beispiel Personen, Kategorien, Konten oder Gruppen – sind alphabetisch sortiert, ebenso die Vorschläge, die beim Tippen in einem Feld erscheinen. Umlaute stehen bei ihrem Grundbuchstaben (Ä bei A), Groß- und Kleinschreibung spielt keine Rolle. Einträge wie „alle“, „automatisch“ oder „bitte wählen“ bleiben oben, ein Eintrag zum Neuanlegen bleibt unten. Listen mit eigener Reihenfolge – Zeiträume, Jahre, Sortierung, Zustand, Einheiten – bleiben, wie sie sind.",
      "<b>Lernt aus deinen Antworten (neu in 2.6):</b> Jede Antwort mit „stimmt nicht“, mit Notiz oder mit eigenem Text wird gemerkt. Kommt dieselbe Sache wieder, steht an jedem Hinweis im blauen Kasten, was du damals geantwortet hast. Hast du dieselbe Sache zweimal mit „stimmt nicht“ beantwortet, steht sie danach nur noch als Info da; Wichtiges bleibt immer wichtig. Bei „Claude fragen“ geht das mit. Gespeichert bleiben die letzten 300 Antworten; nimmst du eine zurück, ist sie auch hier weg.<br><b>Unklare Antworten:</b> Versteht die Karte eine eigene Antwort nicht, steht der Eintrag auf „zu klären“, und der Persönliche Assistent fragt unter „Zu entscheiden“ einmal, was sie bedeutet. Das gilt danach in allen peBs-Karten.",
      "<b>„Stimmt nicht“ und eigene Antworten (neu in 2.5):</b> In der Auswahl „Zustand“ gibt es unter „abschließen“ jetzt <b>stimmt nicht</b> – für Hinweise, die falsch sind. Der Hinweis ist damit abgeschlossen, ohne dass etwas zu tun war; schreib in die Notiz, was wirklich war. Über das Suchfeld der Liste („Suchen oder neu …“) kannst du auch eine <b>eigene Antwort</b> eintippen, z. B. „ist längst bezahlt“: Die Integration liest daraus den passenden Zustand (erledigt, stimmt nicht, später …); erkennt sie nichts, steht der Hinweis auf „zu klären“ und zeigt deinen Text. Eigene Antworten stehen danach unter „eigene Antworten“ in der Liste, solange ein Hinweis sie trägt. Im Persönlichen Assistenten steht dafür unter „Anders beantworten …“ der Zustand „stimmt nicht“ und das Feld „Eigene Antwort“. Gespeichert bleibt eine Antwort so lange wie der Hinweis selbst.",
      "<b>Zustand als helles Feld mit Liste (neu in 2.4):</b> Der Zustand eines Eintrags ist kein Auswahlfeld des Geräts mehr, sondern ein helles Feld mit dem jetzigen Zustand und einem Pfeil – so wie „Gerätekategorie“ in der Geräteverwaltung und „Stand“ in der Hausanalyse. Antippen klappt direkt darunter die Liste auf: der jetzige Zustand ist blau hinterlegt, oben grenzt ein Suchfeld die Liste ein (die Tastatur geht erst auf, wenn du hineintippst). Eine Zeile antippen speichert sofort wie bisher; noch einmal aufs Feld tippen klappt die Liste ohne Änderung zu.",
      "<b>Keine Zeile geht still verloren (neu in 2.11):</b> Ist im Finanzguru-Export ein Buchungstag oder Betrag nicht lesbar, steht beim Export orange dabei, wie viele Zeilen deshalb hier nicht mitgerechnet sind – bisher fielen sie wortlos weg. Was in der Zeile steht, fragt peBs Kontoauszüge im Persönlichen Assistenten unter „Zu entscheiden“.",
      "<b>Volle Breite:</b> Die Karte nutzt immer die ganze Breite des Fensters – am Handy, am Tablet und am Rechner.",
      "<b>✕ zum Leeren:</b> Steht in einem Such- oder Eingabefeld etwas, zeigt es rechts ein ✕ – in Suchfeldern immer, in den anderen Feldern, während du darin schreibst (am Rechner auch beim Darüberfahren). Ein Tipp darauf leert das Feld; ein Suchfeld leert sich, ohne dass die Tastatur aufgeht. Strg+Z holt den Text gleich danach zurück. Datum und Uhrzeit haben kein ✕.",
      "<b>Groß ansehen und drucken (neu in 2.8):</b> Abrechnungen und andere Unterlagen aus Paperless öffnen beim Antippen gleich hier groß statt in einem neuen Fenster; „In Paperless“ steht in der Ansicht. Dort gibt es Plus und Minus, zwei Finger zum Zoomen und „Drucken“: Das schickt es direkt an den Drucker zu Hause (Schwarzweiß voreingestellt; Farbe, Seiten und Exemplare wählst du vorher), gespeichert wird nichts. Das Kreuz oder die Zurück-Taste schließt die Ansicht, du bist wieder an derselben Stelle. Braucht den peBs Assistenten (ab 1.122). <b>Neu in 2.9:</b> Auch das Drucker-Symbol oben zeigt die Übersicht so – als Seiten, die direkt auf deinem Drucker herauskommen, auch aus der App am Handy. Das braucht den peBs Assistenten ab 1.124.",
      "<b>Zuletzt aktualisiert (neu in 1.25):</b> Beim ⟳ steht immer mit Datum und Uhrzeit, wann die Daten zuletzt geholt wurden. Drückst du darauf, dreht es sich, bis es fertig ist – danach steht dort die neue Zeit.",
      "<b>Aktualisieren:</b> Drückst du oben „Aktualisieren“, dreht sich das ⟳ und ein Lichtstreifen läuft über den Knopf („Wird aktualisiert …“), bis Dokumente, Mails und Preise neu geholt sind. Danach steht dort kurz „Aktualisiert“ mit ✓ (grün) – klappt es nicht, „Nicht aktualisiert“ (rot) mit dem Grund darunter. Holt die Integration gerade von selbst neue Daten (Zeitplan), dreht sich der Knopf ebenfalls.",
    ];
    const weitergeben = (wo) => `<b>Weitergeben und fragen:</b> ${wo} stehen <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b>. Teilen schickt den Text an eine App (in der Android-App von Home Assistant „Teilen mit …“, dort „Nur einmal“ wählen), Als Aufgabe öffnet das Formular von peBs Familienaufgaben vorausgefüllt (danach steht „Als Aufgabe angelegt: …“ auf jedem Gerät – ab peBs Familienaufgaben 1.13.0; erledigt mit „erledigt“ dahinter, gelöscht ohne Hinweis), Claude fragen schickt die Frage samt Text an den peBs Assistenten – die Antwort steht darunter. Unter der letzten Antwort von Claude steht <b>Antworten</b> (neu in 1.19): Das Feld öffnet sich genau dort, und Claude sieht beim Antworten seine Antwort davor. <b>Claude hakt mit ab (neu in 1.27):</b> Fragst du Claude zu einem Hinweis, der noch nicht abgeschlossen ist, und schreibst, dass er für dich erledigt oder in Ordnung ist, hakt Claude ihn selbst ab – unter der Antwort steht, was abgehakt wurde, mit „Rückgängig“ (dann steht der Hinweis wieder wie davor, auch mit „zu prüfen“ oder „später“); am Hinweis steht „erledigt · von Claude“ und deine Antwort als Notiz.`;
    const quelleDaten = "Die Daten kommen aus der Integration peBs Strom &amp; Wasser, die auch die Karte „Strom, Wasser &amp; Haus“ füllt – „Aktualisieren“ holt dort alles neu, für alle Karten.";
    if (this._karte === "vorsorge") {
      return this._hilfe("allgemein", "Wichtig zu wissen", [
"<b>Entscheiden im Persönlichen Assistenten (neu in 2.3):</b> Hinweise („Das Wichtigste jetzt“ und die Hinweise in den Reitern) und die offenen Punkte der Vorsorge-Checkliste beantwortest du nicht mehr hier, sondern im peBs Assistenten unter „Zu tun“ › „Zu entscheiden“ („Strom &amp; Wasser: Hinweise“ und „Erbe &amp; Vorsorge: Checkliste“). Hier steht je Eintrag nur noch eine Zeile mit <b>Im Berater entscheiden</b> – der Tipp springt direkt zu genau diesem Eintrag, dort stehen der ganze Text, die Quellen und die Antworten (Erledigt, Nichts zu tun, Anders beantworten … mit zu prüfen, zu klären, wartet auf Antwort, später, nein – mache ich nicht, ignoriert). Was du dort abhakst, verschwindet auch hier; „Zurück zu …“ führt wieder hierher. Die orangen Zahlen zählen wie bisher. <b>Jedes Thema nur einmal (neu in 2.3.1):</b> Gibt es zu einem offenen Punkt der Vorsorge-Checkliste auch den Hinweis „… nicht gefunden“, steht im Berater nur der Punkt – deine Antwort dort erledigt beide. Ohne den Assistenten (oder mit einer Fassung vor 1.114) bleibt alles wie bisher in dieser Karte.",
        "<b>Im peBs Assistenten korrigieren</b> (neu in 1.24): Dort steht unter jedem Dokument „Verarbeitet und weitergeleitet an“. „Gehört nicht zu Strom &amp; Wasser“ lässt ein Dokument hier nicht mehr zählen. Rückgängig geht an derselben Stelle.",
        "<b>Nach einem Neustart (neu in 1.21.2):</b> Neu eingelesen wird erst, wenn Home Assistant fertig gestartet ist – ein paar Minuten danach ist alles aktuell. So hält das Einlesen den Start nicht auf.",
        "<b>Verbindung getrennt (neu in 1.28.2):</b> Bricht die Verbindung zur NAS oder zu Paperless ab, wird es gleich noch zweimal versucht. Klappt es auch dann nicht, holt die Integration zehn Minuten später von selbst alles noch einmal, höchstens dreimal.",
        "<b>Sachliche Übersicht mit Quellen</b> – keine Rechts- oder Steuerberatung. Freibeträge, Steuersätze und Fristen stehen mit Stand und Quelle in der Integration. Für Testament, Erbvertrag und Vollmachten lohnt ein Termin beim Notar oder einer Fachanwältin für Erbrecht.",
        "Vorsorge-Dokumente werden nur an Titel und Überschrift in Paperless-ngx und Synology Drive erkannt (in Drive z. B. im Ordner Recht &amp; Vorsorge, den peBs Ordnerstruktur nennt) – ihr Inhalt wird nie ausgewertet oder angezeigt. Die Integration liest nur und speichert keine Zugangsdaten.",
        "Liegt etwas nur auf Papier im Ordner, den Punkt von Hand als erledigt markieren und in der Notiz festhalten, wo es liegt.",
        quelleDaten,
        ...bedienung,
        weitergeben("Unter jedem aufgeklappten Vorsorge-Punkt, jedem Hinweis und jedem Begriff"),
        "<b>Ansicht bleibt stehen (neu in 1.18):</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Verschwindet es (etwa weil es erledigt ist), rückt das Nächste an seinen Platz. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist – nie mehr von selbst ganz nach oben. Sobald du selbst rollst, hält die Karte nichts mehr fest.",
      ]);
    }
    return this._hilfe("allgemein", "Wichtig zu wissen", [
"<b>Entscheiden im Persönlichen Assistenten (neu in 2.3):</b> Hinweise („Das Wichtigste jetzt“ und die Hinweise in den Reitern) und die offenen Punkte der Vorsorge-Checkliste beantwortest du nicht mehr hier, sondern im peBs Assistenten unter „Zu tun“ › „Zu entscheiden“ („Strom &amp; Wasser: Hinweise“ und „Erbe &amp; Vorsorge: Checkliste“). Hier steht je Eintrag nur noch eine Zeile mit <b>Im Berater entscheiden</b> – der Tipp springt direkt zu genau diesem Eintrag, dort stehen der ganze Text, die Quellen und die Antworten (Erledigt, Nichts zu tun, Anders beantworten … mit zu prüfen, zu klären, wartet auf Antwort, später, nein – mache ich nicht, ignoriert). Was du dort abhakst, verschwindet auch hier; „Zurück zu …“ führt wieder hierher. Die orangen Zahlen zählen wie bisher. <b>Jedes Thema nur einmal (neu in 2.3.1):</b> Gibt es zu einem offenen Punkt der Vorsorge-Checkliste auch den Hinweis „… nicht gefunden“, steht im Berater nur der Punkt – deine Antwort dort erledigt beide. Ohne den Assistenten (oder mit einer Fassung vor 1.114) bleibt alles wie bisher in dieser Karte.",
      "<b>Im peBs Assistenten korrigieren</b> (neu in 1.24): Dort steht unter jedem Dokument „Verarbeitet und weitergeleitet an“. „Gehört nicht zu Strom &amp; Wasser“ lässt ein Dokument hier nicht mehr zählen. Rückgängig geht an derselben Stelle.",
      "<b>Im peBs Assistenten sichtbar (neu in 1.23):</b> Klappst du dort ein Dokument auf, steht unter „Verarbeitet und weitergeleitet an“, in welchem Bereich es hier zählt – z. B. Strom · Rechnung, Wasser &amp; Abwasser oder Abgaben · Grundsteuer, bei Testament und Vollmachten Erbe &amp; Vorsorge. „Öffnen“ springt in den Reiter.",
      "<b>Nach einem Neustart (neu in 1.21.2):</b> Neu eingelesen wird erst, wenn Home Assistant fertig gestartet ist – ein paar Minuten danach ist alles aktuell. So hält das Einlesen den Start nicht auf.",
      "<b>Verbindung getrennt (neu in 1.28.2):</b> Bricht die Verbindung zur NAS oder zu Paperless ab, wird es gleich noch zweimal versucht. Klappt es auch dann nicht, holt die Integration zehn Minuten später von selbst alles noch einmal, höchstens dreimal.",
      "<b>Gemeinde &amp; Versorger (neu in 1.29):</b> Was nur für den eigenen Ort gilt – Gemeinde, örtlicher Versorger mit seinen Schreibweisen in Rechnungen, Hebesatz der Grundsteuer, Grundversorgung zum Vergleich, die Pauschale für § 14a Modul 1 und die Wassergebühren – steht nicht mehr fest in der Integration, sondern unter Einstellungen › Geräte &amp; Dienste › peBs Strom &amp; Wasser › Konfigurieren › „Gemeinde &amp; Versorger“. Leere Felder: kein Vergleich mit der Grundversorgung, § 14a ohne Betrag, Wassergebühren nur aus der letzten Abrechnung, Hebesatz aus dem Grundsteuerbescheid.",
      "<b>Zählerstand vom Foto (neu in 1.33.2):</b> Konnte der Text auf einem Zählerfoto nicht erkannt werden, trägst du den Stand im Persönlichen Assistenten direkt unter dem Bild ein (Kasten „Was steht drauf?“, peBs Assistent ab 1.103). Er steht danach hier beim passenden Zähler, Quelle „von Hand“ – ändern oder rückgängig machen am Dokument im Assistenten.",
      "<b>Tarif-Check (neu in 1.30):</b> Eigener Reiter nach „Strom“. Jede Woche steht dort, ob sich ein anderer Festpreis-Tarif oder ein dynamischer Tarif lohnen würde – mit Grund, Rechenweg und dem Wechselfenster aus deinem Vertrag. Die Angebote recherchiert Claude jeden Sonntagabend (geplante Aufgabe „Stromtarif-Check“) und trägt sie mit dem Dienst tarifcheck_eintragen ein. Eine orange Zahl gibt es nur, wenn ein Wechsel jetzt geht und sich lohnt oder die Kündigungsfrist naht. Der frühere Hinweis „Fester Tarif war günstiger als ein dynamischer“ entfällt dafür; „Fest oder dynamisch?“ im Reiter Strom ist jetzt die Kurzfassung. Seit 1.31 steht oben im Reiter groß, ab wann ein Wechsel geht und wann du den neuen Vertrag am besten abschließt; Angebote, deren Preis kaum aufgehen kann, sind als „wirkt zu günstig“ markiert und zählen nicht als bestes Angebot.",
      "<b>Sachliche Übersicht mit Quellen</b> – keine Rechts-, Steuer- oder Energieberatung. Richtwerte, Tarife und Steuersätze stehen mit Stand und Quelle in der Integration.",
      "Die Zahlen kommen von selbst aus Rechnungen, Verträgen und Bescheiden in Paperless-ngx, Synology Drive und dem Mailpostfach, dazu die Zähler aus dem Energie-Dashboard und – falls vorhanden – der neueste Finanzguru-Export („laut Konto“). „Aktualisieren“ holt Dokumente, Mails und Preise sofort.",
      "Zählerstände aus Home Assistant zählen im Bereich Strom nur als Differenz seit der letzten Ablesung – welchen Zähler Home Assistant misst, spielt also keine Rolle. In den Zähler-Bereichen (1.8.0, 2.8.0, Wasserzähler) gilt der Stand des Sensors selbst, wenn er mit deinen Ablesungen übereinstimmt.",
      "<b>Zähler-Bereiche (neu in 1.21):</b> „1.8.0 Bezug“, „2.8.0 Einspeisung“ und „Wasserzähler“ zeigen alle Stände, Diagramme und eine Prognose mit mittleren Werten je Monat. Seit 1.28.1 bleibt ein geschätzter Zählerwechsel auch dann erhalten, wenn vom neuen Zähler mehrere Ablesungen da sind – vorher fehlten ab der zweiten die Jahre dazwischen.",
      "Die Integration liest nur – Paperless, Drive und Mails, ohne Markierungen zu ändern – und speichert keine Zugangsdaten.",
      "<b>Paperless-Ordnung ist umgezogen (neu in 2.0):</b> Sie gehört jetzt ganz zum peBs Assistenten (ab 1.105) und braucht diese Integration nicht mehr. Claude räumt Paperless dort von selbst auf; Fragen stehen unter „Zu tun“. Deine Haken, Notizen und „So lassen“ hat der Assistent übernommen.",
      "<b>Erbe &amp; Vorsorge (neu in 1.11):</b> Eigene Karte und eigener Tab im Dashboard Finanzen. Diese Karte zeigt nur, was ums Haus geht; „Das Wichtigste jetzt“, die Kachel Sparpotenzial und der Sensor „Offene Hinweise“ zählen nur diese Hinweise.",
      "<b>Große Dateien (neu in 2.12.2):</b> Aus Synology Drive werden Dateien bis 150 MB gelesen. Vorher fehlten Scans über 15 MB, ohne dass es irgendwo stand. Noch größere stehen jetzt bei den Meldungen.",
      `<b>Ordner in Synology Drive (neu in 1.10):</b> Welche Ordner gelesen werden, sagt peBs Ordnerstruktur – Strom &amp; Gas, Heizung &amp; Energie, Nebenkosten &amp; Gemeinde, Kauf &amp; Grundbuch sowie Recht &amp; Vorsorge (für die Karte Erbe &amp; Vorsorge) aus ihrer angelegten Struktur, in allen Bereichen (z. B. „Meine Dateien“ und ein gemeinsamer Ordner). Hat ein Bereich noch keine Struktur (etwa ein gemeinsamer Ordner vor dem Aufräumen), nennt peBs Ordnerstruktur dort die vorhandenen Ordner, die zu diesen Themen passen; Ordner mit unklarem Inhalt bleiben außen vor. Benennst oder verschiebst du dort einen dieser Ordner, liest diese Integration von selbst den neuen. Eigene Ordner aus den Einstellungen kommen dazu; ohne peBs Ordnerstruktur sucht sie wie bisher selbst. Ordner, die es nicht mehr gibt, werden übersprungen und oben als Meldung genannt.${this._driveOrdnerText()}`,
      "Jeder Hinweis hat eine Quelle und lässt sich als erledigt, ignoriert oder mit Notiz beantworten. Alle Fristen stehen auch im Kalender „peBs Strom &amp; Wasser Fristen“.",
      ...bedienung,
      weitergeben("Unter jedem Hinweis, dem Stromvertrag und der Prognose, der Schlussrechnung, „Fest oder dynamisch?“, dem Ergebnis, den Angeboten und dem dynamischen Tarif im Tarif-Check, jeder Grundsteuer und jeder Frist"),
      "<b>Ansicht bleibt stehen (neu in 1.18):</b> Was du antippst, bleibt an seiner Stelle auf dem Bildschirm – auch wenn die Karte neu zeichnet oder kurz lädt. Verschwindet es (etwa weil es erledigt ist), rückt das Nächste an seinen Platz. Aufgeklapptes rollt nur so weit ins Bild, dass sein Anfang zu sehen ist – nie mehr von selbst ganz nach oben. Sobald du selbst rollst, hält die Karte nichts mehr fest. <b>Neu in 2.12.1:</b> Passt die Leiste mit den Reitern nicht ganz ins Bild, bleibt auch sie, wo du sie hingeschoben hast – vorher sprang sie beim Antippen an den Anfang zurück.",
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
        "<b>Zahlen führen dich hin (neu in 1.22):</b> Die orange Zahl am Tab „Strom &amp; Wasser“ verteilt sich hier auf die Reiter. Oben steht die Aufteilung („… offen = Strom + Wasser + …“), antippen öffnet den Reiter. Dort zeigt jeder farbige Bereich seine eigene Zahl und darunter genau diese Hinweise. „Das Wichtigste jetzt“ zeigt die wichtigsten sechs davon – sie zählen nicht doppelt.",
        "Kacheln für Strompreis, Stromkosten und Abschlag, Wasser, Grundsteuer, laufende Hauskosten, Sparpotenzial, Autarkie und die nächste Frist – antippen führt in den passenden Bereich.",
        "„Was kostet das Haus im Monat?“, „Das Wichtigste jetzt“, die nächsten 12 Monate und die Energie- und Wasserkosten je Jahr.",
        "<b>Neu in 1.11:</b> Die Kachel Vorsorge ist weg; „Das Wichtigste jetzt“ und die Zahl der offenen Hinweise zeigen nur noch Hinweise rund ums Haus. Wo Erbe &amp; Vorsorge jetzt steht, steht oben unter „Wichtig zu wissen“.",
        "Das Drucker-Symbol oben zeigt die Übersicht als Seiten und druckt sie direkt auf deinem Drucker (neu in 2.9) – auch aus der App am Handy. Dafür braucht es den peBs Assistenten ab 1.124; ohne ihn geht wie früher ein Browserfenster auf.",
        "Unter jedem Hinweis in „Das Wichtigste jetzt“: <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b>.",
      ],
      strom: [
        "<b>Zahlen (neu in 1.22):</b> Die orange Zahl am Reiter sagt, wie viele Hinweise hier offen sind. Darunter steht die Aufteilung nach Wichtig, Prüfen, Tipp und Info – antippen springt zum farbigen Bereich mit genau diesen Hinweisen. Abgeschlossene (erledigt, nichts zu tun, nein, ignoriert) und zurückgestellte zählen nicht mit.",
        "Verträge mit Lieferant, Tarif, Arbeits- und Grundpreis, Bonus, Preisgarantie, Kündigungsfrist und letztem Kündigungstag; Lieferanten im Zeitverlauf und Preisstufen aus den Rechnungen.",
        "Verbrauch und Kosten je Kalenderjahr: Rechnungen werden nach Verbrauch aufgeteilt, Lücken mit dem Preis des jeweiligen Tages geschätzt. Dazu Prognose, <b>Abschlag-Check</b> und die erwartete Schlussrechnung des alten Lieferanten.",
        "„Fest oder dynamisch?“ ist seit 1.30 die Kurzfassung des Reiters „Tarif-Check“ (dort mit Angeboten, Wechselfenster und Rechenweg); „Angebot prüfen“ vergleicht ein Angebot mit dem jetzigen Tarif.",
        "Grundversorgung zum Vergleich und die Pauschale für § 14a Modul 1 kommen seit 1.29 aus den Einstellungen („Gemeinde &amp; Versorger“) – leer bleibt der Vergleich weg.",
        "Zählerstand und Tarif lassen sich unten von Hand eintragen oder korrigieren.",
        "<b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b> unter dem aktuellen Vertrag, der Prognose (mit Abschlag-Check), jeder Schlussrechnung, „Fest oder dynamisch?“ und jedem Hinweis – z. B. „Lohnt sich ein Wechsel?“ an Claude.",
      ],
      tarif: [
        "<b>Tarif-Check (neu in 1.30):</b> Jede Woche steht hier, ob sich ein anderer Stromtarif lohnen würde – links die Festpreis-Tarife, rechts der dynamische Tarif, jeweils mit Grund. Die Angebote für deine Postleitzahl recherchiert Claude jeden Sonntagabend und trägt sie hier ein; gerechnet wird bei jedem Lauf neu.",
        "<b>Wann wechseln (neu in 1.31):</b> Ganz oben steht groß und blau, ab wann ein Wechsel geht, darunter, in welchem Zeitraum du den neuen Vertrag am besten abschließt und wie viele Tage es bis dahin noch sind. Im Wechselfenster heißt es „jetzt abschließen“, kurz vor dem letzten Kündigungstag wird der Kasten orange. Ist das Vertragsende nur aus dem Tarifnamen geschätzt, steht das darunter – dann im Vertrag prüfen und im Reiter „Strom“ eintragen.",
        "<b>Wirkt zu günstig (neu in 1.31):</b> Bei jedem Angebot rechnet der Check aus, was nach Netzentgelt, Konzessionsabgabe, Umlagen, Stromsteuer, Netz-Grundpreis und Messstelle für den Strom selbst übrig bleibt, und vergleicht das mit dem Terminmarktpreis fürs nächste Jahr. Bleiben weniger als zwei Drittel davon, steht „wirkt zu günstig“ daran – meist ist der Preis veraltet oder gilt nicht für deine Postleitzahl. Solche Angebote bleiben sichtbar (hell im Diagramm), zählen aber nicht als bestes Angebot, solange der Preis nicht für deine Postleitzahl geprüft ist. Die Rechnung steht zugeklappt unter „Rechenweg je Angebot“.",
        "<b>Festpreis:</b> Jedes Angebot mit deinem Jahresverbrauch gerechnet – 1. Jahr mit Bonus, danach ohne. „Lohnt sich“ heißt: Ein echter Festpreis (Preisgarantie, keine Vorkasse, kein Höchstverbrauch unter deinem) ist mindestens so viel günstiger, wie unter „Einstellungen“ steht (Standard 50 € im Jahr). Dein Vertrag zählt mit dem Arbeitspreis ab 2027 (Stromsteuer gesenkt) – so wie die neuen Angebote.",
        "<b>Wechselfenster:</b> Aus deinem Vertrag (Beginn, Laufzeit, Kündigungsfrist). Am besten im grünen Bereich der Zeitleiste einen neuen Vertrag abschließen – der neue Anbieter kündigt für dich. Eine orange Zahl gibt es nur, wenn ein Wechsel jetzt geht und sich lohnt, und ab sechs Wochen vor dem letzten Kündigungstag.",
        "<b>Dynamischer Tarif:</b> Dein Netzbezug Stunde für Stunde aus dem Energie-Dashboard mal Börsenpreis, dazu Netzentgelt, Konzessionsabgabe, Umlagen, Stromsteuer, Aufschlag des Anbieters und Grundgebühren – für die letzten 12 Monate, die letzten 4 Wochen und, wenn recherchiert, mit den Terminmarktpreisen fürs nächste Jahr. Misst eine Wallbox, rechnet der Check so, dass das Auto nachts nur in den günstigsten Stunden lädt (evcc kann das), und zeigt daneben den Wert ohne Verschieben. Tage ohne Stundenwerte werden aus dem Jahresverbrauch geschätzt.",
        "<b>Rechenweg:</b> Zugeklappt unter den Angeboten und dem dynamischen Tarif – Schritt für Schritt mit allen Zahlen. „Was ich alles berücksichtige“ sagt, was einfließt und was nicht: PV und Einspeisung, Laufzeit, Bonus, Stromsteuer 2027, Smart Meter, § 14a Modul 1 und 3, Hausspeicher.",
        "<b>Verlauf:</b> Ein Eintrag je Kalenderwoche – so siehst du, wie sich die Angebote und der dynamische Tarif entwickeln. Ab drei Wochen auch als Linie.",
        "<b>Einstellungen (seit 2.2 hinter dem Zahnrad über der Karte):</b> Smart Meter vorhanden (sonst rechnet der dynamische Tarif die Mehrkosten des Messsystems ein), ab welcher Ersparnis „lohnt sich“ gilt und wie viel das Auto je Stunde laden kann.",
        "Sachliche Rechnung, keine Energie- oder Finanzberatung. Vor einem Abschluss Preis und Bedingungen beim Anbieter für deine Postleitzahl und deinen Verbrauch prüfen.",
        "Unter dem Ergebnis, den Angeboten, dem dynamischen Tarif und jedem Hinweis: <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b>.",
      ],
      energie: [
        "<b>Zahlen (neu in 1.22):</b> Die orange Zahl am Reiter sagt, wie viele Hinweise hier offen sind. Darunter steht die Aufteilung nach Wichtig, Prüfen, Tipp und Info – antippen springt zum farbigen Bereich mit genau diesen Hinweisen. Abgeschlossene (erledigt, nichts zu tun, nein, ignoriert) und zurückgestellte zählen nicht mit.",
        "Woher der Strom kommt (Netz oder PV), Autarkie, Eigenverbrauch und was er spart, Einspeisung mit Vergütung und Ende der EEG-Förderung.",
        "Wärmepumpe je Monat mit Arbeitszahl, Heizkosten Gas gegen Wärmepumpe je Heizperiode und der Strom der Wallbox.",
        "Unter jedem Hinweis: <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b>.",
      ],
      wasser: [
        "<b>Zahlen (neu in 1.22):</b> Die orange Zahl am Reiter sagt, wie viele Hinweise hier offen sind. Darunter steht die Aufteilung nach Wichtig, Prüfen, Tipp und Info – antippen springt zum farbigen Bereich mit genau diesen Hinweisen. Abgeschlossene (erledigt, nichts zu tun, nein, ignoriert) und zurückgestellte zählen nicht mit.",
        "Abrechnungen, Verbrauch je Person und Tag, Preis je m³ und wofür die Rechnung bezahlt wird: Trinkwasser, Schmutzwasser, Grundgebühr, Niederschlagswasser.",
        "Abschlag-Check, Kosten laut Konto und ein Rechner, ob sich ein Gartenwasserzähler lohnt.",
        "Gebühren je m³, Grundgebühr und Niederschlagswasser: aus der letzten Abrechnung, sonst seit 1.29 aus den Einstellungen („Gemeinde &amp; Versorger“).",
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
        "<b>Zahlen (neu in 1.22):</b> Die orange Zahl am Reiter sagt, wie viele Hinweise hier offen sind. Darunter steht die Aufteilung nach Wichtig, Prüfen, Tipp und Info – antippen springt zum farbigen Bereich mit genau diesen Hinweisen. Abgeschlossene (erledigt, nichts zu tun, nein, ignoriert) und zurückgestellte zählen nicht mit.",
        "Grundsteuer je Objekt mit Raten und Fälligkeiten – die echten Abbuchungen laut Konto gehen vor der Vorschau-Mail. Ein Objekt lässt sich eintragen, umbenennen oder einer Abbuchung zuordnen.",
        "Erklärung und Rechner für das baden-württembergische Modell, dazu Abfall, Rundfunkbeitrag und Abbuchungen rund ums Haus.",
        "Hebesatz: seit 1.29 aus den Einstellungen („Gemeinde &amp; Versorger“), sonst aus dem neuesten Grundsteuerbescheid.",
        "<b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b> unter jeder Grundsteuer (je Objekt) und jedem Hinweis.",
      ],
      vorsorge: [
        "<b>Zahlen (neu in 1.22):</b> Oben steht, wie sich die offenen Hinweise auf Wichtig, Prüfen, Tipp und Info aufteilen – antippen springt zum farbigen Bereich. Zusammen ergeben sie die Zahl oben am Tab. Orange (neu in 1.24.1) heißt: zählt links bei „Finanzen“ mit; schaltest du das im Balken über der Karte aus, werden sie grau.",
        "Checkliste: Testament, Vorsorgevollmacht, Patientenverfügung, Sorgerechts- und Betreuungsverfügung, digitaler Nachlass und mehr – erkannt nur an Titeln; abhaken und Notizen gehen von Hand.",
        "Wer ohne Testament erbt, die wichtigsten Begriffe, ein <b>Erbschaftsteuer-Rechner</b> mit Freibeträgen, Versorgungsfreibetrag und Familienheim sowie Schritte und Fristen im Erbfall.",
        "Unter jedem aufgeklappten Vorsorge-Punkt und jedem Begriff: <b>Kopieren</b>, <b>Teilen</b>, <b>Als Aufgabe</b> und <b>Claude fragen</b> (Tag #Vorsorge).",
        "<b>Neu in 1.11 – eigene Karte:</b> Erbe &amp; Vorsorge war bisher ein Bereich der Karte Strom &amp; Wasser und steht jetzt für sich: Karte „peBs Erbe &amp; Vorsorge“ (<code>type: custom:pebs-vorsorge-karte</code>), im Dashboard Finanzen als eigener Tab „Erbe &amp; Vorsorge“. Die Hinweise zu Testament, Vorsorgevollmacht, Sorgerechtsverfügung und Co. stehen nur noch hier, nicht mehr in „Das Wichtigste jetzt“ von Strom &amp; Wasser. Häkchen, Notizen, Antworten und angelegte Aufgaben sind dieselben wie vorher.",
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
    root.querySelectorAll("[data-tab]").forEach((b) => b.addEventListener("click", () => { this._tab = b.dataset.tab; PebsEinblenden.fuer(this).leeren(); this._render(); }));
    root.querySelectorAll("[data-aktion]").forEach((b) => b.addEventListener("click", (ev) => this._aktion(b, ev)));
    root.querySelectorAll("select.st-wahl[data-hinweis]").forEach((el) => el.addEventListener("change", () => this._hStatusWahl(el)));
    root.querySelector('input[name="h-spaeter-datum"]')?.addEventListener("change", (ev) => { if (this._hSpaeter) this._hSpaeter.tag = ev.target.value; });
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
  }

  async _aktion(el) {
    const a = el.dataset.aktion;
    if (a === "berater") return this._zumBerater(el.dataset.gruppe, el.dataset.id); // ab 2.3.0
    if (a && a.startsWith("h-")) return this._hAktion(a, el);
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
    if (a === "einst-auf") { PebsLeiste.oeffnen(this, "einst", true); return PebsPosition.zeigen(this.shadowRoot.querySelector("#pl"), { ganz: true }); }
    if (a === "zu-tab") { // ab 2.10.0: öffnet sich an Ort und Stelle – in der Summe oben die Hinweise, sonst der Inhalt des Reiters
      const ziel = el.dataset.ziel; const nurHinweise = !!el.closest(".g-summe") || el.classList.contains("g-chip");
      return PebsEinblenden.fuer(this).umschalten(el, () => (nurHinweise ? this._offeneHinweise(ziel).map((h) => this._hinweis(h)).join("") : this[`_tab_${ziel}`]()));
    }
    if (a === "zu-gruppe") return PebsPosition.zeigen(this.shadowRoot.querySelector(`[data-gruppe="${el.dataset.ziel}"]`));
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
    if (art === "tarifcheck") { // ab 1.30.0: Smart Meter, Schwelle, Ladeleistung des Autos
      setze(["smart_meter"]); setze(["schwelle_eur", "auto_kwh_h"], true);
      return speichern("tarifcheck_einstellen", "Einstellungen gespeichert – der Tarif-Check rechnet neu.");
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
      const t = this._d.tabellen?.grundsteuer || { messzahl_promille: 1.3, wohnen_abschlag: 0.3, hebesatz_b: null };
      const wohnen = f.querySelector('[name="wohnen"]')?.checked;
      if (!z("flaeche") || !z("brw")) { aus.innerHTML = `<div class="klein">Grundstücksfläche und Bodenrichtwert eintragen.</div>`; return; }
      if (!z("hebesatz") && !t.hebesatz_b) { aus.innerHTML = `<div class="klein">Hebesatz eintragen – er steht im Grundsteuerbescheid der Gemeinde.</div>`; return; }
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
    return `<div class="quellen">Dokumente: ${docs.slice(0, 6).map((x) => (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener"${pebsPaperless(x.url, x.titel)}>${esc(x.titel || x.id)}</a>` : `<span title="${esc(x.quelle)}">${esc(x.titel || x.id)}</span>`)).join(" · ")}${docs.length > 6 ? ` (+${docs.length - 6})` : ""}</div>`;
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

  // ------------------------------------------------------------------ Hinweise abhaken (ab 1.26.0) – wie „Zu tun“
  // im peBs Assistenten: Kreis vor dem Titel, darunter der Stand („wieder da“, „kommt … wieder“, „erledigt am …“,
  // „… in … am …“ aus einer anderen peBs-Integration) und die Auswahl mit allen Zuständen; „später …“ fragt nach dem
  // Tag. Gilt unter jedem Hinweis und unter den Paperless-Befunden (gleiche Kennung).

  _hStand(h) {
    const s = h.antwort || {};
    return { s, st: s.status || "offen", zu: !!s.zu };
  }

  // ab 1.28.0: Reiter für die Fragen an Claude (Baustein „Weitergeben“ schickt ihn mit) und die orange Zahl je Eintrag
  // bzw. Bereich – Schlüssel wie bei PebsWeitergeben.knoepfe, roh = fertige Schlüssel (Aufträge „Claude räumt auf“: pl-…)
  pebsReiter() { return this._tab; }

  _cz(...ids) { return PebsWeitergeben.claudeZahl(this, PebsWeitergeben.claudeAnzahl(this, HERKUNFT, ...ids)); }

  _hHaken(h) {
    const { s, st, zu } = this._hStand(h);
    const ohneTun = zu ? STATUS_OHNE_TUN[st] || "" : "";
    return `<button class="haken ${zu ? "an" : ""} ${ohneTun ? "ohne-tun" : ""}" data-aktion="h-haken" data-id="${esc(h.id)}" data-wert="${zu ? "offen" : "erledigt"}" data-vorher="${esc(st)}" data-spaeter="${esc(s.spaeter || "")}" title="${zu ? `wieder öffnen (${esc(STATUS_NAME[st] || st)})` : "erledigt"}"><ha-icon icon="${zu ? ohneTun || "mdi:checkbox-marked-circle" : "mdi:checkbox-blank-circle-outline"}"></ha-icon></button>`;
  }

  // Stand und Auswahl eines Hinweises
  _antwortText(h) {
    const { s, st, zu } = this._hStand(h);
    const vb = s.verbund;
    const marke = !zu ? "" : vb ? `${STATUS_NAME[st] || st} in ${vb.von_name || vb.von}${vb.zeit ? ` am ${datum(vb.zeit)}` : ""}` : `${STATUS_NAME[st] || st}${s.zeit ? ` am ${datum(s.zeit)}` : ""}${s.von === "claude" ? " · von Claude" : ""}`;
    return `<div class="chips h-chips">${[
      s.wieder ? `<span class="chip wieder"><ha-icon icon="mdi:alarm"></ha-icon>wieder da</span>` : "",
      st === "spaeter" ? `<span class="chip spaeter"><ha-icon icon="mdi:alarm-snooze"></ha-icon>kommt ${esc(tagText(s.spaeter))} wieder</span><button class="link klein-link" data-aktion="h-zurueckholen" data-id="${esc(h.id)}" data-spaeter="${esc(s.spaeter)}">jetzt zurückholen</button>` : "",
      marke ? `<span class="chip ${st === "erledigt" ? "gut" : ""}">${esc(marke)}</span>` : "",
      `<select class="st-wahl st-${esc(st)}" data-pebs-aw-neu data-hinweis="${esc(h.id)}" data-vorher="${esc(st)}" data-spaeter="${esc(s.spaeter || "")}" title="Zustand ändern" aria-label="Zustand von „${esc(h.titel || "")}“">${statusWahl(st, s.spaeter, s.eigen)}</select>`,
    ].join("")}</div>${s.notiz ? `<div class="antwort"><ha-icon icon="mdi:note-text-outline"></ha-icon> Notiz: ${esc(s.notiz)}</div>` : ""}`;
  }

  // „Später …“-Formular (nur am gewählten Hinweis) und die Notiz
  _antwortKnoepfe(h) {
    const a = h.antwort;
    return `${this._hSpaeter?.id === h.id ? this._hSpaeterHtml(h.id) : ""}<div class="knoepfe klein">
      <details class="notiz"><summary>Notiz</summary><textarea data-notiz="${esc(h.id)}" rows="2">${esc(a?.notiz || "")}</textarea><button class="knopf flach" data-aktion="antwort" data-hinweis="${esc(h.id)}" data-antwort="notiz">Notiz speichern</button></details></div>`;
  }

  // ab 2.3.0: Hinweise und Vorsorge-Checkliste werden im peBs Assistenten („Persönlicher Assistent“) unter „Zu
  // entscheiden“ beantwortet – hier bleibt je Eintrag eine Zeile mit Sprung direkt dorthin. Ohne Assistent (nicht
  // eingerichtet oder älter als 1.114) bleibt alles wie bisher in dieser Karte.
  _imBerater() {
    const pa = window.pebsAssistent;
    return !!(pa?.oeffnen && pa.da?.(this._hass) && this._hass?.services?.[DOMAIN]?.assistent_entscheiden);
  }

  _beraterKnopf(gruppe, id, offen) {
    return `<div class="knoepfe klein"><button class="knopf ${offen ? "" : "flach"}" data-aktion="berater" data-gruppe="${esc(gruppe)}" data-id="${esc(id)}"><ha-icon icon="mdi:account-tie-voice-outline"></ha-icon>${offen ? "Im Berater entscheiden" : "Im Berater ansehen"}</button></div>`;
  }

  async _zumBerater(gruppe, id) {
    const ok = await window.pebsAssistent?.oeffnen?.(this._hass, { ansicht: "entscheiden", ziel: DOMAIN, gruppe, eintrag: id,
      zurueck: location.pathname + location.search, zurueckText: gruppe === "vorsorge" ? "Zurück zu Erbe & Vorsorge" : "Zurück zu Strom & Wasser", herkunft: HERKUNFT });
    if (!ok) this._meldung?.("Der peBs Assistent ist gerade nicht erreichbar.");
  }

  _hinweis(h, kompakt = false) {
    const { s: hs, st, zu } = this._hStand(h);
    if (this._imBerater()) { // ab 2.3.0: nur noch die Zeile – entschieden wird im Berater
      // ab 2.3.1: Hinweis „… nicht gefunden“ zu einem offenen Punkt der Vorsorge-Checkliste – im Berater nur einmal (am Punkt)
      const vp = String(h.id).startsWith("vorsorge_") ? (this._d?.vorsorge?.punkte || []).find((p) => `vorsorge_${p.id}` === h.id && p.status === "offen") : null;
      const marke = st === "spaeter" ? `kommt ${tagText(hs.spaeter)} wieder` : st !== "offen" ? STATUS_NAME[st] || st : "";
      return `<div class="befund im-berater ${zu ? "erledigt" : ""} ${st === "spaeter" ? "zurueck" : ""}" data-hinweis-id="${esc(h.id)}" data-anker="hinweis:${esc(h.id)}">
      <div class="b-kopf">${this._schwere(h.schwere)}<ha-icon class="bereich" icon="${BEREICH_ICON[h.bereich] || "mdi:circle-small"}"></ha-icon><b>${esc(h.titel)}</b>${this._cz(`hinweis:${h.id}`)}</div>
      <div class="b-zahlen">${h.ersparnis ? `<span class="spar">bis ${eur0(h.ersparnis)}/Jahr</span>` : ""}${h.betrag ? `<span class="spar">${eur0(h.betrag)}</span>` : ""}${h.frist ? `<span class="frist">Frist ${datum(h.frist)}${tageBis(h.frist) >= 0 ? ` (in ${tageBis(h.frist)} Tagen)` : " (vorbei)"}</span>` : ""}${h.erstmals ? `<span class="seit">seit ${datum(h.erstmals)}</span>` : ""}${marke ? `<span class="chip ${st === "erledigt" ? "gut" : ""}">${esc(marke)}</span>` : ""}</div>
      ${kompakt ? "" : wissenHtml(h)}${vp ? this._beraterKnopf("vorsorge", vp.id, true) : this._beraterKnopf("hinweise", h.id, !zu && st !== "spaeter")}</div>`;
    }
    const ohneTun = zu ? STATUS_OHNE_TUN[st] || "" : "";
    const antwortText = kompakt ? "" : this._antwortText(h);
    const knoepfe = kompakt ? "" : this._antwortKnoepfe(h);
    const beispiele = !kompakt && h.beispiele?.length ? `<div class="klein">${h.beispiele.slice(0, 5).map((b) => (b.url ? `<a href="${esc(b.url)}" target="_blank" rel="noopener"${pebsPaperless(b.url, b.titel)}>${esc(b.titel)}</a>` : esc(b.titel))).join(" · ")}</div>` : "";
    return `<div class="befund ${zu ? "erledigt" : ""} ${ohneTun ? "ohne-tun" : ""} ${st === "spaeter" ? "zurueck" : ""}" data-hinweis-id="${esc(h.id)}" data-anker="hinweis:${esc(h.id)}">
      <div class="b-kopf">${this._hHaken(h)}${this._schwere(h.schwere)}<ha-icon class="bereich" icon="${BEREICH_ICON[h.bereich] || "mdi:circle-small"}"></ha-icon><b>${esc(h.titel)}</b>${this._cz(`hinweis:${h.id}`)}</div>
      <div class="b-zahlen">${h.ersparnis ? `<span class="spar">bis ${eur0(h.ersparnis)}/Jahr</span>` : ""}${h.betrag ? `<span class="spar">${eur0(h.betrag)}</span>` : ""}${h.frist ? `<span class="frist">Frist ${datum(h.frist)}${tageBis(h.frist) >= 0 ? ` (in ${tageBis(h.frist)} Tagen)` : " (vorbei)"}</span>` : ""}${h.erstmals ? `<span class="seit">seit ${datum(h.erstmals)}</span>` : ""}</div>
      ${kompakt ? "" : `<p>${esc(h.text)}</p>${wissenHtml(h)}`}${beispiele}${kompakt ? "" : this._quellen(h.quellen)}${antwortText}${kompakt ? "" : this._hinweisWg(h) + this._verbundHinweis(h)}${knoepfe}</div>`;
  }

  // Zugeklappter Bereich als Balken – offen mit „… zuklappen“ auch am Ende (wie im peBs Assistenten); die Anzahl
  // steht nur in Klammern (ab 1.32.1): Eine Zahl im Kreis heißt immer „hier ist noch etwas offen“
  _hBereichHtml(key, titel, liste, icon) {
    if (!liste.length) return "";
    this._hBereich = this._hBereich || new Set();
    const auf = this._hBereich.has(key);
    const oben = `<button class="aufklapp bereich" data-aktion="h-bereich" data-wert="${esc(key)}" data-anker="h-bereich:${esc(key)}"${PebsKlappen.kopf(auf, true)} aria-expanded="${auf}"><ha-icon icon="${icon}"></ha-icon><span class="ek-text">${titel} (${liste.length})${this._cz(liste.map((h) => `hinweis:${h.id}`))}</span></button>`;
    if (!auf) return oben;
    return `${oben}${liste.map((h) => this._hinweis(h)).join("")}${PebsKlappen.fuss(`data-aktion="h-bereich" data-wert="${esc(key)}"`, `„${titel}“ zuklappen`)}`;
  }

  /* Wann soll der Hinweis wiederkommen? Ein Tipp auf einen Tag stellt ihn zurück, ein eigener Tag mit „Übernehmen“. */
  _hSpaeterHtml(hid) {
    const knopf = ([text, tag]) => { const t = tag(); return `<button class="knopf flach" data-aktion="h-spaeter-setzen" data-id="${esc(hid)}" data-wert="${t}">${text} <small>${esc(tagText(t))}</small></button>`; };
    return `<div class="spaeter-form" data-anker="h-spaeter:${esc(hid)}">
      <div class="klein"><ha-icon icon="mdi:alarm-snooze"></ha-icon>Wann soll der Hinweis wiederkommen? Bis dahin steht er zugeklappt unter „Zurückgestellt“, ab dem Tag wieder oben – mit „wieder da“.</div>
      <div class="knoepfe klein">${SPAETER_WAHL.map(knopf).join("")}</div>
      <div class="sf-zeile"><input type="date" name="h-spaeter-datum" min="${tagPlus(1)}" max="${tagPlus(730)}" value="${esc(this._hSpaeter?.tag || "")}" aria-label="Eigener Tag">
        <button class="knopf flach" data-aktion="h-spaeter-datum" data-id="${esc(hid)}">Übernehmen</button>
        <button class="knopf flach" data-aktion="h-spaeter-abbrechen">Abbrechen</button></div>
    </div>`;
  }

  async _hAntwort(id, status, spaeter = "", zurueck = null) {
    let r;
    try {
      r = (await this._hass.callWS({ type: "call_service", domain: DOMAIN, service: "hinweis_beantworten", service_data: { hinweis_id: id, antwort: status, ...(spaeter ? { spaeter } : {}) }, return_response: true }))?.response;
    } catch (err) {
      this._meldung(`Fehler: ${err?.message || err}`);
      return;
    }
    if (r?.ok === false) { this._meldung(r.fehler || "Nicht gespeichert."); return; }
    this._hSpaeter = null;
    PebsVerbund.vergessen(); // die Zentrale erledigt dasselbe in den anderen Integrationen
    await this._laden();
    const v = zurueck || r?.vorher || { status: "offen", spaeter: "" };
    this._hZurueck = { id, status: v.status === "spaeter" && v.spaeter ? "spaeter" : v.status || "offen", spaeter: v.status === "spaeter" ? v.spaeter || "" : "" };
    this._hZurueck.text = this._hZurueck.status === "spaeter" ? `Wieder zurückgestellt – kommt ${tagText(this._hZurueck.spaeter)} wieder.` : `Wieder „${STATUS_NAME[this._hZurueck.status] || this._hZurueck.status}“.`;
    this._meldung(r?.text || "Gespeichert.", { aktion: "h-zurueck", text: "Rückgängig" });
  }

  async _hStatusWahl(el) {
    const id = el.dataset.hinweis;
    const vorher = el.dataset.vorher || "offen";
    const wahl = el.selectedOptions && el.selectedOptions[0];
      const neu = wahl && wahl.hasAttribute("data-pebs-aw-eigen") ? `eigen:${el.value.trim()}` : el.value; // neu eingetippt = eigene Antwort
    el.blur();
    const zurueck = { status: vorher, spaeter: el.dataset.spaeter || "" };
    if (neu === "spaeter") { // erst den Tag wählen – ein Tipp darauf stellt zurück
      el.value = vorher;
      this._hSpaeter = { id, tag: "", vorher: zurueck };
      this._render();
      PebsPosition.zeigen(this.shadowRoot.querySelector(`[data-anker="h-spaeter:${CSS.escape(id)}"]`), { ganz: true });
      return;
    }
    if (neu === vorher) return;
    await this._hAntwort(id, neu, "", zurueck);
  }

  async _hAktion(a, el) {
    const id = el.dataset.id;
    if (a === "h-haken") { await this._hAntwort(id, el.dataset.wert, "", { status: el.dataset.vorher || "offen", spaeter: el.dataset.spaeter || "" }); return; }
    if (a === "h-zurueckholen") { await this._hAntwort(id, "offen", "", { status: "spaeter", spaeter: el.dataset.spaeter || "" }); return; }
    if (a === "h-spaeter-setzen") { await this._hAntwort(id, "spaeter", el.dataset.wert, this._hSpaeter?.vorher); return; }
    if (a === "h-spaeter-datum") {
      const tag = this.shadowRoot.querySelector('input[name="h-spaeter-datum"]')?.value || this._hSpaeter?.tag || "";
      if (!tag || tag < tagPlus(1)) { this._meldung("Bitte einen Tag ab morgen wählen."); return; }
      await this._hAntwort(id, "spaeter", tag, this._hSpaeter?.vorher);
      return;
    }
    if (a === "h-spaeter-abbrechen") { this._hSpaeter = null; this._render(); return; }
    if (a === "h-zurueck") {
      const z = this._hZurueck;
      if (!z) return;
      this._hZurueck = null;
      try {
        const r = (await this._hass.callWS({ type: "call_service", domain: DOMAIN, service: "hinweis_beantworten", service_data: { hinweis_id: z.id, antwort: z.status, ...(z.status === "spaeter" ? { spaeter: z.spaeter } : {}) }, return_response: true }))?.response;
        PebsVerbund.vergessen();
        await this._laden();
        this._meldung(r?.ok === false ? r.fehler || "Nicht zurückgesetzt." : z.text);
      } catch (err) {
        this._meldung(`Fehler: ${err?.message || err}`);
      }
      return;
    }
    if (a === "h-bereich") {
      const k = el.dataset.wert;
      this._hBereich = this._hBereich || new Set();
      if (this._hBereich.has(k)) this._hBereich.delete(k); else this._hBereich.add(k);
      this._render();
      PebsPosition.zeigen(this.shadowRoot.querySelector(`[data-anker="h-bereich:${CSS.escape(k)}"]`));
    }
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
    const st = a?.status || "offen";
    const antwort = a && (st !== "offen" || a.notiz) ? `Deine Antwort: ${st === "spaeter" ? `später – ab ${datum(a.spaeter)}` : STATUS_NAME[st] || st}${a.zeit ? ` am ${datum(a.zeit)}` : ""}${a.notiz ? ` – ${a.notiz}` : ""}` : "";
    const beispiele = (h.beispiele || []).slice(0, 5).map((b) => `• ${b.titel}${b.url ? `: ${b.url}` : ""}`);
    const text = [zahlen, h.text, h.wissen?.satz, beispiele.length ? `Beispiele:\n${beispiele.join("\n")}` : "", this._quellenZeilen(h.quellen), antwort].filter(Boolean).join("\n\n");
    // ab 1.27.0: nicht abgeschlossene Hinweise darf Claude abhaken (Dienst eintrag_erledigt, peBs Assistent ab 1.68.0)
    const erledigen = !a?.zu ? { domain: DOMAIN, ziel: `hinweis:${h.id}`, was: `Hinweis „${h.titel}“` } : null;
    return PebsWeitergeben.knoepfe(this, { id: `hinweis:${h.id}`, titel: `${{ hoch: "Wichtig", mittel: "Prüfen", info: "Hinweis" }[h.schwere] || "Hinweis"}: ${h.titel}`, aufgabe: h.titel, text, quelle: HERKUNFT, tags: ["Haus"], erledigen });
  }

  // Abschnitt mit sichtbarem Text (z. B. Vertrag, Prognose, Objekt) – der Text wird beim Tippen gelesen
  _bereichWg(id, titel, bereich = ".karte") {
    return PebsWeitergeben.knoepfe(this, { id, titel, dom: bereich, quelle: HERKUNFT, tags: ["Haus"] });
  }

  // Zahlen vom Menü bis zum Hinweis (ab 1.22.0): offene Hinweise eines Reiters bzw. Bereichs; ihre Summe über
  // HAUS_BEREICHE ist sensor.pebs_strom_wasser_offene_hinweise
  _offeneHinweise(bereich) {
    return (this._d?.hinweise || []).filter((h) => h.offen && h.bereich === bereich);
  }

  // Orange zählt links im Menü mit; ausgeschaltete Bereiche färbt „peBs Menü-Zahlen“ grau (ab 1.24.1)
  _zahl(n) { return `<span class="g-zahl" title="${n} offen">${n}</span>`; }

  _hinweisGruppen(bereich) {
    const offen = this._offeneHinweise(bereich);
    return Object.keys(SCHWERE_TEXT).map((k) => [k, { niedrig: "Tipps", info: "Infos" }[k] || SCHWERE_TEXT[k], offen.filter((h) => (SCHWERE_TEXT[h.schwere] ? h.schwere : "info") === k)]).filter(([, , l]) => l.length);
  }

  // Zeile „8 offen = Strom 5 + Wasser 3“ (Überblick, führt in die Reiter) bzw. „5 offen = Wichtig 2 + Prüfen 3“ (im Reiter)
  _summe(teile, aktion) {
    if (!teile.length) return "";
    return `<div class="g-summe"><span class="g-gesamt">${this._zahl(teile.reduce((n, t) => n + t.n, 0))} offen =</span>${teile.map((t, i) => `${i ? '<span class="g-plus">+</span>' : ""}<button class="g-chip" style="--f:${t.farbe}" data-aktion="${aktion}" data-ziel="${t.ziel}" title="Zu „${esc(t.name)}“"><ha-icon icon="${t.icon}"></ha-icon><span>${esc(t.name)}</span>${this._zahl(t.n)}</button>`).join("")}</div>`;
  }

  _summeOben() {
    if (this._tab === "uebersicht") return this._summe(TABS.map(([k, t, i]) => ({ name: t, icon: i, ziel: k, farbe: "var(--akzent)", n: this._offeneHinweise(k).length })).filter((t) => t.n), "zu-tab");
    return this._summe(this._hinweisGruppen(this._tab).map(([k, t, l]) => ({ name: t, icon: SCHWERE_ICON[k], ziel: k, farbe: STATUS_FARBE[k], n: l.length })), "zu-gruppe");
  }

  _hinweise(bereich) {
    const hs = (this._d.hinweise || []).filter((h) => h.bereich === bereich);
    if (!hs.length) return "";
    // ab 1.26.0: zurückgestellte und abgeschlossene zugeklappt darunter (wie „Zu tun“ im peBs Assistenten)
    const spaeter = hs.filter((h) => !h.offen && h.antwort?.status === "spaeter");
    const zu = hs.filter((h) => !h.offen && h.antwort?.status !== "spaeter");
    const gruppen = this._hinweisGruppen(bereich).map(([k, t, liste]) => `<section class="gruppe" style="--f:${STATUS_FARBE[k]}" data-gruppe="${k}"><h3><ha-icon icon="${SCHWERE_ICON[k]}"></ha-icon><span>${t}</span>${this._zahl(liste.length)}${this._cz(liste.map((h) => `hinweis:${h.id}`))}</h3>${liste.map((h) => this._hinweis(h)).join("")}</section>`).join("");
    return `${gruppen || "<h3>Hinweise</h3>"}${this._hBereichHtml(`spaeter:${bereich}`, "Zurückgestellt", spaeter, "mdi:alarm-snooze")}${this._hBereichHtml(`erledigt:${bereich}`, "Erledigt", zu, "mdi:check-all")}`;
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
    // Nur Hinweise rund ums Haus – Erbe & Vorsorge hat eine eigene Karte (ab 1.11.0)
    const alleOffen = (d.hinweise || []).filter((h) => h.offen && HAUS_BEREICHE.includes(h.bereich));
    const top = alleOffen.slice(0, 6);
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
      ${top.length ? `<section class="gruppe" style="--f:var(--akzent)"><h3><ha-icon icon="mdi:star-outline"></ha-icon><span>Das Wichtigste jetzt</span>${this._zahl(alleOffen.length)}${this._cz(top.map((h) => `hinweis:${h.id}`))}</h3>${top.map((h) => this._hinweis(h)).join("")}${alleOffen.length > top.length ? `<div class="klein">${alleOffen.length - top.length} weitere stehen in den Reitern mit Zahl – ganz oben antippen.</div>` : ""}</section>` : `<h3>Das Wichtigste jetzt</h3><div class="leer klein">Keine offenen Hinweise.</div>`}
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
          ${s.vergleich?.grundversorgung ? `<tr><th>Zum Vergleich</th><td>${esc(s.vergleich.grundversorgung.name)}: ${eur0(s.vergleich.grundversorgung.kosten_jahr)} ${s.vergleich.grundversorgung.stand ? ` <small>(Stand ${esc(s.vergleich.grundversorgung.stand)})</small>` : ""}</td></tr>` : ""}
        </table>
        ${ab ? `<h4>Abschlag-Check</h4>${this._balkenH([{ name: "Abschläge im Jahr", wert: ab.jahr, farbe: this._f("strom") }, { name: "Erwartete Kosten", wert: ab.soll_jahr, farbe: this._f("einspeisung") }].concat(ab.empfehlung_jahr ? [{ name: "Empfehlung Versorger", wert: ab.empfehlung_jahr, farbe: STATUS_FARBE.hoch }] : []), { breiteName: 150, halb: true })}<div class="klein">${{ passt: "Der Abschlag passt.", zu_hoch: `Etwa ${eur0(ab.differenz_jahr)} im Jahr zu viel – kommt mit der Jahresrechnung zurück.`, zu_niedrig: `Etwa ${eur0(-ab.differenz_jahr)} Nachzahlung zu erwarten.` }[ab.bewertung]}${ab.bonus_separat ? ` Der Bonus (${eur0(ab.bonus_separat.betrag)}) wird separat ausgezahlt.` : ""}</div>${this._fuerDichAbschlag(ab)}` : ""}${this._bereichWg("strom:prognose", "Strom: Prognose für ein Jahr")}</div></div>`;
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
    // ab 1.30.0: Kurzfassung des Reiters „Tarif-Check“ (dort mit Netzentgelten, Smart Meter, Auto und Rechenweg)
    const tcx = d.tarifcheck;
    if (tcx && tcx.vertrag) {
      const fe = tcx.fest || {}; const dz = tcx.dynamisch || {};
      teil += `<h3>Fest oder dynamisch?</h3><div class="karte"><p class="klein"><b>Festpreis:</b> ${esc(fe.text || "–")}</p><p class="klein"><b>Dynamisch:</b> ${esc(dz.text || "–")}</p>
        <button class="knopf flach" data-aktion="zu-tab" data-ziel="tarif"><ha-icon icon="mdi:scale-balance"></ha-icon><span>Zum Tarif-Check mit Rechenweg</span></button>
        ${PebsWeitergeben.knoepfe(this, { id: "strom:dynamisch", titel: "Strom: fester oder dynamischer Tarif?", quelle: HERKUNFT, tags: ["Haus"], text: PebsWeitergeben.text(`Festpreis: ${fe.text || "–"}`, `Dynamisch: ${dz.text || "–"}`) })}</div>`;
    }
    teil += `<h3>Angebot prüfen</h3><form class="formular" data-rechner="angebot">
        <label>Arbeitspreis (ct/kWh brutto)<input name="ap" inputmode="decimal" placeholder="${v?.ap_ct_brutto ? `jetzt ${fmtZahl(v.ap_ct_brutto, 2)}` : "z. B. 30,5"}"></label>
        <label>Grundpreis (€/Monat)<input name="gp" inputmode="decimal" value="${v?.gp_monat_brutto ? fmtZahl(v.gp_monat_brutto, 2) : ""}"></label>
        <label>Bonus (€)<input name="bonus" inputmode="decimal" value="0"></label>
        <label>Verbrauch (kWh/Jahr)<input name="kwh" inputmode="decimal" value="${s.kwh_jahr || ""}"></label>
        <div class="ergebnis"></div></form>`;
    const rech = s.abrechnungen || [];
    if (rech.length) teil += `<h3>Abrechnungen</h3>${this._tabelle(["Zeitraum", "Lieferant", "kWh", "Betrag", "ct/kWh", "Ergebnis", "Dokument"], rech.slice().reverse().map((r) => [`${datum(r.von)} – ${datum(r.bis)}${r.schluss ? " (Schluss)" : ""}${r.korrigiert ? " <small>(korrigierte Fassung)</small>" : ""}`, esc(r.lieferant || ""), fmtZahl(r.kwh || 0, 0), eur(r.brutto), r.ct_effektiv ? fmtZahl(r.ct_effektiv, 2) : "–", r.ergebnis ? (r.ergebnis < 0 ? `<span class="runter">${eur(-r.ergebnis)} Guthaben</span>` : `<span class="rauf">${eur(r.ergebnis)}</span>`) : "–", (r.dokumente || []).map((x) => (x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener"${pebsPaperless(x.url, x.titel)}>öffnen</a>` : esc(x.quelle || ""))).join(" ")]))}`;
    const ko = s.konto;
    if (ko && (ko.anbieter || []).length) {
      teil += `<h3>Laut Konto (Finanzguru-Export)</h3><div class="klein">Was vom Konto wirklich an deine Stromanbieter ging, aus dem Export von Finanzguru.</div>${PebsFuerDich.html("nichts", "Nichts zu tun. So kannst du vergleichen, ob Abschläge und Nachzahlungen zu den Rechnungen oben passen.")}${this._tabelle(["Anbieter", "Zeitraum", "Abschlag", "Abschläge"], ko.anbieter.slice().reverse().map((a) => [`${esc(a.name)}${a.name === ko.aktuell ? ' <span class="chip">aktuell</span>' : ""}`, `${datum(a.von)} – ${datum(a.bis)}`, a.abschlag ? eur(a.abschlag) : "–", String(a.abschlaege || 0)]))}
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

  // ------------------------------------------------------------------ Tarif-Check (ab 1.30.0)
  // Lohnt sich ein anderer Stromtarif – fest oder dynamisch? Gerechnet wird in tarifcheck.py bei jedem Lauf; die
  // Angebote trägt Claude jede Woche ein (Dienst tarifcheck_eintragen). Orange Zahlen nur, wenn jetzt etwas zu tun ist.
  _tab_tarif() {
    const d = this._d; const tc = d.tarifcheck;
    if (!tc) return `<div class="leer">Der Tarif-Check rechnet beim nächsten Lauf – oben „Aktualisieren“ drücken.</div>`;
    if (tc.fehler) return `<div class="leer">Tarif-Check fehlgeschlagen: ${esc(tc.fehler)}</div>${this._hinweise("tarif")}`;
    const v = tc.vertrag;
    if (!v) return `<div class="leer">${esc(tc.text || "Kein laufender Stromvertrag erkannt.")}</div>${this._hinweise("tarif")}`;
    const f = tc.fest || {}; const dy = tc.dynamisch || {}; const r = tc.recherche || {}; const fen = v.fenster || {};
    const pm = (x) => (leer(x) ? "–" : `${x > 0 ? "+" : "−"}${eur0(Math.abs(x))}`);
    const pmKlasse = (x) => (leer(x) ? "" : x > 0 ? "rauf" : "runter");
    const mitAuto = (x) => (x && !leer(x.differenz_auto) ? x.differenz_auto : x?.differenz);
    const b = f.bestes; const db = dy.bestes || {};
    const FEST = {
      lohnt_jetzt: ["Wechsel lohnt sich jetzt", "gut", "mdi:check-decagram"],
      lohnt_spaeter: [`Würde sich lohnen – Wechsel ab ${datum(fen.wechsel_ab)}`, "gut", "mdi:calendar-check"],
      lohnt_nicht: ["Dein Vertrag passt", "info", "mdi:thumb-up-outline"],
      keine_angebote: ["Noch keine Angebote recherchiert", "info", "mdi:magnify"],
    };
    const DYN = {
      lohnt: ["Würde sich rentieren", "gut", "mdi:chart-line-variant"],
      knapp: ["Kein klarer Vorteil", "mittel", "mdi:scale-balance"],
      lohnt_nicht: ["Rentiert sich (noch) nicht", "info", "mdi:close-circle-outline"],
      keine_daten: ["Noch zu wenig Stundenwerte", "info", "mdi:timer-sand"],
    };
    const urteil = (titel, [text, farbe, icon], inhalt) => `<div class="karte urteil" style="--f:${STATUS_FARBE[farbe]}"><h4>${titel}</h4><div class="u-status"><ha-icon icon="${icon}"></ha-icon><span>${esc(text)}</span></div>${inhalt}</div>`;
    // ab 1.31.0: Anbieter nicht doppelt, wenn der Tarifname schon mit ihm beginnt
    const name = (a) => { if (a?.muster) return "Muster (Verivox)"; const an = String(a?.anbieter || "").trim(); const ta = String(a?.tarif || "").trim(); return an && ta.toLowerCase().startsWith(an.toLowerCase()) ? ta : `${an} ${ta}`.trim(); };
    const platz = Math.max(12, Math.floor((Math.min(200, this._w * 0.42) - 12) / 6.4));
    const kurzName = (n) => (n.length > platz ? `${n.slice(0, platz - 1)}…` : n);
    // Hex-Farbe heller (für „nur zum Vergleich“) – SVG-Füllungen verstehen kein color-mix
    const blass = (hex, a = 0.45) => { const m = /^#?([0-9a-f]{6})$/i.exec(hex || ""); if (!m) return hex; const z = parseInt(m[1], 16); return `rgba(${z >> 16},${(z >> 8) & 255},${z & 255},${a})`; };
    // ab 1.31.0 (Wunsch des Nutzers): wann ein Wechsel geht – groß und blau ganz oben, darunter wann abschließen
    const wechselOben = () => {
      const T = (n) => (n === 1 ? "1 Tag" : `${n} Tage`);
      let farbe = this._f("strom"); let gross = ""; let tipp = "";
      if (fen.status === "vor_fenster") {
        gross = `Wechsel erst ab ${datum(fen.wechsel_ab)} möglich`;
        tipp = `Neuen Vertrag am besten zwischen <b>${datum(fen.fenster_von)}</b> und <b>${datum(fen.fenster_bis)}</b> abschließen – mit Lieferbeginn ${datum(fen.wechsel_ab)}. Der neue Anbieter kündigt dann für dich (letzter Kündigungstag ${datum(fen.kuendigen_bis)}).${fen.tage_bis_fenster ? ` <span class="wo-noch">Noch ${T(fen.tage_bis_fenster)} bis dahin.</span>` : ""}`;
      } else if (fen.status === "im_fenster") {
        gross = `Wechsel zum ${datum(fen.wechsel_ab)} – jetzt abschließen`;
        tipp = `Neuen Vertrag mit Lieferbeginn ${datum(fen.wechsel_ab)} jetzt abschließen, am besten bis <b>${datum(fen.fenster_bis)}</b>. Der neue Anbieter kündigt dann für dich (letzter Kündigungstag ${datum(fen.kuendigen_bis)}).`;
      } else if (fen.status === "knapp") {
        farbe = STATUS_FARBE.mittel;
        gross = `Nur noch bis ${datum(fen.kuendigen_bis)} kündigen`;
        tipp = `Ein Wechsel zum ${datum(fen.wechsel_ab)} geht nur noch, wenn die Kündigung rechtzeitig ankommt – selbst kündigen (E-Mail reicht) oder sofort neu abschließen.`;
      } else if (fen.status === "verpasst") {
        farbe = STATUS_FARBE.hoch; gross = "Kündigungsfrist verpasst"; tipp = esc(fen.text || "");
      } else if (fen.status === "monatlich") {
        gross = `Wechsel jederzeit möglich – frühestens zum ${datum(fen.wechsel_ab)}`; tipp = esc(fen.text || "");
      } else {
        farbe = STATUS_FARBE.info; gross = "Vertragsende unbekannt"; tipp = esc(fen.text || "");
      }
      const geschaetzt = fen.geschaetzt ? `<div class="wo-noch">Das Vertragsende ist aus dem Tarifnamen geschätzt – im Vertrag oder Kundenportal prüfen und im Reiter „Strom“ eintragen.</div>` : "";
      return `<div class="wechsel-oben" style="--wf:${farbe}"><div class="wo-gross"><ha-icon icon="mdi:calendar-clock"></ha-icon><span>${gross}</span></div>${tipp ? `<div class="wo-tipp">${tipp}</div>` : ""}${geschaetzt}</div>`;
    };
    let teil = wechselOben() + `<div class="klein">Woche ${esc(String(tc.woche || "").replace(/^(\d{4})-W(\d+)$/, "$2/$1"))} · Recherche ${r.stand ? `vom ${datum(r.stand)}` : "fehlt noch"}${r.anzahl ? ` · ${r.anzahl} ${r.anzahl === 1 ? "Angebot" : "Angebote"}${r.plz_geprueft ? `, ${r.plz_geprueft} für deine PLZ geprüft` : ""}` : ""}</div>`;
    if (r.veraltet) teil += `<div class="hinweis">${r.stand ? `Die Recherche ist ${r.alter_tage} Tage alt.` : "Noch keine Recherche eingetragen."} Claude recherchiert jeden Sonntagabend und trägt die Angebote hier ein – bis dahin rechnet der dynamische Tarif mit einem Muster und den Pauschalen aus den Einstellungen.</div>`;
    const festZeilen = [
      ["Dein Vertrag", `${eur0(v.kosten_jahr)}/Jahr${v.steuer2027 ? " <small>(ab 2027)</small>" : ""}`],
      b ? ["Bestes Angebot", `${esc(name(b))}: ${eur0(b.jahr1)} im 1. Jahr, danach ${eur0(b.jahr2)}`] : null,
      b ? ["Ersparnis", `<span class="${pmKlasse(-b.ersparnis1)}">${b.ersparnis1 >= 0 ? eur0(b.ersparnis1) : `${eur0(-b.ersparnis1)} mehr`}</span> im 1. Jahr, ${b.ersparnis2 >= 0 ? eur0(b.ersparnis2) : `${eur0(-b.ersparnis2)} mehr`} ab dem 2.`] : null,
      fen.wechsel_ab ? ["Wechsel frühestens", `${datum(fen.wechsel_ab)}${fen.kuendigen_bis && fen.status !== "monatlich" ? ` (kündigen bis ${datum(fen.kuendigen_bis)})` : ""}`] : null,
    ].filter(Boolean);
    const dynZeilen = dy.status === "keine_daten" ? [] : [
      ["Letzte 12 Monate", `<span class="${pmKlasse(mitAuto(db))}">${pm(mitAuto(db))}</span>${leer(db.differenz_auto) ? "" : ` <small>(Auto in günstigen Stunden; ohne: ${pm(db.differenz)})</small>`}`],
      db.letzte4 ? ["Letzte 4 Wochen", `<span class="${pmKlasse(mitAuto(db.letzte4))}">${pm(mitAuto(db.letzte4))}</span>`] : null,
      dy.terminmarkt ? [`Terminmarkt ${dy.terminmarkt.jahr}`, `<span class="${pmKlasse(mitAuto(dy.terminmarkt))}">${pm(mitAuto(dy.terminmarkt))}</span> im Jahr`] : null,
      ["Gerechnet mit", `${esc(name(db))}${dy.muster ? " – bis echte Angebote recherchiert sind" : ""}`],
    ].filter(Boolean);
    const fakten = (zeilen) => (zeilen.length ? `<table class="fakten">${zeilen.map(([a, w]) => `<tr><th>${a}</th><td>${w}</td></tr>`).join("")}</table>` : "");
    teil += `<div class="zwei">${urteil("Festpreis-Tarife", FEST[f.status] || FEST.keine_angebote, `<p>${esc(f.text || "")}</p>${fakten(festZeilen)}`)}
      ${urteil("Dynamischer Tarif", DYN[dy.status] || DYN.keine_daten, `<p>${esc(dy.text || "")}</p>${fakten(dynZeilen)}`)}</div>
      ${PebsWeitergeben.knoepfe(this, { id: "tarif:ergebnis", titel: "Tarif-Check: Lohnt sich ein anderer Stromtarif?", quelle: HERKUNFT, tags: ["Haus"], text: PebsWeitergeben.text(
        `Mein Vertrag: ${v.lieferant || ""}${v.tarif ? ` – ${v.tarif}` : ""}, ${fmtZahl(v.ap_ct, 2)} ct/kWh und ${eur(v.gp_monat)} im Monat, ${eur0(v.kosten_jahr)} im Jahr bei ${kwh(v.kwh_jahr)}.`,
        fen.text, `Festpreis: ${f.text || "–"}`, `Dynamisch: ${dy.text || "–"}`, r.stand ? `Recherche vom ${datum(r.stand)}.` : "") })}`;
    teil += this._hinweise("tarif");

    // Vertrag und Wechselfenster
    teil += `<h3>Dein Vertrag und das Wechselfenster</h3><div class="zwei"><div class="karte"><table class="fakten">
        <tr><th>Lieferant / Tarif</th><td>${esc(v.lieferant || "")}${v.tarif ? ` – ${esc(v.tarif)}` : ""}</td></tr>
        <tr><th>Seit</th><td>${datum(v.beginn)}</td></tr>
        <tr><th>Preisgarantie bis</th><td>${datum(v.preisgarantie_bis)}</td></tr>
        ${fen.vertragsende ? `<tr><th>Vertragsende</th><td>${datum(fen.vertragsende)}${v.laufzeit_geschaetzt ? " <small>(Laufzeit aus dem Tarifnamen)</small>" : ""}</td></tr>` : ""}
        ${fen.kuendigen_bis && fen.status !== "monatlich" ? `<tr><th>Letzter Kündigungstag</th><td>${datum(fen.kuendigen_bis)}</td></tr>` : ""}
        ${fen.wechsel_ab ? `<tr><th>Wechsel frühestens</th><td><b>${datum(fen.wechsel_ab)}</b></td></tr>` : ""}
        <tr><th>Arbeitspreis</th><td>${ct(v.ap_ct)}/kWh${v.steuer2027 ? ` – ab ${datum(v.steuer2027.ab)} ≈ ${ct(v.ap_vergleich_ct)} (Stromsteuer)` : ""}</td></tr>
        <tr><th>Grundpreis</th><td>${eur(v.gp_monat)}/Monat</td></tr>
        <tr><th>Kosten im Jahr</th><td><b>${eur0(v.kosten_jahr)}</b> bei ${kwh(v.kwh_jahr)}</td></tr>
        ${v.bonus_eur ? `<tr><th>Bonus</th><td>${eur0(v.bonus_eur)}${v.bonus_datum ? ` am ${datum(v.bonus_datum)}` : ""} <small>(zählt nicht mit – schon gezahlt bzw. nur einmal)</small></td></tr>` : ""}
      </table>${this._doks(v.dokumente)}</div>
      <div class="karte"><h4>Wann wechseln?</h4>${this._tarifZeitleiste(fen, v)}<p class="klein">${esc(fen.text || "")}</p><ul class="klein">${(v.rechenweg || []).map((x) => `<li>${esc(x)}</li>`).join("")}</ul></div></div>`;

    // Festpreis-Angebote
    const ang = f.angebote || [];
    teil += `<h3>Festpreis-Angebote</h3>`;
    if (ang.length) {
      const gv = f.grundversorgung;
      const zeilen = [{ name: "Dein Vertrag", wert: v.kosten_jahr, farbe: this._f("strom"), tip: `<b>Dein Vertrag</b><br>${esc(v.lieferant || "")}${v.tarif ? ` – ${esc(v.tarif)}` : ""}<br>${eur0(v.kosten_jahr)} im Jahr` }]
        .concat(ang.map((a) => ({ name: kurzName(name(a)), wert: a.jahr1, farbe: a.geeignet ? this._f("wasser") : blass(this._f("wasser")), tip: `<b>${esc(name(a))}</b><br>1. Jahr ${eur0(a.jahr1)}${a.bonus_eur ? ` (mit ${eur0(a.bonus_eur)} Bonus)` : ""}<br>ab 2. Jahr ${eur0(a.jahr2)}<br>${a.ersparnis1 >= 0 ? `${eur0(a.ersparnis1)} günstiger` : `${eur0(-a.ersparnis1)} teurer`}${a.zu_guenstig ? "<br>wirkt zu günstig" : ""}${a.geeignet ? "" : "<br>nur zum Vergleich"}` })))
        .concat(gv ? [{ name: kurzName(gv.name || "Grundversorgung"), wert: gv.kosten_jahr, farbe: "var(--ink2)", tip: `<b>${esc(gv.name || "Grundversorgung")}</b><br>${eur0(gv.kosten_jahr)} im Jahr${gv.stand ? `<br>Stand ${esc(gv.stand)}` : ""}` }] : []);
      teil += this._balkenH(zeilen, { breiteName: 200 });
      teil += this._legende([["dein Vertrag", this._f("strom")], ["echter Festpreis", this._f("wasser")], ["nur zum Vergleich (variabel, Vorkasse, Höchstverbrauch, wirkt zu günstig)", this._f("wasser"), true]].concat(gv ? [["Grundversorgung", "var(--ink2)"]] : []));
      teil += `<div class="klein">Kosten im 1. Jahr mit Bonus, bei ${kwh(v.kwh_jahr)} im Jahr. Dein Vertrag mit dem Arbeitspreis ab 2027 – so wie die neuen Angebote.</div>`;
      teil += this._tabelle(["Anbieter / Tarif", "ct/kWh", "€/Monat", "Bonus", "1. Jahr", "ab 2. Jahr", "Ersparnis 1. Jahr", "Preisgarantie", "Quelle"], ang.map((a) => [
        `${esc(name(a))}${a.art !== "fest" ? ' <span class="chip">variabel</span>' : ""}${a.oeko ? ' <span class="chip">Öko</span>' : ""}${a.plz_geprueft ? ' <span class="chip gut">PLZ geprüft</span>' : ""}${a.zu_guenstig ? ' <span class="chip warn">wirkt zu günstig</span>' : ""}`,
        fmtZahl(a.ap_ct, 2), fmtZahl(a.gp_monat, 2), a.bonus_eur ? eur0(a.bonus_eur) : "–", eur0(a.jahr1), eur0(a.jahr2),
        a.ersparnis1 >= 0 ? `<span class="runter">${eur0(a.ersparnis1)}</span>` : `<span class="rauf">−${eur0(-a.ersparnis1)}</span>`,
        a.preisgarantie_monate ? `${fmtZahl(a.preisgarantie_monate, 0)} Monate${a.preisgarantie_art ? ` <small>(${esc(a.preisgarantie_art)})</small>` : ""}` : "–",
        a.quelle ? `<a href="${esc(a.quelle)}" target="_blank" rel="noopener">${esc(a.quelle_name || "öffnen")}</a>${a.geprueft ? ` <small>${datum(a.geprueft)}</small>` : ""}` : esc(a.quelle_name || "–"),
      ]), true);
      const warn = ang.filter((a) => (a.warnungen || []).length);
      if (warn.length) teil += `<h4>Achtung</h4><ul class="warnliste">${warn.map((a) => `<li><b>${esc(name(a))}:</b> ${a.warnungen.map(esc).join(" ")}</li>`).join("")}</ul>`;
      teil += this._hilfe("tarif-rw-fest", "Rechenweg je Angebot", ang.map((a) => `<b>${esc(name(a))}:</b> ${esc(a.rechenweg)}${a.anteil_weg ? `<br><small>${esc(a.anteil_weg)}</small>` : ""}`).concat(gv ? [`<b>${esc(gv.name || "Grundversorgung")}:</b> ${kwh(v.kwh_jahr)} × ${ct(gv.ap_ct)} + 12 × ${eur(gv.gp_monat)} = ${eur(gv.kosten_jahr)}`] : []));
      teil += PebsWeitergeben.knoepfe(this, { id: "tarif:fest", titel: "Tarif-Check: Festpreis-Angebote", quelle: HERKUNFT, tags: ["Haus"], text: PebsWeitergeben.text(
        f.text, `Mein Vertrag: ${eur0(v.kosten_jahr)} im Jahr bei ${kwh(v.kwh_jahr)}.`,
        ang.map((a) => `• ${name(a)}: ${fmtZahl(a.ap_ct, 2)} ct/kWh, ${eur(a.gp_monat)}/Monat${a.bonus_eur ? `, Bonus ${eur0(a.bonus_eur)}` : ""} → 1. Jahr ${eur0(a.jahr1)}, danach ${eur0(a.jahr2)}${a.zu_guenstig ? " (wirkt zu günstig)" : ""}${a.geeignet ? "" : " (nur zum Vergleich)"}`)) });
    } else teil += `<div class="leer klein">${esc(f.text || "Noch keine Angebote recherchiert.")}</div>`;

    // Dynamischer Tarif
    teil += `<h3>Dynamischer Tarif im Detail</h3>`;
    if (dy.status === "keine_daten") teil += `<div class="leer klein">${esc(dy.text || "")}</div>`;
    else {
      const da = dy.angebote || [];
      const zeilen = [{ name: "Dein Festpreis", wert: db.fix, farbe: this._f("strom"), tip: `<b>Dein Festpreis</b><br>${eur0(db.fix)} für dieselbe Menge` }]
        .concat(da.map((a) => ({ name: kurzName(name(a)), wert: a.dyn, farbe: this._f("einspeisung"), tip: `<b>${esc(name(a))}</b><br>${eur0(a.dyn)} im Jahr<br>${pm(a.differenz)} gegenüber fest${leer(a.differenz_auto) ? "" : `<br>Auto in günstigen Stunden: ${pm(a.differenz_auto)}`}` })))
        .concat(leer(db.differenz_auto) ? [] : [{ name: kurzName(`${name(db)} + Auto günstig`), wert: db.fix + db.differenz_auto, farbe: this._f("wallbox"), tip: `<b>Auto lädt nur in den günstigsten Nachtstunden</b><br>${eur0(db.fix + db.differenz_auto)} im Jahr` }]);
      teil += this._balkenH(zeilen, { breiteName: 200 });
      teil += this._legende([["dein Festpreis", this._f("strom")], ["dynamisch", this._f("einspeisung")]].concat(leer(db.differenz_auto) ? [] : [["dynamisch, Auto in günstigen Stunden", this._f("wallbox")]]));
      teil += `<div class="klein">Letzte 12 Monate (${datum(dy.von)} – ${datum(dy.bis)}), beide mit derselben Menge: ${kwh((dy.kwh_gemessen || 0) + (dy.kwh_geschaetzt || 0))}${dy.kwh_geschaetzt ? `, davon ${kwh(dy.kwh_geschaetzt)} an ${dy.tage_fehlend} Tagen ohne Stundenwerte geschätzt` : ""}.</div>`;
      teil += `<h4>Warum?</h4><ul class="gruende">${(dy.gruende || []).map((g) => `<li><ha-icon icon="${esc(g.icon)}"></ha-icon><span>${esc(g.text)}</span></li>`).join("")}</ul>`;
      const ms = dy.monate || [];
      if (ms.length) {
        teil += `<h4>Je Monat: fest gegen dynamisch</h4>${this._saeulen({ labels: ms.map((m) => `${monat(m.monat)}${m.geschaetzt ? "*" : ""}`), gruppiert: true, reihen: [{ name: "Festpreis", farbe: this._f("strom"), werte: ms.map((m) => m.fix) }, { name: "dynamisch", farbe: this._f("einspeisung"), werte: ms.map((m) => m.dynamisch) }], tipZusatz: (i) => `<br>${ms[i].differenz > 0 ? "dynamisch teurer" : "dynamisch günstiger"}: ${eur0(Math.abs(ms[i].differenz))}<br>${kwh(ms[i].kwh)}${ms[i].geschaetzt_kwh ? ` (${kwh(ms[i].geschaetzt_kwh)} geschätzt)` : ""}${leer(ms[i].spot_gewichtet_ct) ? "" : `<br>Börse für deinen Verbrauch Ø ${ct(ms[i].spot_gewichtet_ct)} netto`}${ms[i].auto_gespart ? `<br>Auto in günstigen Stunden: −${eur0(ms[i].auto_gespart)}` : ""}` })}
          ${this._legende([["Festpreis", this._f("strom")], ["dynamisch", this._f("einspeisung")]])}
          <div class="klein">Ohne Verschieben des Autos. ${ms.some((m) => m.geschaetzt) ? "* ohne Stundenwerte – aus dem Jahresverbrauch geschätzt." : ""}</div>`;
      }
      const pr = dy.profil || [];
      if (pr.length) {
        teil += `<div class="zwei"><div><h4>Wann du Strom aus dem Netz holst</h4>${this._saeulen({ labels: pr.map((x) => String(x.stunde)), hoehe: 170, kurz: (x) => `${fmtZahl(x, 0)} %`, lang: (x) => `${fmtZahl(x, 1)} % deines Netzstroms`, reihen: [{ name: "Anteil", farbe: this._f("strom"), werte: pr.map((x) => x.anteil) }] })}<div class="klein">Anteil je Tagesstunde (0–23 Uhr).</div></div>
          <div><h4>Börsenpreis je Tagesstunde</h4>${this._saeulen({ labels: pr.map((x) => String(x.stunde)), hoehe: 170, kurz: (x) => fmtZahl(x, 0), lang: (x) => `${fmtZahl(x, 1)} ct netto`, reihen: [{ name: "Börsenpreis Ø", farbe: this._f("pv"), werte: pr.map((x) => Math.max(0, x.spot_ct || 0)) }] })}<div class="klein">Mittlerer Börsenpreis in ct/kWh netto, gleicher Zeitraum.</div></div></div>`;
      }
      const sz = [];
      if (dy.auto) sz.push(`<b>Auto in den günstigsten Nachtstunden:</b> ${kwh(dy.auto.kwh_auto)} Netzstrom fürs Auto in ${dy.auto.naechte} Nächten verschoben spart ${eur0(dy.auto.gespart)}, aufs Jahr ≈ ${eur0(dy.auto.jahr)} (${ct(dy.auto.je_kwh_ct)} je kWh). evcc kann das mit einem dynamischen Tarif von selbst.`);
      if (dy.terminmarkt) sz.push(`<b>Terminmarkt ${dy.terminmarkt.jahr}:</b> ${fmtZahl(dy.terminmarkt.base_eur_mwh, 0)} €/MWh Grundlast${dy.terminmarkt.stand ? ` (Stand ${datum(dy.terminmarkt.stand)})` : ""} – mit deinem Verbrauchsmuster ${ct(dy.terminmarkt.spot_ct)} netto je kWh, dynamisch ≈ ${eur0(dy.terminmarkt.dyn)} gegen ${eur0(dy.terminmarkt.fix)} fest (${pm(dy.terminmarkt.differenz)}${leer(dy.terminmarkt.differenz_auto) ? "" : `, mit Auto in günstigen Stunden ${pm(dy.terminmarkt.differenz_auto)}`}).${dy.terminmarkt.text ? ` ${esc(dy.terminmarkt.text)}` : ""}${dy.terminmarkt.quelle ? ` <a href="${esc(dy.terminmarkt.quelle)}" target="_blank" rel="noopener">Quelle</a>` : ""}`);
      if (tc.modul3) sz.push(`<b>§ 14a Modul 3 beim Netzbetreiber:</b> Niedertarif ${ct(tc.modul3.nt_ct)}, Standard ${ct(tc.modul3.st_ct)}${leer(tc.modul3.ht_ct) ? "" : `, Hochtarif ${ct(tc.modul3.ht_ct)}`} netto je kWh – in den günstigen Stunden ${ct(tc.modul3.vorteil_ct_brutto)} brutto weniger. Braucht ein Smart Meter, zusätzlich zu Modul 1${tc.modul3.zeiten ? ` (Zeiten: ${esc(tc.modul3.zeiten)})` : ""}.`);
      if (sz.length) teil += `<h4>Was wäre, wenn …</h4><ul class="tipps">${sz.map((x) => `<li>${x}</li>`).join("")}</ul>`;
      teil += this._hilfe("tarif-rechenweg", "Rechenweg Schritt für Schritt", (dy.rechenweg || []).map((x) => `<b>${esc(x.schritt)}:</b> ${esc(x.text)}`));
      teil += PebsWeitergeben.knoepfe(this, { id: "tarif:dynamisch", titel: "Tarif-Check: dynamischer Tarif", quelle: HERKUNFT, tags: ["Haus"], text: PebsWeitergeben.text(
        dy.text, (dy.gruende || []).map((g) => `• ${g.text}`), "Rechenweg:", (dy.rechenweg || []).map((x) => `${x.schritt}: ${x.text}`)) });
    }

    // Was einfließt
    teil += this._hilfe("tarif-beruecksichtigt", "Was ich alles berücksichtige", (tc.beruecksichtigt || []).map((p) => `<b>${esc(p.titel)}:</b> ${esc(p.text)}`));

    // Verlauf
    const ber = (tc.berichte || []).slice();
    if (ber.length) {
      teil += `<h3>Verlauf der Wochenberichte</h3>`;
      const punkte = (feld) => ber.filter((x) => !leer(x[feld]) && x.datum).map((x) => ({ datum: x.datum, wert: x[feld], text: `${datum(x.datum)}: ${eur0(x[feld])}` }));
      const dynP = ber.filter((x) => x.datum && !leer(mitAuto({ differenz: x.dyn_differenz, differenz_auto: x.dyn_differenz_auto }))).map((x) => { const w = mitAuto({ differenz: x.dyn_differenz, differenz_auto: x.dyn_differenz_auto }); return { datum: x.datum, wert: w, text: `${datum(x.datum)}: dynamisch ${pm(w)}` }; });
      const festP = punkte("ersparnis1");
      if (ber.length >= 3 && (dynP.length || festP.length)) {
        teil += this._linien({ reihen: [{ name: "Dynamisch: mehr (+) oder weniger (−) als fest", farbe: this._f("einspeisung"), punkte: dynP }, { name: "Bestes Festpreis-Angebot: Ersparnis im 1. Jahr", farbe: this._f("strom"), punkte: festP }].filter((x) => x.punkte.length), einheit: " €", hoehe: 200 });
        teil += this._legende([["dynamisch gegen fest (12 Monate)", this._f("einspeisung")], ["bestes Festpreis-Angebot: Ersparnis 1. Jahr", this._f("strom")]]);
      }
      const ST_FEST = { lohnt_jetzt: "lohnt sich jetzt", lohnt_spaeter: "würde sich lohnen", lohnt_nicht: "Vertrag passt", keine_angebote: "keine Angebote" };
      const ST_DYN = { lohnt: "würde sich rentieren", knapp: "kein klarer Vorteil", lohnt_nicht: "rentiert sich nicht", keine_daten: "zu wenig Daten" };
      teil += this._tabelle(["Woche", "Recherche", "Festpreis", "Bestes Angebot", "Ersparnis 1. Jahr", "Dynamisch", "12 Monate", "4 Wochen"], ber.slice().reverse().map((x) => [
        esc(String(x.woche || "").replace(/^(\d{4})-W(\d+)$/, "$2/$1")), datum(x.recherche), esc(ST_FEST[x.fest_status] || x.fest_status || "–"), esc(x.bestes || "–"),
        leer(x.ersparnis1) ? "–" : eur0(x.ersparnis1), esc(ST_DYN[x.dyn_status] || x.dyn_status || "–"),
        pm(mitAuto({ differenz: x.dyn_differenz, differenz_auto: x.dyn_differenz_auto })), pm(x.dyn_letzte4),
      ]), ber.length <= 8);
    }

    // Recherche und Einstellungen
    const bt = dy.bestandteile; const ein = tc.einstellungen || {};
    teil += `<h3>Recherche und Einstellungen</h3><div class="zwei"><div class="karte"><h4>Recherche der Woche</h4><table class="fakten">
        <tr><th>Stand</th><td>${r.stand ? `${datum(r.stand)}${leer(r.alter_tage) ? "" : ` <small>(${r.alter_tage === 0 ? "heute" : `vor ${r.alter_tage} ${r.alter_tage === 1 ? "Tag" : "Tagen"}`})</small>`}` : "noch keine"}</td></tr>
        <tr><th>Angebote</th><td>${r.anzahl || 0}${r.plz_geprueft ? `, davon ${r.plz_geprueft} für deine Postleitzahl geprüft` : ""}</td></tr>
        ${r.netzbetreiber ? `<tr><th>Netzbetreiber</th><td>${esc(r.netzbetreiber)}</td></tr>` : ""}
        ${bt ? `<tr><th>Netzentgelt (${bt.aus_jahr})</th><td>${ct(bt.netz_ct)}/kWh + ${eur0(bt.netz_gp_jahr)}/Jahr netto${bt.stand ? ` <small>(Stand ${esc(bt.stand)})</small>` : ""}</td></tr>
          <tr><th>Fester Anteil ${bt.jahr}</th><td>${ct(bt.summe_brutto_ct)}/kWh brutto <small>(Netz, Konzession, Umlagen, Stromsteuer)</small></td></tr>` : `<tr><th>Netzentgelte</th><td>noch nicht recherchiert – Pauschale aus den Einstellungen</td></tr>`}
      </table>${r.notiz ? `<p class="klein">${esc(r.notiz)}</p>` : ""}${(r.quellen || []).length ? this._quellen(r.quellen) : ""}
      <div class="klein">Claude recherchiert jeden Sonntagabend (geplante Aufgabe „Stromtarif-Check“) und trägt die Angebote mit dem Dienst <code>pebs_strom_wasser.tarifcheck_eintragen</code> ein. Gerechnet wird bei jedem Lauf neu.</div></div>
      <div class="karte"><h4>Einstellungen</h4><p class="klein">Smart Meter, „lohnt sich“ ab und die Ladeleistung des Autos stehen seit 2.2 hinter dem <b>Zahnrad</b> rechts über der Karte.</p><div class="knoepfe"><button class="knopf flach" data-aktion="einst-auf"><ha-icon icon="mdi:cog-outline"></ha-icon> Einstellungen öffnen</button></div></div></div>`;
    teil += this._quellen(tc.quellen || []);
    return teil;
  }

  // Zeitleiste: Vertrag, Wechselfenster (grün), letzter Kündigungstag, Wechseltermin und heute
  _tarifZeitleiste(fen, v) {
    const beginn = v.beginn; const ende = fen.vertragsende;
    if (!beginn || !ende) return "";
    const W = this._wHalb; const H = 100; const l = 6; const rr = 6;
    const t = (iso) => new Date(`${String(iso).slice(0, 10)}T12:00:00`).getTime();
    const heute = Date.now();
    const t0 = Math.min(t(beginn), heute); const t1 = Math.max(t(fen.wechsel_ab || ende), heute) + 40 * 864e5;
    const x = (ms) => l + ((ms - t0) / Math.max(1, t1 - t0)) * (W - l - rr);
    const kurz = (iso) => datum(iso).slice(0, 6) + datum(iso).slice(8);
    let s = `<svg class="diagramm" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}" role="img" aria-label="Zeitleiste des Vertrags">`;
    s += `<rect x="${x(t(beginn))}" y="34" width="${Math.max(2, x(t(ende)) - x(t(beginn)))}" height="14" rx="4" fill="${this._f("strom")}" fill-opacity=".35" data-tip="${esc(`<b>Vertrag</b><br>${datum(beginn)} – ${datum(ende)}`)}"/>`;
    if (fen.fenster_von && fen.fenster_bis && t(fen.fenster_bis) > t(fen.fenster_von)) {
      const a = x(t(fen.fenster_von)); const bb = x(t(fen.fenster_bis));
      s += `<rect x="${a}" y="28" width="${Math.max(3, bb - a)}" height="26" rx="5" fill="${STATUS_FARBE.gut}" fill-opacity=".45" data-tip="${esc(`<b>Wechselfenster</b><br>${datum(fen.fenster_von)} – ${datum(fen.fenster_bis)}<br>neuen Vertrag mit Lieferbeginn ${datum(fen.wechsel_ab)} abschließen`)}"/>`;
      s += `<text x="${Math.min(W - rr, Math.max(l, (a + bb) / 2))}" y="20" class="achse" text-anchor="middle">Wechselfenster</text>`;
    }
    if (fen.kuendigen_bis && fen.status !== "monatlich") {
      const k = x(t(fen.kuendigen_bis));
      s += `<path d="M${k},29 l5,12 l-5,12 l-5,-12 Z" fill="${STATUS_FARBE.mittel}" data-tip="${esc(`<b>Letzter Kündigungstag</b><br>${datum(fen.kuendigen_bis)}`)}"/>`;
    }
    if (fen.wechsel_ab) {
      const w = x(t(fen.wechsel_ab));
      s += `<line x1="${w}" x2="${w}" y1="26" y2="56" stroke="var(--ink)" stroke-width="2"/><rect x="${w - 8}" y="22" width="16" height="38" fill="transparent" data-tip="${esc(`<b>Wechsel frühestens</b><br>${datum(fen.wechsel_ab)}`)}"/>`;
      s += `<text x="${Math.min(W - rr, w)}" y="72" class="achse" text-anchor="end">Wechsel ${kurz(fen.wechsel_ab)}</text>`;
    }
    s += `<text x="${x(t(beginn))}" y="72" class="achse">${kurz(beginn)}</text>`;
    const h = x(heute);
    s += `<line x1="${h}" x2="${h}" y1="24" y2="80" class="heute"/><text x="${Math.min(W - rr - 16, Math.max(l + 16, h))}" y="94" class="achse" text-anchor="middle">heute</text>`;
    return `${s}</svg>${this._legende([["Vertrag", this._f("strom"), true], ["Wechselfenster", STATUS_FARBE.gut], ["letzter Kündigungstag", STATUS_FARBE.mittel]])}`;
  }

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
      ].filter((x) => x.wert))}<div class="klein">Niederschlagswasser: ${t.versiegelt_m2 ? `${fmtZahl(t.versiegelt_m2, 0)} m² versiegelte Fläche × ${eur(t.niederschlag_m2_jahr)}` : "Fläche unbekannt"}. Gebühren ${t.quelle === "rechnung" ? "aus der letzten Abrechnung" : t.quelle === "einstellungen" ? `laut Einstellungen${t.ab ? ` ab ${datum(t.ab)}` : ""}` : "unbekannt – in den Einstellungen unter „Gemeinde &amp; Versorger“ eintragen"}.</div>`;
    }
    teil += this._hinweise("wasser");
    const js = w.jahre || [];
    if (js.length) {
      teil += `<h3>Verbrauch je Jahr</h3>${this._saeulen({ labels: js.map((j) => String(j.jahr)), kurz: (x) => fmtZahl(x, 0), lang: (x) => m3(x), reihen: [{ name: "Wasser", farbe: this._f("wasser"), werte: js.map((j) => j.m3) }], tipZusatz: (i) => `${js[i].liter_person_tag ? `<br>${js[i].liter_person_tag} l je Person und Tag` : ""}${js[i].gesamt ? `<br>${eur0(js[i].gesamt)} gesamt` : ""}` })}
        ${(w.luecken || []).length ? `<div class="klein">Ohne Abrechnung: ${w.luecken.join(", ")}.</div>` : ""}`;
    }
    const wk = w.konto;
    if (wk && ((wk.jahre || []).length || wk.abschlag)) {
      teil += `<h3>Kosten laut Konto (Finanzguru-Export)</h3>${this._fuerDichWasser(w)}${(wk.jahre || []).length ? this._tabelle(["Jahr", "Abschläge", "Abrechnung", "Kosten"], wk.jahre.slice().reverse().map((j) => [String(j.jahr), eur(j.abschlaege), j.abrechnung < 0 ? `<span class="runter">${eur(-j.abrechnung)} Guthaben</span>` : `<span class="rauf">${eur(j.abrechnung)} Nachzahlung</span>`, eur0(j.kosten)])) : ""}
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
      return [datum(a.datum), `${fmtZahl(a.stand, 0)}${a.auffaellig ? ' <span class="warn" title="passt nicht zum Verlauf">⚠</span>' : ""}`, leer(a.menge) ? "–" : fmtZahl(a.menge, 0), leer(a.tage) ? "–" : String(a.tage), leer(a.pro_tag) ? "–" : fmtZahl(a.pro_tag, n1), esc(a.nummer || ""), `${dok?.url ? `<a href="${esc(dok.url)}" target="_blank" rel="noopener"${pebsPaperless(dok.url, dok.titel)}>${quelle}</a>` : quelle}${ART[a.art] ? `, ${ART[a.art]}` : ""}${a.auffaellig === "passt_nicht" ? ", vermutlich geschätzt" : ""}${a.notiz ? ` <small>${esc(a.notiz)}</small>` : ""}${a.quelle === "hand" && a.id ? ` <a data-aktion="loeschen" data-dienst="zaehlerstand_eintragen" data-id="${esc(a.id)}">löschen</a>` : ""}`];
    }), true)}`;
    const ends = (z.monate || []).filter((m) => !leer(m.stand_ende));
    if (ends.length) t += `<h3>Stand am Monatsende</h3>${this._tabelle(["Monat", `Stand (${e})`, "Menge", "Ø am Tag", "Kosten", "Herkunft"], ends.slice().reverse().map((m) => [`${monat(m.monat)}${m.laufend ? " bisher" : ""}`, fmtZahl(m.stand_ende, 0), fmtZahl(m.menge, wasser ? 1 : 0), fmtZahl(m.pro_tag, n1), leer(m.kosten) ? "–" : eur0(m.kosten), esc(herkunft(m.herkunft))]))}`;
    if ((z.zaehler || []).length > 1) t += `<h3>Zähler</h3>${this._tabelle(["Nummer", "Ablesungen von", "bis", "erster Stand", "letzter Stand"], z.zaehler.slice().reverse().map((x) => [`${esc(x.nummer || "ohne Nummer")}${x.aktuell ? ' <span class="chip">eingebaut</span>' : ""}`, datum(x.von), datum(x.bis), fmtZahl(x.erster, 0), fmtZahl(x.letzter, 0)]), true)}`;
    return t + eintragen;
  }

  // ------------------------------------------------------------------ Tab: Grundsteuer & Abgaben

  _tab_abgaben() {
    const d = this._d; const a = d.abgaben || {}; const g = a.grundsteuer || {};
    let teil = `<section class="kacheln">${this._kachel("Grundsteuer im Jahr", eur0(g.summe_jahr), `${(g.objekte || []).length} Objekt(e) · ${g.hebesatz ? `Hebesatz ${fmtZahl(g.hebesatz, 0)} %` : "Hebesatz unbekannt"}`, "mdi:home-city")}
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
    if (erst.length) teil += `<h3>Erstattungen laut Konto</h3><div class="klein">Geld, das im Konto als Erstattung zur Grundsteuer einging.</div>${PebsFuerDich.html("kann", "Nur wenn dir jemand dauerhaft einen Teil der Grundsteuer zahlt: Trage oben beim Objekt deinen eigenen Anteil ein, dann rechnet die Karte nur mit deinem Teil.")}${this._tabelle(["Datum", "Von", "Betrag", "Verwendungszweck"], erst.slice().reverse().map((e) => [datum(e.datum), esc(e.von || ""), eur(e.betrag), esc(e.zweck || "")]))}<div class="klein">Je Jahr: ${Object.entries(g.erstattungen_jahre || {}).map(([j, v]) => `${j}: ${eur(v)}`).join(" · ")}.</div>`;
    teil += `<h3>So wird die Grundsteuer in Baden-Württemberg berechnet</h3><div class="schritte">${(d.texte?.grundsteuer_schritte || []).map((s) => `<div class="schritt"><b>${esc(s.titel)}</b><p>${esc(s.text)}</p></div>`).join("")}</div>`;
    const r = g.rechner || {};
    teil += `<h3>Grundsteuer-Rechner</h3><form class="formular" data-rechner="grundsteuer">
        <label>Grundstücksfläche (m²)<input name="flaeche" inputmode="decimal" value="${r.flaeche ? fmtZahl(r.flaeche, 0) : ""}"></label>
        <label>Bodenrichtwert (€/m²)<input name="brw" inputmode="decimal" value="${r.bodenrichtwert ? fmtZahl(r.bodenrichtwert, 2) : ""}"></label>
        <label>Hebesatz (%)<input name="hebesatz" inputmode="decimal" value="${g.hebesatz ? fmtZahl(g.hebesatz, 0) : ""}"></label>
        <label class="zeile"><input type="checkbox" name="wohnen" checked> überwiegend Wohnen (−30 %)</label><div class="ergebnis"></div></form>
      <div class="klein">Bodenrichtwert zum 01.01.2022 aus <a href="${esc(d.quellen?.boris?.url || "")}" target="_blank" rel="noopener">BORIS-BW</a>.</div>
      <h3>Darauf achten</h3><ul class="tipps">${(d.texte?.grundsteuer_tipps || []).map((t) => `<li>${esc(t)}</li>`).join("")}</ul>
      ${this._quellen(["fa_bw_grundsteuer", "bfh_bw", "grstg_28"].map((q) => d.quellen?.[q]).filter(Boolean))}`;
    const fg = (a.finanzguru || []).filter((p) => !p.veraltet && p.haus);
    if (fg.length) teil += `<h3>Abbuchungen rund ums Haus (Finanzguru)</h3><div class="klein">Was regelmäßig fürs Haus vom Konto abgeht, und wann.</div>${PebsFuerDich.html("nichts", "Nichts zu tun, die Liste ist nur zum Nachsehen. Kommt dir ein Betrag falsch vor, findest du die einzelnen Buchungen in „peBs Kontoauszüge“.")}${this._tabelle(["Posten", "Rhythmus", "fällig", "Betrag", "im Jahr"], fg.map((p) => [esc(p.name), esc(p.rhythmus), esc(p.tag), eur(p.betrag), eur0(p.jahr)]))}<div class="klein">${a.finanzguru_quelle === "export" ? `Aus dem Finanzguru-Export vom ${datum(fg[0]?.gesehen)} – die zuletzt abgebuchten Beträge.` : `Aus den monatlichen Vorschau-Mails von Finanzguru (zuletzt ${datum(fg[0]?.gesehen)}).`}</div>`;
    const abf = a.abfall?.jahre || [];
    if (abf.length) teil += `<h3>Abfallgebühren</h3>${this._tabelle(["Jahr", "Abrechnung", "Vorauszahlung"], abf.map((j) => [String(j.jahr), eur(j.betrag), eur(j.vorauszahlung)]))}`;
    return teil;
  }

  // „Für dich“ unter dem Abschlag-Check: passt er nicht, gibt es dazu einen Hinweis – solange der offen ist, geht es dorthin
  _fuerDichAbschlag(ab) {
    if (ab.bewertung === "passt") return PebsFuerDich.html("nichts", "Nichts zu tun.");
    const h = (this._d?.hinweise || []).find((x) => /^strom_abschlag_/.test(String(x.id)) && x.offen);
    if (h) return PebsFuerDich.html("frage", `Der Hinweis „${esc(h.titel)}“ wartet auf deine Antwort.${this._imBerater() ? this._beraterKnopf("hinweise", h.id, true) : " Er steht weiter unten."}`);
    return ab.bewertung === "zu_hoch"
      ? PebsFuerDich.html("kann", "Du kannst den Abschlag beim Anbieter senken lassen. Lässt du ihn, kommt das Geld mit der Jahresrechnung zurück.")
      : PebsFuerDich.html("kann", "Du kannst den Abschlag beim Anbieter erhöhen oder das Geld für die Nachzahlung zurücklegen.");
  }

  _fuerDichWasser(w) {
    const l = w.luecken || [];
    return l.length
      ? PebsFuerDich.html("kann", `Für ${l.join(", ")} fehlt die Wasserabrechnung; die Kosten siehst du hier trotzdem, nur nicht die Kubikmeter. Findest du sie noch, trage sie unten bei „Fehlende Abrechnung nachtragen“ ein.`)
      : PebsFuerDich.html("nichts", "Nichts zu tun. So kannst du vergleichen, ob die Zahlungen zu den Abrechnungen passen.");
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
      return `<div class="vertrag"><div class="v-kopf" data-aktion="aufklappen" data-id="v_${esc(p.id)}"${PebsKlappen.kopf(offen)}><span class="kat" style="background:${farbe}"></span>
        <div class="v-name"><b>${esc(p.titel)}</b>${this._cz(`vorsorge:${p.id}`)}<div class="v-unter">${esc(p.warum).slice(0, 110)}${p.warum.length > 110 ? "…" : ""}</div></div>
        <div class="v-rechts"><span class="chip" style="color:${farbe};border-color:${farbe}">${esc(VORSORGE_TEXT[p.status] || p.status)}</span></div></div>
        ${offen ? `<div class="v-detail"><p><b>Warum:</b> ${esc(p.warum)}</p><p><b>Wie:</b> ${esc(p.wie)}</p>${this._doks(p.dokumente)}${this._quellen(p.quellen)}${p.notiz ? `<div class="antwort">Notiz: ${esc(p.notiz)}</div>` : ""}
          ${PebsWeitergeben.knoepfe(this, { id: `vorsorge:${p.id}`, titel: `Vorsorge: ${p.titel}`, aufgabe: p.titel, quelle: HERKUNFT, tags: ["Haus", "Vorsorge"], text: [`Stand: ${VORSORGE_TEXT[p.status] || p.status}${p.wichtig ? " (wichtig)" : ""}`, `Warum: ${p.warum}`, `Wie: ${p.wie}`, p.notiz ? `Notiz: ${p.notiz}` : "", this._quellenZeilen(p.quellen)].filter(Boolean).join("\n\n") })}
          ${this._imBerater() && p.status !== "gefunden" ? this._beraterKnopf("vorsorge", p.id, p.status === "offen") : `<div class="knoepfe klein"><button class="knopf flach" data-aktion="check" data-punkt="${esc(p.id)}" data-status="erledigt">Erledigt</button><button class="knopf flach" data-aktion="check" data-punkt="${esc(p.id)}" data-status="nicht_relevant">Nicht relevant</button><button class="knopf flach" data-aktion="check" data-punkt="${esc(p.id)}" data-status="zuruecksetzen">Zurücksetzen</button>
          <details class="notiz"><summary>Notiz</summary><textarea data-checknotiz="${esc(p.id)}" rows="2">${esc(p.notiz || "")}</textarea><button class="knopf flach" data-aktion="check" data-punkt="${esc(p.id)}" data-status="${p.status === "nicht_relevant" ? "nicht_relevant" : p.status === "offen" ? "offen" : "erledigt"}">Notiz speichern</button></details></div>`}</div>${PebsKlappen.fuss(`data-aktion="aufklappen" data-id="v_${esc(p.id)}"`)}` : ""}</div>`;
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

  // ------------------------------------------------------------------ Tab: Fristen

  _tab_fristen() {
    const d = this._d; const fr = d.fristen || [];
    const heute = new Date().toISOString().slice(0, 10);
    let teil = `${this._zeitleiste(fr)}<div class="liste-tab">${fr.map((f) => `<div class="frist-zeile ${f.datum < heute ? "vorbei" : ""} ${f.wichtig ? "wichtig" : ""}"><div class="f-datum">${datum(f.datum)}<small>${f.datum >= heute ? `in ${tageBis(f.datum)} Tagen` : "vorbei"}</small></div>
      <div><ha-icon icon="${BEREICH_ICON[f.bereich] || "mdi:calendar"}"></ha-icon> <b>${esc(f.titel)}</b>${this._cz(`frist:${f.datum}:${f.titel}`)}${f.text ? `<div class="klein">${esc(f.text)}</div>` : ""}${PebsWeitergeben.knoepfe(this, { id: `frist:${f.datum}:${f.titel}`, titel: `Frist ${datum(f.datum)}: ${f.titel}`, aufgabe: f.titel, text: f.text || "", frist: String(f.datum || "").slice(0, 10), quelle: HERKUNFT, tags: ["Haus"] }, { kompakt: true })}</div></div>`).join("") || `<div class="leer klein">Keine Fristen.</div>`}</div>
      <div class="klein">Alle Fristen stehen auch im Kalender „peBs Strom &amp; Wasser Fristen“.</div>`;
    const docs = d.dokumente || [];
    if (d.finanzguru) teil += `<div class="klein">Finanzguru-Export: ${esc(d.finanzguru.datei || "")} vom ${datum(d.finanzguru.stand)} · ${d.finanzguru.buchungen || 0} Buchungen aus ${(d.finanzguru.konten || []).length} Konten – Grundsteuer, Rundfunk, Wasser, Strom und Einspeisung laut Konto.${d.finanzguru.nicht_lesbar ? ` <span class="warn">${d.finanzguru.nicht_lesbar === 1 ? "1 Zeile" : `${d.finanzguru.nicht_lesbar} Zeilen`} im Export nicht lesbar und deshalb hier nicht mitgerechnet – peBs Kontoauszüge fragt dazu im Persönlichen Assistenten unter „Zu entscheiden“.</span>` : ""}</div>`;
    if (docs.length) teil += `<h3>Gefundene Unterlagen (${docs.length})</h3><div class="klein">Rechnungen, Verträge und Bescheide, aus denen diese Karte ihre Zahlen hat.${docs.length > 80 ? " Gezeigt werden die ersten 80." : ""}</div>${PebsFuerDich.html("nichts", "Nichts zu tun. Neue Unterlagen kommen von selbst dazu. Ein Dokument, das nicht hierher gehört, nimmst du im peBs Assistenten heraus (am Dokument: „Gehört nicht zu Strom &amp; Wasser“).")}${this._tabelle(["Dokument", "Datum", "Art", "Quelle"], docs.slice(0, 80).map((x) => [x.url ? `<a href="${esc(x.url)}" target="_blank" rel="noopener"${pebsPaperless(x.url, x.titel)}>${esc(x.titel || x.id)}</a>` : esc(x.titel || x.id), datum(x.datum), esc((x.arten || []).join(", ")), esc(x.quelle)]))}`;
    return teil;
  }

  _drucken() {
    const d = this._d; if (!d) return;
    const k = d.kennzahlen || {};
    const fakten = [["Strompreis", ct(k.strompreis_ct)], ["Lieferant", k.lieferant || "–"], ["Stromkosten/Jahr", eur0(k.strom_kosten_jahr)], ["Wasser/Jahr", eur0(k.wasser_kosten_jahr)], ["Grundsteuer/Jahr", eur0(k.grundsteuer_jahr)], ["Hauskosten/Monat", eur0(k.hauskosten_monat)]];
    const hs = (d.hinweise || []).filter((h) => h.offen && HAUS_BEREICHE.includes(h.bereich)).map((h) => `<li><b>${esc(SCHWERE_TEXT[h.schwere] || "")}:</b> ${esc(h.titel)}${h.frist ? ` (bis ${datum(h.frist)})` : ""}</li>`).join("");
    const fr = (d.fristen || []).map((f) => `<tr><td>${datum(f.datum)}</td><td>${esc(f.titel)}</td></tr>`).join("");
    const vs = (d.strom?.vertraege || []).map((v) => `<tr><td>${esc(v.lieferant)}</td><td>${esc(v.tarif || "")}</td><td>${datum(v.von)} – ${v.bis ? datum(v.bis) : "laufend"}</td><td>${ct(v.ap_ct_brutto)}</td></tr>`).join("");
    const titel = `Strom, Wasser & Haus – Stand ${datum(d.stand)}`;
    const html = `<h1>${esc(titel)}</h1><table>${fakten.map(([a, b]) => `<tr><th>${a}</th><td>${esc(b)}</td></tr>`).join("")}</table>
      <h2>Offene Hinweise</h2>${hs ? `<ul>${hs}</ul>` : "<p>Keine offenen Hinweise.</p>"}<h2>Fristen</h2>${fr ? `<table>${fr}</table>` : "<p>Keine Fristen.</p>"}<h2>Stromverträge</h2><table><thead><tr><th>Lieferant</th><th>Tarif</th><th>Zeitraum</th><th>Arbeitspreis</th></tr></thead>${vs}</table>`;
    if (pebsListe(this._hass, { titel, html })) return;
    const w = window.open("", "_blank");
    if (!w) return;
    w.document.write(`<!DOCTYPE html><html lang="de"><head><meta charset="utf-8"><title>Strom, Wasser & Haus</title><style>body{font:12px system-ui,sans-serif;margin:24px}table{border-collapse:collapse;width:100%;margin-bottom:12px}td,th{border-bottom:1px solid #ccc;padding:4px 6px;text-align:left}h1{font-size:18px}h2{font-size:14px;margin-top:18px}</style></head><body>
      ${html}</body></html>`);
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
      .meldung { background: color-mix(in srgb, var(--akzent) 12%, var(--flaeche)); padding: 6px 10px; border-radius: 8px; margin-top: 8px; font-size: 13px; position: sticky; top: 8px; z-index: 3; }
      .link { border: 0; background: none; color: var(--akzent); cursor: pointer; padding: 0; font: inherit; font-size: inherit; text-align: left; }
      .meldung-knopf { font-size: 13px; font-weight: 600; margin-left: 6px; text-decoration: underline; text-underline-offset: 2px; vertical-align: baseline; }
      .meldung-knopf ha-icon { --mdc-icon-size: 15px; vertical-align: -2px; margin-right: 2px; }
      /* Hinweise abhaken (ab 1.26.0) – wie „Zu tun“ im peBs Assistenten */
      .eingang { display: grid; gap: 8px; margin: 6px 0; } .e-dok { border: 1px solid var(--linie, var(--divider-color)); border-radius: 10px; padding: 8px 10px; }
      .e-kopf { display: flex; gap: 8px; align-items: center; justify-content: space-between; flex-wrap: wrap; } .e-kopf .link { font-weight: 600; text-decoration: underline; text-underline-offset: 2px; min-height: 32px; }
      .e-punkte { list-style: none; margin: 4px 0 0; padding: 0; display: grid; gap: 4px; } .e-punkte li { display: flex; gap: 6px; align-items: flex-start; overflow-wrap: anywhere; } .e-punkte li > span { min-width: 0; }
      .e-punkte ha-icon { flex: none; --mdc-icon-size: 16px; } .e-punkte .gut > ha-icon { color: ${STATUS_FARBE.gut}; } .e-punkte .fehlt > ha-icon { color: var(--error-color, #c62828); }
      .chip.fehlt { color: var(--error-color, #c62828); border-color: color-mix(in srgb, var(--error-color, #c62828) 50%, transparent); }
      .b-kopf > .haken { flex: none; border: 0; background: none; cursor: pointer; padding: 0; color: var(--ink2); line-height: 0; }
      .haken ha-icon { --mdc-icon-size: 22px; } .haken.an { color: ${STATUS_FARBE.gut}; } .haken.an.ohne-tun { color: var(--ink2); }
      .befund.erledigt:not(.ohne-tun) .b-kopf b { text-decoration: line-through; } .befund.ohne-tun .b-kopf b { font-style: italic; }
      .befund.zurueck { border-style: dashed; }
      .h-chips { display: flex; flex-wrap: wrap; align-items: center; gap: 4px; margin: 6px 0 2px; }
      .h-chips .chip { display: inline-flex; align-items: center; gap: 3px; } .h-chips .chip ha-icon { --mdc-icon-size: 13px; }
      .chip.gut { color: ${STATUS_FARBE.gut}; border-color: color-mix(in srgb, ${STATUS_FARBE.gut} 50%, transparent); }
      .chip.spaeter { color: var(--akzent); border-color: color-mix(in srgb, var(--akzent) 50%, transparent); }
      .chip.wieder { background: var(--akzent); color: var(--text-primary-color, #fff); border-color: var(--akzent); font-weight: 600; }
      .klein-link { font-size: 11px; text-decoration: underline; }
      .pebs-wissen { display: flex; gap: 6px; align-items: flex-start; margin: 6px 0; padding: 5px 8px; border-radius: 8px; font-size: 13px; line-height: 1.4; background: color-mix(in srgb, var(--info-color, #039be5) 10%, transparent); border: 1px solid color-mix(in srgb, var(--info-color, #039be5) 40%, transparent); }
      .pebs-wissen ha-icon { --mdc-icon-size: 18px; flex: none; color: var(--info-color, #039be5); }
      .st-wahl { border: 1px solid var(--rand); border-radius: 10px; background: transparent; color: var(--ink2); font: inherit; font-size: 11px; padding: 0 4px; height: 20px; cursor: pointer; }
      .st-wahl option, .st-wahl optgroup { color: initial; }
      .st-wahl.st-zu_pruefen { color: ${this._dunkel ? "#f5c542" : "#8a6100"}; border-color: color-mix(in srgb, #f2a600 60%, transparent); font-weight: 600; }
      .st-wahl.st-zu_klaeren { color: ${this._dunkel ? "#f2a66f" : "#a6501d"}; border-color: color-mix(in srgb, ${STATUS_FARBE.mittel} 60%, transparent); font-weight: 600; }
      .st-wahl.st-wartet, .st-wahl.st-spaeter { color: var(--akzent); border-color: color-mix(in srgb, var(--akzent) 60%, transparent); font-weight: 600; }
      .st-wahl.st-erledigt { color: ${STATUS_FARBE.gut}; }
      .st-wahl.st-hat_sich_erledigt, .st-wahl.st-abgelehnt, .st-wahl.st-ignoriert { color: var(--ink2); font-style: italic; }
      .spaeter-form { display: grid; gap: 6px; margin: 4px 0 8px; padding: 8px 10px; border: 1px solid color-mix(in srgb, var(--akzent) 45%, transparent); border-radius: 10px; }
      .spaeter-form > .klein ha-icon { --mdc-icon-size: 16px; margin-right: 4px; vertical-align: -3px; }
      .spaeter-form .knopf small { color: inherit; opacity: .85; font-weight: 400; margin-left: 2px; }
      .sf-zeile { display: flex; gap: 6px; align-items: center; flex-wrap: wrap; } .sf-zeile input { width: auto; min-width: 150px; }
      .aufklapp { border: 0; font: inherit; cursor: pointer; display: flex; align-items: center; }
      .aufklapp.bereich { width: 100%; box-sizing: border-box; margin: 12px 0 6px; padding: 6px 10px; border-radius: 8px; gap: 8px; background: color-mix(in srgb, var(--ink) ${this._dunkel ? 10 : 6}%, transparent); color: var(--ink2); font-size: 13px; font-weight: 600; text-align: left; }
      .aufklapp.bereich ha-icon { --mdc-icon-size: 16px; color: var(--ink2); flex: none; }
      .aufklapp .ek-text { min-width: 0; display: inline-flex; align-items: center; gap: 6px; }
      .aufklapp.fuss-knopf { width: 100%; box-sizing: border-box; justify-content: flex-end; gap: 2px; margin: 8px 0 14px; padding: 6px 10px; border-radius: 8px; background: color-mix(in srgb, var(--ink) ${this._dunkel ? 10 : 6}%, transparent); color: var(--ink2); font-size: 12px; font-weight: 600; }
      .aufklapp.fuss-knopf ha-icon { --mdc-icon-size: 18px; color: var(--ink2); flex: none; }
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
      .gruppe { background: color-mix(in srgb, var(--f) ${dunkel ? 16 : 11}%, var(--flaeche)); border: 1px solid color-mix(in srgb, var(--f) 40%, transparent); border-left: 6px solid var(--f); border-radius: 12px; padding: 10px 12px; margin: 22px 0; }
      .gruppe > h3 { display: flex; align-items: center; gap: 8px; font-size: 17px; margin: 0 0 8px; } .gruppe > h3 ha-icon { --mdc-icon-size: 22px; color: var(--f); flex: none; }
      .gruppe > .befund { background: var(--flaeche); margin: 8px 0 0; } .gruppe > .klein { margin-top: 8px; }
      .g-zahl { display: inline-flex; align-items: center; justify-content: center; box-sizing: border-box; min-width: 20px; height: 20px; padding: 0 6px; border-radius: 10px; font-size: 12px; font-weight: 600; line-height: 1; flex: none; background: var(--accent-color, #ff9800); color: var(--text-accent-color, #fff); }
      .g-summe { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; margin: 10px 0; font-size: 14px; } .g-gesamt { display: inline-flex; align-items: center; gap: 6px; font-weight: 600; } .g-plus { color: var(--ink2); }
      .g-chip { display: inline-flex; align-items: center; gap: 6px; font: inherit; font-size: 13px; cursor: pointer; color: var(--ink); background: color-mix(in srgb, var(--f) ${dunkel ? 16 : 11}%, var(--flaeche)); border: 1px solid color-mix(in srgb, var(--f) 40%, transparent); border-radius: 18px; padding: 5px 10px; }
      .g-chip ha-icon { --mdc-icon-size: 18px; color: var(--f); }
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
      .wechsel-oben { border: 2px solid var(--wf); border-radius: 12px; padding: 12px 14px; margin: 6px 0 12px; background: color-mix(in srgb, var(--wf) 9%, transparent); }
      .wechsel-oben .wo-gross { display: flex; align-items: center; gap: 8px; color: var(--wf); font-size: 22px; font-weight: 700; line-height: 1.25; }
      .wechsel-oben .wo-gross ha-icon { --mdc-icon-size: 26px; flex: none; }
      .wechsel-oben .wo-tipp { margin-top: 6px; font-size: 15px; line-height: 1.45; }
      .wechsel-oben .wo-noch { color: var(--ink2); font-size: 13px; }
      .wechsel-oben div.wo-noch { margin-top: 6px; }
      .chip.warn { color: ${STATUS_FARBE.mittel}; border-color: color-mix(in srgb, ${STATUS_FARBE.mittel} 50%, transparent); }
      .urteil { border-left: 4px solid var(--f); } .urteil p { margin: 4px 0 8px; font-size: 13px; line-height: 1.45; }
      .u-status { display: flex; align-items: center; gap: 6px; font-weight: 600; font-size: 15px; margin: 2px 0 4px; } .u-status ha-icon { --mdc-icon-size: 22px; color: var(--f); flex: none; }
      ul.gruende { list-style: none; padding: 0; margin: 4px 0 8px; display: grid; gap: 6px; } ul.gruende li { display: flex; gap: 8px; align-items: flex-start; font-size: 13px; line-height: 1.4; } ul.gruende ha-icon { --mdc-icon-size: 18px; color: var(--ink2); flex: none; margin-top: 1px; }
      .warnliste { margin: 4px 0; padding-left: 18px; font-size: 12px; color: var(--ink2); } .warnliste li { margin: 2px 0; }
      .wissen { border: 1px solid var(--rand); border-radius: 12px; padding: 8px 10px; margin: 6px 0; } .wissen p { margin: 4px 0; }
      .schritte { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px; } .schritt { border: 1px solid var(--rand); border-radius: 12px; padding: 8px 10px; } .schritt p { margin: 4px 0; }
      .fortschritt { display: flex; align-items: center; gap: 10px; margin: 4px 0 8px; font-size: 13px; } .balken { flex: 1; height: 10px; border-radius: 5px; background: var(--gitter); overflow: hidden; } .balken i { display: block; height: 100%; border-radius: 5px; }
      .liste-tab { margin: 6px 0; }
      .frist-zeile { display: flex; gap: 12px; padding: 8px 4px; border-bottom: 1px solid var(--rand); } .frist-zeile.vorbei { opacity: .55; }
      .frist-zeile.wichtig .f-datum { color: var(--akzent); font-weight: 600; } .frist-zeile ha-icon { --mdc-icon-size: 16px; color: var(--ink2); }
      .f-datum { min-width: 86px; font-variant-numeric: tabular-nums; } .f-datum small { display: block; }
      details.neu { margin: 10px 0; }
      @media print { .tabs, .knoepfe, details.neu, form, details.pebs-hilfe, #pl { display: none; } }
      details.pebs-hilfe { border: 1px dashed var(--divider-color); border-radius: 10px; padding: 6px 10px; margin: 8px 0; }
      details.pebs-hilfe > summary { cursor: pointer; list-style: none; display: flex; gap: 6px; align-items: center; color: var(--akzent); font-size: 13px; font-weight: 500; margin: 0; }
      details.pebs-hilfe > summary::-webkit-details-marker { display: none; }
      details.pebs-hilfe > summary ha-icon { --mdc-icon-size: 18px; flex: none; }
      .pebs-hilfe-text { font-size: 13px; line-height: 1.45; padding-top: 6px; color: var(--primary-text-color); }
      .pebs-hilfe-text ul { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 5px; }
      .pebs-hilfe-text p { margin: 6px 0 0; } .pebs-hilfe-text b { font-weight: 600; }
    `;
  }
}

// Eigene Karte für Erbe & Vorsorge (ab 1.11.0) – gleiche Daten, nur ihr Bereich, ohne Tabs
class PebsVorsorgeKarte extends PebsStromWasserKarte {
  static get KARTE() { return "vorsorge"; }
}

[
  ["pebs-strom-wasser-karte", PebsStromWasserKarte, "peBs Strom & Wasser", "Rund ums Haus: Strom, Heizung & PV, Wasser, Grundsteuer & Abgaben und Fristen"],
  ["pebs-vorsorge-karte", PebsVorsorgeKarte, "peBs Erbe & Vorsorge", "Vorsorge-Checkliste (Testament, Vollmachten, Verfügungen …), gesetzliche Erbfolge, Erbschaftsteuer-Rechner und Schritte im Erbfall"],
].forEach(([tag, klasse, name, beschreibung]) => {
  if (customElements.get(tag)) return;
  customElements.define(tag, klasse);
  window.customCards = window.customCards || [];
  window.customCards.push({ type: tag, name, description: beschreibung, preview: false });
});
