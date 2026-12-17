const {test} = require('node:test');
const assert = require('node:assert/strict');
const {campaign,worker,source} = require('./roll20');

const ship = {
  sheet_type:'starship', starship_player_selectable:1, starship_scale:4,
  starship_sys_structure:8, starship_dept_engineering:3, starship_dept_science:3,
  starship_sys_sensors:7, starship_sys_engines:8, starship_sys_weapons:8, starship_dept_security:2,
  starship_shields_max:14, starship_shields_current:14, starship_shields_raised:1,
  starship_resistance:3, starship_reserve_power_available:1, starship_weapons_armed:1,
  starship_weapon1_name:'Test', starship_weapon1_damage:6, starship_weapon1_type:'energy'
};
const officer = {control:9, presence:8, reason:8, daring:8, engineering:4, command:3,
  conn:2, science:3, security:3, roll_focused:0, roll_public:1};

function game(slot) {
  const s = campaign();
  s.add('ctl','STA-Control',{gm_momentum:0,gm_threat:2,gm_difficulty:2,gm_comp_range:1});
  s.add('s','Demo',ship);
  s.add('a','Officer A',officer,'a');
  s.add('b','Officer B',{...officer,reason:6,science:2,presence:6},'b');
  s.env.createObj('player',{id:'a',displayname:'Player A'});
  s.env.createObj('player',{id:'b',displayname:'Player B'});
  s.emit('ready');
  if (slot) s.board('a','s',slot);
  s.act = (action,...dice) => s.send('a','!sta-ship-action --shipid s --charid a --action '+action,...dice);
  return s;
}

const pair = '!sta2d20-pair --charid a --attr control --dept engineering';
const damage = '!sta-damage --shipid s --system sensors --amount ';

test('the install check sends one private target-12 card and leaves pools alone',()=>{
  const s = game();
  const card = s.send('gm','!sta2d20-test --attr 9 --dept 3',1,14);
  assert.deepEqual(s.rolls, [[1,14]]);
  assert.equal(s.messages.length,1);
  assert.match(card,/^\/w "gm" &\{template:sta\}.*title=DEBUG TEMPLATE.*target=12.*die1=1\}.*die2=14\}.*successes=2\}/);
  assert.equal(s.get('ctl','gm_momentum'),'0');
  assert.equal(s.get('ctl','gm_threat'),'2');
});

test('fresh campaign explains missing tracker, then character and station agree on focus and privacy',()=>{
  const fresh=campaign();
  fresh.add('a','Officer A',officer,'a');
  assert.match(fresh.send('a',pair),/STA-Control/);
  const s=game(3);
  for (const run of [()=>s.send('a',pair,3,19),()=>s.act('ops_regain_power --diff 2',3,19)]) {
    assert.match(run(),/successes=1.*result=FAIL/);
    assert.equal(s.messages.filter(x=>x.startsWith('&{template:sta}')).length,1);
  }
  s.put('a',{roll_focused:1,roll_public:0});
  assert.match(s.act('ops_regain_power',3,19),/difficulty=2.*successes=2.*result=PASS/);
  assert.ok(s.messages.every(x=>x.startsWith('/w ')));
  assert.equal(s.get('s','starship_ops_regain_power_attempts'),'2');
});

test('duplicate Sensors and XO use the acting PC, not a role alias',()=>{
  const s=game(4);
  s.put('s',{starship_bridge_slot_6_role:'sensors',starship_bridge_slot_6_enabled:1},true);
  s.board('b','s',6);
  s.put('a',{bonus_dice:1});
  const cmd='!sta-ship-action --shipid s --charid b --action sensors_sensor_sweep';
  assert.match(s.send('b',cmd,4,18,8),/character=Officer B.*target=8\}/);
  assert.equal(s.get('a','bonus_dice'),'1');
  s.send('a','!sta-bridge --unclaim --charid a');
  assert.match(s.send('b',cmd,4,18,8),/character=Officer B/);
  s.board('a','s',7);
  s.board('b','s',8);
  assert.match(s.send('b','!sta-ship-action --shipid s --charid b --action cmd_rally',2,10),/character=Officer B.*station=XO.*target=9/);
});

