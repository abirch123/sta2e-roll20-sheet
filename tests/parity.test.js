// The release runner supplies the extracted Free-Plus worker. For standalone
// Node runs, use the same generator in memory without writing a release.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {readFileSync} = require('node:fs');
const {join} = require('node:path');
const {campaign, worker} = require('./roll20');

const standard = process.env.STA_STANDARD_DIR
  ? readFileSync(join(process.env.STA_STANDARD_DIR, 'sheet.html'), 'utf8')
  : execFileSync('python3', ['-B', '-c',
    "import package, sys; sys.stdout.buffer.write(package.build_editions('check')['Free-Plus']['standard-source/sheet.html'])"
  ], {cwd: join(__dirname, '../scripts'), encoding: 'utf8', maxBuffer: 3000000});

// Check each implementation against explicit outcomes so a shared error also fails.
const cases = [
  ['natural 1 at difficulty zero', {dice: [1, 20], difficulty: 0},
    {result: 'PASS', successes: 2, complications: 1, momentum: 2}],
  ['unfocused department roll', {dice: [4, 14]},
    {result: 'FAIL', successes: 1, complications: 0, momentum: 0}],
  ['five dice at focus, target and complication boundaries', {dice: [4, 13, 14, 17, 18], focus: 1},
    {result: 'PASS', successes: 3, complications: 1, momentum: 1}],
  ['one focused assist die', {action: 'assist', dice: [4], focus: 1},
    {result: 'ASSIST', successes: 2, complications: 0}],
  ['extended task overrides difficulty and has minimum impact', {action: 'extended', dice: [13, 19]},
    {result: 'PASS', successes: 1, complications: 1, momentum: 0, impact: 1}],
  ['failed extended task has no impact', {action: 'extended', dice: [14, 20]},
    {result: 'FAIL', successes: 0, complications: 1, momentum: 0, impact: 0}]
];

for (const [name, {action = 'task', dice, difficulty = 2, focus = 0}, expected] of cases) {
  test('Free-Plus and Pro-Elite agree on ' + name, () => {
    const officer = {control: '9', engineering: '4', roll_focused: String(focus), roll_public: '1'};
    const w = worker({
      ...officer, selected_attribute: 'control', selected_department: 'engineering',
      sta_dice: String(dice.length), sta_difficulty: String(difficulty), sta_comp_range: '3',
      sta_ext_difficulty: '1', sta_ext_resistance: '5',
      sta_enhanced: '1' // A saved Pro setting must never disable the Free-Plus worker.
    }, [...dice], standard);
    w.emit('clicked:sta_' + action);
    assert.equal(w.rolls.length, 1);
    const {macro, totals} = w.rolls[0];
    assert.match(macro, /\{\{target=13\}\}/);
    assert.equal((macro.match(/\[\[1d20\]\]/g) || []).length, dice.length);
    assert.deepEqual({...totals}, expected);

    const s = campaign();
    s.add('ctl', 'STA-Control', {gm_difficulty: difficulty, gm_comp_range: 3,
      extask1_active: 1, extask1_difficulty: 1, extask1_resistance: 5});
    s.add('pc', 'Officer', officer, 'player');
    s.emit('ready');
    const flags = {assist: '--assist 1', extended: '--extask 1', task: '--bonus ' + (dice.length - 2)};
    const output = s.send('player', '!sta2d20-pair --charid pc --attr control --dept engineering ' + flags[action], ...dice);
    assert.deepEqual(s.rolls, [dice], output);
    for (const [key, value] of Object.entries({target: 13, momentum: '', ...expected})) {
      assert.ok(output.includes('{{' + key + '=' + value + '}}'), key + ' in ' + output);
    }
  });
}
