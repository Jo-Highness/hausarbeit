/**
 * hausarbeit-claim-card
 * ---------------------
 * Lovelace-Custom-Card "Erledigt melden" für den Hausarbeit-Tracker.
 *
 * No-Build-LitElement: verwendet das von Home Assistant selbst geladene Lit
 * (kein CDN, kein Import, keine Build-Pipeline). Reines ES2020.
 *
 * UX: Person wählen (Chip mit Icon/Farbe), dann Aufgabe antippen -> loggt eine
 * Ausführung via WebSocket. Ist nur eine Person konfiguriert/gewählt, genügt der
 * Aufgaben-Klick. Sofortiges Feedback + Undo (löscht zuletzt geloggte execution_id).
 */

// --- HA-eigenes Lit wiederverwenden (Pflicht-Pattern) --------------------- //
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
  if (customElements.get("hausarbeit-claim-card")) return;
  const html = LitElement.prototype.html;
  const css = LitElement.prototype.css;

// --- WebSocket-Befehle (müssen exakt const.py entsprechen) ---------------- //
const WS_PERSONS = "hausarbeit/persons";
const WS_TASKS = "hausarbeit/tasks";
const WS_LOG_EXECUTION = "hausarbeit/log_execution";
const WS_DELETE_EXECUTION = "hausarbeit/delete_execution";
const WS_LOG = "hausarbeit/log";
const WS_SUBSCRIBE = "hausarbeit/subscribe";

// Kachel nach dem Eintragen so lange bestätigen und gegen Doppeltippen sperren.
const CONFIRM_MS = 1500;
const LOG_ROWS = 8;