test('non-owners and non-GMs cannot change other PCs, ship resources, tasks or scene',()=>{
  const s=game(3);
  s.put('ctl',{extask1_active:1,extask1_progress:2});
  s.put('s',{starship_shields_current:6});
  for(const cmd of [pair,'!sta-bridge --disembark --charid a','!sta-extask --clear 1',
    '!sta-ship-action --shipid s --action ops_regenerate_shields --charid a',
    '!sta-new-scene --shipid s',damage+'9','!sta-pool --type mom --delta 1 --charid b']) {
    s.send('b',cmd);
    assert.equal(s.rolls.length,0);
  }
  assert.equal(s.get('ctl','extask1_progress'),'2');
  assert.equal(s.get('ctl','gm_momentum'),'0');
  assert.equal(s.get('s','starship_reserve_power_available'),'1');
  assert.equal(s.get('s','starship_shields_current'),'6');
  assert.equal(s.env.getBridgeRoleForPC('s','a'),'ops');
});

test('cancelled rolls leave power, bonuses, Threat and Momentum unchanged',()=>{
  const s=game(3);
  s.put('a',{buy_die3:'mom'});
  s.put('s',{starship_shields_current:4});
  assert.match(s.act('ops_regenerate_shields'),/Momentum/);
  assert.equal(s.get('s','starship_reserve_power_available'),'1');
  s.board('a','s',2);
  s.put('s',{starship_weapon1_type:'torpedo',starship_tactical_calibrate_weapons_ready:1,starship_tactical_targeting_solution_ready:1});
  assert.match(s.act('tactical_fire --weapon 1'),/Momentum/);
  assert.equal(s.get('s','starship_tactical_calibrate_weapons_ready'),'1');
  assert.equal(s.get('s','starship_tactical_targeting_solution_ready'),'1');
  assert.equal(s.get('ctl','gm_threat'),'2');
  assert.equal(s.get('a','buy_die3'),'mom');
});

test('Override Fire selects a target first and the GM confirms exactly one hit',()=>{
  const s=game(3);
  s.add('target','Target',{...ship,starship_visible_to_players:1});
  s.act('tactical_fire --override 1');
  assert.equal(s.get('a','bridge_fire_modal_show'),'1');
  assert.match(s.act('tactical_fire --weapon 1 --targetslot 0 --fireoverride 1'),/target/i);
  const output=s.act('tactical_fire --weapon 1 --targetslot 1 --fireoverride 1',1,1,5);
  assert.match(output,/difficulty=3/);
  const key=output.match(/!sta-damage --hit (\d+)/)?.[1];
  assert.ok(key,output);
  const cmd='!sta-damage --hit '+key;
  s.send('a',cmd);
  assert.equal(s.get('target','starship_shields_current'),'14');
  s.send('gm',cmd);
  assert.equal(s.get('target','starship_shields_current'),'10');
  assert.match(s.send('gm',cmd),/expired|already/);
});

test('opposed attack sends a single-use defense to the defending officer',()=>{
  const s=game(12);
  s.put('s',{starship_conn_evasive_active:1});
  s.add('enemy','Enemy',{...ship,starship_control_mode:'npc',starship_player_selectable:0,starship_npc_crew_quality:'basic'});
  const out=s.send('gm','!sta-ship-action --shipid enemy --action tactical_fire --weapon 1 --targetid s');
  assert.match(out,/\/w "Player A".*Roll Defense/);
  const action=out.match(/!sta-ship-action --shipid s --action defend_evasive [^)]+/)?.[0];
  assert.ok(action,out);
  s.send('b',action);
  assert.equal(s.rolls.length,0);
  assert.match(s.send('a',action,1,2,4,18,19,10),/DEFENSE/);
  assert.equal(s.rolls.length,2);
  s.send('a',action);
  assert.equal(s.rolls.length,0);
});

