const test = require('node:test');
const assert = require('node:assert/strict');
const {campaign, source} = require('./roll20');

test('Regenerate Shields button checks ownership, spends power once and updates both crew sheets', () => {
  const s = campaign();
  s.add('ctl', 'STA-Control', {gm_difficulty: 1, gm_comp_range: 1});
  s.add('ship', 'Odyssey', {
    sheet_type: 'starship', starship_player_selectable: 1, starship_reserve_power_available: 1,
    starship_shields_current: 4, starship_shields_max: 14, starship_sys_structure: 8,
    starship_dept_engineering: 3
  });
  s.add('alice', 'Alice', {control: 9, engineering: 4, roll_public: 1}, 'alice');
  s.add('bob', 'Bob', {}, 'bob');
  s.emit('ready');
  s.board('alice', 'ship', 3);
  s.board('bob', 'ship', 4);
  assert.equal(s.get('alice', 'bridge_station_is_me_ops'), '1');

  // Simulate Roll20 substituting the officer's attributes and a non-default difficulty.
  const buttons = source('sheet.html').match(/<button\b[^>]*\bname="roll_bridge_ops_regenshields"[^>]*>/g);
  assert.equal(buttons?.length, 1);
  assert.match(buttons[0], /\btype="roll"/);
  const value = buttons[0].match(/\bvalue="([^"]+)"/)[1];
  const difficulty = /\?\{[^|}]+\|\}/;
  assert.match(value, difficulty);
  const command = value
    .replace(/@\{(\w+)\}/g, (_, key) => key === 'character_id' ? 'alice' : s.get('alice', key))
    .replace(difficulty, '3');
  assert.match(s.send('bob', command), /cannot act as that officer/);
  assert.equal(s.rolls.length, 0);
  assert.equal(s.get('ship', 'starship_reserve_power_available'), '1');
  assert.equal(s.get('ship', 'starship_shields_current'), '4');

  const result = s.send('alice', command, 6, 12, 8);
  assert.match(result, /character=Alice.*target=13.*difficulty=3.*assistdie=8.*successes=3.*result=PASS/);
  assert.deepEqual(s.rolls, [[6, 12, 8]]);
  assert.equal(s.get('ship', 'starship_reserve_power_available'), '0');
  assert.equal(s.get('ship', 'starship_shields_current'), '7');
  for (const id of ['alice', 'bob']) {
    assert.equal(s.get(id, 'bridge_ship_reserve_power'), '0');
    assert.equal(s.get(id, 'bridge_ship_shields_current'), '7');
  }
  assert.match(s.send('alice', command), /Reserve Power is unavailable/);
  assert.equal(s.rolls.length, 0);
  assert.equal(s.get('ship', 'starship_shields_current'), '7');
});
