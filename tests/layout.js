// Check the in-game sheet markup and styles without a server or a Roll20 login.
const {runBrowsers} = require('./browsers');
const assert = require('node:assert/strict');
const {source} = require('./roll20');

async function checkLayout(browser, engine) {
  const page = await browser.newPage({offline:true});
  const html = source('sheet.html').split('<rolltemplate')[0];
  // Simulate host form defaults that can widen labels and numeric fields.
  const hostCSS = `
    body { margin: 0; font: 14px/20px Arial; }
    h1, h2, h3 { line-height: 40px; }
    input, select, textarea { font: 13px Arial; }
    .charsheet label { display: block; width: 100%; margin-bottom: 5px; }
    .charsheet input[type="number"] { width: 4em; padding: 4px 6px; }
  `;
  await page.setContent('<style>' + hostCSS +
    source('sheet.css') + '</style><div class="charsheet">' + html + '</div>');
  await page.evaluate(()=>{
    for(const key of ['bridge_has_ship','bridge_has_station','bridge_station_is_me_tactical',
      'bridge_slot_1_enabled','show_extasks','extask1_active','bridge_avail_1_show',
      'bridge_fire_tgt_1_show','bridge_fire_wpn_1_show']) {
      document.querySelector('[name="attr_'+key+'"]').checked=true;
    }
  });
  for (const width of [920,760,600]) {
    await page.setViewportSize({width,height:620});
    for(const enhanced of [false,true]){
      await page.evaluate(enhanced=>{
        const visible=el=>el.offsetWidth && el.offsetHeight && getComputedStyle(el).visibility==='visible';
        const shown=selector=>Array.from(document.querySelectorAll(selector)).filter(visible);
        document.querySelector('[name="attr_sta_enhanced"]').checked=enhanced;
        for(const tab of document.querySelectorAll('.sheet-tab')) {
          tab.checked=true;
          const check=(ok,issue)=>{ if(!ok) throw Error([innerWidth,tab.value,enhanced,issue].join(' ')); };
          const fits=(inner,outer)=>inner.left>=outer.left-1 && inner.right<=outer.right+1;
          const textFits=(el,container)=>{
            const text=document.createRange();
            text.selectNodeContents(el);
            return fits(text.getBoundingClientRect(),container.getBoundingClientRect());
          };
          check(shown('.sheet-type-content').length===1,'tab visibility');
          check(document.documentElement.scrollWidth<=innerWidth,'horizontal overflow');
          const tabs=shown('.sheet-type-selector > label');
          check(tabs.length>1 && tabs[0].offsetTop===tabs[1].offsetTop,'tab labels force single-column layout');
          for(const label of tabs){
            const selector=label.parentElement;
            check(fits(label.getBoundingClientRect(),selector.getBoundingClientRect()) &&
              textFits(label.firstElementChild,label),'clipped tab label '+label.textContent);
          }
          if(tab.value==='gm'){
            for(const group of shown('#sheet-gm-controls .sheet-gm-pick')){
              check(group.scrollWidth<=group.clientWidth+1,'GM options require horizontal scrolling');
              for(const label of group.querySelectorAll('.sheet-gm-pick-tile')){
                check(textFits(label.lastElementChild,label),'clipped GM option '+label.textContent);
              }
            }
            for(const field of shown('#sheet-gm-controls .sheet-gm-field > input[type="number"]')){
              check(fits(field.getBoundingClientRect(),field.parentElement.getBoundingClientRect()),
                'GM numeric field overflows '+field.name);
            }
          }
          if(tab.value==='starship' && innerWidth>=900){
            const plot=document.querySelector('#sheet-starship-bridge .sheet-bridge-visual');
            const config=document.querySelector('#sheet_bridge_configure');
            config.checked=true;
            const bounds=plot.getBoundingClientRect();
            const seats=shown('.sheet-bridge-station');
            check(seats.length===13,'incomplete bridge layout');
            for(const seat of seats){
              const rect=seat.getBoundingClientRect();
              check(fits(rect,bounds) && rect.bottom<=bounds.bottom,'bridge station outside plot');
            }
            config.checked=false;
          }
          const mods=shown('button[value^="!"]').length;
          const local=shown('button[name^="act_sta_"]').length;
          check(enhanced ? mods>0 && !local : !mods,'wrong mode');
          if(tab.value==='character'){
            const portrait=document.querySelector('#sheet-character-core .sheet-avatar-img');
            check(!visible(portrait) && visible(portrait.parentElement),'missing portrait fallback');
            portrait.src='data:image/gif;base64,R0lGODlhAQABAAD/ACwAAAAAAQABAAACADs=';
            check(visible(portrait),'real portrait hidden');
            portrait.removeAttribute('src');
            const roll=shown('.sheet-roll-row--mods-rollbuttons > button')[0];
            const consolePanel=document.querySelector('#sheet-character-rollconsole');
            consolePanel.scrollIntoView({block:'start'});
            if(innerWidth>=760){
              check(roll.getBoundingClientRect().bottom<=490,'primary roll needs extra scrolling');
            }
            const dice=shown('.sheet-rollconsole-panel--mods .sheet-buy-dice')[0];
            if(enhanced) check(roll.getBoundingClientRect().bottom<=dice.getBoundingClientRect().top,
              'roll hidden behind extra dice');
          }
          if(enhanced && tab.value==='character'){
            const target=document.querySelector('#sheet-character-stationactions');
            const rail=document.querySelector('.sheet-sheet-jump-rail');
            check(visible(target),'missing station section');
            const override=shown('.sheet-rollconsole-grid .sheet-bridge-override')[0];
            const talents=shown('.sheet-rollconsole-panel--talents')[0];
            check(override.getBoundingClientRect().bottom<=talents.getBoundingClientRect().top,
              'station override split from actions');
            const heading=shown('#sheet-character-stationactions h3')[0];
            for(const offset of ['', '0px']){
              target.style.scrollMarginTop=offset;
              target.scrollIntoView({block:'start'});
              check(heading.getBoundingClientRect().top>=rail.getBoundingClientRect().bottom,
                'station heading hidden behind navigation at scroll margin '+offset);
            }
            target.style.scrollMarginTop='';
            const action=shown('#sheet-character-stationactions button')[0];
            check(parseFloat(getComputedStyle(action).fontSize)>=12 && action.offsetHeight>=24,
              'station action too small '+action.name);
          }
          if(enhanced) continue;
          if(['character','supporting'].includes(tab.value)){
            check(local===3,'missing native actions');
            const actions=shown('.sheet-roll-mods-center-actions')[0].getBoundingClientRect();
            for(const el of shown('.sheet-roll-visibility-label')) {
              check(el.getBoundingClientRect().bottom<=actions.top,'roll labels overlap');
            }
          }
          if(tab.value==='starship') check(local===2,'missing ship rolls');
          if(tab.value==='npc') check(local===1,'missing NPC roll');
        }
      },enhanced);
    }
    for(const [enhanced,selector] of [[false,'button[name="act_sta_task"]'],
      [true,'#sheet-character-stationactions button.sheet-bridge-action-btn:visible']]){
      await page.evaluate(enhanced=>{
        document.querySelector('.sheet-tab-character').checked=true;
        document.querySelector('[name="attr_sta_enhanced"]').checked=enhanced;
      },enhanced);
      const button=page.locator('.sheet-type-character '+selector).first();
      const bounds=await button.boundingBox();
      assert.ok(bounds && bounds.x>=0 && bounds.x+bounds.width<=width && bounds.height>=24,
        selector+' clipped or shorter than 24px at '+width);
      await button.click({trial:true,timeout:8000});
    }
    for(const [toggle,card] of [['bridge_show_picker','bridge-picker-modal'],['bridge_fire_modal_show','fire-modal']]) {
      await page.evaluate(key=>{
        document.querySelector('.sheet-tab-character').checked=true;
        document.querySelector('#sheet-character-rollconsole').scrollIntoView();
        document.querySelector('[name="attr_'+key+'"]').checked=true;
      },toggle);
      const el=page.locator('.sheet-'+card);
      const bounds=await el.boundingBox();
      assert.ok(bounds && bounds.y>=0 && bounds.y+bounds.height<=620,card+' out of view at '+width);
      await el.locator('label[class$="-close"]').click({timeout:8000});
      assert.ok(await el.isHidden(),card+' did not close');
    }
    console.log(engine+' passed all tabs, both modes and both dialogs at '+width+'px');
  }
}

runBrowsers(checkLayout).catch(error=>{console.error(error);process.exitCode=1;});
