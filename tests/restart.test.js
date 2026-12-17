const test = require('node:test');
const assert = require('node:assert/strict');
const {campaign} = require('./roll20');

function watchWrites(s) {
  const writes = {created: 0, updated: 0, workers: 0};
  const watch = attr => {
    const {set, setWithWorker} = attr;
    attr.set = function (...args) { writes.updated++; return set.apply(this, args); };
    attr.setWithWorker = function (...args) { writes.workers++; return setWithWorker.apply(this, args); };
  };
  s.env.findObjs({type: 'attribute'}).forEach(watch);
  const create = s.env.createObj;
  s.env.createObj = (type, data) => {
    const obj = create(type, data);
    if (type === 'attribute') { writes.created++; watch(obj); }
    return obj;
  };
  return writes;
}

test('loading saved attributes cannot trigger bridge edits, damage, or GM warnings', () => {
  const s = campaign();
  s.add('s', 'Meridian', {starship_player_selectable: 1, starship_bridge_slot_6_role: 'sensors'});
  const writes = watchWrites(s);
  s.put('s', {starship_station_sensors_assigned: 'Multiple (see bridge)',
    starship_bridge_slot_4_role: 'sensors', starship_breach_sensors: 0}, true);
  assert.deepEqual(s.messages, []);
  assert.deepEqual(writes, {created: 0, updated: 0, workers: 0});
  s.emit('ready');
  s.put('s', {starship_station_sensors_assigned: 'Ambiguous'}, true);
  assert.equal(s.messages.filter(m => m.includes('numbered bridge slots')).length, 1);
});

test('attribute events for missing characters never issue worker requests', () => {
  const s = campaign();
  s.emit('ready');
  const writes = watchWrites(s);
  s.put('removed', {starship_bridge_slot_4_role: 'sensors', starship_breach_sensors: 0}, true);
  assert.deepEqual(writes, {created: 0, updated: 0, workers: 0});
});

test('a populated restart restores the seated officer quietly and a repeat causes no writes', () => {
  const s = campaign();
  s.add('ctl', 'STA-Control', {gm_momentum: 1, extask1_active: 1, extask1_progress: 5, extask1_trgt: 10});
  s.add('a', 'Vale', {bridge_ship_id: 's', roll_focused: 1, roll_public: 1}, 'a');
  s.add('s', 'Meridian', {sheet_type: 'starship', starship_player_selectable: 1,
    starship_sys_sensors: 7, starship_dept_science: 3, starship_bridge_slot_4_assigned: 'Vale'});
  const writes = watchWrites(s);
  s.emit('ready');
  assert.equal(s.get('a', 'bridge_active_station'), 'sensors');
  assert.equal(s.get('a', 'pool_momentum'), '1');
  assert.equal(s.get('a', 'extask1_bt1_reached'), '1');
  assert.equal(writes.workers, 0);
  writes.created = writes.updated = 0;
  s.emit('ready');
  assert.deepEqual(writes, {created: 0, updated: 0, workers: 0});
  assert.deepEqual(s.messages, []);
  const roll = s.send('a', '!sta-ship-action --shipid s --charid a --action sensors_sensor_sweep', 19, 8, 16);
  assert.match(roll, /reason \(8\).*science \(4\).*target=12\}.*successes=1\}/);
});

test('replaying the persisted crew in either load order leaves every stored field unique', () => {
  const original = campaign();
  original.add('s', 'Meridian', {sheet_type: 'starship', starship_player_selectable: 1});
  original.add('a', 'Vale', {}, 'a');
  original.emit('ready');
  original.board('a', 's', 4);
  const attrs = original.env.findObjs({type: 'attribute'});
  for (const loadCharactersFirst of [false, true]) {
    const s = campaign();
    const restore = () => {
      s.add('s', 'Meridian', {});
      s.add('a', 'Vale', {}, 'a');
    };
    if (loadCharactersFirst) restore();
    s.env.state.sta2eBridgeRoster = {a: 's'};
    for (const attr of attrs) {
      const saved = {characterid: attr.get('_characterid'), name: attr.get('name'), current: attr.get('current')};
      s.emit('add:attribute', s.env.createObj('attribute', saved));
    }
    if (!loadCharactersFirst) restore();
    s.emit('ready');
    assert.equal(s.env.findObjs({type: 'attribute'}).length, attrs.length);
    assert.equal(s.env.getBridgeRoleForPC('s', 'a'), 'sensors');
    assert.deepEqual(s.messages, []);
  }
});
