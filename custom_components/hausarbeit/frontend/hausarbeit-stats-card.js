/**
 * hausarbeit-stats-card
 * ---------------------
 * Lovelace-Custom-Card mit aggregierter Statistik für den Hausarbeit-Tracker.
 *
 * No-Build-LitElement: verwendet HA-eigenes Lit (kein CDN/Import). Reines ES2020.
 *
 * Zeigt umschaltbar (7/30/90 Tage):
 *  - Ranking der Personen (Balken mit share_percent, Anzahl, Punkte)
 *  - Aufschlüsselung pro Aufgabe (Tabelle Aufgabe x Person)
 *  - Personen-Summen (today/7/30/90/Monat/gesamt)
 */

// Home Assistant no longer exposes html/css on hui-view.prototype, and this
// module can load before the core Lit elements are defined. Defer the whole card
// definition until an element that DOES expose Lit (ha-panel-lovelace /
// hui-masonry-view / ha-card) is available, then read html/css from it.
async function _haInit() {
  let LitElement;
  for (let _i = 0; !LitElement; _i++) {
    for (const n of ["ha-panel-lovelace", "hui-masonry-view", "ha-card"]) {
      const el = customElements.get(n);
      const proto = el && Object.getPrototypeOf(el);
      if (proto && proto.prototype && typeof proto.prototype.html === "function") { LitElement = proto; break; }
    }
    if (!LitElement) await new Promise((r) => setTimeout(r, _i < 600 ? 50 : 1000));
  }
  if (customElements.get("hausarbeit-stats-card")) return;
  const html = LitElement.prototype.html;
  const css = LitElement.prototype.css;

const WS_STATS = "hausarbeit/stats";
const WS_SUBSCRIBE = "hausarbeit/subscribe";

const RANGE_OPTIONS = [7, 30, 90];

// --- Übersetzungen (kein Build/Import → Tabelle inline pro Karte) ---------- //
const STRINGS = {
  de: {
    title_default: "Hausarbeit-Statistik",
    range_group: "Zeitraum wählen",
    days_btn: (d) => `${d} Tage`,
    view_group: "Ansicht wählen",
    ranking: "Ranking",
    tasks: "Aufgaben",
    load_error: "Statistik konnte nicht geladen werden. Neuer Versuch läuft von selbst.",
    loading: "Lade …",
    no_data: "Keine Daten.",
    no_entries: "Keine Einträge im Zeitraum.",
    ranking_block: (n) => `Ranking (${n} Tage)`,
    rank_aria: (name, count, pct) =>
      `${name}: ${count} Erledigungen, ${pct} Prozent Anteil`,
    points: (n) => `${n} P`,
    no_task_data: "Keine Aufgaben-Daten im Zeitraum.",
    per_task_block: (n) => `Pro Aufgabe (${n} Tage)`,
    th_task: "Aufgabe",
    per_person_block: "Personen-Summen",
    th_person: "Person",
    th_today: "Heute",
    th_d7: "7T",
    th_d30: "30T",
    th_d90: "90T",
    th_month: "Monat",
    th_total: "Gesamt",
    th_points: "Punkte",
    ed_title: "Titel",
    ed_default_range: "Standard-Zeitraum (Tage)",
    ed_default_view: "Standard-Ansicht",
  },
  en: {
    title_default: "Chore statistics",
    range_group: "Select period",
    days_btn: (d) => `${d} days`,
    view_group: "Select view",
    ranking: "Ranking",
    tasks: "Chores",
    load_error: "Could not load statistics. Retrying automatically.",
    loading: "Loading …",
    no_data: "No data.",
    no_entries: "No entries in this period.",
    ranking_block: (n) => `Ranking (${n} days)`,
    rank_aria: (name, count, pct) =>
      `${name}: ${count} completions, ${pct} percent share`,
    points: (n) => `${n} pt`,
    no_task_data: "No chore data in this period.",
    per_task_block: (n) => `Per chore (${n} days)`,
    th_task: "Chore",
    per_person_block: "Per-person totals",
    th_person: "Person",
    th_today: "Today",
    th_d7: "7d",
    th_d30: "30d",
    th_d90: "90d",
    th_month: "Month",
    th_total: "Total",
    th_points: "Points",
    ed_title: "Title",
    ed_default_range: "Default period (days)",
    ed_default_view: "Default view",
  },
  es: {
    title_default: "Estadísticas de tareas",
    range_group: "Elegir periodo",
    days_btn: (d) => `${d} días`,
    view_group: "Elegir vista",
    ranking: "Clasificación",
    tasks: "Tareas",
    load_error: "No se pudieron cargar las estadísticas. Se reintentará automáticamente.",
    loading: "Cargando …",
    no_data: "Sin datos.",
    no_entries: "Sin registros en este periodo.",
    ranking_block: (n) => `Clasificación (${n} días)`,
    rank_aria: (name, count, pct) =>
      `${name}: ${count} tareas realizadas, ${pct} por ciento de participación`,
    points: (n) => `${n} pt`,
    no_task_data: "Sin datos de tareas en este periodo.",
    per_task_block: (n) => `Por tarea (${n} días)`,
    th_task: "Tarea",
    per_person_block: "Totales por persona",
    th_person: "Persona",
    th_today: "Hoy",
    th_d7: "7d",
    th_d30: "30d",
    th_d90: "90d",
    th_month: "Mes",
    th_total: "Total",
    th_points: "Puntos",
    ed_title: "Título",
    ed_default_range: "Periodo predeterminado (días)",
    ed_default_view: "Vista predeterminada",
  },
};

// Sprache aus HA ableiten (Fallback en → de) und Key nachschlagen.
function translate(hass, key, args) {
  const lang = (
    (hass && ((hass.locale && hass.locale.language) || hass.language)) ||
    "de"
  ).split("-")[0];
  const table = STRINGS[lang] || STRINGS.en || STRINGS.de;
  let v = table[key];
  if (v === undefined)
    v = STRINGS.en[key] !== undefined ? STRINGS.en[key] : STRINGS.de[key];
  return typeof v === "function" ? v(...args) : v;
}

// --- Datenabgleich (in allen drei Karten wortgleich halten, siehe Tests) ---- //
// Lädt beim Einhängen, bei jeder Datenänderung und nach einer neuen Verbindung.
// Ist Home Assistant noch nicht bereit (z. B. nach einem Neustart), wird von selbst
// erneut versucht. Karten liefern _fetch() -> Rohdaten und _apply(rohdaten).
const RETRY_MS = [2000, 5000, 10000, 30000];
const liveData = (Base) =>
  class extends Base {
    static get properties() {
      return { _error: { state: true }, _loading: { state: true } };
    }

    constructor() {
      super();
      this._error = null;
      this._loading = true;
      this._loaded = false;
      this._live = null;
      this._loadSeq = 0;
    }

    connectedCallback() {
      super.connectedCallback();
      this._startLive();
    }

    disconnectedCallback() {
      super.disconnectedCallback();
      this._stopLive();
    }

    _startLive() {
      const conn = this._hass && this._hass.connection;
      if (!conn || !this.isConnected) return;
      if (this._live && this._live.conn === conn) return;
      this._stopLive();
      const live = { conn, unsub: null, tries: 0, run: 0 };
      // Nach einer Unterbrechung ist das alte Abo hinfällig: neu abonnieren und laden.
      live.onReady = () => {
        live.unsub = null;
        live.tries = 0;
        this._sync(live);
      };
      if (conn.addEventListener) conn.addEventListener("ready", live.onReady);
      this._live = live;
      this._sync(live);
    }

    _stopLive() {
      const live = this._live;
      if (!live) return;
      this._live = null;
      clearTimeout(live.retry);
      clearTimeout(live.reload);
      if (live.conn.removeEventListener)
        live.conn.removeEventListener("ready", live.onReady);
      this._dropSub(live.unsub);
    }

    _dropSub(unsub) {
      if (!unsub) return;
      try {
        Promise.resolve(unsub()).catch(() => {});
      } catch (e) {
        /* Verbindung schon weg */
      }
    }

    async _sync(live = this._live) {
      if (!live || this._live !== live) return;
      clearTimeout(live.retry);
      const run = ++live.run;
      const ok = await Promise.all([this._attach(live, run), this._loadData()]);
      if (this._live !== live || live.run !== run) return;
      if (ok[0] && ok[1]) {
        live.tries = 0;
        return;
      }
      const wait = RETRY_MS[Math.min(live.tries++, RETRY_MS.length - 1)];
      live.retry = setTimeout(() => this._sync(live), wait);
    }

    async _attach(live, run) {
      if (live.unsub) return true;
      try {
        const unsub = await live.conn.subscribeMessage(
          () => this._scheduleReload(),
          { type: WS_SUBSCRIBE },
          { resubscribe: false }
        );
        if (this._live !== live || live.run !== run || live.unsub) {
          this._dropSub(unsub);
          return true;
        }
        live.unsub = unsub;
        return true;
      } catch (err) {
        return false;
      }
    }

    // Mehrere Änderungen kurz sammeln, dann einmal neu laden.
    _scheduleReload() {
      const live = this._live;
      if (!live || live.reload) return;
      live.reload = setTimeout(() => {
        live.reload = null;
        this._sync(live);
      }, 400);
    }

    async _loadData() {
      if (!this._hass) return true;
      const seq = ++this._loadSeq;
      this._loading = true;
      try {
        const data = await this._fetch(this._hass.connection);
        if (seq !== this._loadSeq) return true; // von neuerer Anfrage überholt
        this._apply(data);
        this._error = null;
        this._loaded = true;
        return true;
      } catch (err) {
        if (seq !== this._loadSeq) return true;
        this._error = this._t("load_error");
        return false;
      } finally {
        if (seq === this._loadSeq) this._loading = false;
      }
    }
  };
// --- Ende Datenabgleich ---------------------------------------------------- //

class HausarbeitStatsCard extends liveData(LitElement) {
  static get properties() {
    return {
      hass: { attribute: false },
      _config: { state: true },
      _stats: { state: true },
      _days: { state: true },
      _view: { state: true },
    };
  }

  constructor() {
    super();
    this._stats = null;
    this._days = 90;
    this._view = "ranking";
  }

  setConfig(config) {
    this._config = { ...config };
    const before = this._days;
    this._days = Number(config.days) > 0 ? Number(config.days) : 90;
    // Default-Zeitraum auf die nächstliegende erlaubte Stufe bringen.
    if (!RANGE_OPTIONS.includes(this._days)) {
      this._days = RANGE_OPTIONS.reduce((a, b) =>
        Math.abs(b - this._days) < Math.abs(a - this._days) ? b : a
      );
    }
    if (config.default_view === "tasks" || config.default_view === "ranking") {
      this._view = config.default_view;
    }
    if (this._loaded && this._days !== before) this._sync();
  }

  static getStubConfig() {
    return { days: 90, default_view: "ranking" };
  }

  static getConfigElement() {
    return document.createElement("hausarbeit-stats-card-editor");
  }

  getCardSize() {
    return 6;
  }

  getGridOptions() {
    return { columns: 12, min_columns: 6 };
  }

  set hass(hass) {
    this._hass = hass;
    this._startLive();
  }

  get hass() {
    return this._hass;
  }

  _t(key, ...args) {
    return translate(this._hass, key, args);
  }

  _fetch(conn) {
    return conn.sendMessagePromise({ type: WS_STATS, days: this._days });
  }

  _apply(stats) {
    this._stats = stats || null;
  }

  _setDays(d) {
    if (this._days === d) return;
    this._days = d;
    this._sync();
  }

  _setView(v) {
    this._view = v;
  }

  render() {
    if (!this._config) return html``;
    const title = this._config.title || this._t("title_default");
    return html`
      <ha-card .header=${title}>
        <div class="content">
          <div class="controls">
            <div
              class="segmented"
              role="group"
              aria-label=${this._t("range_group")}
            >
              ${RANGE_OPTIONS.map(
                (d) => html`
                  <button
                    class=${this._days === d ? "active" : ""}
                    @click=${() => this._setDays(d)}
                    aria-pressed=${this._days === d ? "true" : "false"}
                  >
                    ${this._t("days_btn", d)}
                  </button>
                `
              )}
            </div>
            <div
              class="segmented"
              role="group"
              aria-label=${this._t("view_group")}
            >
              <button
                class=${this._view === "ranking" ? "active" : ""}
                @click=${() => this._setView("ranking")}
                aria-pressed=${this._view === "ranking" ? "true" : "false"}
              >
                ${this._t("ranking")}
              </button>
              <button
                class=${this._view === "tasks" ? "active" : ""}
                @click=${() => this._setView("tasks")}
                aria-pressed=${this._view === "tasks" ? "true" : "false"}
              >
                ${this._t("tasks")}
              </button>
            </div>
          </div>

          ${this._error
            ? html`<div class="error" role="alert">${this._error}</div>`
            : ""}
          ${this._loaded
            ? this._renderStats()
            : this._error
            ? ""
            : html`<div class="hint">${this._t("loading")}</div>`}
        </div>
      </ha-card>
    `;
  }

  _renderStats() {
    const s = this._stats;
    if (!s) return html`<div class="hint">${this._t("no_data")}</div>`;
    return html`
      ${this._view === "ranking" ? this._renderRanking(s) : this._renderTasks(s)}
      ${this._renderPerPerson(s)}
    `;
  }

  _renderRanking(s) {
    const ranking = (s.ranking || [])
      .slice()
      .sort((a, b) => (b.count || 0) - (a.count || 0));
    if (!ranking.length) {
      return html`<div class="hint">${this._t("no_entries")}</div>`;
    }
    return html`
      <div class="block-label">
        ${this._t("ranking_block", s.days ?? this._days)}
      </div>
      <div class="ranking">
        ${ranking.map((r) => {
          const pct = Math.max(0, Math.min(100, Number(r.share_percent) || 0));
          return html`
            <div class="rank-row">
              <div class="rank-head">
                <span class="rank-name">${r.person_name}</span>
                <span class="rank-vals">
                  ${r.count}×
                  <span class="muted"
                    >· ${this._t("points", r.points)} · ${Math.round(pct)}%</span
                  >
                </span>
              </div>
              <div
                class="bar-track"
                role="img"
                aria-label=${this._t(
                  "rank_aria",
                  r.person_name,
                  r.count,
                  Math.round(pct)
                )}
              >
                <div class="bar-fill" style="width:${pct}%"></div>
              </div>
            </div>
          `;
        })}
      </div>
    `;
  }

  _renderTasks(s) {
    const perTask = s.per_task || [];
    if (!perTask.length) {
      return html`<div class="hint">${this._t("no_task_data")}</div>`;
    }
    // Personen-Spalten aus den per_person-Listen zusammenführen (stabile Reihenfolge).
    const personMap = new Map();
    perTask.forEach((t) =>
      (t.per_person || []).forEach((pp) => {
        if (!personMap.has(pp.person_id))
          personMap.set(pp.person_id, pp.person_name);
      })
    );
    const persons = Array.from(personMap.entries()); // [id, name]

    return html`
      <div class="block-label">
        ${this._t("per_task_block", s.days ?? this._days)}
      </div>
      <div class="table-scroll">
        <table class="grid">
          <thead>
            <tr>
              <th scope="col">${this._t("th_task")}</th>
              ${persons.map(([, name]) => html`<th scope="col">${name}</th>`)}
              <th scope="col">Σ</th>
            </tr>
          </thead>
          <tbody>
            ${perTask.map((t) => {
              const byId = new Map(
                (t.per_person || []).map((pp) => [pp.person_id, pp.count])
              );
              return html`
                <tr>
                  <th scope="row">${t.task_name}</th>
                  ${persons.map(
                    ([id]) => html`<td>${byId.get(id) || 0}</td>`
                  )}
                  <td class="sum">${t.count}</td>
                </tr>
              `;
            })}
          </tbody>
        </table>
      </div>
    `;
  }

  _renderPerPerson(s) {
    const pp = s.per_person || [];
    if (!pp.length) return "";
    return html`
      <div class="block-label">${this._t("per_person_block")}</div>
      <div class="table-scroll">
        <table class="grid compact">
          <thead>
            <tr>
              <th scope="col">${this._t("th_person")}</th>
              <th scope="col">${this._t("th_today")}</th>
              <th scope="col">${this._t("th_d7")}</th>
              <th scope="col">${this._t("th_d30")}</th>
              <th scope="col">${this._t("th_d90")}</th>
              <th scope="col">${this._t("th_month")}</th>
              <th scope="col">${this._t("th_total")}</th>
              <th scope="col">${this._t("th_points")}</th>
            </tr>
          </thead>
          <tbody>
            ${pp.map(
              (p) => html`
                <tr>
                  <th scope="row">${p.person_name}</th>
                  <td>${p.today ?? 0}</td>
                  <td>${p.d7 ?? 0}</td>
                  <td>${p.d30 ?? 0}</td>
                  <td>${p.d90 ?? 0}</td>
                  <td>${p.current_month ?? 0}</td>
                  <td>${p.total ?? 0}</td>
                  <td>${p.points_total ?? 0}</td>
                </tr>
              `
            )}
          </tbody>
        </table>
      </div>
    `;
  }

  static get styles() {
    return css`
      ha-card {
        border-radius: var(--ha-card-border-radius, 12px);
      }
      .content {
        padding: 0 16px 16px 16px;
      }
      .controls {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
        margin-bottom: 12px;
      }
      .segmented {
        display: inline-flex;
        border: 1px solid var(--divider-color);
        border-radius: 20px;
        overflow: hidden;
      }
      .segmented button {
        border: none;
        background: var(--card-background-color);
        color: var(--primary-text-color);
        padding: 6px 14px;
        cursor: pointer;
        font-size: 0.9em;
      }
      .segmented button + button {
        border-left: 1px solid var(--divider-color);
      }
      .segmented button.active {
        background: var(--primary-color);
        color: var(--text-primary-color, var(--card-background-color));
      }
      .segmented button:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: -2px;
      }
      .block-label {
        color: var(--secondary-text-color);
        font-size: 0.85em;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        margin: 16px 0 8px 0;
      }
      .ranking {
        display: flex;
        flex-direction: column;
        gap: 10px;
      }
      .rank-head {
        display: flex;
        justify-content: space-between;
        align-items: baseline;
        margin-bottom: 4px;
        font-size: 0.95em;
      }
      .rank-name {
        font-weight: 600;
        color: var(--primary-text-color);
      }
      .rank-vals {
        color: var(--primary-text-color);
      }
      .muted {
        color: var(--secondary-text-color);
        font-size: 0.9em;
      }
      .bar-track {
        width: 100%;
        height: 12px;
        border-radius: 6px;
        background: var(--divider-color);
        overflow: hidden;
      }
      .bar-fill {
        height: 100%;
        background: var(--primary-color);
        border-radius: 6px;
        transition: width 0.3s ease;
      }
      .table-scroll {
        overflow-x: auto;
      }
      table.grid {
        width: 100%;
        border-collapse: collapse;
        font-size: 0.9em;
      }
      table.grid th,
      table.grid td {
        padding: 6px 10px;
        text-align: center;
        border-bottom: 1px solid var(--divider-color);
        color: var(--primary-text-color);
        white-space: nowrap;
      }
      table.grid thead th {
        color: var(--secondary-text-color);
        font-weight: 600;
      }
      table.grid th:first-child,
      table.grid th[scope="row"] {
        text-align: left;
        font-weight: 600;
      }
      table.grid td.sum {
        font-weight: 700;
      }
      table.compact th,
      table.compact td {
        padding: 5px 8px;
      }
      table.grid th:first-child {
        padding-left: 0;
      }
      /* Auf dem Handy passen alle Spalten ohne Querscrollen. */
      @media (max-width: 500px) {
        table.compact {
          font-size: 0.8em;
        }
        table.compact th,
        table.compact td {
          padding: 5px 3px;
        }
        table.compact th[scope="row"] {
          white-space: normal;
          overflow-wrap: anywhere;
        }
      }
      .hint {
        padding: 12px 0;
        color: var(--secondary-text-color);
      }
      .error {
        padding: 8px 10px;
        border-radius: 8px;
        color: var(--error-color);
        border: 1px solid var(--error-color);
      }
    `;
  }
}

customElements.define("hausarbeit-stats-card", HausarbeitStatsCard);

// --------------------------------------------------------------------------- //
// Config-Editor
// --------------------------------------------------------------------------- //
class HausarbeitStatsCardEditor extends LitElement {
  static get properties() {
    return { hass: { attribute: false }, _config: { state: true } };
  }

  setConfig(config) {
    this._config = { ...config };
  }

  _t(key, ...args) {
    return translate(this.hass, key, args);
  }

  _emit(cfg) {
    this._config = cfg;
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config: cfg },
        bubbles: true,
        composed: true,
      })
    );
  }

  _valueChanged(ev) {
    if (!this._config) return;
    const target = ev.target;
    const key = target.getAttribute("data-key");
    let value = target.value;
    if (key === "days") value = value === "" ? undefined : Number(value);
    const cfg = { ...this._config };
    if (value === "" || value === undefined) delete cfg[key];
    else cfg[key] = value;
    this._emit(cfg);
  }

  render() {
    if (!this._config) return html``;
    return html`
      <div class="form">
        <label>
          ${this._t("ed_title")}
          <input
            type="text"
            data-key="title"
            .value=${this._config.title || ""}
            @input=${this._valueChanged}
          />
        </label>
        <label>
          ${this._t("ed_default_range")}
          <select
            data-key="days"
            .value=${this._config.days != null ? String(this._config.days) : "90"}
            @change=${this._valueChanged}
          >
            <option value="7">7</option>
            <option value="30">30</option>
            <option value="90">90</option>
          </select>
        </label>
        <label>
          ${this._t("ed_default_view")}
          <select
            data-key="default_view"
            .value=${this._config.default_view || "ranking"}
            @change=${this._valueChanged}
          >
            <option value="ranking">${this._t("ranking")}</option>
            <option value="tasks">${this._t("tasks")}</option>
          </select>
        </label>
      </div>
    `;
  }

  static get styles() {
    return css`
      .form {
        display: flex;
        flex-direction: column;
        gap: 12px;
        padding: 8px 0;
      }
      label {
        display: flex;
        flex-direction: column;
        gap: 4px;
        color: var(--primary-text-color);
      }
      input,
      select {
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--divider-color);
        background: var(--card-background-color);
        color: var(--primary-text-color);
      }
    `;
  }
}

customElements.define("hausarbeit-stats-card-editor", HausarbeitStatsCardEditor);

window.customCards = window.customCards || [];
(() => {
  // Picker-Text folgt der Browser-/HA-Sprache (statisch beim Laden; Fallback en -> de).
  const P = {
    de: { name: "Hausarbeit: Statistik", description: "Ranking, Aufgaben-Aufschlüsselung und Personen-Summen der Hausarbeit." },
    en: { name: "Hausarbeit: Statistics", description: "Ranking, per-chore breakdown and per-person totals." },
    es: { name: "Hausarbeit: Estadísticas", description: "Clasificación, desglose por tarea y totales por persona." },
  };
  const lang = ((typeof navigator !== "undefined" && navigator.language) || "en").split("-")[0];
  const t = P[lang] || P.en;
  window.customCards.push({
    type: "hausarbeit-stats-card",
    name: t.name,
    description: t.description,
    preview: true,
    documentationURL: "https://github.com/Jo-Highness/hausarbeit",
  });
})();

}
_haInit();
