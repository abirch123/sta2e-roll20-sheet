// Run against the extracted release, or build a fresh copy for standalone checks.
const {runBrowsers} = require('./browsers');
const assert = require('node:assert/strict');
const {execFileSync} = require('node:child_process');
const {mkdtempSync,rmSync} = require('node:fs');
const {tmpdir} = require('node:os');
const {join} = require('node:path');
const {pathToFileURL} = require('node:url');

async function check(browser,engine,folder,scratch) {
  const page=await browser.newPage({offline:true,viewport:{width:920,height:760}});
  const errors=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('request',r=>{if(/^https?:/.test(r.url()))errors.push(r.url());});
  page.setDefaultTimeout(8000);
  await page.goto(pathToFileURL(join(folder,'STA2e-Companion.html')).href);
  const el=s=>page.locator(s);
  const attr=key=>el('[name="attr_'+key+'"]:visible').first();
  const tab=key=>el('label[for="sta_type_'+key+'"]').click();
  const close=()=>el('#dice .close').click();
  async function roll(action,count) {
    await el('[name="act_sta_'+action+'"]').click();
    const macro=await el('#macro').inputValue();
    assert.match(macro,/^(\/w gm )?&\{template:default\}/);
    assert.equal((macro.match(/\[\[1d20\]\]/g)||[]).length,count);
    return macro;
  }
  async function score(faces) {
    await el('#faces').fill(faces);
    await el('#score button').click();
    return el('#result').innerText();
  }
  assert.deepEqual(errors,[]);
  await attr('character_name').fill('Lt. Vale');
  await attr('control').fill('10');
  await attr('roll_focused').check();
  await attr('sta_dice').selectOption('3');
  const macro=await roll('task',3);
  assert.match(macro,/^\/w gm .*Lt. Vale.*Target=12.*Focus=Focused/);
  assert.match(await score('2 20 21'),/exactly 3/);
  assert.match(await score('2 20 8'),/PASS.*Successes 3.*Complications 1.*Momentum 2/);
  await el('#copy').click();
  await page.waitForFunction(()=>/Copied|Ctrl/.test(document.querySelector('#copy-status').textContent));
  await close();
  await attr('roll_public').check();
  await tab('supporting');
  await attr('support_purpose').fill('Relief officer');
  assert.match(await roll('assist',1),/^&\{template:default\}/);
  assert.match(await score('2'),/ASSIST.*Successes 2/);
  await close();
  await el('label[for="sheet_extask_show"]').click();
  await attr('sta_ext_name').fill('Analysis');
  await attr('sta_ext_resistance').fill('1');
  assert.match(await roll('extended',3),/Analysis.*Resistance=1/);
  assert.match(await score('1,8,19'),/Impact 1/);
  await close();
  await page.reload();
  assert.equal(await attr('support_purpose').inputValue(),'Relief officer');
  assert.equal(await attr('sta_dice').inputValue(),'3');
  assert.ok(await attr('roll_focused').isChecked());
  const exported=page.waitForEvent('download');
  await el('#export').click();
  const backup=join(scratch,'backup.json');
  await (await exported).saveAs(backup);
  await el('#new').click();
  assert.ok(await el('#sta_type_character').isChecked());
  assert.equal(await attr('character_name').inputValue(),'');
  assert.equal(await attr('control').inputValue(),'8');
  assert.equal(await attr('sta_dice').inputValue(),'2');
  assert.ok(!await attr('roll_focused').isChecked());
  await tab('starship');
  await attr('starship_name').fill('Test ship');
  await attr('starship_sys_structure').fill('8');
  await attr('starship_dept_security').fill('2');
  assert.equal(await attr('starship_shields_max').inputValue(),'14');
  await attr('sta_ship_system').selectOption('structure');
  await attr('sta_ship_department').selectOption('security');
  assert.match(await roll('ship',2),/Test ship.*Target=10/);
  await el('#local').click();
  assert.match(await el('#result').innerText(),/Local dice.*Successes/);
  await close();
  await roll('ship_assist',1);
  await close();
  await el('#open').setInputFiles(backup);
  await page.waitForFunction(()=>document.querySelector('#records').options.length===3);
  assert.equal(await attr('character_name').inputValue(),'Lt. Vale');
  await attr('character_name').fill('Copy');
  await el('#records').selectOption('0');
  assert.equal(await attr('character_name').inputValue(),'Lt. Vale');
  await el('#records').selectOption('1');
  assert.equal(await attr('starship_name').inputValue(),'Test ship');
  await el('#open').setInputFiles({name:'invalid.json',mimeType:'application/json',
    buffer:Buffer.from('{"format":"sta2e.companion.v1","attrs":[]}')});
  await page.waitForFunction(()=>document.getElementById('status').textContent.includes('Import failed'));
  assert.equal(await el('#records option').count(),3);
  assert.equal(await attr('starship_name').inputValue(),'Test ship');
  await el('#new').click();
  await tab('npc');
  for(const tier of ['minor','notable','major']) {
    await el('label[for="sta_npc_tier_'+tier+'"]').click();
    await roll('npc_'+tier,2);
    await close();
  }
  for(const width of [600,760,920,1240]) {
    await page.setViewportSize({width,height:760});
    for(const name of ['character','talents','supporting','starship','npc','gm']) {
      await tab(name);
      assert.equal(await el('.sheet-type-content:visible').count(),1);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width,name+' at '+width);
    }
  }
  assert.deepEqual(errors,[]);
  console.log(engine+' passed offline rolls, saved records, backup/restore and all tab widths');
}

async function main() {
  const scratch=mkdtempSync(join(tmpdir(),'sta-companion-'));
  const folder=process.env.STA_COMPANION_DIR || scratch;
  try {
    if (!process.env.STA_COMPANION_DIR) {
      execFileSync('python3',[join(__dirname,'../scripts/package.py'),'--out',folder,'--version','check']);
      execFileSync('python3',['-m','zipfile','-e',join(folder,'STA2e-Roll20-Free-Plus-check.zip'),folder]);
    }
    await runBrowsers((browser,engine)=>check(browser,engine,folder,scratch));
  } finally { rmSync(scratch,{recursive:true,force:true}); }
}
main().catch(error=>{console.error(error);process.exitCode=1;});
