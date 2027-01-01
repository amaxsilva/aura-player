'use strict';
// Regressão dos listeners reais do overlay, com DOM/relógio/ponte simulados.
// Não substitui validação de toque no WebView de um aparelho Android.
const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');
const source = fs.readFileSync(path.join(__dirname, '../web-overlay/android.js'), 'utf8');
const code = source.slice(source.indexOf("  document.addEventListener('touchstart'"), source.lastIndexOf('})();'));

function setup(tv = false) {
  let now = 1000, seq = 0, focused = null;
  const timers = new Map(), listeners = {}, calls = [];
  function element(id, parent, classes = []) {
    const names = new Set(classes);
    return {id, parentNode: parent, classList: {contains: x => names.has(x),
      add: x => names.add(x), remove: x => names.delete(x)},
      contains(target) {for (let n = target; n; n = n.parentNode) if (n === this) return true; return false;}};
  }
  const player = element('screen-player', null, ['active']);
  const modal = element('modal', null);
  const els = {'screen-player': player, modal,
    'p-next': element('p-next', player, ['hidden']),
    'p-error': element('p-error', player, ['hidden'])};
  const blank = element('video-surface', player);
  const buttons = {};
  for (const name of ['pause', 'subs', 'audio', 'ff', 'rw', 'back']) {
    buttons[name] = element(name, player, ['focusable']);
  }
  const selection = element('subtitle-choice', modal, ['focusable']);
  const a = {Modal: {open: false}, Player: {ctx: {}, osdVisible: true,
    clearTimer() {},
    hideOsd() {this.osdVisible = false; focused = null;},
    showOsd() {this.osdVisible = true;}}};
  function activate(t) {
    calls.push(t.id);
    if (t.id === 'subs' || t.id === 'audio') a.Modal.open = true;
    if (t === selection) a.Modal.open = false;
    if (t.id === 'back') player.classList.remove('active');
  }
  const document = {getElementById: id => els[id],
    addEventListener(type, fn, options) {
      (listeners[type] ||= []).push({fn, capture: options === true});
    }};
  vm.runInNewContext('var drag = null, lp = null, suppressClickUntil = 0;\n' + code, {
    document, isTv: () => tv, app: () => a,
    Date: {now: () => now},
    setTimeout(fn, delay) {const id = ++seq; timers.set(id, {at: now + delay, fn}); return id;},
    clearTimeout: id => timers.delete(id), cancelLp() {}, startLp() {},
    inNativeScroll: () => false,
    sendKey(key) {calls.push('key:' + key); if (key === 13 && focused) activate(focused);}
  });
  // Mesmo fluxo da base: foco + ação só quando o alvo é um botão.
  document.addEventListener('click', ev => {
    if (ev.target.classList.contains('focusable')) {focused = ev.target; activate(ev.target);}
  });
  function fire(type, target, x = 0, y = 0) {
    const ev = {target, touches: [{clientX: x, clientY: y}], stopped: false,
      preventDefault() {}, stopPropagation() {this.stopped = true;},
      stopImmediatePropagation() {this.stopped = true;}};
    for (const capture of [true, false]) for (const l of listeners[type] || []) {
      if (ev.stopped) break;
      if (l.capture === capture) l.fn(ev);
    }
  }
  function tick(ms) {
    const end = now + ms;
    for (;;) {
      const next = [...timers.entries()].filter(([, t]) => t.at <= end).sort((x,y) => x[1].at - y[1].at)[0];
      if (!next) break;
      now = next[1].at; timers.delete(next[0]); next[1].fn();
    }
    now = end;
  }
  function click(target) {fire('click', target); tick(0);}
  return {a, els, player, blank, buttons, selection, calls, fire, tick, click};
}

for (const button of ['pause', 'ff', 'rw']) test(`fundo não repete ${button}`, () => {
  const s = setup(); s.click(s.buttons[button]); s.click(s.blank);
  assert.equal(s.a.Player.osdVisible, false);
  s.click(s.blank); assert.equal(s.a.Player.osdVisible, true);
  assert.deepEqual(s.calls, [button]);
});

for (const button of ['subs', 'audio']) test(`menu ${button} protegido e OSD volta a desaparecer`, () => {
  const s = setup(); s.click(s.buttons[button]); s.tick(6000);
  assert.equal(s.a.Player.osdVisible, true);
  assert.equal(s.a.Modal.open, true);
  s.click(s.selection); s.click(s.blank); s.click(s.blank); s.tick(5000);
  assert.equal(s.a.Player.osdVisible, false);
  assert.deepEqual(s.calls, [button, 'subtitle-choice']);
});

test('controle some após cinco segundos mesmo pausado; toque só revela', () => {
  const s = setup(); s.click(s.buttons.pause); s.tick(4999);
  assert.equal(s.a.Player.osdVisible, true); s.tick(1);
  assert.equal(s.a.Player.osdVisible, false); s.click(s.blank);
  assert.equal(s.a.Player.osdVisible, true); assert.deepEqual(s.calls, ['pause']);
});

test('nova interação reinicia o tempo', () => {
  const s = setup(); s.click(s.buttons.ff); s.tick(4000); s.click(s.buttons.rw);
  s.tick(1000); assert.equal(s.a.Player.osdVisible, true);
  s.tick(4000); assert.equal(s.a.Player.osdVisible, false);
});

for (const panel of ['p-error', 'p-next']) test(`${panel} não é acionado nem escondido pelo fundo`, () => {
  const s = setup(); s.click(s.buttons.pause); s.els[panel].classList.remove('hidden');
  s.click(s.blank); s.tick(6000);
  assert.equal(s.a.Player.osdVisible, true); assert.deepEqual(s.calls, ['pause']);
});

test('arrastar no player não envia setas nem ativa botão ao soltar', () => {
  const s = setup(); s.fire('touchstart', s.blank, 100, 100);
  s.fire('touchmove', s.blank, 300, 250); s.fire('touchend', s.blank);
  s.click(s.blank); assert.deepEqual(s.calls, []);
  assert.equal(s.a.Player.osdVisible, true);
});

test('timer antigo não esconde controles de outra reprodução', () => {
  const s = setup(); s.click(s.buttons.pause); s.a.Player.ctx = {};
  s.tick(6000); assert.equal(s.a.Player.osdVisible, true);
});

test('TV mantém Enter no fundo e não ganha timer de toque mobile', () => {
  const s = setup(true); s.click(s.buttons.pause); s.click(s.blank); s.tick(6000);
  assert.deepEqual(s.calls, ['pause', 'key:13', 'pause']);
  assert.equal(s.a.Player.osdVisible, true);
});