test('thresholds use strict crossings, not repeated checks on healing; hits break existing patches',()=>{
  const s=game(3);
  s.put('s',{starship_shields_max:12,starship_shields_current:12,starship_shaken:0,
    starship_breach_sensors_patched:1,starship_breach_sensors:1});
  s.send('gm',damage+'9');
  assert.equal(s.get('s','starship_shields_current'),'6');
  assert.equal(s.get('s','starship_shaken'),'0');
  s.put('s',{starship_shields_current:12},true);
  assert.equal(s.get('s','starship_shaken'),'0');
  s.send('gm',damage+'13');
  assert.equal(s.get('s','starship_shaken'),'1');
  assert.equal(s.get('s','starship_breach_sensors'),'2');
  assert.equal(s.get('s','starship_breach_sensors_patched'),'0');
  assert.equal(s.get('s','starship_breach_sensors_destroyed'),'1');
  assert.equal(s.get('a','bridge_ship_shields_current'),'2');
  s.send('gm',damage+'3 --qualities Piercing');
  assert.equal(s.get('s','starship_breach_sensors'),'3');
  s.send('gm',damage+'1 --qualities High Yield');
  assert.equal(s.get('s','starship_critical_damage'),'1');
  assert.match(s.act('ops_regain_power'),/Critical/);
  s.send('gm',damage+'1');
  assert.equal(s.get('s','starship_destroyed'),'1');
});

test('repairs retain breach counts, clear active repairs, restore shields only to maximum',()=>{
  const s=game(3);
  assert.match(s.act('ops_damage_control'),/Select a damaged/);
  s.put('s',{starship_breach_engines:2,starship_scale:5,starship_repairing_engines:1,
    starship_repair_target_system:'engines',starship_shields_current:13});
  assert.match(s.act('ops_damage_control',1,1),/difficulty=3/);
  assert.equal(s.get('s','starship_breach_engines_patched'),'1');
  assert.equal(s.get('s','starship_breach_engines'),'2');
  assert.equal(s.get('s','starship_repairing_engines'),'0');
  s.act('ops_regenerate_shields',1,4,1);
  assert.equal(s.get('s','starship_shields_current'),'14');
  assert.equal(s.get('s','starship_reserve_power_available'),'0');
  s.act('ops_regain_power',3,19);
  assert.deepEqual(s.rolls,[[3,19]]);
  assert.equal(s.get('s','starship_reserve_power_available'),'1');
  assert.match(s.act('ops_transport'),/Lower shields/);
  s.put('s',{starship_uses_hull_plating:1});
  assert.match(s.act('ops_transport',3,5,2),/assistdie=2/);
});

test('range, difficulty 0 and complication overrides, one-use boost and scene reset',()=>{
  const s=game(3);
  s.act('ops_reroute_power --system sensors');
  assert.equal(s.get('s','starship_boost_ready'),'sensors');
  s.board('a','s',4);
  s.put('s',{starship_target_range_zone:'Long',starship_roll_comp_range:3});
  assert.match(s.act('sensors_sensor_sweep',3,17,18),/difficulty=3.*assistdie=1.*complications=2/);
  assert.equal(s.get('s','starship_boost_ready'),'');
  s.put('s',{starship_roll_difficulty:0,starship_shields_max:0,starship_shields_current:1});
  assert.match(s.act('sensors_sensor_sweep',18,18,1),/difficulty=0.*successes=0.*complications=2/);
  s.send('gm','!sta-new-scene --shipid s --confirm no');
  assert.equal(s.get('s','starship_shields_current'),'1');
  s.send('gm','!sta-new-scene --shipid s');
  assert.equal(s.get('s','starship_shields_current'),'8');
  assert.equal(s.get('s','starship_roll_difficulty'),'');
  assert.equal(s.get('s','starship_reserve_power_available'),'1');
});

