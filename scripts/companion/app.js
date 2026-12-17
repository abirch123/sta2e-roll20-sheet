// Local records stay in this browser. Only an explicit export leaves the page.
const byId = id => document.getElementById(id);
const host = createSheetHost(document.querySelector('.charsheet'), save);
const key = 'sta2e.companion.v1';
const portraitPattern = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/]+=*$/;
const newRecord = () => ({attrs: {}, portrait: ''});
let records = [newRecord()];
let active = 0;
let previous = null;
let blocked = false;

function isRecord(record) {
  return record && record.attrs && !Array.isArray(record.attrs) &&
    typeof record.attrs === 'object' && Object.values(record.attrs).every(v => typeof v === 'string') &&
    (record.portrait === '' || (typeof record.portrait === 'string' &&
      record.portrait.length < 850000 && portraitPattern.test(record.portrait)));
}

function nameOf({attrs}) {
  const type = attrs.sheet_type;
  if (type === 'gm') return 'GM tracker';
  if (type === 'starship') return attrs.starship_name || 'Unnamed ship';
  return attrs.character_name || attrs.starship_name || (type === 'npc' ? 'Unnamed NPC' : 'Unnamed crew');
}

function status(text, warning = false) {
  byId('status').textContent = text;
  byId('status').toggleAttribute('data-warning', warning);
}

function save() {
  records[active].attrs = host.snapshot();
  const picker = byId('records');
  picker.options[active].text = (active + 1) + ' · ' + nameOf(records[active]);
  try {
    if (blocked || localStorage.getItem(key) !== previous) {
      status('Local data changed or could not be read. Export this record before reloading.', true);
      return;
    }
    const data = JSON.stringify({active, records});
    localStorage.setItem(key, data);
    previous = data;
    status('Saved in this browser. Export a backup before moving the file or switching browsers.');
  } catch {
    status('Browser storage unavailable or full. Export your records before closing this page.', true);
  }
}

function openRecord(index) {
  if (index === undefined) {
    try {
      previous = localStorage.getItem(key);
      if (previous !== null) {
        const data = JSON.parse(previous);
        if (!Array.isArray(data.records) || !data.records.every(isRecord) ||
            !Number.isInteger(data.active) || !data.records[data.active]) throw Error('Bad save');
        records = data.records;
        active = data.active;
      }
    } catch {
      blocked = true;
    }
  } else {
    active = index;
    window.scrollTo(0, 0);
  }
  const picker = byId('records');
  picker.replaceChildren(...records.map((record, i) => new Option((i+1) + ' · ' + nameOf(record), i)));
  picker.value = String(active);
  host.load(records[active].attrs);
  renderPortrait();
  save();
}

function append(record) {
  records.push(record);
  openRecord(records.length - 1);
}

byId('records').onchange = event => openRecord(Number(event.target.value));
byId('new').onclick = () => append(newRecord());
byId('remove').onclick = () => {
  if (!confirm('Remove “' + nameOf(records[active]) + '” from this browser? Export first to keep a copy.')) return;
  records.splice(active, 1);
  if (!records.length) records.push(newRecord());
  openRecord(Math.min(active, records.length - 1));
};
byId('export').onclick = () => {
  const record = records[active];
  const file = new Blob([JSON.stringify({format:key, ...record})], {type:'application/json'});
  const link = document.createElement('a');
  link.download = 'STA2e-' + nameOf(record).replace(/[^\w.-]+/g,'-').slice(0,60) + '.json';
  link.href = URL.createObjectURL(file);
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
};
byId('import').onclick = () => byId('open').click();
byId('open').onchange = async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (file.size > 4000000) throw Error('File too large');
    const data = JSON.parse(await file.text());
    if (data.format !== key || !isRecord(data)) throw Error('Bad record');
    append({attrs:data.attrs, portrait:data.portrait});
  } catch {
    status('Import failed. Choose a companion JSON export up to 4 MB.', true);
  }
};
byId('help').onclick = () => byId('guide').showModal();
for (const close of document.querySelectorAll('dialog .close')) {
  close.onclick = () => close.closest('dialog').close();
}

