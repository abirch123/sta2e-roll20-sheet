const {test} = require('node:test');
const assert = require('node:assert/strict');
const {campaign, source} = require('./roll20');

const pair = '!sta2d20-pair --charid a --attr control --dept command';

function game(fields) {
  const s = campaign();
  s.add('ctl', 'STA-Control', {});
  s.add('a', 'Officer', {roll_focused: 1, roll_public: 1, ...fields}, 'a');
  s.emit('ready');
  return s;
}

test('an edited Control and untouched Command give target 12 and double a focused 2', () => {
  const s = game({control: 10});
  // Roll20 can report zero for a missing attribute shared with blank NPC fields.
  s.env.getAttrByName = (id, name) => s.get(id, name) ?? '0';
  const card = s.send('a', pair, 2, 13);
  assert.match(card, /control \(10\).*command \(2\).*target=12\}.*difficulty=1\}.*successes=2\}/);
  assert.equal(s.get('a', 'command'), undefined);
});

test('all untouched officer ratings match the defaults in the personnel file', () => {
  const s = game({sheet_type: 'talents'});
  const html = source('sheet.html');
  const {attrs} = s.env.getSheetStats('a');
  assert.equal(Object.keys(attrs).length, 12);
  for (const [name, rating] of Object.entries(attrs)) {
    const input = html.match(new RegExp('<input[^>]*name="attr_' + name + '"[^>]*>'))[0];
    assert.equal(String(rating), input.match(/value="(\d+)"/)[1], name);
  }
});

test('bridge rolls use a supporting officer’s untouched ratings and edited zeroes', () => {
  const s = game({sheet_type: 'supporting'});
  s.add('s', 'Demo', {sheet_type: 'starship', starship_player_selectable: 1,
    starship_sys_sensors: 7, starship_dept_science: 3});
  s.board('a', 's', 4);
  const sweep = () => s.send('a', '!sta-ship-action --shipid s --charid a --action sensors_sensor_sweep', 4, 15, 15);
  assert.match(sweep(), /reason \(8\).*science \(4\).*target=12\}.*successes=2\}/);
  s.put('a', {science: 0});
  assert.match(sweep(), /reason \(8\).*science \(0\).*target=8\}.*successes=1\}/);
});

test('explicit zeroes and unfilled NPC stats do not inherit officer ratings', () => {
  const s = game({sheet_type: 'character', control: 0, command: 0});
  s.put('ctl', {gm_difficulty: 0});
  assert.match(s.send('a', pair, 8, 9), /target=0\}.*difficulty=0\}/);
  s.add('n', 'Rival', {sheet_type: 'npc', control: 7});
  const npc = '!sta2d20-pair --charid n --attr control --dept command --npcdice 2';
  assert.match(s.send('gm', npc, 8, 9), /control \(7\).*command \(0\).*target=7\}/);
});