test('only a prepared, legal attempt uses power and produces reciprocal collision hits',()=>{
  const s=game(12);
  s.add('t','Opponent',{...ship,starship_visible_to_players:1});
  assert.match(s.act('conn_warp'),/Prepare/);
  s.send('a','!sta-prepare --charid a --for warp');
  s.act('conn_warp',5,6,8);
  assert.equal(s.get('s','starship_conn_prepare_for_warp'),'0');
  s.send('gm','!sta-new-scene --shipid s');
  s.send('a','!sta-prepare --charid a --for ram');
  s.put('s',{starship_target_range_zone:'Long',starship_primary_target:'Opponent'});
  assert.match(s.act('conn_ram'),/Close range/);
  assert.equal(s.get('s','starship_reserve_power_available'),'1');
  s.put('s',{starship_target_range_zone:'Close'});
  s.act('conn_ram',1,2,3);
  assert.equal(s.get('s','starship_reserve_power_available'),'0');
  assert.equal(s.get('s','starship_target_range_zone'),'Contact');
  assert.equal(Object.keys(s.env.state.staDamage.pending).length,2);
});

test('NPC repeat assists consume Threat once, new round restores the free use',()=>{
  const s=game();
  s.put('s',{starship_control_mode:'npc',starship_npc_crew_quality:'talented'});
  const action='!sta-ship-action --shipid s --action sensors_sensor_sweep';
  for (const expected of [2,1]) {
    assert.match(s.send('gm',action,2,18,20),/target=13.*successes=2/);
    assert.equal(Number(s.get('ctl','gm_threat')),expected);
  }
  s.send('gm','!sta-new-round --shipid s');
  s.send('gm',action,4,18,20);
  assert.equal(s.get('ctl','gm_threat'),'1');
});

test('manual ship selections never add dice to an assisting character and use authoritative ship stats',()=>{
  const s=game(4);
  const cmd=pair+' --shipsys sensors --shipdpt science';
  s.put('a',{bridge_ship_sys_sensors:19});
  assert.match(s.send('a',cmd,4,18,11),/assistdie=11.*successes=1/);
  assert.match(s.send('a',cmd,4,18,2),/successes=2/);
  s.put('s',{starship_core_assist:1});
  assert.match(s.send('a',cmd,4,18,2),/successes=3/);
  assert.match(s.send('a',cmd+' --assist 1',1),/successes=2/);
  s.send('a','!sta-bridge --disembark --charid a');
  assert.match(s.send('a',cmd),/Board a ship/i);
});

test('native PC, Supporting, NPC, ship and extended rolls work without a Mod',()=>{
  const w=worker({control:'9',engineering:'4',selected_attribute:'control',selected_department:'engineering',
    roll_focused:'1',sta_comp_range:'3',sta_difficulty:'2',sta_ext_resistance:'1',sta_ext_difficulty:'1',
    sta_ship_system:'sensors',sta_ship_department:'science',starship_sys_sensors:'7',starship_dept_science:'3'},
    [3,18,1,12,5,4,2,4,1,1,1,1,1,1,1]);
  w.emit('clicked:sta_task');
  assert.match(w.rolls[0].macro,/^\/w gm /);
  assert.equal(w.rolls[0].totals.successes,2);
  assert.equal(w.rolls[0].totals.complications,1);
  Object.assign(w.attrs,{sheet_type:'supporting',roll_public:'1'});
  w.emit('clicked:sta_assist');
  assert.equal(w.rolls[1].totals.successes,2);
  assert.doesNotMatch(w.rolls[1].macro,/^\/w/);
  w.emit('clicked:sta_extended');
  assert.equal(w.rolls[2].totals.impact,3);
  w.emit('clicked:sta_ship');
  assert.match(w.rolls[3].macro,/target=10/);
  w.emit('clicked:sta_ship_assist');
  for (const tier of ['minor','notable','major']) w.emit('clicked:sta_npc_'+tier);
  assert.equal(w.rolls.length,8);
  w.attrs.sta_enhanced='1';
  w.emit('clicked:sta_task');
  assert.equal(w.rolls.length,8);
});