// --- Übersetzungen (kein Build/Import → Tabelle inline pro Karte) ---------- //
const STRINGS = {
  de: {
    title_default: "Erledigt melden",
    load_error: "Daten konnten nicht geladen werden. Neuer Versuch läuft von selbst.",
    select_person_first: "Bitte zuerst eine Person wählen.",
    logged: (task, pName) =>
      `${task}${pName ? " für " + pName : ""} eingetragen.`,
    undone: "Eintrag rückgängig gemacht.",
    undo_failed: "Rückgängig fehlgeschlagen.",
    log_failed: "Eintragen fehlgeschlagen.",
    loading: "Lade …",
    no_persons:
      "Keine Personen vorhanden. Bitte in den Hausarbeit-Einstellungen anlegen.",
    no_tasks:
      "Keine aktiven Aufgaben vorhanden. Bitte in den Hausarbeit-Einstellungen anlegen.",
    person: "Person",
    select_person: "Person wählen",
    task_heading: (name) => (name ? `Aufgabe für ${name}` : "Aufgabe"),
    log_task_group: "Aufgabe eintragen",
    note_placeholder: "Notiz (optional)",
    note_label: "Notiz",
    backdate_summary: "Nachtragen (Zeitpunkt setzen)",
    exec_time_label: "Zeitpunkt der Ausführung",
    use_now: "Jetzt verwenden",
    reset_time: "Zeitpunkt zurücksetzen",
    person_named: (name) => "Person " + name,
    log_task_named: (name) => "Aufgabe eintragen: " + name,
    select_person_first_short: "Bitte zuerst Person wählen",
    points: (n) => `${n} P`,
    undo_last: "Letzten Eintrag rückgängig machen",
    undo: "Rückgängig",
    future_time: "Zeitpunkt liegt in der Zukunft.",
    never_done: "noch nie erledigt",
    recent: "Letzte Einträge",
    no_recent: "Noch keine Einträge.",
    delete: "Löschen",
    delete_confirm: "Wirklich löschen?",
    delete_named: (what) => `Eintrag löschen: ${what}`,
    deleted: "Eintrag gelöscht.",
    delete_failed: "Löschen fehlgeschlagen.",
    ed_show_last_done: "Zuletzt erledigt anzeigen",
    ed_title: "Titel",
    ed_columns: "Spalten",
    ed_show_note: "Notizfeld anzeigen",
    ed_filter_hint: () =>
      html`Filter <code>persons</code>/<code>tasks</code> (Listen von IDs) bei
      Bedarf direkt im YAML setzen.`,
  },
  en: {
    title_default: "Log a chore",
    load_error: "Could not load data. Retrying automatically.",
    select_person_first: "Please select a person first.",
    logged: (task, pName) => `${task}${pName ? " for " + pName : ""} logged.`,
    undone: "Entry undone.",
    undo_failed: "Undo failed.",
    log_failed: "Could not log the entry.",
    loading: "Loading …",
    no_persons: "No people yet. Please add them in the Hausarbeit settings.",
    no_tasks:
      "No active chores yet. Please add them in the Hausarbeit settings.",
    person: "Person",
    select_person: "Select person",
    task_heading: (name) => (name ? `Chore for ${name}` : "Chore"),
    log_task_group: "Log a chore",
    note_placeholder: "Note (optional)",
    note_label: "Note",
    backdate_summary: "Add later (set time)",
    exec_time_label: "Time of completion",
    use_now: "Use now",
    reset_time: "Reset time",
    person_named: (name) => "Person " + name,
    log_task_named: (name) => "Log chore: " + name,
    select_person_first_short: "Please select a person first",
    points: (n) => `${n} pt`,
    undo_last: "Undo last entry",
    undo: "Undo",
    future_time: "The time is in the future.",
    never_done: "never done",
    recent: "Recent entries",
    no_recent: "No entries yet.",
    delete: "Delete",
    delete_confirm: "Really delete?",
    delete_named: (what) => `Delete entry: ${what}`,
    deleted: "Entry deleted.",
    delete_failed: "Could not delete the entry.",
    ed_show_last_done: "Show when last done",
    ed_title: "Title",
    ed_columns: "Columns",
    ed_show_note: "Show note field",
    ed_filter_hint: () =>
      html`Set the <code>persons</code>/<code>tasks</code> filters (lists of IDs)
      directly in YAML if needed.`,
  },
  es: {
    title_default: "Registrar tarea",
    load_error: "No se pudieron cargar los datos. Se reintentará automáticamente.",
    select_person_first: "Selecciona primero una persona.",
    logged: (task, pName) =>
      `${task}${pName ? " para " + pName : ""} registrada.`,
    undone: "Entrada deshecha.",
    undo_failed: "No se pudo deshacer.",
    log_failed: "No se pudo registrar la entrada.",
    loading: "Cargando …",
    no_persons: "Aún no hay personas. Añádelas en los ajustes de Hausarbeit.",
    no_tasks:
      "Aún no hay tareas activas. Añádelas en los ajustes de Hausarbeit.",
    person: "Persona",
    select_person: "Elegir persona",
    task_heading: (name) => (name ? `Tarea para ${name}` : "Tarea"),
    log_task_group: "Registrar tarea",
    note_placeholder: "Nota (opcional)",
    note_label: "Nota",
    backdate_summary: "Registrar después (fijar hora)",
    exec_time_label: "Hora de realización",
    use_now: "Usar ahora",
    reset_time: "Restablecer hora",
    person_named: (name) => "Persona " + name,
    log_task_named: (name) => "Registrar tarea: " + name,
    select_person_first_short: "Selecciona primero una persona",
    points: (n) => `${n} pt`,
    undo_last: "Deshacer última entrada",
    undo: "Deshacer",
    future_time: "La hora está en el futuro.",
    never_done: "nunca hecha",
    recent: "Últimas entradas",
    no_recent: "Aún no hay entradas.",
    delete: "Eliminar",
    delete_confirm: "¿Eliminar?",
    delete_named: (what) => `Eliminar entrada: ${what}`,
    deleted: "Entrada eliminada.",
    delete_failed: "No se pudo eliminar la entrada.",
    ed_show_last_done: "Mostrar última vez",
    ed_title: "Título",
    ed_columns: "Columnas",
    ed_show_note: "Mostrar campo de nota",
    ed_filter_hint: () =>
      html`Configura los filtros <code>persons</code>/<code>tasks</code> (listas
      de IDs) directamente en el YAML si es necesario.`,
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

function langOf(hass) {
  return (
    (hass && ((hass.locale && hass.locale.language) || hass.language)) ||
    "de"
  ).split("-")[0];
}

// "vor 2 Tagen", "gestern", "vor 3 Stunden" in der Sprache der angemeldeten Person.
function relativeTime(lang, iso) {
  const then = new Date(iso);
  if (isNaN(then.getTime())) return "";
  const rtf = new Intl.RelativeTimeFormat(lang, { numeric: "auto" });
  const now = new Date();
  const minutes = Math.round((then - now) / 60000);
  if (Math.abs(minutes) < 60) return rtf.format(minutes, "minute");
  const midnight = (d) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  const days = Math.round((midnight(then) - midnight(now)) / 86400000);
  if (days === 0) return rtf.format(Math.round(minutes / 60), "hour");
  if (Math.abs(days) < 14) return rtf.format(days, "day");
  if (Math.abs(days) < 60) return rtf.format(Math.round(days / 7), "week");
  return rtf.format(Math.round(days / 30), "month");
}

// Wert für <input type="datetime-local"> in Ortszeit.
function localInputValue(date) {
  const p = (n) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}T${p(date.getHours())}:${p(date.getMinutes())}`;
}

class HausarbeitClaimCard extends liveData(LitElement) {
  static get properties() {
    return {
      hass: { attribute: false },
      _config: { state: true },
      _persons: { state: true },
      _tasks: { state: true },
      _selectedPerson: { state: true },
      _note: { state: true },
      _customTs: { state: true },
      _feedback: { state: true }, // {text, executionId} | null
      _busyTask: { state: true }, // Aufgabe, die gerade eingetragen wird
      _doneTask: { state: true }, // gerade eingetragene Aufgabe (Bestätigung)
      _log: { state: true },
      _confirmId: { state: true }, // Löschen erst nach zweitem Antippen
      _logOpen: { state: true },
    };
  }

  constructor() {
    super();
    this._persons = [];
    this._tasks = [];
    this._selectedPerson = null;
    this._note = "";
    this._customTs = "";
    this._feedback = null;
    this._busyTask = null;
    this._doneTask = null;
    this._log = null;
    this._logOpen = false;
    this._preselected = false;
    this._raw = null;
  }

  // --- Lovelace-Pflichtmethoden ------------------------------------------- //
  setConfig(config) {
    this._config = { ...config };
    // Geänderte Filter sofort anwenden (Vorschau im Karteneditor).
    if (this._raw) this._apply(this._raw);
  }

  static getStubConfig() {
    return { show_note: false, columns: 3 };
  }

  static getConfigElement() {
    return document.createElement("hausarbeit-claim-card-editor");
  }

  getCardSize() {
    return 4;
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

  // --- Daten --------------------------------------------------------------- //
  async _fetch(conn) {
    const [pRes, tRes] = await Promise.all([
      conn.sendMessagePromise({ type: WS_PERSONS }),
      conn.sendMessagePromise({ type: WS_TASKS }),
      this._loadLog(conn),
    ]);
    return {
      persons: (pRes && pRes.persons) || [],
      tasks: (tRes && tRes.tasks) || [],
    };
  }

  _apply(raw) {
    this._raw = raw;
    const pick = (items, ids) =>
      Array.isArray(ids) && ids.length
        ? items.filter((i) => ids.includes(i.id))
        : items;
    const persons = pick(raw.persons, this._config.persons);
    this._persons = persons;
    this._tasks = pick(raw.tasks, this._config.tasks).filter(
      (t) => t.active !== false
    );

    if (persons.length === 1) {
      this._selectedPerson = persons[0].id;
    } else if (!persons.some((p) => p.id === this._selectedPerson)) {
      this._selectedPerson = null;
    }
    // Einmalig die angemeldete Person vorwählen (Verknüpfung mit person.*).
    if (!this._preselected && persons.length) {
      this._preselected = true;
      if (!this._selectedPerson) {
        const me = persons.find((p) => this._isMe(p));
        if (me) this._selectedPerson = me.id;
      }
    }
  }

  _isMe(person) {
    const hass = this._hass;
    const st = person.ha_person_entity && hass.states[person.ha_person_entity];
    return !!(st && hass.user && st.attributes.user_id === hass.user.id);
  }

  // Die letzten Einträge nur laden, wenn der Abschnitt aufgeklappt ist.
  async _loadLog(conn = this._hass.connection) {
    if (!this._logOpen) return;
    try {
      const res = await conn.sendMessagePromise({ type: WS_LOG, limit: LOG_ROWS });
      this._log = (res && res.executions) || [];
    } catch (err) {
      this._error = this._t("load_error");
    }
  }

  // --- Aktionen ----------------------------------------------------------- //
  _selectPerson(id) {
    this._selectedPerson = this._selectedPerson === id ? null : id;
  }

  async _claim(task) {
    // Doppeltippen darf nicht doppelt zählen.
    if (!this._hass || this._busyTask || this._doneTask === task.id) return;
    const personId = this._selectedPerson;
    if (!personId) {
      this._error = this._t("select_person_first");
      return;
    }
    this._error = null;
    const params = {
      type: WS_LOG_EXECUTION,
      person_id: personId,
      task_id: task.id,
    };
    if (this._config.show_note && this._note.trim()) {
      params.note = this._note.trim();
    }
    if (this._customTs) {
      // datetime-local liefert lokale Zeit ohne Zonensuffix; als ISO senden.
      const d = new Date(this._customTs);
      if (!isNaN(d.getTime())) {
        if (d > new Date()) {
          this._error = this._t("future_time");
          return;
        }
        params.ts = d.toISOString();
      }
    }
    this._busyTask = task.id;
    try {
      const res = await this._hass.connection.sendMessagePromise(params);
      const person = this._persons.find((p) => p.id === personId);
      const pName = person ? person.name : "";
      this._feedback = {
        text: this._t("logged", task.name, pName),
        executionId: res && res.execution_id,
      };
      this._doneTask = task.id;
      clearTimeout(this._doneTimer);
      this._doneTimer = setTimeout(() => {
        this._doneTask = null;
      }, CONFIRM_MS);
      this._note = "";
      this._customTs = ""; // Nachtrage-Zeitpunkt nach dem Loggen zurücksetzen
      // Feedback nach einiger Zeit ausblenden.
      if (this._fbTimer) clearTimeout(this._fbTimer);
      this._fbTimer = setTimeout(() => {
        this._feedback = null;
      }, 8000);
    } catch (err) {
      this._error = this._t("log_failed");
    } finally {
      this._busyTask = null;
    }
  }

  async _undo() {
    if (!this._hass || !this._feedback || !this._feedback.executionId) return;
    const id = this._feedback.executionId;
    try {
      await this._hass.connection.sendMessagePromise({
        type: WS_DELETE_EXECUTION,
        execution_id: id,
      });
      this._feedback = { text: this._t("undone"), executionId: null };
      if (this._fbTimer) clearTimeout(this._fbTimer);
      this._fbTimer = setTimeout(() => {
        this._feedback = null;
      }, 4000);
    } catch (err) {
      this._error = this._t("undo_failed");
    }
  }

  _canDelete(ex) {
    const user = this._hass && this._hass.user;
    return !!user && (user.is_admin || ex.user_id === user.id);
  }

  async _deleteEntry(ex) {
    clearTimeout(this._confirmTimer);
    if (this._confirmId !== ex.id) {
      this._confirmId = ex.id;
      this._confirmTimer = setTimeout(() => {
        this._confirmId = null;
      }, 4000);
      return;
    }
    this._confirmId = null;
    try {
      await this._hass.connection.sendMessagePromise({
        type: WS_DELETE_EXECUTION,
        execution_id: ex.id,
      });
      this._error = null;
      this._log = (this._log || []).filter((e) => e.id !== ex.id);
      this._feedback = { text: this._t("deleted"), executionId: null };
      if (this._fbTimer) clearTimeout(this._fbTimer);
      this._fbTimer = setTimeout(() => {
        this._feedback = null;
      }, 4000);
    } catch (err) {
      this._error = this._t("delete_failed");
    }
  }

  _toggleLog(ev) {
    this._logOpen = ev.target.open;
    if (this._logOpen) this._loadLog();
  }

  // --- Render ------------------------------------------------------------- //
  render() {
    if (!this._config) return html``;
    const title = this._config.title || this._t("title_default");
    const columns = Number(this._config.columns) > 0 ? Number(this._config.columns) : 3;

    return html`
      <ha-card .header=${title}>
        <div class="content">
          ${this._loaded
            ? this._renderBody(columns)
            : this._error
            ? ""
            : html`<div class="hint">${this._t("loading")}</div>`}
          ${this._error
            ? html`<div class="error" role="alert" aria-live="assertive">
                ${this._error}
              </div>`
            : ""}
          <div class="feedback" aria-live="polite">
            ${this._feedback
              ? html`
                  <span>${this._feedback.text}</span>
                  ${this._feedback.executionId
                    ? html`<button
                        class="undo"
                        @click=${this._undo}
                        aria-label=${this._t("undo_last")}
                      >
                        ${this._t("undo")}
                      </button>`
                    : ""}
                `
              : ""}
          </div>
        </div>
      </ha-card>
    `;
  }

  _renderBody(columns) {
    if (!this._persons.length) {
      return html`<div class="hint">${this._t("no_persons")}</div>`;
    }
    if (!this._tasks.length) {
      return html`<div class="hint">${this._t("no_tasks")}</div>`;
    }

    const multiPerson = this._persons.length > 1;
    return html`
      ${multiPerson
        ? html`
            <div class="section-label">${this._t("person")}</div>
            <div
              class="persons"
              role="group"
              aria-label=${this._t("select_person")}
            >
              ${this._persons.map((p) => this._renderPersonChip(p))}
            </div>
          `
        : ""}
      <div class="section-label">
        ${this._t(
          "task_heading",
          !multiPerson && this._persons.length === 1
            ? this._persons[0].name
            : ""
        )}
      </div>
      <div
        class="tasks"
        style="grid-template-columns: repeat(${columns}, minmax(0, 1fr));"
        role="group"
        aria-label=${this._t("log_task_group")}
      >
        ${this._tasks.map((t) => this._renderTaskButton(t))}
      </div>
      ${this._config.show_note
        ? html`
            <input
              class="note"
              type="text"
              .value=${this._note}
              @input=${(e) => (this._note = e.target.value)}
              placeholder=${this._t("note_placeholder")}
              aria-label=${this._t("note_label")}
            />
          `
        : ""}
      <details class="nachtrag">
        <summary>${this._t("backdate_summary")}</summary>
        <input
          type="datetime-local"
          .value=${this._customTs}
          max=${localInputValue(new Date())}
          @input=${(e) => (this._customTs = e.target.value)}
          aria-label=${this._t("exec_time_label")}
        />
        ${this._customTs
          ? html`<button
              class="clear-ts"
              @click=${() => (this._customTs = "")}
              aria-label=${this._t("reset_time")}
            >
              ${this._t("use_now")}
            </button>`
          : ""}
      </details>
      <details class="recent" ?open=${this._logOpen} @toggle=${this._toggleLog}>
        <summary>${this._t("recent")}</summary>
        ${this._logOpen ? this._renderLog() : ""}
      </details>
    `;
  }

  _renderLog() {
    if (!this._log) return html`<div class="hint">${this._t("loading")}</div>`;
    if (!this._log.length)
      return html`<div class="hint">${this._t("no_recent")}</div>`;
    const lang = langOf(this._hass);
    const fmt = new Intl.DateTimeFormat(lang, {
      weekday: "short",
      day: "numeric",
      month: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });
    return html`<ul>
      ${this._log.map((ex) => {
        const when = new Date(ex.ts);
        const what = `${ex.task_name}, ${ex.person_name}`;
        return html`<li>
          <span class="entry">
            <span>${ex.task_name}</span>
            <span class="meta">
              ${ex.person_name}, ${isNaN(when.getTime()) ? ex.ts : fmt.format(when)}
              ${ex.note ? html`<br />${ex.note}` : ""}
            </span>
          </span>
          ${this._canDelete(ex)
            ? html`<button
                class="delete ${this._confirmId === ex.id ? "confirm" : ""}"
                title=${this._t("delete")}
                aria-label=${this._confirmId === ex.id
                  ? this._t("delete_confirm")
                  : this._t("delete_named", what)}
                @click=${() => this._deleteEntry(ex)}
              >
                ${this._confirmId === ex.id
                  ? this._t("delete_confirm")
                  : html`<ha-icon icon="mdi:delete-outline"></ha-icon>`}
              </button>`
            : ""}
        </li>`;
      })}
    </ul>`;
  }

  _renderPersonChip(p) {
    const selected = this._selectedPerson === p.id;
    const color = p.color ? p.color : "var(--primary-color)";
    return html`
      <button
        class="person-chip ${selected ? "selected" : ""}"
        style=${`--chip-accent:${color};`}
        @click=${() => this._selectPerson(p.id)}
        aria-pressed=${selected ? "true" : "false"}
        aria-label=${this._t("person_named", p.name)}
      >
        ${p.icon
          ? html`<ha-icon icon=${p.icon}></ha-icon>`
          : ""}
        <span>${p.name}</span>
      </button>
    `;
  }

  _renderTaskButton(t) {
    const disabled = !this._selectedPerson && this._persons.length > 1;
    const done = this._doneTask === t.id;
    const last = t.last_done;
    const lastText = last
      ? [relativeTime(langOf(this._hass), last.ts), last.person_name]
          .filter(Boolean)
          .join(", ")
      : this._t("never_done");
    return html`
      <button
        class="task-btn ${done ? "done" : ""}"
        ?disabled=${disabled}
        aria-busy=${this._busyTask === t.id ? "true" : "false"}
        @click=${() => this._claim(t)}
        aria-label=${this._t("log_task_named", t.name)}
        title=${disabled ? this._t("select_person_first_short") : t.name}
      >
        ${done || t.icon
          ? html`<ha-icon icon=${done ? "mdi:check-bold" : t.icon}></ha-icon>`
          : ""}
        <span class="task-name" lang=${langOf(this._hass)}>${t.name}</span>
        ${t.points && t.points !== 1
          ? html`<span class="pts">${this._t("points", t.points)}</span>`
          : ""}
        ${this._config.show_last_done !== false && last !== undefined
          ? html`<span class="last">${lastText}</span>`
          : ""}
      </button>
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
      .section-label {
        color: var(--secondary-text-color);
        font-size: 0.85em;
        text-transform: uppercase;
        letter-spacing: 0.04em;
        margin: 12px 0 6px 0;
      }
      .persons {
        display: flex;
        flex-wrap: wrap;
        gap: 8px;
      }
      .person-chip {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 6px 12px;
        min-height: 44px;
        border-radius: 22px;
        border: 2px solid var(--divider-color);
        background: var(--card-background-color);
        color: var(--primary-text-color);
        cursor: pointer;
        font-size: 0.95em;
        transition: border-color 0.15s, background 0.15s;
      }
      .person-chip ha-icon {
        color: var(--chip-accent, var(--primary-color));
      }
      .person-chip.selected {
        border-color: var(--chip-accent, var(--primary-color));
        background: color-mix(
          in srgb,
          var(--chip-accent, var(--primary-color)) 15%,
          var(--card-background-color)
        );
      }
      .person-chip:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }
      .tasks {
        display: grid;
        gap: 8px;
      }
      .task-btn {
        display: flex;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        gap: 4px;
        padding: 14px 8px;
        border-radius: var(--ha-card-border-radius, 12px);
        border: 1px solid var(--divider-color);
        background: var(--card-background-color);
        color: var(--primary-text-color);
        cursor: pointer;
        min-height: 64px;
        transition: background 0.15s, border-color 0.15s;
      }
      .task-btn ha-icon {
        color: var(--primary-color);
        --mdc-icon-size: 28px;
      }
      .task-btn:hover:not([disabled]) {
        border-color: var(--primary-color);
        background: color-mix(
          in srgb,
          var(--primary-color) 8%,
          var(--card-background-color)
        );
      }
      .task-btn:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }
      .task-btn[disabled] {
        opacity: 0.5;
        cursor: not-allowed;
      }
      .task-btn.done {
        border-color: var(--success-color, var(--primary-color));
      }
      .task-btn.done ha-icon {
        color: var(--success-color, var(--primary-color));
      }
      .task-name {
        max-width: 100%;
        overflow-wrap: anywhere;
        hyphens: auto;
        text-align: center;
        font-size: 0.9em;
        line-height: 1.15;
      }
      .pts {
        font-size: 0.75em;
        color: var(--secondary-text-color);
      }
      .last {
        max-width: 100%;
        overflow-wrap: anywhere;
        text-align: center;
        font-size: 0.75em;
        line-height: 1.2;
        color: var(--secondary-text-color);
      }
      .recent {
        margin-top: 12px;
        color: var(--secondary-text-color);
        font-size: 0.9em;
      }
      .recent summary {
        cursor: pointer;
      }
      .recent ul {
        list-style: none;
        margin: 8px 0 0;
        padding: 0;
      }
      .recent li {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 8px;
        padding: 4px 0;
        border-top: 1px solid var(--divider-color);
      }
      .recent .entry {
        display: flex;
        flex-direction: column;
        min-width: 0;
        overflow-wrap: anywhere;
        color: var(--primary-text-color);
      }
      .recent .meta {
        color: var(--secondary-text-color);
        font-size: 0.9em;
      }
      .recent .delete {
        flex: none;
        width: 44px;
        height: 44px;
        border: none;
        border-radius: 50%;
        background: transparent;
        color: var(--secondary-text-color);
        cursor: pointer;
      }
      .recent .delete.confirm {
        width: auto;
        padding: 0 12px;
        border: 1px solid var(--error-color);
        border-radius: 22px;
        color: var(--error-color);
      }
      .recent .delete:hover {
        color: var(--error-color);
      }
      .recent .delete:focus-visible,
      summary:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }
      .note {
        margin-top: 12px;
        width: 100%;
        box-sizing: border-box;
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--divider-color);
        background: var(--card-background-color);
        color: var(--primary-text-color);
      }
      .nachtrag {
        margin-top: 12px;
        color: var(--secondary-text-color);
        font-size: 0.9em;
      }
      .nachtrag summary {
        cursor: pointer;
      }
      .nachtrag input {
        margin-top: 8px;
        padding: 6px 8px;
        border-radius: 8px;
        border: 1px solid var(--divider-color);
        background: var(--card-background-color);
        color: var(--primary-text-color);
      }
      .clear-ts,
      .undo {
        margin-left: 8px;
        padding: 4px 10px;
        border-radius: 8px;
        border: 1px solid var(--primary-color);
        background: transparent;
        color: var(--primary-color);
        cursor: pointer;
      }
      .clear-ts:focus-visible,
      .undo:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 2px;
      }
      .feedback {
        margin-top: 12px;
        min-height: 1.4em;
        color: var(--success-color, var(--primary-color));
        display: flex;
        align-items: center;
        flex-wrap: wrap;
        gap: 4px;
      }
      .hint {
        padding: 12px 0;
        color: var(--secondary-text-color);
      }
      .error {
        margin-top: 12px;
        padding: 8px 10px;
        border-radius: 8px;
        color: var(--error-color);
        border: 1px solid var(--error-color);
      }
    `;
  }
}

customElements.define("hausarbeit-claim-card", HausarbeitClaimCard);

// --------------------------------------------------------------------------- //
// Einfacher Config-Editor
// --------------------------------------------------------------------------- //
class HausarbeitClaimCardEditor extends LitElement {
  static get properties() {
    return { hass: { attribute: false }, _config: { state: true } };
  }

  setConfig(config) {
    this._config = { ...config };
  }

  _t(key, ...args) {
    return translate(this.hass, key, args);
  }

  _emit(config) {
    this._config = config;
    this.dispatchEvent(
      new CustomEvent("config-changed", {
        detail: { config },
        bubbles: true,
        composed: true,
      })
    );
  }

  _valueChanged(ev) {
    if (!this._config) return;
    const target = ev.target;
    const key = target.getAttribute("data-key");
    let value = target.type === "checkbox" ? target.checked : target.value;
    if (key === "columns") value = value === "" ? undefined : Number(value);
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
          ${this._t("ed_columns")}
          <input
            type="number"
            min="1"
            max="6"
            data-key="columns"
            .value=${this._config.columns != null ? String(this._config.columns) : ""}
            @input=${this._valueChanged}
          />
        </label>
        <label class="row">
          <input
            type="checkbox"
            data-key="show_note"
            .checked=${!!this._config.show_note}
            @change=${this._valueChanged}
          />
          ${this._t("ed_show_note")}
        </label>
        <label class="row">
          <input
            type="checkbox"
            data-key="show_last_done"
            .checked=${this._config.show_last_done !== false}
            @change=${this._valueChanged}
          />
          ${this._t("ed_show_last_done")}
        </label>
        <p class="note">${this._t("ed_filter_hint")}</p>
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
      label.row {
        flex-direction: row;
        align-items: center;
        gap: 8px;
      }
      input[type="text"],
      input[type="number"] {
        padding: 8px 10px;
        border-radius: 8px;
        border: 1px solid var(--divider-color);
        background: var(--card-background-color);
        color: var(--primary-text-color);
      }
      .note {
        color: var(--secondary-text-color);
        font-size: 0.85em;
      }
    `;
  }
}

customElements.define("hausarbeit-claim-card-editor", HausarbeitClaimCardEditor);

// --- Registrierung in der Karten-Auswahl ---------------------------------- //
window.customCards = window.customCards || [];
(() => {
  // Picker-Text folgt der Browser-/HA-Sprache (statisch beim Laden; Fallback en -> de).
  const P = {
    de: { name: "Hausarbeit: Erledigt melden", description: "Schnelles Eintragen erledigter Hausarbeit (Person + Aufgabe)." },
    en: { name: "Hausarbeit: Log a chore", description: "Quickly log a completed chore (person + task)." },
    es: { name: "Hausarbeit: Registrar tarea", description: "Registra rápidamente una tarea del hogar (persona + tarea)." },
  };
  const lang = ((typeof navigator !== "undefined" && navigator.language) || "en").split("-")[0];
  const t = P[lang] || P.en;
  window.customCards.push({
    type: "hausarbeit-claim-card",
    name: t.name,
    description: t.description,
    preview: true,
    documentationURL: "https://github.com/Jo-Highness/hausarbeit",
  });
})();

}
_haInit();
