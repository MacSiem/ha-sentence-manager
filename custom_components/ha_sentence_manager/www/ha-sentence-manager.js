/* HA Tools split — ha-sentence-manager v5.4.3 — uses ha_sentence_manager integration via WS API */
(function() {
'use strict';

// BEGIN HA TOOLS UI V3 source-sha256=2c39772dd10de708e6c133b3bfaa4b3466b3298d85989df762ebfdcf249aa3a7
// HA Tools v3: vendored inside each consumer's own closure, never a window API.
function createUiV3({ language = 'en' } = {}) {
  const pl = String(language).startsWith('pl');
  const states = {
    success: ['Success', 'Sukces', '✓'],
    partial: ['Partial', 'Częściowo', '½'],
    unconfirmed: ['Unconfirmed', 'Niepotwierdzony', '?'],
    error: ['Error', 'Błąd', '✕'],
    not_checked: ['Not checked', 'Nie sprawdzono', '–'],
    no_data: ['No data', 'Brak danych', '∅'],
  };
  const status = (value) => {
    const code = typeof value === 'string' && Object.prototype.hasOwnProperty.call(states, value) ? value : 'not_checked';
    const row = states[code];
    return { code, label: row[pl ? 1 : 0], icon: row[2], countsAsSuccess: code === 'success' };
  };
  const statusHtml = (value) => {
    const result = status(value);
    return `<span class="ht-result-state ht-result-state--${result.code}" data-result-state="${result.code}"><span aria-hidden="true">${result.icon}</span> ${result.label}</span>`;
  };
  const css = `
.ht-result-state { display:inline-flex;align-items:center;gap:4px;padding:3px 8px;border:1px solid currentColor;border-radius:6px;font-size:12px;line-height:1.4;white-space:normal; }
.ht-result-state--success { color:#237b3d;background:rgba(35,123,61,.10); }
.ht-result-state--partial { color:#966400;background:rgba(150,100,0,.10); }
.ht-result-state--unconfirmed { color:#ad5200;background:rgba(173,82,0,.10); }
.ht-result-state--error { color:#c32b2b;background:rgba(195,43,43,.10); }
.ht-result-state--not_checked,.ht-result-state--no_data { color:var(--secondary-text-color,#666);background:transparent; }
.ht-result-state--no_data { border-style:dashed; }
:host(.bento-dark) .ht-result-state--success { color:#81cf99; }
:host(.bento-dark) .ht-result-state--partial { color:#efd080; }
:host(.bento-dark) .ht-result-state--unconfirmed { color:#ffb97b; }
:host(.bento-dark) .ht-result-state--error { color:#ff9999; }
`;
  return { status, statusHtml, css };
}
// END HA TOOLS UI V3

// BEGIN HA TOOLS EXPORT V3 source-sha256=bae4197cb254a7e24affbf90f029833127c5ba09b5b96f876a6fd8112f816a3d
/**
 * W6 export dialog. Pure ES module; vendor this factory INSIDE each consumer's
 * own IIFE (remove only the `export` keyword). Never attach it to window.
 * Construction is inert. open() appends only its own container to root.
 *
 * Required dependency injection:
 * root: Element/ShadowRoot; getLanguage(): 'pl'|'en'; createUiV3: existing W4 factory.
 * getContext(): {role,userId,connectionId,datasetId,revision,connected,canExport,
 *                sourceConfirmed}. Identities/revision are nonempty scalar values;
 * bump revision monotonically for source/filter/selection/identity changes,
 * including a restored source; never reuse an old revision. Never return tokens or data.
 * policy: {id,allowlistedFields:string[],neverInclude:[tokens,users,addresses,raw_config]}.
 * formats: explicit subset of ['json','csv','txt']; defaults must be explicit valid choices.
 * buildPayload({context,draft,policy,signal}): read-only, Promise or sync result:
 * {serialized:string,confirmed:true,sourceConfirmed:true,status:'success'|'partial',
 *  included:string[],excluded:string[],sourceLimit:string}.
 * Included/Excluded/sourceLimit describe the REVIEWED CONSUMER policy and actual
 * source limitations in the current language. The consumer MUST explicitly select
 * allowed fields, exclude tokens/users/addresses/raw configuration under EVERY
 * private opt-in, and sanitize CSV formula cells where applicable. A generic
 * recursive export/redactor of arbitrary raw state/config is NOT a valid consumer.
 * This factory cannot inspect or truthfully sanitize an unknown arbitrary schema.
 * For partial reports the consumer also encodes the partial status, inclusion
 * scope and source limitations IN its allowlisted file schema, not only UI text.
 * performDownload({serialized,blob,filename,format,context,signal}): explicit Save
 * only. Return {outcome:'initiated'|'saved'|'unknown'}; 'saved' requires actual
 * adapter confirmation, never infer disk persistence from an anchor click.
 * Optional clock(): monotonic milliseconds; setTimer(fn,ms), clearTimer(handle).
 *
 * Returned API: open({opener}), cancel(), contextChanged(), destroy(). Every open
 * resets private consent. contextChanged() discards bytes/consent immediately;
 * owner also calls cancel/destroy on disconnect. Save ALWAYS rechecks context.
 * One preview on open, explicit Refresh thereafter; bounded 10s, no automatic
 * retries/downloads/persistence. AbortSignal is advisory; late results are ignored.
 */
function createExportDialog(options) {
  const { root, getContext, getLanguage, createUiV3, buildPayload, performDownload,
    clock = () => globalThis.performance.now(), setTimer = (fn, ms) => globalThis.setTimeout(fn, ms),
    clearTimer = id => globalThis.clearTimeout(id), defaultFormat, defaultFilename } = options || {};
  const allowedFormats = ['json', 'csv', 'txt', 'yaml'];
  const excludedCategories = ['tokens', 'users', 'addresses', 'raw_config'];
  const strings = value => Array.isArray(value) && value.length > 0 && value.every(v => typeof v === 'string' && v.trim());
  if (!root?.append || !root.ownerDocument || [getContext, getLanguage, createUiV3, buildPayload, performDownload, clock, setTimer, clearTimer].some(fn => typeof fn !== 'function')) {
    throw new TypeError('root and injected getContext/getLanguage/createUiV3/buildPayload/performDownload/clock/timers are required');
  }
  const suppliedPolicy = options.policy;
  if (!suppliedPolicy || typeof suppliedPolicy.id !== 'string' || !suppliedPolicy.id.trim() || !strings(suppliedPolicy.allowlistedFields) || !strings(suppliedPolicy.neverInclude) || excludedCategories.some(key => !suppliedPolicy.neverInclude.includes(key))) {
    throw new TypeError('Explicit reviewed consumer policy with allowlistedFields and neverInclude is required');
  }
  const policy = Object.freeze({ id: suppliedPolicy.id, allowlistedFields: Object.freeze([...suppliedPolicy.allowlistedFields]), neverInclude: Object.freeze([...suppliedPolicy.neverInclude]) });
  if (!strings(options.formats) || options.formats.some(f => !allowedFormats.includes(f)) || new Set(options.formats).size !== options.formats.length || !options.formats.includes(defaultFormat) || typeof defaultFilename !== 'string') {
    throw new TypeError('Explicit formats/defaultFormat/defaultFilename are required');
  }
  const formats = Object.freeze([...options.formats]);
  const doc = root.ownerDocument;
  const mime = { json: 'application/json;charset=utf-8', csv: 'text/csv;charset=utf-8', txt: 'text/plain;charset=utf-8', yaml: 'application/yaml;charset=utf-8' };
  const copy = {
    en: { title: 'Export', filename: 'Filename', format: 'Format', private: 'Include reviewed private fields (this export only)', included: 'Included in the file', excluded: 'Excluded from the file', source: 'Source and limits', preview: 'Exact file content', save: 'Save', refresh: 'Refresh preview', cancel: 'Cancel', busy: 'Building preview… Save waits for confirmed bytes.', changed: 'Choices changed. Refresh preview before Save.', context: 'Source or access changed. Review the source and refresh preview.', unavailable: 'Source unavailable or unconfirmed. Reconnect or confirm the source, then refresh.', invalidFormat: 'Choose an allowed format: JSON, CSV, TXT or YAML as offered.', invalidName: 'Use a basename of 1–128 characters: no paths, control characters, reserved names or leading/trailing spaces.', extension: 'Filename must end with the selected extension. Edit the filename, then refresh.', timeout: 'Preview exceeded 10 seconds. Check the source and explicitly refresh.', buildError: 'Could not build a confirmed preview. Check the source and refresh.', unconfirmed: 'Bytes or source metadata are unconfirmed. Confirm the source and refresh.', noData: 'No confirmed file content. Select available data and refresh.', saving: 'Handing off the confirmed preview… Wait for the adapter result.', initiated: 'Download initiated. Saving to the filesystem is not confirmed. Refresh only for a new export intent.', saved: 'Save confirmed by the download adapter.', unknown: 'Download result unconfirmed. Check the previous attempt before explicitly refreshing for a new export intent.' },
    pl: { title: 'Eksport', filename: 'Nazwa pliku', format: 'Format', private: 'Dołącz sprawdzone pola prywatne (tylko ten eksport)', included: 'W pliku jest', excluded: 'W pliku nie ma', source: 'Źródło i ograniczenia', preview: 'Dokładna zawartość pliku', save: 'Zapisz', refresh: 'Odśwież podgląd', cancel: 'Anuluj', busy: 'Przygotowywanie podglądu… Zapis wymaga potwierdzonej zawartości.', changed: 'Wybór zmieniony. Odśwież podgląd przed zapisem.', context: 'Źródło lub uprawnienia zmienione. Sprawdź źródło i odśwież podgląd.', unavailable: 'Źródło niedostępne lub niepotwierdzone. Połącz lub potwierdź źródło i odśwież.', invalidFormat: 'Wybierz dostępny format: JSON, CSV, TXT lub YAML z listy.', invalidName: 'Użyj nazwy pliku o długości 1–128 znaków: bez ścieżek, znaków sterujących, nazw zastrzeżonych i skrajnych spacji.', extension: 'Nazwa pliku musi mieć rozszerzenie wybranego formatu. Popraw nazwę i odśwież.', timeout: 'Podgląd przekroczył 10 sekund. Sprawdź źródło i jawnie odśwież.', buildError: 'Nie udało się przygotować potwierdzonego podglądu. Sprawdź źródło i odśwież.', unconfirmed: 'Zawartość lub opis źródła niepotwierdzony. Potwierdź źródło i odśwież.', noData: 'Brak potwierdzonej zawartości pliku. Wybierz dostępne dane i odśwież.', saving: 'Przekazywanie potwierdzonego podglądu… Poczekaj na wynik zapisu.', initiated: 'Pobieranie rozpoczęte. Zapis na dysku nie jest potwierdzony. Odśwież tylko dla nowej próby eksportu.', saved: 'Adapter pobierania potwierdził zapis.', unknown: 'Wynik pobierania niepotwierdzony. Sprawdź poprzednią próbę przed jawnym odświeżeniem dla nowego eksportu.' },
  };
  const css = `
[data-ha-tools-export] { min-width:0;max-width:100%;color:var(--primary-text-color,#1e293b);font:inherit; }
[data-ha-tools-export] * { box-sizing:border-box; }
[data-ha-tools-export] dialog { width:min(520px,calc(100vw - 32px));max-width:none;max-height:calc(100vh - 32px);max-height:calc(100dvh - 32px);min-width:0;margin:auto;padding:0;border:1px solid var(--divider-color,#e2e8f0);border-radius:18px;background:var(--card-background-color,#fff);color:inherit;font:inherit;box-shadow:0 24px 64px #0f172a33;overflow:hidden; }
[data-ha-tools-export] dialog[open] { display:flex;flex-direction:column; }
[data-ha-tools-export] dialog::backdrop { background:#0f172a66; }
[data-ha-tools-export] .ht-export-body { min-height:0;overflow:auto;overscroll-behavior:contain;padding:24px; }
[data-ha-tools-export] h2,[data-ha-tools-export] h3,[data-ha-tools-export] p,[data-ha-tools-export] li { overflow-wrap:anywhere;white-space:normal; }
[data-ha-tools-export] h2 { margin:0 0 16px;font-size:1.25em;line-height:1.4; }
[data-ha-tools-export] h3 { margin:16px 0 6px;font-size:1em;line-height:1.5; }
[data-ha-tools-export] p { line-height:1.5; }
[data-ha-tools-export] .ht-export-fields { display:grid;grid-template-columns:minmax(0,1fr);gap:12px; }
[data-ha-tools-export] label { display:flex;flex-direction:column;gap:6px;min-width:0;overflow-wrap:anywhere; }
[data-ha-tools-export] .ht-export-format { margin-top:16px; }
[data-ha-tools-export] .ht-export-private { flex-direction:row;align-items:center;min-height:44px;margin-top:12px; }
[data-ha-tools-export] input:not([type=checkbox]),[data-ha-tools-export] select,[data-ha-tools-export] button { font:inherit;min-width:44px;min-height:44px;max-width:100%; }
[data-ha-tools-export] input:not([type=checkbox]),[data-ha-tools-export] select { width:100%;color:inherit;background:var(--ht-export-field-bg,#f8fafc);border:1px solid var(--divider-color,#cbd5e1);border-radius:8px;padding:8px 12px; }
[data-ha-tools-export] input[type=checkbox] { width:24px;height:24px;flex:none;margin:10px; }
[data-ha-tools-export] [data-export-scope] { padding:12px 14px;border-radius:10px;margin-top:14px; }
[data-ha-tools-export] [data-export-scope] h3 { margin:0 0 6px; }
[data-ha-tools-export] [data-export-scope=included] { background:var(--ht-export-included-bg,#ecfdf3);color:var(--ht-export-included-text,#166534); }
[data-ha-tools-export] [data-export-scope=excluded] { background:var(--ht-export-excluded-bg,#fff1f2);color:var(--ht-export-excluded-text,#9f1239); }
[data-ha-tools-export] ul { padding:0;margin:0;list-style:none; }
[data-ha-tools-export] li { display:flex;gap:6px;line-height:1.5; }
[data-ha-tools-export] li + li { margin-top:4px; }
[data-ha-tools-export] [data-export-scope=included] li::before { content:'✓';flex:none; }
[data-ha-tools-export] [data-export-scope=excluded] li::before { content:'×';flex:none; }
[data-ha-tools-export] button { padding:8px 12px;white-space:normal;overflow-wrap:anywhere;cursor:pointer;border:1px solid transparent;border-radius:8px;color:var(--ht-export-accent,#0369a1);background:transparent; }
[data-ha-tools-export] [data-export=save] { color:var(--ht-export-save-text,#fff);background:var(--ht-export-accent,#0369a1); }
[data-ha-tools-export] :focus-visible { outline:3px solid var(--ht-export-accent,#0369a1);outline-offset:2px; }
[data-ha-tools-export] button:disabled { cursor:default;opacity:.6; }
[data-ha-tools-export] .ht-export-actions { display:flex;flex-wrap:wrap;justify-content:flex-end;gap:8px;flex:none;padding:12px 24px;border-top:1px solid var(--divider-color,#e2e8f0);background:var(--card-background-color,#fff); }
[data-ha-tools-export] pre { max-width:100%;min-width:0;max-height:260px;overflow:auto;white-space:pre;margin:0;padding:12px;border:1px solid var(--divider-color,#cbd5e1);border-radius:8px;background:var(--ht-export-field-bg,#f8fafc); }
:host(.bento-dark) { --ht-export-field-bg:#0f172a;--ht-export-included-bg:#103827;--ht-export-included-text:#bbf7d0;--ht-export-excluded-bg:#43212a;--ht-export-excluded-text:#fda4af;--ht-export-accent:#7dd3fc;--ht-export-save-text:#0f172a; }
@media (max-width:399px) { [data-ha-tools-export] .ht-export-body { padding:16px; } [data-ha-tools-export] .ht-export-actions { padding:12px 16px;gap:6px; } }
@media (max-width:319px) { [data-ha-tools-export] dialog { width:calc(100vw - 16px); } [data-ha-tools-export] .ht-export-actions button { flex:1 1 auto; } }
`;  let container, nodes, L, ui, opener, alive = false, destroyed = false, serial = 0;
  let pending = null, handoff = null, ready = null, observed = null;
  const listeners = [];
  const on = (target, event, handler, capture = false) => {
    target.addEventListener(event, handler, capture);
    listeners.push(() => target.removeEventListener(event, handler, capture));
  };
  const contextKeys = ['role', 'userId', 'connectionId', 'datasetId', 'revision'];
  function readContext() {
    try {
      const value = getContext();
      if (!value || contextKeys.some(k => !['string', 'number'].includes(typeof value[k]) || String(value[k]).trim() === '' || (typeof value[k] === 'number' && !Number.isFinite(value[k])))) return null;
      return Object.freeze(Object.fromEntries([...contextKeys, 'connected', 'canExport', 'sourceConfirmed'].map(k => [k, value[k]])));
    } catch { return null; }
  }
  const same = (a, b) => !!a && !!b && [...contextKeys, 'connected', 'canExport', 'sourceConfirmed'].every(k => a[k] === b[k]);
  const available = c => !!c && c.connected === true && c.canExport === true && c.sourceConfirmed === true;
  const draft = () => Object.freeze({ filename: nodes.filename.value, format: nodes.format.value, includePrivate: nodes.private.checked });
  const sameDraft = (a, b) => a.filename === b.filename && a.format === b.format && a.includePrivate === b.includePrivate;
  function validation(value) {
    if (!formats.includes(value.format)) return 'invalidFormat';
    const name = value.filename;
    if (!name || [...name].length > 128 || name !== name.trim() || /[\p{Cc}\p{Cf}/\\<>:"|?*]/u.test(name) || /[. ]$/.test(name) || /^(con|prn|aux|nul|com[0-9¹²³]|lpt[0-9¹²³])(?:\.|$)/i.test(name)) return 'invalidName';
    if (!name.endsWith(`.${value.format}`) || name.length <= value.format.length + 1) return 'extension';
    return null;
  }
  function status(code, message) {
    if (!alive) return;
    const result = ui.status(code); // exact existing W4 labels/icons/codes
    nodes.status.className = `ht-result-state ht-result-state--${result.code}`;
    nodes.status.dataset.resultState = result.code;
    nodes.status.replaceChildren();
    const icon = doc.createElement('span'); icon.setAttribute('aria-hidden', 'true'); icon.textContent = result.icon;
    nodes.status.append(icon, doc.createTextNode(` ${result.label}`));
    nodes.message.textContent = ` ${L[message]}`;
    nodes.save.disabled = !ready || !!pending || !!handoff;
    nodes.refresh.disabled = !!pending || !!handoff;
  }
  function stop(job) {
    if (!job) return;
    if (job.timer !== null) clearTimer(job.timer);
    job.timer = null; job.controller.abort();
  }
  function discard(resetPrivate = false) {
    serial++; stop(pending); pending = null; ready = null;
    if (alive) {
      nodes.preview.textContent = ''; nodes.included.replaceChildren(); nodes.excluded.replaceChildren(); nodes['source-limit'].textContent = '';
      if (resetPrivate) nodes.private.checked = false;
    }
  }
  function contextChanged() {
    if (!alive) return;
    observed = readContext(); discard(true);
    // Once a handoff began we cannot retract a browser download. Ignore its late
    // callback and retain the prohibition on a second write until it settles.
    if (handoff) handoff.controller.abort();
    status(root.isConnected && available(observed) ? 'unconfirmed' : 'no_data', 'context');
  }
  function validContext(original) {
    const current = readContext();
    if (!root.isConnected || !same(original, current) || !available(current)) { contextChanged(); return false; }
    return true;
  }
  function changeDraft() {
    if (!alive) return;
    if (!same(observed, readContext())) { contextChanged(); return; }
    discard();
    const error = validation(draft()); status(error ? 'error' : 'not_checked', error || 'changed');
  }
  function fillList(node, items) {
    node.replaceChildren(...items.map(text => { const li = doc.createElement('li'); li.textContent = text; return li; }));
  }
  async function refresh() {
    if (!alive || pending || handoff) return;
    const current = readContext();
    if (!same(observed, current)) { observed = current; discard(true); }
    const value = draft(), error = validation(value);
    discard();
    if (error) { status('error', error); return; }
    if (!root.isConnected || !available(current)) { status(!root.isConnected || current?.connected === false ? 'no_data' : 'unconfirmed', 'unavailable'); return; }
    observed = current;
    const job = { id: serial, context: current, draft: value, started: clock(), controller: new globalThis.AbortController(), timer: null };
    pending = job; status('not_checked', 'busy');
    const timeout = () => {
      if (!alive || pending !== job) return;
      discard(); status('unconfirmed', 'timeout');
    };
    job.timer = setTimer(timeout, 10000);
    try {
      const payload = await buildPayload(Object.freeze({ context: current, draft: value, policy, signal: job.controller.signal }));
      if (!alive || pending !== job || job.id !== serial) return;
      if (clock() - job.started >= 10000) { timeout(); return; }
      if (!validContext(current)) return;
      clearTimer(job.timer); job.timer = null;
      if (!sameDraft(value, draft())) { changeDraft(); return; }
      const { serialized, confirmed, sourceConfirmed, status: resultState, included, excluded, sourceLimit } = payload || {};
      if (resultState === 'no_data' || serialized === '') { pending = null; status('no_data', 'noData'); return; }
      if (confirmed !== true || sourceConfirmed !== true || !['success', 'partial'].includes(resultState) || typeof serialized !== 'string' || !strings(included) || !strings(excluded) || typeof sourceLimit !== 'string' || !sourceLimit.trim()) {
        pending = null; status('unconfirmed', 'unconfirmed'); return;
      }
      // Freeze the only serialized bytes and build the only Blob NOW; Save never
      // re-runs serialization or builds a second payload from potentially newer data.
      ready = Object.freeze({ serialized, blob: new globalThis.Blob([serialized], { type: mime[value.format] }), context: current, draft: value });
      nodes.preview.textContent = ready.serialized;
      fillList(nodes.included, [...included]); fillList(nodes.excluded, [...excluded]);
      nodes['source-limit'].textContent = sourceLimit;
      pending = null; status(resultState, 'changed'); nodes.message.textContent = '';
    } catch {
      if (!alive || pending !== job || job.id !== serial) return;
      if (clock() - job.started >= 10000) { timeout(); return; }
      if (!validContext(current)) return;
      discard(); status('error', 'buildError');
    }
  }
  async function save() {
    if (!alive || !ready || pending || handoff) return;
    if (!validContext(ready.context)) return;
    const value = draft(), error = validation(value);
    if (error || !sameDraft(value, ready.draft) || nodes.preview.textContent !== ready.serialized) {
      discard(); status(error ? 'error' : 'unconfirmed', error || 'changed'); return;
    }
    const snapshot = ready; ready = null; // consume intent BEFORE invoking adapter
    const job = { id: serial, context: snapshot.context, controller: new globalThis.AbortController() };
    handoff = job; status('unconfirmed', 'saving');
    // choices cannot initiate another preview while the adapter result is unknown
    for (const key of ['filename', 'format', 'private']) nodes[key].disabled = true;
    try {
      const result = await performDownload(Object.freeze({ serialized: snapshot.serialized, blob: snapshot.blob, filename: snapshot.draft.filename, format: snapshot.draft.format, context: snapshot.context, signal: job.controller.signal }));
      if (!alive || handoff !== job || job.id !== serial || !validContext(job.context)) return;
      status(result?.outcome === 'saved' ? 'success' : 'unconfirmed', result?.outcome === 'saved' ? 'saved' : result?.outcome === 'initiated' ? 'initiated' : 'unknown');
    } catch {
      if (alive && handoff === job && job.id === serial && validContext(job.context)) status('unconfirmed', 'unknown');
    } finally {
      if (handoff === job) {
        handoff = null;
        if (alive) {
          for (const key of ['filename', 'format', 'private']) nodes[key].disabled = false;
          nodes.refresh.disabled = false; nodes.save.disabled = true;
          if (job.id !== serial) status('unconfirmed', 'unknown');
        }
      }
    }
  }
  function focusable() {
    return Array.from(nodes.dialog.querySelectorAll('input,select,button,[tabindex="0"]')).filter(el => !el.disabled);
  }
  function keydown(event) {
    if (!alive) return;
    if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); }
    if (event.key === 'Tab') {
      const items = focusable(), first = items[0], last = items.at(-1);
      const active = nodes.dialog.getRootNode().activeElement || root.activeElement || doc.activeElement;
      if (event.shiftKey && (active === first || !nodes.dialog.contains(active))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (active === last || !nodes.dialog.contains(active))) { event.preventDefault(); first?.focus(); }
    }
  }
  function cancel() {
    if (!alive) return;
    discard(true); if (handoff) handoff.controller.abort();
    alive = false; listeners.splice(0).forEach(off => off());
    if (nodes.dialog.open) nodes.dialog.close();
    container.remove();
    container = null; nodes = null; observed = null;
    // A pending handoff remains latched until settled: reopening never repeats it.
    if (opener?.isConnected && typeof opener.focus === 'function') opener.focus();
    opener = null;
  }
  function open({ opener: target } = {}) {
    if (destroyed) throw new Error('Export dialog destroyed');
    if (alive) return;
    const language = String(getLanguage());
    L = copy[language.startsWith('pl') ? 'pl' : 'en'];
    ui = createUiV3({ language });
    opener = target || root.activeElement || doc.activeElement;
    container = doc.createElement('div'); container.setAttribute('data-ha-tools-export', '');
    // The own shadow boundary contains CSS and local IDs; adjacent W4 status
    // elements retain their existing styling. Consumers can query this open root.
    const shadow = container.attachShadow({ mode: 'open' });
    if (root.host?.classList.contains('bento-dark')) container.classList.add('bento-dark');
    const style = doc.createElement('style'); style.textContent = ':host{display:block;min-width:0;max-width:100%;}' + css + '\n' + ui.css;
    shadow.append(style);
    const shell = doc.createElement('div'); shell.setAttribute('data-ha-tools-export', ''); shadow.append(shell);
    nodes = {};
    const make = (tag, key, parent, text) => { const node = doc.createElement(tag); if (key) { node.dataset.export = key; nodes[key] = node; } if (text) node.textContent = text; parent.append(node); return node; };
    const dialog = make('dialog', 'dialog', shell); dialog.setAttribute('role', 'dialog'); dialog.setAttribute('aria-modal', 'true');
    const body = make('div', null, dialog); body.className = 'ht-export-body';
    const title = make('h2', 'title', body, L.title);
    // Locally unique IDs, no random or global counters/persistent state.
    const prefix = `ht-export-${String(clock()).replace(/\W/g, '')}`;
    title.id = prefix + '-title'; dialog.setAttribute('aria-labelledby', title.id);
    const fields = make('div', null, body); fields.className = 'ht-export-fields';
    const filenameLabel = make('label', null, fields); make('span', null, filenameLabel, L.filename);
    const filename = make('input', 'filename', filenameLabel); filename.type = 'text'; filename.value = defaultFilename; filename.autocomplete = 'off';
    for (const key of ['included', 'excluded']) {
      const scope = make('section', null, body); scope.dataset.exportScope = key;
      make('h3', null, scope, L[key]); make('ul', key, scope);
    }
    const formatLabel = make('label', null, body); formatLabel.className = 'ht-export-format'; make('span', null, formatLabel, L.format);
    const format = make('select', 'format', formatLabel);
    formats.forEach(value => { const option = make('option', null, format, value.toUpperCase()); option.value = value; }); format.value = defaultFormat;
    const privateLabel = make('label', null, body); privateLabel.className = 'ht-export-private';
    const privateInput = make('input', 'private', privateLabel); privateInput.type = 'checkbox'; privateInput.checked = false; make('span', null, privateLabel, L.private);
    const statusLine = make('p', null, body); statusLine.setAttribute('role', 'status'); statusLine.setAttribute('aria-live', 'polite');
    make('span', 'status', statusLine); make('span', 'message', statusLine);
    make('h3', null, body, L.source); make('p', 'source-limit', body);
    const previewHeading = make('h3', null, body, L.preview); previewHeading.id = prefix + '-preview';
    const preview = make('pre', 'preview', body); preview.tabIndex = 0; preview.setAttribute('aria-labelledby', previewHeading.id);
    const actions = make('div', null, dialog); actions.className = 'ht-export-actions';
    for (const key of ['refresh', 'save', 'cancel']) { const button = make('button', key, actions, L[key]); button.type = 'button'; }
    root.append(container); alive = true; observed = readContext();
    for (const [key, event] of [['filename', 'input'], ['format', 'change'], ['private', 'change']]) on(nodes[key], event, changeDraft);
    on(nodes.refresh, 'click', refresh); on(nodes.save, 'click', save); on(nodes.cancel, 'click', cancel);
    on(dialog, 'keydown', keydown);
    on(dialog, 'cancel', event => { event.preventDefault(); cancel(); });
    on(dialog, 'close', () => { if (alive && nodes?.dialog === dialog) cancel(); });
    try {
      if (typeof dialog.showModal !== 'function') throw new Error('Native export dialog is unavailable');
      dialog.showModal();
    } catch (error) {
      cancel();
      throw error;
    }
    // The consumer supplies exact opener even when its shadow DOM hides activeElement.
    filename.focus();
    if (handoff) {
      for (const key of ['filename', 'format', 'private']) nodes[key].disabled = true;
      preview.focus();
      status('unconfirmed', 'saving');
    } else { status('not_checked', 'changed'); void refresh(); }
  }
  function destroy() { cancel(); destroyed = true; }
  return Object.freeze({ open, cancel, contextChanged, destroy });
}
// END HA TOOLS EXPORT V3

// XSS protection helper (reuse global from panel, fallback for standalone)
const _asText = (s) => String(s ?? '');
const _escBase = (s) => s.replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const _esc = (s) => _escBase(_asText(s));

// Card sizes, summary surface, full-card dialog, editor schema and guarded registration.
// Provenance: ha-tools-shared shared/ha-tools-card-layout.js 1.0.4 SHA256 d20f816edec8c73720bcc5c4726f1997be417d1387d1d00f165248f4156010bd
// HA_CARD_LAYOUT_START
// HA Tools card layout DB1 1.0.4 (ha-tools-shared shared/ha-tools-card-layout.js):
// variants, sections grid, appearance, tap/hold/double actions, small-card
// summary rendering, full-card dialog, ha-form editor schema and guarded
// registration. Vendored inside each consumer's closure, never a window API.
//
// Contract for consumers (one card):
//   const L = createCardLayoutV1();
//   setConfig(raw)      { this._raw = raw; this._layout = L.normalizeCardLayoutConfig(raw, SPEC); }
//   getGridOptions()    { return L.cardGridOptions(this._layout, SPEC); }
//   getCardSize()       { return L.cardSize(this._layout, SPEC); }
//   render small        root.innerHTML = `<style>${L.layoutCss}</style>` +
//                         L.renderSummary(this._layout, SPEC.summary(hass, this._layout), esc);
//                       L.bindCardActions(root.querySelector('[data-hat-open]'), {
//                         tap: () => L.fireTapAction(this, L.tapAction(this._layout), {tagName, config: L.fullConfigFor(this._raw), hass}),
//                         hold: ..., doubleTap: ... });
//   full card         reads showTitle(config): false inside the full-card dialog, where
//                       only the card's own title text is hidden (actions, status stay).
//   `variant` absent (normalized.variant === null) means the tool's own legacy
//   rendering and SPEC.fullGrid: existing YAML must render exactly as before.
//   Persist the raw config; the normalized object is runtime-only.
//
// State colours (1.0.4, one rule for the portfolio): ok and idle colour only
// the icon. warn and error also tint the card background with the theme's
// --warning-color / --error-color at STATE_TINT % over the card background
// (a translucent layer, so `flat` tints whatever is behind it the same way);
// text on a tinted card keeps >= 4.5:1 in HA's light and dark themes.
// accent: theme opts out (theme colour instead of state colour). Themes and
// card-mod override the layer with --ha-tools-warn-tint / --ha-tools-error-tint.
// Tools must not add their own state background on top of it.
// Compact (1.0.4): its height does not depend on width or the user's role.
// Every line is one line with an ellipsis and its full text in `title`;
// action buttons never wrap; when quick actions are configured but none is
// offered to this user (e.g. administrator-only actions for a household
// member) the empty action row keeps its height. The one exception is a
// notice (summary.notice, e.g. a missing entity): it wraps below the lines,
// because a warning cut by an ellipsis hides what to do.
// Missing entities (1.0.4): entityRefs / missingEntities / missingEntityNotice
// name an entity of the card's own YAML that no longer exists, with the
// editor's label of its field (never the raw key such as `tap_entity`).
function createCardLayoutV1() {
  // Not named VERSION: frontend publish checks take a plugin's own version from
  // a version constant of that name in the asset, and this module is vendored into plugins.
  const LAYOUT_VERSION = '1.0.4';
  const VARIANTS = ['button', 'tile', 'compact', 'full'];
  const TAP_KINDS = ['full', 'more-info', 'navigate'];
  const GESTURE_KINDS = ['none', 'full', 'more-info', 'navigate'];
  const APPEARANCES = ['card', 'flat', 'pill'];
  const ACCENTS = ['state', 'theme'];
  const STATES = ['ok', 'warn', 'error', 'idle'];
  const BOOLEANS = ['show_header', 'show_help', 'show_support', 'show_icon', 'show_name', 'show_state'];
  const MAX_QUICK_ACTIONS = 3;
  const BASE_DEFAULTS = {show_header:true, show_help:true, show_support:true, show_icon:true, show_name:true,
    show_state:true, appearance:'card', accent:'state', tap_target:'full', hold_action:'none', double_tap_action:'none'};
  const GRID = {
    button: {columns:6, rows:1, min_columns:3, min_rows:1, max_rows:1},
    tile: {columns:6, rows:1, min_columns:3, min_rows:1, max_rows:2},
    compact: {columns:12, rows:'auto', min_rows:2, min_columns:6},
  };
  const DEFAULT_FULL_GRID = {columns:12, min_rows:3, min_columns:6};
  // Shared by layoutCss and estimateRows: every text line is nowrap+ellipsis
  // and actions never wrap, so heights do not depend on the card width.
  const METRICS = {row:56, gap:8, pad:8, icon:36, line:20, small:16, action:36, lineGap:4};
  // Button and tile wider than 140 px follow Bubble Card's button (measured on
  // a live dashboard): 42 px icon circle, 24 px glyph, 10 px to the text, 13/18
  // name, 12/18 state at 70 % opacity, 16 px after the text.
  const BUTTON = {icon:42, glyph:24, textGap:10, name:13, state:12, line:18, end:16, stateOpacity:0.7};
  // Background tint of warn and error cards, in % of the state colour.
  const STATE_TINT = 16;
  const ENTITY_ID = /^[a-z0-9_]+\.[a-z0-9_]+$/;
  const ICON = /^[a-z0-9-]+:[a-z0-9-]+$/;
  const own = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  const copy = value => Array.isArray(value) ? value.map(copy) : value && typeof value === 'object' ? Object.fromEntries(Object.entries(value).map(([k, v]) => [k, copy(v)])) : value;
  const label = (value, language) => {
    if (value && typeof value === 'object') return String(String(language).startsWith('pl') ? value.pl ?? value.en ?? '' : value.en ?? value.pl ?? '');
    return value == null ? '' : String(value);
  };
  const validPath = value => typeof value === 'string' && value.length <= 512 && /^\/(?!\/)[^\s\\\u0000-\u001f\u007f]*$/.test(value);

  // ---- spec ---------------------------------------------------------------
  function checkSpec(spec = {}) {
    if (!spec || typeof spec !== 'object') throw new TypeError('card layout spec must be an object');
    const tabs = spec.tabs || [];
    if (!Array.isArray(tabs) || new Set(tabs).size !== tabs.length || tabs.some(id => typeof id !== 'string' || !id)) throw new TypeError('spec.tabs must be unique tab ids');
    if (spec.defaultTab !== undefined && !tabs.includes(spec.defaultTab)) throw new TypeError('spec.defaultTab must be one of spec.tabs');
    const variants = spec.variants || VARIANTS;
    if (!Array.isArray(variants) || !variants.length || variants.some(v => !VARIANTS.includes(v))) throw new TypeError('spec.variants must be a subset of ' + VARIANTS.join(', '));
    const quick = spec.quickActions || [];
    if (!Array.isArray(quick) || new Set(quick.map(a => a?.id)).size !== quick.length || quick.some(a => typeof a?.id !== 'string' || !a.id)) throw new TypeError('spec.quickActions must have unique ids');
    for (const [key, scope] of Object.entries(spec.scope || {})) {
      if (!['entity', 'area', 'select', 'text'].includes(scope?.selector)) throw new TypeError(`spec.scope.${key}.selector must be entity / area / select / text`);
      if (scope.selector === 'select' && !Array.isArray(scope.options)) throw new TypeError(`spec.scope.${key}.options must be a list`);
    }
    return {tabs, variants, quick, defaults:{...BASE_DEFAULTS, ...(spec.defaults || {})}, lenient:new Set(spec.lenientKeys || [])};
  }
  const defaultQuickActions = s => s.quick.filter(a => a.default === true).map(a => a.id).slice(0, MAX_QUICK_ACTIONS);
  const defaultTabFor = (spec, visible) => spec.defaultTab !== undefined && visible.includes(spec.defaultTab) ? spec.defaultTab : visible[0];

  // ---- normalization ------------------------------------------------------
  // Throws only for keys this module introduces. Keys listed in
  // spec.lenientKeys existed in the tool before DB1: an invalid value falls
  // back to the default exactly as the tool tolerated it. `title` never throws.
  function normalizeCardLayoutConfig(config, spec = {}) {
    if (config === undefined) config = {};
    if (!config || typeof config !== 'object' || Array.isArray(config)) throw new Error('Invalid configuration: expected an object');
    const s = checkSpec(spec);
    const out = {...config};
    const fail = (key, message) => { if (!s.lenient.has(key)) throw new Error(`${key}: ${message}`); return undefined; };
    const given = key => own(config, key) && config[key] !== undefined;

    // Variant. compact:true is the legacy flag; spec.legacyCompact keeps the
    // tool's old compact rendering (variant stays null, config.compact passes through).
    let variant = null;
    if (given('variant')) {
      variant = s.variants.includes(config.variant) ? config.variant : fail('variant', `expected one of ${s.variants.join(' / ')}`) ?? null;
    } else if (config.compact === true && !spec.legacyCompact && s.variants.includes('compact')) variant = 'compact';
    out.variant = variant;

    for (const key of BOOLEANS) out[key] = given(key) ? (typeof config[key] === 'boolean' ? config[key] : fail(key, 'expected true or false') ?? s.defaults[key]) : s.defaults[key];
    out.appearance = given('appearance') ? (APPEARANCES.includes(config.appearance) ? config.appearance : fail('appearance', 'expected card / flat / pill') ?? s.defaults.appearance) : s.defaults.appearance;
    out.accent = given('accent') ? (ACCENTS.includes(config.accent) ? config.accent : fail('accent', 'expected state / theme') ?? s.defaults.accent) : s.defaults.accent;
    if (given('icon') && !(typeof config.icon === 'string' && ICON.test(config.icon))) { fail('icon', 'expected an icon such as mdi:shield'); delete out.icon; }
    if (given('name') && typeof config.name !== 'string') { fail('name', 'expected text'); delete out.name; }
    if (given('title') && typeof config.title !== 'string' && typeof config.title !== 'number') delete out.title;

    // Entity and path used by tap/hold/double. spec.entityKey names a legacy
    // key (EO: `entity`) read when tap_entity is absent.
    const entity = given('tap_entity') ? config.tap_entity : spec.entityKey && given(spec.entityKey) ? config[spec.entityKey] : undefined;
    out.tap_entity = null;
    if (entity !== undefined) {
      if (typeof entity === 'string' && ENTITY_ID.test(entity)) out.tap_entity = entity;
      else if (given('tap_entity')) fail('tap_entity', 'expected an entity id such as sensor.example');
    }
    out.navigation_path = null;
    if (given('navigation_path')) {
      if (validPath(config.navigation_path)) out.navigation_path = config.navigation_path;
      else fail('navigation_path', 'expected a Home Assistant path starting with a single /');
    }
    const gesture = (key, kinds) => {
      if (!given(key)) return s.defaults[key];
      let value = config[key];
      if (typeof value === 'string' && value.startsWith('/') && kinds === TAP_KINDS) {
        // DH/Baby shipped `tap_target: /panel` before DB1.
        return validPath(value) ? {action:'navigate', navigation_path:value} : fail(key, 'path must start with a single /') ?? s.defaults[key];
      }
      if (typeof value === 'string' && spec.tapAliases && own(spec.tapAliases, value)) value = spec.tapAliases[value];
      if (typeof value === 'string') return kinds.includes(value) ? value : fail(key, `expected one of ${kinds.join(' / ')}`) ?? s.defaults[key];
      if (value && typeof value === 'object' && !Array.isArray(value) && kinds.includes(value.action)) {
        if (value.entity !== undefined && !(typeof value.entity === 'string' && ENTITY_ID.test(value.entity))) return fail(key, 'entity must be an entity id') ?? s.defaults[key];
        if (value.navigation_path !== undefined && !validPath(value.navigation_path)) return fail(key, 'navigation_path must start with a single /') ?? s.defaults[key];
        return {...value};
      }
      return fail(key, `expected one of ${kinds.join(' / ')}`) ?? s.defaults[key];
    };
    out.tap_target = gesture('tap_target', TAP_KINDS);
    out.hold_action = gesture('hold_action', GESTURE_KINDS);
    out.double_tap_action = gesture('double_tap_action', GESTURE_KINDS);
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) {
      const kind = typeof out[key] === 'string' ? out[key] : out[key].action;
      if (kind === 'more-info' && !(out[key].entity || out.tap_entity)) fail(key, 'more-info needs tap_entity');
      if (kind === 'navigate' && !(out[key].navigation_path || out.navigation_path)) fail(key, 'navigate needs navigation_path');
    }

    // Tabs exist only for tools that declare them; otherwise the keys pass through.
    if (s.tabs.length) {
      let visible = s.tabs;
      if (given('tabs')) {
        const tabs = config.tabs;
        if (Array.isArray(tabs) && tabs.length && new Set(tabs).size === tabs.length && tabs.every(id => s.tabs.includes(id))) visible = [...tabs];
        else fail('tabs', `expected a non-empty list of unique tabs from ${s.tabs.join(', ')}`);
      }
      out.tabs = visible;
      out.default_tab = defaultTabFor(spec, visible);
      if (given('default_tab')) {
        if (visible.includes(config.default_tab)) out.default_tab = config.default_tab;
        else fail('default_tab', `must be one of the visible tabs (${visible.join(', ')})`);
      }
    }

    if (s.quick.length) {
      out.quick_actions = defaultQuickActions(s);
      if (given('quick_actions')) {
        const ids = config.quick_actions, known = s.quick.map(a => a.id);
        if (Array.isArray(ids) && ids.length <= MAX_QUICK_ACTIONS && new Set(ids).size === ids.length && ids.every(id => known.includes(id))) out.quick_actions = [...ids];
        else fail('quick_actions', `expected up to ${MAX_QUICK_ACTIONS} unique actions from ${known.join(', ')}`);
      }
    }

    for (const [key, scope] of Object.entries(spec.scope || {})) {
      if (!given(key)) continue;
      const value = config[key], list = Array.isArray(value) ? value : [value];
      const ok = (scope.multiple ? Array.isArray(value) : !Array.isArray(value)) && list.every(item =>
        scope.selector === 'entity' ? typeof item === 'string' && ENTITY_ID.test(item) && (!scope.domain || item.startsWith(scope.domain + '.'))
          : scope.selector === 'select' ? scope.options.some(option => (option?.value ?? option) === item)
            : typeof item === 'string' && item.length > 0);
      // A lenient (pre-DB1) scope key keeps the tool's own handling of its value.
      if (!ok) fail(key, `invalid ${scope.selector}${scope.multiple ? ' list' : ''}`);
    }
    return out;
  }

  // ---- grid ---------------------------------------------------------------
  function cardGridOptions(normalized, spec = {}, state = {}) {
    const variant = normalized?.variant ?? null;
    if (state.expanded !== true && GRID[variant]) return {...GRID[variant]};
    if (variant === null && normalized?.compact === true && spec.legacyCompact?.grid) return {...spec.legacyCompact.grid};
    return {...(spec.fullGrid || DEFAULT_FULL_GRID)};
  }
  function cardSize(normalized, spec = {}, state = {}) {
    const variant = normalized?.variant ?? null;
    if (state.expanded !== true && (variant === 'button' || variant === 'tile')) return 1;
    if (state.expanded !== true && variant === 'compact') return spec.compactCardSize ?? 3;
    if (variant === null && normalized?.compact === true && spec.legacyCompact?.cardSize) return spec.legacyCompact.cardSize;
    return spec.fullCardSize ?? 6;
  }
  // Rows the small variant needs in a sections grid (56 px rows, 8 px gaps).
  function estimateRows(variant, shape = {}) {
    const m = METRICS;
    let height;
    if (variant === 'button' || variant === 'tile') height = m.row;
    else if (variant === 'compact') {
      height = m.pad * 2 + m.icon;
      if (shape.secondary) height += m.lineGap + m.line;
      if (Math.min(shape.actions || 0, MAX_QUICK_ACTIONS) > 0) height += m.lineGap + m.action;
    } else return null;
    return Math.max(1, Math.ceil((height + m.gap) / (m.row + m.gap)));
  }

  // ---- actions ------------------------------------------------------------
  // Descriptor: {kind:'open-full'|'more-info'|'navigate'|'none', entityId?, path?}
  function tapAction(normalized, which = 'tap') {
    const key = which === 'hold' ? 'hold_action' : which === 'double_tap' ? 'double_tap_action' : 'tap_target';
    const value = normalized?.[key] ?? (key === 'tap_target' ? 'full' : 'none');
    const kind = typeof value === 'string' ? value : value?.action;
    if (kind === 'more-info') {
      const entityId = value?.entity || normalized.tap_entity;
      return entityId ? {kind:'more-info', entityId} : {kind:'none'};
    }
    if (kind === 'navigate') {
      const path = value?.navigation_path || normalized.navigation_path;
      return validPath(path) ? {kind:'navigate', path} : {kind:'none'};
    }
    if (kind === 'full') return {kind:'open-full'};
    return {kind:'none'};
  }
  // Dispatches HA's own frontend events; never calls services. Returns true
  // when handled. 'open-full' needs fullCard = {tagName, config, hass?, title?, language?};
  // the dialog title is the small card's name, title or tool name (displayNameFor).
  function fireTapAction(host, descriptor, fullCard) {
    const win = host?.ownerDocument?.defaultView || (typeof window !== 'undefined' ? window : null);
    if (!win || !descriptor) return false;
    const Custom = win.CustomEvent || (typeof CustomEvent !== 'undefined' ? CustomEvent : null);
    if (descriptor.kind === 'more-info' && typeof descriptor.entityId === 'string' && ENTITY_ID.test(descriptor.entityId)) {
      host.dispatchEvent(new Custom('hass-more-info', {detail:{entityId:descriptor.entityId}, bubbles:true, composed:true}));
      return true;
    }
    if (descriptor.kind === 'navigate' && validPath(descriptor.path)) {
      win.history.pushState(null, '', descriptor.path);
      win.dispatchEvent(new Custom('location-changed', {detail:{replace:false}}));
      return true;
    }
    if (descriptor.kind === 'open-full' && fullCard?.tagName) return !!openFullCardDialog(host, fullCard.tagName, fullCard.config, fullCard);
    return false;
  }
  // Pointer, click and keyboard (Enter/Space) on the [data-hat-open] element.
  // Without a doubleTap handler a tap fires immediately.
  function bindCardActions(element, handlers = {}, options = {}) {
    const holdMs = options.holdMs ?? 500, doubleMs = options.doubleMs ?? 250;
    let holdTimer = null, tapTimer = null, held = false;
    const clearHold = () => { if (holdTimer !== null) clearTimeout(holdTimer); holdTimer = null; };
    const tap = () => {
      if (!handlers.doubleTap) { handlers.tap?.(); return; }
      if (tapTimer !== null) { clearTimeout(tapTimer); tapTimer = null; handlers.doubleTap(); return; }
      tapTimer = setTimeout(() => { tapTimer = null; handlers.tap?.(); }, doubleMs);
    };
    const down = event => {
      if (!handlers.hold || (event.button !== undefined && event.button !== 0)) return;
      held = false; clearHold();
      holdTimer = setTimeout(() => { holdTimer = null; held = true; handlers.hold(); }, holdMs);
    };
    const click = event => { clearHold(); if (held) { held = false; event.preventDefault?.(); return; } tap(); };
    const key = event => {
      if (event.repeat || (event.key !== 'Enter' && event.key !== ' ')) return;
      event.preventDefault?.(); handlers.tap?.();
    };
    const menu = event => { if (handlers.hold) event.preventDefault?.(); };
    const listeners = [['pointerdown', down], ['pointerup', clearHold], ['pointercancel', clearHold], ['pointerleave', clearHold], ['click', click], ['keydown', key], ['contextmenu', menu]];
    for (const [type, fn] of listeners) element.addEventListener(type, fn);
    return () => { clearHold(); if (tapTimer !== null) clearTimeout(tapTimer); tapTimer = null; for (const [type, fn] of listeners) element.removeEventListener(type, fn); };
  }
  // The config given to the full card inside the dialog: same tool settings,
  // full layout, no small-card keys (prevents a dialog opening a dialog).
  // The dialog header already shows the title, so show_title: false asks the
  // card to hide only its own title text; its header actions and status stay.
  // show_header is never set here: an explicit value in the YAML passes through.
  // A card that ignores show_title shows the title twice, which is harmless.
  function fullConfigFor(config = {}) {
    const out = copy(config);
    for (const key of ['compact', 'tap_target', 'tap_entity', 'navigation_path', 'hold_action', 'double_tap_action', 'appearance', 'accent', 'show_icon', 'show_name', 'show_state', 'icon', 'name', 'quick_actions']) delete out[key];
    out.variant = 'full';
    out.show_title = config?.show_title === true;
    return out;
  }
  // Whether a card shows its own title text (false only for show_title: false).
  const showTitle = config => config?.show_title !== false;
  // The full-card dialog title of a small card: its `name`, then its `title`,
  // then the tool's name, as renderSummary writes it on the [data-hat-open]
  // element; '' when absent.
  function displayNameFor(host) {
    const el = host?.shadowRoot?.querySelector?.('[data-hat-open][data-hat-name]');
    return el ? el.getAttribute('data-hat-name') || '' : '';
  }

  // ---- full card dialog ---------------------------------------------------
  const DIALOG_TAG = 'ha-tools-full-card-dialog-v1';
  // Behaviour revision of the dialog element. A window defines the element
  // once; when an older bundle defined it first, this copy uses its own tag
  // (DIALOG_TAG-r<revision>) instead of the older behaviour.
  const DIALOG_REVISION = 2;
  const DIALOG_CSS = `:host{position:fixed;inset:0;z-index:8;pointer-events:none}
dialog{pointer-events:auto;box-sizing:border-box;inline-size:min(calc(100vw - 32px),960px);max-inline-size:none;max-block-size:calc(100dvh - 32px);padding:0;border:var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--divider-color,#e0e0e0));border-radius:var(--ha-dialog-border-radius,var(--ha-card-border-radius,12px));background:var(--ha-dialog-surface-background,var(--card-background-color,#fff));color:var(--primary-text-color,#212121);overflow:hidden;display:flex;flex-direction:column}
dialog:not([open]){display:none}
dialog::backdrop{background:var(--ha-dialog-scrim-color,var(--dialog-backdrop-color,rgba(0,0,0,.32)))}
header{display:flex;align-items:center;gap:8px;padding:8px 8px 8px 16px;border-block-end:1px solid var(--divider-color,#e0e0e0)}
h2{flex:1;min-inline-size:0;margin:0;font-size:18px;line-height:24px;font-weight:500;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
button{display:grid;place-items:center;inline-size:44px;block-size:44px;padding:0;border:0;border-radius:50%;background:transparent;color:inherit;font:inherit;cursor:pointer}
button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:2px}
.body{overflow:auto;overscroll-behavior:contain;padding:8px;min-block-size:0}
[data-hat-guard]{position:absolute;inline-size:1px;block-size:1px;overflow:hidden;opacity:0}
@media (max-width:599px){dialog{inline-size:100vw;block-size:100dvh;max-block-size:100dvh;margin:0;border:0;border-radius:0}}`;
  // Sequential focus order of a subtree, across open shadow roots and slots
  // (flat tree order). Hidden, disabled and inert elements are skipped.
  function tabbableElements(root) {
    const out = [];
    const visible = el => typeof el.checkVisibility === 'function' ? el.checkVisibility({visibilityProperty:true, checkVisibilityCSS:true}) : el.getClientRects?.().length > 0;
    const tabbable = el => el.tabIndex >= 0 && el.disabled !== true && !el.matches?.(':disabled') && !el.inert && !el.hasAttribute?.('data-hat-guard') && visible(el);
    const children = node => {
      if (node.shadowRoot) return [...node.shadowRoot.children];
      if (node.localName === 'slot' && typeof node.assignedElements === 'function') {
        const assigned = node.assignedElements({flatten:true});
        if (assigned.length) return assigned;
      }
      return [...(node.children || [])];
    };
    const visit = node => { for (const el of children(node)) { if (el.inert) continue; if (tabbable(el)) out.push(el); visit(el); } };
    visit(root);
    return out;
  }
  // Where Tab / Shift+Tab must move focus so it never leaves the modal dialog;
  // null lets the browser move it. `inside` = focus is in the dialog,
  // `active` = the deepest focused element, `list` = tabbableElements(dialog).
  function tabTrapTarget({shift = false, inside = true, active = null, list = []} = {}) {
    if (!list.length) return null;
    const first = list[0], last = list[list.length - 1];
    if (!inside) return shift ? last : first;
    if (!shift && active === last) return first;
    if (shift && active === first) return last;
    return null;
  }
  // Where focus goes when the dialog closes: the opener while it is still in
  // the page; after the small card re-rendered (opener replaced), the
  // [data-hat-open] element of the same card, then the card itself.
  function returnTarget(opener, host) {
    if (opener?.isConnected) return opener;
    if (!host?.isConnected) return null;
    const open = host.shadowRoot?.querySelector?.('[data-hat-open]');
    return open?.isConnected ? open : host;
  }
  // Focused elements from the document down through open shadow roots.
  function activeChain(doc) {
    const chain = [];
    for (let a = doc.activeElement; a; a = a.shadowRoot?.activeElement) chain.push(a);
    return chain;
  }
  // True when `el` sits inside an open modal <dialog> other than `own`.
  function inOtherModal(el, own) {
    for (let n = el; n; n = n.parentNode || n.host) if (n !== own && n.localName === 'dialog' && n.matches?.(':modal')) return true;
    return false;
  }
  // Defined once per window, whichever bundle loads first.
  function defineFullCardDialog(win) {
    const existing = win.customElements.get(DIALOG_TAG);
    if (existing && (existing.haToolsRevision || 0) >= DIALOG_REVISION) return DIALOG_TAG;
    const tag = existing ? `${DIALOG_TAG}-r${DIALOG_REVISION}` : DIALOG_TAG;
    if (win.customElements.get(tag)) return tag;
    win.customElements.define(tag, class extends win.HTMLElement {
      static get haToolsRevision() { return DIALOG_REVISION; }
      open({tagName, config, hass, title, language, opener, host}) {
        const doc = this.ownerDocument, view = doc.defaultView, pl = String(language || '').startsWith('pl');
        const root = this.shadowRoot || this.attachShadow({mode:'open'});
        root.innerHTML = `<style>${DIALOG_CSS}</style><dialog aria-labelledby="t" aria-modal="true"><header><h2 id="t"></h2><button type="button" data-close autofocus><ha-icon icon="mdi:close" aria-hidden="true"></ha-icon></button></header><div class="body"></div><span data-hat-guard tabindex="0" aria-hidden="true"></span></dialog>`;
        root.querySelector('h2').textContent = title ? String(title) : '';
        const close = root.querySelector('[data-close]');
        close.setAttribute('aria-label', pl ? 'Zamknij' : 'Close');
        const card = doc.createElement(tagName);
        card.setConfig(copy(config || {}));
        if (hass) card.hass = hass;
        root.querySelector('.body').append(card);
        this._card = card; this._opener = opener || null; this._host = host || null;
        this._id = Math.random().toString(36).slice(2);
        this._popstate = () => { if (view.history.state?.haToolsFullCard !== this._id) this.close(true); };
        const dialog = root.querySelector('dialog');
        dialog.addEventListener('cancel', event => { event.preventDefault(); this.close(); });
        close.addEventListener('click', () => this.close());
        // Focus trap: Tab after the last control and Shift+Tab before the close
        // button wrap around, so focus never reaches the page or browser chrome.
        // A dialog Home Assistant opens on top (more-info from a row in the
        // full card) keeps its own focus; ours resumes when it closes.
        this._keydown = event => {
          if (event.key !== 'Tab' || event.altKey || event.ctrlKey || event.metaKey) return;
          const chain = activeChain(doc), active = chain[chain.length - 1] || null, inside = chain.includes(this);
          if (!inside && inOtherModal(active, dialog)) return;
          const target = tabTrapTarget({shift:event.shiftKey, inside, active, list:tabbableElements(dialog)});
          if (target) { event.preventDefault(); target.focus(); }
        };
        this._lastFocus = null;
        dialog.addEventListener('focusin', event => { this._lastFocus = event.composedPath()[0] || null; });
        this._dialogClosed = () => setTimeout(() => {
          if (!this._id) return;
          const chain = activeChain(doc), active = chain[chain.length - 1] || null;
          if (chain.includes(this) || inOtherModal(active, dialog)) return;
          (this._lastFocus?.isConnected ? this._lastFocus : close).focus({preventScroll:true});
        }, 0);
        // Navigation from inside the full card leaves the dialog behind.
        this._href = view.location.href;
        this._location = () => { if (view.location.href !== this._href) this.close(true); };
        root.querySelector('[data-hat-guard]').addEventListener('focus', () => close.focus());
        doc.addEventListener('keydown', this._keydown, true);
        view.history.pushState({...(view.history.state || {}), haToolsFullCard:this._id}, '', view.location.href);
        view.addEventListener('popstate', this._popstate);
        view.addEventListener('location-changed', this._location);
        view.addEventListener('dialog-closed', this._dialogClosed);
        dialog.showModal();
        this._setBackground(true);
        if (root.activeElement !== close) close.focus();
        return this;
      }
      // The page behind the modal is inert and hidden from assistive technology
      // while it is open; only what this dialog changed is restored. Mounted in
      // Home Assistant's root, that is the branch holding the page and the
      // opener plus the other body children; HA's own dialogs mounted beside
      // it stay usable, so more-info opened from the full card works.
      _backgroundTargets() {
        const doc = this.ownerDocument, mount = this.parentNode;
        const skip = el => el === this || el.inert || ['script', 'style', 'link', 'template', 'meta'].includes(el.localName);
        if (!mount || mount === doc.body) return [...doc.body.children].filter(el => !skip(el));
        let branch = null;
        for (let n = this._opener; n; n = n.parentNode || n.host) if (n.parentNode === mount) { branch = n; break; }
        return [...[...mount.children].filter(el => !skip(el) && (el === branch || el.localName === 'home-assistant-main')),
          ...[...doc.body.children].filter(el => el !== mount.host && !skip(el))];
      }
      _setBackground(hidden) {
        if (hidden) {
          this._background = [];
          for (const el of this._backgroundTargets()) {
            this._background.push([el, el.getAttribute('aria-hidden')]);
            el.inert = true; el.setAttribute('aria-hidden', 'true');
          }
          return;
        }
        for (const [el, aria] of this._background || []) {
          el.inert = false;
          if (aria === null) el.removeAttribute('aria-hidden'); else el.setAttribute('aria-hidden', aria);
        }
        this._background = [];
      }
      set hass(value) { if (this._card) this._card.hass = value; }
      get card() { return this._card || null; }
      disconnectedCallback() { if (this._id) this.close(true); }
      close(fromHistory = false) {
        if (!this._id) return;
        const doc = this.ownerDocument, view = doc.defaultView, id = this._id;
        this._id = null;
        view.removeEventListener('popstate', this._popstate);
        view.removeEventListener('location-changed', this._location);
        view.removeEventListener('dialog-closed', this._dialogClosed);
        doc.removeEventListener('keydown', this._keydown, true);
        this._setBackground(false);
        this.shadowRoot?.querySelector('dialog')?.close();
        if (!fromHistory && view.history.state?.haToolsFullCard === id) view.history.back();
        this.remove();
        returnTarget(this._opener, this._host)?.focus({preventScroll:true});
        this.dispatchEvent(new view.CustomEvent('closed'));
      }
    });
    return tag;
  }
  const openDialogs = new WeakMap();
  // Native <dialog>.showModal() plus a focus trap and an inert page behind it:
  // Tab wraps inside, Esc and browser back close it, focus returns to the
  // opener, full-screen sheet below 600 px. Forward hass with handle.hass = hass.
  // Mounted where Home Assistant mounts its own dialogs (the home-assistant
  // shadow root; document.body elsewhere), so the frontend events of the full
  // card (hass-more-info, hass-action, show-dialog, hass-notification,
  // context-request ...) reach HA's root listeners on their normal path.
  // The title is the small card's name, then its title, then the tool's name
  // (displayNameFor), then options.title, then the config's title.
  function openFullCardDialog(host, tagName, fullConfig, options = {}) {
    const doc = host.ownerDocument, win = doc.defaultView;
    const current = openDialogs.get(host);
    if (current?.isConnected) return current;
    const element = doc.createElement(defineFullCardDialog(win));
    const ha = doc.querySelector('home-assistant');
    (ha?.shadowRoot || doc.body).append(element);
    const opener = options.opener || host.shadowRoot?.activeElement || host;
    try {
      element.open({tagName, config:fullConfig, hass:options.hass ?? host.hass ?? host._hass,
        title:displayNameFor(host) || options.title || fullConfig?.title, language:options.language ?? (host.hass ?? host._hass)?.language, opener, host});
    } catch (error) { element.remove(); throw error; }
    openDialogs.set(host, element);
    element.addEventListener('closed', () => { if (openDialogs.get(host) === element) openDialogs.delete(host); });
    return element;
  }

  // ---- appearance and small-card rendering --------------------------------
  // Inline custom properties for the .hat-l root. Theme and card-mod users
  // override --ha-tools-* on the card host; defaults produce no overrides.
  function appearanceVars(normalized = {}) {
    const vars = {};
    if (normalized.appearance === 'pill') vars['--hat-l-radius'] = 'var(--ha-tools-card-radius,999px)';
    if (normalized.appearance === 'flat') {
      vars['--hat-l-bg'] = 'var(--ha-tools-card-background,transparent)';
      vars['--hat-l-border'] = 'var(--ha-tools-card-border,none)';
      vars['--hat-l-shadow'] = 'var(--ha-tools-card-box-shadow,none)';
    }
    if (normalized.accent === 'theme') {
      vars['--hat-l-accent'] = 'var(--ha-tools-accent,var(--primary-color,#03a9f4))';
      vars['--hat-l-glyph'] = 'var(--hat-l-accent)';
      vars['--hat-l-tint'] = 'transparent';
    }
    return vars;
  }
  const styleAttr = vars => Object.entries(vars).map(([k, v]) => `${k}:${v}`).join(';');
  const m = METRICS, b = BUTTON;
  const layoutCss = `.hat-l{container-type:inline-size;box-sizing:border-box;min-inline-size:0;block-size:100%;overflow:hidden;font:inherit;color:var(--primary-text-color,#212121);
--hat-l-state:var(--secondary-text-color,#727272);
--hat-l-bg:var(--ha-tools-card-background,var(--ha-card-background,var(--card-background-color,#fff)));
--hat-l-border:var(--ha-tools-card-border,var(--ha-card-border-width,1px) solid var(--ha-card-border-color,var(--divider-color,#e0e0e0)));
--hat-l-radius:var(--ha-tools-card-radius,var(--ha-card-border-radius,12px));
--hat-l-shadow:var(--ha-tools-card-box-shadow,var(--bubble-button-box-shadow,var(--bubble-box-shadow,var(--ha-card-box-shadow,none))));
--hat-l-pill-h:var(--ha-tools-pill-height,${m.row}px);
--hat-l-accent:var(--ha-tools-accent,var(--hat-l-state));
--hat-l-icon-bg:var(--ha-tools-icon-background,var(--bubble-button-icon-background-color,var(--bubble-icon-background-color,var(--secondary-background-color,#e5e5e5))));
--hat-l-glyph:var(--ha-tools-icon-color,var(--bubble-icon-color,var(--primary-text-color,#212121)));
background:var(--hat-l-bg);border:var(--hat-l-border);border-radius:var(--hat-l-radius);box-shadow:var(--hat-l-shadow);display:flex;align-items:center;gap:8px;padding:0 ${m.pad}px}
.hat-l[data-state=ok]{--hat-l-state:var(--success-color,#43a047)}
.hat-l[data-state=warn]{--hat-l-state:var(--warning-color,#ffa600)}
.hat-l[data-state=error]{--hat-l-state:var(--error-color,#db4437)}
.hat-l[data-state=idle]{--hat-l-state:var(--disabled-text-color,var(--secondary-text-color,#727272))}
.hat-l[data-state=warn],.hat-l[data-state=error]{--hat-l-glyph:var(--hat-l-accent)}
.hat-l[data-state=warn]{--hat-l-tint:var(--ha-tools-warn-tint,color-mix(in srgb,var(--hat-l-state) ${STATE_TINT}%,transparent))}
.hat-l[data-state=error]{--hat-l-tint:var(--ha-tools-error-tint,color-mix(in srgb,var(--hat-l-state) ${STATE_TINT}%,transparent))}
.hat-l[data-state=warn],.hat-l[data-state=error]{background:linear-gradient(var(--hat-l-tint),var(--hat-l-tint)),var(--hat-l-bg)}
.hat-l[data-variant=compact][data-state=warn] .hat-l-line,.hat-l[data-variant=compact][data-state=error] .hat-l-line,.hat-l[data-state=warn] .hat-l-summary,.hat-l[data-state=error] .hat-l-summary{color:color-mix(in srgb,var(--primary-text-color,#212121) 80%,transparent)}
.hat-l[data-variant=button]{block-size:var(--hat-l-pill-h)}
.hat-l-main{flex:1 1 auto;min-inline-size:0;display:flex;align-items:center;gap:${b.textGap}px;align-self:stretch;cursor:pointer;border-radius:inherit;outline:none;-webkit-tap-highlight-color:transparent;user-select:none}
.hat-l-main:focus-visible,.hat-l button:focus-visible{outline:2px solid var(--primary-color,#03a9f4);outline-offset:-2px}
.hat-l-icon{flex:none;display:grid;place-items:center;inline-size:${m.icon}px;block-size:${m.icon}px;border-radius:50%;color:var(--hat-l-accent);background:color-mix(in srgb,var(--hat-l-accent) 18%,transparent);--mdc-icon-size:22px}
.hat-l-text{flex:1 1 auto;min-inline-size:0;display:grid}
.hat-l-name,.hat-l-line,.hat-l-secondary{overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-inline-size:0}
.hat-l-name{font-size:14px;line-height:${m.line}px;font-weight:500}
.hat-l-line{font-size:12px;line-height:${m.small}px;color:var(--secondary-text-color,#727272)}
.hat-l-value{font-weight:600;color:var(--primary-text-color,#212121)}
.hat-l[data-variant=button] .hat-l-icon,.hat-l[data-variant=tile] .hat-l-icon{inline-size:${b.icon}px;block-size:${b.icon}px;--mdc-icon-size:${b.glyph}px;color:var(--hat-l-glyph);background:var(--hat-l-icon-bg)}
.hat-l[data-variant=button] .hat-l-text,.hat-l[data-variant=tile] .hat-l-text{padding-inline-end:${b.end - m.pad}px}
.hat-l[data-variant=button] .hat-l-name,.hat-l[data-variant=tile] .hat-l-name{font-size:${b.name}px;line-height:${b.line}px;font-weight:600}
.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{font-size:${b.state}px;line-height:${b.line}px;color:var(--primary-text-color,#212121);opacity:${b.stateOpacity}}
.hat-l[data-variant=button] .hat-l-value,.hat-l[data-variant=tile] .hat-l-value{font-weight:400;color:inherit}
.hat-l-line .hat-l-secondary::before{content:" · "}
.hat-l-actions{flex:none;display:flex;flex-wrap:nowrap;gap:4px;min-inline-size:0}
.hat-l-actions button{display:inline-flex;align-items:center;justify-content:center;gap:6px;block-size:${m.action}px;min-inline-size:${m.action}px;padding:0 8px;border:0;border-radius:var(--ha-tools-action-radius,999px);background:color-mix(in srgb,var(--hat-l-accent) 14%,transparent);color:var(--primary-text-color,#212121);font:inherit;font-size:13px;cursor:pointer;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;--mdc-icon-size:20px}
.hat-l-actions button:disabled{opacity:.5;cursor:default}
.hat-l[data-variant=button] .hat-l-actions button{padding:0;inline-size:${m.action}px;border-radius:50%}
.hat-l[data-variant=button] .hat-l-action-label{display:none}
.hat-l[data-variant=compact]{display:grid;grid-template-columns:minmax(0,1fr);align-content:start;gap:${m.lineGap}px;padding:${m.pad}px}
.hat-l[data-variant=compact] .hat-l-main{align-self:auto;block-size:${m.icon}px}
.hat-l[data-variant=compact] .hat-l-text{grid-template-columns:minmax(0,1fr) auto;column-gap:8px;align-items:baseline}
.hat-l[data-variant=compact] .hat-l-line{font-size:14px;line-height:${m.line}px;text-align:end}
.hat-l-summary{font-size:13px;line-height:${m.line}px;color:var(--secondary-text-color,#727272);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hat-l-notice{margin:0;font-size:13px;line-height:${m.line}px;color:var(--primary-text-color,#212121);white-space:normal;overflow-wrap:anywhere;min-inline-size:0}
.hat-l[data-variant=compact] .hat-l-actions button{flex:1 1 0;min-inline-size:0}
.hat-l[data-variant=compact] .hat-l-actions[data-hat-reserved]{block-size:${m.action}px}
@container (max-width:239px){.hat-l[data-variant=button] .hat-l-actions,.hat-l[data-variant=tile] .hat-l-actions,.hat-l[data-variant=button] .hat-l-line .hat-l-secondary,.hat-l[data-variant=tile] .hat-l-line .hat-l-secondary{display:none}.hat-l-action-label{display:none}}
@container (max-width:140px){.hat-l-name,.hat-l-line .hat-l-secondary,.hat-l[data-variant=button] .hat-l-actions,.hat-l[data-variant=tile] .hat-l-actions{display:none}.hat-l-main{gap:6px}.hat-l[data-variant=button] .hat-l-icon,.hat-l[data-variant=tile] .hat-l-icon{inline-size:${m.icon}px;block-size:${m.icon}px;--mdc-icon-size:22px}.hat-l[data-variant=button] .hat-l-text,.hat-l[data-variant=tile] .hat-l-text{padding-inline-end:0}.hat-l[data-variant=button] .hat-l-line,.hat-l[data-variant=tile] .hat-l-line{line-height:${m.small}px}}
@container (max-width:90px){.hat-l-icon{display:none}}`;

  function sanitizeSummary(summary = {}) {
    const text = value => value == null ? '' : typeof value === 'string' ? value : typeof value === 'number' && Number.isFinite(value) ? String(value) : '';
    return {
      icon: typeof summary.icon === 'string' && ICON.test(summary.icon) ? summary.icon : 'mdi:information-outline',
      name: text(summary.name), value: text(summary.value), secondary: text(summary.secondary), notice: text(summary.notice),
      state: STATES.includes(summary.state) ? summary.state : 'idle',
      actions: (Array.isArray(summary.actions) ? summary.actions : []).filter(a => a && typeof a.id === 'string' && a.id)
        .map(a => ({id:a.id, label:text(a.label) || a.id, icon:typeof a.icon === 'string' && ICON.test(a.icon) ? a.icon : '', disabled:a.disabled === true})),
    };
  }
  // Renders the button / tile / compact surface from one tool summary.
  // `esc` must escape & < > " ' (the tool's own HTML escaper). The
  // [data-hat-open] element is role=button tabindex=0: the consumer binds
  // bindCardActions() (click, hold, double tap, Enter and Space) to it, and
  // delegated clicks on [data-hat-action] buttons run quick actions.
  function renderSummary(normalized, summary, esc) {
    if (typeof esc !== 'function') throw new TypeError('renderSummary needs an HTML escape function');
    const n = normalized || {}, s = sanitizeSummary(summary);
    const variant = ['button', 'tile', 'compact'].includes(n.variant) ? n.variant : 'tile';
    const icon = typeof n.icon === 'string' && ICON.test(n.icon) ? n.icon : s.icon;
    const name = typeof n.name === 'string' && n.name ? n.name : s.name;
    // Dialog title: the card's name, then its title, then the tool's name.
    const title = (typeof n.title === 'string' || typeof n.title === 'number') ? String(n.title) : '';
    const dialogName = typeof n.name === 'string' && n.name ? n.name : title || s.name;
    const showIcon = n.show_icon !== false, showName = n.show_name !== false, showState = n.show_state !== false;
    const limit = variant === 'tile' ? 1 : MAX_QUICK_ACTIONS;
    const allowed = Array.isArray(n.quick_actions) ? n.quick_actions : null;
    const actions = (allowed ? allowed.map(id => s.actions.find(a => a.id === id)).filter(Boolean) : s.actions).slice(0, limit);
    const spoken = [name, s.value, s.secondary].filter(Boolean).join(', ');
    const style = styleAttr(appearanceVars(n));
    const compact = variant === 'compact', tip = text => compact && text ? ` title="${esc(text)}"` : '';
    const line = showState && (s.value || s.secondary) ? `<span class="hat-l-line"${tip(s.value)}>${s.value ? `<span class="hat-l-value">${esc(s.value)}</span>` : ''}${s.secondary && variant !== 'compact' ? `<span class="hat-l-secondary">${esc(s.secondary)}</span>` : ''}</span>` : '';
    const main = `<div class="hat-l-main" role="button" tabindex="0" data-hat-open data-hat-name="${esc(dialogName)}" aria-label="${esc(spoken || name || icon)}">`
      + (showIcon ? `<span class="hat-l-icon" aria-hidden="true"><ha-icon icon="${esc(icon)}"></ha-icon></span>` : '')
      + `<span class="hat-l-text">${showName && name ? `<span class="hat-l-name" title="${esc(name)}">${esc(name)}</span>` : ''}${line}</span></div>`;
    const summaryRow = variant === 'compact' && showState && s.secondary ? `<div class="hat-l-summary"${tip(s.secondary)}>${esc(s.secondary)}</div>` : '';
    // Compact only: the notice wraps (whole text visible); button and tile keep it in the tool's tooltip.
    const noticeRow = compact && s.notice ? `<p class="hat-l-notice" role="status">${esc(s.notice)}</p>` : '';
    const buttons = actions.length ? `<div class="hat-l-actions">${actions.map(a => `<button type="button" data-hat-action="${esc(a.id)}" aria-label="${esc(a.label)}"${variant === 'button' || compact ? ` title="${esc(a.label)}"` : ''}${a.disabled ? ' disabled' : ''}>${a.icon ? `<ha-icon icon="${esc(a.icon)}" aria-hidden="true"></ha-icon>` : ''}<span class="hat-l-action-label">${esc(a.label)}</span></button>`).join('')}</div>`
      : compact && Array.isArray(n.quick_actions) && n.quick_actions.length ? '<div class="hat-l-actions" data-hat-reserved aria-hidden="true"></div>' : '';
    return `<div class="hat-l" data-variant="${variant}" data-appearance="${esc(APPEARANCES.includes(n.appearance) ? n.appearance : 'card')}" data-state="${s.state}"${style ? ` style="${esc(style)}"` : ''}>${main}${summaryRow}${noticeRow}${buttons}</div>`;
  }
  // The original DB1 tile API: one value, one secondary line, one action.
  function tileMarkup({icon, name, value, secondary, state, actionLabel} = {}, esc) {
    return renderSummary({variant:'tile'}, {icon, name, value, secondary, state, actions:actionLabel ? [{id:'primary', label:actionLabel}] : []}, esc);
  }
  // Calls spec.summary(hass, normalized) and renders it; a throwing summary
  // renders an idle surface instead of breaking the dashboard.
  function renderCardSummary(spec, hass, normalized, esc) {
    let summary;
    try { summary = typeof spec?.summary === 'function' ? spec.summary(hass, normalized) : null; } catch (_) { summary = null; }
    return renderSummary(normalized, summary || {state:'idle'}, esc);
  }

  // ---- editor ---------------------------------------------------------------
  const LABELS = {
    title:['Title', 'Tytuł'], variant:['Card size', 'Rozmiar karty'], appearance_group:['Appearance', 'Wygląd'],
    interactions_group:['Interactions', 'Interakcje'], content_group:['Content', 'Zawartość'],
    appearance:['Style', 'Styl'], accent:['Colour', 'Kolor'], icon:['Icon', 'Ikona'], name:['Name', 'Nazwa'],
    show_icon:['Show icon', 'Pokaż ikonę'], show_name:['Show name', 'Pokaż nazwę'], show_state:['Show state', 'Pokaż stan'],
    show_header:['Show header', 'Pokaż nagłówek'], show_help:['Show help', 'Pokaż pomoc'], show_support:['Show support (administrator)', 'Pokaż wsparcie (administrator)'],
    tap_target:['Tap action', 'Akcja dotknięcia'], hold_action:['Hold action', 'Akcja przytrzymania'], double_tap_action:['Double tap action', 'Akcja podwójnego dotknięcia'],
    tap_entity:['Entity for details', 'Encja do szczegółów'], navigation_path:['Navigation path', 'Ścieżka widoku'],
    tabs:['Visible tabs', 'Widoczne zakładki'], default_tab:['First tab', 'Pierwsza zakładka'], quick_actions:['Quick actions (max 3)', 'Szybkie akcje (maks. 3)'],
  };
  const OPTION_LABELS = {
    button:['Button', 'Przycisk'], tile:['Tile', 'Kafelek'], compact:['Compact', 'Kompaktowa'], full:['Full', 'Pełna'],
    card:['Card', 'Karta'], flat:['Flat (no background)', 'Płaska (bez tła)'], pill:['Pill', 'Pigułka'],
    state:['By state', 'Według stanu'], theme:['Theme colour', 'Kolor motywu'],
    none:['Nothing', 'Nic'], 'more-info':['Entity details', 'Szczegóły encji'], navigate:['Open view', 'Otwórz widok'],
  };
  const OPTION_LABEL_FULL_ACTION = ['Open full card', 'Otwórz pełną kartę'];
  function editorLabels(language = 'en') {
    const i = String(language).startsWith('pl') ? 1 : 0;
    return Object.fromEntries(Object.entries(LABELS).map(([k, v]) => [k, v[i]]));
  }
  // ha-form schema. Pass {config} to hide fields that do not apply (entity
  // only for more-info, path only for navigate); omit it for the full list.
  function editorSchema(spec = {}, options = {}) {
    const s = checkSpec(spec), language = options.language || 'en', i = String(language).startsWith('pl') ? 1 : 0;
    const config = options.config, opt = id => ({value:id, label:OPTION_LABELS[id][i]});
    const action = id => id === 'full' ? {value:'full', label:OPTION_LABEL_FULL_ACTION[i]} : opt(id);
    const select = (ids, make = opt, extra = {}) => ({select:{mode:'dropdown', options:ids.map(make), ...extra}});
    const kinds = config ? ['tap_target', 'hold_action', 'double_tap_action'].map(k => typeof config[k] === 'string' ? config[k] : config[k]?.action) : null;
    const content = [{name:'title', selector:{text:{}}}];
    if (s.tabs.length) {
      const tabOptions = s.tabs.map(id => ({value:id, label:label(spec.tabLabels?.[id] ?? id, language)}));
      const visible = config && Array.isArray(config.tabs) && config.tabs.length ? tabOptions.filter(o => config.tabs.includes(o.value)) : tabOptions;
      content.push({name:'tabs', selector:{select:{multiple:true, mode:'list', options:tabOptions}}}, {name:'default_tab', selector:{select:{mode:'dropdown', options:visible}}});
    }
    for (const [key, scope] of Object.entries(spec.scope || {})) {
      const selector = scope.selector === 'entity' ? {entity:{multiple:!!scope.multiple, ...(scope.domain ? {filter:{domain:scope.domain}} : {})}}
        : scope.selector === 'area' ? {area:{multiple:!!scope.multiple}}
          : scope.selector === 'select' ? {select:{multiple:!!scope.multiple, mode:'dropdown', options:scope.options.map(o => typeof o === 'object' ? {value:o.value, label:label(o.label ?? o.value, language)} : {value:o, label:String(o)})}}
            : {text:{}};
      content.push({name:key, selector});
    }
    if (s.quick.length) content.push({name:'quick_actions', selector:{select:{multiple:true, mode:'list', options:s.quick.map(a => ({value:a.id, label:label(a.label ?? a.id, language)}))}}});
    content.push({name:'show_header', selector:{boolean:{}}}, {name:'show_help', selector:{boolean:{}}}, {name:'show_support', selector:{boolean:{}}});
    const appearance = [
      {name:'appearance', selector:select(APPEARANCES)}, {name:'accent', selector:select(ACCENTS)},
      {name:'icon', selector:{icon:{}}}, {name:'name', selector:{text:{}}},
      {name:'show_icon', selector:{boolean:{}}}, {name:'show_name', selector:{boolean:{}}}, {name:'show_state', selector:{boolean:{}}},
    ];
    const interactions = [
      {name:'tap_target', selector:select(TAP_KINDS, action)},
      {name:'hold_action', selector:select(GESTURE_KINDS, action)},
      {name:'double_tap_action', selector:select(GESTURE_KINDS, action)},
    ];
    if (!kinds || kinds.includes('more-info')) interactions.push({name:'tap_entity', selector:{entity:{}}});
    if (!kinds || kinds.includes('navigate')) interactions.push({name:'navigation_path', selector:{navigation:{}}});
    return [
      {name:'variant', selector:select(s.variants)},
      {name:'content_group', type:'expandable', flatten:true, schema:content},
      {name:'appearance_group', type:'expandable', flatten:true, schema:appearance},
      {name:'interactions_group', type:'expandable', flatten:true, schema:interactions},
    ];
  }
  const fieldNames = schema => schema.flatMap(item => item.type === 'expandable' ? fieldNames(item.schema) : [item.name]);
  // HA getConfigForm() result (HA 2025.2+): {schema, computeLabel, assertConfig}.
  function configForm(spec = {}, options = {}) {
    const labels = editorLabels(options.language);
    return {schema:editorSchema(spec, options), computeLabel:item => labels[item.name] ?? item.name,
      assertConfig:config => { normalizeCardLayoutConfig(config, spec); }};
  }
  // Applies an ha-form value-changed value to the stored config and removes
  // every DB1 key that equals its default, so YAML stays minimal. Keys the
  // form does not own (type, tool options, unknown legacy keys) are kept.
  function mergeEditorValue(config = {}, value = {}, spec = {}) {
    const s = checkSpec(spec), out = {...config}, owned = fieldNames(editorSchema(spec));
    for (const key of owned) {
      if (own(value, key) && value[key] !== undefined && value[key] !== null && value[key] !== '') out[key] = copy(value[key]);
      else delete out[key];
    }
    for (const [key, item] of Object.entries(value)) if (!owned.includes(key) && item !== undefined) out[key] = copy(item);
    // A chosen size wins over legacy compact:true at render time, so compact is kept:
    // clearing the size brings the card back to its earlier layout. Only a pure
    // alias (variant compact on a tool without legacy compact rendering) is dropped.
    if (out.variant === 'compact' && !spec.legacyCompact) delete out.compact;
    for (const key of [...BOOLEANS, 'appearance', 'accent', 'tap_target', 'hold_action', 'double_tap_action']) if (own(out, key) && out[key] === s.defaults[key]) delete out[key];
    const kinds = ['tap_target', 'hold_action', 'double_tap_action'].map(k => typeof out[k] === 'string' ? out[k] : out[k]?.action ?? (k === 'tap_target' ? 'full' : 'none'));
    if (!kinds.includes('more-info')) delete out.tap_entity;
    if (!kinds.includes('navigate')) delete out.navigation_path;
    if (s.tabs.length) {
      const visible = Array.isArray(out.tabs) && out.tabs.length ? out.tabs : s.tabs;
      if (Array.isArray(out.tabs) && (!out.tabs.length || (out.tabs.length === s.tabs.length && out.tabs.every((id, n) => id === s.tabs[n])))) delete out.tabs;
      if (own(out, 'default_tab') && (out.default_tab === defaultTabFor(spec, visible) || !visible.includes(out.default_tab))) delete out.default_tab;
    }
    if (Array.isArray(out.quick_actions)) {
      const fallback = defaultQuickActions(s);
      if (out.quick_actions.length === fallback.length && out.quick_actions.every((id, n) => id === fallback[n])) delete out.quick_actions;
    }
    for (const key of Object.keys(spec.scope || {})) if (Array.isArray(out[key]) && !out[key].length) delete out[key];
    return out;
  }

  // ---- missing entities -----------------------------------------------------
  // Entities named in the card's own YAML: tap_entity and the entity of a
  // more-info tap, hold or double tap. Statistic ids and tool options are the
  // tool's business. Keys are config paths ('tap_entity', 'hold_action.entity').
  const ENTITY_REF_LABEL = {tap_entity:'tap_entity', 'tap_target.entity':'tap_target', 'hold_action.entity':'hold_action', 'double_tap_action.entity':'double_tap_action'};
  function entityRefs(raw) {
    const out = [], c = raw && typeof raw === 'object' ? raw : {};
    const add = (key, id) => { id = typeof id === 'string' ? id.trim() : ''; if (ENTITY_ID.test(id) && !out.some(ref => ref.id === id)) out.push({key, id}); };
    add('tap_entity', c.tap_entity);
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) if (c[key] && typeof c[key] === 'object' && !Array.isArray(c[key])) add(`${key}.entity`, c[key].entity);
    return out;
  }
  // Nothing is reported before Home Assistant has sent its states.
  function missingEntities(raw, hass) {
    const states = hass?.states;
    if (!states || typeof states !== 'object') return [];
    let loaded = false; for (const _ in states) { loaded = true; break; }
    return loaded ? entityRefs(raw).filter(ref => !own(states, ref.id)) : [];
  }
  // {short, line, long}: short heading, line for a button or tile, long text for
  // the tooltip, the spoken label, Compact's notice and the full card. Each id is
  // followed by the editor's label of its field in the user's language.
  function missingEntityNotice(missing, options = {}) {
    const list = Array.isArray(missing) ? missing.filter(ref => ref && typeof ref.id === 'string') : [];
    const i = String(options.language || 'en').startsWith('pl') ? 1 : 0, t = (en, pl) => i ? pl : en;
    const many = list.length > 1;
    const short = many ? t('Entities not found', 'Nie znaleziono encji') : t('Entity not found', 'Nie znaleziono encji');
    const line = many ? t('Missing entities', 'Brak encji') : t('Missing entity', 'Brak encji');
    const field = key => { const text = LABELS[ENTITY_REF_LABEL[key]]?.[i]; return text ? text.charAt(0).toLocaleLowerCase(i ? 'pl' : 'en') + text.slice(1) : ''; };
    const names = list.map(ref => field(ref.key) ? `${ref.id} (${field(ref.key)})` : ref.id).join(', ');
    const help = options.admin === true
      ? t('Edit this card and choose an existing entity in the visual editor, or correct the entity id in YAML.', 'Edytuj tę kartę i wybierz istniejącą encję w edytorze wizualnym albo popraw identyfikator encji w YAML.')
      : t('Ask an administrator to update this card.', 'Poproś administratora o aktualizację tej karty.');
    return {short, line, long:`${short}: ${names}. ${many ? t('They may have been renamed or removed.', 'Mogły zostać przemianowane lub usunięte.') : t('It may have been renamed or removed.', 'Mogła zostać przemianowana lub usunięta.')} ${help}`};
  }

  // ---- registration -------------------------------------------------------
  // A resource loaded twice (HACS + manual, two dashboards) must not throw.
  function registerCardOnce(win, tag, ctor, customCardEntry) {
    let defined = false, listed = false;
    if (!win.customElements.get(tag)) { win.customElements.define(tag, ctor); defined = true; }
    if (customCardEntry) {
      if (!Array.isArray(win.customCards)) win.customCards = [];
      if (!win.customCards.some(card => card && card.type === customCardEntry.type)) { win.customCards.push({...customCardEntry}); listed = true; }
    }
    return {defined, listed};
  }

  return {
    VERSION:LAYOUT_VERSION, VARIANTS, METRICS, BUTTON_METRICS:copy(BUTTON), GRID:copy(GRID), DIALOG_TAG, DIALOG_REVISION, layoutCss, tileCss:layoutCss,
    normalizeCardLayoutConfig, cardGridOptions, cardSize, estimateRows,
    tapAction, fireTapAction, bindCardActions, fullConfigFor, showTitle, displayNameFor, defineFullCardDialog, openFullCardDialog, tabbableElements, tabTrapTarget, returnTarget,
    appearanceVars, renderSummary, renderCardSummary, tileMarkup,
    editorSchema, editorLabels, configForm, mergeEditorValue, registerCardOnce,
    entityRefs, missingEntities, missingEntityNotice,
  };
}
// HA_CARD_LAYOUT_END

// v5.0: persistent application data is integration-backed rather than browser-global.
// Persistent application data lives in HA's `custom_sentences/<lang>/` files,
// managed by the bundled Python integration over the WebSocket API.


/* ===== HA Tools split — inline shared infrastructure ===== */
// Bento Design System CSS (inline copy — keeps tool standalone)
const HA_SENTENCE_MANAGER_BENTO_CSS = `
/* ═══════════════════════════════════════════════
   HA Tools — Bento Design System v2.0 (Premium)
   ═══════════════════════════════════════════════ */

/* fonts: system stack — no CDN */
/* keyboard a11y */
:focus-visible { outline: 2px solid var(--bento-primary, #6366f1); outline-offset: 2px; border-radius: 3px; }
:host {
  /* Brand palette — diamond top, gradient-friendly */
  --bento-primary: #6366f1;
  --bento-primary-2: #8b5cf6;
  --bento-primary-3: #ec4899;
  --bento-primary-hover: #4f46e5;
  --bento-primary-light: rgba(99, 102, 241, 0.08);
  --bento-primary-glow: rgba(99, 102, 241, 0.35);
  --bento-success: #10B981;
  --bento-success-light: rgba(16, 185, 129, 0.10);
  --bento-success-border: rgba(16, 185, 129, 0.25);
  --bento-error: #EF4444;
  --bento-error-light: rgba(239, 68, 68, 0.10);
  --bento-error-border: rgba(239, 68, 68, 0.25);
  --bento-warning: #F59E0B;
  --bento-warning-light: rgba(245, 158, 11, 0.10);
  --bento-warning-border: rgba(245, 158, 11, 0.25);
  --bento-info: #06b6d4;
  --bento-info-light: rgba(6, 182, 212, 0.10);
  --bento-info-border: rgba(6, 182, 212, 0.25);

  /* Theme */
  --bento-bg:     var(--primary-background-color, #fafaf9);
  --bento-bg-2:   var(--card-background-color, #f5f5f4);
  --bento-card:   var(--card-background-color, #ffffff);
  --bento-glass:  rgba(255, 255, 255, 0.7);
  --bento-border: var(--divider-color, #e7e5e4);
  --bento-border-strong: rgba(0, 0, 0, 0.08);
  --bento-text:           var(--primary-text-color,   #0c0a09);
  --bento-text-secondary: var(--secondary-text-color, #57534e);
  --bento-text-muted:     var(--disabled-text-color,  #a8a29e);

  /* Radii */
  --bento-radius-xs: 8px;
  --bento-radius-sm: 12px;
  --bento-radius-md: 18px;
  --bento-radius-lg: 24px;
  --bento-radius-pill: 999px;

  /* Shadows — modern, layered */
  --bento-shadow-sm: 0 1px 2px rgba(0,0,0,0.04), 0 1px 3px rgba(0,0,0,0.02);
  --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.05), 0 2px 6px rgba(0,0,0,0.03);
  --bento-shadow-lg: 0 24px 48px -12px rgba(0,0,0,0.10), 0 12px 24px -8px rgba(0,0,0,0.05);
  --bento-shadow-glow: 0 0 0 1px rgba(99,102,241,0.15), 0 8px 32px -8px rgba(99,102,241,0.25);

  /* Gradients */
  --bento-grad-primary: linear-gradient(135deg, #6366f1, #8b5cf6);
  --bento-grad-rainbow: linear-gradient(135deg, #6366f1 0%, #8b5cf6 50%, #ec4899 100%);
  --bento-grad-success: linear-gradient(135deg, #10b981, #34d399);
  --bento-grad-error:   linear-gradient(135deg, #ef4444, #f87171);
  --bento-grad-warning: linear-gradient(135deg, #f59e0b, #fbbf24);

  /* Motion */
  --bento-trans-fast: 0.15s cubic-bezier(0.4, 0, 0.2, 1);
  --bento-trans:      0.25s cubic-bezier(0.4, 0, 0.2, 1);
  --bento-trans-slow: 0.4s cubic-bezier(0.4, 0, 0.2, 1);

  /* Typography */
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  font-feature-settings: "cv11" 1, "ss01" 1;
  letter-spacing: -0.01em;
  display: block;
  color: var(--bento-text);
  -webkit-font-smoothing: antialiased;
  -moz-osx-font-smoothing: grayscale;
}

/* ── Dark mode ───────────────────────────────── */
:host(.bento-dark) {
    --bento-bg:     var(--primary-background-color, #0a0a0f);
    --bento-bg-2:   var(--card-background-color,    #111119);
    --bento-card:   var(--card-background-color,    #16161f);
    --bento-glass:  rgba(22, 22, 31, 0.7);
    --bento-border: var(--divider-color,            #27272f);
    --bento-border-strong: rgba(255, 255, 255, 0.08);
    --bento-text:           var(--primary-text-color,   #fafaf9);
    --bento-text-secondary: var(--secondary-text-color, #d6d3d1);
    --bento-text-muted:     var(--disabled-text-color,  #78716c);
    --bento-primary:        #818cf8;
    --bento-primary-2:      #a78bfa;
    --bento-primary-3:      #f472b6;
    --bento-primary-light:  rgba(129, 140, 248, 0.12);
    --bento-primary-glow:   rgba(129, 140, 248, 0.45);
    --bento-success: #34d399;
    --bento-success-light:  rgba(52, 211, 153, 0.12);
    --bento-success-border: rgba(52, 211, 153, 0.30);
    --bento-error:   #f87171;
    --bento-error-light:    rgba(248, 113, 113, 0.12);
    --bento-error-border:   rgba(248, 113, 113, 0.30);
    --bento-warning: #fbbf24;
    --bento-warning-light:  rgba(251, 191, 36, 0.12);
    --bento-warning-border: rgba(251, 191, 36, 0.30);
    --bento-info:    #22d3ee;
    --bento-info-light:     rgba(34, 211, 238, 0.12);
    --bento-info-border:    rgba(34, 211, 238, 0.30);
    --bento-shadow-sm: 0 1px 2px rgba(0,0,0,0.4);
    --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.4), 0 2px 6px rgba(0,0,0,0.2);
    --bento-shadow-lg: 0 24px 48px -12px rgba(0,0,0,0.6), 0 12px 24px -8px rgba(0,0,0,0.3);
    --bento-shadow-glow: 0 0 0 1px rgba(129,140,248,0.2), 0 8px 32px -8px rgba(129,140,248,0.5);
    --bento-grad-primary: linear-gradient(135deg, #818cf8, #a78bfa);
    --bento-grad-rainbow: linear-gradient(135deg, #818cf8, #a78bfa 50%, #f472b6);
    color-scheme: dark !important;
  }
:host(.bento-dark) .card, :host(.bento-dark) .card-container, :host(.bento-dark) .main-card, :host(.bento-dark) .panel-card {
    background: var(--bento-card) !important; color: var(--bento-text) !important; border-color: var(--bento-border) !important;
  }
:host(.bento-dark) input, :host(.bento-dark) select, :host(.bento-dark) textarea { background: var(--bento-bg-2); color: var(--bento-text); border-color: var(--bento-border); }
:host(.bento-dark) table th { background: var(--bento-bg-2); color: var(--bento-text-secondary); border-color: var(--bento-border); }
:host(.bento-dark) table td { color: var(--bento-text); border-color: var(--bento-border); }
:host(.bento-dark) pre, :host(.bento-dark) code { background: #1e1e2e !important; color: #e2e8f0 !important; }

/* ── Reset & motion preferences ──────────────── */
* { box-sizing: border-box; }
@media (prefers-reduced-motion: reduce) { * { animation-duration: 0s !important; transition-duration: 0s !important; } }

/* ── Main Card Wrapper ───────────────────────── */
.card {
  background: var(--bento-card);
  border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-md);
  box-shadow: var(--bento-shadow-md);
  color: var(--bento-text);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  position: relative;
  transition: box-shadow var(--bento-trans), border-color var(--bento-trans);
}

/* ── Header ──────────────────────────────────── */
.header {
  padding: 20px 24px 0;
  display: flex; align-items: center; gap: 12px;
}
.header-icon { font-size: 24px; }
.header-title {
  font-size: 18px; font-weight: 700; letter-spacing: -0.02em;
  color: var(--bento-text);
}
.header-badge {
  margin-left: auto;
  background: var(--bento-grad-primary); color: #fff;
  font-size: 11px; padding: 4px 10px; border-radius: var(--bento-radius-pill);
  font-weight: 700; letter-spacing: 0.04em; text-transform: uppercase;
  box-shadow: 0 4px 14px -2px var(--bento-primary-glow);
}
.content { padding: 20px 24px 24px; }

/* ── Tabs (modern pill style) ────────────────── */
.tabs, .tab-bar, .tab-nav, .tab-header {
  display: flex !important; gap: 4px !important;
  padding: 4px !important;
  background: var(--bento-bg-2) !important;
  border-radius: var(--bento-radius-pill) !important;
  margin-bottom: 20px !important;
  overflow: visible !important;
  -webkit-overflow-scrolling: touch !important;
  flex-wrap: wrap !important; border-bottom: 0 !important;
  width: 100%; max-width: 100%; box-sizing: border-box;
}
.tab, .tab-btn, .tab-button, .dtab {
  padding: 8px 16px !important;
  border: none !important; background: transparent !important; cursor: pointer !important;
  font-size: 13px !important; font-weight: 600 !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif !important;
  color: var(--bento-text-secondary) !important;
  border-radius: var(--bento-radius-pill) !important;
  margin-bottom: 0 !important;
  transition: all var(--bento-trans) !important;
  white-space: normal !important; flex: 1 1 auto !important; text-align: center !important; min-height: 44px !important;
  letter-spacing: -0.005em !important;
}
.tab:hover, .tab-btn:hover, .tab-button:hover, .dtab:hover {
  color: var(--bento-text) !important;
  background: var(--bento-card) !important;
}
.tab.active, .tab-btn.active, .tab-button.active, .dtab.active {
  background: var(--bento-card) !important;
  color: var(--bento-primary) !important;
  box-shadow: var(--bento-shadow-sm) !important;
  font-weight: 700 !important;
}
.tab-content { display: block; }
.tab-content.active { animation: bentoFadeIn 0.35s cubic-bezier(0.4, 0, 0.2, 1); }
@keyframes bentoFadeIn {
  from { opacity: 0; transform: translateY(8px); }
  to   { opacity: 1; transform: translateY(0); }
}

/* ── Stat / KPI cards (premium) ──────────────── */
.stat-card, .stat-item, .metric-card, .kpi-card {
  background: var(--bento-bg-2) !important;
  border: 1px solid var(--bento-border) !important;
  border-radius: var(--bento-radius-sm) !important;
  padding: 18px !important;
  text-align: left !important;
  transition: transform var(--bento-trans), box-shadow var(--bento-trans), border-color var(--bento-trans);
  position: relative; overflow: hidden;
}
.stat-card::before, .metric-card::before, .kpi-card::before {
  content: ""; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;
  background: var(--bento-grad-primary);
  opacity: 0; transition: opacity var(--bento-trans);
}
.stat-card:hover, .stat-item:hover, .metric-card:hover, .kpi-card:hover {
  transform: translateY(-2px); box-shadow: var(--bento-shadow-lg); border-color: var(--bento-primary-light);
}
.stat-card:hover::before, .metric-card:hover::before, .kpi-card:hover::before { opacity: 1; }
.stat-icon { font-size: 22px; margin-bottom: 6px; opacity: 0.85; }
.stat-value, .stat-val, .metric-value, .kpi-val {
  font-size: 26px; font-weight: 800; line-height: 1.1;
  letter-spacing: -0.02em; color: var(--bento-text);
  font-feature-settings: "tnum" 1;
}
.stat-label, .stat-lbl, .metric-label, .kpi-lbl {
  font-size: 11px; color: var(--bento-text-secondary);
  margin-top: 4px; text-transform: uppercase; letter-spacing: 0.06em; font-weight: 600;
}
.stat-num {
  font-size: 24px; font-weight: 800; color: var(--bento-primary);
  font-feature-settings: "tnum" 1; letter-spacing: -0.02em;
}
.stat-sub { font-size: 12px; color: var(--bento-text-muted); font-weight: 500; }

/* ── Overview grid ───────────────────────────── */
.overview-grid, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid {
  display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr));
  gap: 12px; margin-bottom: 20px;
}

/* ── Section headers ─────────────────────────── */
.section-header, .section-title {
  display: flex; align-items: center; justify-content: space-between;
  position: relative; padding-left: 12px;
  font-size: 12px; font-weight: 700; color: var(--bento-text-secondary);
  text-transform: uppercase; letter-spacing: 0.08em;
  margin: 16px 0 10px;
}
.section-header::before, .section-title::before {
  content: ""; width: 4px; height: 4px; border-radius: 50%; background: var(--bento-primary);
  position: absolute; left: 0; top: 50%; transform: translateY(-50%); flex-shrink: 0;
}

/* ── Loading / Empty / Info ──────────────────── */
.loading-bar {
  height: 3px; border-radius: var(--bento-radius-pill);
  background: linear-gradient(90deg, var(--bento-primary), var(--bento-primary-2), transparent);
  background-size: 200% 100%;
  animation: bentoLoad 1.5s linear infinite; margin-bottom: 12px;
}
@keyframes bentoLoad { 0% { background-position: 200% 0; } 100% { background-position: -200% 0; } }

.empty-state, .no-data, .no-results {
  text-align: center; color: var(--bento-text-secondary);
  padding: 40px 20px; font-size: 14px;
  background: var(--bento-bg-2); border-radius: var(--bento-radius-md);
  border: 1px dashed var(--bento-border);
}
.info-note, .tip-box {
  font-size: 13px; color: var(--bento-text-secondary);
  background: var(--bento-primary-light);
  border-radius: var(--bento-radius-sm); padding: 12px 14px;
  border-left: 3px solid var(--bento-primary); margin-top: 12px;
  line-height: 1.55;
}
.last-updated {
  font-size: 11px; color: var(--bento-text-muted);
  text-align: right; margin-top: 12px; font-feature-settings: "tnum" 1;
}

/* ── Buttons (premium) ───────────────────────── */
.refresh-btn {
  background: var(--bento-bg-2); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-pill); padding: 6px 14px;
  font-size: 12px; color: var(--bento-text-secondary);
  cursor: pointer; font-weight: 600; transition: all var(--bento-trans);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
}
.refresh-btn:hover {
  background: var(--bento-card); color: var(--bento-primary);
  border-color: var(--bento-primary); transform: translateY(-1px);
  box-shadow: var(--bento-shadow-sm);
}
.toggle-btn, .action-btn {
  background: var(--bento-grad-primary); border: none;
  border-radius: var(--bento-radius-xs); padding: 8px 16px;
  font-size: 13px; color: #fff; cursor: pointer; font-weight: 600;
  transition: all var(--bento-trans); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  letter-spacing: -0.005em;
  box-shadow: 0 4px 12px -2px var(--bento-primary-glow);
}
.toggle-btn:hover, .action-btn:hover {
  transform: translateY(-1px);
  box-shadow: 0 8px 20px -4px var(--bento-primary-glow);
}
.send-btn, .btn-primary {
  width: 100%;
  background: var(--bento-grad-primary); color: #fff;
  border: none; border-radius: var(--bento-radius-sm);
  padding: 12px 20px; font-size: 14px; font-weight: 700;
  cursor: pointer; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  letter-spacing: -0.01em;
  transition: all var(--bento-trans);
  box-shadow: 0 4px 14px -2px var(--bento-primary-glow);
}
.send-btn:hover, .btn-primary:hover {
  transform: translateY(-2px);
  box-shadow: 0 12px 28px -6px var(--bento-primary-glow);
}
.send-btn:active, .btn-primary:active { transform: translateY(0); }
.send-btn:disabled, .btn-primary:disabled {
  opacity: 0.5; cursor: not-allowed; transform: none; box-shadow: none;
}

/* ── Badges / Status (modern pill) ───────────── */
.badge, .status-badge, .tag, .chip {
  padding: 4px 12px; border-radius: var(--bento-radius-pill);
  font-size: 11px; font-weight: 700; display: inline-flex; align-items: center; gap: 5px;
  letter-spacing: 0.04em; text-transform: uppercase;
  border: 1px solid;
}
.badge-ok, .badge-success { background: var(--bento-success-light); color: var(--bento-success); border-color: var(--bento-success-border); }
.badge-er, .badge-error   { background: var(--bento-error-light);   color: var(--bento-error);   border-color: var(--bento-error-border); }
.badge-warn, .badge-warning { background: var(--bento-warning-light); color: var(--bento-warning); border-color: var(--bento-warning-border); }
.badge-info { background: var(--bento-info-light); color: var(--bento-info); border-color: var(--bento-info-border); }

.count-badge {
  font-size: 11px; font-weight: 700; padding: 3px 10px;
  border-radius: var(--bento-radius-pill); display: inline-flex; align-items: center;
  font-feature-settings: "tnum" 1;
}
.error-badge { background: var(--bento-error-light); color: var(--bento-error); border: 1px solid var(--bento-error-border); }
.warn-badge  { background: var(--bento-warning-light); color: var(--bento-warning); border: 1px solid var(--bento-warning-border); }
.info-badge  { background: var(--bento-primary-light); color: var(--bento-primary); border: 1px solid var(--bento-border); }
.ok-badge    { background: var(--bento-success-light); color: var(--bento-success); border: 1px solid var(--bento-success-border); }

/* ── Tables (modern) ─────────────────────────── */
table { width: 100%; border-collapse: separate; border-spacing: 0; }
th {
  background: var(--bento-bg-2); color: var(--bento-text-secondary);
  font-size: 11px; font-weight: 700; text-transform: uppercase; letter-spacing: 0.06em;
  padding: 12px 16px; text-align: left;
  border-bottom: 1px solid var(--bento-border);
}
th:first-child { border-top-left-radius: var(--bento-radius-sm); }
th:last-child  { border-top-right-radius: var(--bento-radius-sm); }
td {
  padding: 14px 16px; border-bottom: 1px solid var(--bento-border);
  color: var(--bento-text); font-size: 13px;
}
tr { transition: background var(--bento-trans-fast); }
tr:hover td { background: var(--bento-primary-light); }
tr:last-child td { border-bottom: 0; }

/* ── Forms / Inputs ──────────────────────────── */
input, select, textarea {
  padding: 10px 14px; border: 1.5px solid var(--bento-border);
  border-radius: var(--bento-radius-xs);
  background: var(--bento-card); color: var(--bento-text);
  font-size: 14px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  transition: all var(--bento-trans); outline: none;
  letter-spacing: -0.005em;
}
input:focus, select:focus, textarea:focus {
  border-color: var(--bento-primary);
  box-shadow: 0 0 0 4px var(--bento-primary-light);
}
input::placeholder, textarea::placeholder { color: var(--bento-text-muted); }

/* ── Code blocks ─────────────────────────────── */
code {
  background: var(--bento-bg-2); padding: 2px 6px;
  border-radius: 4px; font-size: 12px;
  font-family: ui-monospace, SFMono-Regular, Menlo, "Cascadia Code", "Liberation Mono", monospace;
  border: 1px solid var(--bento-border);
}
pre {
  background: #1e1e2e; color: #e2e8f0;
  padding: 16px; border-radius: var(--bento-radius-sm);
  font-size: 12.5px; overflow-x: auto; line-height: 1.65;
  white-space: pre-wrap; word-break: break-word;
  font-family: ui-monospace, SFMono-Regular, Menlo, "Cascadia Code", "Liberation Mono", monospace;
  box-shadow: var(--bento-shadow-md);
}

/* ── Grid layouts ────────────────────────────── */
.schedule-grid, .send-grid {
  display: grid; grid-template-columns: 1fr 1fr; gap: 12px;
}
.schedule-card, .send-card, .info-card {
  background: var(--bento-bg-2); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-sm); padding: 16px;
  transition: all var(--bento-trans);
}
.schedule-card:hover, .send-card:hover, .info-card:hover {
  border-color: var(--bento-primary-light); transform: translateY(-1px);
  box-shadow: var(--bento-shadow-md);
}

/* ── Log entries ─────────────────────────────── */
.log-entry {
  display: flex; flex-wrap: wrap; align-items: flex-start;
  gap: 4px 8px; padding: 10px 12px;
  border-radius: var(--bento-radius-sm); margin-bottom: 6px;
  font-size: 12.5px; min-width: 0; overflow: hidden;
  border: 1px solid transparent; transition: all var(--bento-trans-fast);
}
.error-entry { background: var(--bento-error-light); border-color: var(--bento-error-border); }
.warn-entry  { background: var(--bento-warning-light); border-color: var(--bento-warning-border); }
.log-time { color: var(--bento-text-muted); font-feature-settings: "tnum" 1; flex-shrink: 0; font-family: ui-monospace, SFMono-Regular, Menlo, "Cascadia Code", "Liberation Mono", monospace; }
.log-domain {
  font-weight: 700; flex-shrink: 1; min-width: 0; max-width: 100%;
  overflow: hidden; text-overflow: ellipsis; word-break: break-all;
}
.error-domain { color: var(--bento-error); }
.warn-domain  { color: var(--bento-warning); }
.log-msg {
  color: var(--bento-text-secondary); flex-basis: 100%;
  word-break: break-word; overflow-wrap: anywhere;
  white-space: pre-wrap; min-width: 0; line-height: 1.55;
}

/* ── Send status ─────────────────────────────── */
.send-status {
  padding: 12px 16px; border-radius: var(--bento-radius-sm);
  margin-top: 14px; font-size: 13px; font-weight: 600;
  text-align: center; letter-spacing: -0.005em;
  border: 1px solid;
}
.send-status.sending { background: var(--bento-primary-light); color: var(--bento-primary); border-color: var(--bento-border); }
.send-status.success { background: var(--bento-success-light); color: var(--bento-success); border-color: var(--bento-success-border); }
.send-status.error   { background: var(--bento-error-light);   color: var(--bento-error);   border-color: var(--bento-error-border); }

/* ── Scrollbar ───────────────────────────────── */
::-webkit-scrollbar { width: 8px; height: 8px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--bento-border); border-radius: var(--bento-radius-pill); border: 2px solid transparent; background-clip: content-box; }
::-webkit-scrollbar-thumb:hover { background: var(--bento-text-muted); background-clip: content-box; }

/* ── Animations ──────────────────────────────── */
@keyframes bentoSpin  { to { transform: rotate(360deg); } }
@keyframes bentoPulse { 0%,100% { opacity: 1; } 50% { opacity: .5; } }
@keyframes bentoSlideIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
@keyframes bentoStaggerIn { from { opacity: 0; transform: translateY(12px) scale(0.98); } to { opacity: 1; transform: translateY(0) scale(1); } }

/* Apply stagger to grids of stat-cards */
.stats-grid > *, .overview-grid > *, .summary-grid > * {
  animation: bentoStaggerIn 0.35s cubic-bezier(0.4, 0, 0.2, 1) both;
}
.stats-grid > *:nth-child(1)  { animation-delay: 0.02s; }
.stats-grid > *:nth-child(2)  { animation-delay: 0.06s; }
.stats-grid > *:nth-child(3)  { animation-delay: 0.10s; }
.stats-grid > *:nth-child(4)  { animation-delay: 0.14s; }
.stats-grid > *:nth-child(5)  { animation-delay: 0.18s; }
.stats-grid > *:nth-child(6)  { animation-delay: 0.22s; }

/* ── Mobile — 768 px ─────────────────────────── */
@media (max-width: 768px) {
  .content { padding: 16px; }
  .header { padding: 16px 16px 0; }
  .tabs { gap: 2px !important; padding: 3px !important; }
  .tab, .tab-button, .tab-btn { padding: 6px 12px !important; font-size: 12px !important; }
  .overview-grid, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid {
    grid-template-columns: repeat(2, 1fr); gap: 10px;
  }
  .stat-value, .stat-val, .kpi-val, .metric-val { font-size: 22px; }
  .stat-label, .stat-lbl, .kpi-lbl, .metric-lbl { font-size: 10px; }
  .send-grid, .schedule-grid { grid-template-columns: 1fr; }
  .log-entry { flex-wrap: wrap; gap: 2px 6px; padding: 8px 10px; }
  .log-domain { max-width: 60%; font-size: 11.5px; }
  .log-msg { flex-basis: 100%; max-width: 100%; font-size: 11.5px; }
  pre { padding: 12px; font-size: 11.5px; }
  h2 { font-size: 18px; }
  h3 { font-size: 15px; }
  table { font-size: 12.5px; }
  th, td { padding: 10px 12px; }
}
@media (max-width: 480px) {
  .tabs { gap: 1px !important; padding: 2px !important; }
  .tab, .tab-button, .tab-btn { padding: 5px 10px !important; font-size: 11px !important; }
  .overview-grid, .stats-grid, .summary-grid { grid-template-columns: 1fr 1fr; }
  .stat-value, .stat-val, .kpi-val { font-size: 18px; }
}
`;
/* ============================================================ */


// Card-local presentation only: current navigation is the sole source of picker options.
function _rememberTabFocus(card) {
  const active = card.shadowRoot?.activeElement;
  if (active?.id === 'ha-tools-tab-picker') return { picker: true };
  if (active?.closest('.tabs') && active.dataset.tab) return { tab: active.dataset.tab };
  return null;
}
function _bindResponsiveTabs(card, restoreFocus = null) {
  const root = card.shadowRoot;
  const nav = root?.querySelector('.tabs');
  if (!nav) { card._tabResizeObserver?.disconnect(); card._tabResizeObserver = null; card.removeAttribute('data-responsive-tabs-observed'); return; }
  let label = root.querySelector('.ht-tab-picker');
  if (!label) {
    label = card.ownerDocument.createElement('div');
    label.className = 'ht-tab-picker';
    const text = card.ownerDocument.createElement('label'); text.htmlFor = 'ha-tools-tab-picker'; label.append(text);
    const select = card.ownerDocument.createElement('select');
    select.id = 'ha-tools-tab-picker'; label.append(select); nav.before(label);
    select.addEventListener('change', () => {
      const currentNav = root.querySelector('.tabs');
      const button = Array.from(currentNav?.querySelectorAll('button[data-tab]') || [])
        .find(item => item.dataset.tab === select.value && !item.disabled && !item.hidden);
      // Reuse the exact existing navigation/action path, including its guards.
      if (button) button.click();
      _bindResponsiveTabs(card);
    });
  }
  label.firstElementChild.textContent = card._lang === 'pl' ? 'Zakładka' : 'Tab';
  const select = label.querySelector('select');
  const buttons = Array.from(nav.querySelectorAll('button[data-tab]')).filter(button => !button.hidden && !button.disabled);
  const options = Array.from(select.options);
  if (options.length !== buttons.length || buttons.some((button, index) => options[index]?.value !== button.dataset.tab)) {
    select.replaceChildren(...buttons.map(button => {
      const option = card.ownerDocument.createElement('option'); option.value = button.dataset.tab; return option;
    }));
  }
  buttons.forEach((button, index) => { select.options[index].textContent = button.getAttribute('aria-label') || button.textContent.trim(); });
  const selected = buttons.find(button => button.classList.contains('active'));
  select.value = selected?.dataset.tab || '';
  const applyWidth = width => {
    const currentNav = root.querySelector('.tabs'), currentLabel = root.querySelector('.ht-tab-picker');
    if (!currentNav || !currentLabel) return;
    const input = currentLabel.querySelector('select');
    const active = root.activeElement;
    const narrow = width < 280;
    const fromTab = currentNav.contains(active), fromPicker = active === input;
    currentNav.hidden = narrow; currentLabel.hidden = !narrow;
    if (narrow && fromTab) input.focus({ preventScroll: true });
    else if (!narrow && fromPicker) currentNav.querySelector('button.active')?.focus({ preventScroll: true });
  };
  if (card._tabContainerWidth == null) {
    const style = getComputedStyle(card);
    card._tabContainerWidth = card.getBoundingClientRect().width
      - (parseFloat(style.paddingLeft) || 0) - (parseFloat(style.paddingRight) || 0)
      - (parseFloat(style.borderLeftWidth) || 0) - (parseFloat(style.borderRightWidth) || 0);
  }
  // Zero-width detached/test hosts default to tabs until an actual size arrives.
  applyWidth(card._tabContainerWidth > 0 ? card._tabContainerWidth : 900);
  if (typeof ResizeObserver !== 'function') { nav.hidden = false; label.hidden = false; }
  if (!card._tabResizeObserver && typeof ResizeObserver === 'function' && card.isConnected) {
    // While observed, JS toggles visibility after capturing focus. This avoids
    // CSS hiding the focused control before ResizeObserver can transfer it.
    card.setAttribute('data-responsive-tabs-observed', '');
    card._tabResizeObserver = new ResizeObserver(entries => {
      const entry = entries.find(item => item.target === card);
      if (!entry) return;
      card._tabContainerWidth = entry.contentRect.width;
      applyWidth(card._tabContainerWidth);
    });
    card._tabResizeObserver.observe(card);
  }
  if (restoreFocus) {
    const button = buttons.find(item => item.dataset.tab === restoreFocus.tab) || selected;
    if (nav.hidden || restoreFocus.picker && !label.hidden) select.focus({ preventScroll: true });
    else button?.focus({ preventScroll: true });
  }
}
const _RESPONSIVE_CONTROL_CSS = `
/* Host width, including Sections/sidebar placement, determines navigation. */
:host { container-type:inline-size;container-name:ha-tools-card;min-width:0; }
.card { min-width:0;max-width:100%;box-sizing:border-box;overflow-wrap:break-word; }
button,summary,a[href],input:not([type=checkbox]):not([type=radio]),select,textarea {
  box-sizing:border-box;min-height:44px !important;min-width:44px !important;max-width:100%;
}
button,summary,a[href] { white-space:normal;overflow-wrap:break-word; }
a[href] { display:inline-flex;align-items:center; }
input:not([type=checkbox]):not([type=radio]),select,textarea { min-width:44px !important; }
button:focus-visible,summary:focus-visible,a:focus-visible,input:focus-visible,select:focus-visible,textarea:focus-visible {
  outline:3px solid var(--primary-color,#1769aa) !important;outline-offset:2px;
}
.tabs { flex-wrap:nowrap !important;overflow-x:auto !important;min-width:0;max-width:100%; }
.tabs button[data-tab] { flex:1 0 auto !important;min-width:44px !important;min-height:44px !important;white-space:nowrap !important;overflow-wrap:normal;word-break:normal;max-width:none; }
.tabs button[data-tab]:focus-visible { outline-offset:-3px; }
.ht-tab-picker { display:none;min-width:0;gap:6px;margin:0 0 16px; }
.ht-tab-picker select { width:100%;font:inherit;color:var(--primary-text-color,inherit);background:var(--card-background-color,transparent);padding:8px;border:1px solid var(--divider-color,#aaa);border-radius:8px; }
.tabs[hidden],.ht-tab-picker[hidden],[data-sentence-private][hidden] { display:none !important; }
.donate-section[data-source="own-card"] a { min-height:44px;min-width:44px; }
.intro-banner,.tip-banner { padding-right:64px !important; }
/* Narrow cards: pills keep one line; identifiers and code may break anywhere. */
.badge,.status-badge,.count-badge,.header-badge,.tag,.chip { white-space:nowrap;flex:0 0 auto; }
.slot-badge { display:inline-block;white-space:nowrap;flex:0 0 auto;max-width:100%;overflow:hidden;text-overflow:ellipsis;vertical-align:middle; }
.intent-header { flex-wrap:wrap;gap:4px 8px; }
.intent-name { flex:1 1 12ch;min-width:0;overflow-wrap:break-word; }
/* Sentence text wraps between words; only a single overlong token may break. */
.sentence-trigger,.intent-group code,.sentence-item code { overflow-wrap:break-word;word-break:normal; }
@container ha-tools-card (width < 280px) {
  .tabs { display:none !important; }
  .ht-tab-picker:not([hidden]) { display:flex;flex-direction:column; }
}
/* Observed hosts retain their focused navigation until the width callback. */
:host([data-responsive-tabs-observed]) .tabs:not([hidden]) { display:flex !important; }
:host([data-responsive-tabs-observed]) .ht-tab-picker:not([hidden]) { display:flex;flex-direction:column; }
`;

// Object.hasOwn needs Safari 15.4+; HA companion apps on older iOS still load cards.
const _hasOwn = (object, key) => object != null && Object.prototype.hasOwnProperty.call(object, key);

// EN: one/other. PL: one (1), few (2–4, 22–24…, not 12–14), many (0, 5–21, 25…).
function _countLabel(count, lang, en, pl) {
  const n = Math.abs(Number(count) || 0);
  if (lang === 'pl') {
    if (n === 1) return `${count} ${pl[0]}`;
    const tens = n % 10, hundreds = n % 100;
    return `${count} ${tens >= 2 && tens <= 4 && (hundreds < 12 || hundreds > 14) ? pl[1] : pl[2]}`;
  }
  return `${count} ${n === 1 ? en[0] : en[1]}`;
}

// The WebSocket commands stay registered while the integration is unloaded.
function _sentenceNotLoadedText(lang) {
  return lang === 'pl'
    ? 'Sentence Manager nie jest załadowany. Dodaj go lub włącz w menu Ustawienia → Urządzenia oraz usługi albo załaduj tam ponownie, a potem spróbuj jeszcze raz.'
    : 'Sentence Manager is not loaded. Add it or enable it under Settings → Devices & services, or reload it there, and try again.';
}

// ===== YAML for export and import (5.4.3) =====
// Export writes JSON-compatible double-quoted scalars and flow values, which are
// valid YAML and keep quotes, colons, #, emoji and line breaks exactly.
// Import reads the YAML people paste: this export, the export of older versions,
// and Home Assistant custom_sentences files. Anything it cannot read exactly
// (anchors, tags, broken quotes) stops with the line number; nothing is guessed.
// Numbers get the point that YAML 1.1 needs (1.0e-7); without it they would come back as text.
const _yamlQuote = value => {
  if (Array.isArray(value)) return `[${value.map(_yamlQuote).join(', ')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).map(([key, item]) => `${_yamlQuote(key)}: ${_yamlQuote(item)}`).join(', ')}}`;
  if (typeof value === 'number' && !Number.isSafeInteger(value)) return String(value).replace(/^(-?\d+)(?=e|$)/, '$1.0');
  return _yamlText11(value);
};
const _yamlText11 = value => JSON.stringify(value).replace(/[\u007f-\u009f\u2028\u2029\ufeff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const _isRecord = value => !!value && typeof value === 'object' && !Array.isArray(value) && !(value instanceof _YamlPlain);
// An unquoted value: its text is kept, and its type is decided by the field.
class _YamlPlain { constructor(text) { this.text = text; } }
const _yamlError = line => Object.assign(new Error(`YAML line ${line}`), { yamlLine: line });
const _YAML_ESCAPES = { 0: '\0', a: '\x07', b: '\b', t: '\t', '\t': '\t', n: '\n', v: '\v', f: '\f', r: '\r', e: '\x1b', ' ': ' ', '"': '"', '/': '/', '\\': '\\', N: '\x85', _: '\xa0', L: '\u2028', P: '\u2029' };

// Reads a quoted scalar that starts at `at`; null when its end is missing.
function _yamlQuoted(text, at) {
  const quote = text[at];
  let out = '';
  let kept = 0; // Escaped white space before a line break is content.
  for (let i = at + 1; i < text.length; i++) {
    const c = text[i];
    if (c === quote) {
      if (quote === "'" && text[i + 1] === "'") { out += "'"; i++; continue; }
      return { value: out, end: i + 1 };
    }
    if (c === '\n') {
      let breaks = 1, next = i + 1;
      for (;;) {
        while (text[next] === ' ' || text[next] === '\t') next++;
        if (text[next] !== '\n') break;
        breaks++; next++;
      }
      out = out.slice(0, kept) + out.slice(kept).replace(/[ \t]+$/, '') + (breaks === 1 ? ' ' : '\n'.repeat(breaks - 1));
      i = next - 1;
    } else if (c === '\\' && quote === '"') {
      const e = text[++i];
      const size = { x: 2, u: 4, U: 8 }[e];
      if (size) {
        const hex = text.slice(i + 1, i + 1 + size);
        const code = /^[0-9a-f]+$/i.test(hex) && hex.length === size ? parseInt(hex, 16) : -1;
        if (code < 0 || code > 0x10ffff) throw new Error('escape');
        out += size === 8 ? String.fromCodePoint(code) : String.fromCharCode(code);
        i += size;
      } else if (e === '\n') {
        // The break itself is dropped, blank lines after it are kept.
        while (/[ \t\n]/.test(text[i + 1] || '')) if (text[++i] === '\n') out += '\n';
      } else if (_hasOwn(_YAML_ESCAPES, e)) out += _YAML_ESCAPES[e];
      else if (e === undefined) return null;
      else throw new Error('escape');
      kept = out.length;
    } else out += c;
  }
  return null;
}

// Reads [a, b] or {a: b} that starts at `at`; null when its end is missing.
// Only spaces, tabs and line breaks are white space in YAML; a non-breaking space is text.
const _yamlTrim = text => text.replace(/^[ \t\n]+|[ \t\n]+$/g, '');
const _yamlFold = text => text.replace(/[ \t]*\n[ \t\n]*/g, gap => '\n'.repeat(gap.split('\n').length - 2) || ' ');

function _yamlFlow(text, at, depth = 0) {
  if (depth > 40) throw new Error('depth');
  let i = at;
  const skip = () => {
    for (;;) {
      while (i < text.length && /[ \t\n]/.test(text[i])) i++;
      if (text[i] !== '#' || !/[ \t\n,[\]{}]/.test(text[i - 1])) return;
      while (i < text.length && text[i] !== '\n') i++;
    }
  };
  const item = () => {
    const c = text[i];
    if (c === '[' || c === '{') { const r = _yamlFlow(text, i, depth + 1); if (r) i = r.end; return r; }
    if (c === '"' || c === "'") { const r = _yamlQuoted(text, i); if (r) i = r.end; return r; }
    if (/[&*!|>%@`?:]/.test(c) || (c === '-' && /[ \t\n,[\]{}]/.test(text[i + 1] || ' '))) throw new Error('unsupported');
    const start = i;
    while (i < text.length && !/[,\[\]{}]/.test(text[i]) && !(text[i] === ':' && (text[i + 1] === undefined || /[ \t\n,\[\]{}]/.test(text[i + 1]))) && !(text[i] === '#' && /[ \t\n]/.test(text[i - 1]))) i++;
    return { value: new _YamlPlain(_yamlFold(_yamlTrim(text.slice(start, i)))) };
  };
  const map = text[i++] === '{';
  const close = map ? '}' : ']';
  const out = map ? Object.create(null) : [];
  for (;;) {
    skip();
    if (i >= text.length) return null;
    if (text[i] === close) return { value: out, end: i + 1 };
    // {? "a long key" : value}, as PyYAML writes long keys.
    if (map && text[i] === '?' && /[ \t\n]/.test(text[i + 1] || '')) { i++; skip(); if (i >= text.length) return null; }
    const first = item();
    if (!first) return null;
    if (map && first.value instanceof _YamlPlain && !_yamlPlainKey(first.value.text)) throw new Error('key');
    if (first.value instanceof _YamlPlain && !first.value.text) throw new Error('empty');
    skip();
    if (map) {
      const key = _yamlText(first.value);
      if (key === null || _hasOwn(out, key)) throw new Error('key');
      if (text[i] === ':') {
        i++; skip();
        if (i >= text.length) return null;
        if (text[i] === ',' || text[i] === '}') out[key] = new _YamlPlain('');
        else { const value = item(); if (!value) return null; out[key] = value.value; }
        skip();
      } else out[key] = new _YamlPlain('');
    } else out.push(first.value);
    if (text[i] === ',') i++;
    else if (i < text.length && text[i] !== close) throw new Error('separator');
  }
}

// The text of a scalar, whatever its quoting; null for lists and maps.
const _yamlText = value => typeof value === 'string' ? value : value instanceof _YamlPlain ? value.text : null;
// A number as Home Assistant's YAML 1.1 reader sees it, else null: 012 is octal, 12:30 counts
// in sixties, 1e3 is text. Text stays: dates, .inf, .nan and whole numbers beyond 2^53.
function _yamlNumber(text) {
  const [, sign, digits] = text.match(/^([-+]?)(.*)$/s);
  const body = digits.replace(/_/g, '');
  let number = null;
  if (/^0b[01_]+$/.test(digits)) number = parseInt(body.slice(2), 2);
  else if (/^0x[0-9a-fA-F_]+$/.test(digits)) number = parseInt(body.slice(2), 16);
  else if (/^0[0-7_]+$/.test(digits)) number = parseInt(body, 8);
  else if (/^(0|[1-9][0-9_]*)$/.test(digits)) number = Number(body);
  else if (/^[1-9][0-9_]*(:[0-5]?[0-9])+$/.test(digits)) number = body.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  if (number !== null) return Number.isSafeInteger(number) ? (sign === '-' ? -number : number) : null;
  if (/^[0-9][0-9_]*\.[0-9_]*([eE][-+][0-9]+)?$/.test(digits) || (!sign && /^\.[0-9][0-9_]*([eE][-+][0-9]+)?$/.test(digits))) number = Number(body);
  else if (/^[0-9][0-9_]*(:[0-5]?[0-9])+\.[0-9_]*$/.test(digits)) number = body.split(':').reduce((sum, part) => sum * 60 + Number(part), 0);
  return number !== null && Number.isFinite(number) ? (sign === '-' ? -number : number) : null;
}
// A typed value as Home Assistant reads it (YAML 1.1 words and numbers).
function _yamlTyped(value) {
  if (value instanceof _YamlPlain) {
    const text = value.text;
    if (/^(~|null|Null|NULL|)$/.test(text)) return null;
    if (/^(true|True|TRUE|yes|Yes|YES|on|On|ON)$/.test(text)) return true;
    if (/^(false|False|FALSE|no|No|NO|off|Off|OFF)$/.test(text)) return false;
    return _yamlNumber(text) ?? text;
  }
  if (Array.isArray(value)) return value.map(_yamlTyped);
  if (_isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, _yamlTyped(item)]));
  return value;
}

// Unquoted, `yes:` or `012:` names something else in Home Assistant (True, 10) and `<<:`
// merges maps. Such a name has to be quoted.
const _yamlPlainKey = text => {
  const typed = _yamlTyped(new _YamlPlain(text));
  return text !== '<<' && (typeof typed === 'string' || (typeof typed === 'number' && String(typed) === text && !Object.is(typed, -0)));
};
// True for unquoted text such as "[in {area}] lights on": the first bracket closes on this
// line and more text follows. Anything else that starts with a bracket is a list or a map.
function _yamlTemplate(text) {
  let open = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if ((c === '"' || c === "'") && /[[{,: ]/.test(text[i - 1] || '')) {
      let quoted = null;
      try { quoted = _yamlQuoted(text, i); } catch (_) { return false; }
      if (quoted) { i = quoted.end - 1; continue; }
    }
    if (c === '[' || c === '{') open++;
    else if ((c === ']' || c === '}') && --open === 0) return !/^[ \t]*(#.*)?$/.test(text.slice(i + 1));
  }
  return false;
}

function _parseYaml(source) {
  const lines = String(source).replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n');
  let at = 0;
  let depth = 0;
  // Older exports wrote slot names without quotes, so under `slots:` of the card's own
  // custom_sentences format `on:` or `012:` is a name, not a typed value.
  let cardFormat = false;
  let textKeys = false;
  // YAML 1.1 readers break lines here, others do not: refuse instead of guessing.
  const odd = lines.findIndex(line => /[\u0085\u2028\u2029]/.test(line));
  if (odd >= 0) throw _yamlError(odd + 1);
  const comment = text => /^[ \t\n]*(#|$)/.test(text);
  const endsHere = text => /^[ \t]*(#.*)?$/.test(text);
  const strip = text => text.replace(/[ \t\n]#.*$/, '').replace(/[ \t\n]+$/, '');
  const peek = () => {
    for (; at < lines.length; at++) {
      const line = lines[at];
      if (comment(line) || /^(---|\.\.\.)[ \t\n]*$/.test(line)) continue;
      const indent = line.match(/^ */)[0].length;
      if (line[indent] === '\t') throw _yamlError(at + 1);
      return { indent, text: line.slice(indent) };
    }
    return null;
  };
  // {key, offset} when the line starts a "key: value" pair. offset: where the value starts.
  const keyOf = text => {
    if (text[0] === '"' || text[0] === "'") {
      let r = null;
      try { r = _yamlQuoted(text, 0); } catch (_) { return null; }
      const colon = r && text.slice(r.end).match(/^[ \t\n]*:(?=[ \t\n]|$)/);
      return colon ? { key: r.value, offset: r.end + colon[0].length } : null;
    }
    if (/^[[{#&*!|>%@`]/.test(text) || /^[-?]([ \t\n]|$)/.test(text)) return null;
    const colon = text.search(/:([ \t\n]|$)/);
    if (colon < 1 || /[ \t\n]#/.test(text.slice(0, colon))) return null;
    if (!textKeys && !_yamlPlainKey(_yamlTrim(text.slice(0, colon)))) throw _yamlError(at + 1);
    return { key: text.slice(0, colon).replace(/[ \t\n]+$/, ''), offset: colon + 1 };
  };
  const block = (header, min) => {
    const match = header.match(/^([|>])([-+]?)([1-9]?)([-+]?)[ \t\n]*(#.*)?$/);
    if (!match) throw _yamlError(at + 1);
    const chomp = match[2] || match[4];
    let indent = match[3] ? min - 1 + Number(match[3]) : null;
    const body = [];
    for (at++; at < lines.length; at++) {
      const line = lines[at];
      const own = line.match(/^ */)[0].length;
      if (own === line.length) { body.push(indent === null ? '' : line.slice(indent)); continue; }
      if (indent === null) { if (own < min) break; indent = own; }
      if (own < indent) break;
      body.push(line.slice(indent));
    }
    let tail = 0;
    while (body.length && body[body.length - 1] === '') { body.pop(); tail++; }
    let out = '';
    if (match[1] === '|') out = body.join('\n');
    else {
      // Lines are joined with a space; blank lines and more indented lines keep their breaks.
      let last = null, blanks = 0;
      for (const line of body) {
        if (line === '') { blanks++; continue; }
        const kept = last !== null && (/^[ \t]/.test(line) || /^[ \t]/.test(last));
        out += (kept ? '\n' : last !== null && !blanks ? ' ' : '') + '\n'.repeat(blanks) + line;
        last = line; blanks = 0;
      }
    }
    if (body.length && chomp !== '-') out += '\n';
    if (chomp === '+') out += '\n'.repeat(tail);
    return out;
  };
  // A value that starts with `text` on the current line; `min` is the least indent of its next lines.
  const scalar = (text, min) => {
    const start = at + 1;
    const c = text[0];
    if (c === '|' || c === '>') return block(text, min);
    if (/^([&*!%@`]|[?-]([ \t\n]|$))/.test(text)) throw _yamlError(start);
    if (c === '"' || c === "'" || c === '[' || c === '{') {
      const read = value => c === '"' || c === "'" ? _yamlQuoted(value, 0) : _yamlFlow(value, 0);
      let result = null;
      let full = text;
      try {
        result = read(text);
        if (!result) { full = [text, ...lines.slice(at + 1)].join('\n'); result = read(full); if (!result) throw new Error('end'); }
      } catch (_) { result = null; if (full !== text || c === '"' || c === "'") throw _yamlError(start); }
      if (result) {
        const used = full.slice(0, result.end).split('\n').length - 1;
        const rest = full.slice(result.end).split('\n', 1)[0];
        if (endsHere(rest)) {
          at += used + 1;
          // A template such as [turn|switch] is text when the field wants text.
          if (typeof result.value !== 'string' && !used) Object.defineProperty(result.value, _YAML_RAW, { value: full.slice(0, result.end) });
          return result.value;
        }
        if (used) throw _yamlError(start);
      }
      // "[turn|switch] on the light" without quotes: not a list, so it is a sentence.
      if (typeof result?.value === 'string' || !_yamlTemplate(text)) throw _yamlError(start);
      at++;
      return new _YamlPlain(strip(text));
    }
    let out = strip(text);
    const commented = out !== text.replace(/[ \t\n]+$/, '');
    at++;
    let blanks = 0;
    let next = at;
    while (!commented && next < lines.length) {
      const line = lines[next];
      if (!_yamlTrim(line)) { blanks++; next++; continue; }
      const own = line.match(/^ */)[0].length;
      if (own < min || line.replace(/^[ \t\n]+/, '')[0] === '#') break;
      if (keyOf(line.replace(/^[ \t\n]+/, ''))) throw _yamlError(next + 1);
      const more = strip(_yamlTrim(line));
      out += (blanks ? '\n'.repeat(blanks) : ' ') + more;
      blanks = 0; at = ++next;
      if (more !== _yamlTrim(line)) break;
    }
    return new _YamlPlain(out);
  };
  const node = min => {
    if (++depth > 60) throw _yamlError(at + 1);
    const line = peek();
    let value = null;
    if (line && line.indent >= min) {
      if (/^-([ \t\n]|$)/.test(line.text)) value = sequence(line.indent);
      else if (keyOf(line.text)) value = mapping(line.indent);
      else value = scalar(line.text, min);
    }
    depth--;
    return value;
  };
  const sequence = indent => {
    const out = [];
    for (let line = peek(); line && line.indent === indent && /^-([ \t\n]|$)/.test(line.text); line = peek()) {
      const rest = line.text.slice(1);
      if (comment(rest)) { at++; out.push(node(indent + 1)); continue; }
      const offset = 1 + rest.match(/^[ \t\n]*/)[0].length;
      lines[at] = ' '.repeat(indent + offset) + line.text.slice(offset);
      out.push(node(indent + 1));
    }
    const after = peek();
    if (after && after.indent > indent) throw _yamlError(at + 1);
    return out;
  };
  const mapping = indent => {
    const out = Object.create(null);
    for (let line = peek(); line && line.indent === indent && !/^-([ \t\n]|$)/.test(line.text); line = peek()) {
      const found = keyOf(line.text);
      if (!found || _hasOwn(out, found.key)) throw _yamlError(at + 1);
      const rest = line.text.slice(found.offset);
      if (!comment(rest)) { out[found.key] = scalar(rest.replace(/^[ \t\n]+/, ''), indent + 1); continue; }
      at++;
      const next = peek();
      const outer = textKeys;
      if (depth === 1 && found.key === 'custom_sentences') cardFormat = true;
      textKeys = cardFormat && !outer && found.key === 'slots';
      if (next && next.indent === indent && /^-([ \t\n]|$)/.test(next.text)) out[found.key] = sequence(indent);
      else out[found.key] = next && next.indent > indent ? node(indent + 1) : new _YamlPlain('');
      textKeys = outer;
    }
    const after = peek();
    if (after && after.indent > indent) throw _yamlError(at + 1);
    return out;
  };
  const value = node(0);
  if (peek()) throw _yamlError(at + 1);
  return value;
}
const _YAML_RAW = Symbol('raw');
// Text of a field that must be text: an unquoted [a|b] keeps its brackets.
const _yamlField = value => _yamlText(value) ?? (value && typeof value === 'object' && typeof value[_YAML_RAW] === 'string' ? value[_YAML_RAW] : null);

// One entry from the pasted YAML as create payload, or null when a field has the wrong shape.
// `ignored` collects the names of fields Sentence Manager does not store.
function _entryFromYaml(item, ignored) {
  if (!_isRecord(item)) return null;
  const known = ['trigger', 'sentences', 'language', 'intent', 'intents', 'slots', 'response'];
  const empty = value => value === undefined || value === null || (value instanceof _YamlPlain && !value.text);
  let nested = null;
  if (!empty(item.intents)) {
    const list = Array.isArray(item.intents) ? item.intents : [item.intents];
    if (list.length !== 1 || !_isRecord(list[0])) return null;
    nested = list[0];
    for (const key of Object.keys(nested)) if (!['intent', 'slots', 'response'].includes(key)) ignored.add(key);
  }
  for (const key of Object.keys(item)) if (!known.includes(key)) ignored.add(key);
  const pick = key => empty(item[key]) ? nested?.[key] : item[key];
  const text = value => empty(value) ? '' : _yamlField(value);
  const phrases = [];
  if (!empty(item.trigger)) phrases.push(item.trigger);
  if (!empty(item.sentences)) {
    if (!Array.isArray(item.sentences)) return null;
    phrases.push(...item.sentences);
  }
  const sentences = phrases.map(text);
  // Saved without the spaces around them, so compared without them too.
  const [language, intent] = [item.language, pick('intent')].map(value => text(value)?.trim() ?? null);
  const response = text(pick('response'));
  if (!sentences.length || [...sentences, language, intent, response].includes(null)) return null;
  const slots = pick('slots');
  if (!empty(slots) && !_isRecord(slots)) return null;
  return { language, intent, response, slots: empty(slots) ? {} : _yamlTyped(slots),
    sentences: item.trigger !== undefined && Array.isArray(item.sentences) ? [...new Set(sentences)] : sentences };
}

// Compares an entry to import with the saved ones: 'same' (already saved, also when the
// saved entry has more phrases), 'different' (a phrase is saved with other details) or 'new'.
// Without a language (exports before 5.4.3) entries of every language count.
const _sortedJson = value => JSON.stringify(value, (_, item) => _isRecord(item) ? Object.fromEntries(Object.entries(item).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)) : item);
// The fields of a row as they are saved, slots with their types.
const _sentenceFields = row => ({
  sentences: row._allSentences?.length ? row._allSentences : [row.trigger],
  slots: { ...(row._slotValues || row.slots || {}) },
  response: row.response || '',
});
function _sameSlots(saved, slots) {
  const shown = saved.slots || {}, typed = saved.slot_values || shown, keys = Object.keys(slots);
  // Exports before 5.4.3 hold the shown text of a number or a list.
  return keys.length === Object.keys(shown).length && keys.every(key => _hasOwn(shown, key) &&
    (_sortedJson(typed[key]) === _sortedJson(slots[key]) || shown[key] === slots[key]));
}
function _compareEntry(entry, stored) {
  const saved = stored.filter(item => item.intent === entry.intent && (!entry.language || item.language === entry.language) && Array.isArray(item.sentences));
  if (saved.some(item => entry.sentences.every(phrase => item.sentences.includes(phrase)) &&
      (item.response || '') === entry.response && _sameSlots(item, entry.slots))) return 'same';
  return saved.some(item => entry.sentences.some(phrase => item.sentences.includes(phrase))) ? 'different' : 'new';
}
// The same for an entry of a pasted file: a saved entry that is an exact copy of another
// entry of that file is not a changed version of this one.
function _entryMatcher(stored, file) {
  const copy = item => file.some(entry => entry && Array.isArray(item.sentences) && item.sentences.length === entry.sentences.length && _compareEntry(entry, [item]) === 'same');
  let others = null;
  return entry => {
    const match = _compareEntry(entry, stored);
    if (match !== 'different') return match;
    if (!others) others = stored.filter(item => !copy(item));
    return _compareEntry(entry, others);
  };
}

// The integration rejects templates Assist could not load; show its reason.
const _SENTENCE_FILE_FAILED = ['Home Assistant could not read or write the sentence file. Nothing was changed.',
  'Home Assistant nie mógł odczytać lub zapisać pliku ze zdaniami. Nic nie zmieniono.'];

function _sentenceMissingText(lang) {
  return lang === 'pl'
    ? 'Integracja HA Sentence Manager nie jest skonfigurowana. Zainstaluj ją z HACS, jeśli jej nie ma, a potem dodaj w menu Ustawienia → Urządzenia oraz usługi → Dodaj integrację → HA Sentence Manager.'
    : 'The HA Sentence Manager integration is not set up. Install it from HACS if it is missing, then add it under Settings → Devices & services → Add integration → HA Sentence Manager.';
}

// Home Assistant's connection library rejects a call with a bare number, or with a number
// as the code, when the connection is lost.
const _isLostConnection = error => typeof error === 'number' || typeof error?.code === 'number';
// The server refuses with these codes before it writes anything. After any other error the
// change may have been saved.
const _REFUSED_CODES = ['invalid_format', 'invalid_payload', 'conflict', 'file_unreadable', 'not_loaded', 'unauthorized',
  'unknown_command', 'create_failed', 'update_failed', 'delete_failed', 'not_found', 'field_conflict', 'intent_fixed'];
const _isUnconfirmed = error => !_REFUSED_CODES.includes(error?.code);
const _errorCode = error => _isLostConnection(error) ? 'connection_lost' : typeof error?.code === 'string' ? error.code : 'no_code';

// The reason in the card language, for a change, for a list (`reading`: true) or for making
// Assist load the sentences again (`reading`: 'reload'). The text of the
// server is English and may be only a number, so it is never shown.
function _sentenceSaveErrorText(error, lang, reading = false) {
  const pl = lang === 'pl';
  const key = typeof error?.translation_key === 'string' ? error.translation_key : '';
  if (error?.code === 'not_loaded' || key === 'not_loaded') return _sentenceNotLoadedText(lang);
  if (key === 'blank_sentence') {
    return pl ? 'Zdanie nie może być puste ani składać się z samych spacji.' : 'Sentences must not be empty or contain only spaces.';
  }
  if (key === 'invalid_sentence_template') {
    const sentence = String(error?.translation_placeholders?.sentence ?? '');
    return pl
      ? `„${sentence}” nie jest poprawnym szablonem zdania Assist. Sprawdź, czy każdy nawias otwierający ma nawias zamykający.`
      : `“${sentence}” is not a valid Assist sentence template. Check that every opening bracket has a matching closing bracket.`;
  }
  if (error?.code === 'file_unreadable') {
    const file = typeof error?.translation_placeholders?.file === 'string' ? ` ${error.translation_placeholders.file}` : '';
    return pl
      ? `Home Assistant nie może odczytać pliku ze zdaniami${file}. Nic nie zmieniono. Sprawdź uprawnienia do tego pliku i popraw jego treść, a potem spróbuj ponownie. Usunięcie pliku usuwa też jego zdania.`
      : `Home Assistant cannot read the sentence file${file}. Nothing was changed. Check the permissions of this file and correct its content, then try again. Deleting the file also deletes its sentences.`;
  }
  if (error?.code === 'unknown_command') return _sentenceMissingText(lang);
  if (_isLostConnection(error)) {
    if (reading === 'reload') return pl ? 'Połączenie z Home Assistant zostało przerwane. Gdy wróci, przeładuj zdania w Assist ponownie.' : 'The connection to Home Assistant was lost. When it is back, reload the sentences in Assist again.';
    if (reading) return pl ? 'Brak połączenia z Home Assistant. Lista odświeży się po jego przywróceniu.' : 'There is no connection to Home Assistant. The list refreshes when it is back.';
    return pl
      ? 'Połączenie z Home Assistant zostało przerwane. Zmiana mogła zostać zapisana, więc przed ponowieniem sprawdź listę zdań. Jeśli zmiana już tam jest, przeładuj zdania w Assist.'
      : 'The connection to Home Assistant was lost. The change may have been saved, so check the sentence list before you try again. If the change is there, reload the sentences in Assist.';
  }
  // `refreshed`: the card has already read the list again after the refusal.
  if (error?.refreshed && error.code === 'conflict') {
    return pl
      ? 'Zapisane zdanie zmieniło się w międzyczasie. Lista została już odświeżona, wystarczy spróbować ponownie.'
      : 'The saved sentence has changed in the meantime. The list has already been refreshed, so just try again.';
  }
  if (error?.refreshed && error.code === 'not_found') {
    return pl
      ? 'Tego wpisu nie ma już na liście. Został usunięty lub zmieniony w innym miejscu.'
      : 'This entry is no longer on the list. It was deleted or changed elsewhere.';
  }
  const byCode = {
    invalid_format: ['The entry is not valid or is too long. One entry can have up to 1000 phrases of 2000 characters, 100 slots (name up to 255, value up to 2000 characters) and a response of 10000 characters.',
      'Wpis jest nieprawidłowy albo za długi. Jeden wpis może mieć do 1000 fraz po 2000 znaków, 100 zmiennych (nazwa do 255, wartość do 2000 znaków) i odpowiedź do 10000 znaków.'],
    invalid_payload: ['The entry is not valid. Check its phrases, intent and slots.', 'Wpis jest nieprawidłowy. Sprawdź frazy, intent i zmienne.'],
    conflict: ['The saved sentence has changed in the meantime. Reload the list and try again.', 'Zapisane zdanie zmieniło się w międzyczasie. Odśwież listę i spróbuj ponownie.'],
    field_conflict: ['The same field of this entry was changed elsewhere after you opened it. Nothing was overwritten. Open the entry again from the Sentences list to see the current value.',
      'To samo pole tego wpisu zmieniono w innym miejscu po jego otwarciu. Nic nie nadpisano. Otwórz wpis ponownie z listy Zdania, aby zobaczyć aktualną wartość.'],
    not_found: ['This entry is no longer on the list. It may have been deleted or changed elsewhere. Refresh the Sentences list.',
      'Tego wpisu nie ma już na liście. Mógł zostać usunięty lub zmieniony w innym miejscu. Odśwież listę Zdania.'],
    intent_fixed: ['The intent of a saved entry cannot be changed. Add a new sentence with the other intent and delete this one.',
      'Intentu zapisanego wpisu nie można zmienić. Dodaj nowe zdanie z innym intentem, a to usuń.'],
    unauthorized: ['Only an administrator can do this. Sign in with an administrator account.', 'Może to zrobić tylko administrator. Zaloguj się na konto administratora.'],
    create_failed: _SENTENCE_FILE_FAILED, update_failed: _SENTENCE_FILE_FAILED, delete_failed: _SENTENCE_FILE_FAILED,
    list_failed: ['Home Assistant could not read the saved sentences.', 'Home Assistant nie mógł odczytać zapisanych zdań.'],
  };
  if (Object.prototype.hasOwnProperty.call(byCode, error?.code)) return byCode[error.code][pl ? 1 : 0];
  if (reading) return pl ? 'Home Assistant zgłosił błąd. Sprawdź dziennik Home Assistant i spróbuj ponownie.' : 'Home Assistant reported an error. Check the Home Assistant log and try again.';
  return pl
    ? 'Home Assistant nie potwierdził zmiany. Mogła zostać zapisana, więc przed ponowieniem sprawdź listę zdań i dziennik Home Assistant. Jeśli zmiana już tam jest, przeładuj zdania w Assist.'
    : 'Home Assistant did not confirm the change. It may have been saved, so check the sentence list and the Home Assistant log before you try again. If the change is there, reload the sentences in Assist.';
}

function _friendlyIntent(name, lang) {
  name = String(name ?? "");
  const labels = {
    HassLightSet: ['Światło: ustaw', 'Light: set'],
    HassTurnOn: ['Urządzenie: włącz', 'Device: turn on'],
    HassTurnOff: ['Urządzenie: wyłącz', 'Device: turn off'],
    HassClimateSetTemperature: ['Temperatura: ustaw', 'Temperature: set'],
  };
  const label = _hasOwn(labels, name) ? labels[name][lang === 'pl' ? 0 : 1] : null;
  return label ? `${label} (${name})` : name;
}

const _SENTENCE_TAB_LABELS = {
  'ha-sentences': { icon: '🏠', pl: 'Zdania HA', en: 'HA Sentences' },
  editor: { icon: '✏️', pl: 'Edytor', en: 'Editor' },
  list: { icon: '📋', pl: 'Zdania', en: 'Sentences' },
  test: { icon: '🧪', pl: 'Test', en: 'Test' },
  export: { icon: '📦', pl: 'Import/Eksport', en: 'Import/Export' },
  actions: { icon: '⚙️', pl: 'Własne akcje', en: 'Custom Actions' },
};
const _SENTENCE_TABS = Object.keys(_SENTENCE_TAB_LABELS);

function _configuredSentenceTabs(config) {
  const tabs = Array.isArray(config.tabs)
    ? [...new Set(config.tabs.filter(tab => _SENTENCE_TABS.includes(tab)))]
    : [];
  return tabs.length ? tabs : _SENTENCE_TABS;
}

// ===== Card sizes (5.4.0) =====
// button / tile / compact / full from the shared layout module. Without
// `variant` the full card renders exactly as in 5.3.
const SM_LAYOUT_API = createCardLayoutV1();
const SM_TAG = 'ha-sentence-manager';
const SM_DOMAIN = 'ha_sentence_manager';
const SM_FULL_GRID = { columns: 12, min_rows: 3, min_columns: 6 };
const SM_SMALL_VARIANTS = ['button', 'tile', 'compact'];
const SM_LAYOUT = {
  tabs: _SENTENCE_TABS, defaultTab: 'ha-sentences',
  tabLabels: Object.fromEntries(_SENTENCE_TABS.map(tab => [tab, { en: _SENTENCE_TAB_LABELS[tab].en, pl: _SENTENCE_TAB_LABELS[tab].pl }])),
  quickActions: [{ id: 'reload', label: { en: 'Reload sentences', pl: 'Przeładuj zdania' }, default: true }],
  // Keys read before 5.4 keep their tolerant handling and never throw.
  lenientKeys: ['title', 'tabs', 'default_tab', 'show_help', 'show_support', 'compact'],
  // compact was never a Sentence Manager option: compact: true without a size keeps the full card.
  legacyCompact: { grid: { ...SM_FULL_GRID }, cardSize: 6 },
  fullGrid: SM_FULL_GRID, fullCardSize: 6, compactCardSize: 3,
  summary: hass => smSummary(hass),
};
// Text in a state colour is mixed with the text colour: on the tinted card it keeps
// >= 4.5:1 in the light and dark theme (tests/v543-contrast.test.cjs).
const SM_SMALL_CSS = `:host{display:block;block-size:100%;font-family:var(--ha-font-family-body,var(--paper-font-body1_-_font-family,inherit))}
[data-sm-small]{block-size:100%}
.hat-l-line.sm-line{display:flex;align-items:baseline}
.sm-line .hat-l-value{flex:0 1 auto;min-inline-size:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.sm-parts{display:flex;flex-wrap:wrap;align-content:flex-start;overflow:hidden;min-inline-size:0}
.hat-l-line .sm-parts{flex:1 1 0;block-size:16px}
.hat-l-summary.sm-parts{block-size:20px}
.hat-l-line .hat-l-secondary.sm-parts::before{content:none}
.sm-part{flex:0 1 auto;min-inline-size:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.hat-l-line .sm-part::before,.sm-part+.sm-part::before{content:"·";padding-inline:.35em}
.sm-part[data-kind=error]{color:color-mix(in srgb,var(--error-color) 65%,var(--primary-text-color));font-weight:600}
.sm-v-short{display:none;align-items:center;gap:2px;font-weight:600;color:color-mix(in srgb,var(--hat-l-state) 50%,var(--primary-text-color));--mdc-icon-size:16px}
.hat-l[data-state=idle] .sm-v-short{color:var(--primary-text-color)}
.sm-v-short ha-icon{display:none;color:var(--hat-l-state)}
@container (max-width:212px){.hat-l[data-variant=compact] .hat-l-line{white-space:normal;line-height:16px}}
@container (max-width:212px){.hat-l[data-variant=compact] .sm-name-extra{display:none}.sm-name-extra+.hat-l-line{grid-column:1/-1}}
@container (max-width:140px){.hat-l-line .hat-l-value{display:none}.sm-v-short{display:inline-flex}}
@container (max-width:90px){.sm-v-short ha-icon{display:inline-flex}}`;
const smLanguage = hass => String(hass?.language || hass?.locale?.language || '').startsWith('pl') ? 'pl' : 'en';
const smCount = state => {
  if (!state || typeof state.state !== 'string' || !/^\d+$/.test(state.state)) return null;
  const value = Number(state.state);
  return Number.isSafeInteger(value) ? value : null;
};
const smIsoTime = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(value) && Number.isFinite(Date.parse(value)) ? value : null;

// Sentence Manager entities, found by platform and translation_key (never
// by entity_id, which follows the user's language). Cached per registry object.
const SM_ENTITY_KEYS = {
  count: ['sensor', 'sentence_count'], errors: ['sensor', 'validation_errors'],
  problem: ['binary_sensor', 'validation_problem'], lastChange: ['sensor', 'last_change'],
};
const smEntityIndex = new WeakMap();
function smEntities(hass) {
  const registry = hass?.entities;
  if (!registry || typeof registry !== 'object') return null;
  let index = smEntityIndex.get(registry);
  if (!index) {
    const own = Object.values(registry).filter(item => item && item.platform === SM_DOMAIN && typeof item.entity_id === 'string');
    index = {};
    for (const [name, [domain, key]] of Object.entries(SM_ENTITY_KEYS)) {
      index[name] = own.find(item => item.translation_key === key && item.entity_id.startsWith(domain + '.'))?.entity_id || null;
    }
    smEntityIndex.set(registry, index);
  }
  return index;
}

// What every household member can read: the integration's entities only.
// Never a WebSocket call. count = managed sentence entries; errors = managed
// templates or files Assist cannot load (each one stops Assist in its language).
function smSummaryData(hass) {
  const states = hass?.states || {};
  const index = smEntities(hass);
  if (!index || !(index.count || index.errors || index.problem)) return { source: 'none' };
  const read = id => id ? smCount(states[id]) : null;
  const problem = index.problem ? states[index.problem]?.state : undefined;
  return { source: 'entities', count: read(index.count), errors: read(index.errors),
    problem: problem === 'on' ? true : problem === 'off' ? false : null,
    changed: index.lastChange ? smIsoTime(states[index.lastChange]?.state) : null };
}
function smPlural(count, pl, forms) {
  if (!pl) return `${count} ${count === 1 ? forms[0] : forms[1]}`;
  const few = count % 10 >= 2 && count % 10 <= 4 && !(count % 100 >= 12 && count % 100 <= 14);
  return `${count} ${count === 1 ? forms[0] : few ? forms[1] : forms[2]}`;
}
// Clock of the last change in the user's HA time settings; a date is added
// when it is more than 20 hours away.
function smClock(hass, stamp, now = Date.now()) {
  const date = new Date(stamp);
  if (!Number.isFinite(date.getTime())) return '';
  const options = { hour: '2-digit', minute: '2-digit' };
  const format = hass?.locale?.time_format;
  if (format === '12') options.hourCycle = 'h12';
  else if (format === '24') options.hourCycle = 'h23';
  // A 12-hour clock shows the hour like Home Assistant ("9:00 PM"); a 24-hour clock keeps two digits ("09:00").
  let cycle = options.hourCycle;
  if (!cycle) try { cycle = new Intl.DateTimeFormat(hass?.locale?.language || hass?.language || 'en', { hour: 'numeric' }).resolvedOptions().hourCycle; } catch (_) { cycle = 'h23'; }
  if (cycle === 'h11' || cycle === 'h12') options.hour = 'numeric';
  if (Math.abs(now - date.getTime()) > 20 * 3600000) { options.day = 'numeric'; options.month = 'short'; }
  const zone = hass?.locale?.time_zone === 'local' ? null : hass?.config?.time_zone;
  const language = hass?.locale?.language || hass?.language || 'en';
  for (const attempt of [{ ...options, ...(zone ? { timeZone: zone } : {}) }, options]) {
    try { return new Intl.DateTimeFormat(language, attempt).format(date); } catch (_) { /* next attempt */ }
  }
  return '';
}
const SM_WORDS = {
  en: { name: 'Sentences', loading: 'Loading…', notSetUp: 'Not set up', notSetUpSpoken: 'the Sentence Manager integration is not set up',
    noData: 'No data', noDataSpoken: 'sentence data not available',
    sentences: n => smPlural(n, false, ['sentence', 'sentences']),
    errors: n => smPlural(n, false, ['validation error', 'validation errors']), problem: 'validation problem',
    valid: 'no validation errors', unchecked: 'validation not available', changed: 'changed' },
  pl: { name: 'Zdania', loading: 'Wczytywanie…', notSetUp: 'Nie ustawiono', notSetUpSpoken: 'integracja Sentence Manager nie jest skonfigurowana',
    noData: 'Brak danych', noDataSpoken: 'dane zdań są niedostępne',
    sentences: n => smPlural(n, true, ['zdanie', 'zdania', 'zdań']),
    errors: n => `${smPlural(n, true, ['błąd', 'błędy', 'błędów'])} walidacji`, problem: 'problem walidacji',
    valid: 'bez błędów walidacji', unchecked: 'walidacja niedostępna', changed: 'zmieniono' },
};
// One summary for the button, tile and compact sizes. The value is the number
// of managed sentences; validation errors are a separate part and the only
// reason for red. Without validation data the state stays neutral. `detail`
// is the full breakdown (aria-label and tooltip); `short` is the narrow
// (<=140 px) value: the tool icon in the state colour and the number.
function smSummary(hass, options = {}) {
  const w = SM_WORDS[smLanguage(hass)];
  const name = w.name;
  const actions = Array.isArray(options.actions) ? options.actions : [];
  if (!hass?.states) return { icon: 'mdi:text-box-outline', name, value: w.loading, secondary: '', parts: [], state: 'idle', actions: [], detail: w.loading, short: { text: '…', icon: 'mdi:text-box-outline' } };
  const data = smSummaryData(hass);
  if (data.source === 'none') {
    return { icon: 'mdi:text-box-outline', name, value: w.notSetUp, secondary: '', parts: [], state: 'idle', actions, detail: w.notSetUpSpoken, short: { text: '—', icon: 'mdi:text-box-outline' } };
  }
  const count = data.count;
  const errors = data.errors !== null ? data.errors : null;
  const failing = errors !== null ? errors > 0 : data.problem === true;
  const checked = errors !== null || data.problem !== null;
  const value = count !== null ? w.sentences(count) : w.noData;
  const parts = [];
  if (failing) parts.push({ kind: 'error', text: errors > 0 ? w.errors(errors) : w.problem });
  else if (checked) parts.push({ kind: 'ok', text: w.valid });
  const clock = data.changed ? smClock(hass, data.changed) : '';
  if (clock) parts.push({ kind: 'info', text: `${w.changed} ${clock}` });
  const spoken = [count !== null ? w.sentences(count) : w.noDataSpoken,
    failing ? (errors > 0 ? w.errors(errors) : w.problem) : checked ? w.valid : w.unchecked];
  if (clock) spoken.push(`${w.changed} ${clock}`);
  const state = failing ? 'error' : count !== null && checked ? 'ok' : 'idle';
  const icon = state === 'error' ? 'mdi:text-box-remove-outline' : state === 'ok' ? 'mdi:text-box-check-outline' : 'mdi:text-box-outline';
  const short = { text: count !== null ? String(count) : '—', icon };
  return { icon, name, value, secondary: parts.map(part => part.text).join(' · '), parts, state, actions, detail: spoken.join(', '), short };
}
// Decorates the module's summary markup: the full breakdown as aria-label and
// tooltip, the secondary parts as separate items (a part that does not fit is
// dropped whole, from the right) and the narrow value.
function smDecorateSmall(host, summary, name) {
  const open = host.querySelector('[data-hat-open]');
  const label = `${name || summary.name}: ${summary.detail}`;
  if (open) { open.setAttribute('aria-label', label); open.setAttribute('title', label); }
  const doc = host.ownerDocument;
  const fill = (node, parts) => {
    if (!node || !parts.length) return;
    node.classList.add('sm-parts');
    node.replaceChildren(...parts.map(part => {
      const span = doc.createElement('span');
      span.className = 'sm-part'; span.dataset.kind = part.kind; span.textContent = part.text;
      return span;
    }));
  };
  const line = host.querySelector('.hat-l-line');
  // On a narrow compact card the value ("5 sentences", "No data") stays whole instead of a cut-off default name.
  if (line && !name) host.querySelector('.hat-l-name')?.classList.add('sm-name-extra');
  const secondary = line?.querySelector('.hat-l-secondary');
  if (secondary) { line.classList.add('sm-line'); fill(secondary, summary.parts); }
  fill(host.querySelector('.hat-l-summary'), summary.parts);
  const valueNode = line?.querySelector('.hat-l-value');
  if (valueNode && summary.short) {
    const short = doc.createElement('span');
    short.className = 'sm-v-short';
    short.setAttribute('aria-hidden', 'true');
    if (summary.short.icon) { const icon = doc.createElement('ha-icon'); icon.setAttribute('icon', summary.short.icon); short.append(icon); }
    short.append(doc.createTextNode(summary.short.text));
    valueNode.after(short);
  }
}

// ===== Tab rows and help banner (5.4.1) =====
// When the tabs do not fit on one line (a phone, a narrow Sections column or
// the full-card window on a phone) they wrap into even rows instead of being
// cut off at the edge: six tabs as 3 + 3, five as 3 + 2, four as 2 + 2. A
// label that is wider than its cell wraps inside it. Below 280 px the tab
// picker takes over; from 700 px the tabs stay on one line.
// The collapsed help banner is one row: its summary keeps the 44 px touch
// target with the text centred in it, without the extra padding below.
// Tab content starts 16 px below the tabs and at the card's own padding on
// every tab: the tab panel wrapper and the unboxed HA sentences and Test
// sections no longer add their own padding on top of the card's (they did
// as 20 + 16 or 20 + 20 px, about 70 px above the first heading and 36 to
// 40 px extra at the sides). Boxed sections keep the padding inside the box.
const SM_TAB_ROWS_CSS = `
/* 5.4.1 tab rows */
@container ha-tools-card (280px <= width < 700px) {
  :host .tabs:not([hidden]), :host([data-responsive-tabs-observed]) .tabs:not([hidden]) { display:grid !important; grid-template-columns:repeat(3,minmax(0,1fr)); align-items:stretch; overflow-x:visible !important; }
  :host .tabs:has(> .tab-btn:nth-child(4):last-child), :host .tabs:has(> .tab-btn:nth-child(2):last-child) { grid-template-columns:repeat(2,minmax(0,1fr)); }
  :host .tabs:has(> .tab-btn:only-child) { grid-template-columns:minmax(0,1fr); }
  :host .tabs > .tab-btn { min-width:0 !important; padding-inline:4px !important; justify-content:center; text-align:center; white-space:normal !important; overflow-wrap:anywhere !important; line-height:1.25; }
}
.tip-banner { padding-block:0 !important; }
.tip-banner[open] { padding-bottom:14px !important; }
.tip-banner > .tip-banner-title { box-sizing:border-box; min-height:44px; margin:0; padding-block:11px; line-height:22px; cursor:pointer; }
:host .tabs:not([hidden]) { margin-bottom:16px !important; }
:host .tab-panel { padding:0 !important; }
:host .tab-panel > .ha-sentences-section, :host .tab-panel > .test-section { padding:0 !important; }
:host .tab-panel > :is(.ha-sentences-section, .test-section) > h2:first-child { margin-top:0 !important; }
/* end 5.4.1 tab rows */`;

// 5.4.2: admin-only controls a household member sees greyed with the reason,
// and the bar that offers Undo for 30 seconds after a deletion.
const SM_UNDO_MS = 30000;
const SM_ACTIONS_CSS = `
/* 5.4.2 actions */
.sm-admin-reason { margin:0 0 12px; font-size:13px; line-height:1.5; color:var(--secondary-text-color,#64748b); }
:host .btn[data-sm-admin-only]:disabled, :host .btn[aria-busy="true"] { opacity:.5; cursor:not-allowed; }
:host .btn-secondary:disabled, :host .btn-small:disabled, :host .btn-danger:disabled { opacity:.5; cursor:not-allowed; }
.sm-undo { position:fixed; z-index:1001; inset-inline:12px; bottom:16px; max-width:480px; margin-inline:auto; box-sizing:border-box; display:flex; flex-wrap:wrap; align-items:center; gap:8px 12px; padding:10px 14px; border-radius:8px; background:var(--primary-text-color,#1f2937); color:var(--primary-background-color,#fff); font-size:14px; box-shadow:0 4px 16px rgba(0,0,0,.25); }
.sm-undo > span { flex:1 1 180px; min-width:0; }
.sm-undo > button { min-height:40px; padding:6px 14px; border:0; border-radius:6px; background:var(--primary-color,#03a9f4); color:var(--text-primary-color,#fff); font:inherit; font-weight:600; cursor:pointer; }
.sm-undo > button:disabled { opacity:.6; cursor:default; }
/* 5.4.3: white on fixed colours reads the same in the light and dark theme. A confirmation lets clicks through. */
:host .notification { top:20px; right:20px; box-sizing:border-box; display:flex; align-items:flex-start; gap:12px; max-width:min(480px,calc(100vw - 24px)); max-height:50vh; overflow:auto; border:1px solid rgba(255,255,255,.35); color:#fff; line-height:1.4; overflow-wrap:anywhere; }
:host .notification > span { flex:1 1 auto; min-width:0; }
:host .notification-success { background:#166534; pointer-events:none; }
:host .notification-info { background:#1e40af; pointer-events:none; }
:host .notification-error { background:#b91c1c; padding:4px 4px 4px 16px; }
:host .notification-error > span { padding-block:10px; }
:host .notification > button { flex:none; position:sticky; top:0; width:44px; height:44px; padding:0; border:0; border-radius:4px; background:#b91c1c; color:#fff; font:inherit; font-size:20px; line-height:1; cursor:pointer; }
:host .notification > button:focus-visible { outline:2px solid #fff !important; outline-offset:-4px; }
@media (max-width:520px) { :host .notification { top:12px; right:12px; } }
@media (prefers-reduced-motion:reduce) { :host .notification { animation:none; } }
/* end 5.4.2 actions */`;

// HA_PANEL_TOOLBAR_START
// HA Tools panel toolbar 1.0.0: self-contained, no dependencies; copy as is.
// A sidebar panel registered with panel_custom (embed_iframe: false) receives
// hass, narrow and panel from Home Assistant but no header of its own. On a
// phone (narrow) or with the sidebar hidden, Home Assistant's own panels show
// a toolbar with ha-menu-button and the title; this adds the same toolbar and
// leaves the wide layout untouched. Usage in the panel element:
//   this._toolbar = createPanelToolbar();
//   set panel(v) / set narrow(v) / set hass(v): store the value, then sync;
//   after every render that replaces the shadow root's content: sync again.
//   sync: this._toolbar.sync(this.shadowRoot, { hass, narrow, panel, title })
// Cards (no panel property) never get a toolbar.
const createPanelToolbar = () => {
  const CSS = '.hat-panel-toolbar{display:flex;align-items:center;box-sizing:border-box;' +
    'height:calc(var(--header-height,56px) + var(--safe-area-inset-top,0px));padding:var(--safe-area-inset-top,0px) 12px 0;' +
    'position:sticky;top:0;z-index:4;font-size:20px;font-weight:400;' +
    'background:var(--app-header-background-color,var(--primary-color));color:var(--app-header-text-color,var(--text-primary-color,#fff));' +
    'border-bottom:var(--app-header-border-bottom,none)}' +
    '.hat-panel-toolbar .hat-panel-title{margin-inline-start:24px;flex:1;min-width:0;line-height:20px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}';
  let bar = null, menu = null, heading = null;
  return {
    sync(root, { hass, narrow, panel, title } = {}) {
      const wanted = !!root && !!panel && !!hass && (narrow === true || hass.dockedSidebar === 'always_hidden');
      if (!wanted) { if (bar?.parentNode) bar.remove(); return false; }
      if (!bar) {
        const doc = root.ownerDocument || document;
        bar = doc.createElement('div');
        bar.className = 'hat-panel-toolbar';
        const style = doc.createElement('style');
        style.textContent = CSS;
        menu = doc.createElement('ha-menu-button');
        heading = doc.createElement('div');
        heading.className = 'hat-panel-title';
        bar.append(style, menu, heading);
      }
      menu.hass = hass;
      menu.narrow = narrow === true;
      const text = String(title || panel.title || '');
      if (heading.textContent !== text) heading.textContent = text;
      if (root.firstChild !== bar) root.prepend(bar);
      return true;
    },
  };
};
// HA_PANEL_TOOLBAR_END

class HASentenceManager extends HTMLElement {
  constructor() {
    super();
    this._toolId = this.tagName.toLowerCase().replace('ha-', '');
    this._lang = (navigator.language || '').startsWith('pl') ? 'pl' : 'en';
    this._hass = null;
    this._dataEpoch = 0;
    this._sentenceReadsPending = 0;
    this._sentenceListGeneration = 0;
    this._sentenceGroupGeneration = 0;
    this._visibilityHandler = () => {
      if (!this.ownerDocument.hidden && this._hass) this._revalidateSentenceAccess();
    };
    this._sentenceUserId = undefined;
    this.config = {};
    this.sentences = [];           // populated from integration WS API once `hass` is set
    this._sentencesLoaded = false; // becomes true after the first _reloadFromApi()
    this._currentLanguage = null;  // user-selected filter (null = show all languages)
    this._apiError = null;
    this.currentTab = 'ha-sentences';
    this.editingId = null;
    this.editingIndex = null;      // legacy index alias still used by a few helpers
    this._haSentences = null;
    this._haSentencesLoading = false;
    this._haSentencesError = null;
    this._haImportText = '';
    this._autoDetectRan = false;
    this._testResultHA = null;
    this._testLoading = false;
    this._testDraft = '';
    this._importDraft = '';
    this._importResult = null;
    this._importBusy = false;
    // W6 state belongs to this card/session; no global or persistent report cache.
    this._reportRevision = 0;
    this._reportSourceEpoch = 0;
    this._reportObserved = null;
    this._reportContext = null;
    this._reportSnapshot = null;
    this._reportConnectionRef = undefined;
    this._reportConnectionSerial = 0;
    this._reportConnectionOffline = false;
    this._reportConnectionWasOnline = undefined;
    this._reportConnectionListeners = [];
    this._reportExport = null;
    this._reportExportLanguage = null;
    this._reportLocaleNeedsRefresh = false;
    this._reportDownloadPending = false;
    this._reportLocaleTimer = null;
    this._reportDownloadUrls = new Map();
    // --- Throttle fields ---
    this._lastRenderTime = 0;
    this._renderScheduled = false;
    this._firstHassRender = false;
    this._disconnectPending = false;
    // Intent sections the user collapsed on the HA Sentences tab.
    this._collapsedIntents = new Set();
    this.templateLibrary = {
      lights: [
        { trigger: 'Turn on {area} lights', intent: 'turn_on', slots: { area: 'string' } },
        { trigger: 'Turn off {area} lights', intent: 'turn_off', slots: { area: 'string' } },
        { trigger: 'Set {area} brightness to {level} percent', intent: 'set_brightness', slots: { area: 'string', level: 'number' } },
      ],
      climate: [
        { trigger: 'Set temperature to {degrees} degrees', intent: 'set_temperature', slots: { degrees: 'number' } },
        { trigger: 'Set {room} thermostat to {temperature}', intent: 'set_room_temp', slots: { room: 'string', temperature: 'number' } },
      ],
      media: [
        { trigger: 'Play {playlist}', intent: 'play_media', slots: { playlist: 'string' } },
        { trigger: 'Pause music', intent: 'pause_media', slots: {} },
        { trigger: 'Next track', intent: 'next_track', slots: {} },
      ],
      covers: [
        { trigger: 'Open {cover_name} blinds', intent: 'open_cover', slots: { cover_name: 'string' } },
        { trigger: 'Close {cover_name}', intent: 'close_cover', slots: { cover_name: 'string' } },
      ],
      locks: [
        { trigger: 'Lock the {lock_name}', intent: 'lock', slots: { lock_name: 'string' } },
        { trigger: 'Unlock the {lock_name}', intent: 'unlock', slots: { lock_name: 'string' } },
      ],
      scenes: [
        { trigger: 'Activate {scene_name}', intent: 'activate_scene', slots: { scene_name: 'string' } },
        { trigger: 'Turn on {scene_name} scene', intent: 'activate_scene', slots: { scene_name: 'string' } },
      ],
    };
  }

  setConfig(config) {
    // DB1 keys (variant, appearance, actions, ...) are validated by the shared
    // layout module and may throw; keys read before 5.4 never throw.
    const safeConfig = config && typeof config === 'object' && !Array.isArray(config) ? config : {};
    const layout = SM_LAYOUT_API.normalizeCardLayoutConfig(safeConfig, SM_LAYOUT);
    const wasSmall = this._isSmall();
    this._raw = safeConfig;
    this._layout = layout;
    if (this._isSmall()) {
      // Small sizes read entity states only: the full card's reads, timers and
      // listeners stop, and the summary replaces its markup.
      this.config = safeConfig;
      if (!wasSmall && this.isConnected) this._leaveFullCard();
      if (this._hass && this.isConnected) this._renderSmall();
      return;
    }
    if (wasSmall) this._leaveSmallCard();
    const previousTab = this.currentTab;
    const previousDefault = this.config.default_tab;
    this.config = safeConfig;
    const tabs = _configuredSentenceTabs(safeConfig);
    this._roleHiddenTab = null;
    if (safeConfig.default_tab !== previousDefault || !tabs.includes(this.currentTab)) {
      this.currentTab = tabs.includes(safeConfig.default_tab) ? safeConfig.default_tab : tabs[0];
    }
    if (!tabs.includes('editor')) this._dropEditorDraft();
    if (wasSmall) {
      // A size change from the small summary starts the full card as a new connection.
      this._enterFullCard();
      return;
    }
    if (this.currentTab === previousTab) this._renderPreservingDrafts();
    else this.render();
    this._scheduleInitialSentenceDetection();
  }

  set hass(hass) {
    if (this._isSmall()) {
      // Small sizes read entity states only: no sentence read and no WebSocket call.
      this._hass = hass;
      if (hass?.language) this._lang = hass.language.startsWith('pl') ? 'pl' : 'en';
      if (this._fullDialog?.isConnected) this._fullDialog.hass = hass; else this._fullDialog = null;
      if (hass && this.isConnected) this._renderSmall();
      return;
    }
    if (hass) this._reportDisposed = false;
    const previousLanguage = this._lang;
    // Theme luminance reads computed CSS. Only a new HA themes object or a
    // changed selected theme (or a new connection, see connectedCallback) can
    // change it; ordinary state pushes must not force style reads.
    if (!this._themeApplied || this._hass?.themes !== hass?.themes
        || this._hass?.selectedTheme !== hass?.selectedTheme) this._applyTheme(hass);

    if (hass?.language) this._lang = hass.language.startsWith('pl') ? 'pl' : 'en';    const prevHass = this._hass;
    const permissionsChanged = this._sentenceAdmin !== (hass?.user?.is_admin === true);
    const identityChanged = this._sentenceUserId !== undefined && this._sentenceUserId !== hass?.user?.id;
    if ((prevHass && permissionsChanged) || identityChanged || !hass) {
      this._invalidateSession(!!hass && !identityChanged && !!prevHass);
      this._lastHtml = null;
    }
    this._sentenceUserId = hass?.user?.id;
    this._sentenceAdmin = hass?.user?.is_admin === true;
    this._hass = hass;
    if (prevHass && permissionsChanged && hass) this._revalidateSentenceAccess();
    this._scheduleSentenceRefresh();
    this._syncSentenceReportState();
    if (!hass) {
      this._destroySentenceReport();
      this._firstHassRender = false;
      this.shadowRoot?.replaceChildren();
      return;
    }
    if (!this._sentencesLoaded) {
      // Load persisted sentences from the integration once HA is connected.
      this._sentencesLoaded = true;
      this._reloadFromApi({ preserveDrafts: true });
    }
    if (!this._firstHassRender) {
      this._firstHassRender = true;
      this.render();
      this._lastRenderTime = Date.now();
      this._scheduleInitialSentenceDetection();
      this._showStoppedImport();
      return;
    }
    if (permissionsChanged || identityChanged) this.render();
    else if (previousLanguage !== this._lang) { this._relocalizeSentenceMessages(); this._renderPreservingDrafts(); }
    this._updateSentenceReportAvailability();
    this._refreshSentenceReportLocale();
    // The panel toolbar also follows a sidebar hidden in the user profile.
    this._syncPanelToolbar();
    this._showStoppedImport();
    // Only re-render on hass update if entities actually changed
    // Sentence Manager has no entity dependencies — skip re-render on hass updates
    // Re-rendering is handled explicitly by user actions (tab switch, save, etc.)
  }

  _applyTheme(hass) {
    this._themeApplied = this.isConnected;
    try {
      const style = this.isConnected ? getComputedStyle(this) : null;
      var _bg = style ? (style.getPropertyValue('--card-background-color') || style.getPropertyValue('--primary-background-color') || '').trim() : '';
      var _d = false;
      if (_bg) {
        var _h, _r, _g, _b, _m;
        if (_bg.charAt(0) === '#') { _h = _bg.slice(1); if (_h.length === 3) _h = _h.replace(/(.)/g, '$1$1'); _r = parseInt(_h.slice(0,2),16); _g = parseInt(_h.slice(2,4),16); _b = parseInt(_h.slice(4,6),16); }
        else { _m = _bg.match(/[\d.]+/g); if (_m) { _r = +_m[0]; _g = +_m[1]; _b = +_m[2]; } }
        if (_r != null) _d = (0.2126*_r + 0.7152*_g + 0.0722*_b) / 255 < 0.5;
      } else if (hass && hass.themes) { _d = !!hass.themes.darkMode; }
      this.classList.toggle('bento-dark', _d);
    } catch (e) {}
  }

  _scheduleInitialSentenceDetection() {
    if (this.currentTab !== 'ha-sentences' || !this._hass || this._autoDetectRan || this._haSentences) return;
    clearTimeout(this._detectTimer);
    const epoch = this._dataEpoch;
    this._detectTimer = setTimeout(() => {
      if (this._disconnectPending || epoch !== this._dataEpoch || !this._hass ||
          this.currentTab !== 'ha-sentences' || this._autoDetectRan || this._haSentencesLoading || this._haSentences) return;
      this._autoDetectRan = true;
      this._autoDetectIntents();
    }, 500);
  }

  _renderPreservingDrafts() {
    const active = this.shadowRoot?.activeElement;
    const tabFocus = _rememberTabFocus(this);
    const fields = Array.from(this.shadowRoot?.querySelectorAll('.tab-content :is(input, textarea, select)[id]:not([readonly])') || [])
      .map(field => ({
        id: field.id, value: field.value, checked: field.checked,
        scrollTop: field.scrollTop, scrollLeft: field.scrollLeft,
      }));
    // Slot rows are created while editing and retain their removal listeners.
    const slotContainer = this.shadowRoot?.querySelector('#slots-container');
    const slotRows = Array.from(slotContainer?.children || []);
    const selection = active && 'selectionStart' in active ? {
      start: active.selectionStart, end: active.selectionEnd, direction: active.selectionDirection,
    } : null;
    this.render();
    if (!this.shadowRoot) return;
    const currentSlots = this.shadowRoot.querySelector('#slots-container');
    if (currentSlots && currentSlots !== slotContainer) {
      for (const row of slotRows) {
        const remove = row.querySelector('.remove-slot-btn');
        if (remove) remove.textContent = this._lang === 'pl' ? 'Usuń' : 'Remove';
        currentSlots.appendChild(row);
      }
    }
    for (const field of fields) {
      const current = this.shadowRoot.getElementById(field.id);
      if (!current) continue;
      current.value = field.value;
      if (field.checked !== undefined) current.checked = field.checked;
      current.scrollTop = field.scrollTop;
      current.scrollLeft = field.scrollLeft;
    }
    this._filterSentenceList();
    if (tabFocus) return;
    const current = active?.id ? this.shadowRoot.getElementById(active.id)
      : active?.isConnected ? active : null;
    if (current) {
      current.focus({ preventScroll: true });
      if (selection?.start != null && typeof current.setSelectionRange === 'function') {
        current.setSelectionRange(selection.start, selection.end, selection.direction);
      }
    }
  }

  get hass() {
    return this._hass;
  }

  get _t() {
    const T = {
      pl: {
        title: 'Mened\u017Cer Zda\u0144',
        loading: 'Wczytywanie...',
        noData: 'Brak danych',
        error: 'B\u0142\u0105d',
        save: 'Zapisz',
        cancel: 'Anuluj',
        delete: 'Usu\u0144',
        edit: 'Edytuj',
        add: 'Dodaj',
        search: 'Szukaj...',
        sentences: 'Zdania',
        intents: 'Intencje',
        responses: 'Odpowiedzi',
        saved: 'Zapisano',
        deleted: 'Usuni\u0119to',
        confirmDelete: 'Czy na pewno chcesz usun\u0105\u0107?',
        customActionDesc: 'Przygotuj YAML automatyzacji z wyzwalaczem zdania. Wklej go w edytorze YAML nowej automatyzacji w HA. Ten formularz niczego nie zapisuje ani nie uruchamia.',
        triggerPhraseEg: 'np. włącz tryb filmowy',
        helpTitle: 'Jak działają komendy głosowe?',
        helpEditor: 'Editor — tworzysz zdania (sentences), które HA rozpoznaje jako komendy głosowe.',
        helpSyntax: 'Składnia: użyj [opcja1|opcja2] dla alternatyw, {slot_name} dla zmiennych.',
        helpIntent: 'Intent — nazwa akcji (np. TurnOnLight). HA mapuje intent na automatyzację.',
        helpTest: 'Test — sprawdź w zakładce Test, do którego intentu pasuje zdanie; nic nie jest wykonywane.',
        helpImportExport: 'Import/Export — eksportuj do YAML, importuj wklejony YAML.',
        helpExample: '[włącz|zapal] [światło|lampę] w {room}',
        detectViaAPI: 'Wykryte przez Conversation API',
        language: 'Język:',
        categoryBaby: '👶 Dziecko',
        categoryLighting: '💡 Oświetlenie',
        categoryClimate: '🌡️ Klimat',
        categoryMedia: '🎵 Media',
        categoryCovers: '🏠 Rolety',
        categorySecurity: '🔒 Bezpieczeństwo',
        categoryScenes: '🎭 Sceny',
        categoryOther: '🔧 Inne',
        intentsCount: 'Intentów',
        sentencesCount: 'Zdań',
        slotListsTitle: '📖 Listy slotów',
        valuesLabel: 'wartości',
        refreshBtn: 'Odśwież',
        directoryStructure: 'Struktura katalogów:',
        autoDetectHint: 'Odczytuje zapisane zdania z integracji bez uruchamiania komend głosowych.',
        pasteYamlHint: 'Skopiuj zawartość pliku YAML z katalogu custom_sentences i wklej poniżej.',
        customVoiceCommands: 'Niestandardowe komendy głosowe skonfigurowane w Home Assistant.',
        importedSentences: 'Zaimportowano {count} zdań z HA',
        allSentencesExist: 'Wszystkie zdania już istnieją w edytorze',
        detectedIntents: 'Wykryto {count} działających intentów!',
        noCustomIntents: 'Nie wykryto żadnych custom intentów.',
        inputLabel: 'Wejście:',
        responseLabel: 'Odpowiedź HA:',
        errorLabel: 'Błąd:',
        testDirectly: 'Sprawdź, do którego intentu Home Assistant dopasuje zdanie, bez jego wykonywania.',
        enterVoiceCommand: 'Wpisz komendę głosową...',
        quickTest: 'Szybki test:',
        quickTestLight: 'światło',
        quickTestTemp: 'temperatura',
        quickTestBlinds: 'rolety',
        quickTestWeather: 'pogoda',
        quickTestAllOff: 'wszystkie wył',
        yamlParsedSuccess: 'YAML sparsowany pomyślnie!',
        noIntentsFound: 'Nie znaleziono intentów w YAML',
        loadingCustomSentences: 'Wczytywanie custom sentences z HA...',
        customSentencesInfo: 'HA automatycznie wczytuje pliki YAML z katalogu config/custom_sentences/ dla każdego języka (np. pl/, en/). Narzędzie szuka w katalogu skonfigurowanego języka.',
        configYamlNote: 'ℹ️ Nie trzeba nic dodawać do configuration.yaml — HA automatycznie wykrywa pliki w tym katalogu po restarcie.',
        autoDetect: '📍 Automatyczne wykrywanie',
        pasteYaml: '📋 Wklej YAML',
        newFile: 'Nowy plik...',
        orEnterFileName: 'lub wpisz nazwę nowego pliku...',
        pasteContent: 'Wklej zawartość...',
      },
      en: {
        title: 'Sentence Manager',
        loading: 'Loading...',
        noData: 'No data',
        error: 'Error',
        save: 'Save',
        cancel: 'Cancel',
        delete: 'Delete',
        edit: 'Edit',
        add: 'Add',
        search: 'Search...',
        sentences: 'Sentences',
        intents: 'Intents',
        responses: 'Responses',
        saved: 'Saved',
        deleted: 'Deleted',
        confirmDelete: 'Are you sure you want to delete?',
        customActionDesc: 'Prepare automation YAML with a sentence trigger. Paste it into the YAML editor of a new HA automation. This form does not save or run anything.',
        triggerPhraseEg: 'e.g. turn on movie mode',
        helpTitle: 'How do voice commands work?',
        helpEditor: 'Editor — you create sentences that HA recognizes as voice commands.',
        helpSyntax: 'Syntax: use [option1|option2] for alternatives, {slot_name} for variables.',
        helpIntent: 'Intent — the action name (e.g., TurnOnLight). HA maps the intent to automation.',
        helpTest: 'Test — check in the Test tab which intent a sentence matches; nothing is executed.',
        helpImportExport: 'Import/Export — export to YAML, import pasted YAML.',
        helpExample: '[turn on|light] [light|lamp] in {room}',
        detectViaAPI: 'Detected via Conversation API',
        language: 'Language:',
        categoryBaby: '👶 Baby',
        categoryLighting: '💡 Lighting',
        categoryClimate: '🌡️ Climate',
        categoryMedia: '🎵 Media',
        categoryCovers: '🏠 Covers',
        categorySecurity: '🔒 Security',
        categoryScenes: '🎭 Scenes',
        categoryOther: '🔧 Other',
        intentsCount: 'Intents',
        sentencesCount: 'Sentences',
        slotListsTitle: '📖 Slot Lists',
        valuesLabel: 'values',
        refreshBtn: 'Refresh',
        directoryStructure: 'Directory structure:',
        autoDetectHint: 'Reads saved sentences from the integration without running voice commands.',
        pasteYamlHint: 'Copy YAML file content from custom_sentences directory and paste below.',
        customVoiceCommands: 'Custom voice commands configured in Home Assistant.',
        importedSentences: 'Imported {count} sentences from HA',
        allSentencesExist: 'All sentences already exist in editor',
        detectedIntents: 'Detected {count} working intents!',
        noCustomIntents: 'No custom intents detected.',
        inputLabel: 'Input:',
        responseLabel: 'HA Response:',
        errorLabel: 'Error:',
        testDirectly: 'Check which intent Home Assistant matches a sentence to, without running it.',
        enterVoiceCommand: 'Enter voice command...',
        quickTest: 'Quick test:',
        quickTestLight: 'light on',
        quickTestTemp: 'temperature',
        quickTestBlinds: 'blinds',
        quickTestWeather: 'weather',
        quickTestAllOff: 'all off',
        yamlParsedSuccess: 'YAML parsed successfully!',
        noIntentsFound: 'No intents found in YAML',
        loadingCustomSentences: 'Loading custom sentences from HA...',
        customSentencesInfo: 'HA automatically loads YAML files from config/custom_sentences/ directory for each language (e.g., pl/, en/). The tool searches in the configured language directory.',
        configYamlNote: 'ℹ️ No need to add anything to configuration.yaml — HA automatically detects files in this directory after restart.',
        autoDetect: '📍 Auto Detection',
        pasteYaml: '📋 Paste YAML',
        newFile: 'New file...',
        orEnterFileName: 'or enter new file name...',
        pasteContent: 'Paste content...',
      },
    };
    return T[this._lang] || T.en;
  }

  static getConfigElement() {
    return document.createElement('ha-sentence-manager-editor');
  }

  getCardSize() { return SM_LAYOUT_API.cardSize(this._layout || { variant: null }, SM_LAYOUT); }

  getGridOptions() { return SM_LAYOUT_API.cardGridOptions(this._layout || { variant: null }, SM_LAYOUT); }

  _isSmall() { return SM_SMALL_VARIANTS.includes(this._layout?.variant); }

  // Full card -> small summary while connected: the same teardown as a real
  // disconnect (reads fenced, timers, listeners and the report stopped), but
  // hass stays so the summary renders at once.
  _leaveFullCard() {
    const hass = this._hass;
    this.ownerDocument.removeEventListener('visibilitychange', this._visibilityHandler);
    this._tabResizeObserver?.disconnect(); this._tabResizeObserver = null; this._tabContainerWidth = null; this.removeAttribute('data-responsive-tabs-observed');
    this._destroySentenceReport();
    this._invalidateSession();
    this._sentenceUserId = undefined;
    this._firstHassRender = false;
    this._lastHtml = null;
    this.shadowRoot?.replaceChildren();
    this._renderedMode = null;
    this._hass = hass;
  }

  _leaveSmallCard() {
    this._unbindSmall?.(); this._unbindSmall = null;
    this._lastSmallHtml = null; this._renderedMode = null;
    if (this._fullDialog?.isConnected) this._fullDialog.close();
    this._fullDialog = null;
    this.shadowRoot?.replaceChildren();
  }

  // Small summary -> full card: hand hass over as on a first connection, so
  // the full card loads its sentences once.
  _enterFullCard() {
    const hass = this._hass;
    this._hass = null;
    this._sentenceUserId = undefined;
    this._sentencesLoaded = false;
    this._firstHassRender = false;
    this._themeApplied = false;
    if (this.isConnected) this.connectedCallback();
    if (hass) this.hass = hass;
  }

  // Administrator only, when ha_sentence_manager.reload exists and the card
  // finds the integration's entities (the service also exists while unloaded).
  _smallActions() {
    const hass = this._hass;
    if (hass?.user?.is_admin !== true || !hass.services?.[SM_DOMAIN]?.reload || smSummaryData(hass).source === 'none') return [];
    const pl = this._lang === 'pl';
    return [{ id: 'reload', label: pl ? 'Przeładuj zdania' : 'Reload sentences', icon: 'mdi:reload', disabled: !!this._smallReloadBusy }];
  }

  _smallGesture(which) {
    const descriptor = SM_LAYOUT_API.tapAction(this._layout, which);
    if (descriptor.kind === 'open-full') {
      const title = typeof this._raw?.title === 'string' && this._raw.title.trim() ? this._raw.title : 'Sentence Manager';
      this._fullDialog = SM_LAYOUT_API.openFullCardDialog(this, SM_TAG, SM_LAYOUT_API.fullConfigFor(this._raw), { hass: this._hass, title, language: this._lang });
      return true;
    }
    return SM_LAYOUT_API.fireTapAction(this, descriptor, null);
  }

  _renderSmall() {
    const root = this.shadowRoot || this.attachShadow({ mode: 'open' });
    if (this._renderedMode !== 'small' || !root.querySelector('[data-sm-small]')) {
      this._unbindSmall?.(); this._unbindSmall = null;
      root.innerHTML = `<style>${SM_LAYOUT_API.layoutCss}${SM_SMALL_CSS}</style><div data-sm-small></div>`;
      this._renderedMode = 'small'; this._lastSmallHtml = null;
    }
    const host = root.querySelector('[data-sm-small]');
    const summary = smSummary(this._hass, { actions: this._smallActions() });
    const markup = SM_LAYOUT_API.renderSummary(this._layout, summary, _esc);
    const html = `${markup}\u0000${JSON.stringify([summary.detail, summary.parts, summary.short])}`;
    if (html === this._lastSmallHtml) return;
    const active = root.activeElement;
    const focusAction = active?.dataset?.hatAction || this._smallRefocus || null;
    const focusOpen = active?.hasAttribute?.('data-hat-open');
    this._unbindSmall?.();
    this._lastSmallHtml = html;
    host.innerHTML = markup;
    smDecorateSmall(host, summary, typeof this._layout?.name === 'string' && this._layout.name ? this._layout.name : '');
    const open = host.querySelector('[data-hat-open]');
    const gesture = which => SM_LAYOUT_API.tapAction(this._layout, which).kind !== 'none' ? () => this._smallGesture(which) : undefined;
    this._unbindSmall = open ? SM_LAYOUT_API.bindCardActions(open, { tap: () => this._smallGesture('tap'), hold: gesture('hold'), doubleTap: gesture('double_tap') }) : null;
    host.querySelectorAll('[data-hat-action]').forEach(button => button.addEventListener('click', event => {
      event.stopPropagation();
      if (button.dataset.hatAction === 'reload') this._smallReload();
    }));
    const action = focusAction ? host.querySelector(`[data-hat-action="${focusAction.replace(/[^a-z0-9_]/g, '')}"]`) : null;
    // A busy (disabled) action cannot hold focus; it gets it back when enabled.
    this._smallRefocus = action?.disabled ? focusAction : null;
    const refocus = action && !action.disabled ? action : focusOpen ? open : null;
    refocus?.focus({ preventScroll: true });
  }

  // Reloading makes Assist use the sentence files as they are on disk, so it
  // asks first. It calls the administrator service; nothing else is written.
  async _smallReload() {
    const hass = this._hass;
    if (this._smallReloadBusy || hass?.user?.is_admin !== true || !hass.services?.[SM_DOMAIN]?.reload) return;
    const pl = this._lang === 'pl';
    const view = this.ownerDocument.defaultView;
    const question = pl
      ? 'Przeładować teraz własne zdania w Assist? Komendy głosowe zaczną używać plików zdań w obecnej postaci.'
      : 'Reload custom sentences in Assist now? Voice commands will use the sentence files as they are now.';
    if (!view.confirm(question)) return;
    this._smallReloadBusy = true;
    this._renderSmall();
    let failure = null;
    // The last argument keeps Home Assistant from adding its own message: this card shows one, with the reason.
    try { await hass.callService(SM_DOMAIN, 'reload', {}, undefined, false); }
    catch (error) { failure = error ?? {}; }
    this._smallReloadBusy = false;
    if (!this.isConnected || !this._isSmall()) return;
    this._renderSmall();
    let message = pl ? 'Zdania przeładowane.' : 'Sentences reloaded.';
    if (failure) {
      message = `${pl ? 'Nie udało się przeładować zdań.' : 'The sentences could not be reloaded.'} ${_sentenceSaveErrorText(failure, this._lang, 'reload')}`;
    }
    this.dispatchEvent(new CustomEvent('hass-notification', { bubbles: true, composed: true, detail: { message } }));
  }

  static getStubConfig() {
    return {
      type: 'custom:ha-sentence-manager',
      title: 'Sentence Manager',
      language: 'pl',
    };
  }

  // --- ha_sentence_manager integration WS API ---
  // Sentences live in HA's `custom_sentences/<lang>/ha_sentence_manager_<intent>.yaml`.
  // No browser localStorage for application data: every create/update/delete
  // round-trips through the companion Python integration, which is the source of truth.
  _canManageSentences() { return !this._disconnectPending && this._hass?.user?.is_admin === true; }

  _sentenceAdminMessage() {
    return this._lang === 'pl'
      ? 'Tylko administrator może tworzyć, zmieniać i usuwać zdania. Możesz przeglądać oraz eksportować zapisane zdania.'
      : 'Only an administrator can create, change or delete sentences. You can view and export saved sentences.';
  }

  _requireSentenceAdmin() {
    if (!this._canManageSentences()) throw Object.assign(new Error(this._sentenceAdminMessage()), { code: 'unauthorized' });
  }

  // A household member sees the administrator's controls greyed, with the
  // reason once above them (5.4.2). The controls carry no action.
  _sentenceAdminReason(id) {
    return `<p class="sm-admin-reason" id="${_esc(id)}" role="note">${_esc(this._sentenceAdminMessage())}</p>`;
  }
  _sentenceAdminButton(label, reasonId, extra = '') {
    return `<button type="button" class="btn ${_esc(extra)}" data-sm-admin-only disabled aria-describedby="${_esc(reasonId)}" title="${_esc(this._sentenceAdminMessage())}">${_esc(label)}</button>`;
  }

  _sentenceReadOnlyNotice() {
    return `<div role="status" style="padding:16px;line-height:1.6;color:var(--bento-text-secondary,#64748b);">${_esc(this._sentenceAdminMessage())}</div>`;
  }

  async _apiList(language = null) {
    if (!this._hass) return [];
    const msg = { type: 'ha_sentence_manager/list' };
    if (language) msg.language = language;
    return await this._hass.callWS(msg);
  }
  // A change whose reply was lost may be saved without Assist knowing it. The next action
  // that finds the change in place then reloads Assist as well.
  async _callSentenceWrite(message) {
    const epoch = this._dataEpoch;
    try { return await this._hass.callWS(message); }
    catch (e) {
      if (_isUnconfirmed(e) && epoch === this._dataEpoch) this._assistReloadOwed = epoch;
      throw e;
    }
  }
  _owesAssistReload() { return this._assistReloadOwed === this._dataEpoch; }
  async _apiCreate(payload) {
    this._requireSentenceAdmin();
    if (!this._hass) throw Object.assign(new Error('Home Assistant connection not ready'), { code: 3 });
    const epoch = this._dataEpoch;
    const result = await this._callSentenceWrite({ type: 'ha_sentence_manager/create', ...payload });
    if (epoch === this._dataEpoch) this._invalidateSentenceReads();
    return result;
  }
  // Save and Undo: when the reply to the same entry was lost, look for it before saving it
  // again, so that a second click does not add a second copy.
  async _apiCreateOnce(payload) {
    const key = _sortedJson(payload);
    const lost = this._unconfirmedCreate;
    if (lost?.key === key && lost.epoch === this._dataEpoch) {
      const stored = await this._apiList(null);
      const copy = item => item.language === payload.language && item.intent === payload.intent && item.sentences?.length === payload.sentences.length;
      if (Array.isArray(stored) && stored.some(item => !lost.known.has(item.id) && copy(item) && _compareEntry(payload, [item]) === 'same')) {
        this._unconfirmedCreate = null;
        return { ok: true };
      }
    }
    const known = lost?.key === key ? lost.known : new Set(this.sentences.map(item => item.id));
    const epoch = this._dataEpoch;
    try {
      const result = await this._apiCreate(payload);
      this._unconfirmedCreate = null;
      return result;
    } catch (e) {
      this._unconfirmedCreate = _isUnconfirmed(e) || lost?.key === key ? { key, known, epoch } : null;
      throw e;
    }
  }
  async _apiUpdate(sentence_id, patch, revision) {
    this._requireSentenceAdmin();
    if (!this._hass) throw Object.assign(new Error('Home Assistant connection not ready'), { code: 3 });
    const epoch = this._dataEpoch;
    const result = await this._callSentenceWrite({ type: 'ha_sentence_manager/update', sentence_id, patch, revision });
    if (epoch === this._dataEpoch && result?.ok !== false) this._invalidateSentenceReads();
    return result;
  }
  async _apiDelete(sentence_id, revision) {
    this._requireSentenceAdmin();
    if (!this._hass) throw Object.assign(new Error('Home Assistant connection not ready'), { code: 3 });
    const epoch = this._dataEpoch;
    const result = await this._callSentenceWrite({ type: 'ha_sentence_manager/delete', sentence_id, revision });
    if (epoch === this._dataEpoch && result?.ok !== false) this._invalidateSentenceReads();
    return result;
  }
  async _apiReload() {
    this._requireSentenceAdmin();
    if (!this._hass) return;
    try { const result = await this._hass.callWS({ type: 'ha_sentence_manager/reload' }); if (result?.ok === true) this._assistReloadOwed = null; return result?.ok === true; }
    catch (e) { console.warn('[ha-sentence-manager] reload failed'); return false; }
  }
  _invalidateSentenceReads() {
    this._sentenceListGeneration++;
    this._sentenceGroupGeneration++;
    this._haSentencesLoading = false;
  }

  _revalidateSentenceAccess() {
    this._invalidateSentenceReads();
    this._sentenceAccessPending = true;
    this._sentencesLoaded = true;
    this._renderPreservingDrafts();
    this._reloadFromApi({ preserveDrafts: true, background: true, refreshGroup: true });
  }

  _scheduleSentenceRefresh() {
    if (!this.isConnected || !this._hass || this._sentenceRefreshTimer) return;
    this._sentenceRefreshTimer = setInterval(() => {
      if (this.ownerDocument.hidden || this._sentenceReadsPending || this._haSentencesLoading) return;
      this._reloadFromApi({ preserveDrafts: true, background: true });
    }, 30000);
  }

  _updateSentenceReadAccess(error) {
    if (error?.code === 'unauthorized') {
      this._sentenceReadDenied = true;
      this.sentences = [];
      this._haSentences = null;
      this._haSentencesError = this._sentenceReadDeniedMessage();
    } else if (!error) {
      if (this._sentenceReadDenied) this._haSentencesError = null;
      this._sentenceReadDenied = false;
    }
  }

  _sentenceReadDeniedMessage() {
    return this._lang === 'pl'
      ? 'Administrator ograniczył dostęp do zapisanych zdań.'
      : 'Your administrator has restricted access to saved sentences.';
  }

  _groupHaSentences(items) {
    const grouped = { language: null, languages: [], intents: Object.create(null), lists: Object.create(null), entries: [] };
    const languages = new Set();
    for (const item of items) {
      const intent = item.intent || (this._lang === 'pl' ? 'Brak danych' : 'No data');
      (grouped.intents[intent] ||= []).push(...(item.sentences || []));
      if (typeof item.language === 'string' && item.language) languages.add(item.language);
      grouped.entries.push({ language: item.language || '', intent: item.intent, sentences: item.sentences || [], slots: item.slot_values || item.slots || {}, response: item.response || '' });
    }
    // Label only the languages actually listed, not the configured one.
    grouped.languages = [...languages].sort();
    grouped.language = grouped.languages.length === 1 ? grouped.languages[0] : null;
    return Object.keys(grouped.intents).length ? grouped : null;
  }

  async _reloadFromApi({ preserveDrafts = false, background = false, refreshGroup = false } = {}) {
    // Map server entries → card row model. Server returns
    //   {id, language, intent, sentences:[...], slots, response}
    // The card UI works on a single trigger phrase per row; when a server entry
    // contains multiple sentences (e.g. hand-edited YAML), the first one is
    // shown as `trigger` and the full list is preserved as `_allSentences`
    // so subsequent edits don't silently drop sibling phrases.
    const epoch = this._dataEpoch;
    this._sentenceReadsPending++;
    const previousError = this._apiError;
    const wasAccessPending = this._sentenceAccessPending;
    const requestedLanguage = this._currentLanguage;
    const listGeneration = ++this._sentenceListGeneration;
    const groupAll = (refreshGroup || (background && (this.currentTab === 'ha-sentences' || this._haSentences))) && !_hasOwn(this._haSentences, '_sourceFile');
    const groupGeneration = groupAll ? ++this._sentenceGroupGeneration : null;
    let items;
    try {
      items = await this._apiList(groupAll ? null : requestedLanguage || null);
      if (epoch === this._dataEpoch) this._sentenceReadsPending--;
      if (this._disconnectPending || epoch !== this._dataEpoch || listGeneration !== this._sentenceListGeneration || !this._hass) return;
      if (!groupAll && requestedLanguage !== this._currentLanguage) {
        this._reloadFromApi({ preserveDrafts: true, background, refreshGroup });
        return;
      }
      this._sentenceAccessPending = false;
      this._apiError = null;
      this._updateSentenceReadAccess();
    } catch (e) {
      if (epoch === this._dataEpoch) this._sentenceReadsPending--;
      if (this._disconnectPending || epoch !== this._dataEpoch || listGeneration !== this._sentenceListGeneration || !this._hass) return;
      if (e?.code === 'unauthorized') this._sentenceAccessPending = false;
      this._updateSentenceReadAccess(e);
      this._apiErrorCause = e;
      this._apiError = this._sentenceReadErrorText(e);
      if (background && this._apiError === previousError && !wasAccessPending) return;
      preserveDrafts ? this._renderPreservingDrafts() : this.render();
      return;
    }
    const applyGroup = groupAll && groupGeneration === this._sentenceGroupGeneration && !_hasOwn(this._haSentences, '_sourceFile');
    const grouped = applyGroup ? this._groupHaSentences(items) : this._haSentences;
    if (groupAll && this._currentLanguage) items = items.filter(item => item.language === this._currentLanguage);
    const rows = items.map(item => ({
      id: item.id,
      revision: item.revision,
      language: item.language,
      intent: item.intent,
      trigger: (item.sentences && item.sentences[0]) || '',
      slots: item.slots || {},
      _slotValues: item.slot_values || null,
      response: item.response || '',
      _allSentences: Array.isArray(item.sentences) ? item.sentences.slice() : [],
    }));
    if (background && !previousError && JSON.stringify(rows) === JSON.stringify(this.sentences) &&
        JSON.stringify(grouped) === JSON.stringify(this._haSentences) && !this._haSentencesError && !wasAccessPending) return;
    this.sentences = rows;
    this._haSentences = grouped;
    if (applyGroup) this._haSentencesError = null;
    preserveDrafts ? this._renderPreservingDrafts() : this.render();
  }
  _sentenceReadErrorText(error) {
    return this._sentenceReadDenied ? this._sentenceReadDeniedMessage() : _sentenceSaveErrorText(error, this._lang, true);
  }

  // Messages that stay on screen follow a change of the interface language.
  _relocalizeSentenceMessages() {
    if (this._apiError) this._apiError = this._sentenceReadErrorText(this._apiErrorCause);
    if (this._haSentencesError) this._haSentencesError = this._sentenceReadErrorText(this._apiErrorCause);
    if (this._haImportText) this._haImportText = this._haImportMessage?.() ?? this._haImportText;
    this._sentenceUndo?.label();
  }

  _integrationMissingHint() {
    return _sentenceMissingText(this._lang);
  }

  // v5: HA core does not expose a WS command to enumerate registered
  // intents — `assist_pipeline/list_intents` was never a real endpoint
  // (cf. core/homeassistant/components/assist_pipeline/websocket_api.py).
  // Surface a curated catalogue of built-in HA Assist intents as
  // suggestions for the "create sentence" form; the actual stored
  // sentences are always sourced from the integration via _apiList().
  loadIntents() {
    return [
      'HassTurnOn', 'HassTurnOff', 'HassLightSet', 'HassClimateSetTemperature',
      'HassClimateGetTemperature', 'HassWeatherGet', 'HassListAddItem',
      'HassListCompleteItem', 'HassMediaPause', 'HassMediaUnpause',
      'HassMediaNext', 'HassMediaPrevious', 'HassSetVolume', 'HassCancel',
      'HassNevermind', 'HassRespond', 'HassGetState', 'HassShoppingListAddItem',
      'HassVacuumStart', 'HassTimerStart', 'HassTimerCancel', 'HassTimerStatus',
    ];
  }

  // v5: the integration is the source of truth for custom_sentences files,
  // so this just re-reads from the integration's WS API and reshapes the
  // flat list into the {intents:{name:[sentences]}} structure the HA
  // Sentences tab renderer already understands. No browser-side file
  // reads, no Supervisor/REST endpoint guessing, no side-effects.
  async _loadHaSentences() {
    if (!this._hass || this._haSentencesLoading) return;
    const epoch = this._dataEpoch;
    const groupGeneration = ++this._sentenceGroupGeneration;
    const sourceAtStart = this._haSentences;
    this._haSentencesLoading = true;
    this._haSentencesError = null;
    this._renderPreservingDrafts();
    try {
      const items = await this._apiList(null);
      if (this._disconnectPending || epoch !== this._dataEpoch || groupGeneration !== this._sentenceGroupGeneration || !this._hass) return;
      this._apiError = null;
      this._updateSentenceReadAccess();
      if (this._haSentences === sourceAtStart || !_hasOwn(this._haSentences, '_sourceFile')) this._haSentences = this._groupHaSentences(items || []);
    } catch (e) {
      if (this._disconnectPending || epoch !== this._dataEpoch || groupGeneration !== this._sentenceGroupGeneration || !this._hass) return;
      this._updateSentenceReadAccess(e);
      this._apiErrorCause = e;
      this._haSentencesError = this._sentenceReadErrorText(e);
      this._apiError = this._haSentencesError;
      this._haSentences = null;
    }
    this._haSentencesLoading = false;
    this._renderPreservingDrafts();
  }

  // Read a pasted Home Assistant custom_sentences file. `intents` and `lists` are
  // for display; `entries` keeps each entry whole for the import.
  _parseCustomSentencesYaml(yaml) {
    const doc = _parseYaml(yaml);
    const result = { language: null, intents: Object.create(null), lists: Object.create(null), entries: [], ignored: [] };
    if (!_isRecord(doc)) return result;
    result.language = _yamlField(doc.language) || null;
    const ignored = new Set();
    for (const [intent, block] of Object.entries(_isRecord(doc.intents) ? doc.intents : {})) {
      // Home Assistant wants a list under `data`. Entries placed right under the intent or
      // under `data` without the list are still clear; anything else counts as one bad entry.
      const read = value => Array.isArray(value) && value.some(_isRecord) ? value : _isRecord(value) && value.sentences !== undefined ? [value] : [null];
      let data;
      if (_isRecord(block)) {
        const { data: rows, ...own } = block;
        data = own.sentences !== undefined ? [own] : [];
        if (Array.isArray(rows)) data = [...rows, ...data];
        else if (!data.length || (rows !== undefined && _yamlText(rows) !== '')) data = [...read(rows), ...data];
      } else data = read(block);
      result.intents[intent] = [];
      for (const item of data) {
        const entry = _isRecord(item) ? _entryFromYaml({ ...item, intent, language: doc.language }, ignored) : null;
        if (entry) result.intents[intent].push(...entry.sentences);
        // An entry that cannot be read is counted, never dropped without a word.
        result.entries.push(entry);
      }
    }
    for (const [name, list] of Object.entries(_isRecord(doc.lists) ? doc.lists : {})) {
      const text = value => value === undefined ? null : _yamlField(value);
      result.lists[name] = (_isRecord(list) && Array.isArray(list.values) ? list.values : []).map(value =>
        _isRecord(value) && _hasOwn(value, 'in') ? { in: text(value.in) ?? '', out: text(value.out) } : { value: text(value) ?? '' });
    }
    for (const key of Object.keys(doc)) if (key !== 'language' && key !== 'intents') ignored.add(key);
    result.ignored = [...ignored];
    return result;
  }

  // Test a sentence WITHOUT running it. `conversation/process` executes the
  // matched intent in the home (lights, locks, covers...), so the Test tab only
  // asks Home Assistant's built-in Assist debug command which intent, slots and
  // sentence template match. If Home Assistant lacks that command the test is
  // refused; it never falls back to an executing call.
  async _testSentenceHA(text) {
    if (!this._hass || typeof text !== 'string' || !text.trim() || this._testLoading) return;
    const epoch = this._dataEpoch;
    const reportEpoch = this._reportSourceEpoch;
    this._testDraft = text;
    this._testLoading = true;
    this._testResultHA = null;
    this.render();
    try {
      const lang = this.config.language || this._hass.config?.language || 'en';
      const result = await this._hass.callWS({ type: 'conversation/agent/homeassistant/debug', sentences: [text.trim()], language: lang });
      this._syncSentenceReportState();
      if (this._disconnectPending || epoch !== this._dataEpoch || reportEpoch !== this._reportSourceEpoch || !this._hass) return;
      this._testResultHA = this._parseSentenceMatch(result, text);
    } catch (e) {
      this._syncSentenceReportState();
      if (this._disconnectPending || epoch !== this._dataEpoch || reportEpoch !== this._reportSourceEpoch || !this._hass) return;
      const unsupported = e?.code === 'unknown_command';
      this._testResultHA = { status: 'error', success: false, input: text, outcome: unsupported ? 'unsupported' : 'failed', source: 'unknown' };
    }
    this._testLoading = false;
    this.render();
  }

  // Reduce one `conversation/agent/homeassistant/debug` result to the fields
  // the card shows. HA returns {results: [entry|null]}, one entry per sentence:
  // null means nothing matched; source 'trigger' is an automation sentence
  // trigger; otherwise an intent (match=false means the closest intent with
  // unmatched slots).
  _parseSentenceMatch(result, input) {
    const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
    const scalar = value => typeof value === 'string' || (typeof value === 'number' && Number.isFinite(value)) || typeof value === 'boolean';
    const show = value => scalar(value) ? String(value) : Array.isArray(value) && value.every(scalar) ? value.join(', ') : null;
    const pairs = value => record(value) ? Object.entries(value).map(([name, v]) => [name, show(v)]).filter(([, v]) => v !== null) : [];
    const unreadable = { status: 'unconfirmed', success: false, input, outcome: 'invalid', source: 'unknown' };
    const results = result?.results;
    if (!Array.isArray(results) || results.length !== 1) return unreadable;
    const entry = results[0];
    if (entry === null) return { status: 'error', success: false, input, outcome: 'no_match', source: 'none' };
    if (!record(entry) || typeof entry.match !== 'boolean') return unreadable;
    const source = ['builtin', 'custom', 'trigger'].includes(entry.source) ? entry.source : 'unknown';
    const template = typeof entry.sentence_template === 'string' ? entry.sentence_template : '';
    if (source === 'trigger') {
      return entry.match ? { status: 'success', success: true, input, outcome: 'match', source, template, intent: null, slots: [], targets: [], unmatched: [], file: null } : unreadable;
    }
    const intent = typeof entry.intent?.name === 'string' && entry.intent.name ? entry.intent.name : null;
    if (!intent) return unreadable;
    const targets = record(entry.targets) ? Object.keys(entry.targets).filter(id => entry.targets[id]?.matched === true) : [];
    return {
      status: entry.match ? 'success' : 'partial', success: entry.match, input,
      outcome: entry.match ? 'match' : 'closest', source, template, intent,
      slots: pairs(entry.slots), targets, unmatched: pairs(entry.unmatched_slots),
      file: source === 'custom' && typeof entry.file === 'string' && entry.file ? entry.file : null,
    };
  }

  async retryTestSentenceHA() {
    // Retrying only re-checks the match; nothing runs, so no confirmation is needed.
    if (!this._hass || this._testLoading || !this._testResultHA || !['unconfirmed', 'error'].includes(this._testResultHA.status) ||
        !['invalid', 'failed'].includes(this._testResultHA.outcome)) return;
    await this._testSentenceHA(this._testResultHA.input);
  }

  highlightSlots(text) {
    const safe = _esc(text);
    const slotRegex = /\{([^}]+)\}/g;
    return safe.replace(slotRegex, '<span class="slot-highlight">{$1}</span>');
  }

  testSentenceMatching(testInput) {
    if (this._sentenceAccessPending) return [];
    const results = [];
    this.sentences.forEach((sentence, index) => {
      const pattern = sentence.trigger.replace(/\{[^}]+\}/g, '([\\w\\s-]+)');
      const regex = new RegExp(`^${pattern}$`, 'i');
      const match = testInput.match(regex);
      if (match) {
        const slotNames = (sentence.trigger.match(/\{([^}]+)\}/g) || []).map(s => s.slice(1, -1));
        const slots = {};
        slotNames.forEach((name, i) => {
          slots[name] = match[i + 1];
        });
        results.push({
          index,
          sentence: sentence.trigger,
          intent: sentence.intent,
          slots,
          response: sentence.response,
        });
      }
    });
    return results;
  }

  // Every field of every entry; _entryFromYaml reads it back unchanged.
  exportAsYaml() {
    if (this._sentenceAccessPending) return 'custom_sentences:\n';
    let yaml = 'custom_sentences:\n';
    this.sentences.forEach(sentence => {
      const phrases = sentence._allSentences?.length ? sentence._allSentences : [sentence.trigger];
      yaml += phrases.length === 1 ? `  - trigger: ${_yamlQuote(phrases[0])}\n`
        : `  - sentences:\n${phrases.map(phrase => `      - ${_yamlQuote(phrase)}\n`).join('')}`;
      if (sentence.language) yaml += `    language: ${_yamlQuote(sentence.language)}\n`;
      yaml += `    intents:\n`;
      yaml += `      - intent: ${_yamlQuote(sentence.intent)}\n`;
      const slots = Object.entries(sentence._slotValues || sentence.slots || {});
      if (slots.length > 0) {
        yaml += `        slots:\n`;
        slots.forEach(([name, value]) => {
          yaml += `          ${_yamlQuote(name)}: ${_yamlQuote(value)}\n`;
        });
      }
      if (sentence.response) {
        yaml += `    response: ${_yamlQuote(sentence.response)}\n`;
      }
    });
    return yaml;
  }

  async _copyExportYaml() {
    const textarea = this.shadowRoot.querySelector('#yaml-output');
    if (!textarea) return;
    const epoch = this._dataEpoch;
    const text = textarea.value;
    try {
      if (typeof navigator.clipboard?.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        textarea.focus();
        textarea.select();
        if (typeof document.execCommand !== 'function' || document.execCommand('copy') !== true) {
          throw new Error('Clipboard copy was not confirmed');
        }
      }
      if (this._disconnectPending || epoch !== this._dataEpoch) return;
      this.showNotification(this._lang === 'pl' ? 'YAML skopiowany do schowka' : 'YAML copied to clipboard', 'success');
    } catch (_) {
      if (this._disconnectPending || epoch !== this._dataEpoch) return;
      this.showNotification(this._lang === 'pl'
        ? 'Nie można skopiować do schowka. Zaznacz i skopiuj widoczny YAML.'
        : 'Could not copy to the clipboard. Select and copy the displayed YAML.', 'error');
    }
  }

  _sentenceReportModel() {
    // Never clone/spread raw results: they include phrases, payloads and identities.
    const record = value => !!value && typeof value === 'object' && !Array.isArray(value);
    const count = value => Number.isSafeInteger(value) && value >= 0;
    const states = ['success', 'partial', 'unconfirmed', 'error'];
    const reasons = ['invalid_payload', 'invalid_format', 'conflict', 'create_failed', 'file_unreadable', 'unauthorized', 'not_loaded', 'unknown_command', 'list_unavailable', 'unconfirmed'];
    let imported = { available: false }, assist = { available: false };
    const input = this._importResult;
    if (this._canManageSentences() && record(input) && input.epoch === this._dataEpoch &&
        [...states, 'no_data'].includes(input.status) && count(input.total) && count(input.created) && input.created <= input.total &&
        Array.isArray(input.failed) && input.failed.length <= input.total &&
        ['parseFailed', 'listUnavailable', 'reloadFailed', 'unrecognized'].every(key => input[key] === undefined || typeof input[key] === 'boolean')) {
      const seen = new Set();
      const validRows = input.failed.every(row => {
        if (!record(row) || !Number.isSafeInteger(row.row) || row.row < 1 || row.row > input.total || seen.has(row.row)) return false;
        seen.add(row.row); return true;
      });
      if (validRows && (input.total > 0 || input.parseFailed === true || (input.unrecognized === true && input.status === 'no_data' && input.created === 0 && input.failed.length === 0))) {
        const failed = input.failed.map(row => ({ row: row.row, reason: reasons.includes(row.code) ? row.code : 'unconfirmed' }));
        const skipped = Array.isArray(input.skipped) ? input.skipped : [];
        const flags = input.parseFailed === true || input.listUnavailable === true || input.reloadFailed === true;
        const inconsistentSuccess = input.status === 'success' && (flags || failed.length || input.created + skipped.length !== input.total || input.listUnavailable === undefined || input.reloadFailed === undefined);
        imported = {
          available: true, status: inconsistentSuccess ? 'unconfirmed' : input.status,
          attempted: input.total, created: input.created,
          skipped_same: skipped.filter(item => item?.reason === 'same').length,
          skipped_different: skipped.filter(item => item?.reason === 'different').length, failed,
          parse_failed: input.parseFailed === true, parse_status: input.unrecognized === true ? 'no_data' : input.parseFailed === true ? 'error' : 'success',
          list_read_status: input.listUnavailable === undefined ? 'not_checked' : input.listUnavailable ? 'unconfirmed' : 'success',
          reload_status: input.reloadFailed === undefined ? 'not_checked' : input.reloadFailed ? 'unconfirmed' : 'success',
          list_unavailable: input.listUnavailable === true, reload_failed: input.reloadFailed === true,
        };
      }
    }
    const result = this._testResultHA;
    if (record(result) && states.includes(result.status) && typeof result.input === 'string' && typeof result.success === 'boolean') {
      // Match-only check: report the state and a controlled match source, never phrases, slots or entities.
      const source = ['builtin', 'custom', 'trigger', 'none'].includes(result.source) ? result.source : 'unknown';
      let state = result.status;
      if (state === 'success' && (result.success !== true || result.outcome !== 'match' || !['builtin', 'custom', 'trigger', 'unknown'].includes(source))) state = 'unconfirmed';
      assist = { available: true, status: state, match_source: source };
    }
    if (!imported.available && !assist.available) return null;
    const activeStates = [imported, assist].filter(section => section.available).map(section => section.status);
    const status = ['unconfirmed', 'error', 'partial', 'no_data', 'success'].find(state => activeStates.includes(state));
    const limitations = ['current_session_only', 'latest_results_only', 'not_sentence_backup', 'no_private_fields'];
    if (!imported.available) limitations.push('import_result_unavailable');
    if (!assist.available) limitations.push('assist_result_unavailable');
    if (assist.available) limitations.push('assist_match_only_not_executed');
    return { schema_version: 2, report_type: 'sentence_operation_results', coverage: 'current_session_latest_results',
      status, limitations, import: imported, assist };
  }

  // One lock for both imports. A stopped import may still have a request on its way, so
  // nothing but the import that took the lock releases it.
  _lockImport() {
    if (this._importBusy) return null;
    this._importBusy = true;
    this._importOwner = {};
    return this._importOwner;
  }
  _unlockImport(owner) {
    if (!owner || owner !== this._importOwner) return;
    this._importOwner = null;
    this._importBusy = false;
  }

  _dropSentenceReportResults() {
    this._reportSourceEpoch++;
    // A running import keeps its lock: only the import that took it gives it back.
    this._importResult = null;
    this._testResultHA = null; this._testLoading = false;
  }

  _bindSentenceReportConnection() {
    if (!this._reportBrowserListener && this.isConnected) {
      this._reportBrowserOffline = navigator.onLine === false;
      this._reportBrowserListener = event => {
        this._reportBrowserOffline = event.type === 'offline';
        this._syncSentenceReportState();
        this._renderPreservingDrafts();
      };
      window.addEventListener('offline', this._reportBrowserListener);
      window.addEventListener('online', this._reportBrowserListener);
    }
    const connection = this._hass?.connection || null;
    if (connection === this._reportConnectionRef) return;
    for (const remove of this._reportConnectionListeners) remove();
    this._reportConnectionListeners = [];
    if (this._reportConnectionRef !== undefined) this._dropSentenceReportResults();
    this._reportConnectionRef = connection; this._reportConnectionSerial++;
    this._reportConnectionOffline = false;
    if (connection && typeof connection.addEventListener === 'function' && typeof connection.removeEventListener === 'function') {
      for (const event of ['disconnected', 'ready']) {
        const listener = () => {
          if (connection !== this._reportConnectionRef) return;
          this._reportConnectionOffline = event === 'disconnected';
          this._syncSentenceReportState();
          this._renderPreservingDrafts();
        };
        connection.addEventListener(event, listener);
        this._reportConnectionListeners.push(() => connection.removeEventListener(event, listener));
      }
    }
  }

  _syncSentenceReportState() {
    if (this._reportSyncing || this._reportDisposed) return;
    this._reportSyncing = true;
    try {
      this._bindSentenceReportConnection();
      const connection = this._reportConnectionRef;
      const connected = !!this._hass && !!connection && navigator.onLine !== false && !this._reportBrowserOffline && !this._reportConnectionOffline && connection.connected !== false &&
        (connection.connected === true || connection.socket?.readyState === 1) &&
        (connection.socket?.readyState === undefined || connection.socket.readyState === 1);
      const rawUser = this._hass?.user?.id;
      const hasUser = typeof rawUser === 'string' && rawUser.trim().length > 0;
      const userId = hasUser ? rawUser : 'missing-user';
      const role = this._hass?.user?.is_admin === true ? 'admin' : 'member';
      const active = this._hass?.user?.is_active !== false;
      const commandLanguage = this.config?.language || this._hass?.config?.language;
      const old = this._reportObserved;
      if ((this._reportConnectionWasOnline === true && !connected) ||
          (old && (old.userId !== userId || old.role !== role || old.active !== active || old.commandLanguage !== commandLanguage))) this._dropSentenceReportResults();
      this._reportConnectionWasOnline = connected;
      const snapshot = this._sentenceReportModel();
      const serialized = snapshot ? JSON.stringify(snapshot, null, 2) + '\n' : '';
      const observed = { connected, userId, hasUser, role, active, connectionId: this._reportConnectionSerial,
        sourceEpoch: this._reportSourceEpoch, dataEpoch: this._dataEpoch, language: this._lang,
        configRef: this.config, filterLanguage: this._currentLanguage, commandLanguage,
        importRef: this._importResult, assistRef: this._testResultHA,
        busy: this._importBusy === true || this._testLoading === true, serialized };
      const changed = !old || Object.keys(observed).some(key => old[key] !== observed[key]);
      this._reportSnapshot = snapshot;
      if (changed) this._reportRevision++;
      this._reportObserved = observed;
      this._reportContext = Object.freeze({ role, userId, connectionId: this._reportConnectionSerial,
        datasetId: 'sentence-current-session-results', revision: this._reportRevision, connected,
        canExport: hasUser && active && connected, sourceConfirmed: active && connected && !!snapshot && !observed.busy });
      if (this._reportExport && this._reportExportLanguage !== this._lang) this._reportLocaleNeedsRefresh = true;
      if (changed) this._reportExport?.contextChanged();
    } finally { this._reportSyncing = false; }
  }

  _getSentenceReportContext() {
    this._syncSentenceReportState();
    return this._reportContext;
  }

  _sentenceReportAvailable() {
    return this.isConnected && this._reportContext?.canExport === true && this._reportContext?.sourceConfirmed === true;
  }

  _sentenceReportState() {
    if (!this._reportContext?.connected || !this._reportSnapshot) return 'no_data';
    if (this._reportObserved?.busy) return 'not_checked';
    return this._reportSnapshot.status;
  }

  _updateSentenceReportAvailability() {
    const button = this.shadowRoot?.getElementById('download-sentence-report-btn');
    if (button) button.disabled = !this._sentenceReportAvailable();
    const state = this.shadowRoot?.getElementById('sentence-report-state');
    if (state) state.innerHTML = createUiV3({ language: this._lang }).statusHtml(this._sentenceReportState());
  }

  _buildSentenceReportPayload({ context, draft, signal }) {
    const current = this._getSentenceReportContext();
    if (signal.aborted || draft.format !== 'json' || !this._sentenceReportAvailable() || current.revision !== context.revision) {
      return { serialized: '', status: 'no_data' };
    }
    // includePrivate deliberately adds nothing: no private fields have been reviewed for this schema.
    const report = this._reportSnapshot, pl = this._lang === 'pl', ui = createUiV3({ language: this._lang });
    const label = section => section.available ? ui.status(section.status).label : ui.status('no_data').label;
    const included = [pl ? 'Typ raportu, wersja schematu, zakres, stan i ograniczenia' : 'Report type, schema version, scope, status and limitations'];
    included.push(report.import.available
      ? (pl ? 'Wynik ostatniego importu: liczniki, numery wpisów z błędem i kontrolowane powody; wynik parsowania, odczytu listy i przeładowania' : 'Latest import result: counts, failed entry ordinals and controlled reasons; parsing, list read and reload outcomes')
      : (pl ? 'Jawna informacja o braku wyniku importu' : 'Explicit marker that the import result is unavailable'));
    included.push(report.assist.available
      ? (pl ? 'Stan i kontrolowane źródło dopasowania ostatniego testu Assist' : 'Status and controlled match source of the latest Assist test')
      : (pl ? 'Jawna informacja o braku wyniku Assist' : 'Explicit marker that the Assist result is unavailable'));
    const excluded = pl
      ? ['Tokeny i hasła', 'Użytkownicy, adresy i identyfikatory', 'Surowa konfiguracja i YAML', 'Treść zdań, sloty, encje, intenty, payloady i surowe błędy', 'Historia operacji i czas wykonania']
      : ['Tokens and passwords', 'Users, addresses and identifiers', 'Raw configuration and YAML', 'Sentence content, slots, entities, intents, payloads and raw errors', 'Operation history and execution timestamps'];
    const sourceLimit = pl
      ? `Ostatnie dostępne wyniki z tej sesji; nie jest to historia ani kopia zdań. Numery wpisów importu nie są numerami linii YAML. Import: ${label(report.import)}. Assist: ${label(report.assist)}. Zaznaczenie pól prywatnych nie dodaje fraz, konfiguracji ani identyfikatorów. Test Assist tylko sprawdza dopasowanie; nic nie zostało wykonane.`
      : `Latest available results from this session; not history or a sentence backup. Import entry ordinals are not YAML line numbers. Import: ${label(report.import)}. Assist: ${label(report.assist)}. Selecting private fields does not add phrases, configuration or identifiers. The Assist test only checks the match; nothing was executed.`;
    const completeSuccess = report.import.available && report.assist.available && report.status === 'success';
    return { serialized: this._reportObserved.serialized, confirmed: true, sourceConfirmed: true,
      status: completeSuccess ? 'success' : 'partial', included, excluded, sourceLimit };
  }

  _sentenceReportDialogRoot() {
    return this.shadowRoot?.querySelector('[data-ha-tools-export]')?.shadowRoot;
  }

  _createSentenceReportDialog(filename = 'sentence-results.json') {
    this._reportExportLanguage = this._lang;
    this._reportExport = createExportDialog({
      root: this.shadowRoot, getLanguage: () => this._lang, createUiV3,
      getContext: () => this._getSentenceReportContext(), formats: ['json'], defaultFormat: 'json', defaultFilename: filename,
      policy: { id: 'sentence-operation-results-v2',
        allowlistedFields: ['schema_version', 'report_type', 'coverage', 'status', 'limitations', 'import.available', 'import.status', 'import.attempted', 'import.created', 'import.skipped_same', 'import.skipped_different', 'import.failed.row', 'import.failed.reason', 'import.parse_failed', 'import.parse_status', 'import.list_read_status', 'import.reload_status', 'import.list_unavailable', 'import.reload_failed', 'assist.available', 'assist.status', 'assist.match_source'],
        neverInclude: ['tokens', 'users', 'addresses', 'raw_config'] },
      buildPayload: args => this._buildSentenceReportPayload(args),
      performDownload: async args => {
        this._reportDownloadPending = true;
        try { return await this._performSentenceReportDownload(args); }
        finally {
          this._reportDownloadPending = false;
          if (this._reportLocaleNeedsRefresh && !this._reportDisposed) {
            clearTimeout(this._reportLocaleTimer);
            this._reportLocaleTimer = setTimeout(() => { this._reportLocaleTimer = null; this._refreshSentenceReportLocale(); }, 0);
          }
        }
      },
    });
  }

  _sentenceReportFocusHandle(opener) {
    // The common factory consumes isConnected/focus. Resolve the current button
    // when a card repaint has replaced the original DOM opener.
    const card = this;
    const resolve = () => {
      if (opener?.isConnected && !opener.disabled) return opener;
      const button = card.shadowRoot?.getElementById('download-sentence-report-btn');
      return button && !button.disabled ? button : card.shadowRoot?.querySelector('.tab-btn.active');
    };
    return { get isConnected() { return card.isConnected && !!resolve()?.isConnected; }, focus() { resolve()?.focus(); } };
  }

  _openSentenceReport(opener) {
    this._syncSentenceReportState();
    if (!this._sentenceReportAvailable() || (this._reportDownloadPending && !this._reportExport)) return;
    if (this._reportExport && this._reportExportLanguage !== this._lang && !this._reportDownloadPending && !this._sentenceReportDialogRoot()) {
      this._reportExport.destroy(); this._reportExport = null;
    }
    if (!this._reportExport) this._createSentenceReportDialog();
    this._reportExport.open({ opener: this._sentenceReportFocusHandle(opener) });
  }

  _refreshSentenceReportLocale() {
    // The dialog has its own shadow host; update only its theme class so focus,
    // selections and the reviewed bytes survive a live HA theme change.
    this.shadowRoot?.querySelector('[data-ha-tools-export]')?.classList.toggle('bento-dark', this.classList.contains('bento-dark'));
    if (!this._reportLocaleNeedsRefresh || this._reportDownloadPending || this._reportDisposed) return;
    const root = this._sentenceReportDialogRoot();
    if (!root) return;
    const active = root.activeElement, name = root.querySelector('[data-export="filename"]');
    const snapshot = { filename: name.value, key: active?.dataset.export,
      start: active?.selectionStart, end: active?.selectionEnd, direction: active?.selectionDirection };
    this._reportExport.destroy(); this._reportExport = null;
    this._reportLocaleNeedsRefresh = false;
    this._createSentenceReportDialog(snapshot.filename);
    this._reportExport.open({ opener: this._sentenceReportFocusHandle(this.shadowRoot.getElementById('download-sentence-report-btn')) });
    // open starts a pure preview, then this discards it before its Promise settles.
    // The user's existing draft requires an explicit refresh in the new language.
    this._reportExport.contextChanged();
    const current = this._sentenceReportDialogRoot();
    const target = Array.from(current.querySelectorAll('[data-export]')).find(node => node.dataset.export === snapshot.key && typeof node.focus === 'function' && !node.disabled)
      || current.querySelector('[data-export="filename"]');
    target.focus();
    if (snapshot.start != null && typeof target.setSelectionRange === 'function') target.setSelectionRange(snapshot.start, snapshot.end, snapshot.direction);
  }

  _performSentenceReportDownload({ blob, filename, format, context, signal }) {
    const current = this._getSentenceReportContext();
    if (this._disconnectPending || signal.aborted || format !== 'json' || !this._sentenceReportAvailable() ||
        ['role', 'userId', 'connectionId', 'datasetId', 'revision'].some(key => current[key] !== context[key])) throw new Error('Report context changed');
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement('a'); anchor.href = url; anchor.download = filename; anchor.hidden = true;
    try { this.shadowRoot.append(anchor); anchor.click(); }
    finally {
      anchor.remove();
      const timer = setTimeout(() => { URL.revokeObjectURL(url); this._reportDownloadUrls.delete(url); }, 0);
      this._reportDownloadUrls.set(url, timer);
    }
    return { outcome: 'initiated' };
  }

  _destroySentenceReport() {
    this._reportDisposed = true;
    window.removeEventListener('offline', this._reportBrowserListener);
    window.removeEventListener('online', this._reportBrowserListener);
    this._reportBrowserListener = null;
    this._reportExport?.destroy(); this._reportExport = null;
    for (const remove of this._reportConnectionListeners) remove();
    this._reportConnectionListeners = [];
    this._reportConnectionRef = undefined; this._reportConnectionWasOnline = undefined;
    clearTimeout(this._reportLocaleTimer); this._reportLocaleTimer = null;
    for (const [url, timer] of this._reportDownloadUrls) { clearTimeout(timer); URL.revokeObjectURL(url); }
    this._reportDownloadUrls.clear();
    this._reportSnapshot = null; this._reportContext = null; this._reportObserved = null;
  }

  _yamlErrorText(error) {
    const line = Number.isSafeInteger(error?.yamlLine) ? error.yamlLine : null;
    return this._lang === 'pl'
      ? `Nie udało się odczytać YAML${line ? `. Sprawdź linię ${line}` : ''}. Nic nie zapisano.`
      : `The YAML could not be read${line ? `. Check line ${line}` : ''}. Nothing was saved.`;
  }

  async importFromYaml(yamlText) {
    if (!this._canManageSentences()) { this.showNotification(this._sentenceAdminMessage(), 'info'); return; }
    if (this._importBusy) return;
    const epoch = this._dataEpoch;
    this._importDraft = yamlText;
    const language = this._currentLanguage || this._hass?.config?.language || 'en';
    const ignored = new Set();
    let list;
    try {
      const doc = _parseYaml(yamlText);
      list = Array.isArray(doc) ? doc : _isRecord(doc) && Array.isArray(doc.custom_sentences) ? doc.custom_sentences : [];
    } catch (error) {
      this._importResult = { epoch, status: 'error', total: 0, created: 0, failed: [], parseFailed: true, yamlLine: error?.yamlLine };
      this.render();
      this.showNotification(this._yamlErrorText(error), 'error');
      return;
    }
    if (list.length === 0) {
      this._importResult = { epoch, language, status: 'no_data', total: 0, created: 0, failed: [], unrecognized: true };
      this.render();
      this.showNotification(this._lang === 'pl' ? 'Brak rozpoznanych zdań w YAML' : 'No sentences recognized in YAML', 'info');
      return;
    }
    const rows = list.map((item, index) => {
      const entry = _entryFromYaml(item, ignored);
      return { row: index + 1, entry: entry && { ...entry, intent: entry.intent || 'CustomIntent' } };
    });
    this._importResult = { epoch, language, status: 'not_checked', total: rows.length, created: 0, failed: [],
      skipped: [], saved: [], ignored: [...ignored], file: rows.map(row => row.entry) };
    await this._runSentenceImport(rows);
  }

  _importFailureReason(code) {
    const reasons = {
      invalid_payload: ['This entry is not valid. Check its phrases, intent and slots.', 'Ten wpis jest nieprawidłowy. Sprawdź frazy, intent i zmienne.'],
      invalid_format: ['This entry is not valid or is too long. One entry can have up to 1000 phrases of 2000 characters, 100 slots (name up to 255, value up to 2000 characters) and a response of 10000 characters. Shorten or correct it and import it again.',
        'Ten wpis jest nieprawidłowy albo za długi. Jeden wpis może mieć do 1000 fraz po 2000 znaków, 100 zmiennych (nazwa do 255, wartość do 2000 znaków) i odpowiedź do 10000 znaków. Skróć go lub popraw i zaimportuj ponownie.'],
      conflict: ['The stored sentence changed. Reload and review it.', 'Zapisane zdanie się zmieniło. Odśwież i sprawdź je.'],
      create_failed: ['The server could not save the sentence', 'Serwer nie mógł zapisać zdania'],
      unauthorized: ['Administrator access is required', 'Wymagane są uprawnienia administratora'],
      not_loaded: [_sentenceNotLoadedText('en'), _sentenceNotLoadedText('pl')],
      unknown_command: [_sentenceMissingText('en'), _sentenceMissingText('pl')],
      file_unreadable: [_sentenceSaveErrorText({ code: 'file_unreadable' }, 'en'), _sentenceSaveErrorText({ code: 'file_unreadable' }, 'pl')],
      list_unavailable: ['Not saved: the saved sentences could not be read, so a duplicate could not be ruled out. Try again.', 'Nie zapisano: nie udało się odczytać zapisanych zdań, więc nie można było wykluczyć duplikatu. Spróbuj ponownie.'],
    };
    return (reasons[code] || ['Save could not be confirmed. Review the stored list before retrying.', 'Nie potwierdzono zapisu. Sprawdź zapisaną listę przed ponowieniem.'])[this._lang === 'pl' ? 1 : 0];
  }

  // Import only adds entries. An entry that is already saved is skipped; an entry
  // whose phrase is saved with other details is left as the user has it, and named.
  async _runSentenceImport(rows) {
    const result = this._importResult;
    const reportEpoch = this._reportSourceEpoch;
    const job = { result, connection: this._hass?.connection, user: this._hass?.user?.id };
    const current = () => {
      this._syncSentenceReportState();
      return result && result === this._importResult && reportEpoch === this._reportSourceEpoch && result.epoch === this._dataEpoch && this._canManageSentences();
    };
    if (!current()) return;
    const owner = this._lockImport();
    if (!owner) return;
    result.failed = [];
    this._renderPreservingDrafts();
    const payloadOf = entry => ({ ...entry, language: entry.language || result.language });
    const exact = (item, payload) => item.language === payload.language && item.intent === payload.intent && Array.isArray(item.sentences) &&
      item.sentences.length === payload.sentences.length && _compareEntry(payload, [item]) === 'same';
    const saved = row => {
      result.created++;
      result.saved.push({ row: row.row, entry: payloadOf(row.entry), assumedLanguage: !row.entry.language });
    };
    try {
      let stored = null;
      let code = 'list_unavailable';
      try { stored = await this._apiList(null); }
      catch (e) { if (['not_loaded', 'unauthorized', 'unknown_command'].includes(e?.code)) code = e.code; }
      if (!current()) return;
      if (!Array.isArray(stored)) {
        result.failed = rows.map(row => ({ ...row, code }));
        result.listUnavailable = true;
        result.status = result.created ? 'partial' : 'error';
        return;
      }
      // Entries of this import are not the user's own changes: only an exact copy counts.
      const own = [...result.saved.map(item => item.entry), ...rows.filter(row => row.uncertain).map(row => payloadOf(row.entry))];
      const before = stored.filter(item => !own.some(payload => exact(item, payload)));
      const matchOf = _entryMatcher(before, result.file);
      for (const row of rows) {
        if (!current()) return;
        if (!row.entry) { result.failed.push({ ...row, code: 'invalid_payload' }); continue; }
        const payload = payloadOf(row.entry);
        // The reply to an earlier attempt was lost, but the entry is saved.
        if (row.uncertain && stored.some(item => exact(item, payload))) { saved(row); continue; }
        const match = result.saved.some(item => exact(item.entry, payload)) ? 'same' : matchOf(row.entry);
        if (match !== 'new') { result.skipped.push({ row: row.row, reason: match, phrase: row.entry.sentences[0] }); continue; }
        try {
          await this._apiCreate(payload);
          saved(row);
          if (!current()) return;
        } catch (e) {
          if (_isUnconfirmed(e)) result.lost = true;
          if (!current()) return;
          result.failed.push({ ...row, uncertain: true, code: typeof e?.code === 'string' ? e.code : 'unconfirmed',
            // The sentence itself was refused: say which one, like Save in the editor does.
            refused: ['blank_sentence', 'invalid_sentence_template', 'sentence_file_unreadable'].includes(e?.translation_key)
              ? { code: e.code, translation_key: e.translation_key, translation_placeholders: e.translation_placeholders } : null });
        }
      }
      if (!current()) return;
      await this._reloadFromApi({ preserveDrafts: true, refreshGroup: true });
      if (!current()) return;
      result.listUnavailable = !!this._apiError;
      // When nothing new was saved, Assist has nothing to reload.
      const reloaded = result.created || this._owesAssistReload() ? await this._apiReload() : true;
      if (!current()) return;
      result.reloadFailed = reloaded === false;
      result.status = result.failed.length || result.reloadFailed || result.listUnavailable ? (result.created ? 'partial' : 'error')
        : result.skipped.some(item => item.reason === 'different') ? 'partial' : 'success';
    } finally {
      const finished = current();
      this._unlockImport(owner);
      if (finished) this._renderPreservingDrafts();
      else await this._reportStoppedImport(job);
    }
  }

  // A lost connection, another command language or leaving the dashboard drops the result in
  // the middle. The entries saved so far stay, so say how many and make Assist and the list
  // use them. While the card is away the report waits for it to come back.
  async _reportStoppedImport(job) {
    this._stoppedImport = job;
    await this._showStoppedImport();
  }
  async _showStoppedImport() {
    const job = this._stoppedImport;
    const epoch = this._dataEpoch;
    if (!job || job.shownIn === epoch || this._disconnectPending || !this._hass) return;
    job.shownIn = epoch;
    // The import buttons work again for whoever uses the card now.
    this._renderPreservingDrafts();
    // Another account learns nothing about this import.
    if (this._hass.user?.id !== job.user) { this._stoppedImport = null; return; }
    const { created, total, lost } = job.result;
    const away = () => {
      const left = this._stoppedImport !== job || this._disconnectPending || epoch !== this._dataEpoch || !this._hass;
      if (left) job.shownIn = null;
      return left;
    };
    let reloaded = true;
    if (created || lost) {
      await this._reloadFromApi({ preserveDrafts: true, refreshGroup: true });
      if (away()) return;
      // Another connection may be another Home Assistant: nothing is sent to it unasked.
      reloaded = job.connection === this._hass.connection && this._canManageSentences() && await this._apiReload() === true;
      if (away()) return;
    }
    this._stoppedImport = null;
    const pl = this._lang === 'pl';
    // Everything was saved before the interruption: there is nothing to import again.
    if (total && created === total) {
      this.showNotification((pl ? `Import zakończony. Potwierdzono zapis ${created} z ${total}.` : `The import is complete. Confirmed as saved: ${created} of ${total}.`)
        + (reloaded ? '' : !this._canManageSentences() ? pl ? ' Poproś administratora o przeładowanie zdań w Assist.' : ' Ask an administrator to reload the sentences in Assist.'
          : pl ? ' Przeładuj zdania w Assist.' : ' Reload the sentences in Assist.'), reloaded ? 'success' : 'error');
      return;
    }
    const parts = [pl ? `Import przerwano. Potwierdzono zapis ${created} z ${total}.` : `The import was interrupted. Confirmed as saved: ${created} of ${total}.`];
    if (!this._canManageSentences()) parts.push(pl ? 'Dokończyć go może tylko administrator.' : 'Only an administrator can finish it.');
    else {
      parts.push(pl ? 'Zaimportuj ponownie: zapisane wpisy zostaną pominięte.' : 'Import again: saved entries are skipped.');
      if (!reloaded) parts.push(pl ? 'Potem przeładuj zdania w Assist.' : 'Then reload the sentences in Assist.');
    }
    this.showNotification(parts.join(' '), 'error');
  }

  async retryImportFailed() {
    const result = this._importResult;
    if (!result || result.epoch !== this._dataEpoch || !this._canManageSentences() || this._importBusy || !result.failed.length) return;
    // One busy interval owns reconciliation, creates and final read/reload.
    await this._runSentenceImport(result.failed);
  }

  _renderImportResult() {
    const result = this._importResult;
    if (!result) return '';
    const pl = this._lang === 'pl';
    const skipped = result.skipped || [], added = result.saved || [];
    const same = skipped.filter(item => item.reason === 'same').length;
    const different = skipped.filter(item => item.reason === 'different');
    const phrase = text => `${pl ? '„' : '“'}${_esc(String(text).length > 80 ? `${String(text).slice(0, 79)}…` : text)}”`;
    const label = item => `${pl ? 'Wpis' : 'Entry'} ${item.row}`;
    const list = items => items.length ? `<ul>${items.map(item => `<li>${item}</li>`).join('')}</ul>` : '';
    const lines = [];
    let notSaved = '';
    if (result.unrecognized) lines.push(pl ? 'Brak rozpoznanych zdań w YAML' : 'No sentences recognized in YAML');
    else if (result.parseFailed) lines.push(_esc(this._yamlErrorText(result)));
    else {
      lines.push(pl ? `Zapisano ${result.created} z ${result.total} ${result.total === 1 ? 'wpisu' : 'wpisów'}.` : `Saved ${result.created} of ${_countLabel(result.total, 'en', ['entry', 'entries'])}.`);
      if (same) lines.push(pl ? same === 1 ? 'Pominięto 1, bo jest już zapisany.' : `Pominięto ${same}, bo są już zapisane.` : `Skipped ${same}: already saved.`);
      if (different.length > 1) lines.push(pl
        ? `Pominięto ${different.length}, bo zapisane wpisy mają te same frazy, ale różnią się pozostałymi frazami, zmiennymi lub odpowiedzią. Zapisane wpisy zostały bez zmian. Możesz je zmienić w Edytorze.`
        : `Skipped ${different.length}: saved entries have the same phrases but differ in other phrases, slots or response. The saved entries were not changed. You can change them in the Editor.`);
      else if (different.length) lines.push(pl
        ? `Pominięto ${different.length}, bo zapisany wpis ma tę samą frazę, ale inne frazy, zmienne lub odpowiedź. Zapisany wpis został bez zmian. Możesz go zmienić w Edytorze.`
        : `Skipped ${different.length}: a saved entry has the same phrase but other phrases, slots or response. The saved entry was not changed. You can change it in the Editor.`);
      if (result.failed.length) notSaved = pl ? `Nie zapisano ${result.failed.length}:` : `Not saved ${result.failed.length}:`;
    }
    const failed = list(result.failed.map(row => `${label(row)}${row.entry ? ` ${phrase(row.entry.sentences[0])}` : ''}: ${_esc(row.refused ? _sentenceSaveErrorText(row.refused, this._lang) : this._importFailureReason(row.code))}`));
    const keptList = list(different.map(item => `${label(item)} ${phrase(item.phrase)}: ${pl ? 'zostawiono zapisany wpis' : 'kept the saved entry'}`));
    const done = result.failed.length && added.length ? `<p>${pl ? 'Zapisane w tym imporcie:' : 'Saved in this import:'}</p>${list(added.map(item => `${label(item)} ${phrase(item.entry.sentences[0])}`))}` : '';
    const notes = [];
    if (added.some(item => item.assumedLanguage)) notes.push(pl ? `Wpisy bez podanego języka zapisano w języku: ${_esc(result.language)}.` : `Entries without a language were saved as: ${_esc(result.language)}.`);
    if (result.ignored?.length) notes.push(pl ? `Tych pól Sentence Manager nie zapisuje: ${_esc(result.ignored.join(', '))}.` : `Sentence Manager does not save these fields: ${_esc(result.ignored.join(', '))}.`);
    if (result.reloadFailed || result.listUnavailable) notes.push(pl ? 'Zapis i przeładowanie to osobne wyniki. Odśwież listę i przeładuj zdania.' : 'Saving and reloading are separate outcomes. Refresh the list and reload sentences.');
    const paragraphs = items => items.map(item => `<p>${item}</p>`).join('');
    return `<div role="status" class="sm-import-result" style="margin-top:12px">${createUiV3({ language: this._lang }).statusHtml(this._importBusy ? 'not_checked' : result.status)}${paragraphs(lines)}${keptList}${notSaved ? `<p>${notSaved}</p>` : ''}${failed}${done}${paragraphs(notes)}${result.failed.length ? `<button type="button" class="btn btn-secondary" id="retry-import-failed-btn" ${this._importBusy ? 'disabled' : ''}>${pl ? 'Ponów tylko niezapisane wpisy' : 'Retry unsaved entries only'}</button>` : ''}</div>`;
  }

  showNotification(message, type = 'info') {
    this._dropNotification();
    const error = type === 'error';
    const notification = document.createElement('div');
    notification.className = `notification notification-${type}`;
    notification.setAttribute('role', error ? 'alert' : 'status');
    // Screen readers announce text that appears in an element already on the page.
    this.shadowRoot.appendChild(notification);
    const text = document.createElement('span');
    text.textContent = message;
    notification.append(text);
    if (error) {
      const close = document.createElement('button');
      close.type = 'button';
      close.textContent = '×';
      close.setAttribute('aria-label', this._lang === 'pl' ? 'Zamknij komunikat' : 'Close message');
      close.addEventListener('click', () => this._dropNotification());
      notification.append(close);
    }
    // Time to read: about 12 characters a second.
    const timer = setTimeout(() => this._dropNotification(), Math.max(error ? 12000 : 4000, String(message).length * 80));
    this._notification = { notification, timer };
  }

  _dropNotification() {
    if (!this._notification) return;
    const { notification, timer } = this._notification;
    this._notification = null;
    clearTimeout(timer);
    // Closing with the keyboard keeps the focus in the card.
    const focused = notification.contains(this.shadowRoot?.activeElement ?? null);
    notification.remove();
    if (focused) this.shadowRoot.querySelector('.tab-btn.active')?.focus({ preventScroll: true });
  }

  async saveSentence() {
    if (this._sentenceSavePending) return;
    this._sentenceSavePending = true;
    const button = this.shadowRoot?.querySelector('#save-btn');
    if (button) { button.disabled = true; button.setAttribute('aria-busy', 'true'); }
    try { return await this._saveSentenceOnce(); }
    finally {
      this._sentenceSavePending = false;
      const current = this.shadowRoot?.querySelector('#save-btn');
      if (current) { current.disabled = false; current.removeAttribute('aria-busy'); }
    }
  }

  // An unsaved draft of the editor stays in the memory of this card while another tab is
  // open and when the editor is built again. It ends with a save, Clear, New, another entry,
  // or a session that ends (account, role, leaving the dashboard).
  _readEditorFields() {
    const root = this.shadowRoot;
    const trigger = root?.querySelector('#trigger-input');
    const intent = root?.querySelector('#intent-input');
    const response = root?.querySelector('#response-input');
    if (!trigger || !intent || !response) return null;
    return { session: trigger._smSession, trigger: trigger.value, intent: intent.value, response: response.value,
      // The rows themselves: they know the saved value and type of each slot.
      rows: [...root.querySelector('#slots-container').children] };
  }
  _keepEditorDraft() {
    const fields = this._readEditorFields();
    if (fields) this._editorDraft = fields.session === this._dataEpoch ? fields : null;
  }
  _restoreEditorDraft() {
    const trigger = this.shadowRoot?.querySelector('#trigger-input');
    if (!trigger) return;
    trigger._smSession = this._dataEpoch;
    const draft = this._editorDraft;
    if (!draft) return;
    trigger.value = draft.trigger;
    this.shadowRoot.querySelector('#intent-input').value = draft.intent;
    this.shadowRoot.querySelector('#response-input').value = draft.response;
    for (const row of draft.rows) {
      const remove = row.querySelector('.remove-slot-btn');
      if (remove) remove.textContent = this._lang === 'pl' ? 'Usuń' : 'Remove';
    }
    this.shadowRoot.querySelector('#slots-container').replaceChildren(...draft.rows);
  }

  _sentenceDraftSnapshot() {
    const fields = this._readEditorFields() || this._editorDraft;
    if (!fields) return null;
    return JSON.stringify({ editingId: this.editingId, language: this._currentLanguage,
      trigger: fields.trigger, intent: fields.intent, response: fields.response,
      slots: fields.rows.flatMap(row => [...row.querySelectorAll('.slot-input')]).map(input => [input.dataset.slotName, input.value]) });
  }

  async _saveSentenceOnce() {
    if (!this._canManageSentences()) { this.showNotification(this._sentenceAdminMessage(), 'info'); return; }
    const epoch = this._dataEpoch;
    const draft = this._sentenceDraftSnapshot();
    const triggerInput = this.shadowRoot.querySelector('#trigger-input');
    const responseInput = this.shadowRoot.querySelector('#response-input');
    const trigger = triggerInput.value.trim();
    const intent = this.shadowRoot.querySelector('#intent-input').value.trim();

    if (!trigger || !intent) {
      this.showNotification(this._lang === 'pl' ? 'Trigger i intent są wymagane' : 'Trigger and intent are required', 'error');
      return;
    }

    const edit = this.editingId !== null ? this._sentenceEditPatch(trigger, intent) : null;
    const slots = {};
    if (!edit) this.shadowRoot.querySelectorAll('.slot-input').forEach(input => {
      // An empty value of a new entry means text.
      if (input.dataset.slotName) slots[input.dataset.slotName] = input.value || 'string';
    });
    const response = responseInput.value.trim();
    const language = (this._currentLanguage || this._hass?.config?.language || 'en');

    try {
      if (this.editingId !== null) {
        if (edit.error) throw { code: edit.error };
        if (Object.keys(edit.patch).length) {
          const res = await this._apiUpdate(this.editingId, edit.patch, edit.revision);
          if (res && res.ok === false) throw { code: 'not_found' };
          edit.saved();
        }
      } else {
        await this._apiCreateOnce({
          language,
          intent,
          sentences: [trigger],
          slots,
          response,
        });
      }
    } catch (e) {
      if (this._disconnectPending || epoch !== this._dataEpoch) return;
      console.warn('[ha-sentence-manager] saveSentence failed', _errorCode(e));
      // The next try needs the current revision; the draft and what it started from stay.
      const reason = edit ? await this._refreshAfterRefusal(e, this.editingId) : e;
      if (this._disconnectPending || epoch !== this._dataEpoch) return;
      const kept = edit && reason?.code === 'not_found' ? (this._lang === 'pl'
        ? ' Aby zachować swoją treść, skopiuj ją i zapisz jako nowe zdanie („+ Nowe” na liście Zdania).'
        : ' To keep your text, copy it and save it as a new sentence (“+ New” on the Sentences list).') : '';
      this.showNotification(`${this._lang === 'pl' ? 'Zapis nie powiódł się' : 'Save failed'}: ${_sentenceSaveErrorText(reason, this._lang)}${kept}`, 'error');
      return;
    }

    if (this._disconnectPending || epoch !== this._dataEpoch) return;
    // A newer draft must retain both its fields and its original edit revision.
    if (draft === this._sentenceDraftSnapshot()) {
      this.clearForm();
      if (this._disconnectPending || epoch !== this._dataEpoch) return;
    }
    if (edit && !Object.keys(edit.patch).length) {
      this.showNotification(this._lang === 'pl' ? 'Nic nie zmieniono, więc nie było czego zapisać.' : 'Nothing was changed, so there was nothing to save.', 'info');
      return;
    }
    await this._reloadFromApi({ preserveDrafts: true, refreshGroup: true });
    if (this._disconnectPending || epoch !== this._dataEpoch) return;
    const reloaded = await this._apiReload();
    if (this._disconnectPending || epoch !== this._dataEpoch) return;
    this.showNotification(this._lang === 'pl'
      ? (reloaded ? 'Zdanie zapisane. Żądanie przeładowania HA zakończone.' : 'Zdanie zapisane, ale nie potwierdzono przeładowania HA.')
      : (reloaded ? 'Sentence saved. HA reload request completed.' : 'Sentence saved, but HA reload is unconfirmed.'),
      reloaded ? 'success' : 'error');
  }

  // After `conflict` or `not_found` the row on screen is out of date: read the list again and
  // say what is true now.
  async _refreshAfterRefusal(error, id) {
    if (!['conflict', 'not_found'].includes(error?.code)) return error;
    await this._reloadFromApi({ preserveDrafts: true, background: true, refreshGroup: true });
    if (this._apiError || this._sentenceReadsPending) return error;
    return { code: this.sentences.some(item => item.id === id) ? 'conflict' : 'not_found', refreshed: true };
  }

  // Only the fields the user changed since opening the entry are sent, so a change made
  // elsewhere to another field stays. The same field changed in both places is refused.
  _sentenceEditPatch(trigger, intent) {
    const existing = this.sentences.find(item => item.id === this.editingId);
    const originals = this._editOriginals?.id === this.editingId ? this._editOriginals : null;
    if (!existing?.revision || !originals) return { error: 'not_found', patch: {} };
    if (intent !== String(originals.intent).trim()) return { error: 'intent_fixed', patch: {} };
    const root = this.shadowRoot;
    const triggerInput = root.querySelector('#trigger-input');
    const responseInput = root.querySelector('#response-input');
    const inputs = [...root.querySelectorAll('.slot-input')].filter(input => input.dataset.slotName);
    const shown = { trigger: triggerInput.value, response: responseInput.value, slots: inputs.map(input => input.value) };
    const patch = {};
    if (shown.trigger !== originals.trigger) patch.sentences = [trigger, ...originals.sentences.slice(1)];
    const slots = {};
    for (const input of inputs) {
      const original = input._smOriginal;
      // The input holds text on one line; an untouched value keeps its type and line breaks.
      slots[input.dataset.slotName] = original && input.value === original.shown ? original.value : input.value;
    }
    if (_sortedJson(slots) !== _sortedJson(originals.slots)) patch.slots = slots;
    if (shown.response !== originals.response) patch.response = shown.response.trim();
    const now = _sentenceFields(existing);
    for (const field of Object.keys(patch)) {
      const current = _sortedJson(now[field]);
      if (current !== _sortedJson(originals.saved[field]) && current !== _sortedJson(patch[field])) return { error: 'field_conflict', patch };
    }
    // After saving, a draft typed meanwhile is compared with what was saved.
    const saved = () => {
      if (this._editOriginals !== originals) return;
      if (patch.sentences) { originals.trigger = shown.trigger; originals.sentences = patch.sentences; }
      if (_hasOwn(patch, 'response')) originals.response = shown.response;
      if (patch.slots) {
        originals.slots = patch.slots;
        inputs.forEach((input, index) => { input._smOriginal = { shown: shown.slots[index], value: patch.slots[input.dataset.slotName] }; });
      }
      Object.assign(originals.saved, patch);
    };
    return { patch, revision: existing.revision, saved };
  }

  clearForm() { this._dropEditorDraft(); }

  _dropEditorDraft() {
    for (const id of ['trigger-input', 'intent-input', 'response-input']) {
      const input = this.shadowRoot?.getElementById(id);
      if (input) input.value = '';
    }
    this.shadowRoot?.querySelector('#slots-container')?.replaceChildren();
    this._editorDraft = null;
    this.editingId = null;
    this.editingIndex = null;
    this._editOriginals = null;
  }

  // Opening the entry that is already open keeps its draft, unless the draft cannot be saved
  // any more because the same field was changed elsewhere.
  _keepsOpenDraft() {
    if (this._editOriginals?.id !== this.editingId) return false;
    const { error, patch } = this._sentenceEditPatch(this.shadowRoot.querySelector('#trigger-input').value.trim(),
      this.shadowRoot.querySelector('#intent-input').value.trim());
    return error ? error === 'intent_fixed' : Object.keys(patch).length > 0;
  }

  editSentence(indexOrId) {
    if (!this._canManageSentences() || !_configuredSentenceTabs(this.config).includes('editor')) return;
    // Accept either a numeric index (legacy onClick code) or a sentence id.
    let sentence;
    if (typeof indexOrId === 'number') {
      sentence = this.sentences[indexOrId];
      this.editingIndex = indexOrId;
    } else {
      sentence = this.sentences.find(s => s.id === indexOrId);
      this.editingIndex = this.sentences.indexOf(sentence);
    }
    if (!sentence) return;
    if (!sentence.revision) {
      this.showNotification(this._lang === 'pl' ? 'Odśwież listę zdań przed edycją' : 'Reload sentences before editing', 'error');
      return;
    }
    this.editingId = sentence.id;
    this.currentTab = 'editor';
    // Build the editor before filling it: the list has no editor inputs.
    this.render();
    if (this._keepsOpenDraft()) { window.scrollTo(0, 0); return; }
    this.shadowRoot.querySelector('#trigger-input').value = sentence.trigger;
    this.shadowRoot.querySelector('#intent-input').value = sentence.intent;
    this.shadowRoot.querySelector('#response-input').value = sentence.response || '';
    // What the inputs show and what was saved then, to tell an edit from an untouched field
    // and to notice a change made elsewhere.
    const saved = JSON.parse(JSON.stringify(_sentenceFields(sentence)));
    this._editOriginals = {
      id: sentence.id,
      intent: this.shadowRoot.querySelector('#intent-input').value,
      trigger: this.shadowRoot.querySelector('#trigger-input').value,
      response: this.shadowRoot.querySelector('#response-input').value,
      sentences: saved.sentences,
      slots: saved.slots,
      saved,
    };

    const slotsContainer = this.shadowRoot.querySelector('#slots-container');
    slotsContainer.innerHTML = '';
    const typed = sentence._slotValues || {};
    Object.entries(sentence.slots || {}).forEach(([name, type]) => {
      const slotElement = document.createElement('div');
      slotElement.className = 'slot-item';
      slotElement.innerHTML = `
        <label>${_esc(name)}:</label>
        <input type="text" class="slot-input" data-slot-name="${_esc(name)}" value="${_esc(type)}">
        <button class="remove-slot-btn">${this._lang === 'pl' ? 'Usuń' : 'Remove'}</button>
      `;
      const input = slotElement.querySelector('.slot-input');
      input._smOriginal = { shown: input.value, value: _hasOwn(typed, name) ? typed[name] : type };
      slotElement.querySelector('.remove-slot-btn').addEventListener('click', () => slotElement.remove());
      slotsContainer.appendChild(slotElement);
    });

    window.scrollTo(0, 0);
  }

  async deleteSentence(indexOrId) {
    if (!this._canManageSentences()) { this.showNotification(this._sentenceAdminMessage(), 'info'); return; }
    // One tap is one request: a second tap while the first runs is ignored.
    if (this._sentenceDeletePending) return;
    this._sentenceDeletePending = true;
    try { return await this._deleteSentenceOnce(indexOrId); }
    finally { this._sentenceDeletePending = false; }
  }

  async _deleteSentenceOnce(indexOrId) {
    const epoch = this._dataEpoch;
    let sentence;
    if (typeof indexOrId === 'number') sentence = this.sentences[indexOrId];
    else sentence = this.sentences.find(s => s.id === indexOrId);
    if (!sentence) return;
    const promptText = this._lang === 'pl' ? 'Usunąć to zdanie?' : 'Delete this sentence?';
    if (!confirm(promptText)) return;
    // Everything needed to save the entry again exactly as it was.
    const restore = { language: sentence.language, intent: sentence.intent,
      sentences: (sentence._allSentences && sentence._allSentences.length ? sentence._allSentences : [sentence.trigger]).slice(),
      slots: { ...(sentence._slotValues || sentence.slots || {}) }, response: sentence.response || '' };
    try {
      const res = await this._apiDelete(sentence.id, sentence.revision);
      if (res && res.ok === false) throw { code: 'not_found' };
      // The integration keeps the whole entry, also the fields added to the file by hand.
      if (res?.undo) restore.undo_of = sentence.id;
    } catch (e) {
      if (this._disconnectPending || epoch !== this._dataEpoch) return;
      console.warn('[ha-sentence-manager] deleteSentence failed', _errorCode(e));
      const reason = await this._refreshAfterRefusal(e, sentence.id);
      if (this._disconnectPending || epoch !== this._dataEpoch) return;
      if (reason?.refreshed && reason.code === 'not_found' && this._owesAssistReload()) {
        // The reply to an earlier try was lost, but the entry is gone: only Assist is left.
        const reloaded = await this._apiReload();
        if (this._disconnectPending || epoch !== this._dataEpoch) return;
        this._notifySentenceDeleted(reloaded);
        return;
      }
      this.showNotification(`${this._lang === 'pl' ? 'Usuwanie nie powiodło się' : 'Delete failed'}: ${_sentenceSaveErrorText(reason, this._lang)}`, 'error');
      return;
    }
    if (this._disconnectPending || epoch !== this._dataEpoch) return;
    this._offerSentenceUndo(restore, epoch);
    await this._reloadFromApi({ preserveDrafts: true, refreshGroup: true });
    if (this._disconnectPending || epoch !== this._dataEpoch) return;
    const reloaded = await this._apiReload();
    if (this._disconnectPending || epoch !== this._dataEpoch) return;
    this._notifySentenceDeleted(reloaded);
  }

  _notifySentenceDeleted(reloaded) {
    this.showNotification(this._lang === 'pl'
      ? (reloaded ? 'Zdanie usunięte. Żądanie przeładowania HA zakończone.' : 'Zdanie usunięte, ale nie potwierdzono przeładowania HA.')
      : (reloaded ? 'Sentence deleted. HA reload request completed.' : 'Sentence deleted, but HA reload is unconfirmed.'),
      reloaded ? 'success' : 'error');
  }

  // Undo for 30 seconds after a deletion (5.4.2). The entry is saved again as it
  // was in the file, also with the fields the card does not show (5.4.3). The offer
  // belongs to this card session: it ends on an account or role change and on
  // disconnect, and one tap sends one request.
  _offerSentenceUndo(restore, epoch) {
    this._dropSentenceUndo();
    const root = this.shadowRoot;
    if (!root) return;
    const bar = document.createElement('div');
    bar.className = 'sm-undo';
    bar.setAttribute('role', 'status');
    const text = document.createElement('span');
    const button = document.createElement('button');
    button.type = 'button';
    bar.append(text, button);
    const label = () => {
      const pl = this._lang === 'pl';
      text.textContent = pl ? 'Zdanie usunięte. Możesz to cofnąć przez 30 sekund.' : 'Sentence deleted. You can undo this for 30 seconds.';
      button.textContent = pl ? 'Cofnij' : 'Undo';
    };
    label();
    const undo = { restore, epoch, bar, label, busy: false };
    undo.wait = () => { undo.timer = setTimeout(() => this._dropSentenceUndo(undo), SM_UNDO_MS); };
    undo.wait();
    button.addEventListener('click', () => this.undoSentenceDelete());
    this._sentenceUndo = undo;
    root.appendChild(bar);
  }

  _dropSentenceUndo(only = null) {
    const undo = this._sentenceUndo;
    if (!undo || (only && only !== undo)) return;
    clearTimeout(undo.timer);
    undo.bar.remove();
    this._sentenceUndo = null;
  }

  async undoSentenceDelete() {
    const undo = this._sentenceUndo;
    if (!undo || undo.busy) return;
    if (!this._canManageSentences() || undo.epoch !== this._dataEpoch) { this._dropSentenceUndo(); return; }
    undo.busy = true;
    // The offer does not run out while the request is on its way.
    clearTimeout(undo.timer);
    const button = undo.bar.querySelector('button');
    if (button) button.disabled = true;
    const epoch = this._dataEpoch;
    let whole = false;
    try {
      const result = await this._apiCreateOnce({ ...undo.restore, sentences: undo.restore.sentences.slice(), slots: { ...undo.restore.slots } });
      whole = !!undo.restore.undo_of && result?.restored !== false;
    } catch (e) {
      if (this._disconnectPending || epoch !== this._dataEpoch) return;
      undo.busy = false;
      if (button) button.disabled = false;
      if (this._sentenceUndo === undo) undo.wait();
      this.showNotification(`${this._lang === 'pl' ? 'Nie udało się przywrócić zdania' : 'Could not restore the sentence'}: ${_sentenceSaveErrorText(e, this._lang)}`, 'error');
      return;
    }
    this._dropSentenceUndo(undo);
    if (this._disconnectPending || epoch !== this._dataEpoch) return;
    await this._reloadFromApi({ preserveDrafts: true, refreshGroup: true });
    if (this._disconnectPending || epoch !== this._dataEpoch) return;
    const reloaded = await this._apiReload();
    if (this._disconnectPending || epoch !== this._dataEpoch) return;
    const pl = this._lang === 'pl';
    const fields = whole ? '' : pl
      ? ' Przywrócono frazy, zmienne i odpowiedź. Inne pola, dopisane ręcznie w pliku, trzeba dodać ponownie.'
      : ' The phrases, slots and response are back. Other fields, added to the file by hand, have to be added again.';
    this.showNotification((pl
      ? (reloaded ? 'Zdanie przywrócone.' : 'Zdanie przywrócone, ale nie potwierdzono przeładowania HA.')
      : (reloaded ? 'Sentence restored.' : 'Sentence restored, but HA reload is unconfirmed.')) + fields,
      reloaded ? 'success' : 'error');
  }

  addSlotToForm() {
    const slotName = prompt('Enter slot name (e.g., area, temperature):');
    if (slotName && slotName.trim()) {
      const slotsContainer = this.shadowRoot.querySelector('#slots-container');
      const slotElement = document.createElement('div');
      slotElement.className = 'slot-item';
      slotElement.innerHTML = `
        <label>${_esc(slotName)}:</label>
        <input type="text" class="slot-input" data-slot-name="${_esc(slotName)}" placeholder="e.g., string, number, area">
        <button class="remove-slot-btn">${this._lang === 'pl' ? 'Usuń' : 'Remove'}</button>
      `;
      slotElement.querySelector('.remove-slot-btn').addEventListener('click', () => slotElement.remove());
      slotsContainer.appendChild(slotElement);
    }
  }

  applyTemplate(category) {
    const templates = this.templateLibrary[category] || [];
    if (templates.length === 0) return;

    const template = templates[0]  // Use first template (stable selection);
    this.shadowRoot.querySelector('#trigger-input').value = template.trigger;
    this.shadowRoot.querySelector('#intent-input').value = template.intent;

    const slotsContainer = this.shadowRoot.querySelector('#slots-container');
    slotsContainer.innerHTML = '';
    Object.entries(template.slots).forEach(([name, type]) => {
      const slotElement = document.createElement('div');
      slotElement.className = 'slot-item';
      slotElement.innerHTML = `
        <label>${_esc(name)}:</label>
        <input type="text" class="slot-input" data-slot-name="${_esc(name)}" value="${_esc(type)}">
        <button class="remove-slot-btn">${this._lang === 'pl' ? 'Usuń' : 'Remove'}</button>
      `;
      slotElement.querySelector('.remove-slot-btn').addEventListener('click', () => slotElement.remove());
      slotsContainer.appendChild(slotElement);
    });
  }

  _supportDismissed() {
    try { return localStorage.getItem('ha-sentence-manager-support-dismissed') === '1'; } catch (_) { return false; }
  }

  // Sidebar panel only (Home Assistant sets panel and narrow on the panel
  // element; cards get neither): on a phone or with the sidebar hidden the
  // panel gets Home Assistant's toolbar with the menu button and the title,
  // and the card's own title is left out under it.
  _syncPanelToolbar() {
    if (!this._panel && !this._panelToolbar) return;
    if (!this.shadowRoot) return;
    if (!this._panelToolbar) this._panelToolbar = createPanelToolbar();
    const shown = this._isSmall() ? this._panelToolbar.sync(this.shadowRoot, {})
      : this._panelToolbar.sync(this.shadowRoot, { hass: this._hass, narrow: this._narrow, panel: this._panel, title: this._smPanelTitle() });
    if (this._panelToolbarShown === shown) return;
    this._panelToolbarShown = shown;
    // Home Assistant sets hass, narrow and panel before it connects the element,
    // so the heading is rebuilt whether or not the element is connected yet.
    if (!this._isSmall() && this._hass && this._lastHtml) { this._lastHtml = null; this._renderPreservingDrafts(); }
  }
  // Sentence Manager has the same name in every language: a sidebar title the
  // user set is kept, otherwise the tool's name.
  _smPanelTitle() {
    const own = String(this._panel?.title || '').trim();
    return own || 'Sentence Manager';
  }
  // A household member's Editor tab holds only the read-only notice, so it is
  // left out; a default or remembered Editor tab opens the first visible tab.
  // When Editor is the only configured tab it stays, with the notice.
  _visibleSentenceTabs() {
    const tabs = _configuredSentenceTabs(this.config);
    if (this._hass?.user?.is_admin === true || tabs.length < 2) return tabs;
    return tabs.filter(tab => tab !== 'editor');
  }

  // Card layout show_title: false (set by the full-card window, whose header
  // carries the title) and the panel toolbar each leave out the card's title.
  _smShowTitle() { return SM_LAYOUT_API.showTitle(this._raw) && this._panelToolbarShown !== true; }
  set panel(panel) { this._panel = panel || null; this._syncPanelToolbar(); }
  get panel() { return this._panel || null; }
  set narrow(narrow) { this._narrow = narrow === true; this._syncPanelToolbar(); }
  get narrow() { return this._narrow === true; }

  render() {
    try { return this._renderFullCard(); } finally { this._syncPanelToolbar(); }
  }

  _renderFullCard() {
    if (this._isSmall()) {
      if (this._hass && this.isConnected) this._renderSmall();
      return;
    }
    this._syncSentenceReportState();
    if (!this._hass) return;
    const tabs = this._visibleSentenceTabs();
    // A tab hidden only for the role comes back when the role does, unless the
    // user chose another tab in between.
    const hidden = this._roleHiddenTab;
    if (hidden && tabs.includes(hidden.tab)) {
      if (this.currentTab === hidden.fallback) this.currentTab = hidden.tab;
      this._roleHiddenTab = null;
    }
    if (!tabs.includes(this.currentTab)) {
      const fallback = tabs.includes(this.config.default_tab) ? this.config.default_tab : tabs[0];
      this._roleHiddenTab = _configuredSentenceTabs(this.config).includes(this.currentTab) ? { tab: this.currentTab, fallback } : null;
      this.currentTab = fallback;
    }
    const navScroll = this.shadowRoot?.querySelector('.tabs')?.scrollLeft;
    const focusedHelp = this.shadowRoot?.activeElement?.id === 'tip-banner-summary';
    const tabFocus = _rememberTabFocus(this) || (focusedHelp && this.config.show_help === false ? { tab: this.currentTab } : null);
    if (!this.shadowRoot) {
      this.attachShadow({ mode: 'open' });
    }
    // The panel toolbar carries a style element of its own; only a top-level one is the card's.
    if (!Array.from(this.shadowRoot.children).some(node => node.localName === 'style')) {
      this.shadowRoot.innerHTML = this.getStyles();
    }

    const container = document.createElement('div');
    container.className = 'card';
    container.innerHTML = `
      ${this._layout?.show_header === false || !this._smShowTitle() ? '' : `<div class="card-header">
        <h1 class="card-title">${_esc(this.config.title) || 'Sentence Manager'}</h1>
      </div>`}

      ${this.config.show_help === false ? '' : `<details class="tip-banner" id="tip-banner" ${this._tipsOpen ? 'open' : ''}>
        <summary class="tip-banner-title" id="tip-banner-summary">💡 ${this._lang === 'pl' ? 'Jak działają komendy głosowe?' : 'How do voice commands work?'}</summary>
        <ul>
          <li><strong>${this._lang === 'pl' ? 'Edytor' : 'Editor'}</strong> — ${this._lang === 'pl' ? 'tworzysz zdania (sentences), które HA rozpoznaje jako komendy głosowe.' : 'you create sentences that HA recognizes as voice commands.'}</li>
          <li><strong>${this._lang === 'pl' ? 'Składnia:' : 'Syntax:'}</strong> ${this._lang === 'pl' ? 'użyj <code>[opcja1|opcja2]</code> dla alternatyw, <code>{slot_name}</code> dla zmiennych.' : 'use <code>[option1|option2]</code> for alternatives, <code>{slot_name}</code> for variables.'}</li>
          <li><strong>Intent</strong> — ${this._lang === 'pl' ? 'nazwa akcji (np. TurnOnLight). HA mapuje intent na automatyzację.' : 'the action name (e.g., TurnOnLight). HA maps the intent to automation.'}</li>
          <li><strong>${this._lang === 'pl' ? 'Test' : 'Test'}</strong> — ${this._lang === 'pl' ? 'sprawdź w zakładce Test, do którego intentu pasuje zdanie; nic nie jest wykonywane.' : 'check in the Test tab which intent a sentence matches; nothing is executed.'}</li>
          <li><strong>${this._lang === 'pl' ? 'Import/Eksport' : 'Import/Export'}</strong> — ${this._lang === 'pl' ? 'eksportuj do YAML, importuj wklejony YAML.' : 'export to YAML, import pasted YAML.'}</li>
          <li><strong>${this._lang === 'pl' ? 'Przykład:' : 'Example:'}</strong> <code>${this._lang === 'pl' ? '[włącz|zapal] [światło|lampę]' : '[turn on|light] [light|lamp]'} ${this._lang === 'pl' ? 'w' : 'in'} {room}</code></li>
        </ul>
      </details>`}

      <div class="tabs">
        ${tabs.map(tab => {
          const label = _SENTENCE_TAB_LABELS[tab];
          const active = this.currentTab === tab;
          return `<button class="tab-btn ${active ? 'active' : ''}" aria-pressed="${active}" data-tab="${tab}">${label.icon} ${label[this._lang]}</button>`;
        }).join('')}
      </div>

      ${this._apiError ? `<div class="sentence-read-error" role="alert">
        <p>${this._lang === 'pl' ? 'Nie udało się wczytać zdań' : 'Could not load sentences'}: ${_esc(this._apiError)}</p>
        <button class="btn" id="retry-sentences-btn">${this._lang === 'pl' ? 'Spróbuj ponownie' : 'Retry'}</button>
      </div>` : ''}
      ${this._sentenceAccessPending ? `<div role="status">${this._lang === 'pl' ? 'Sprawdzanie dostępu…' : 'Checking access…'}</div>` : ''}
      <div class="tab-content active">
        ${this._renderTabContent()}
      </div>
    `;

    const html = container.innerHTML;
    const oldContainer = this.shadowRoot.querySelector('.card');
    if (oldContainer) {
      if (this._lastHtml === html) return;
      this._lastHtml = html;
      this._keepEditorDraft();
      oldContainer.innerHTML = html;
    } else {
      this._lastHtml = html;
      this.shadowRoot.appendChild(container);
    }

    this._restoreEditorDraft();
    this.attachEventListeners();
    if (navScroll !== undefined) this.shadowRoot.querySelector('.tabs').scrollLeft = navScroll;
    _bindResponsiveTabs(this, tabFocus);
    this._updateSentenceReportAvailability();
    this._refreshSentenceReportLocale();
  }

  // Build only the active tab content.
  _renderTabContent() {
    switch (this.currentTab) {
      case 'ha-sentences': return this._renderHaSentencesTab();
      case 'editor': return this.renderEditor();
      case 'list': return this.renderList();
      case 'test': return this.renderTest();
      case 'export': return this.renderExport();
      case 'actions': return this._renderActionsTab();
    }
  }

  _haSentencesLanguageLabel(haData, fallback) {
    const pl = this._lang === 'pl';
    const listed = Array.isArray(haData?.languages) ? haData.languages : null;
    if (listed && listed.length > 1) return `${pl ? 'Języki:' : 'Languages:'} ${_esc(listed.join(', '))}`;
    const language = listed ? listed[0] : haData?.language || fallback;
    return language ? `${pl ? 'Język:' : 'Language:'} ${_esc(language)}` : '';
  }

  _renderHaSentencesTab() {
    const lang = this.config.language || 'pl';
    const isActive = this.currentTab === 'ha-sentences';

    // If we have parsed sentences (loaded from file via PowerShell deploy)
    const haData = this._haSentences;

    let contentHtml = '';
    // Stale-while-revalidate: keep showing loaded sentences during a refresh.
    const hasHaData = !!(haData && haData.intents && Object.keys(haData.intents).length > 0);
    if (this._haSentencesLoading && !hasHaData) {
      contentHtml = `<div class="loading-spinner"><div class="spinner"></div> ${this._lang === 'pl' ? 'Wczytywanie custom sentences z HA...' : 'Loading custom sentences from HA...'}</div>`;
    } else if (hasHaData) {
      const intents = Object.entries(haData.intents);
      const totalSentences = intents.reduce((sum, [, arr]) => sum + arr.length, 0);
      const lists = haData.lists ? Object.entries(haData.lists) : [];
      // Group intents by category (guess from name prefix)
      const categorize = (name) => {
        const n = name.toLowerCase();
        if (n.includes('breastfeed') || n.includes('bottle') || n.includes('diaper') || n.includes('pump') || n.includes('baby') || n.includes('sleep')) return this._lang === 'pl' ? '👶 Dziecko' : '👶 Baby';
        if (n.includes('light') || n.includes('lamp') || n.includes('brightness')) return this._lang === 'pl' ? '💡 Oświetlenie' : '💡 Lighting';
        if (n.includes('climate') || n.includes('temp') || n.includes('thermostat') || n.includes('heat')) return this._lang === 'pl' ? '🌡️ Klimat' : '🌡️ Climate';
        if (n.includes('media') || n.includes('play') || n.includes('music') || n.includes('track')) return this._lang === 'pl' ? '🎵 Media' : '🎵 Media';
        if (n.includes('cover') || n.includes('blind') || n.includes('shutter')) return this._lang === 'pl' ? '🏠 Rolety' : '🏠 Covers';
        if (n.includes('lock') || n.includes('alarm') || n.includes('security')) return this._lang === 'pl' ? '🔒 Bezpieczeństwo' : '🔒 Security';
        if (n.includes('scene') || n.includes('routine')) return this._lang === 'pl' ? '🎭 Sceny' : '🎭 Scenes';
        return this._lang === 'pl' ? '🔧 Inne' : '🔧 Other';
      };
      const categories = {};
      for (const [name, sents] of intents) {
        const cat = categorize(name);
        if (!categories[cat]) categories[cat] = [];
        categories[cat].push([name, sents]);
      }
      const categoryEntries = Object.entries(categories);

      contentHtml = `
        <div class="ha-sentences-summary">
          <div class="stats-row">
            <div class="stat-card">
              <div class="stat-value">${intents.length}</div>
              <div class="stat-label">${this._lang === 'pl' ? 'Intentów' : 'Intents'}</div>
            </div>
            <div class="stat-card">
              <div class="stat-value">${totalSentences}</div>
              <div class="stat-label">${this._lang === 'pl' ? 'Zdań' : 'Sentences'}</div>
            </div>
            <div class="stat-card">
              <div class="stat-value">${lists.length}</div>
              <div class="stat-label">${this._lang === 'pl' ? 'List' : 'Lists'}</div>
            </div>
            <div class="stat-card">
              <div class="stat-value">${categoryEntries.length}</div>
              <div class="stat-label">${this._lang === 'pl' ? 'Kategorii' : 'Categories'}</div>
            </div>
          </div>
          <p style="font-size:11px;color:var(--bento-text-muted);margin-top:8px;">
            ℹ️ ${haData._detectedViaAPI ? (this._lang === 'pl' ? 'Wykryte przez Conversation API' : 'Detected via Conversation API') : this._haSentencesLanguageLabel(haData, lang)}
            ${haData._sourceFile ? ` \u2022 Plik: ${_esc(haData._sourceFile)}` : ''}
          </p>
        </div>
        <div class="ha-sentences-detail">
          ${categoryEntries.map(([cat, catIntents]) => `
            <div class="category-section" style="margin-bottom:20px;">
              <h3 class="category-header" style="font-size:15px;margin-bottom:10px;padding-bottom:6px;border-bottom:1px solid var(--bento-border);">${_esc(cat)}
                <span style="font-size:11px;color:var(--bento-text-muted);font-weight:400;margin-left:8px;">${_countLabel(catIntents.length, this._lang, ['intent', 'intents'], ['intent', 'intenty', 'intentów'])}</span>
              </h3>
              ${catIntents.map(([name, sentences]) => `
                <div class="intent-group">
                  <button type="button" class="intent-header" aria-expanded="${!this._collapsedIntents.has(name)}" style="cursor:pointer;width:100%;text-align:start;" data-toggle-intent="${_esc(name)}">
                    <span class="intent-name">${_esc(_friendlyIntent(name, this._lang))}</span>
                    <span class="badge badge-info">${_countLabel(sentences.length, this._lang, ['sentence', 'sentences'], ['zdanie', 'zdania', 'zdań'])}</span>
                    <span class="toggle-arrow" style="margin-left:auto;font-size:12px;color:var(--bento-text-muted);">${this._collapsedIntents.has(name) ? '\u25B6' : '\u25BC'}</span>
                  </button>
                  <div class="intent-sentences" data-intent-body="${_esc(name)}"${this._collapsedIntents.has(name) ? ' style="display:none"' : ''}>
                    ${sentences.map(s => `<div class="ha-sentence-item"><code>${this._escapeHtml(s)}</code></div>`).join('')}
                  </div>
                </div>
              `).join('')}
            </div>
          `).join('')}
          ${lists.length > 0 ? `
            <div class="category-section" style="margin-bottom:20px;">
              <h3 class="category-header" style="font-size:15px;margin-bottom:10px;padding-bottom:6px;border-bottom:1px solid var(--bento-border);">📖 ${this._lang === 'pl' ? 'Listy slotów' : 'Slot Lists'}
                <span style="font-size:11px;color:var(--bento-text-muted);font-weight:400;margin-left:8px;">${_countLabel(lists.length, this._lang, ['list', 'lists'], ['lista', 'listy', 'list'])}</span>
              </h3>
              ${lists.map(([name, values]) => `
                <div class="intent-group">
                  <div class="intent-header">
                    <span class="intent-name">{${_esc(name)}}</span>
                    <span class="badge badge-info">${_countLabel(values.length, this._lang, ['value', 'values'], ['wartość', 'wartości', 'wartości'])}</span>
                  </div>
                  <div class="slot-values">
                    ${values.map(v => {
                      if (v.value) return `<span class="slot-badge" title="${_esc(v.value)}">${_esc(v.value)}</span>`;
                      return `<span class="slot-badge" title="${_esc(v.in)} \u2192 ${_esc(v.out || '')}">${_esc(v.in)} \u2192 ${_esc(v.out || '')}</span>`;
                    }).join(' ')}
                  </div>
                </div>
              `).join('')}
            </div>
          ` : ''}
        </div>
        <div class="ha-sentences-actions" style="margin-top:16px;display:flex;gap:8px;flex-wrap:wrap;">
          ${this._canManageSentences() ? `<button class="btn btn-primary" id="import-ha-btn" ${this._importBusy ? 'disabled' : ''}>📥 ${this._lang === 'pl' ? 'Importuj do edytora' : 'Import to editor'}</button>` : this._sentenceReadOnlyNotice()}
          <button class="btn btn-secondary" id="reload-ha-btn">🔄 ${this._lang === 'pl' ? 'Odśwież' : 'Refresh'}</button>
        </div>
        ${this._haImportText ? `<p role="status" id="ha-import-status">${_esc(this._haImportText)}</p>` : ''}
      `;
    } else if (this._haSentencesError) {
      contentHtml = `<div style="margin:8px 0;padding:10px 14px;background:var(--bento-error-light);color:var(--bento-error);border:1px solid var(--bento-error-border);border-radius:var(--bento-radius-sm);font-size:13px;">⚠️ ${this._escapeHtml(this._haSentencesError)}</div>`;
    } else {
      // No data loaded yet or file not found — show structured info + load options
      contentHtml = `
        <div class="ha-sentences-info">
          <div class="info-card">
            <h3>📁 ${this._lang === 'pl' ? 'Custom Sentences w Home Assistant' : 'Custom Sentences in Home Assistant'}</h3>
            <p>${this._lang === 'pl' ? 'HA automatycznie wczytuje pliki YAML z katalogu <code>config/custom_sentences/</code> dla każdego języka (np. <code>pl/</code>, <code>en/</code>). Narzędzie szuka w katalogu skonfigurowanego języka (<code>' : 'HA automatically loads YAML files from <code>config/custom_sentences/</code> directory for each language (e.g., <code>pl/</code>, <code>en/</code>). The tool searches in the configured language directory (<code>'}${_esc(lang)}${this._lang === 'pl' ? '</code>).' : '</code>).'}</p>
            <p style="font-size:12px;color:var(--bento-text-secondary);margin-top:4px;">
              ℹ️ ${this._lang === 'pl' ? 'Nie trzeba nic dodawać do <code>configuration.yaml</code> — HA automatycznie wykrywa pliki w tym katalogu po restarcie.' : 'No need to add anything to <code>configuration.yaml</code> — HA automatically detects files in this directory after restart.'}
            </p>
            <div class="file-path-info" style="margin-top:12px;">
              <strong>📄 ${this._lang === 'pl' ? 'Struktura katalogów:' : 'Directory structure:'}</strong><br>
              <code style="display:block;margin-top:4px;padding:8px 12px;background:var(--bento-bg);border-radius:var(--bento-radius-xs);font-size:12px;line-height:1.6;">
                config/<br>
                └─ custom_sentences/<br>
                &nbsp;&nbsp;&nbsp;└─ ${_esc(lang)}/<br>
                &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;├─ baby.yaml<br>
                &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;├─ lights.yaml<br>
                &nbsp;&nbsp;&nbsp;&nbsp;&nbsp;&nbsp;└─ ... ${this._lang === 'pl' ? '(dowolna nazwa)' : '(any name)'}
              </code>
            </div>
          </div>

          <div class="load-options" style="margin-top:16px;display:grid;gap:12px;">
            <div class="info-card" style="padding:16px;">
              <h4 style="margin-bottom:8px;font-size:14px;">🔍 ${this._lang === 'pl' ? 'Automatyczne wykrywanie' : 'Auto Detection'}</h4>
              <p class="hint" style="font-size:12px;color:var(--bento-text-muted);margin-bottom:8px;">${this._lang === 'pl' ? 'Odczytuje zapisane zdania z integracji bez uruchamiania komend głosowych.' : 'Reads saved sentences from the integration without running voice commands.'}</p>
              <button class="btn btn-primary" id="detect-ha-btn">🔍 ${this._lang === 'pl' ? 'Wykryj automatycznie' : 'Auto Detect'}</button>
              <span id="detect-status" style="margin-left:8px;font-size:12px;color:var(--bento-text-muted);"></span>
            </div>

            <div class="info-card" style="padding:16px;">
              <h4 style="margin-bottom:8px;font-size:14px;">📋 ${this._lang === 'pl' ? 'Wklej YAML' : 'Paste YAML'}</h4>
              <p class="hint" style="font-size:12px;color:var(--bento-text-muted);margin-bottom:8px;">${this._lang === 'pl' ? 'Skopiuj zawartość pliku YAML z katalogu custom_sentences i wklej poniżej.' : 'Copy YAML file content from custom_sentences directory and paste below.'}</p>
              <div style="display:flex;gap:8px;align-items:flex-start;">
                <select id="ha-file-select" style="min-width:180px;padding:8px;">
                  <option value="">${this._lang === 'pl' ? 'Nowy plik...' : 'New file...'}</option>
                  <option value="baby.yaml">baby.yaml</option>
                  <option value="lights.yaml">lights.yaml</option>
                  <option value="climate.yaml">climate.yaml</option>
                  <option value="media.yaml">media.yaml</option>
                  <option value="custom.yaml">custom.yaml</option>
                </select>
                <input type="text" id="ha-new-file-name" placeholder="${this._lang === 'pl' ? 'lub wpisz nazwę nowego pliku...' : 'or enter new file name...'}" style="flex:1;">
              </div>
              <textarea id="ha-yaml-paste" class="yaml-editor" style="margin-top:8px;" placeholder="${this._lang === 'pl' ? 'Wklej zawartość pliku custom_sentences/' : 'Paste content of custom_sentences/'}${_esc(lang)}${this._lang === 'pl' ? '/*.yaml tutaj...' : '/*.yaml here...'}"></textarea>
              <button class="btn btn-primary" id="parse-ha-yaml-btn" style="margin-top:8px;">🔍 ${this._lang === 'pl' ? 'Parsuj YAML' : 'Parse YAML'}</button>
            </div>

          </div>
        
        ${this._hass?.user?.is_admin && this.config?.show_support !== false && !this._supportDismissed() ? `<div class="donate-section" data-source="own-card" style="margin:8px 0 0;padding:4px 0;background:none;border:0;box-shadow:none;min-height:0;display:flex;gap:8px;align-items:center;flex-wrap:wrap;flex-direction:row;justify-content:flex-start;text-align:left"><a href="https://buymeacoffee.com/macsiem" target="_blank" rel="noopener noreferrer" style="font-size:11px;color:var(--secondary-text-color,#64748b);font-weight:400;text-decoration:underline">${this._lang === 'pl' ? 'Opcjonalne wsparcie HA Tools' : 'Optional support for HA Tools'}</a><button type="button" class="support-dismiss" aria-label="${this._lang === 'pl' ? 'Ukryj odnośnik wsparcia' : 'Dismiss support link'}" style="margin-left:auto;padding:2px 6px;min-height:44px;min-width:44px;line-height:1;border:0;background:none;color:var(--secondary-text-color,#64748b);cursor:pointer">×</button></div>` : ''}
        </div>
      `;
    }

    return `
      <div class="tab-panel ${isActive ? 'active' : ''}" data-tab-content="ha-sentences">
        <div class="ha-sentences-section">
          <h2>🏠 ${this._lang === 'pl' ? 'Własne zdania HA' : 'HA Custom Sentences'}</h2>
          <p class="section-desc">${this._lang === 'pl' ? 'Niestandardowe komendy głosowe skonfigurowane w Home Assistant.' : 'Custom voice commands configured in Home Assistant.'}</p>
          <div data-sentence-private ${this._sentenceAccessPending && this._haSentences && !_hasOwn(this._haSentences, '_sourceFile') ? 'hidden inert' : ''}>${contentHtml}</div>
          <div style="margin-top:20px;padding:16px;background:var(--bento-bg,#f8fafc);border:1px solid var(--bento-border,#e2e8f0);border-radius:10px">
            <h3 style="margin:0 0 8px;font-size:14px">${this._lang === 'pl' ? 'Sterowanie głosowe' : 'Voice Control'}</h3>
            <p style="margin:0 0 8px;font-size:12px;color:var(--bento-text-secondary,#64748B)">${this._lang === 'pl' ? 'Po dodaniu zdań sprawdź wynik przeładowania HA, a następnie przetestuj je w Assist.' : 'After adding sentences, check the HA reload result, then test them in Assist.'}</p>
            <details>
              <summary style="cursor:pointer;font-weight:600;font-size:12px;color:var(--bento-primary,#3B82F6)">${this._lang === 'pl' ? 'Przykłady komend + konfiguracja' : 'Example commands + configuration'}</summary>
              <div style="margin-top:8px;font-size:12px;line-height:1.8;color:var(--bento-text-secondary,#64748B)">
                <div><code>${this._lang === 'pl' ? 'Włącz światło w salonie' : 'Turn on the light in the living room'}</code> — HassLightSet</div>
                <div><code>${this._lang === 'pl' ? 'Jaka jest temperatura?' : 'What is the temperature?'}</code> — HassGetState</div>
                <div><code>${this._lang === 'pl' ? 'Zamknij rolety' : 'Close the blinds'}</code> — custom sentence</div>
                <div style="margin-top:8px"><strong>${this._lang === 'pl' ? 'Konfiguracja:' : 'Configuration:'}</strong> Settings > Voice assistants > Assist > Language: ${this._lang === 'pl' ? 'Polski' : 'English'}</div>
                <div><strong>${this._lang === 'pl' ? 'Test:' : 'Test:'}</strong> ${this._lang === 'pl' ? 'Ikona mikrofonu w HA lub Dev Tools > Assist' : 'Microphone icon in HA or Dev Tools > Assist'}</div>
              </div>
            </details>
          </div>
        </div>
      </div>
    `;
  }

  _escapeHtml(str) {
    return _esc(str);
  }

  // Save the entries shown on this tab that are not saved yet. Each entry stays one
  // entry, in its own language; saved entries are never changed.
  async _importHaSentencesToEditor() {
    if (!this._canManageSentences()) { this.showNotification(this._sentenceAdminMessage(), 'info'); return; }
    const source = this._haSentences;
    if (!source || !source.intents) return;
    // One lock for both imports: two at once would not see each other's entries.
    const owner = this._lockImport();
    if (!owner) return;
    const epoch = this._dataEpoch;
    this._renderPreservingDrafts();
    let outcome = null;
    const progress = { created: 0, total: 0 };
    const job = { result: progress, connection: this._hass?.connection, user: this._hass?.user?.id };
    try { outcome = await this._importHaEntries(source, progress); }
    finally {
      this._unlockImport(owner);
      if (!this._disconnectPending && this._hass) {
        const shown = outcome && epoch === this._dataEpoch;
        if (shown) {
          this._haImportMessage = outcome.message;
          this._haImportText = outcome.message();
        }
        this._renderPreservingDrafts();
        if (shown) this.showNotification(this._haImportText, outcome.type);
      }
      if (this._disconnectPending || epoch !== this._dataEpoch) await this._reportStoppedImport(job);
    }
  }

  // Returns the message as a function: the interface language may change meanwhile.
  async _importHaEntries(source, progress) {
    const epoch = this._dataEpoch;
    const stale = () => this._disconnectPending || epoch !== this._dataEpoch;
    const entries = source.entries || Object.entries(source.intents).flatMap(([intent, sentences]) =>
      sentences.map(sentence => ({ language: '', intent, sentences: [sentence], slots: {}, response: '' })));
    progress.total = entries.length;
    const fallback = this._currentLanguage || this._hass?.config?.language || 'en';
    let stored;
    try {
      stored = await this._apiList(null);
      if (!Array.isArray(stored)) throw new Error('list');
    } catch (e) {
      if (stale()) return null;
      const code = ['not_loaded', 'unauthorized', 'unknown_command'].includes(e?.code) ? e.code : 'list_unavailable';
      return { type: 'error', message: () => `${this._lang === 'pl' ? 'Zaimportowano 0 zdań z HA. Nie zapisano żadnego zdania.' : 'Imported 0 sentences from HA. No sentences were saved.'} ${this._importFailureReason(code)}` };
    }
    const matchOf = _entryMatcher(stored, entries);
    let created = 0, same = 0, different = 0, failed = 0;
    const saved = [], errors = [];
    for (const entry of entries) {
      if (stale()) return null;
      if (!entry) { failed++; continue; }
      const payload = { ...entry, language: entry.language || fallback };
      const match = _compareEntry(payload, saved) === 'same' ? 'same' : matchOf(entry);
      if (match === 'same') { same++; continue; }
      if (match === 'different') { different++; continue; }
      try {
        await this._apiCreate(payload);
        saved.push(payload);
        progress.created++;
        created += payload.sentences.length;
      } catch (e) {
        if (_isUnconfirmed(e)) progress.lost = true;
        if (stale()) return null;
        console.warn('[ha-sentence-manager] HA-import row failed', _errorCode(e));
        failed++;
        errors.push(e);
      }
    }
    if (stale()) return null;
    if (!saved.length && !failed && !different) {
      if (this._owesAssistReload()) await this._apiReload();
      if (stale()) return null;
      return { type: 'info', message: () => this._lang === 'pl' ? 'Wszystkie zdania są już w edytorze. Nic nie dodano.' : 'All sentences are already in the editor. Nothing was added.' };
    }
    await this._reloadFromApi({ preserveDrafts: true, refreshGroup: true });
    if (stale()) return null;
    const reloaded = created > 0 || this._owesAssistReload() ? await this._apiReload() : false;
    if (stale()) return null;
    const message = () => {
      const pl = this._lang === 'pl';
      const parts = [pl ? `Zaimportowano ${_countLabel(created, 'pl', [], ['zdanie', 'zdania', 'zdań'])} z HA.` : `Imported ${_countLabel(created, 'en', ['sentence', 'sentences'])} from HA.`];
      const unconfirmed = errors.some(_isUnconfirmed);
      if (created === 0) {
        if (!unconfirmed) parts.push(pl ? 'Nie zapisano żadnego zdania.' : 'No sentences were saved.');
      } else {
        parts.push(reloaded
          ? (pl ? 'Żądanie przeładowania HA zakończone.' : 'HA reload request completed.')
          : (pl ? 'Nie potwierdzono przeładowania HA.' : 'HA reload was not confirmed.'));
      }
      if (same) parts.push(pl ? `Wpisy już zapisane, pominięte: ${same}.` : `Entries already saved and skipped: ${same}.`);
      if (different) parts.push(pl ? `Wpisy pominięte, bo zapisany wpis ma tę samą frazę i inne szczegóły (został bez zmian): ${different}.` : `Entries skipped because a saved entry has the same phrase with other details (it was not changed): ${different}.`);
      if (failed) parts.push(pl ? `Nie wszystkie zdania zapisano. Wpisy z błędem: ${failed}.` : `Not all sentences were saved. Entries with an error: ${failed}.`);
      const reasons = [...new Set(errors.map(error => _sentenceSaveErrorText(error, this._lang)))];
      parts.push(...reasons.slice(0, 3));
      if (source.ignored?.length) parts.push(pl ? `Tych części pliku Sentence Manager nie zapisuje: ${source.ignored.join(', ')}.` : `Sentence Manager does not save these parts of the file: ${source.ignored.join(', ')}.`);
      return parts.join(' ');
    };
    return { message, type: failed || (created > 0 && !reloaded) || created === 0 && !different ? 'error' : different ? 'info' : 'success' };
  }

  // v5: the v4 "auto-detect" path fired real `conversation/process`
  // requests with hardcoded sentences ("start breastfeeding", "changed
  // diaper", …) just to enumerate which intents were registered. That
  // triggered real automations as a side effect of opening a tab —
  // exactly the discovery side-effect anti-pattern the HACS reviewer
  // rejected v1 for (PR #6256). v5 reads the integration's storage
  // instead — it's the canonical "what's persisted right now" answer
  // and is side-effect-free.
  async _autoDetectIntents() {
    if (!this._hass) return;
    await this._loadHaSentences();
  }

  renderEditor() {
    if (!this._canManageSentences()) return this._sentenceReadOnlyNotice();
    return `
      <div class="tab-panel ${this.currentTab === 'editor' ? 'active' : ''}" data-tab-content="editor">
        <div class="editor-section" data-sentence-private ${this._sentenceAccessPending && this.editingId !== null ? 'hidden inert' : ''}>
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:16px;flex-wrap:wrap;gap:8px;">
            <h2 style="margin:0;">${this.editingIndex !== null ? (this._lang === 'pl' ? '✏️ Edytuj zdanie' : '✏️ Edit sentence') : (this._lang === 'pl' ? '➕ Nowe zdanie' : '➕ New sentence')}</h2>
            <div style="display:flex;gap:8px;align-items:center;flex-wrap:wrap;min-width:0;">
              <select id="sentence-selector" data-sentence-private ${this._sentenceAccessPending ? 'hidden inert' : ''} style="min-width:220px;padding:8px 12px;font-size:13px;border-radius:var(--bento-radius-sm);border:1.5px solid var(--bento-border);background:var(--bento-card);color:var(--bento-text);">
                <option value="">${this._lang === 'pl' ? 'Wybierz zdanie do edycji...' : 'Choose a sentence to edit...'}</option>
                ${this.sentences.map((s, i) => `<option value="${i}">${_esc(s.trigger.substring(0, 50))}${s.trigger.length > 50 ? '...' : ''} [${_esc(s.intent)}]</option>`).join('')}
              </select>
              <button class="btn btn-secondary" id="new-sentence-btn" style="white-space:nowrap;">${this._lang === 'pl' ? '+ Nowe' : '+ New'}</button>
            </div>
          </div>

          <div class="form-group">
            <label for="trigger-input">${this._lang === 'pl' ? 'Zdanie wywołujące (użyj {slot} dla zmiennych)' : 'Trigger Sentence (use {slot} for placeholders)'}</label>
            <input type="text" id="trigger-input" placeholder="${this._lang === 'pl' ? 'np. Włącz światło w {area}' : 'e.g., Turn on {area} lights'}" class="trigger-input">
            <div class="preview-slots"></div>
          </div>

          <div class="form-group">
            <label for="intent-input">${this._lang === 'pl' ? 'Nazwa intentu' : 'Intent Name'}</label>
            <input type="text" id="intent-input" placeholder="${this._lang === 'pl' ? 'np. turn_on' : 'e.g., turn_on'}" class="intent-input">
          </div>

          <div class="form-group">
            <label>${this._lang === 'pl' ? 'Definicje zmiennych' : 'Slots Definition'}</label>
            <div id="slots-container" class="slots-container"></div>
            <button class="btn btn-secondary" id="add-slot-btn">${this._lang === 'pl' ? '+ Dodaj zmienną' : '+ Add Slot'}</button>
          </div>

          <div class="form-group">
            <label for="response-input">${this._lang === 'pl' ? 'Klucz odpowiedzi HA (opcjonalny)' : 'HA response key (optional)'}</label>
            <input type="text" id="response-input" placeholder="${this._lang === 'pl' ? 'np. default — klucz istniejącej odpowiedzi intencji' : 'e.g., default — an existing intent response key'}" class="response-input">
          </div>

          <div class="template-library">
            <p>${this._lang === 'pl' ? 'Gotowe szablony:' : 'Quick Templates:'}</p>
            <button class="btn btn-template" data-template="lights">${this._lang === 'pl' ? 'Światła' : 'Lights'}</button>
            <button class="btn btn-template" data-template="climate">${this._lang === 'pl' ? 'Klimat' : 'Climate'}</button>
            <button class="btn btn-template" data-template="media">${this._lang === 'pl' ? 'Media' : 'Media'}</button>
            <button class="btn btn-template" data-template="covers">${this._lang === 'pl' ? 'Osłony' : 'Covers'}</button>
            <button class="btn btn-template" data-template="locks">${this._lang === 'pl' ? 'Zamki' : 'Locks'}</button>
            <button class="btn btn-template" data-template="scenes">${this._lang === 'pl' ? 'Sceny' : 'Scenes'}</button>
          </div>

          <div class="form-actions">
            <button class="btn btn-primary" id="save-btn" ${this._sentenceSavePending ? 'disabled aria-busy="true"' : ''}>${this._lang === 'pl' ? 'Zapisz zdanie' : 'Save Sentence'}</button>
            <button class="btn btn-secondary" id="clear-btn">${this._lang === 'pl' ? 'Wyczyść' : 'Clear'}</button>
          </div>
        </div>
      </div>
    `;
  }

  _filterSentenceList() {
    const query = (this.shadowRoot.querySelector('#search-input')?.value || '').trim().toLocaleLowerCase();
    for (const group of this.shadowRoot.querySelectorAll('.sentence-group')) {
      const intent = group.querySelector('.group-header')?.textContent || '';
      let visible = false;
      for (const row of group.querySelectorAll('.sentence-item')) {
        const content = row.querySelector('.sentence-content')?.textContent || '';
        const matches = !query || (intent + ' ' + content).toLocaleLowerCase().includes(query);
        row.style.display = matches ? '' : 'none';
        visible ||= matches;
      }
      group.style.display = visible ? '' : 'none';
    }
  }

  async _retrySentenceReads() {
    const epoch = this._dataEpoch;
    await this._reloadFromApi({ preserveDrafts: true });
    if (this._disconnectPending || epoch !== this._dataEpoch || !this._hass || this._apiError) return;
    await this._loadHaSentences();
  }

  renderList() {
    const grouped = this.groupBySentenceIntent();
    const hasEditor = _configuredSentenceTabs(this.config).includes('editor');
    let emptyMessage = this._lang === 'pl' ? 'Brak zdań.' : 'No sentences yet.';
    if (hasEditor) {
      emptyMessage += this._canManageSentences()
        ? (this._lang === 'pl' ? ' Utwórz pierwsze w edytorze.' : ' Create one in the editor!')
        : (this._lang === 'pl' ? ' Administrator może dodać je w edytorze.' : ' An administrator can add them in the editor.');
    }
    return `
      <div class="tab-panel ${this.currentTab === 'list' ? 'active' : ''}" data-tab-content="list">
        <div class="list-section">
          <h2>${this._lang === 'pl' ? 'Własne zdania' : 'Custom Sentences'}</h2>${!this._canManageSentences() && this.sentences.length ? this._sentenceAdminReason('sm-admin-reason-list') : ''}
          <input type="text" id="search-input" placeholder="${this._lang === 'pl' ? 'Szukaj zdań...' : 'Search sentences...'}" class="search-input">
          <div class="sentences-list" data-sentence-private ${this._sentenceAccessPending ? 'hidden inert' : ''}>
            ${this.sentences.length === 0 && !this._apiError ? `<p class="empty-state">${emptyMessage}</p>` : ''}
            ${grouped.map(group => `
              <div class="sentence-group">
                <h3 class="group-header">${_esc(_friendlyIntent(group.intent, this._lang))}</h3>
                ${group.sentences.map((s, idx) => `
                  <div class="sentence-item">
                    <div class="sentence-content">
                      <div class="sentence-trigger">${this.highlightSlots(s.trigger)}</div>
                      ${s.response ? `<div class="sentence-response">${this._lang === 'pl' ? 'Odpowiedź:' : 'Response:'} ${_esc(s.response)}</div>` : ''}
                    </div>
                    ${this._canManageSentences() ? `<div class="sentence-actions">
                      ${hasEditor ? `<button class="btn btn-small" data-edit="${this.sentences.indexOf(s)}">${this._lang === 'pl' ? 'Edytuj' : 'Edit'}</button>` : ''}
                      <button class="btn btn-small btn-danger" data-delete="${this.sentences.indexOf(s)}">${this._lang === 'pl' ? 'Usuń' : 'Delete'}</button>
                    </div>` : `<div class="sentence-actions">
                      ${hasEditor ? this._sentenceAdminButton(this._lang === 'pl' ? 'Edytuj' : 'Edit', 'sm-admin-reason-list', 'btn-small') : ''}
                      ${this._sentenceAdminButton(this._lang === 'pl' ? 'Usuń' : 'Delete', 'sm-admin-reason-list', 'btn-small btn-danger')}
                    </div>`}
                  </div>
                `).join('')}
              </div>
            `).join('')}
          </div>
        </div>
      </div>
    `;
  }

  renderTest() {
    const haResult = this._testResultHA;
    const pl = this._lang === 'pl';
    const esc = value => this._escapeHtml(value);
    let haResultHtml = '';
    if (this._testLoading) {
      haResultHtml = `
        <div class="tryit-result-card tryit-loading">
          <div class="loading-spinner"><div class="spinner"></div> ${pl ? 'Sprawdzanie dopasowania w Home Assistant…' : 'Checking the match in Home Assistant…'}</div>
        </div>`;
    } else if (haResult) {
      const noExec = `<div class="tryit-no-exec" role="note">${pl ? 'Tylko sprawdzenie dopasowania. Nic nie zostało wykonane w domu.' : 'Match check only. Nothing was executed in your home.'}</div>`;
      const echo = `<div class="tryit-input-echo"><span class="tryit-input-label">${pl ? 'Zapytanie:' : 'Input:'}</span> <code>${esc(haResult.input)}</code></div>`;
      const row = (label, value) => `<div class="tryit-detail"><span class="tryit-intent-label">${label}</span> ${value}</div>`;
      const list = items => `<ul class="tryit-list">${items.map(item => `<li><code>${item}</code></li>`).join('')}</ul>`;
      const kv = rows => list(rows.map(([name, value]) => `${esc(name)} = ${esc(value)}`));
      const header = `<div class="tryit-result-header">${createUiV3({ language: this._lang }).statusHtml(haResult.status)}</div>`;
      if (haResult.outcome === 'match' || haResult.outcome === 'closest') {
        const sourceLabel = {
          builtin: pl ? 'Wbudowane zdanie HA' : 'Built-in HA sentence',
          custom: pl ? 'Własne zdanie (custom sentence)' : 'Custom sentence',
          trigger: pl ? 'Wyzwalacz zdaniowy automatyzacji' : 'Automation sentence trigger',
          unknown: pl ? 'Brak danych' : 'No data',
        }[haResult.source] || (pl ? 'Brak danych' : 'No data');
        const summary = haResult.source === 'trigger'
          ? (pl ? 'Pasuje do wyzwalacza zdaniowego automatyzacji. Automatyzacja nie została uruchomiona, więc jej odpowiedź nie jest znana.' : 'Matches an automation sentence trigger. The automation was not run, so its response is not shown.')
          : haResult.outcome === 'closest'
            ? (pl ? 'Najbliższy intent, ale część slotów nie pasuje do żadnej encji ani obszaru. Assist nie wykonałby tej komendy.' : 'Closest intent, but some slots match no entity or area. Assist would not carry out this command.')
            : (pl ? 'Zdanie pasuje. Tak Assist zrozumiałby tę komendę.' : 'The sentence matches. This is how Assist would understand the command.');
        haResultHtml = `
          <div class="tryit-result-card ${haResult.outcome === 'match' ? 'tryit-match' : 'tryit-nomatch'}">
            ${header}
            <p class="tryit-summary">${summary}</p>
            ${haResult.intent ? `<div class="tryit-intent"><span class="tryit-intent-label">Intent:</span> <span class="tryit-intent-chip">${esc(haResult.intent)}</span></div>` : ''}
            ${row(pl ? 'Źródło:' : 'Source:', esc(sourceLabel) + (haResult.file ? ` <code>${esc(haResult.file)}</code>` : ''))}
            ${haResult.template ? row(pl ? 'Dopasowany szablon:' : 'Matched template:', `<code>${esc(haResult.template)}</code>`) : ''}
            ${haResult.slots?.length ? row(pl ? 'Sloty:' : 'Slots:', kv(haResult.slots)) : ''}
            ${haResult.targets?.length ? row(pl ? 'Encje docelowe:' : 'Target entities:', list(haResult.targets.map(esc))) : ''}
            ${haResult.unmatched?.length ? row(pl ? 'Niedopasowane sloty:' : 'Unmatched slots:', kv(haResult.unmatched)) : ''}
            ${echo}
            ${noExec}
          </div>`;
      } else {
        const message = {
          no_match: pl ? 'Brak dopasowania: żadne zdanie ani intent nie pasuje do tego tekstu.' : 'No match: no sentence or intent matches this text.',
          unsupported: pl ? 'Ta wersja Home Assistant nie obsługuje sprawdzania dopasowania bez wykonania komendy, więc test został odrzucony.' : 'This Home Assistant version does not support checking a match without running the command, so the test was refused.',
          invalid: pl ? 'Home Assistant zwrócił nieczytelny wynik dopasowania.' : 'Home Assistant returned an unreadable match result.',
          failed: pl ? 'Nie otrzymano prawidłowej odpowiedzi z HA.' : 'No valid response was received from HA.',
        }[haResult.outcome] || (pl ? 'Nie otrzymano prawidłowej odpowiedzi z HA.' : 'No valid response was received from HA.');
        haResultHtml = `
          <div class="tryit-result-card ${haResult.outcome === 'no_match' ? 'tryit-nomatch' : 'tryit-error'}">
            ${header}
            <div class="tryit-speech ${haResult.outcome === 'no_match' ? '' : 'tryit-speech-error'}">${message}</div>
            ${echo}
            ${noExec}
          </div>`;
        if (['invalid', 'failed'].includes(haResult.outcome)) haResultHtml += `<button type="button" class="btn btn-secondary" id="retry-test-ha-btn">${pl ? 'Sprawdź ponownie' : 'Check again'}</button>`;
      }
    }
    return `
      <div class="tab-panel ${this.currentTab === 'test' ? 'active' : ''}" data-tab-content="test">
        <div class="test-section">
          <h2>🧪 ${this._lang === 'pl' ? 'Test zdania' : 'Test Sentence'}</h2>
          <p class="section-desc">${this._lang === 'pl' ? 'Sprawdź, do którego intentu Home Assistant dopasuje zdanie, bez jego wykonywania.' : 'Check which intent Home Assistant matches a sentence to, without running it.'}</p>

          <!-- Try it: match-only Assist check (never executes) -->
          <div class="tryit-section">
            <div class="tryit-header">
              <span class="tryit-title">▶ ${this._lang === 'pl' ? 'Wypróbuj komendę głosową' : 'Try it — test a voice command'}</span>
              <span class="tryit-hint">${this._lang === 'pl' ? 'Pyta Assist w HA, który intent, sloty i szablon zdania pasują. Nic nie jest wykonywane: światła, zamki i automatyzacje pozostają bez zmian.' : 'Asks HA Assist which intent, slots and sentence template match. Nothing is executed: lights, locks and automations stay untouched.'}</span>
            </div>
            <div class="tryit-input-row">
              <input type="text" id="test-input" value="${_esc(this._testDraft || '')}" placeholder="${this._lang === 'pl' ? 'Wpisz komendę głosową, np. włącz światło w salonie...' : 'Enter voice command, e.g. turn on the living room light...'}" class="test-input tryit-input">
              <button class="btn btn-primary tryit-btn" id="test-ha-btn" ${this._testLoading ? 'disabled' : ''}>▶ ${this._lang === 'pl' ? 'Testuj' : 'Test'}</button>
            </div>
            <div class="quick-test-phrases" style="margin-top:8px;display:flex;flex-wrap:wrap;gap:4px;align-items:center;">
              <span style="font-size:12px;color:var(--bento-text-muted);margin-right:4px;">${this._lang === 'pl' ? 'Szybki test:' : 'Quick test:'}</span>
              <button class="btn btn-small quick-test-btn" data-phrase="${this._lang === 'pl' ? 'włącz światło w salonie' : 'turn on the living room light'}">${this._lang === 'pl' ? 'światło' : 'light on'}</button>
              <button class="btn btn-small quick-test-btn" data-phrase="${this._lang === 'pl' ? 'jaka jest temperatura na zewnątrz' : 'what is the outside temperature'}">${this._lang === 'pl' ? 'temperatura' : 'temperature'}</button>
              <button class="btn btn-small quick-test-btn" data-phrase="${this._lang === 'pl' ? 'zamknij rolety w sypialni' : 'close the bedroom blinds'}">${this._lang === 'pl' ? 'rolety' : 'blinds'}</button>
              <button class="btn btn-small quick-test-btn" data-phrase="${this._lang === 'pl' ? 'jaka jest pogoda' : 'what is the weather'}">${this._lang === 'pl' ? 'pogoda' : 'weather'}</button>
              <button class="btn btn-small quick-test-btn" data-phrase="${this._lang === 'pl' ? 'wyłącz wszystkie światła' : 'turn off all lights'}">${this._lang === 'pl' ? 'wszystkie wył' : 'all off'}</button>
            </div>
            ${haResultHtml}
          </div>

          <!-- Local pattern matcher (secondary, offline) -->
          <div style="margin-top:20px;padding-top:16px;border-top:1px solid var(--bento-border);">
            <div style="font-size:12px;font-weight:600;color:var(--bento-text-secondary);text-transform:uppercase;letter-spacing:0.06em;margin-bottom:8px;">
              ${this._lang === 'pl' ? 'Test lokalny (dopasowanie wzorców, offline)' : 'Local pattern match (offline)'}
            </div>
            <div class="test-input-row">
              <input type="text" id="test-local-input" placeholder="${this._lang === 'pl' ? 'Szukaj wzorca lokalnie...' : 'Match pattern locally...'}">
              <button class="btn btn-secondary" id="test-btn">🔍 ${this._lang === 'pl' ? 'Test lokalny' : 'Local test'}</button>
            </div>
          </div>
          <div id="test-results" class="test-results" style="margin-top:12px;"></div>
        </div>
      </div>
    `;
  }

  renderExport() {
    if (this._sentenceReadDenied) return `<div role="status">${_esc(this._sentenceReadDeniedMessage())}</div>`;
    return `
      <div class="tab-panel ${this.currentTab === 'export' ? 'active' : ''}" data-tab-content="export">
        <div class="export-section">
          <h2>${this._lang === 'pl' ? 'Import / Eksport' : 'Import / Export'}</h2>

          <div class="export-container">
            <h3>${this._lang === 'pl' ? 'Raport wyników' : 'Results report'}</h3>
            <p>${this._lang === 'pl' ? 'Ostatni import i test Assist z tej sesji. Bez treści zdań i konfiguracji; to nie jest kopia zapasowa zdań.' : 'The latest import and Assist test from this session. No sentence content or configuration; this is not a sentence backup.'}</p>
            <p id="sentence-report-state" role="status">${createUiV3({ language: this._lang }).statusHtml(this._sentenceReportState())}</p>
            <button type="button" class="btn btn-primary" id="download-sentence-report-btn" ${this._sentenceReportAvailable() ? '' : 'disabled'}>${this._lang === 'pl' ? 'Pobierz raport' : 'Download report'}</button>
          </div>

          <div class="export-container" data-sentence-private ${this._sentenceAccessPending ? 'hidden inert' : ''}>
            <h3>${this._lang === 'pl' ? 'Eksport do YAML' : 'Export as YAML'}</h3>
            <p>${this._lang === 'pl' ? 'Skopiuj ten YAML, żeby później zaimportować te same wpisy. Zawiera język, wszystkie frazy, intent, zmienne i odpowiedź każdego wpisu.' : 'Copy this YAML to import the same entries later. It contains the language, all phrases, intent, slots and response of every entry.'}</p>
            <textarea id="yaml-output" class="yaml-editor" readonly>${_esc(this.exportAsYaml())}</textarea>
            <button class="btn btn-primary" id="copy-yaml-btn">${this._lang === 'pl' ? 'Kopiuj do schowka' : 'Copy to Clipboard'}</button>
          </div>

          ${this._canManageSentences() ? `<div class="import-container">
            <h3>${this._lang === 'pl' ? 'Import z YAML' : 'Import from YAML'}</h3>
            <p>${this._lang === 'pl' ? 'Import tylko dodaje nowe wpisy. Wpisy, które są już zapisane, pomija. Jeśli zapisany wpis ma tę samą frazę, ale inne szczegóły, zostaje bez zmian, a wynik go wymieni.' : 'Import only adds new entries. Entries that are already saved are skipped. If a saved entry has the same phrase but other details, it stays as it is and the result names it.'}</p>
            <textarea id="yaml-input" class="yaml-editor" placeholder="${this._lang === 'pl' ? 'Wklej YAML tutaj...' : 'Paste YAML here...'}">${_esc(this._importDraft || '')}</textarea>
            <button class="btn btn-primary" id="import-yaml-btn" ${this._importBusy ? 'disabled' : ''}>${this._lang === 'pl' ? 'Importuj zdania' : 'Import Sentences'}</button>
            ${this._renderImportResult()}
          </div>` : `<div class="import-container" data-sm-admin-only>
            <h3>${this._lang === 'pl' ? 'Import z YAML' : 'Import from YAML'}</h3>
            ${this._sentenceAdminReason('sm-admin-reason-import')}
            ${this._sentenceAdminButton(this._lang === 'pl' ? 'Importuj zdania' : 'Import Sentences', 'sm-admin-reason-import', 'btn-primary')}
          </div>`}
        </div>
      </div>
    `;
  }

  groupBySentenceIntent() {
    const groups = Object.create(null);
    this.sentences.forEach(sentence => {
      if (!groups[sentence.intent]) {
        groups[sentence.intent] = [];
      }
      groups[sentence.intent].push(sentence);
    });

    return Object.entries(groups).map(([intent, sentences]) => ({
      intent,
      sentences,
    }));
  }

  attachEventListeners() {
    this.shadowRoot.getElementById('download-sentence-report-btn')?.addEventListener('click', event => this._openSentenceReport(event.currentTarget));
    this.shadowRoot.getElementById('retry-import-failed-btn')?.addEventListener('click', () => this.retryImportFailed());
    this.shadowRoot.getElementById('retry-test-ha-btn')?.addEventListener('click', () => this.retryTestSentenceHA());
    this.shadowRoot.getElementById('test-input')?.addEventListener('input', event => { this._testDraft = event.target.value; });
    this.shadowRoot.getElementById('btn-generate-action')?.addEventListener('click', () => this._generateActionYaml());
    this.shadowRoot.getElementById('btn-copy-action-yaml')?.addEventListener('click', () => this._copyActionYaml());
    for (const id of ['action-trigger', 'action-trigger-en', 'action-service', 'action-entity']) {
      this.shadowRoot.getElementById(id)?.addEventListener('input', () => this._clearActionYaml());
    }
    this.shadowRoot.querySelector('.support-dismiss')?.addEventListener('click', () => {
      try { localStorage.setItem('ha-sentence-manager-support-dismissed', '1'); } catch (_) {}
      this.render();
    });
    this.shadowRoot.querySelector('#tip-banner')?.addEventListener('toggle', event => {
      this._tipsOpen = event.currentTarget.open;
    });
    const retry = this.shadowRoot.querySelector('#retry-sentences-btn');
    if (retry && !retry.dataset.sentenceRetryBound) {
      retry.dataset.sentenceRetryBound = '1';
      retry.addEventListener('click', () => this._retrySentenceReads());
    }
    this.shadowRoot.querySelector('#search-input')?.addEventListener('input', () => this._filterSentenceList());
    // Tab switching
    this.shadowRoot.querySelectorAll('.tab-btn').forEach(btn => {
      if (btn.dataset.sentenceTabBound) return;
      btn.dataset.sentenceTabBound = '1';
      btn.addEventListener('focus', () => {
        const nav = btn.parentElement;
        const { left, right } = btn.getBoundingClientRect();
        const navLeft = nav.getBoundingClientRect().left + nav.clientLeft;
        const navRight = navLeft + nav.clientWidth;
        if (left < navLeft) nav.scrollLeft += left - navLeft;
        else if (right > navRight) nav.scrollLeft += right - navRight;
      });
      btn.addEventListener('click', () => {
        if (!_configuredSentenceTabs(this.config).includes(btn.dataset.tab)) return;
        this._roleHiddenTab = null;
        this.currentTab = btn.dataset.tab;
        history.replaceState(null, '', location.pathname + '#' + this._toolId + '/' + this.currentTab);
        // Update tab buttons active state without full re-render
        this.shadowRoot.querySelectorAll('.tab-btn').forEach(b => {
          const active = b.dataset.tab === this.currentTab;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        // Update only tab content
        const tc = this.shadowRoot.querySelector('.tab-content');
        if (tc) { this._keepEditorDraft(); tc.innerHTML = this._renderTabContent(); this._lastHtml = null; this._restoreEditorDraft(); }
        this.attachEventListeners();
        _bindResponsiveTabs(this);
        // Auto-detect intents on first visit to HA Sentences tab
        if (this.currentTab === 'ha-sentences' && !this._autoDetectRan && !this._haSentences && !this._haSentencesLoading && this._hass) {
          this._autoDetectRan = true;
          this._autoDetectIntents();
        }
      });
    });

    // Editor - sentence selector
    this.shadowRoot.querySelector('#sentence-selector')?.addEventListener('change', (e) => {
      const idx = e.target.value;
      if (idx !== '') this.editSentence(parseInt(idx));
    });
    this.shadowRoot.querySelector('#new-sentence-btn')?.addEventListener('click', () => {
      this.editingIndex = null;
      this.clearForm();
      this.render();
    });
    // Editor
    this.shadowRoot.querySelector('#add-slot-btn')?.addEventListener('click', () => this.addSlotToForm());
    this.shadowRoot.querySelector('#save-btn')?.addEventListener('click', () => this.saveSentence());
    this.shadowRoot.querySelector('#clear-btn')?.addEventListener('click', () => this.clearForm());

    // Template buttons
    this.shadowRoot.querySelectorAll('.btn-template').forEach(btn => {
      btn.addEventListener('click', e => {
        this.applyTemplate(e.target.dataset.template);
      });
    });

    // List actions
    this.shadowRoot.querySelectorAll('[data-edit]').forEach(btn => {
      btn.addEventListener('click', e => this.editSentence(parseInt(e.target.dataset.edit)));
    });
    this.shadowRoot.querySelectorAll('[data-delete]').forEach(btn => {
      btn.addEventListener('click', e => this.deleteSentence(parseInt(e.target.dataset.delete)));
    });

    // Test - match-only Assist check (never executes)
    this.shadowRoot.querySelector('#test-ha-btn')?.addEventListener('click', () => {
      const input = this.shadowRoot.querySelector('#test-input')?.value;
      if (input && input.trim()) this._testSentenceHA(input);
    });
    // Test - Local matching
    this.shadowRoot.querySelector('#test-btn')?.addEventListener('click', () => {
      const localInput = this.shadowRoot.querySelector('#test-local-input');
      const input = (localInput ? localInput.value : this.shadowRoot.querySelector('#test-input')?.value) || '';
      const results = this.testSentenceMatching(input);
      this.displayTestResults(results, input);
    });
    // Quick test phrases
    this.shadowRoot.querySelectorAll('.quick-test-btn').forEach(btn => {
      btn.addEventListener('click', (e) => {
        const phrase = e.target.dataset.phrase;
        const input = this.shadowRoot.querySelector('#test-input');
        if (input) input.value = phrase;
        this._testSentenceHA(phrase);
      });
    });
    // HA Sentences tab buttons
    this.shadowRoot.querySelector('#import-ha-btn')?.addEventListener('click', () => this._importHaSentencesToEditor());
    this.shadowRoot.querySelector('#reload-ha-btn')?.addEventListener('click', () => { this._haImportText = ''; this._loadHaSentences(); });
    this.shadowRoot.querySelector('#detect-ha-btn')?.addEventListener('click', () => this._autoDetectIntents());
    this.shadowRoot.querySelector('#parse-ha-yaml-btn')?.addEventListener('click', () => {
      const yaml = this.shadowRoot.querySelector('#ha-yaml-paste')?.value;
      const fileSelect = this.shadowRoot.querySelector('#ha-file-select')?.value;
      const newFileName = this.shadowRoot.querySelector('#ha-new-file-name')?.value?.trim();
      const sourceFile = newFileName || fileSelect || '';
      if (yaml && yaml.trim()) {
        let parsed;
        try { parsed = this._parseCustomSentencesYaml(yaml); }
        catch (error) {
          // Keep the pasted text on screen so that the line can be corrected.
          this.showNotification(this._yamlErrorText(error), 'error');
          return;
        }
        this._haSentences = parsed;
        this._haImportText = '';
        this._haSentences._sourceFile = sourceFile;
        if (Object.keys(this._haSentences.intents).length > 0) {
          this.showNotification(this._lang === 'pl' ? 'Odczytano YAML.' : 'YAML read.', 'success');
        } else {
          this.showNotification(this._lang === 'pl' ? 'Nie znaleziono intentów w YAML' : 'No intents found in YAML', 'error');
        }
        this.render();
      }
    });
    // Collapsible intent sections
    this.shadowRoot.querySelectorAll('[data-toggle-intent]').forEach(header => {
      header.addEventListener('click', () => {
        const intentName = header.dataset.toggleIntent;
        const body = [...this.shadowRoot.querySelectorAll('[data-intent-body]')]
          .find(element => element.dataset.intentBody === intentName);
        const arrow = header.querySelector('.toggle-arrow');
        if (body) {
          const isHidden = body.style.display === 'none';
          body.style.display = isHidden ? '' : 'none';
          // Remember the choice so a background refresh keeps the section state.
          if (isHidden) this._collapsedIntents.delete(intentName);
          else this._collapsedIntents.add(intentName);
          header.setAttribute('aria-expanded', String(isHidden));
          if (arrow) arrow.textContent = isHidden ? '\u25BC' : '\u25B6';
        }
      });
    });
    // File select / new file name toggle
    const fileSelect = this.shadowRoot.querySelector('#ha-file-select');
    const newFileInput = this.shadowRoot.querySelector('#ha-new-file-name');
    if (fileSelect && newFileInput) {
      fileSelect.addEventListener('change', () => {
        if (fileSelect.value) newFileInput.value = '';
      });
      newFileInput.addEventListener('input', () => {
        if (newFileInput.value) fileSelect.value = '';
      });
    }

    // Export/Import
    this.shadowRoot.querySelector('#copy-yaml-btn')?.addEventListener('click', () => this._copyExportYaml());

    this.shadowRoot.querySelector('#import-yaml-btn')?.addEventListener('click', () => {
      const yaml = this.shadowRoot.querySelector('#yaml-input').value;
      if (yaml.trim()) {
        this.importFromYaml(yaml);
      } else {
        this.showNotification(this._lang === 'pl' ? 'Najpierw wklej YAML' : 'Paste YAML first', 'error');
      }
    });
  }

  displayTestResults(results, input) {
    const container = this.shadowRoot.querySelector('#test-results');
    if (results.length === 0) {
      const div = document.createElement('div');
      div.className = 'test-no-match';
      div.textContent = `No matches found for: "${input}"`;
      container.innerHTML = '';
      container.appendChild(div);
      return;
    }

    container.innerHTML = `
      <div class="test-match-results">
        <h3>${results.length} match(es) found:</h3>
        ${results.map(r => `
          <div class="test-match-item">
            <div class="match-intent">${_esc(r.intent)}</div>
            <div class="match-trigger">Pattern: ${this.highlightSlots(r.sentence)}</div>
            ${Object.keys(r.slots).length > 0 ? `
              <div class="match-slots">
                Extracted: ${Object.entries(r.slots).map(([k, v]) => `<span class="slot-badge" title="${_esc(k)}=${_esc(v)}">${_esc(k)}=${_esc(v)}</span>`).join(' ')}
              </div>
            ` : ''}
            ${r.response ? `<div class="match-response">Response: ${_esc(r.response)}</div>` : ''}
          </div>
        `).join('')}
      </div>
    `;
  }

  getStyles() {
    return `
      <style>${HA_SENTENCE_MANAGER_BENTO_CSS}${createUiV3({ language: this._lang }).css}
/* === HA Tools split — premium banners (donate / intro / prereq) === */

/* Donation footer — diamond top */
.donate-section {  margin: 24px 0 4px; padding: 20px 24px; position: relative; overflow: hidden;  background: linear-gradient(135deg, rgba(99,102,241,0.06), rgba(236,72,153,0.06));  border: 1px solid rgba(99,102,241,0.18); border-radius: var(--bento-radius-md, 18px);  display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 18px;  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;}
.donate-section:not([data-source="own-card"])::before {  content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;  background: linear-gradient(90deg, #6366f1, #8b5cf6, #ec4899);}
.donate-section .donate-text { flex: 1; min-width: 240px; }
.donate-section h3 {  margin: 0 0 6px; font-size: 16px; font-weight: 700; letter-spacing: -0.02em;  background: linear-gradient(135deg, #6366f1, #ec4899);  -webkit-background-clip: text; background-clip: text; color: transparent;}
.donate-section p { margin: 0; font-size: 13px; line-height: 1.55; color: var(--bento-text-secondary, #57534e); letter-spacing: -0.005em; }
.donate-buttons { display: flex; gap: 10px; flex-wrap: wrap; }
.donate-btn {  display: inline-flex; align-items: center; gap: 6px; padding: 10px 18px;  border-radius: 12px; font-weight: 700; font-size: 13px; letter-spacing: -0.005em;  text-decoration: none; transition: transform 0.2s cubic-bezier(0.4,0,0.2,1), box-shadow 0.2s, filter 0.2s;  border: 1px solid transparent;}
.donate-btn:hover { transform: translateY(-2px); filter: brightness(1.05); }
.donate-btn.coffee {  background: linear-gradient(135deg, #FFDD00, #FFC700); color: #000;  box-shadow: 0 4px 14px -2px rgba(255, 221, 0, 0.4);}
.donate-btn.coffee:hover { box-shadow: 0 8px 24px -4px rgba(255, 221, 0, 0.55); }
.donate-btn.paypal {  background: linear-gradient(135deg, #0070ba, #005ea6); color: #fff;  box-shadow: 0 4px 14px -2px rgba(0, 112, 186, 0.45);}
.donate-btn.paypal:hover { box-shadow: 0 8px 24px -4px rgba(0, 112, 186, 0.6); }
:host(.bento-dark) .donate-section { background: linear-gradient(135deg, rgba(129,140,248,0.10), rgba(244,114,182,0.10)); border-color: rgba(129,140,248,0.25); }
:host(.bento-dark) .donate-section h3 { background: linear-gradient(135deg, #a5b4fc, #f9a8d4); -webkit-background-clip: text; background-clip: text; color: transparent; }
:host(.bento-dark) .donate-section p { color: #d6d3d1; }
@media (max-width: 600px) {  .donate-section { flex-direction: column; text-align: center; padding: 18px; }  .donate-buttons { justify-content: center; width: 100%; } }

/* Prereq banner — premium */
.prereq-banner {  display: flex; align-items: flex-start; gap: 14px; padding: 16px 20px;  border-radius: var(--bento-radius-sm, 12px); margin: 0 0 16px;  font-size: 13px; line-height: 1.55; border: 1px solid;  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; letter-spacing: -0.005em;  position: relative; overflow: hidden;}
.prereq-banner::before {  content: ''; position: absolute; left: 0; top: 0; bottom: 0; width: 3px;}
.prereq-banner.prereq-error { background: rgba(239,68,68,0.06); border-color: rgba(239,68,68,0.25); color: #991b1b; }
.prereq-banner.prereq-error::before { background: linear-gradient(180deg, #ef4444, #f87171); }
.prereq-banner.prereq-info  { background: rgba(99,102,241,0.06); border-color: rgba(99,102,241,0.25); color: #4338ca; }
.prereq-banner.prereq-info::before  { background: linear-gradient(180deg, #6366f1, #8b5cf6); }
.prereq-banner .prereq-icon { font-size: 22px; line-height: 1; padding-top: 2px; flex-shrink: 0; }
.prereq-banner .prereq-text { flex: 1; min-width: 0; }
.prereq-banner .prereq-text strong { font-weight: 700; letter-spacing: -0.01em; }
.prereq-banner code {  background: rgba(0,0,0,0.06); padding: 1px 7px; border-radius: 5px;  font-size: 12px; font-family: ui-monospace, SFMono-Regular, Menlo, "Cascadia Code", "Liberation Mono", monospace;  border: 1px solid rgba(0,0,0,0.08);}
.prereq-banner .prereq-cta {  display: inline-flex; align-items: center; padding: 8px 16px; border-radius: 10px;  background: linear-gradient(135deg, #6366f1, #8b5cf6); color: #fff !important;  text-decoration: none; font-weight: 700; font-size: 12.5px; flex-shrink: 0;  letter-spacing: -0.005em;  box-shadow: 0 4px 14px -2px rgba(99,102,241,0.45);  transition: all 0.2s cubic-bezier(0.4,0,0.2,1);}
.prereq-banner .prereq-cta:hover { transform: translateY(-1px); box-shadow: 0 8px 24px -4px rgba(99,102,241,0.6); }
:host(.bento-dark) .prereq-banner.prereq-error { background: rgba(248,113,113,0.10); border-color: rgba(248,113,113,0.30); color: #fca5a5; }
:host(.bento-dark) .prereq-banner.prereq-info { background: rgba(129,140,248,0.10); border-color: rgba(129,140,248,0.30); color: #c7d2fe; }
:host(.bento-dark) .prereq-banner code { background: rgba(255,255,255,0.06); border-color: rgba(255,255,255,0.10); }
@media (max-width: 600px) {  .prereq-banner { flex-direction: column; align-items: stretch; padding-left: 20px; }  .prereq-banner .prereq-cta { align-self: flex-start; } }

/* First-run intro banner — premium */
.intro-banner {  position: relative; padding: 18px 52px 18px 22px; margin: 0 0 18px;  background: linear-gradient(135deg, rgba(99,102,241,0.08), rgba(236,72,153,0.06));  border: 1px solid rgba(99,102,241,0.20);  border-radius: var(--bento-radius-sm, 12px);  font-size: 13px; line-height: 1.55; overflow: hidden;  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; letter-spacing: -0.005em;  animation: bentoSlideIn 0.4s cubic-bezier(0.4, 0, 0.2, 1);}
.intro-banner::before {  content: ''; position: absolute; top: 0; left: 0; right: 0; height: 3px;  background: linear-gradient(90deg, #6366f1, #8b5cf6, #ec4899);}
.intro-banner .intro-headline {  font-weight: 700; font-size: 14.5px; margin-bottom: 10px; letter-spacing: -0.02em;  background: linear-gradient(135deg, #6366f1, #ec4899);  -webkit-background-clip: text; background-clip: text; color: transparent;  display: flex; align-items: center; gap: 8px;}
.intro-banner .intro-steps {  margin: 8px 0 0; padding: 0; list-style: none; counter-reset: introstep;}
.intro-banner .intro-steps li {  margin-bottom: 8px; line-height: 1.55; color: var(--bento-text, #0c0a09);  padding-left: 32px; position: relative; counter-increment: introstep;  font-size: 12.5px;}
.intro-banner .intro-steps li::before {  content: counter(introstep); position: absolute; left: 0; top: -1px;  width: 22px; height: 22px; border-radius: 50%;  background: var(--bento-card, #fff); border: 1px solid rgba(99,102,241,0.25);  display: flex; align-items: center; justify-content: center;  font-size: 11px; font-weight: 800; color: #6366f1;  font-family: ui-monospace, SFMono-Regular, Menlo, "Cascadia Code", "Liberation Mono", monospace;  font-feature-settings: 'tnum' 1;}
.intro-banner .intro-dismiss {  position: absolute; top: 12px; right: 14px;  background: var(--bento-card, transparent); border: 1px solid var(--bento-border, transparent);  cursor: pointer; font-size: 14px; line-height: 1;  color: var(--bento-text-secondary, #64748B);  padding: 4px 8px; border-radius: 999px;  transition: all 0.15s ease;}
.intro-banner .intro-dismiss:hover {  background: var(--bento-bg-2, #e7e5e4); color: var(--bento-text, #0c0a09);  transform: rotate(90deg);}
:host(.bento-dark) .intro-banner { background: linear-gradient(135deg, rgba(129,140,248,0.14), rgba(244,114,182,0.10)); border-color: rgba(129,140,248,0.30); }
:host(.bento-dark) .intro-banner .intro-headline { background: linear-gradient(135deg, #a5b4fc, #f9a8d4); -webkit-background-clip: text; background-clip: text; color: transparent; }
:host(.bento-dark) .intro-banner .intro-steps li { color: #fafaf9; }
:host(.bento-dark) .intro-banner .intro-steps li::before { background: #16161f; border-color: rgba(129,140,248,0.35); color: #a5b4fc; }
:host(.bento-dark) .intro-banner .intro-dismiss { background: #16161f; border-color: #27272f; color: #d6d3d1; }
:host(.bento-dark) .intro-banner .intro-dismiss:hover { background: #27272f; color: #fafaf9; }


/* ===== BENTO LIGHT MODE DESIGN SYSTEM ===== */

:host {
  --bento-primary: #3B82F6;
  --bento-primary-hover: #2563EB;
  --bento-primary-light: rgba(59, 130, 246, 0.08);
  --bento-success: #10B981;
  --bento-success-light: rgba(16, 185, 129, 0.08);
  --bento-error: #EF4444;
  --bento-error-light: rgba(239, 68, 68, 0.08);
  --bento-warning: #F59E0B;
  --bento-warning-light: rgba(245, 158, 11, 0.08);
  --bento-bg: var(--primary-background-color, #F8FAFC);
  --bento-card: var(--card-background-color, #FFFFFF);
  --bento-border: var(--divider-color, #E2E8F0);
  --bento-text: var(--primary-text-color, #1E293B);
  --bento-text-secondary: var(--secondary-text-color, #64748B);
  --bento-text-muted: var(--disabled-text-color, #94A3B8);
  --bento-radius-xs: 6px;
  --bento-radius-sm: 10px;
  --bento-radius-md: 16px;
  --bento-shadow-sm: 0 1px 3px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.06);
  --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.05), 0 2px 4px rgba(0,0,0,0.04);
  --bento-shadow-lg: 0 8px 25px rgba(0,0,0,0.06), 0 4px 10px rgba(0,0,0,0.04);
  --bento-transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
}

/* Card */
.card, .ha-card, ha-card, .main-card, .exporter-card, .security-card, .reports-card, .storage-card, .chore-card, .cry-card, .backup-card, .network-card, .sentence-card, .energy-card, .panel-card {
  background: var(--bento-card) !important;
  border: 1px solid var(--bento-border) !important;
  border-radius: var(--bento-radius-md) !important;
  box-shadow: var(--bento-shadow-sm) !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif !important;
  color: var(--bento-text) !important;
  overflow: hidden;
  position: relative;
  padding: 20px;
}

/* Headers */
.card-header, .header, .card-title, h1, h2, h3 {
  color: var(--bento-text) !important;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif !important;
}
.card-header, .header {
  border-bottom: 1px solid var(--bento-border) !important;
  padding-bottom: 12px !important;
  margin-bottom: 16px !important;
}

/* Tabs */
.tabs, .tab-bar, .tab-nav, .tab-header {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  border-bottom: 2px solid var(--bento-border);
  padding: 0 4px;
  margin-bottom: 20px;
}
.tab, .tab-btn, .tab-btn {
  padding: 10px 18px;
  border: none;
  background: transparent;
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  color: var(--bento-text-secondary);
  border-bottom: 2px solid transparent;
  margin-bottom: -2px;
  transition: var(--bento-transition);
  white-space: nowrap;
  border-radius: 0;
}
.tab:hover, .tab-btn:hover, .tab-btn:hover {
  color: var(--bento-primary);
  background: var(--bento-primary-light);
}
.tab.active, .tab-btn.active, .tab-btn.active {
  color: var(--bento-primary);
  border-bottom-color: var(--bento-primary);
  background: rgba(59, 130, 246, 0.04);
  font-weight: 600;
}

/* Tab content */
.tab-content { display: none; }
.tab-content.active { display: block; animation: bentoFadeIn 0.3s ease-out; }
@keyframes bentoFadeIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: translateY(0); } }

/* Buttons */
button, .btn, .action-btn {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  font-size: 13px;
  font-weight: 500;
  border-radius: var(--bento-radius-xs);
  transition: var(--bento-transition);
  cursor: pointer;
}
button.active, .btn.active, .btn-primary, .action-btn.active {
  background: var(--bento-primary) !important;
  color: white !important;
  border-color: var(--bento-primary) !important;
  box-shadow: 0 2px 8px rgba(59, 130, 246, 0.25);
}

/* Status badges */
.badge, .status-badge, .tag, .chip {
  padding: 4px 10px;
  border-radius: 20px;
  font-size: 11px;
  font-weight: 600;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  text-transform: uppercase;
  letter-spacing: 0.5px;
}
.badge-success, .status-ok, .status-good { background: var(--bento-success-light); color: var(--bento-success); }
.badge-error, .status-error, .status-critical { background: var(--bento-error-light); color: var(--bento-error); }
.badge-warning, .status-warning { background: var(--bento-warning-light); color: var(--bento-warning); }
.badge-info, .status-info { background: var(--bento-primary-light); color: var(--bento-primary); }

/* Tables */
table { width: 100%; border-collapse: separate; border-spacing: 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
th { background: var(--bento-bg); color: var(--bento-text-secondary); font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.5px; padding: 10px 14px; text-align: left; border-bottom: 2px solid var(--bento-border); }
td { padding: 12px 14px; border-bottom: 1px solid var(--bento-border); color: var(--bento-text); font-size: 13px; }
tr:hover td { background: var(--bento-primary-light); }
tr:last-child td { border-bottom: none; }

/* Inputs & selects */
input, select, textarea {
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  font-size: 13px;
  padding: 8px 12px;
  border: 1.5px solid var(--bento-border);
  border-radius: var(--bento-radius-xs);
  background: var(--bento-card);
  color: var(--bento-text);
  transition: var(--bento-transition);
  outline: none;
}
input:focus, select:focus, textarea:focus {
  border-color: var(--bento-primary);
  box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1);
}

/* Stat cards */
.stat-card, .stat, .metric-card, .stat-box, .overview-stat, .kpi-card {
  background: var(--bento-card);
  border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-sm);
  padding: 16px;
  transition: var(--bento-transition);
}
.stat-card:hover, .stat:hover, .metric-card:hover { box-shadow: var(--bento-shadow-md); transform: translateY(-1px); }
.stat-value, .metric-value, .stat-number { font-size: 28px; font-weight: 700; color: var(--bento-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
.stat-label, .metric-label, .stat-title { font-size: 12px; font-weight: 500; color: var(--bento-text-secondary); text-transform: uppercase; letter-spacing: 0.5px; }

/* Canvas override (prevent Bento CSS from distorting charts) */
canvas {
  max-width: 100% !important;
  height: auto !important;
  width: auto !important;
  border: none !important;
}

/* Pagination */
.pagination, .pag {
  display: flex;
  justify-content: center;
  align-items: center;
  gap: 8px;
  margin-top: 20px;
  padding: 16px 0;
  border-top: 1px solid var(--bento-border);
}
.pagination-btn, .pag-btn {
  padding: 8px 14px;
  border: 1.5px solid var(--bento-border);
  background: var(--bento-card);
  color: var(--bento-text);
  border-radius: var(--bento-radius-xs);
  cursor: pointer;
  font-size: 13px;
  font-weight: 500;
  font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  transition: var(--bento-transition);
}
.pagination-btn:hover:not(:disabled), .pag-btn:hover:not(:disabled) { background: var(--bento-primary); color: white; border-color: var(--bento-primary); }
.pagination-btn:disabled, .pag-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.pagination-info, .pag-info { font-size: 13px; color: var(--bento-text-secondary); font-weight: 500; padding: 0 8px; }
.page-size-select { padding: 6px 10px; border: 1.5px solid var(--bento-border); border-radius: var(--bento-radius-xs); font-size: 12px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }

/* Empty state */
.empty-state, .no-data, .no-results {
  text-align: center;
  padding: 48px 24px;
  color: var(--bento-text-secondary);
  font-size: 14px;
}

/* Scrollbar */
::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--bento-border); border-radius: 3px; }
::-webkit-scrollbar-thumb:hover { background: var(--bento-text-muted); }

/* ===== HA Sentences Tab ===== */
.ha-sentences-section { padding: 16px; }
.section-desc { font-size: 13px; color: var(--bento-text-secondary); margin-bottom: 16px; }
.stats-row { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(100%, 128px), 1fr)); gap: 12px; margin-bottom: 20px; }
/* Stat labels are single words: give each column room so they never break mid-word. */
.stats-row .stat-card { min-width: 0; }
.stats-row .stat-label { letter-spacing: 0.02em; overflow-wrap: break-word; word-break: normal; hyphens: manual; }
@container ha-tools-card (width < 360px) {
  .stats-row { gap: 8px; }
  .stats-row .stat-card { padding: 12px !important; }
}
.ha-sentences-detail { margin-top: 16px; }
.intent-group { background: var(--bento-bg); border: 1px solid var(--bento-border); border-radius: var(--bento-radius-sm); padding: 12px; margin-bottom: 10px; }
.intent-header { display: flex; align-items: center; justify-content: space-between; margin-bottom: 8px; }
.intent-name { font-weight: 600; font-size: 14px; color: var(--bento-primary); }
.intent-sentences { display: flex; flex-direction: column; gap: 4px; }
.ha-sentence-item { padding: 4px 8px; background: var(--bento-card); border-radius: var(--bento-radius-xs); border: 1px solid var(--bento-border); }
.ha-sentence-item code { font-size: 12px; color: var(--bento-text); overflow-wrap: break-word; word-break: normal; }
.slot-values { display: flex; flex-wrap: wrap; gap: 6px; padding: 4px 0; }
.slot-badge { padding: 3px 8px; background: var(--bento-primary-light); color: var(--bento-primary); border-radius: 12px; font-size: 11px; font-weight: 500; }
.info-card { background: var(--bento-primary-light); border: 1px solid rgba(59, 130, 246, 0.2); border-radius: var(--bento-radius-sm); padding: 16px; }
.info-card h3 { margin-top: 0; }
.file-path-info { margin-top: 8px; padding: 8px; background: var(--bento-card); border-radius: var(--bento-radius-xs); font-size: 13px; }
.hint { font-size: 12px; color: var(--bento-text-muted); }
.test-input-row { display: flex; gap: 8px; align-items: center; flex-wrap: wrap; }
.test-input-row input { flex: 1 1 180px; min-width: 0; box-sizing: border-box; }
.ha-test-result { padding: 12px; border-radius: var(--bento-radius-sm); margin-top: 12px; }
.ha-test-result.test-match { background: var(--bento-success-light); border: 1px solid rgba(16, 185, 129, 0.3); }
.ha-test-result.test-no-match { background: var(--bento-warning-light); border: 1px solid rgba(245, 158, 11, 0.3); }
.ha-test-result.test-error { background: var(--bento-error-light); border: 1px solid rgba(239, 68, 68, 0.3); }
.result-header { display: flex; align-items: center; gap: 8px; margin-bottom: 8px; }
.result-type { font-size: 12px; color: var(--bento-text-muted); }
.result-input, .result-response { font-size: 13px; margin: 4px 0; }
.loading-spinner { display: flex; align-items: center; gap: 8px; padding: 20px; color: var(--bento-text-secondary); }
.spinner { width: 20px; height: 20px; border: 2px solid var(--bento-border); border-top-color: var(--bento-primary); border-radius: 50%; animation: spin 0.8s linear infinite; }
@keyframes spin { to { transform: rotate(360deg); } }
.quick-test-btn { padding: 3px 8px !important; font-size: 11px !important; background: var(--bento-bg) !important; border: 1px solid var(--bento-border) !important; color: var(--bento-text-secondary) !important; }
.quick-test-btn:hover { background: var(--bento-primary-light) !important; color: var(--bento-primary) !important; }
/* ── Try it — intent tester ─────────────────────────── */
.tryit-section {
  background: var(--bento-bg-2, var(--bento-bg));
  border: 1.5px solid var(--bento-border);
  border-radius: var(--bento-radius-sm);
  padding: 16px;
  margin-bottom: 4px;
}
.tryit-header { margin-bottom: 12px; }
.tryit-title { display: block; font-size: 14px; font-weight: 700; color: var(--bento-text); letter-spacing: -0.01em; margin-bottom: 4px; }
.tryit-hint { display: block; font-size: 12px; color: var(--bento-text-muted); line-height: 1.4; }
.tryit-input-row { display: flex; gap: 8px; align-items: stretch; flex-wrap: wrap; }
.tryit-input { flex: 1 1 180px; }
.tryit-btn { width: auto; white-space: nowrap; flex-shrink: 0; }
.tryit-result-card {
  margin-top: 12px;
  padding: 14px 16px;
  border-radius: var(--bento-radius-sm);
  border: 1px solid var(--bento-border);
  font-size: 13px;
  animation: bentoSlideIn 0.25s ease;
}
.tryit-result-card.tryit-loading { background: var(--bento-primary-light); color: var(--bento-text-secondary); }
.tryit-result-card.tryit-match { background: var(--bento-success-light); border-color: var(--bento-success-border); }
.tryit-result-card.tryit-nomatch { background: var(--bento-warning-light); border-color: var(--bento-warning-border); }
.tryit-result-card.tryit-error { background: var(--bento-error-light); border-color: var(--bento-error-border); }
.tryit-result-header { display: flex; align-items: center; gap: 8px; margin-bottom: 10px; }
.tryit-response-type { font-size: 11px; color: var(--bento-text-muted); font-family: ui-monospace, SFMono-Regular, Menlo, monospace; }
.tryit-speech { margin-bottom: 8px; line-height: 1.5; }
.tryit-speech-label { font-weight: 600; color: var(--bento-text-secondary); margin-right: 6px; }
.tryit-speech-text { color: var(--bento-text); font-size: 14px; font-weight: 500; }
.tryit-speech-error { color: var(--bento-error); font-weight: 500; }
.tryit-intent { margin-bottom: 8px; display: flex; align-items: center; gap: 6px; }
.tryit-intent-label { font-size: 12px; font-weight: 600; color: var(--bento-text-secondary); }
.tryit-intent-chip {
  display: inline-flex; align-items: center; padding: 3px 10px;
  background: var(--bento-primary-light); color: var(--bento-primary);
  border: 1px solid var(--bento-border); border-radius: var(--bento-radius-pill);
  font-size: 12px; font-weight: 700; font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
  letter-spacing: 0.01em;
}
.tryit-input-echo { font-size: 12px; color: var(--bento-text-muted); }
.tryit-input-label { font-weight: 600; }
.tryit-input-echo code { font-size: 11.5px; }
.tryit-summary { margin: 0 0 8px; line-height: 1.5; color: var(--bento-text); overflow-wrap: anywhere; }
.tryit-detail { margin-bottom: 6px; font-size: 13px; line-height: 1.5; overflow-wrap: anywhere; }
.tryit-detail code { font-size: 12px; }
.tryit-list { margin: 2px 0 0; padding-left: 18px; }
.tryit-no-exec { margin-top: 10px; padding-top: 8px; border-top: 1px solid var(--bento-border); font-size: 12px; font-weight: 600; color: var(--bento-text-secondary); }

/* ===== END BENTO LIGHT MODE ===== */

        :host {
          --primary-color: var(--bento-primary);
          --error-color: var(--bento-error);
          --success-color: var(--bento-success);
          --background-color: var(--bento-card);
          --text-color: var(--bento-text);
          --secondary-text: var(--bento-text-secondary);
          --border-color: var(--bento-border);
        }

        .card {
          background: var(--background-color);
          color: var(--text-color);
          border-radius: 4px;
          box-shadow: 0 2px 4px rgba(0,0,0,0.1);
          overflow: hidden;
          position: relative;
        }

        .card-header {
          padding: 16px;
          border-bottom: 1px solid var(--border-color);
        }

        .card-title {
          margin: 0;
          font-size: 20px;
          font-weight: 500;
        }

        .tabs {
          display: flex;
          border-bottom: 1px solid var(--border-color);
          background: var(--ha-card-background);
          overflow-x: auto;
          -webkit-overflow-scrolling: touch;
        }

        .tab-btn {
          flex: 1;
          padding: 12px 16px;
          border: none;
          background: none;
          color: var(--secondary-text);
          cursor: pointer;
          font-size: 14px;
          border-bottom: 2px solid transparent;
          transition: all 0.3s ease;
        }

        .tab-btn:hover {
          color: var(--text-color);
        }

        .tab-btn.active {
          color: var(--primary-color);
          border-bottom-color: var(--primary-color);
        }

        .tab-content {
          position: relative;
          min-height: 400px;
        }

        .tab-panel {
          display: none;
          padding: 20px;
          animation: fadeIn 0.3s ease;
          overflow: hidden;
          max-width: 100%;
        }

        .tab-panel.active {
          display: block;
        }

        @keyframes fadeIn {
          from { opacity: 0; }
          to { opacity: 1; }
        }

        .form-group {
          margin-bottom: 16px;
        }

        label {
          display: block;
          margin-bottom: 8px;
          font-weight: 500;
          color: var(--text-color);
          font-size: 14px;
        }

        input[type="text"],
        textarea {
          width: 100%;
          padding: 10px;
          border: 1px solid var(--border-color);
          border-radius: 4px;
          background: var(--background-color);
          color: var(--text-color);
          font-family: monospace;
          font-size: 14px;
          box-sizing: border-box;
          transition: border-color 0.3s;
        }

        input[type="text"]:focus,
        textarea:focus {
          outline: none;
          border-color: var(--primary-color);
          box-shadow: 0 0 0 2px rgba(3,169,244,0.1);
        }

        .slot-highlight {
          background: rgba(3,169,244,0.15);
          color: var(--primary-color);
          padding: 2px 4px;
          border-radius: 2px;
          font-weight: 600;
          font-family: monospace;
        }

        .slots-container {
          margin: 12px 0;
          padding: 12px;
          background: rgba(0,0,0,0.02);
          border-radius: 4px;
          border-left: 3px solid var(--primary-color);
        }

        .slot-item {
          display: grid;
          grid-template-columns: 120px 1fr 80px;
          gap: 8px;
          margin-bottom: 8px;
          align-items: center;
        }

        .slot-item > * {
          min-width: 0;
        }

        .slot-item input {
          padding: 8px;
          overflow: hidden;
          text-overflow: ellipsis;
        }

        .remove-slot-btn {
          padding: 6px 12px;
          background: rgba(244,67,54,0.1);
          color: var(--error-color);
          border: 1px solid var(--error-color);
          border-radius: 3px;
          cursor: pointer;
          font-size: 12px;
          transition: all 0.2s;
        }

        .remove-slot-btn:hover {
          background: rgba(244,67,54,0.2);
        }

        .template-library {
          margin: 20px 0;
          padding: 12px;
          background: rgba(3,169,244,0.05);
          border-radius: 4px;
        }

        .template-library p {
          margin: 0 0 10px 0;
          font-weight: 500;
          color: var(--text-color);
        }

        .btn {
          padding: 8px 16px;
          border: 1px solid var(--border-color);
          border-radius: 4px;
          background: rgba(0,0,0,0.02);
          color: var(--text-color);
          cursor: pointer;
          font-size: 14px;
          transition: all 0.2s;
          font-weight: 500;
        }

        .btn:hover {
          background: rgba(0,0,0,0.06);
        }

        .btn-primary {
          background: var(--primary-color);
          color: white;
          border-color: var(--primary-color);
          margin-right: 8px;
        }

        .btn-primary:hover {
          background: var(--primary-color);
          opacity: 0.9;
        }

        .btn-secondary {
          background: rgba(0,0,0,0.03);
          color: var(--text-color);
          margin-right: 8px;
        }

        .btn-template {
          margin-right: 6px;
          margin-bottom: 6px;
          padding: 6px 12px;
          font-size: 12px;
          background: var(--primary-color);
          color: white;
          border-color: var(--primary-color);
        }

        .btn-template:hover {
          opacity: 0.9;
        }

        .btn-small {
          padding: 4px 12px;
          font-size: 12px;
          margin-right: 4px;
        }

        .btn-danger {
          color: var(--error-color);
          border-color: var(--error-color);
        }

        .btn-danger:hover {
          background: rgba(244,67,54,0.1);
        }

        .form-actions {
          margin-top: 20px;
          display: flex;
          gap: 8px;
        }

        .sentences-list {
          margin-top: 16px;
        }

        .empty-state {
          text-align: center;
          color: var(--secondary-text);
          padding: 40px 20px;
        }

        .sentence-group {
          margin-bottom: 24px;
        }

        .group-header {
          font-size: 14px;
          font-weight: 600;
          color: var(--primary-color);
          text-transform: uppercase;
          letter-spacing: 0.5px;
          margin: 16px 0 8px 0;
          padding-bottom: 8px;
          border-bottom: 2px solid var(--border-color);
        }

        .sentence-item {
          display: flex;
          flex-wrap: wrap;
          gap: 12px;
          justify-content: space-between;
          align-items: center;
          padding: 12px;
          margin-bottom: 8px;
          background: rgba(0,0,0,0.02);
          border-radius: 4px;
          border-left: 3px solid var(--primary-color);
          transition: background 0.2s;
        }

        .sentence-item:hover {
          background: rgba(0,0,0,0.05);
        }

        .sentence-content {
          flex: 1 1 220px;
          min-width: 0;
          overflow-wrap: break-word;
        }

        .sentence-trigger {
          font-family: monospace;
          font-weight: 500;
          margin-bottom: 4px;
        }

        .sentence-response {
          font-size: 12px;
          color: var(--secondary-text);
          font-style: italic;
        }

        .sentence-actions {
          display: flex;
          flex-wrap: wrap;
          gap: 4px;
          margin-left: 0;
        }

        .search-input {
          margin-bottom: 16px;
        }

        .test-section {
          padding: 20px;
        }

        .test-input {
          margin-bottom: 12px;
          width: 100%;
          min-width: 0;
          box-sizing: border-box;
        }

        .test-results {
          margin-top: 20px;
        }

        .test-no-match {
          padding: 16px;
          background: rgba(244,67,54,0.1);
          color: var(--error-color);
          border-radius: 4px;
          text-align: center;
        }

        .test-match-results h3 {
          margin-top: 0;
          color: var(--success-color);
        }

        .test-match-item {
          padding: 12px;
          margin-bottom: 12px;
          background: rgba(76,175,80,0.05);
          border-left: 3px solid var(--success-color);
          border-radius: 4px;
        }

        .match-intent {
          font-weight: 600;
          color: var(--primary-color);
          margin-bottom: 4px;
        }

        .match-trigger {
          font-family: monospace;
          font-size: 13px;
          margin-bottom: 8px;
        }

        .slot-badge {
          display: inline-block;
          background: var(--primary-color);
          color: white;
          padding: 2px 8px;
          border-radius: 3px;
          font-size: 11px;
          margin-right: 6px;
          font-family: monospace;
        }

        .match-slots {
          margin: 8px 0;
          font-size: 12px;
        }

        .match-response {
          font-size: 12px;
          color: var(--secondary-text);
          font-style: italic;
          margin-top: 8px;
        }

        .export-container,
        .import-container {
          margin-bottom: 24px;
        }

        .export-container h3,
        .import-container h3 {
          margin-top: 0;
          color: var(--text-color);
        }

        .yaml-editor {
          width: 100%;
          height: 300px;
          padding: 12px;
          background: rgba(0,0,0,0.02);
          border: 1px solid var(--border-color);
          border-radius: 4px;
          font-family: 'Monaco', 'Courier New', monospace;
          font-size: 12px;
          resize: vertical;
          margin-bottom: 12px;
          box-sizing: border-box;
        }

        .notification {
          position: fixed;
          top: 20px;
          right: 20px;
          padding: 12px 20px;
          border-radius: 4px;
          color: white;
          font-weight: 500;
          z-index: 1000;
          animation: slideIn 0.3s ease;
        }

        .notification-success {
          background: var(--success-color);
        }

        .notification-error {
          background: var(--error-color);
        }

        .notification-info {
          background: var(--primary-color);
        }

        @keyframes slideIn {
          from {
            transform: translateX(100%);
            opacity: 0;
          }
          to {
            transform: translateX(0);
            opacity: 1;
          }
        }
      
/* === Modern Bento Light Mode === */

:host {
  --bento-bg: var(--primary-background-color, #F8FAFC);
  --bento-card: var(--card-background-color, #FFFFFF);
  --bento-primary: #3B82F6;
  --bento-primary-hover: #2563EB;
  --bento-text: var(--primary-text-color, #1E293B);
  --bento-text-secondary: var(--secondary-text-color, #64748B);
  --bento-border: var(--divider-color, #E2E8F0);
  --bento-success: #10B981;
  --bento-warning: #F59E0B;
  --bento-error: #EF4444;
  --bento-radius-sm: 10px;
  --bento-radius-xs: 6px;
  --bento-shadow-sm: 0 1px 3px rgba(0,0,0,0.04), 0 1px 2px rgba(0,0,0,0.02);
  --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.06);
  --bento-transition: all 0.2s cubic-bezier(0.4, 0, 0.2, 1);
  display: block;
  color-scheme: light dark;
  container-type: inline-size;
}
* { box-sizing: border-box; }

.card, .card-container, .reports-card, .export-card {
  background: var(--bento-card); border-radius: var(--bento-radius-sm); box-shadow: var(--bento-shadow-sm);
  padding: 28px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif;
  color: var(--bento-text); border: 1px solid var(--bento-border); animation: fadeSlideIn 0.4s ease-out;
}
.card-header { font-size: 20px; font-weight: 700; margin-bottom: 20px; color: var(--bento-text); letter-spacing: -0.01em; display: flex; justify-content: space-between; align-items: center; }
.card-header h2 { font-size: 20px; font-weight: 700; color: var(--bento-text); margin: 0; letter-spacing: -0.01em; }
.card-title, .title, .header-title, .pan-title { font-size: 20px; font-weight: 700; color: var(--bento-text); letter-spacing: -0.01em; }
.header, .topbar { display: flex; justify-content: space-between; align-items: center; margin-bottom: 20px; }
.tabs { display: flex; flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; gap: 4px; border-bottom: 2px solid var(--bento-border); margin-bottom: 24px; padding-bottom: 0; }
.tab, .tab-btn, .tab-btn { padding: 8px 14px; border: none; background: transparent; color: var(--bento-text-secondary); cursor: pointer; font-size: 14px; font-weight: 500; border-bottom: 2px solid transparent; transition: var(--bento-transition); white-space: nowrap; margin-bottom: -2px; border-radius: 8px 8px 0 0; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
.tab.active, .tab-btn.active, .tab-btn.active { color: var(--bento-primary); border-bottom-color: var(--bento-primary); background: rgba(59, 130, 246, 0.04); }
.tab:hover, .tab-btn:hover, .tab-btn:hover { color: var(--bento-primary); background: rgba(59, 130, 246, 0.04); }
.tab-icon { margin-right: 6px; }
.tab-content { display: none; }
.tab-content.active { display: block; animation: fadeSlideIn 0.3s ease-out; }

button, .btn, .btn-s { padding: 9px 16px; border: 1.5px solid var(--bento-border); background: var(--bento-card); color: var(--bento-text); border-radius: var(--bento-radius-sm); cursor: pointer; font-size: 13px; font-weight: 500; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; transition: var(--bento-transition); }
button:hover, .btn:hover, .btn-s:hover { background: var(--bento-bg); border-color: var(--bento-primary); color: var(--bento-primary); }
button.active, .btn.active, .btn-act { background: var(--bento-primary); color: white; border-color: var(--bento-primary); box-shadow: 0 2px 8px rgba(59, 130, 246, 0.25); }
.btn-primary { padding: 9px 16px; background: var(--bento-primary); color: white; border: 1.5px solid var(--bento-primary); border-radius: var(--bento-radius-sm); cursor: pointer; font-size: 13px; font-weight: 600; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; transition: var(--bento-transition); box-shadow: 0 2px 8px rgba(59, 130, 246, 0.25); }
.btn-primary:hover { background: var(--bento-primary-hover); border-color: var(--bento-primary-hover); box-shadow: 0 4px 12px rgba(59, 130, 246, 0.35); transform: translateY(-1px); }
.btn-secondary { padding: 9px 16px; background: var(--bento-card); color: var(--bento-text); border: 1.5px solid var(--bento-border); border-radius: var(--bento-radius-sm); cursor: pointer; font-size: 13px; font-weight: 500; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; transition: var(--bento-transition); }
.btn-secondary:hover { border-color: var(--bento-primary); color: var(--bento-primary); background: rgba(59, 130, 246, 0.04); }
.btn-danger { padding: 9px 16px; background: var(--bento-card); color: var(--bento-error); border: 1.5px solid var(--bento-error); border-radius: var(--bento-radius-sm); cursor: pointer; font-size: 13px; font-weight: 500; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; transition: var(--bento-transition); }
.btn-danger:hover { background: var(--bento-error); color: white; }
.btn-small { padding: 5px 12px; font-size: 12px; border: 1px solid var(--bento-border); background: var(--bento-card); color: var(--bento-text-secondary); border-radius: var(--bento-radius-xs); cursor: pointer; font-weight: 500; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; transition: var(--bento-transition); }
.btn-small:hover { border-color: var(--bento-primary); color: var(--bento-primary); background: rgba(59, 130, 246, 0.04); }

input[type="text"], input[type="number"], input[type="date"], input[type="time"], input[type="email"], input[type="search"], select, textarea, .search-input, .sinput, .sinput-sm, .alert-search-box, .period-select { padding: 9px 14px; border: 1.5px solid var(--bento-border); border-radius: var(--bento-radius-sm); font-size: 13px; background: var(--bento-card); color: var(--bento-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; transition: var(--bento-transition); outline: none; }
input[type="text"]:focus, input[type="number"]:focus, input[type="date"]:focus, input[type="time"]:focus, select:focus, textarea:focus, .search-input:focus, .sinput:focus, .sinput-sm:focus, .alert-search-box:focus, .period-select:focus { border-color: var(--bento-primary); box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1); }
input::placeholder, .search-input::placeholder, .sinput::placeholder, .sinput-sm::placeholder { color: var(--bento-text-secondary); opacity: 0.7; }
.form-group { margin-bottom: 16px; }
.form-group.full { grid-column: 1 / -1; }
.form-row { display: flex; gap: 12px; margin-bottom: 16px; flex-wrap: wrap; }
label, .cg label, .clbl { display: block; font-size: 12px; font-weight: 600; color: var(--bento-text-secondary); margin-bottom: 6px; text-transform: uppercase; letter-spacing: 0.03em; }
.add-form { background: var(--bento-bg); border: 1px solid var(--bento-border); border-radius: var(--bento-radius-sm); padding: 20px; margin-bottom: 20px; }
textarea { min-height: 80px; resize: vertical; }

.stats, .stats-grid, .stats-container, .summary-grid, .network-stats, .metrics-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(140px, 1fr)); gap: 12px; margin-bottom: 20px; }
.stat, .stat-card, .summary-card, .network-stat, .metric-card, .kpi-card { background: var(--bento-bg); border-radius: var(--bento-radius-sm); padding: 16px; border: 1px solid var(--bento-border); transition: var(--bento-transition); text-align: center; }
.stat:hover, .stat-card:hover, .summary-card:hover, .network-stat:hover, .metric-card:hover { border-color: var(--bento-primary); box-shadow: var(--bento-shadow-md); transform: translateY(-1px); }
.stat-card.online { border-left: 3px solid var(--bento-success); }
.stat-card.offline { border-left: 3px solid var(--bento-error); }
.sv, .stat-value, .summary-value, .network-stat-value, .metric-value { font-size: 24px; font-weight: 700; color: var(--bento-primary); line-height: 1.2; }
.stat.ok .sv { color: var(--bento-success); }
.stat.err .sv { color: var(--bento-error); }
.sl, .stat-label, .summary-label, .network-stat-label, .metric-label { font-size: 12px; color: var(--bento-text-secondary); font-weight: 500; margin-top: 4px; text-transform: uppercase; letter-spacing: 0.03em; }
.stat-trend { font-size: 12px; font-weight: 600; margin-top: 4px; }
.stat-trend.positive, .trend-up { color: var(--bento-success); }
.stat-trend.negative, .trend-down { color: var(--bento-error); }

.device-table, .entity-table, .table, .alert-table, .data-table, .backup-table, .history-table, .log-table { width: 100%; border-collapse: separate; border-spacing: 0; margin-bottom: 16px; }
.device-table th, .entity-table th, .table th, .alert-table th, .data-table th, .backup-table th, table th { text-align: left; padding: 12px 16px; border-bottom: 2px solid var(--bento-border); font-weight: 600; color: var(--bento-text-secondary); background: var(--bento-bg); cursor: pointer; user-select: none; white-space: nowrap; font-size: 12px; text-transform: uppercase; letter-spacing: 0.04em; transition: var(--bento-transition); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
.device-table th:first-child, .entity-table th:first-child, .table th:first-child, table th:first-child { border-radius: var(--bento-radius-xs) 0 0 0; }
.device-table th:last-child, .entity-table th:last-child, .table th:last-child, table th:last-child { border-radius: 0 var(--bento-radius-xs) 0 0; }
.device-table th:hover, .entity-table th:hover, .table th:hover, table th:hover { background: rgba(59, 130, 246, 0.06); color: var(--bento-primary); }
.device-table th.sorted, .entity-table th.sorted, .table th.sorted, table th.sorted { background: rgba(59, 130, 246, 0.08); color: var(--bento-primary); }
.device-table td, .entity-table td, .table td, .alert-table td, .data-table td, .backup-table td, table td { padding: 12px 16px; border-bottom: 1px solid var(--bento-border); color: var(--bento-text); font-size: 13px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
.device-table tr:hover, .entity-table tr:hover, .table tbody tr:hover, .alert-table tr:hover, table tr:hover { background: rgba(59, 130, 246, 0.03); }
.table-container { overflow-x: auto; border-radius: var(--bento-radius-sm); border: 1px solid var(--bento-border); }
.sort-indicator { font-size: 10px; margin-left: 4px; color: var(--bento-primary); }

.status-badge, .severity-badge { display: inline-flex; align-items: center; padding: 3px 10px; border-radius: 20px; font-size: 11px; font-weight: 600; letter-spacing: 0.02em; text-transform: uppercase; }
.status-online, .status-home, .status-active, .status-ok, .status-healthy, .status-running, .status-complete, .status-completed, .status-success, .badge-success { background: rgba(16, 185, 129, 0.1); color: #059669; }
.status-offline, .status-error, .status-failed, .status-critical, .severity-critical, .badge-error, .badge-danger { background: rgba(239, 68, 68, 0.1); color: #DC2626; }
.status-away, .status-warning, .severity-warning, .badge-warning { background: rgba(245, 158, 11, 0.1); color: #B45309; }
.status-unavailable, .status-unknown, .status-idle, .status-inactive, .status-stopped, .badge-neutral { background: rgba(100, 116, 139, 0.1); color: var(--bento-text-secondary); }
.status-zone, .severity-info, .badge-info { background: rgba(59, 130, 246, 0.1); color: var(--bento-primary); }

.alert-item { padding: 14px 18px; border-left: 4px solid var(--bento-border); border-radius: 0 var(--bento-radius-sm) var(--bento-radius-sm) 0; margin-bottom: 10px; background: var(--bento-bg); display: flex; justify-content: space-between; align-items: center; transition: var(--bento-transition); }
.alert-item:hover { box-shadow: var(--bento-shadow-sm); }
.alert-critical { border-color: var(--bento-error); background: rgba(239, 68, 68, 0.04); }
.alert-warning { border-color: var(--bento-warning); background: rgba(245, 158, 11, 0.04); }
.alert-info { border-color: var(--bento-primary); background: rgba(59, 130, 246, 0.04); }
.alert-text { flex: 1; }
.alert-type { font-weight: 600; font-size: 13px; margin-bottom: 4px; color: var(--bento-text); }
.alert-time { font-size: 12px; color: var(--bento-text-secondary); }
.alert-actions { display: flex; gap: 8px; }
.alert-dismiss { padding: 6px 12px; font-size: 12px; background: var(--bento-card); color: var(--bento-text-secondary); border: 1px solid var(--bento-border); border-radius: var(--bento-radius-xs); cursor: pointer; font-weight: 500; transition: var(--bento-transition); }
.alert-dismiss:hover { background: var(--bento-error); color: white; border-color: var(--bento-error); }

.section { margin-bottom: 24px; }
.editor-section, .list-section, .export-section {
  background: var(--bento-card); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-sm); padding: 20px; margin-bottom: 16px;
}
.editor-section h2, .list-section h2, .export-section h2 {
  font-size: 16px; font-weight: 600; color: var(--bento-text); margin: 0 0 16px 0;
}
.preview-slots {
  display: flex; flex-wrap: wrap; gap: 8px; padding: 12px;
  background: var(--bento-bg); border: 1px solid var(--bento-border);
  border-radius: var(--bento-radius-sm); margin-top: 8px; min-height: 36px;
}
.section h3, .section-title, .pan-head { font-size: 16px; font-weight: 600; color: var(--bento-text); margin-bottom: 12px; letter-spacing: -0.01em; }

.battery-grid, .grid, .items-grid, .card-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(200px, 1fr)); gap: 12px; }
.battery-card, .item-card, .chore-card, .entry-card, .backup-card { background: var(--bento-bg); border-radius: var(--bento-radius-sm); padding: 16px; border: 1px solid var(--bento-border); transition: var(--bento-transition); }
.battery-card:hover, .item-card:hover, .chore-card:hover, .entry-card:hover, .backup-card:hover { box-shadow: var(--bento-shadow-md); border-color: var(--bento-primary); transform: translateY(-1px); }
.chore-card.priority-high { border-left: 3px solid var(--bento-error); }
.chore-card.priority-medium { border-left: 3px solid var(--bento-warning); }
.chore-card.priority-low { border-left: 3px solid var(--bento-success); }
.chore-title, .entry-title, .item-title { font-weight: 600; font-size: 14px; color: var(--bento-text); margin-bottom: 6px; }
.chore-meta, .entry-meta, .item-meta { font-size: 12px; color: var(--bento-text-secondary); }
.chore-assignee { font-size: 12px; color: var(--bento-primary); font-weight: 500; }
.chore-actions, .item-actions, .entry-actions { display: flex; gap: 6px; margin-top: 10px; }

.battery-bar, .progress-bar, .bandwidth-bar-bg { width: 100%; height: 8px; background: var(--bento-border); border-radius: 4px; overflow: hidden; margin-top: 8px; }
.battery-fill, .progress-fill, .bandwidth-bar-fill { height: 100%; border-radius: 4px; transition: width 0.6s cubic-bezier(0.4, 0, 0.2, 1); background: var(--bento-success); }
.battery-fill.battery_critical { background: var(--bento-error) !important; }
.battery-fill.battery_warning { background: var(--bento-warning) !important; }
.battery-label, .bandwidth-label { font-size: 13px; color: var(--bento-text); font-weight: 500; display: flex; justify-content: space-between; align-items: center; }

.pagination, .pag { display: flex; justify-content: center; align-items: center; gap: 8px; margin-top: 20px; padding: 16px 0; border-top: 1px solid var(--bento-border); }
.pagination-btn, .pag-btn { padding: 8px 14px; border: 1.5px solid var(--bento-border); background: var(--bento-card); color: var(--bento-text); border-radius: var(--bento-radius-xs); cursor: pointer; font-size: 13px; font-weight: 500; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; transition: var(--bento-transition); }
.pagination-btn:hover:not(:disabled), .pag-btn:hover:not(:disabled) { background: var(--bento-primary); color: white; border-color: var(--bento-primary); }
.pagination-btn:disabled, .pag-btn:disabled { opacity: 0.4; cursor: not-allowed; }
.pagination-info, .pag-info { font-size: 13px; color: var(--bento-text-secondary); font-weight: 500; padding: 0 8px; }
.page-size-selector, .pag-size { padding: 6px 10px; border: 1.5px solid var(--bento-border); border-radius: var(--bento-radius-xs); background: var(--bento-card); color: var(--bento-text); font-size: 13px; cursor: pointer; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }

.col-main { font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; color: var(--bento-text); }
.topbar-r { display: flex; gap: 8px; align-items: center; }
.panels { display: flex; gap: 12px; }
.pan-left, .pan-center, .pan-right { background: var(--bento-card); border-radius: var(--bento-radius-sm); border: 1px solid var(--bento-border); overflow: hidden; }
.cbar { display: flex; gap: 8px; align-items: center; padding: 12px; background: var(--bento-bg); border-bottom: 1px solid var(--bento-border); }
.cg { display: flex; gap: 8px; align-items: center; }
.cg-r { margin-left: auto; }

.dd { position: relative; }
.dd-menu { position: absolute; top: 100%; left: 0; background: var(--bento-card); border: 1px solid var(--bento-border); border-radius: var(--bento-radius-sm); box-shadow: var(--bento-shadow-md); min-width: 180px; z-index: 100; display: none; overflow: hidden; }
.dd.open .dd-menu { display: block; }
.dd-i { padding: 10px 16px; cursor: pointer; font-size: 13px; color: var(--bento-text); transition: var(--bento-transition); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
.dd-i:hover { background: rgba(59, 130, 246, 0.06); color: var(--bento-primary); }
.dd-div { border-top: 1px solid var(--bento-border); margin: 4px 0; }

.auto-item, .tr-item, .list-item, .automation-item { padding: 12px 16px; cursor: pointer; border-bottom: 1px solid var(--bento-border); display: flex; align-items: center; gap: 10px; transition: var(--bento-transition); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
.auto-item:hover, .tr-item:hover, .list-item:hover, .automation-item:hover { background: rgba(59, 130, 246, 0.04); }
.auto-item.sel, .tr-item.sel, .list-item.selected, .automation-item.selected { background: rgba(59, 130, 246, 0.08); border-left: 3px solid var(--bento-primary); }
.auto-item.error-item, .automation-item.error-item { border-left: 3px solid var(--bento-error); }
.auto-name { font-weight: 500; font-size: 13px; color: var(--bento-text); }
.auto-meta { font-size: 12px; color: var(--bento-text-secondary); }
.auto-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--bento-text-secondary); }
.auto-dot.s-running { background: var(--bento-success); }
.auto-dot.s-stopped { background: var(--bento-text-secondary); }
.auto-dot.s-error { background: var(--bento-error); }
.auto-count { font-size: 11px; color: var(--bento-text-secondary); margin-left: auto; }

.tgroup { border: 1px solid var(--bento-border); border-radius: var(--bento-radius-xs); margin-bottom: 8px; overflow: hidden; }
.tgroup-h { padding: 10px 14px; background: var(--bento-bg); display: flex; align-items: center; gap: 8px; cursor: pointer; transition: var(--bento-transition); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
.tgroup-h:hover { background: rgba(59, 130, 246, 0.06); }
.tg-tog { transition: transform 0.2s; font-size: 12px; color: var(--bento-text-secondary); }
.tgroup.collapsed .tg-tog { transform: rotate(-90deg); }
.tgroup.collapsed .tgroup-items { display: none; }
.tg-name { font-weight: 600; font-size: 13px; color: var(--bento-text); }
.tg-cnt { font-size: 11px; color: var(--bento-text-secondary); margin-left: auto; background: var(--bento-border); padding: 2px 8px; border-radius: 10px; }

.device-detail, .detail-panel, .details { background: var(--bento-bg); border-radius: var(--bento-radius-sm); padding: 16px; border: 1px solid var(--bento-border); }
.detail-row { display: flex; justify-content: space-between; padding: 10px 0; border-bottom: 1px solid var(--bento-border); font-size: 13px; }
.detail-row:last-child { border-bottom: none; }
.detail-label { color: var(--bento-text-secondary); font-weight: 500; }
.detail-value { color: var(--bento-text); font-weight: 600; }

.board { display: flex; gap: 16px; overflow-x: auto; padding-bottom: 8px; }
.column { min-width: 260px; background: var(--bento-bg); border-radius: var(--bento-radius-sm); padding: 12px; border: 1px solid var(--bento-border); }
.column-header { font-weight: 600; font-size: 14px; color: var(--bento-text); margin-bottom: 12px; display: flex; justify-content: space-between; align-items: center; }
.column-count { background: var(--bento-border); color: var(--bento-text-secondary); font-size: 11px; font-weight: 600; padding: 2px 8px; border-radius: 10px; }

.schedule, .calendar { margin-top: 16px; }
.week-grid { display: grid; grid-template-columns: repeat(7, 1fr); gap: 4px; margin-top: 16px; }
.week-header { padding: 8px; text-align: center; font-size: 12px; font-weight: 600; color: var(--bento-text-secondary); text-transform: uppercase; letter-spacing: 0.03em; border-radius: var(--bento-radius-xs); }
.week-cell { padding: 8px; text-align: center; font-size: 12px; background: var(--bento-bg); border: 1px solid var(--bento-border); cursor: pointer; transition: var(--bento-transition); border-radius: var(--bento-radius-xs); }
.week-cell:hover { border-color: var(--bento-primary); background: rgba(59, 130, 246, 0.04); }
.chore-item { padding: 8px 12px; border-bottom: 1px solid var(--bento-border); font-size: 13px; }

.leaderboard { background: var(--bento-bg); border-radius: var(--bento-radius-sm); border: 1px solid var(--bento-border); overflow: hidden; }
.leaderboard-row { display: flex; align-items: center; padding: 12px 16px; border-bottom: 1px solid var(--bento-border); gap: 12px; font-size: 13px; transition: var(--bento-transition); }
.leaderboard-row:last-child { border-bottom: none; }
.leaderboard-row:hover { background: rgba(59, 130, 246, 0.04); }
.rank { font-weight: 700; color: var(--bento-primary); font-size: 14px; min-width: 28px; }
.name { font-weight: 500; color: var(--bento-text); flex: 1; }
.streak { color: var(--bento-warning); font-weight: 600; }
.completion { color: var(--bento-success); font-weight: 600; }

.baby-selector { display: flex; gap: 8px; margin-bottom: 16px; }
.quick-actions { display: flex; gap: 8px; flex-wrap: wrap; margin-bottom: 20px; }
.quick-btn, .action-btn { padding: 10px 16px; border: 1.5px solid var(--bento-border); background: var(--bento-card); border-radius: var(--bento-radius-sm); cursor: pointer; font-size: 13px; font-weight: 500; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; transition: var(--bento-transition); display: flex; align-items: center; gap: 6px; color: var(--bento-text); }
.quick-btn:hover, .action-btn:hover { border-color: var(--bento-primary); color: var(--bento-primary); background: rgba(59, 130, 246, 0.04); }
.quick-btn.active, .action-btn.active { background: var(--bento-primary); color: white; border-color: var(--bento-primary); }
.timeline { position: relative; padding-left: 24px; }
.timeline-item { padding: 12px 0; border-bottom: 1px solid var(--bento-border); position: relative; }
.timeline-time { font-size: 12px; color: var(--bento-text-secondary); font-weight: 500; }
.timeline-content { font-size: 13px; color: var(--bento-text); margin-top: 4px; }

canvas, .canvas-container canvas { width: 100%; height: 200px; border: 1px solid var(--bento-border); border-radius: var(--bento-radius-sm); margin-bottom: 16px; }
.canvas-container { position: relative; margin-bottom: 16px; }
.chart-container { background: var(--bento-bg); border-radius: var(--bento-radius-sm); padding: 16px; border: 1px solid var(--bento-border); margin-bottom: 16px; }

.empty, .empty-state { text-align: center; padding: 48px 24px; color: var(--bento-text-secondary); font-size: 14px; font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
.empty-ico, .empty-icon { font-size: 48px; margin-bottom: 12px; opacity: 0.5; }
.spinner { width: 32px; height: 32px; border: 3px solid var(--bento-border); border-top: 3px solid var(--bento-primary); border-radius: 50%; animation: spin 0.8s linear infinite; margin: 24px auto; }

.search-box, .search-bar, .controls, .ctrls, .filter-bar { display: flex; gap: 10px; margin-bottom: 20px; flex-wrap: wrap; align-items: center; }
.control-group { display: flex; gap: 8px; align-items: center; }

.domain-group-header { margin-top: 20px; padding: 10px 16px; background: var(--bento-bg); border-radius: var(--bento-radius-xs); font-weight: 600; font-size: 14px; color: var(--bento-text); border: 1px solid var(--bento-border); }
.domain-group-header:first-child { margin-top: 0; }
.domain-group-count { font-weight: 500; color: var(--bento-text-secondary); font-size: 12px; margin-left: 8px; }

.automation-list, .list, .item-list { border: 1px solid var(--bento-border); border-radius: var(--bento-radius-sm); overflow: hidden; }
.automation-name, .entity-name { font-weight: 500; font-size: 13px; color: var(--bento-text); }
.automation-id, .entity-id { font-size: 11px; color: var(--bento-text-secondary); }
.error-badge, .count-badge { background: var(--bento-error); color: white; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 10px; margin-left: 6px; }
.tab .error-badge { background: var(--bento-error); color: white; font-size: 10px; font-weight: 700; padding: 2px 7px; border-radius: 10px; margin-left: 6px; }

.health-score, .score { font-size: 48px; font-weight: 700; color: var(--bento-primary); text-align: center; margin: 16px 0; }
.emoji { font-size: 20px; line-height: 1; }
.device-icon { width: 36px; height: 36px; display: flex; align-items: center; justify-content: center; background: rgba(59, 130, 246, 0.08); border-radius: var(--bento-radius-xs); font-size: 16px; }

.recommendation-card, .tip-card, .suggestion-card { background: var(--bento-bg); border-radius: var(--bento-radius-sm); padding: 16px; border: 1px solid var(--bento-border); margin-bottom: 12px; transition: var(--bento-transition); }
.recommendation-card:hover, .tip-card:hover, .suggestion-card:hover { border-color: var(--bento-primary); box-shadow: var(--bento-shadow-md); }

.export-options, .options-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); gap: 12px; margin-bottom: 20px; }
.export-option, .option-card { background: var(--bento-bg); border: 1.5px solid var(--bento-border); border-radius: var(--bento-radius-sm); padding: 16px; cursor: pointer; transition: var(--bento-transition); text-align: center; }
.export-option:hover, .option-card:hover { border-color: var(--bento-primary); background: rgba(59, 130, 246, 0.04); }
.export-option.selected, .option-card.selected { border-color: var(--bento-primary); background: rgba(59, 130, 246, 0.08); box-shadow: 0 0 0 3px rgba(59, 130, 246, 0.1); }

.storage-bar, .usage-bar { width: 100%; height: 24px; background: var(--bento-border); border-radius: var(--bento-radius-xs); overflow: hidden; margin-bottom: 12px; }
.storage-fill, .usage-fill { height: 100%; border-radius: var(--bento-radius-xs); transition: width 0.6s cubic-bezier(0.4, 0, 0.2, 1); background: var(--bento-primary); }

.check-item, .security-item { display: flex; align-items: center; gap: 12px; padding: 14px 16px; border-bottom: 1px solid var(--bento-border); transition: var(--bento-transition); }
.check-item:hover, .security-item:hover { background: rgba(59, 130, 246, 0.03); }
.check-icon { width: 32px; height: 32px; display: flex; align-items: center; justify-content: center; border-radius: 50%; font-size: 16px; }
.check-icon.pass { background: rgba(16, 185, 129, 0.1); }
.check-icon.fail { background: rgba(239, 68, 68, 0.1); }
.check-icon.warn { background: rgba(245, 158, 11, 0.1); }
.check-text, .security-text { flex: 1; }
.check-title { font-weight: 600; font-size: 13px; color: var(--bento-text); }
.check-desc { font-size: 12px; color: var(--bento-text-secondary); margin-top: 2px; }

.waveform { background: var(--bento-bg); border: 1px solid var(--bento-border); border-radius: var(--bento-radius-sm); padding: 16px; margin-bottom: 16px; }
.analysis-result, .result-card { background: var(--bento-bg); border: 1px solid var(--bento-border); border-radius: var(--bento-radius-sm); padding: 20px; text-align: center; margin-bottom: 16px; }
.confidence-bar { height: 8px; background: var(--bento-border); border-radius: 4px; overflow: hidden; margin-top: 8px; }
.confidence-fill { height: 100%; border-radius: 4px; background: var(--bento-primary); transition: width 0.6s cubic-bezier(0.4, 0, 0.2, 1); }

.sentence-item, .intent-item { padding: 12px 16px; border-bottom: 1px solid var(--bento-border); display: flex; justify-content: space-between; align-items: center; transition: var(--bento-transition); }
.sentence-item:hover, .intent-item:hover { background: rgba(59, 130, 246, 0.03); }
.sentence-text { font-size: 13px; color: var(--bento-text); font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, system-ui, sans-serif; }
.intent-badge { display: inline-flex; padding: 3px 10px; border-radius: 20px; font-size: 11px; font-weight: 600; background: rgba(59, 130, 246, 0.1); color: var(--bento-primary); }

.backup-item, .backup-entry { display: flex; justify-content: space-between; align-items: center; padding: 14px 16px; border-bottom: 1px solid var(--bento-border); transition: var(--bento-transition); }
.backup-item:hover, .backup-entry:hover { background: rgba(59, 130, 246, 0.03); }
.backup-name { font-weight: 500; font-size: 14px; color: var(--bento-text); }
.backup-date, .backup-size { font-size: 12px; color: var(--bento-text-secondary); }

.report-section { background: var(--bento-bg); border-radius: var(--bento-radius-sm); padding: 20px; border: 1px solid var(--bento-border); margin-bottom: 16px; }
.insight-card { padding: 14px; border-left: 3px solid var(--bento-primary); background: rgba(59, 130, 246, 0.04); border-radius: 0 var(--bento-radius-xs) var(--bento-radius-xs) 0; margin-bottom: 10px; }

@keyframes fadeSlideIn { from { opacity: 0; transform: translateY(8px); } to { opacity: 1; transform: translateY(0); } }
@keyframes fadeIn { from { opacity: 0; } to { opacity: 1; } }
@keyframes spin { 0% { transform: rotate(0deg); } 100% { transform: rotate(360deg); } }
@keyframes pulse { 0%, 100% { opacity: 1; } 50% { opacity: 0.5; } }

::-webkit-scrollbar { width: 6px; height: 6px; }
::-webkit-scrollbar-track { background: transparent; }
::-webkit-scrollbar-thumb { background: var(--bento-border); border-radius: 3px; }
::-webkit-scrollbar-thumb:hover { background: var(--bento-text-secondary); }

@media (max-width: 768px) {
  .card, .card-container, .reports-card, .export-card { padding: 16px; }
  .stats, .stats-grid, .summary-grid { grid-template-columns: repeat(2, 1fr); }
  .panels { flex-direction: column; }
  .board { flex-direction: column; }
  .column { min-width: unset; }
  .editor-section select { min-width: 0 !important; width: 100% !important; }
  .editor-section .btn { flex-shrink: 0; }
  .editor-section h2 { font-size: 16px !important; }
  .form-group input, .form-group select, .form-group textarea { font-size: 16px !important; }
}

/* 5.4.2 editor actions */
/* Editor actions wrap onto a new row instead of overflowing; labels never break mid-word. */
.form-actions { flex-wrap: wrap; align-items: stretch; }
.form-actions .btn { white-space: nowrap; margin-right: 0; min-width: 0; }
.form-actions .btn-primary { flex: 1 1 160px; width: auto; }
.form-actions .btn-secondary { flex: 0 0 auto; }
/* end 5.4.2 editor actions */
/* Layout follows the Lovelace card width, including narrow Sections columns. */
@container (max-width: 560px) {
  .slot-item { grid-template-columns: minmax(0, 1fr); }
  .form-actions { flex-wrap: wrap; }
  .form-actions .btn { width: 100%; margin-right: 0; }
}
.sentence-read-error {
  margin-bottom: 16px; padding: 12px;
  border: 1px solid var(--bento-error); border-radius: var(--bento-radius-sm);
  color: var(--bento-error); overflow-wrap: break-word;
}

/* Tips banner */
/* Bridge the card's already resolved palette across the dialog shadow boundary.
   Inherited Bento values keep HA themes and dark fallbacks without a var cycle. */
[data-ha-tools-export] {
  --card-background-color: var(--bento-card);
  --secondary-background-color: var(--bento-bg-2);
  --primary-text-color: var(--bento-text);
  --secondary-text-color: var(--bento-text-secondary);
  --divider-color: var(--bento-border);
}
.tip-banner {
  background: linear-gradient(135deg, rgba(59,130,246,0.08), rgba(59,130,246,0.03));
  border: 1.5px solid rgba(59,130,246,0.2);
  border-radius: 12px;
  padding: 14px 16px;
  margin-bottom: 16px;
  font-size: 13px;
  line-height: 1.6;
  position: relative;
}
.tip-banner-title { font-weight: 700; font-size: 14px; margin-bottom: 6px; color: #3B82F6; }
.tip-banner ul { margin: 6px 0 0 16px; padding: 0; }
.tip-banner li { margin-bottom: 3px; }
.tip-banner .tip-dismiss {
  position: absolute; top: 8px; right: 10px;
  background: none; border: none; cursor: pointer;
  font-size: 16px; color: var(--secondary-text-color, #888); opacity: 0.6;
}
.tip-banner .tip-dismiss:hover { opacity: 1; }
.tip-banner.hidden { display: none; }


:host(.bento-dark) {
    --bento-bg: var(--primary-background-color, #1a1a2e);
    --bento-card: var(--card-background-color, #16213e);
    --bento-text: var(--primary-text-color, #e2e8f0);
    --bento-text-secondary: var(--secondary-text-color, #94a3b8);
    --bento-border: var(--divider-color, #334155);
    --bento-shadow-sm: 0 1px 3px rgba(0,0,0,0.3);
    --bento-shadow-md: 0 4px 12px rgba(0,0,0,0.4);
  }
/* === DARK MODE ADDED - old comment below === */

/* B8: voice section added */

        /* === MOBILE FIX === */
        @media (max-width: 768px) {
          .tabs { flex-wrap: nowrap; overflow-x: auto; -webkit-overflow-scrolling: touch; gap: 2px; }
          .tab, .tab-btn, .tab-btn { padding: 6px 10px; font-size: 12px; white-space: nowrap; }
          .card, .card-container { padding: 14px; }
          .stats, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid { grid-template-columns: repeat(2, 1fr); gap: 8px; }
          .stat-val, .kpi-val, .metric-val { font-size: 18px; }
          .stat-lbl, .kpi-lbl, .metric-lbl { font-size: 10px; }
          .panels, .board { flex-direction: column; }
          .column { min-width: unset; }
          h2 { font-size: 18px; }
          h3 { font-size: 15px; }
        }
        @media (max-width: 480px) {
          .tabs { gap: 1px; }
          .tab, .tab-btn, .tab-btn { padding: 5px 8px; font-size: 11px; }
          .stats, .stats-grid, .summary-grid, .stat-cards, .kpi-grid, .metrics-grid { grid-template-columns: 1fr 1fr; }
          .stat-val, .kpi-val, .metric-val { font-size: 16px; }
          .slot-item { grid-template-columns: 1fr; }
        }

${_RESPONSIVE_CONTROL_CSS}${SM_TAB_ROWS_CSS}${SM_ACTIONS_CSS}
</style>
    `;
  }

  _clearActionYaml() {
    this._generatedActionYaml = '';
    const output = this.shadowRoot.getElementById('action-yaml-output');
    if (output) output.style.display = 'none';
    const code = this.shadowRoot.getElementById('action-yaml-code');
    if (code) code.textContent = '';
  }

  _generateActionYaml() {
    const value = id => this.shadowRoot.getElementById(id)?.value.trim() || '';
    const commands = [...new Set([value('action-trigger'), value('action-trigger-en')].filter(Boolean))];
    const service = value('action-service'), entity = value('action-entity');
    this._clearActionYaml();
    if (!commands.length || !/^[a-z_][a-z0-9_]*\.[a-z_][a-z0-9_]*$/.test(service) ||
        (entity && !/^[a-z_][a-z0-9_]*\.[a-z0-9_]+$/.test(entity))) {
      this.showNotification(this._lang === 'pl'
        ? 'Podaj co najmniej jedną frazę, usługę domain.action i opcjonalnie poprawne ID encji.'
        : 'Enter at least one phrase, a domain.action service and an optional valid entity ID.', 'error');
      return;
    }
    // JSON strings are quoted YAML scalars: punctuation, line breaks and HTML stay literal.
    const lines = [`alias: ${JSON.stringify(commands[0])}`, 'triggers:', '  - trigger: conversation', '    command:',
      ...commands.map(command => `      - ${JSON.stringify(command)}`), 'conditions: []', 'actions:',
      `  - action: ${service}`];
    if (entity) lines.push('    target:', `      entity_id: ${entity}`);
    lines.push('mode: single');
    this._generatedActionYaml = lines.join('\n') + '\n';
    this.shadowRoot.getElementById('action-yaml-code').textContent = this._generatedActionYaml;
    this.shadowRoot.getElementById('action-yaml-output').style.display = 'block';
  }

  async _copyActionYaml() {
    if (!this._generatedActionYaml) return;
    try {
      await navigator.clipboard.writeText(this._generatedActionYaml);
      this.showNotification(this._lang === 'pl' ? 'YAML skopiowany do schowka' : 'YAML copied to clipboard', 'success');
    } catch (_) {
      this.showNotification(this._lang === 'pl'
        ? 'Nie można skopiować do schowka. Zaznacz i skopiuj wygenerowany YAML.'
        : 'Could not copy to the clipboard. Select and copy the generated YAML.', 'error');
    }
  }

  _renderActionsTab() {
    const defaultActions = [
      { intent: 'HassLightSet', slots: 'name, brightness, color', desc: this._lang === 'pl' ? 'Steruj światłem — włącz, wyłącz, jasność, kolor' : 'Control lights — on, off, brightness, color' },
      { intent: 'HassTurnOn', slots: 'name', desc: this._lang === 'pl' ? 'Włącz urządzenie (switch, fan, media_player...)' : 'Turn on a device (switch, fan, media_player...)' },
      { intent: 'HassTurnOff', slots: 'name', desc: this._lang === 'pl' ? 'Wyłącz urządzenie' : 'Turn off a device' },
      { intent: 'HassClimateSetTemperature', slots: 'name, temperature', desc: this._lang === 'pl' ? 'Ustaw temperaturę klimatyzacji/ogrzewania' : 'Set the heating/cooling temperature' },
      { intent: 'HassMediaPause', slots: 'name', desc: this._lang === 'pl' ? 'Wstrzymaj odtwarzanie' : 'Pause playback' },
      { intent: 'HassMediaNext', slots: 'name', desc: this._lang === 'pl' ? 'Następny utwór' : 'Next track' },
      { intent: 'HassVacuumStart', slots: 'name', desc: this._lang === 'pl' ? 'Uruchom odkurzacz' : 'Start the vacuum' },
      { intent: 'HassSetPosition', slots: 'name, position', desc: this._lang === 'pl' ? 'Ustaw pozycję rolety/zasłony' : 'Set the cover position' },
    ];

    const customActions = this._customActions || [];

    let html = `<div class="section-title">⚙️ ${this._lang === 'pl' ? 'Własne akcje' : 'Custom Actions Panel'}</div>`;
    html += `<p style="color:var(--bento-text-secondary,#64748b);font-size:13px;margin-bottom:16px;">${this._t.customActionDesc}</p>`;

    // Built-in intents reference
    html += `<div class="section-title" style="margin-top:20px;">📋 ${this._lang === 'pl' ? 'Wbudowane intenty HA (przegląd)' : 'Built-in HA Intents (reference)'}</div>`;
    html += '<div style="overflow-x:auto;max-width:100%;-webkit-overflow-scrolling:touch;border-radius:8px;border:1px solid var(--bento-border,#e2e8f0);">';
    html += '<table style="width:100%;border-collapse:collapse;font-size:13px;margin-bottom:0;">';
    html += `<thead><tr><th style="text-align:left;padding:8px;border-bottom:2px solid var(--bento-border,#e2e8f0);">Intent</th><th style="text-align:left;padding:8px;border-bottom:2px solid var(--bento-border,#e2e8f0);">${this._lang === 'pl' ? 'Zmienne' : 'Slots'}</th><th style="text-align:left;padding:8px;border-bottom:2px solid var(--bento-border,#e2e8f0);">${this._lang === 'pl' ? 'Opis' : 'Description'}</th></tr></thead><tbody>`;
    defaultActions.forEach(a => {
      html += `<tr><td style="padding:6px 8px;border-bottom:1px solid var(--bento-border,#e2e8f0);"><code>${a.intent}</code></td><td style="padding:6px 8px;border-bottom:1px solid var(--bento-border,#e2e8f0);font-size:12px;">${a.slots}</td><td style="padding:6px 8px;border-bottom:1px solid var(--bento-border,#e2e8f0);font-size:12px;color:var(--bento-text-secondary,#64748b);">${a.desc}</td></tr>`;
    });
    html += '</tbody></table></div>';
    html += '<div style="margin-bottom:20px;"></div>';

    // Custom action builder
    html += `<div class="section-title" style="margin-top:24px;">🛠️ ${this._lang === 'pl' ? 'Utwórz własną akcję' : 'Create Custom Action'}</div>`;
    html += '<div style="background:var(--bento-bg,#f8fafc);border:1.5px solid var(--bento-border,#e2e8f0);border-radius:12px;padding:16px;margin-bottom:16px;">';
    html += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;">';
    html += `<div><label style="font-size:12px;font-weight:600;color:var(--bento-text-secondary,#64748b);display:block;margin-bottom:4px;">${this._lang === 'pl' ? 'Fraza wywołująca (PL)' : 'Trigger phrase (PL)'}</label><input type="text" id="action-trigger" placeholder="${this._t.triggerPhraseEg}" style="width:100%;padding:8px 12px;border:1.5px solid var(--bento-border,#e2e8f0);border-radius:8px;font-size:13px;box-sizing:border-box;"></div>`;
    html += `<div><label style="font-size:12px;font-weight:600;color:var(--bento-text-secondary,#64748b);display:block;margin-bottom:4px;">${this._lang === 'pl' ? 'Fraza wywołująca (EN)' : 'Trigger phrase (EN)'}</label><input type="text" id="action-trigger-en" placeholder="e.g. turn on movie mode" style="width:100%;padding:8px 12px;border:1.5px solid var(--bento-border,#e2e8f0);border-radius:8px;font-size:13px;box-sizing:border-box;"></div>`;
    html += '</div>';
    html += '<div style="display:grid;grid-template-columns:1fr 1fr;gap:12px;margin-bottom:12px;">';
    html += `<div><label style="font-size:12px;font-weight:600;color:var(--bento-text-secondary,#64748b);display:block;margin-bottom:4px;">${this._lang === 'pl' ? 'Usługa HA' : 'HA Service'}</label><input type="text" id="action-service" placeholder="${this._lang === 'pl' ? 'np.' : 'e.g.,'} scene.turn_on, script.movie_mode" style="width:100%;padding:8px 12px;border:1.5px solid var(--bento-border,#e2e8f0);border-radius:8px;font-size:13px;box-sizing:border-box;"></div>`;
    html += `<div><label style="font-size:12px;font-weight:600;color:var(--bento-text-secondary,#64748b);display:block;margin-bottom:4px;">${this._lang === 'pl' ? 'ID encji' : 'Entity ID'}</label><input type="text" id="action-entity" placeholder="${this._lang === 'pl' ? 'np.' : 'e.g.,'} scene.movie_mode" style="width:100%;padding:8px 12px;border:1.5px solid var(--bento-border,#e2e8f0);border-radius:8px;font-size:13px;box-sizing:border-box;"></div>`;
    html += '</div>';
    html += `<button class="btn-primary" id="btn-generate-action" style="margin-top:8px;">📝 ${this._lang === 'pl' ? 'Generuj YAML' : 'Generate YAML'}</button>`;
    html += '</div>';

    // Generated YAML output
    html += `<div id="action-yaml-output" style="display:${this._generatedActionYaml ? 'block' : 'none'};margin-top:16px;">`;
    html += `<div class="section-title">📄 ${this._lang === 'pl' ? 'Wygenerowany YAML' : 'Generated YAML'}</div>`;
    html += `<pre id="action-yaml-code" style="background:#1e293b;color:#e2e8f0;padding:16px;border-radius:10px;font-size:12px;overflow-x:auto;line-height:1.6;">${_esc(this._generatedActionYaml || '')}</pre>`;
    html += `<button class="btn-secondary" id="btn-copy-action-yaml" style="margin-top:8px;">📋 ${this._lang === 'pl' ? 'Kopiuj do schowka' : 'Copy to Clipboard'}</button>`;
    html += '</div>';

    // Saved custom actions list
    if (customActions.length > 0) {
      html += '<div class="section-title" style="margin-top:24px;">💾 ' + (this._lang === 'pl' ? 'Zapisane akcje' : 'Saved Actions') + ' (' + customActions.length + ')</div>';
      customActions.forEach((a, idx) => {
        html += `<div style="padding:10px 14px;background:var(--bento-bg,#f8fafc);border:1px solid var(--bento-border,#e2e8f0);border-radius:8px;margin-bottom:8px;display:flex;justify-content:space-between;align-items:center;"><div><strong style="font-size:13px;">"${_esc(a.trigger)}"</strong> <span style="font-size:12px;color:var(--bento-text-secondary,#64748b);">⚡ ${_esc(a.service)} (${_esc(a.entity)})</span></div><button class="btn-danger-sm" data-remove-action="${idx}" style="padding:4px 10px;font-size:11px;border-radius:6px;background:var(--bento-error,#ef4444);color:white;border:none;cursor:pointer;">🗑️</button></div>`;
      });
    }

    return html;
  }

  connectedCallback() {
    if (this._isSmall()) {
      if (this._hass) this._renderSmall();
      return;
    }
    this._disconnectPending = false;
    this._reportDisposed = false;
    if (this._hass) this._applyTheme(this._hass);
    this.ownerDocument.addEventListener('visibilitychange', this._visibilityHandler);
    const parent = this.parentElement;
    if (this._recoverHuiCardHass && !this._hass && parent?.localName === 'hui-card' && parent.isConnected) {
      const current = parent.hass;
      if (current && typeof current.callWS === 'function' && typeof current.user?.id === 'string' && typeof current.user?.is_admin === 'boolean') {
        this.hass = current;
      }
    }
    this._recoverHuiCardHass = false;
    this._connectedUnderHuiCard = parent?.localName === 'hui-card';
    this._scheduleSentenceRefresh();
    this._syncSentenceReportState();
    this._updateSentenceReportAvailability();
    if (this.shadowRoot?.querySelector('.card')) _bindResponsiveTabs(this);
  }

  disconnectedCallback() {
    if (this._isSmall()) {
      this._unbindSmall?.();
      this._unbindSmall = null;
      this._lastSmallHtml = null;
      return;
    }
    this._disconnectPending = true;
    this.ownerDocument.removeEventListener('visibilitychange', this._visibilityHandler);
    this._tabResizeObserver?.disconnect(); this._tabResizeObserver = null; this._tabContainerWidth = null; this.removeAttribute('data-responsive-tabs-observed');
    // A synchronous DOM move reconnects before this checkpoint; real detaches
    // still invalidate the session, while pending continuations are fenced above.
    queueMicrotask(() => {
      if (!this.isConnected) this._disposeDisconnected();
    });
  }

  _disposeDisconnected() {
    this._recoverHuiCardHass = this._connectedUnderHuiCard;
    this._destroySentenceReport();
    this._invalidateSession();
    this._hass = null;
    this._sentenceUserId = undefined;
    this._firstHassRender = false;
    this.shadowRoot?.replaceChildren();
  }

  _invalidateSession(keepPublicReads = false) {
    this._haImportText = '';
    this._dataEpoch++;
    this._dropSentenceUndo();
    this._invalidateSentenceReads();
    this._sentenceAccessPending = false;
    clearInterval(this._sentenceRefreshTimer);
    this._sentenceRefreshTimer = null;
    this._sentenceReadDenied = false;
    if (this._sentenceReadsPending) this._sentencesLoaded = false;
    this._sentenceReadsPending = 0;
    clearTimeout(this._detectTimer);
    this._dropEditorDraft();
    this._lastHtml = null;
    // A role change on the same account keeps its readable sentence list;
    // an account change or disconnect drops every response and draft.
    if (!keepPublicReads) {
      this._dropNotification();
      this.sentences = [];
      this._sentencesLoaded = false;
      this._haSentences = null;
    }
    this._haSentencesLoading = false;
    this._haSentencesError = null;
    this._apiError = null;
    this._autoDetectRan = false;
    this._testResultHA = null;
    this._testLoading = false;
    this._testDraft = '';
    this._importDraft = '';
    this._importResult = null;
    this._generatedActionYaml = null;
    this._reportSourceEpoch++;
    this._syncSentenceReportState();
  }

  // --- Seeded random for stable data ---
  _seededRandom(seed) {
    let h = 0;
    for (let i = 0; i < seed.length; i++) {
      h = Math.imul(31, h) + seed.charCodeAt(i) | 0;
    }
    return () => {
      h = Math.imul(h ^ (h >>> 16), 2246822507);
      h = Math.imul(h ^ (h >>> 13), 3266489909);
      h ^= h >>> 16;
      return (h >>> 0) / 4294967296;
    };
  }



  setActiveTab(tabId) {
    if (!_configuredSentenceTabs(this.config).includes(tabId) || this.currentTab === tabId) return;
    this._roleHiddenTab = null;
    this.currentTab = tabId;
    this.render();
    this._scheduleInitialSentenceDetection();
  }

}

SM_LAYOUT_API.registerCardOnce(window, 'ha-sentence-manager', HASentenceManager, {
  type: 'ha-sentence-manager', name: 'HA Sentence Manager', description: 'Manage voice assistant sentences and intents',
  preview: false, documentationURL: 'https://github.com/MacSiem/ha-sentence-manager',
});

// Visual editor: Home Assistant's own form with the shared layout schema
// (size, title, tabs, appearance, interactions) plus the Assist language.
// The saved YAML stays minimal; keys the form does not own are kept.
const SM_FORM_DEFAULTS = ['show_header', 'show_icon', 'show_name', 'show_state', 'appearance', 'accent', 'quick_actions'];
const smSameValue = (a, b) => JSON.stringify(a) === JSON.stringify(b);
class HASentenceManagerEditor extends HTMLElement {
  constructor() {
    super();
    this.attachShadow({ mode: 'open' });
    this._config = {};
  }
  setConfig(config) {
    this._config = config && typeof config === 'object' && !Array.isArray(config) ? { ...config } : {};
    this._render();
  }
  set hass(hass) {
    this._hass = hass;
    this._render();
  }
  // The card language option selects Assist content; editor copy follows HA's UI locale.
  _language() { return String(this._hass?.language || this._hass?.locale?.language || navigator.language || '').startsWith('pl') ? 'pl' : 'en'; }
  _schema(language) {
    return SM_LAYOUT_API.editorSchema(SM_LAYOUT, { language, config: this._shownTabs() }).map(item => item.name === 'content_group'
      ? { ...item, schema: [...item.schema.slice(0, 1), { name: 'language', selector: { text: {} } }, ...item.schema.slice(1)] } : item);
  }
  // Tabs as the card shows them: unknown and repeated tab names are skipped,
  // an empty or invalid list means every tab (the card's own rule since 5.3).
  _shownTabs() {
    const config = { ...this._config };
    config.tabs = _configuredSentenceTabs(config);
    if (!config.tabs.includes(config.default_tab)) config.default_tab = config.tabs[0];
    return config;
  }
  // Defaults are shown as values so toggles and lists start in their real state.
  _formData() {
    let normalized = {};
    try { normalized = SM_LAYOUT_API.normalizeCardLayoutConfig(this._config, SM_LAYOUT); } catch (_) { /* invalid YAML keeps its own message */ }
    const shown = this._shownTabs();
    const data = { ...this._config, tabs: shown.tabs, default_tab: shown.default_tab };
    if (typeof data.title !== 'string') delete data.title;
    if (typeof data.language !== 'string') delete data.language;
    for (const key of SM_FORM_DEFAULTS) if (data[key] === undefined && normalized[key] !== undefined) data[key] = normalized[key];
    // show_help and show_support were read as "anything but false" before 5.4.
    for (const key of ['show_help', 'show_support']) if (typeof data[key] !== 'boolean') data[key] = this._config[key] !== false;
    for (const key of ['tap_target', 'hold_action', 'double_tap_action']) if (data[key] === undefined && typeof normalized[key] === 'string') data[key] = normalized[key];
    return data;
  }
  _merge(value) {
    const previous = this._config, shown = this._shownTabs();
    const config = SM_LAYOUT_API.mergeEditorValue(previous, value, SM_LAYOUT);
    // Keys already in the YAML stay when the form did not change them, so
    // choosing a size and clearing it again restores the YAML exactly.
    // The form shows tabs, the first tab, show_help and show_support as the
    // card reads them; an unchanged value keeps the YAML as it was written.
    const tolerant = ['tabs', 'default_tab', 'show_help', 'show_support'];
    for (const [key, item] of Object.entries(previous)) {
      const formValue = key === 'tabs' || key === 'default_tab' ? shown[key]
        : key === 'show_help' || key === 'show_support' ? item !== false : item;
      if ((tolerant.includes(key) || !Object.prototype.hasOwnProperty.call(config, key)) && smSameValue(value[key], formValue)) config[key] = item;
    }
    // A first tab the new tab list hides falls back to the first visible tab.
    const visible = _configuredSentenceTabs(config);
    if (!smSameValue(visible, shown.tabs) && Object.prototype.hasOwnProperty.call(config, 'default_tab') && !visible.includes(config.default_tab)) delete config.default_tab;
    if (typeof config.language === 'string' && !config.language.trim()) delete config.language;
    return config;
  }
  _render() {
    const language = this._language();
    let form = this.shadowRoot.querySelector('ha-form');
    if (!form) {
      this.shadowRoot.innerHTML = '<style>:host{display:block}</style>';
      form = document.createElement('ha-form');
      form.addEventListener('value-changed', event => {
        event.stopPropagation();
        const config = this._merge(event.detail?.value || {});
        this._config = config;
        this._render();
        this.dispatchEvent(new CustomEvent('config-changed', { detail: { config: { ...config } }, bubbles: true, composed: true }));
      });
      this.shadowRoot.append(form);
    }
    const pl = language === 'pl';
    const labels = { ...SM_LAYOUT_API.editorLabels(language),
      language: pl ? 'Język Assist (puste: język Home Assistanta)' : 'Assist language (empty: Home Assistant language)' };
    form.hass = this._hass;
    form.data = this._formData();
    form.schema = this._schema(language);
    form.computeLabel = item => labels[item.name] ?? item.name;
  }
  connectedCallback() { this._render(); }
}
SM_LAYOUT_API.registerCardOnce(window, 'ha-sentence-manager-editor', HASentenceManagerEditor, null);

})();