test('both scripts load and worker calculates shield, plating and damage values on open',()=>{
  const w=worker({starship_scale:'4',starship_sys_structure:'8',starship_dept_security:'2',
    starship_breach_engines:'2',starship_repair_target_system:'engines'});
  w.emit('sheet:opened');
  assert.equal(w.attrs.starship_shields_max,'14');
  assert.equal(w.attrs.starship_resistance,'3');
  assert.equal(w.attrs.starship_breach_engines_destroyed,'1');
  w.attrs.starship_uses_hull_plating='1';
  w.emit('change:starship_uses_hull_plating');
  assert.equal(w.attrs.starship_shields_max,'8');
  assert.equal(w.attrs.starship_defense_label_short,'HULL PLATING');
});

test('sheet links and registered action names are present and CSS passes Roll20 filtering checks',()=>{
  const html=source('sheet.html');
  const ids=Array.from(html.matchAll(/\sid="([^"]+)"/g),m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const m of html.matchAll(/(?:for="|href="#)([^"]+)"/g))assert.ok(ids.includes(m[1]),m[1]);
  assert.doesNotMatch(source('sheet.css'),/data:|eval|cookie|window|expression|moz-binding|behaviou?r/i);
  assert.doesNotMatch(html,/Coming soon/i);
});

test('GM NPC rolls use the selected count, difficulty, focus and complication range without spending PC pools',()=>{
  const s=game();
  s.add('n','Rival',{...officer,sheet_type:'npc'},'a');
  const command='!sta2d20-pair --charid n --attr control --dept engineering --npcdice 4 --diff 2 --comp 3 --public 1 --focus 1';
  assert.match(s.send('a',command),/GM-controlled/);
  assert.equal(s.rolls.length,0);
  const result=s.send('gm',command,3,17,18,19);
  assert.match(result,/^&\{template:sta\}/);
  assert.match(result,/successes=2/);
  assert.match(result,/complications=2/);
  assert.equal(s.get('ctl','gm_threat'),'2');
  assert.deepEqual(s.rolls,[[3,17,18,19]]);
});

test('optional talent handouts load in numeric order and only the owner can apply a choice',()=>{
  const s=game();
  const command='!sta2e-talent --charid a --apply --id practice --slot auto';
  assert.match(s.send('a',command),/Enter talents manually/);
  assert.match(s.send('a','!sta2e-talent --reload'),/Only the GM/);
  s.env.createObj('handout',{name:'STA2e Talents DB 2',notes:'[{"id":"practice","name":"Practice","desc":"Custom example"}]'});
  s.env.createObj('handout',{name:'STA2e Talents DB 1',gmnotes:'[{"id":"first","name":"First"}]'});
  assert.match(s.send('gm','!sta2e-talent --reload'),/reloaded/);
  assert.equal(s.env.state.__STA2E_TALENTS_DB__[0].id,'first');
  assert.match(s.send('b',command),/control/);
  assert.equal(s.get('a','talent1_name'),undefined);
  assert.match(s.send('a',command),/Practice/);
  assert.equal(s.get('a','talent1_desc'),'Custom example');
});

test('manual threshold edits notify the GM and a first Losing Power selection consumes power',()=>{
  const s=game(3);
  s.put('s',{starship_shields_current:7},true);
  assert.equal(s.get('s','starship_shaken'),undefined);
  s.put('s',{starship_shields_current:6},true);
  assert.equal(s.get('s','starship_shaken'),'1');
  assert.ok(s.messages.some(x=>x.startsWith('/w gm') && x.includes('Shaken')));
  s.put('s',{starship_shaken_result:'losing_power'},true);
  assert.equal(s.get('s','starship_reserve_power_available'),'0');
  assert.equal(s.get('s','starship_losing_power'),'1');
  assert.equal(s.get('a','bridge_ship_reserve_power'),'0');
});

