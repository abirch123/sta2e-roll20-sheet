// Test the actual release command, including archive boundaries and safe reruns.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, unlinkSync} = require('node:fs');
const {join} = require('node:path');
const {tmpdir} = require('node:os');
const source = name => readFileSync(join(__dirname, '../src', name), 'utf8');

test('one command builds two isolated and reproducible editions without replacing other releases', t => {
  const folder=mkdtempSync(join(tmpdir(),'sta-packages-'));
  t.after(()=>rmSync(folder,{recursive:true,force:true}));
  const build=version=>execFileSync('python3',[join(__dirname,'../scripts/package.py'),
    '--version',version,'--out',folder],{stdio:'pipe'});
  const free='STA2e-Roll20-Free-Plus-rc1.zip', pro='STA2e-Roll20-Pro-Elite-rc1.zip';
  build('rc1');
  assert.deepEqual(readdirSync(folder).sort(),[free,pro]);
  const read=(archive,path)=>execFileSync('python3',['-c',
    'import sys,zipfile; z=zipfile.ZipFile(sys.argv[1]); sys.stdout.buffer.write(z.read(sys.argv[2]) if len(sys.argv)>2 else "\\n".join(z.namelist()).encode())',
    join(folder,archive),...(path?[path]:[])],{encoding:'utf8',maxBuffer:3000000});
  const guides=['docs/api-commands.md','docs/character-types.md','docs/gm-guide.md','docs/roll20-setup.md'];
  for (const archive of [free, pro]) {
    for (const guide of ['LICENSE',...guides]) assert.equal(read(archive,guide),readFileSync(join(__dirname,'..',guide),'utf8'));
  }
  assert.deepEqual(read(pro).split('\n').sort(), ['LICENSE','START-HERE.txt',...guides,'src/api-script.js','src/sheet.css','src/sheet.html']);
  assert.deepEqual(read(free).split('\n').sort(),['LICENSE','Roll20-Macros.txt','STA2e-Companion.html','START-HERE.txt',...guides,
    'standard-source/sheet.css','standard-source/sheet.html']);
  for (const archive of [free, pro]) assert.match(read(archive,'START-HERE.txt'), /\nRelease rc1\n$/);
  for(const name of ['sheet.html','sheet.css','api-script.js']) assert.equal(read(pro,'src/'+name),source(name));
  const standard=read(free,'standard-source/sheet.html');
  const page=read(free,'STA2e-Companion.html');
  for(const markup of [standard,page.split('<body>')[1].split('</body>')[0]]){
    assert.doesNotMatch(markup,/!sta[-2]|name="attr_sta_enhanced"|name="roll_|type="roll"|STA-Control/);
    assert.equal((markup.match(/name="act_sta_/g)||[]).length,8);
    assert.equal((markup.match(/class="sheet-tab sheet-tab-/g)||[]).length,6);
    const ids=new Set(Array.from(markup.matchAll(/\sid="([^"]+)"/g),m=>m[1]));
    for (const link of markup.matchAll(/(?:for="|href="#)([^"]+)"/g)) assert.ok(ids.has(link[1]),link[1]);
  }
  assert.match(standard,/<rolltemplate class="sheet-rolltemplate-stanative">/);
  assert.ok(page.includes(standard.split('<rolltemplate')[0]));
  assert.ok(page.includes(source('sheet.css')));
  assert.doesNotMatch(page,/<(?:script|img)[^>]*\ssrc=|<!--(?:HOST|APP|SHEET|CSS|VERSION|WORKER)-->/i);
  const lines=read(free,'Roll20-Macros.txt').split('\n').filter(line=>line.startsWith('&{template:default}'));
  assert.deepEqual(lines.map(line=>(line.match(/\[\[1d20\]\]/g)||[]).length),[2,3,4,5,1]);
  build('rc1');
  assert.throws(()=>build('../escape'),/release label/);
  unlinkSync(join(folder,free));
  writeFileSync(join(folder,pro),'previous release');
  assert.throws(()=>build('rc1'),/already exists/);
  assert.deepEqual(readdirSync(folder),[pro]);
  assert.equal(readFileSync(join(folder,pro),'utf8'),'previous release');
});
