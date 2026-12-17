// Bind the Standard sheet's existing attributes and worker events to a local DOM.
function createSheetHost(root, onEdit) {
  const fields = new Map();
  const defaults = new Map();
  const handlers = new Map();
  const persisted = [];
  let values;

  for (const el of root.querySelectorAll('[name^="attr_"]')) {
    if (!el.matches('input, textarea, select, span, div')) continue;
    const key = el.getAttribute('name').slice(5);
    if (key === 'sta_enhanced') continue;
    if (!fields.has(key)) fields.set(key, []);
    fields.get(key).push(el);
  }

  function read(el) {
    if (el.type === 'checkbox') return el.checked ? el.value : '0';
    return el.value ?? el.textContent;
  }

  // Firefox can restore the last record's form state before this script runs.
  // New records must always start with the defaults declared in the sheet.
  function initialValue(el) {
    if (el.type === 'checkbox') return el.defaultChecked ? el.value : '0';
    if (el.matches('select')) {
      const option = Array.from(el.options).find(o => o.defaultSelected) || el.options[0];
      return option?.value ?? '';
    }
    return el.defaultValue ?? el.textContent;
  }

  for (const [key, nodes] of fields) {
    // Character, talent and NPC panels share fields. Prefer the original
    // control's default over a blank copy in another panel.
    const controls = nodes.filter(el => el.matches('input, textarea, select'));
    const initial = controls.find(el => el.defaultChecked) || controls[0] || nodes[0];
    defaults.set(key, initialValue(initial));
    // The worker updates bridge labels only on role changes, not on open.
    if (controls.length || /^starship_bridge_slot_\d+_label$/.test(key)) persisted.push(key);
  }

  function render(key, value) {
    for (const el of fields.get(key) || []) {
      if (el.type === 'checkbox' || el.type === 'radio') el.checked = el.value === value;
      else if (!('value' in el)) el.textContent = value;
      else if (el.value !== value) el.value = value;
    }
  }

  function on(events, fn) {
    for (const event of events.trim().split(/\s+/)) {
      if (!handlers.has(event)) handlers.set(event, new Set());
      handlers.get(event).add(fn);
    }
  }

  function emit(event, info = {}) {
    for (const fn of handlers.get(event) || []) fn(info);
  }

  function getAttrs(keys, callback) {
    callback(Object.fromEntries(keys.map(key => [key, values.get(key) ?? ''])));
  }

  function update(patch, sourceType, silent) {
    const changed = [];
    for (const [key, raw] of Object.entries(patch)) {
      const newValue = String(raw ?? '');
      const previousValue = values.get(key);
      if (key === 'sta_enhanced' || previousValue === newValue) continue;
      values.set(key, newValue);
      render(key, newValue);
      changed.push({sourceAttribute: key, sourceType, previousValue, newValue});
    }
    // Apply the whole patch before notifying workers. Bidirectional trackers
    // such as Stress need the complete set of boxes to compute their totals.
    if (!silent) {
      for (const info of changed) emit('change:' + info.sourceAttribute, info);
    }
    return changed.length;
  }

  function setAttrs(patch, options, callback) {
    update(patch, 'sheetworker', options?.silent);
    if (typeof options === 'function') options();
    else if (callback) callback();
  }

  function load(record = {}) {
    values = new Map(defaults);
    values.set('sta_enhanced', '0');
    for (const key of persisted) {
      const raw = record[key];
      if (typeof raw !== 'string' && typeof raw !== 'number') continue;
      const value = String(raw);
      const nodes = fields.get(key);
      // An obsolete tab choice must not hide every panel after an upgrade.
      if (nodes[0].type === 'radio' && !nodes.some(el => el.value === value)) continue;
      values.set(key, value);
    }
    for (const [key, value] of values) render(key, value);
    emit('sheet:opened');
  }

  function snapshot() {
    return Object.fromEntries(persisted.map(key => [key, values.get(key)]));
  }

  function edit({target}) {
    if (!target.matches('input, textarea, select') || !target.name.startsWith('attr_')) return;
    if (target.type === 'radio' && !target.checked) return;
    const key = target.name.slice(5);
    if (fields.has(key) && update({[key]: read(target)}, 'player')) onEdit();
  }

  root.addEventListener('input', edit);
  root.addEventListener('change', edit);
  root.addEventListener('click', event => {
    const button = event.target.closest('button[name^="act_"]');
    if (!button) return;
    event.preventDefault();
    emit('clicked:' + button.name.slice(4), {sourceAttribute: button.name, sourceType: 'player'});
  });

  return {on, getAttrs, setAttrs, load, snapshot};
}
