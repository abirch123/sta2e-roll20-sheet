// Minimal Roll20 host. Only user edits emit attribute events; scripted writes
// are visible synchronously. Simulated dice are supplied in roll order.
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const assert = require('node:assert/strict');

function source(name) {
  const dir = process.env.STA_SHEET_DIR || path.join(__dirname, '../src');
  return fs.readFileSync(path.join(dir, name), 'utf8');
}

function campaign() {
  const handlers = {}, objects = [], messages = [], pool = [], rolls = [];
  const emit = (event, ...args) => (handlers[event] || []).forEach(f => f(...args));
  function createObj(type, data) {
    const id = data.id || String(objects.length + 1);
    const obj = {
      id, type,
      get(field, callback) {
        const key = field.replace(/^_/, '');
        const value = key === 'type' ? type : key === 'id' ? id : data[key];
        if (callback) callback(value);
        return value;
      },
      set(k, v) { if (typeof k === 'string') data[k] = v; else Object.assign(data, k); },
      setWithWorker(k, v) { this.set(k, v); }
    };
    objects.push(obj);
    return obj;
  }
  const getObj = (type,id) => objects.find(o => o.id === id && o.type === type);
  const findObjs = q => {
    const keys = Object.keys(q);
    return objects.filter(o => keys.every(k => o.get(k) === q[k]));
  };
  const attribute = (id, name) => findObjs({type:'attribute',characterid:id,name})[0];
  const get = (id, name) => attribute(id, name)?.get('current');
  function put(id, fields, user = false) {
    for (const [name, val] of Object.entries(fields)) {
      const existing = attribute(id,name);
      const attr = existing || createObj('attribute',{characterid:id,name});
      const prev = {current:attr.get('current')};
      attr.set('current', String(val));
      if (user && prev.current !== String(val))
        emit(existing ? 'change:attribute:current' : 'add:attribute', attr, prev);
    }
  }
  const env = {
    state: {}, getObj, findObjs, createObj, getAttrByName:get,
    on(event,handler) { (handlers[event] ||= []).push(handler); },
    log() {}, playerIsGM:id => id === 'gm', randomInteger:() => 11,
    sendChat(who, text, callback) {
      if (!callback) { messages.push(text); return; }
      const count = Number(text.match(/^\/r (\d+)d20/)[1]);
      const dice = pool.splice(0,count);
      assert.equal(dice.length,count,'Unexpected dice request '+text);
      rolls.push(dice);
      callback([{content:JSON.stringify({rolls:[{results:dice.map(v=>({v}))}]})}]);
    }
  };
  vm.runInNewContext(source('api-script.js'), env, {filename:'api-script.js'});
  const add = (id,name,attrs,controlledby='') => {
    createObj('character', {name,id,controlledby});
    put(id,attrs);
  };
  function send(playerid, content, ...dice) {
    messages.length = 0;
    pool.length = 0;
    rolls.length = 0;
    pool.push(...dice);
    emit('chat:message', {type:'api', playerid, who:playerid, content});
    return messages.join('\n');
  }
  function board(pc, ship, slot) {
    const result = send(pc,'!sta-bridge --board --ship '+ship+' --charid '+pc);
    assert.equal(env.getBoardedShipId(pc), ship, result);
    const claim = send(pc,'!sta-bridge --claim --slot '+slot+' --charid '+pc);
    assert.ok(env.getBridgeRoleForPC(ship,pc),claim);
  }
  return {add,board,emit,env,get,put,send,messages,rolls};
}

function worker(attrs, dice = [], html = source('sheet.html')) {
  const handlers = {}, rolls = [];
  const env = {
    on(events,fn) {
      events.split(/\s+/).forEach(e => (handlers[e] ||= []).push(fn));
    },
    getAttrs(keys,fn) { fn(Object.fromEntries(keys.map(k=>[k,attrs[k] ?? '']))); },
    setAttrs(values,options,callback) {
      Object.assign(attrs,values);
      if (typeof options === 'function') options();
      if (callback) callback();
    },
    startRoll(macro,callback) {
      const results = {};
      for (const match of macro.matchAll(/\{\{(\w+)=\[\[(1d20|0)\]\]\}\}/g)) {
        results[match[1]] = {result:match[2] === '0' ? 0 : dice.shift()};
      }
      rolls.push({macro});
      callback({results,rollId:rolls.length});
    },
    finishRoll(id,totals) { rolls[id-1].totals = totals; }
  };
  vm.runInNewContext(html.match(/<script type="text\/worker">([\s\S]*?)<\/script>/)[1],
    env,{filename:'sheet-worker.js'});
  function emit(event,info = {}) {
    assert.ok(handlers[event],event);
    handlers[event].forEach(f=>f(info));
  }
  return {attrs,rolls,emit,events:Object.keys(handlers)};
}

module.exports = {campaign,worker,source};