function renderPortrait() {
  const portrait = records[active].portrait;
  for (const frame of document.querySelectorAll('.sheet-avatar-frame')) {
    const choose = document.createElement('button');
    choose.type = 'button';
    choose.textContent = '+ Add portrait';
    choose.title = 'Choose a local JPEG, PNG or WebP up to 600 KB';
    choose.onclick = () => byId('image').click();
    frame.replaceChildren(choose);
    if (!portrait) continue;
    const img = new Image();
    img.alt = 'Change portrait';
    img.src = portrait;
    choose.replaceChildren(img);
    const clear = document.createElement('button');
    clear.type = 'button';
    clear.className = 'remove-portrait';
    clear.textContent = '×';
    clear.setAttribute('aria-label','Remove portrait');
    clear.onclick = () => {
      records[active].portrait = '';
      renderPortrait();
      save();
    };
    frame.append(clear);
  }
}
byId('image').onchange = event => {
  const image = event.target.files[0];
  event.target.value = '';
  if (!image) return;
  if (!/^image\/(jpeg|png|webp)$/.test(image.type) || image.size > 600000) {
    status('Choose a JPEG, PNG or WebP up to 600 KB.', true);
    return;
  }
  const record = records[active];
  const reader = new FileReader();
  reader.onload = () => {
    if (records[active] !== record || !portraitPattern.test(reader.result)) return;
    record.portrait = reader.result;
    renderPortrait();
    save();
  };
  reader.readAsDataURL(image);
};

// Use the worker's actual target, difficulty, dice count and scoring callback.
// Roll20's default template needs no installed character sheet or custom script.
let pending;
function startRoll(macro, callback) {
  const fields = Object.fromEntries(Array.from(macro.matchAll(/\{\{(\w+)=([^{}]*)\}\}/g), m => [m[1],m[2]]));
  const count = Object.keys(fields).filter(k => /^die\d+$/.test(k)).length;
  const title = fields.name + ' · ' + fields.title;
  const visibility = macro.startsWith('/w gm ') ? '/w gm ' : '';
  const stats = {Pair:fields.pair, Target:fields.target, Focus:fields.focus, Complications:fields.range};
  if (!fields.assist) stats.Difficulty = fields.difficulty;
  if (fields.task) stats.Resistance = fields.resistance;
  const parts = Object.entries(stats).map(([label,value]) => '{{' + label + '=' + value + '}}');
  parts.push('{{Dice=' + Array(count).fill('[[1d20]]').join(' ') + '}}');
  const command = visibility + '&{template:default} {{name=' + title + '}} ' + parts.join(' ');
  pending = {callback, count, assist:fields.assist};
  byId('roll-title').textContent = title;
  byId('summary').textContent = (visibility ? 'GM whisper' : 'Public') + ' · ' + count +
    'd20 · Target ' + fields.target + ' · ' + fields.focus + (fields.assist ? ' · Assist' : ' · Difficulty ' + fields.difficulty);
  byId('macro').value = command;
  byId('faces').value = '';
  byId('faces').placeholder = Array.from({length:count}, (_,i) => 4 + i * 4).join(' ');
  byId('copy-status').textContent = 'Paste the command in Roll20 chat to roll there. Local dice stay in this browser.';
  byId('result').textContent = '';
  byId('dice').showModal();
  byId('copy').focus();
}

byId('copy').onclick = async () => {
  const command = byId('macro');
  try {
    await navigator.clipboard.writeText(command.value);
    byId('copy-status').textContent = 'Copied. Paste into Roll20 chat and send once.';
  } catch {
    command.focus();
    command.select();
    byId('copy-status').textContent = 'Press Ctrl+C or ⌘C to copy the selected command.';
  }
};

function score(dice, source) {
  const results = Object.fromEntries(dice.map((value,i) => ['die'+(i+1), {result:value}]));
  pending.callback({rollId:{source,dice}, results});
}

byId('score').onsubmit = event => {
  event.preventDefault();
  const faces = byId('faces').value.trim().split(/[\s,]+/);
  if (faces.length !== pending.count || faces.some(f => !/^(?:[1-9]|1\d|20)$/.test(f))) {
    byId('result').textContent = 'Enter exactly ' + pending.count + ' d20 result(s) from 1 to 20.';
    return;
  }
  score(faces.map(Number), 'Entered dice');
};
byId('local').onclick = () => {
  const byte = new Uint8Array(1);
  const dice = Array.from({length:pending.count}, () => {
    do { crypto.getRandomValues(byte); } while (byte[0] >= 240);
    return 1 + byte[0] % 20;
  });
  byId('faces').value = '';
  score(dice, 'Local dice');
};

function finishRoll({source,dice}, totals) {
  const items = [source + ' ' + dice.join(', '), totals.result, 'Successes ' + totals.successes,
    'Complications ' + totals.complications];
  if (pending.assist) items.push('Count only if the leader scored a success.');
  if ('momentum' in totals) items.push('Momentum ' + totals.momentum);
  if ('impact' in totals) items.push('Impact ' + totals.impact);
  byId('result').textContent = items.join(' · ');
}
