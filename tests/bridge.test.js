const test = require('node:test');
const assert = require('node:assert/strict');
const {campaign} = require('./roll20');

test('migration preserves custom seats with no slot 1 data and imports existing crew once', () => {
  const s = campaign();
  s.add('ship', 'Odyssey', {
    starship_player_selectable: 1,
    starship_bridge_slot_6_role: 'sensors', starship_bridge_slot_6_assigned: 'Ben',
    starship_station_tactical_assigned: 'Ann'
  });
  s.add('ben', 'Ben', {bridge_ship_id: 'ship', bridge_has_ship: 1}, 'other, ben');
  s.add('a', 'Ann', {}, 'a');
  s.add('b', 'Ann', {}, 'b');
  s.emit('ready');
  assert.equal(s.get('ship', 'starship_bridge_slot_6_assigned_id'), 'ben');
  assert.equal(s.env.getBridgeRoleForPC('ship', 'ben'), 'sensors');
  assert.equal(s.get('ship', 'starship_bridge_slot_2_assigned'), 'Ann');
  assert.ok(!s.get('ship', 'starship_bridge_slot_2_assigned_id'));
  s.send('a', '!sta-bridge --board --ship ship --charid a');
  assert.match(s.send('a', '!sta-bridge --claim --slot 2 --charid a'), /occupied/);
  s.put('ship', {starship_bridge_slot_2_assigned: ''}, true);
  s.send('a', '!sta-bridge --claim --slot 2 --charid a');
  s.send('b', '!sta-bridge --board --ship ship --charid b');
  assert.equal(s.env.getBridgeRoleForPC('ship', 'a'), 'tactical');
  assert.equal(s.env.getBridgeRoleForPC('ship', 'b'), '');
  assert.match(s.send('a', '!sta-bridge --claim --slot 6 --charid a'), /occupied/);
  const pc = s.env.getObj('character', 'a');
  pc.set('name', 'Annie');
  s.emit('change:character:name', pc);
  assert.equal(s.get('ship', 'starship_bridge_slot_2_assigned'), 'Annie');
  assert.equal(s.get('ship', 'starship_bridge_slot_2_assigned_id'), 'a');
});

test('GM edits update the correct bridge seat and a transfer clears old assignments and controls', () => {
  const s = campaign();
  s.add('ship', 'Odyssey', {starship_player_selectable: 1});
  s.add('second', 'Enterprise', {starship_player_selectable: 1});
  s.add('a', 'Ann', {}, 'a');
  s.add('b', 'Ben', {}, 'b');
  s.emit('ready');
  s.board('a', 'ship', 4);
  s.board('b', 'ship', 3);
  s.put('ship', {starship_station_ops_assigned: 'Ann'}, true);
  assert.equal(s.get('ship', 'starship_bridge_slot_3_assigned_id'), 'a');
  assert.equal(s.get('ship', 'starship_bridge_slot_4_assigned'), 'Empty');
  assert.equal(s.get('b', 'bridge_has_station'), '0');
  assert.equal(s.get('a', 'bridge_ops_tab'), 'repair');
  s.put('ship', {starship_bridge_slot_3_assigned: 'Ben'}, true);
  assert.equal(s.get('ship', 'starship_station_ops_assigned'), 'Ben');
  assert.equal(s.get('b', 'bridge_active_station'), 'ops');
  s.put('b', {selected_ship_system: 'sensors', selected_ship_department: 'science', bridge_fire_modal_show: 1});
  s.send('b', '!sta-bridge --board --ship second --charid b');
  assert.equal(s.get('ship', 'starship_bridge_slot_3_assigned'), 'Empty');
  assert.equal(s.get('b', 'bridge_has_station'), '0');
  assert.equal(s.get('b', 'bridge_fire_modal_show'), '0');
  assert.equal(s.get('b', 'selected_ship_system'), 'none');
  assert.equal(s.get('b', 'selected_ship_department'), 'none');
});

test('shared characters can board, but editing a local mirror cannot authorize another ship', () => {
  const s = campaign();
  s.add('ship', 'Odyssey', {starship_player_selectable: 1});
  s.add('other', 'Enterprise', {starship_player_selectable: 1, starship_weapons_armed: 0});
  s.add('crew', 'Crew', {}, 'all');
  s.emit('ready');
  s.put('crew', {bridge_ship_id: 'other', bridge_has_ship: 1}, true);
  s.send('a', '!sta-bridge --state weapons --charid crew');
  assert.equal(s.get('other', 'starship_weapons_armed'), '0');
  s.send('a', '!sta-bridge --board --ship ship --charid crew');
  assert.equal(s.env.getBoardedShipId('crew'), 'ship');
  s.put('ship', {starship_player_selectable: 0}, true);
  assert.equal(s.get('crew', 'bridge_has_ship'), '0');
  assert.equal(s.env.getBoardedShipId('crew'), '');
  const ship = s.env.getObj('character', 'other');
  ship.set('archived', true);
  s.send('a', '!sta-bridge --board --ship other --charid crew');
  assert.equal(s.env.getBoardedShipId('crew'), '');
});

test('hidden Threat and unrevealed breakthroughs stay off player sheets, effects apply once', () => {
  const s = campaign();
  s.add('ctl', 'STA-Control', {
    gm_threat: 9, gm_hide_threat: 1, extask1_active: 1, extask1_name: 'Decode',
    extask1_bt1_note_public: 'Revealed', extask1_bt1_diff_delta: -1, extask1_difficulty: 2,
    extask1_bt2_note_public: 'Visible', extask1_bt2_note_always: 1
  });
  s.add('a', 'Ann', {pool_threat: 9, extask1_bt1_note_public: 'Old'}, 'a');
  s.emit('ready');
  assert.equal(s.get('a', 'pool_threat'), '0');
  assert.equal(s.get('a', 'extask1_bt1_note_public'), '');
  assert.equal(s.get('a', 'extask1_bt2_note_public'), 'Visible');
  s.put('ctl', {gm_hide_threat: 0, extask1_progress: 5}, true);
  assert.equal(s.get('a', 'pool_threat'), '9');
  assert.equal(s.get('a', 'extask1_bt1_note_public'), 'Revealed');
  s.send('a', '!sta-extask --applybt 1 1');
  assert.equal(s.get('ctl', 'extask1_difficulty'), '2');
  s.send('gm', '!sta-extask --applybt 1 1');
  s.send('gm', '!sta-extask --applybt 1 1');
  assert.equal(s.get('ctl', 'extask1_difficulty'), '1');
  s.send('gm', '!sta-extask --complete 1');
  assert.equal(s.get('a', 'extask1_name'), '');
  assert.equal(s.get('a', 'extask1_bt2_note_public'), '');
  assert.equal(s.get('a', 'extask1_difficulty'), '');
});