test('manual GM pool sync returns actual totals and ignores archived or player-controlled trackers',()=>{
  const s=game();
  s.add('fake','STA-Control',{gm_threat:88},'b');
  s.add('old','STA-Control',{gm_threat:33});
  s.env.getObj('character','old').set('archived',true);
  s.put('ctl',{gm_momentum:8, gm_threat:4, gm_hide_threat:1});
  assert.equal(s.send('a','!sta-syncpool'),'');
  assert.match(s.send('gm','!sta-syncpool'),/^\/w gm Pool synced.*Momentum: 6.*Threat: 4/);
  assert.equal(s.get('a','pool_momentum'),'6');
  assert.equal(s.get('a','pool_threat'),'0');
  s.env.getObj('character','old').set('archived',false);
  assert.match(s.send('a',pair),/exactly one active/);
  assert.equal(s.rolls.length,0);
});

test('purchased and bonus dice persist through failures and assists, then reset after the primary roll',()=>{
  const s=game();
  const cmd=pair+' --d3 mom --d4 thr --d5 none --bonus 1';
  s.put('a',{buy_die3:'mom',buy_die4:'thr',bonus_dice:1});
  assert.match(s.send('a',cmd),/Not enough Momentum/);
  s.send('a',pair+' --assist 1',4);
  assert.equal(s.get('a','buy_die3'),'mom');
  assert.equal(s.get('a','bonus_dice'),'1');
  s.put('ctl',{gm_momentum:1});
  s.send('a',cmd,3,8,13,15,20);
  assert.equal(s.get('ctl','gm_momentum'),'0');
  assert.equal(s.get('ctl','gm_threat'),'4');
  assert.equal(s.get('a','buy_die3'),'none');
  assert.equal(s.get('a','buy_die4'),'none');
  assert.equal(s.get('a','bonus_dice'),'0');
});

test('active task edits propagate and hiding a scene trait removes its previous details',()=>{
  const s=game();
  s.put('ctl',{extask1_active:1,extask1_name:'Task',extask1_difficulty:3,
    extask1_comptrack_current:2,scene_trait1_name:'Unknown area',scene_trait1_active:1,
    scene_trait1_public_note:'Public',scene_trait1_gm_note:'Secret'},true);
  assert.equal(s.get('a','extask1_name'),'Task');
  assert.equal(s.get('a','extask1_difficulty'),'3');
  assert.equal(s.get('b','extask1_comptrack_current'),'2');
  assert.equal(s.get('a','scene_trait_pub1_note'),'Public');
  s.put('ctl',{scene_trait1_hidden:1},true);
  assert.equal(s.get('a','scene_trait_pub1_note'),'');
  assert.equal(s.get('a','scene_trait_pub1_name'),'');
  s.put('ctl',{scene_trait1_unknown:1},true);
  assert.equal(s.get('a','scene_trait_pub1_name'),'Unknown');
  assert.equal(s.get('a','scene_trait_pub1_note'),'');
});

test('station Create Trait and Command Assist use the chosen pair, Direct costs one Momentum',()=>{
  const s=game(7);
  s.put('a',{selected_attribute:'reason',selected_department:'engineering',roll_focused:1,
    selected_ship_system:'sensors',selected_ship_department:'science',bonus_dice:1});
  assert.match(s.act('cmd_assist',4),/target=12.*successes=2.*result=ASSIST/);
  assert.match(s.act('cmd_direct'),/Not enough Momentum/);
  s.put('ctl',{gm_momentum:1});
  assert.match(s.act('cmd_direct',4),/target=12.*successes=1.*result=ASSIST/);
  assert.equal(s.get('ctl','gm_momentum'),'0');
  assert.equal(s.get('a','bonus_dice'),'1');
  assert.match(s.act('cmd_create_trait',2,17,19,8),/target=12.*difficulty=2.*successes=3/);
  assert.equal(s.get('a','bonus_dice'),'0');
  assert.match(s.act('sensors_create_trait --override 1',2,17,8),/difficulty=3.*successes=3/);
});

test('Tactical Prepare updates the crew and preserves current defense through lowering and raising',()=>{
  const s=game(2);
  s.put('s',{starship_shields_current:8});
  for (const [choice,field,value] of [['lower','shields_raised','0'],['raise','shields_raised','1'],
      ['disarm','weapons_armed','0'],['arm','weapons_armed','1']]) {
    s.act('tactical_prepare --ready '+choice);
    assert.equal(s.get('s','starship_'+field),value);
    assert.equal(s.get('a','bridge_ship_'+field),value);
  }
  assert.equal(s.get('s','starship_shields_current'),'8');
});

test('every sheet command has bound attribute references and every station or override maps to an action',()=>{
  const html=source('sheet.html'), api=source('api-script.js');
  const attrs=new Set(Array.from(html.matchAll(/name="attr_(\w+)"/g),m=>m[1]));
  attrs.add('character_id');
  for (const ref of html.matchAll(/@\{(\w+)\}/g)) assert.ok(attrs.has(ref[1]),ref[1]);
  const actions=new Set(Array.from(api.matchAll(/^    (\w+):\s*\{ kind:/gm),m=>m[1]));
  for(const ref of html.matchAll(/--action (\w+)/g))assert.ok(actions.has(ref[1]),ref[1]);
  const choices=html.split('name="attr_bridge_override_action"')[1].split('</select>')[0];
  for(const ref of choices.matchAll(/option value="(\w+)"/g))assert.ok(actions.has(ref[1]),ref[1]);
  const events=worker({}).events;
  for(const ref of html.matchAll(/name="act_(\w+)"/g))assert.ok(events.includes('clicked:'+ref[1]),ref[1]);
});

test('cancelling or expiring a defense leaves the attacker ready and an old chat link cannot retry it',()=>{
  const s=game(2);
  s.add('target','Opponent',{...ship,starship_visible_to_players:1,starship_conn_evasive_active:1});
  s.put('s',{starship_weapon1_type:'torpedo',starship_tactical_calibrate_weapons_ready:1});
  s.put('a',{buy_die3:'mom'});
  s.put('ctl',{gm_momentum:2});
  for(const reason of ['cancel','scene']) {
    const out=s.act('tactical_fire --weapon 1 --targetid target');
    const cancel=out.match(/!sta-ship-action --shipid target --action cancel_defense [^)]+/)?.[0];
    assert.ok(cancel,out);
    if(reason==='cancel') s.send('gm',cancel);
    else s.send('gm','!sta-new-scene --shipid target');
    assert.match(s.send('gm',cancel),/No matching defense/);
    assert.equal(s.get('a','buy_die3'),'mom');
    assert.equal(s.get('ctl','gm_momentum'),'2');
    assert.equal(s.get('ctl','gm_threat'),'2');
    assert.equal(s.get('s','starship_tactical_calibrate_weapons_ready'),'1');
  }
});

test('NPC torpedo fire and repeated system use share a checked Threat budget',()=>{
  const s=game();
  s.add('npc','Rival',{...ship,starship_control_mode:'npc',starship_weapon1_type:'torpedo',
    starship_player_selectable:0});
  const fire='!sta-ship-action --shipid npc --action tactical_fire --weapon 1 --targetid s';
  assert.match(s.send('gm',fire,1,1,1),/difficulty=3/);
  assert.equal(s.get('ctl','gm_threat'),'1');
  assert.match(s.send('gm',fire),/Not enough Threat/);
  assert.equal(s.get('ctl','gm_threat'),'1');
  assert.equal(s.rolls.length,0);
  s.send('gm','!sta-new-round --shipid npc');
  s.send('gm',fire,18,18,18);
  assert.equal(s.get('ctl','gm_threat'),'0');
});
