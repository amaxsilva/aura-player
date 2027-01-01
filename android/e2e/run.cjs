'use strict';
/* Harness E2E do Aura Player Android (sem aparelho):
   mock Xtream local + assets www sincronizados + stub da ponte nativa
   (window.AuraAndroid / __AuraNativePlayerEvent) + playwright-core com o
   chrome-headless-shell já presente em ~/workspace/android-toolchain/qa.
   Cada fluxo tem assertions; falha de fluxo NÃO para os demais.
   Exit 0 = tudo passou; 1 = algum fluxo falhou; 2 = erro de setup do harness.
   Variáveis: E2E_NO_SYNC=1 (não roda sync-web.py), E2E_ONLY=<trecho do nome>,
   E2E_QA_DIR=<dir com playwright-core>, E2E_CHROME=<executável>. */
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const { createRequire } = require('module');
const { startMockServer, CREDS } = require('./mock-server.cjs');

const E2E_DIR = __dirname;
const REPO = path.join(E2E_DIR, '..', '..');
const SHOTS = process.env.E2E_SHOTS || path.join(E2E_DIR, 'shots');
const QA_DIR = process.env.E2E_QA_DIR || path.join(process.env.HOME, 'workspace', 'android-toolchain', 'qa');

function loadPlaywright() {
  try { return createRequire(path.join(QA_DIR, 'package.json'))('playwright-core'); }
  catch (e) { return require('playwright-core'); }
}
function findChrome() {
  if (process.env.E2E_CHROME) return process.env.E2E_CHROME;
  const base = path.join(QA_DIR, 'browsers');
  const stack = [base];
  while (stack.length) {
    const dir = stack.pop();
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch (e) { continue; }
    for (const en of entries) {
      const p = path.join(dir, en.name);
      if (en.isDirectory()) stack.push(p);
      else if (en.name === 'chrome-headless-shell' || en.name === 'chrome') return p;
    }
  }
  return undefined; // deixa o playwright procurar o navegador dele
}

/* ---------------- utilidades de fluxo ---------------- */
const results = [];
let currentNotes = [];
function assert(cond, msg) { if (!cond) throw new Error(msg); }
function soft(cond, msg) { if (!cond) currentNotes.push('soft: ' + msg); }
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const slug = (s) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

async function shot(page, name) {
  try { await page.screenshot({ path: path.join(SHOTS, slug(name) + '.png') }); } catch (e) { /* screenshot é apoio */ }
}

/* Snapshot do estado visível + ponte, para assertions e mensagens de erro. */
async function state(page) {
  return page.evaluate(() => {
    const vis = (el) => {
      if (!el) return false;
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
    };
    const activeScreen = [...document.querySelectorAll('.screen.active')].map((e) => e.id)[0] || null;
    const navActive = [...document.querySelectorAll('#sidebar .nav-item.active')]
      .map((e) => e.getAttribute('data-section') || (e.textContent || '').trim());
    const modal = document.getElementById('modal');
    const sheet = [...document.querySelectorAll('[id*="sheet" i],[class*="sheet" i],[id*="mais" i],[class*="mais" i],[class*="more-menu" i]')]
      .filter(vis).map((e) => e.id || e.className)[0] || null;
    const v = document.getElementById('video');
    const nat = window.__E2E_NATIVE__;
    return {
      screen: activeScreen,
      section: (window.__AuraApp && window.__AuraApp.Home && window.__AuraApp.Home.section) || null,
      navActive,
      browseTitle: (document.getElementById('browse-section-title') || {}).textContent || '',
      gridTitle: (document.getElementById('grid-title') || {}).textContent || '',
      detailTitle: (document.querySelector('.d-title') || {}).textContent || '',
      modalOpen: !!modal && !modal.classList.contains('hidden'),
      modalTitle: (document.getElementById('modal-title') || {}).textContent || '',
      sheet,
      searchValue: (document.getElementById('search-input') || {}).value || '',
      activeElement: document.activeElement && (document.activeElement.id || document.activeElement.tagName),
      bodyClass: document.body.className,
      playerState: (document.getElementById('screen-player') || {}).getAttribute
        ? document.getElementById('screen-player').getAttribute('data-state') : null,
      osdVisible: vis(document.getElementById('p-osd')),
      errorVisible: vis(document.getElementById('p-error')),
      video: v ? { currentTime: v.currentTime, duration: v.duration, paused: v.paused, src: v.getAttribute('src') } : null,
      native: nat ? { position: nat.state.position, paused: nat.state.paused, url: nat.state.url,
        loads: nat.callsOf('playerLoad').map((c) => c.args[0]),
        seeks: nat.callsOf('playerSeek').map((c) => c.args[0]) } : null,
    };
  }).catch((e) => ({ evaluateError: String(e && e.message || e) }));
}

async function waitFor(page, fn, desc, timeout = 7000) {
  const t0 = Date.now();
  let last;
  while (Date.now() - t0 < timeout) {
    last = await fn();
    if (last) return last;
    await sleep(150);
  }
  const st = await state(page);
  throw new Error(`timeout esperando: ${desc} | estado=${JSON.stringify(st)}`);
}
const waitState = (page, pred, desc, timeout) =>
  waitFor(page, async () => { const s = await state(page); return pred(s) ? s : null; }, desc, timeout);

/* Itens de menu visíveis (barra inferior ou trilho), com geometria. */
async function menuItems(page) {
  return page.evaluate(() => {
    const labelOf = (el) => {
      const lbl = el.querySelector && el.querySelector('.lbl, .and-sheet-label');
      const t = (lbl ? lbl.textContent : (el.getAttribute && el.getAttribute('aria-label')) || el.textContent || '')
        .replace(/\s+/g, ' ').trim();
      return t;
    };
    const seen = new Set(); const out = [];
    const consider = (el) => {
      if (!el || seen.has(el)) return;
      seen.add(el);
      const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
      if (r.width <= 0 || r.height <= 0 || cs.display === 'none' || cs.visibility === 'hidden') return;
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const hit = document.elementFromPoint(cx, cy);
      out.push({
        label: labelOf(el), section: el.getAttribute && el.getAttribute('data-section'),
        active: el.classList.contains('active') || el.classList.contains('selected') ||
          el.classList.contains('current') || el.getAttribute('aria-current') === 'page',
        rect: { x: r.x, y: r.y, width: r.width, height: r.height, right: r.right, bottom: r.bottom },
        reachable: !!hit && (hit === el || el.contains(hit)),
        hitDesc: hit ? (hit.id || hit.className || hit.tagName) : null,
      });
    };
    document.querySelectorAll('#sidebar .nav-item, #sidebar [data-section], nav [data-section]').forEach(consider);
    // "Mais" pode não ser .nav-item/data-section na implementação v4:
    document.querySelectorAll('#sidebar *, nav *, [class*="bottom" i] *, [class*="nav" i] *').forEach((el) => {
      if (labelOf(el) !== 'Mais') return;
      let n = el;
      while (n && !(n.classList && (n.classList.contains('focusable') || n.classList.contains('nav-item'))) &&
             n.getAttribute && !n.getAttribute('data-section') && n.tagName !== 'BUTTON') n = n.parentElement;
      consider(n || el);
    });
    return { items: out, vw: innerWidth, vh: innerHeight };
  });
}

async function checkMenuGeometry(page, expectedLabels, ctxMsg) {
  const { items, vw, vh } = await menuItems(page);
  const labels = items.map((i) => i.label);
  if (expectedLabels) {
    const extraOk = labels.filter((l) => expectedLabels.includes(l) || l === 'Perfis');
    assert(JSON.stringify(extraOk) === JSON.stringify(expectedLabels),
      `${ctxMsg}: itens do menu esperados [${expectedLabels.join(', ')}], encontrados [${labels.join(', ')}]`);
  }
  assert(items.length > 0, `${ctxMsg}: nenhum item de menu visível`);
  for (const it of items) {
    const r = it.rect;
    assert(r.x >= -1 && r.y >= -1 && r.right <= vw + 1 && r.bottom <= vh + 1,
      `${ctxMsg}: item "${it.label}" cortado/fora da viewport ${vw}x${vh}: rect=${JSON.stringify(r)}`);
    assert(r.width >= 36 && r.height >= 36,
      `${ctxMsg}: item "${it.label}" pequeno demais p/ toque: ${Math.round(r.width)}x${Math.round(r.height)}`);
    assert(it.reachable,
      `${ctxMsg}: item "${it.label}" inalcançável no centro (elementFromPoint=${it.hitDesc})`);
  }
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    const a = items[i].rect, b = items[j].rect;
    const ox = Math.min(a.right, b.right) - Math.max(a.x, b.x);
    const oy = Math.min(a.bottom, b.bottom) - Math.max(a.y, b.y);
    assert(!(ox > 2 && oy > 2),
      `${ctxMsg}: itens "${items[i].label}" e "${items[j].label}" sobrepostos (${Math.round(ox)}x${Math.round(oy)}px)`);
  }
  return items;
}

/* Acha alvo tocável por rótulo exato (menu, folha Mais, modal, botões). */
async function tapLabel(page, label, opts = {}) {
  const target = await page.evaluate(({ label, prefer }) => {
    const norm = (s) => (s || '').replace(/\s+/g, ' ').trim();
    const labelOf = (el) => {
      const lbl = el.querySelector && el.querySelector('.lbl, .and-sheet-label');
      return norm(lbl ? lbl.textContent : (el.getAttribute && el.getAttribute('aria-label')) || el.textContent);
    };
    const cands = [...document.querySelectorAll(
      '#sidebar .nav-item, #sidebar [data-section], nav [data-section], .focusable, button, [role="button"], [data-go], a')]
      .filter((el) => {
        if (el.closest('#home-shortcuts') || el.classList.contains('home-chip') ||
            el.classList.contains('cell') || el.classList.contains('cat-item')) return false;
        if (labelOf(el) !== label) return false;
        const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
        return r.width > 0 && r.height > 0 && cs.display !== 'none' && cs.visibility !== 'hidden';
      })
      .map((el) => {
        const r = el.getBoundingClientRect();
        let score = r.width * r.height; // menor = mais específico
        if (prefer === 'sheet' && el.closest('[id*="sheet" i],[class*="sheet" i],[id*="mais" i],[class*="mais" i],[class*="more" i]')) score -= 1e9;
        if (prefer === 'menu' && el.closest('#sidebar, nav')) score -= 1e9;
        if (prefer === 'modal' && el.closest('#modal')) score -= 1e9;
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, score,
          desc: (el.id || el.className || el.tagName) + ' [' + label + ']' };
      })
      .sort((a, b) => a.score - b.score);
    return cands[0] || null;
  }, { label, prefer: opts.prefer || '' });
  assert(target, `alvo tocável "${label}" não encontrado/visível (estado=${JSON.stringify(await state(page))})`);
  await page.touchscreen.tap(target.x, target.y).catch(async () => { await page.mouse.click(target.x, target.y); });
  await sleep(opts.wait ?? 450);
  return target;
}

async function tapSelector(page, selector, desc) {
  const box = await page.evaluate((sel) => {
    const el = document.querySelector(sel);
    if (!el) return null;
    el.scrollIntoView({ block: 'center', inline: 'center' });
    const r = el.getBoundingClientRect(), cs = getComputedStyle(el);
    if (r.width <= 0 || cs.display === 'none' || cs.visibility === 'hidden') return null;
    var x=r.left+r.width/2,y=r.top+r.height/2,hit=document.elementFromPoint(x,y);
    return {x:x,y:y,reachable:hit===el||el.contains(hit),hit:hit&&(hit.id||hit.className||hit.tagName)};
  }, selector);
  assert(box, `${desc || selector} não visível (estado=${JSON.stringify(await state(page))})`);
  assert(box.reachable, `${desc || selector} coberto por ${box.hit}`);
  await sleep(120);
  await page.touchscreen.tap(box.x, box.y).catch(async () => { await page.mouse.click(box.x, box.y); });
  await sleep(450);
}

async function tapCard(page, name) {
  const box = await page.evaluate((name) => {
    const cells = [...document.querySelectorAll('.cell')].filter((c) => {
      const n = c.querySelector('.cell-name');
      const r = c.getBoundingClientRect();
      return n && n.textContent.trim() === name && r.width > 0 && c.style.display !== 'none';
    });
    if (!cells.length) return null;
    const c = cells[0];
    c.scrollIntoView({ block: 'center', inline: 'center' });
    const r = c.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  assert(box, `card "${name}" não encontrado na grade/fileiras (estado=${JSON.stringify(await state(page))})`);
  await sleep(150);
  await page.touchscreen.tap(box.x, box.y).catch(async () => { await page.mouse.click(box.x, box.y); });
  await sleep(600);
}

async function tapCategory(page, name) {
  const box = await page.evaluate((name) => {
    const el = [...document.querySelectorAll('.cat-item')].find((c) => {
      const n = c.querySelector('.cat-name');
      return n && n.textContent.trim() === name && c.getBoundingClientRect().width > 0;
    });
    if (!el) return null;
    el.scrollIntoView({ block: 'nearest', inline: 'center' });
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }, name);
  assert(box, `categoria "${name}" não encontrada (estado=${JSON.stringify(await state(page))})`);
  await sleep(150);
  await page.touchscreen.tap(box.x, box.y).catch(async () => { await page.mouse.click(box.x, box.y); });
  await sleep(700);
}

async function gridNames(page) {
  return page.evaluate(() => [...document.querySelectorAll('#grid .cell')]
    .filter((c) => c.style.display !== 'none' && c.getBoundingClientRect().width > 0)
    .map((c) => (c.querySelector('.cell-name') || {}).textContent || '')
    .filter(Boolean));
}

async function back(page, wait = 500) {
  // Como no aparelho: com campo focado, o nativo intercepta o Voltar e só
  // fecha o teclado (hideKeyboardAndBlur), sem despachar a tecla ao JS.
  const inputFocused = await page.evaluate(() => {
    const ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) { ae.blur(); return true; }
    return false;
  });
  if (inputFocused) { await sleep(wait); return; }
  await page.evaluate(() => {
    const e = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { value: 27 }); // Voltar do Android = Escape/27
    Object.defineProperty(e, 'which', { value: 27 });
    document.dispatchEvent(e);
  });
  await sleep(wait);
}

async function nativeCalls(page, method) {
  return page.evaluate((m) => window.__E2E_NATIVE__ ? window.__E2E_NATIVE__.callsOf(m) : [], method);
}
async function setFailNext(page, n) {
  await page.evaluate((n) => { if (window.__E2E_NATIVE__) window.__E2E_NATIVE__.failNextLoads = n; }, n);
}

/* Recuperação entre fluxos (não é assertion): tenta voltar ao Início. */
let LOGIN_ORIGIN = null;
async function ensureHome(page) {
  for (let i = 0; i < 8; i++) {
    const s = await state(page);
    if (s.screen === 'screen-login' && LOGIN_ORIGIN) {
      if (s.modalOpen) { await back(page); continue; }
      await page.fill('#login-server', LOGIN_ORIGIN).catch(() => {});
      await page.fill('#login-user', CREDS.username).catch(() => {});
      await page.fill('#login-pass', CREDS.password).catch(() => {});
      await tapSelector(page, '#login-btn', 'botão Conectar (recuperação)').catch(() => {});
      await sleep(800);
      continue;
    }
    if (s.sheet) { await back(page); continue; }
    if (s.modalOpen) { await tapLabel(page, 'Cancelar', { prefer: 'modal' }).catch(() => back(page)); continue; }
    if (s.screen === 'screen-home' && (s.section === 'home' || s.navActive.includes('home'))) return true;
    if (s.screen === 'screen-home') { await tapLabel(page, 'Início', { prefer: 'menu' }).catch(() => {}); continue; }
    await back(page);
  }
  const s = await state(page);
  if (s.screen !== 'screen-home') {
    await page.evaluate(() => {
      const n = document.querySelector('[data-section="home"]');
      if (n) n.click();
    }).catch(() => {});
    await sleep(500);
  }
  return (await state(page)).screen === 'screen-home';
}

/* ---------------- fluxos (página principal, celular estreito) ---------------- */
const NARROW_MENU = ['Início', 'Filmes', 'Séries', 'TV ao vivo', 'Mais'];
const WIDE_MENU = ['Início', 'Buscar', 'Filmes', 'Séries', 'TV ao vivo', 'Favoritos', 'Configurações'];

function controlFlows(ctx) {
  const {browser,origin,external}=ctx;
  return [['voltar-visivel-e-conexoes-celular-tv',async()=>{
    for (const [width,height,tv] of [[412,915,false],[1280,720,true],[1920,1080,true]]) {
      const {context,page}=await seededPage(browser,origin,{width,height},{external,mobile:!tv,tv});
      try {
        await waitFor(page,()=>page.evaluate(()=>!!document.getElementById('aura-back')),'botão Voltar criado');
        assert(await page.locator('#aura-back').evaluate(e=>e.classList.contains('hidden')),'raiz sem tela anterior deve ocultar Voltar');
        await tapLabel(page,'Filmes',{prefer:'menu'});
        await waitFor(page,()=>page.evaluate(()=>!document.getElementById('aura-back').classList.contains('hidden')),'Voltar visível na seção');
        const b=await page.locator('#aura-back').boundingBox().catch(()=>null);
        if (b) assert(b.y>=0 && b.x>=0 && b.x+b.width<=width+1,'Voltar deve caber no topo');
        await page.locator('#aura-back').click();
        await waitState(page,x=>x.section==='home','Voltar da seção para Início');
        await tapLabel(page,'Filmes',{prefer:'menu'});
        await waitFor(page,async()=> (await gridNames(page)).includes('Filme Alfa Mock') || null,'filme para testar retorno');
        await tapCard(page,'Filme Alfa Mock');
        await waitState(page,x=>x.screen==='screen-detail','detalhe');
        await page.locator('#aura-back').focus(); await page.keyboard.press('Enter');
        await waitState(page,x=>x.screen==='screen-home' && x.section==='movie','Voltar deve retornar à seção anterior');
        await tapCard(page,'Filme Alfa Mock');
        await waitState(page,x=>x.screen==='screen-detail','detalhe antes do player');
        await tapSelector(page,'[data-fid="d-play"]','Assistir para conferir Voltar no topo');
        await assertPlaying(page,'/movie/','player com Voltar no topo');
        await ensureOsd(page);
        assert(await page.locator('#p-back').evaluate(e=>!!e.closest('.p-top')),'Voltar do player deve ficar no cabeçalho');
        await page.locator('#p-back').click();
        await waitState(page,x=>x.screen==='screen-detail','Voltar do player para os detalhes');
        await page.locator('#aura-back').click();
        await waitState(page,x=>x.screen==='screen-home','Voltar dos detalhes para a lista');
        await page.evaluate(()=>window.__AuraApp.Screens.show('settings'));
        await page.waitForSelector('#aura-connection-status');
        const text=await page.locator('#aura-connection-status').textContent();
        assert(text.includes('Limite simultâneo: 2') && text.includes('Em uso: 0'),'limite vem do servidor fictício, sem supor 1');
        await page.locator('[data-fid="connections-refresh"]').click();
        await page.waitForFunction(()=>document.getElementById('aura-connection-status').textContent.includes('Consultado às'));
        await page.locator('#aura-back').click();
        await waitState(page,x=>x.screen==='screen-home','Voltar de Configurações');
      } finally {await context.close();}
    }
  }]];
}

function remotePlaybackFlows(ctx) {
  const {browser,origin,external}=ctx;
  return [['transferencia-conta-compartilhada-perfis-distintos',async()=>{
    const {PGlite}=require('@electric-sql/pglite');
    const db=new PGlite();
    const user='11111111-1111-4111-8111-111111111111';
    await db.exec(`create role anon;create role authenticated;create schema auth;create table auth.users(id uuid primary key);insert into auth.users values('${user}');create function auth.uid() returns uuid language sql as $$select '${user}'::uuid$$;`);
    await db.exec(fs.readFileSync(path.join(REPO,'supabase-premium/007_playback_coordination.sql'),'utf8'));
    const clients=[];let events=[];
    try {
      for(const [index,profile] of ['Max','Namorado'].entries()) {
        const c=await seededPage(browser,origin,index===0?{width:412,height:915}:{width:1920,height:1080},{external,mobile:index===0,tv:index===1});
        clients.push(c);
        await c.page.exposeFunction('__playbackRpcMock',async(p)=>{
          const r=await db.query('select public.aura_playback_control($1,$2,$3,$4,$5,$6,$7) r',[p.p_source_id,p.p_device_id,p.p_session_id,p.p_device_name,p.p_platform,p.p_profile,p.p_action]);
          events.push({client:index,action:p.p_action,state:r.rows[0].r.state});return r.rows[0].r;
        });
        await c.page.evaluate(({index,profile,user})=>{
          var a=window.__AuraApp;a.Sync.session={user:{id:user}};a.Sync.hasSession=()=>true;a.Sync.isPremium=()=>true;
          a.Sync.deviceKey='device-'+index;a.Sync.deviceName=()=>index===0?'Celular Max':'TV Sala';
          a.Sync.rest=(_,__,p)=>window.__playbackRpcMock(p);a.ViewerProfiles.current=()=>({name:profile});
          a.Xtream.userInfo.max_connections='1';
        },{index,profile,user});
      }
      const [a,b]=clients.map(c=>c.page);
      async function open(page){
        await page.evaluate(()=>window.__AuraApp.Screens.show('player',{type:'movie',id:101,ext:'mp4',title:'Filme Mock'}));
      }
      await open(a);await assertPlaying(a,'/movie/','primeiro aparelho');
      await open(b);
      await waitState(b,s=>s.modalOpen && /outro aparelho/.test(s.modalTitle),'conflito identifica outro aparelho');
      assert((await b.locator('#modal-text').textContent()).includes('Perfil Max'),'deve identificar perfil distinto na mesma conta');
      assert((await nativeCalls(b,'playerLoad')).length===0,'segundo aparelho não inicia enquanto ocupado');
      await tapLabel(b,'Assistir neste aparelho',{prefer:'modal'});
      await waitState(a,s=>s.screen!=='screen-player' && !s.native.url,'primeiro aparelho encerra antes da transferência',14000);
      await assertPlaying(b,'/movie/','segundo aparelho após transferência');
      const release=events.findIndex(e=>e.client===0 && e.action==='release');
      const owns=events.findIndex(e=>e.client===1 && e.state==='owned');
      assert(release>=0 && owns>release,'novo dono só recebe a sessão após ACK de liberação');
      await b.evaluate(()=>window.__AuraApp.Player.close());
      assert((await a.evaluate(()=>window.__E2E_NATIVE__.handlerErrors)).length===0,'sem erros na ponte A');
      assert((await b.evaluate(()=>window.__E2E_NATIVE__.handlerErrors)).length===0,'sem erros na ponte B');
    } finally {for(const c of clients)await c.context.close();await db.close();}
  }]];
}

function mainFlows(ctx) {
  const { page, origin } = ctx;
  return [
    ['ponte-e-login-mock', async () => {
      await page.goto(origin + '/', { waitUntil: 'load' });
      await waitFor(page, () => page.evaluate(() =>
        document.getElementById('boot').classList.contains('hidden')), 'boot terminar');
      const bridge = await page.evaluate(() => ({
        methods: ['playerLoad', 'playerPlay', 'playerPause', 'playerSeek', 'playerStop',
          'playerSelectAudio', 'playerSelectSubtitle', 'playerSetSubtitleStyle']
          .filter((m) => window.AuraAndroid && typeof window.AuraAndroid[m] === 'function'),
        auraApp: window.__AuraApp ? Object.keys(window.__AuraApp) : null,
      }));
      assert(bridge.methods.length === 8, `ponte AuraAndroid incompleta: ${bridge.methods.join(',')}`);
      await page.fill('#login-server', origin);
      await page.fill('#login-user', CREDS.username);
      await page.fill('#login-pass', CREDS.password);
      await shot(page, '01-login');
      await page.evaluate(() => { if (document.activeElement) document.activeElement.blur(); });
      await tapSelector(page, '#login-btn', 'botão Conectar');
      const s = await waitState(page, (x) => x.screen === 'screen-home', 'login mock abrir o Início', 4000)
        .catch(async () => {
          await tapSelector(page, '#login-btn', 'botão Conectar (retry)');
          return waitState(page, (x) => x.screen === 'screen-home', 'login mock abrir o Início (retry)');
        });
      await waitFor(page, async () => (await page.evaluate(() =>
        document.querySelectorAll('.row-cards .cell').length)) > 0, 'fileiras do Início com cards');
      assert(s.section === 'home' || s.navActive.includes('home'),
        `após login deveria estar no Início; section=${s.section} navActive=${s.navActive}`);
      await shot(page, '01-inicio');
      // por último: se faltar, o login acima já aconteceu e os demais fluxos seguem
      assert(bridge.auraApp && ['Screens', 'Home', 'Player', 'Modal', 'Focus'].every((k) => bridge.auraApp.includes(k)),
        `window.__AuraApp deveria expor Screens/Home/Player/Modal/Focus; expõe: ${JSON.stringify(bridge.auraApp)}`);
    }],

    ['menu-inferior-5-itens', async () => {
      await ensureHome(page);
      await checkMenuGeometry(page, NARROW_MENU, 'barra inferior');
      const steps = [['Filmes', 'movie'], ['Séries', 'series'], ['TV ao vivo', 'live'], ['Início', 'home']];
      for (const [label, sec] of steps) {
        await tapLabel(page, label, { prefer: 'menu' });
        const s = await waitState(page, (x) => x.screen === 'screen-home' &&
          (x.section === sec || x.navActive.includes(sec)), `menu "${label}" abrir seção ${sec}`);
        const items = await checkMenuGeometry(page, NARROW_MENU, `barra inferior em ${label}`);
        const active = items.filter((i) => i.active).map((i) => i.label);
        assert(active.includes(label),
          `item ativo deveria ser "${label}"; ativos=[${active.join(',')}] section=${s.section}`);
        await shot(page, '02-menu-' + label);
      }
    }],

    ['mais-folha-buscar-favoritos-configuracoes', async () => {
      await ensureHome(page);
      await tapLabel(page, 'Mais', { prefer: 'menu' });
      const s1 = await state(page);
      assert(s1.sheet, `tocar "Mais" deveria abrir a folha; estado=${JSON.stringify(s1)}`);
      for (const label of ['Buscar', 'Favoritos', 'Configurações']) {
        const found = await page.evaluate((label) => [...document.querySelectorAll('.focusable,button,[role="button"],[data-go]')]
          .some((el) => {
            const lbl = el.querySelector('.lbl, .and-sheet-label');
            const t = (lbl ? lbl.textContent : el.textContent || '').replace(/\s+/g, ' ').trim();
            return t === label && el.getBoundingClientRect().width > 0 && !el.closest('#sidebar');
          }), label);
        assert(found, `folha "Mais" sem item visível "${label}"`);
      }
      const perfis = await page.evaluate(() => [...document.querySelectorAll('.focusable,button,[role="button"]')]
        .some((el) => /Perfis/.test(el.textContent || '') && el.getBoundingClientRect().width > 0 && !el.closest('#sidebar')));
      currentNotes.push('folha Mais: Perfis ' + (perfis ? 'visível' : 'ausente (ok se Premium inativo)'));
      await shot(page, '03-mais-folha');
      await back(page);
      const s2 = await state(page);
      assert(!s2.sheet && s2.screen === 'screen-home' && !s2.modalOpen,
        `Voltar deveria fechar só a folha Mais; estado=${JSON.stringify(s2)}`);

      await tapLabel(page, 'Mais', { prefer: 'menu' });
      await tapLabel(page, 'Favoritos', { prefer: 'sheet' });
      await waitState(page, (x) => x.section === 'fav' || x.navActive.includes('fav') ||
        /Favoritos/.test(x.browseTitle), 'Mais→Favoritos abrir Favoritos');
      let items = await checkMenuGeometry(page, NARROW_MENU, 'barra em Favoritos');
      assert(items.find((i) => i.label === 'Mais').active,
        'em Favoritos (dentro de Mais) o item ativo da barra deveria ser "Mais"');
      await shot(page, '03-favoritos');
      await back(page);
      await waitState(page, (x) => x.section === 'home' || x.navActive.includes('home'),
        'Voltar de Favoritos (seção) ir ao Início');

      await tapLabel(page, 'Mais', { prefer: 'menu' });
      await tapLabel(page, 'Configurações', { prefer: 'sheet' });
      await waitState(page, (x) => x.screen === 'screen-settings', 'Mais→Configurações abrir Configurações');
      await shot(page, '03-configuracoes');
      await back(page);
      await waitState(page, (x) => x.screen === 'screen-home', 'Voltar de Configurações retornar à Home');
      items = await checkMenuGeometry(page, NARROW_MENU, 'barra após Configurações');
      assert(items.length >= 5, 'menu íntegro após voltar de Configurações');

      await tapLabel(page, 'Mais', { prefer: 'menu' });
      await tapLabel(page, 'Buscar', { prefer: 'sheet' });
      await waitState(page, (x) => /Buscar/.test(x.browseTitle) || x.section === 'search',
        'Mais→Buscar abrir a busca');
      await shot(page, '03-buscar');
      await back(page); await back(page);
      await ensureHome(page);
    }],

    ['busca-e-categorias', async () => {
      await ensureHome(page);
      await tapLabel(page, 'Filmes', { prefer: 'menu' });
      await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes carregar');
      await tapCategory(page, 'Ação Mock');
      await waitFor(page, async () => {
        const names = await gridNames(page);
        return names.length > 0 && names.every((n) => ['Filme Alfa Mock', 'Filme Bravo Mock', 'Filme Charlie Mock', 'Filme Juliete Mock'].includes(n))
          ? names : null;
      }, 'categoria Ação Mock filtrar a grade');
      await shot(page, '04-categoria-acao');
      // busca dentro da seção/categoria
      await tapSelector(page, '#search-input', 'campo de busca');
      await page.fill('#search-input', 'Bravo');
      await waitFor(page, async () => {
        const names = await gridNames(page);
        return names.includes('Filme Bravo Mock') && names.length === 1 ? names : null;
      }, 'busca "Bravo" encontrar só Filme Bravo Mock', 9000);
      await shot(page, '04-busca-bravo');
      await back(page); // fecha teclado/limpa busca primeiro, sem sair do app
      let s = await state(page);
      assert(!s.modalOpen && s.screen === 'screen-home',
        `Voltar na busca não deveria abrir modal de sair; estado=${JSON.stringify(s)}`);
      await ensureHome(page);
      // busca global pela folha Mais (ou trilho, se a barra não tiver Mais)
      const hasMais = (await menuItems(page)).items.some((i) => i.label === 'Mais');
      if (hasMais) { await tapLabel(page, 'Mais', { prefer: 'menu' }); await tapLabel(page, 'Buscar', { prefer: 'sheet' }); }
      else await tapLabel(page, 'Buscar', { prefer: 'menu' });
      await waitState(page, (x) => /Buscar/.test(x.browseTitle), 'busca global abrir');
      await tapSelector(page, '#search-input', 'campo de busca global');
      await page.fill('#search-input', 'Série Alfa');
      await waitFor(page, async () => (await gridNames(page)).includes('Série Alfa Mock') || null,
        'busca global encontrar Série Alfa Mock', 9000);
      await shot(page, '04-busca-global');
      await ensureHome(page);
    }],

    ['detalhe-filme-e-favoritar', async () => {
      await ensureHome(page);
      await tapLabel(page, 'Filmes', { prefer: 'menu' });
      await waitFor(page, async () => (await gridNames(page)).includes('Filme Alfa Mock') || null,
        'Filme Alfa Mock na grade', 9000).catch(async () => {
          await tapCategory(page, 'Ação Mock');
          await waitFor(page, async () => (await gridNames(page)).includes('Filme Alfa Mock') || null,
            'Filme Alfa Mock na categoria Ação');
        });
      await tapCard(page, 'Filme Alfa Mock');
      const s = await waitState(page, (x) => x.screen === 'screen-detail', 'detalhe do filme abrir');
      assert(/Filme Alfa Mock/.test(s.detailTitle), `detalhe deveria ser Filme Alfa Mock; título="${s.detailTitle}"`);
      await waitFor(page, () => page.evaluate(() => !!document.querySelector('[data-fid="d-play"]')),
        'botão Assistir no detalhe');
      await shot(page, '05-detalhe-filme');
      const favLabel = () => page.evaluate(() =>
        (document.querySelector('[data-fid="d-fav"]') || {}).textContent || '');
      if (!/Nos favoritos/.test(await favLabel())) await tapSelector(page, '[data-fid="d-fav"]', 'botão Favoritar');
      await waitFor(page, async () => /Nos favoritos/.test(await favLabel()) || null,
        'favoritar refletir no botão (Nos favoritos)');
      await back(page);
      await waitState(page, (x) => x.screen === 'screen-home' && (x.section === 'movie' || x.navActive.includes('movie')),
        'Voltar do detalhe retornar à lista de Filmes');
      // aparece em Favoritos
      const hasMais = (await menuItems(page)).items.some((i) => i.label === 'Mais');
      if (hasMais) { await tapLabel(page, 'Mais', { prefer: 'menu' }); await tapLabel(page, 'Favoritos', { prefer: 'sheet' }); }
      else await tapLabel(page, 'Favoritos', { prefer: 'menu' });
      await waitFor(page, async () => (await gridNames(page)).includes('Filme Alfa Mock') || null,
        'Filme Alfa Mock aparecer em Favoritos', 9000);
      await shot(page, '05-favoritos-com-filme');
      await checkMenuGeometry(page, NARROW_MENU, 'barra após detalhe/favoritos');
      await ensureHome(page);
    }],
  ];
}

async function ensureOsd(page) {
  let s = await state(page);
  if (!s.osdVisible) {
    const vp = page.viewportSize();
    await page.touchscreen.tap(vp.width / 2, vp.height / 2).catch(() => {});
    await sleep(500);
    s = await state(page);
  }
  return s;
}

/* Reproduz e valida a ponte: URL certa, posição avançando no proxy #video. */
async function assertPlaying(page, urlPart, desc) {
  const s = await waitState(page, (x) => x.screen === 'screen-player' && x.native &&
    x.native.loads.some((u) => u && u.includes(urlPart)),
    `${desc}: playerLoad com URL contendo ${urlPart}`, 9000);
  const p0 = s.native.position;
  await sleep(1400);
  const s2 = await state(page);
  assert(s2.native && s2.native.position > p0 + 0.5,
    `${desc}: posição nativa deveria avançar (${p0} -> ${s2.native && s2.native.position})`);
  assert(s2.video && s2.video.currentTime > 0.3,
    `${desc}: #video (proxy) deveria refletir a posição; currentTime=${s2.video && s2.video.currentTime} ` +
    `playerState=${s2.playerState} src=${s2.video && s2.video.src}`);
  assert(s2.video && !s2.video.paused, `${desc}: #video deveria estar tocando (paused=false)`);
  return s2;
}

function playerFlows(ctx) {
  const { page } = ctx;
  const openMovie = async (name) => {
    await ensureHome(page);
    await tapLabel(page, 'Filmes', { prefer: 'menu' });
    await waitFor(page, async () => (await gridNames(page)).includes(name) || null,
      `${name} na grade`, 9000).catch(async () => {
        await tapCategory(page, 'Ação Mock');
        await waitFor(page, async () => (await gridNames(page)).includes(name) || null, `${name} na categoria`);
      });
    await tapCard(page, name);
    await waitState(page, (x) => x.screen === 'screen-detail', `detalhe de ${name}`);
    await waitFor(page, () => page.evaluate(() => !!document.querySelector('[data-fid="d-play"]')),
      'botão Assistir');
  };
  return [
    ['toque-player-fundo-sem-repetir', async () => {
      await openMovie('Filme Alfa Mock');
      await tapSelector(page, '[data-fid="d-play"]', 'Assistir para regressão de toque');
      await assertPlaying(page, '/movie/', 'regressão de toque');
      await page.setViewportSize({width: 844, height: 390});
      await sleep(400);
      await ensureOsd(page);
      await tapSelector(page, '#p-play', 'Pausar para regressão');
      const pauses = (await nativeCalls(page, 'playerPause')).length;
      const plays = (await nativeCalls(page, 'playerPlay')).length;
      const surface = async () => { await page.touchscreen.tap(420, 120); await sleep(120); };
      await surface(); await surface();
      assert((await state(page)).native.paused, 'fundo não pode retomar o vídeo pausado');
      assert((await nativeCalls(page, 'playerPause')).length === pauses, 'fundo não pode repetir pausa');
      assert((await nativeCalls(page, 'playerPlay')).length === plays, 'fundo não pode chamar play');
      await sleep(5200);
      assert(!(await state(page)).osdVisible, 'OSD deve sumir também em pausa');
      await surface();
      await tapSelector(page, '#p-play', 'Retomar para testar avanço');
      await tapSelector(page, '#p-ff', 'Avançar para regressão');
      await sleep(1000);
      const seeks = (await nativeCalls(page, 'playerSeek')).length;
      await surface(); await surface(); await sleep(900);
      assert((await nativeCalls(page, 'playerSeek')).length === seeks, 'fundo não pode repetir avanço');
      await ensureOsd(page);
      await tapSelector(page, '#p-subs', 'Legendas para regressão');
      await waitState(page, x => x.modalOpen, 'menu de legendas');
      await sleep(5200);
      assert((await state(page)).modalOpen, 'timer não pode fechar seleção de legenda');
      await tapLabel(page, 'Desativadas', {prefer:'modal'});
      await surface(); await surface();
      assert(!(await state(page)).modalOpen, 'fundo não pode reabrir legenda');
      await back(page);
      await page.setViewportSize({width: 412, height: 915});
    }],
    ['reproduzir-filme-pausar-seek-voltar', async () => {
      await openMovie('Filme Alfa Mock');
      await page.evaluate(() => window.__E2E_NATIVE__ && window.__E2E_NATIVE__.clear());
      await tapSelector(page, '[data-fid="d-play"]', 'botão Assistir');
      await assertPlaying(page, `/movie/${CREDS.username}/${CREDS.password}/1001.mp4`, 'filme');
      await shot(page, '06-player-filme');
      // pausar / retomar
      await ensureOsd(page);
      await tapSelector(page, '#p-play', 'botão pausar');
      await waitFor(page, async () => (await nativeCalls(page, 'playerPause')).length > 0 || null,
        'playerPause chamado ao pausar');
      let s = await state(page);
      assert(s.native.paused && s.video.paused,
        `pausado deveria refletir no nativo e no #video; native.paused=${s.native.paused} video.paused=${s.video.paused}`);
      const posPaused = s.native.position;
      await sleep(700);
      s = await state(page);
      assert(Math.abs(s.native.position - posPaused) < 0.4, 'posição não deveria avançar pausado');
      await ensureOsd(page);
      await tapSelector(page, '#p-play', 'botão retomar');
      await waitFor(page, async () => (await nativeCalls(page, 'playerPlay')).length > 0 || null,
        'playerPlay chamado ao retomar');
      // seek +10 (ff)
      await ensureOsd(page);
      const before = (await state(page)).native.position;
      await tapSelector(page, '#p-ff', 'botão avançar');
      await waitFor(page, async () => {
        const seeks = await nativeCalls(page, 'playerSeek');
        const st = await state(page);
        return (seeks.length && seeks[seeks.length - 1].args[0] >= before + 5) ||
          (st.native && st.native.position >= before + 5) ? true : null;
      }, 'seek avançar ~10s via playerSeek', 5000);
      // faixas de áudio/legenda (se os botões existirem, a seleção chama a ponte)
      s = await ensureOsd(page);
      const trackBtns = await page.evaluate(() => ['p-audio', 'p-subs'].filter((id) => {
        const el = document.getElementById(id);
        return el && !el.classList.contains('hidden') && el.getBoundingClientRect().width > 0;
      }));
      soft(trackBtns.length === 2,
        `botões Áudio/Legendas deveriam aparecer com faixas do stub; visíveis=${trackBtns.join(',') || 'nenhum'}`);
      if (trackBtns.includes('p-audio')) {
        const audioLabel = await page.evaluate(() => {
          const tracks = window.__AuraApp.Player.v.audioTracks;
          return tracks[1] && tracks[1].enabled ? 'Português' : 'Inglês';
        });
        await tapSelector(page, '#p-audio', 'botão Áudio');
        await waitState(page, (x) => x.modalOpen, 'menu de áudio abrir');
        await tapLabel(page, audioLabel, { prefer: 'modal' });
        await waitFor(page, async () => (await nativeCalls(page, 'playerSelectAudio')).length > 0 || null,
          'playerSelectAudio chamado');
      }
      if (trackBtns.includes('p-subs')) {
        const subtitleLabel = await page.evaluate(() => {
          const tracks = window.__AuraApp.Player.subTracks();
          return tracks.some(t => t.mode === 'showing') ? 'Desativadas' : 'Português';
        });
        await ensureOsd(page);
        await tapSelector(page, '#p-subs', 'botão Legendas');
        await waitState(page, (x) => x.modalOpen, 'menu de legendas abrir');
        await tapLabel(page, subtitleLabel, { prefer: 'modal' });
        await waitFor(page, async () => (await nativeCalls(page, 'playerSelectSubtitle')).length > 0 || null,
          'playerSelectSubtitle chamado');
      }
      // ended fecha o filme e volta ao detalhe
      await page.evaluate(() => window.__E2E_NATIVE__.emitEnded());
      await waitState(page, (x) => x.screen === 'screen-detail',
        'ended do filme fechar o player e voltar ao detalhe', 6000);
      // toca de novo e Voltar retorna à tela anterior, menus íntegros
      await waitFor(page, () => page.evaluate(() => !!document.querySelector('[data-fid="d-play"]')),
        'botão Assistir após ended');
      await tapSelector(page, '[data-fid="d-play"]', 'botão Assistir (2ª vez)');
      await assertPlaying(page, '/movie/', 'filme (2ª vez)');
      await back(page);
      s = await state(page);
      assert(s.screen === 'screen-detail',
        `Voltar no player deveria ir à tela anterior (detalhe); tela=${s.screen} osd=${s.osdVisible}`);
      await back(page);
      await waitState(page, (x) => x.screen === 'screen-home', 'Voltar do detalhe à lista');
      await checkMenuGeometry(page, NARROW_MENU, 'barra após player');
      await shot(page, '06-apos-player');
      await ensureHome(page);
    }],

    ['serie-episodio-reproduzir', async () => {
      await ensureHome(page);
      await tapLabel(page, 'Séries', { prefer: 'menu' });
      await waitFor(page, async () => (await gridNames(page)).includes('Série Alfa Mock') || null,
        'Série Alfa Mock na grade', 9000).catch(async () => {
          await tapCategory(page, 'Drama Séries Mock');
          await waitFor(page, async () => (await gridNames(page)).includes('Série Alfa Mock') || null,
            'Série Alfa Mock na categoria');
        });
      await tapCard(page, 'Série Alfa Mock');
      const s = await waitState(page, (x) => x.screen === 'screen-detail', 'detalhe da série');
      assert(/Série Alfa Mock/.test(s.detailTitle), `detalhe deveria ser Série Alfa Mock; "${s.detailTitle}"`);
      await waitFor(page, () => page.evaluate(() =>
        document.querySelectorAll('#d-episodes .ep').length >= 3), 'episódios da temporada 1 listados');
      await shot(page, '07-detalhe-serie');
      const hasSeason2 = await page.evaluate(() => !!document.querySelector('[data-fid="season-2"]'));
      assert(hasSeason2, 'aba Temporada 2 deveria existir');
      await tapSelector(page, '[data-fid="season-2"]', 'aba Temporada 2');
      await waitFor(page, () => page.evaluate(() =>
        document.querySelectorAll('#d-episodes .ep').length === 2), 'episódios da temporada 2');
      await tapSelector(page, '[data-fid="season-1"]', 'aba Temporada 1');
      await waitFor(page, () => page.evaluate(() =>
        document.querySelectorAll('#d-episodes .ep').length >= 3), 'episódios da temporada 1 de volta');
      await page.evaluate(() => window.__E2E_NATIVE__ && window.__E2E_NATIVE__.clear());
      await tapSelector(page, '#d-episodes .ep', 'primeiro episódio');
      await assertPlaying(page, `/series/${CREDS.username}/${CREDS.password}/3011.mp4`, 'episódio');
      await shot(page, '07-player-episodio');
      await back(page);
      const s2 = await state(page);
      assert(s2.screen === 'screen-detail',
        `Voltar no player do episódio deveria voltar ao detalhe da série; tela=${s2.screen} osd=${s2.osdVisible}`);
      await back(page);
      await waitState(page, (x) => x.screen === 'screen-home', 'Voltar do detalhe da série à lista');
      await checkMenuGeometry(page, NARROW_MENU, 'barra após série');
      await ensureHome(page);
    }],

    ['canal-ao-vivo-reproduzir', async () => {
      await ensureHome(page);
      await tapLabel(page, 'TV ao vivo', { prefer: 'menu' });
      await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de canais', 9000);
      await tapCategory(page, 'Notícias Mock').catch(() => {});
      await waitFor(page, async () => (await gridNames(page)).includes('Canal Alfa Mock') || null,
        'Canal Alfa Mock na grade', 9000);
      await page.evaluate(() => window.__E2E_NATIVE__ && window.__E2E_NATIVE__.clear());
      await tapCard(page, 'Canal Alfa Mock');
      await assertPlaying(page, `/live/${CREDS.username}/${CREDS.password}/4001.`, 'canal');
      await shot(page, '08-player-canal');
      await back(page);
      const s = await state(page);
      assert(s.screen === 'screen-home' && (s.section === 'live' || s.navActive.includes('live')),
        `Voltar no canal deveria voltar à lista de TV ao vivo; estado=${JSON.stringify(s)}`);
      await checkMenuGeometry(page, NARROW_MENU, 'barra após canal');
      await ensureHome(page);
    }],

    ['erro-de-reproducao-e-retry', async () => {
      await openMovie('Filme Bravo Mock');
      await setFailNext(page, 10); // falha também nas recargas automáticas
      await tapSelector(page, '[data-fid="d-play"]', 'botão Assistir (erro)');
      const s = await waitState(page, (x) => x.screen === 'screen-player' && x.errorVisible,
        'painel de erro de reprodução aparecer', 12000);
      assert(s.native.loads.some((u) => u && u.includes('/movie/') && u.includes('1002')),
        `playerLoad do filme com erro; loads=${JSON.stringify(s.native.loads)}`);
      await shot(page, '09-erro-player');
      await setFailNext(page, 0);
      await tapSelector(page, '#p-error-retry', 'botão Tentar novamente');
      await assertPlaying(page, '/movie/', 'retry após erro');
      await shot(page, '09-retry-ok');
      await back(page);
      const s2 = await state(page);
      assert(s2.screen === 'screen-detail' || s2.screen === 'screen-home',
        `Voltar após retry deveria sair do player; tela=${s2.screen}`);
      await ensureHome(page);
    }],

    ['voltar-em-cada-nivel', async () => {
      await ensureHome(page);
      // seção -> Início (um Voltar)
      await tapLabel(page, 'Filmes', { prefer: 'menu' });
      await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes');
      await back(page);
      let s = await state(page);
      assert(s.screen === 'screen-home' && (s.section === 'home' || s.navActive.includes('home')) && !s.modalOpen,
        `Voltar numa seção deveria ir ao Início; section=${s.section} navActive=${s.navActive} modal=${s.modalOpen}`);
      // Início -> confirmar sair; Voltar fecha o modal primeiro
      await back(page);
      s = await state(page);
      assert(s.modalOpen && /Sair/.test(s.modalTitle),
        `Voltar no Início deveria abrir confirmar sair; modal=${s.modalOpen} título="${s.modalTitle}" section=${s.section}`);
      await shot(page, '10-modal-sair');
      await back(page);
      s = await state(page);
      assert(!s.modalOpen && s.screen === 'screen-home',
        `Voltar com modal aberto deveria fechar só o modal; estado=${JSON.stringify(s)}`);
      // modal: Cancelar também fecha sem sair
      await back(page);
      s = await state(page);
      assert(s.modalOpen, 'modal sair reabrir no Início');
      await tapLabel(page, 'Cancelar', { prefer: 'modal' });
      s = await state(page);
      assert(!s.modalOpen && s.screen === 'screen-home', 'Cancelar no modal sair mantém no Início');
      const exits = await nativeCalls(page, 'exit');
      assert(exits.length === 0, 'exit() nativo não deveria ter sido chamado');
      // folha Mais fecha primeiro
      const hasMais = (await menuItems(page)).items.some((i) => i.label === 'Mais');
      assert(hasMais, 'barra estreita deveria ter item "Mais"');
      await tapLabel(page, 'Mais', { prefer: 'menu' });
      s = await state(page);
      assert(s.sheet, 'folha Mais abrir');
      await back(page);
      s = await state(page);
      assert(!s.sheet && s.screen === 'screen-home' && !s.modalOpen,
        `Voltar deveria fechar só a folha Mais; estado=${JSON.stringify(s)}`);
      // teclado/search fecha primeiro
      await tapLabel(page, 'Mais', { prefer: 'menu' });
      await tapLabel(page, 'Buscar', { prefer: 'sheet' });
      await waitState(page, (x) => /Buscar/.test(x.browseTitle), 'busca abrir p/ teste de teclado');
      await tapSelector(page, '#search-input', 'campo de busca (teclado)');
      s = await state(page);
      assert(s.activeElement === 'search-input',
        `campo de busca deveria estar focado (teclado); activeElement=${s.activeElement}`);
      await back(page);
      s = await state(page);
      assert(s.activeElement !== 'search-input' && /Buscar/.test(s.browseTitle) && !s.modalOpen,
        `Voltar com teclado aberto deveria fechar só o teclado e ficar na busca; ` +
        `activeElement=${s.activeElement} browseTitle="${s.browseTitle}" section=${s.section}`);
      await shot(page, '10-teclado-fechado');
      await ensureHome(page);
    }],
  ];
}

/* Página já logada (credenciais semeadas) num viewport dado. */
async function seededPage(browser, origin, viewport, opts = {}) {
  const context = await browser.newContext({
    viewport, hasTouch: !opts.tv, isMobile: !!opts.mobile,
    deviceScaleFactor: 1,
  });
  await context.addInitScript((creds) => {
    try { localStorage.setItem('iptv.iptv_creds', JSON.stringify(creds)); } catch (e) {}
  }, { server: origin, username: CREDS.username, password: CREDS.password });
  await context.addInitScript({ path: path.join(E2E_DIR, 'native-stub.js') });
  const page = await context.newPage();
  await guardExternal(page, opts.external);
  await page.goto(origin + '/' + (opts.tv ? '?tv=1' : ''), { waitUntil: 'load' });
  await waitFor(page, () => page.evaluate(() =>
    document.getElementById('boot').classList.contains('hidden')), 'boot terminar');
  await waitState(page, (x) => x.screen === 'screen-home', 'home logada (semeada)');
  await sleep(600);
  return { context, page };
}

async function guardExternal(page, external) {
  await page.route('**/*', (route) => {
    const url = route.request().url();
    if (/^http:\/\/127\.0\.0\.1[:/]/.test(url) || url.startsWith('data:') || url.startsWith('blob:')) {
      return route.continue();
    }
    if (external) external.push(url);
    return route.abort();
  });
}

function wideFlows(ctx) {
  const { browser, origin, external } = ctx;
  return [
    ['menu-largo-trilho-820x900', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 820, height: 900 }, { external });
      try {
        await checkMenuGeometry(page, WIDE_MENU, 'trilho largo (Fold aberto)');
        await shot(page, '11-trilho-820x900');
        const steps = [['Buscar', 'search'], ['Filmes', 'movie'], ['Séries', 'series'],
          ['TV ao vivo', 'live'], ['Favoritos', 'fav'], ['Início', 'home']];
        for (const [label, sec] of steps) {
          await tapLabel(page, label, { prefer: 'menu' });
          const s = await waitState(page, (x) => x.screen === 'screen-home' &&
            (x.section === sec || x.navActive.includes(sec) ||
             (sec === 'search' && /Buscar/.test(x.browseTitle)) ||
             (sec === 'fav' && /Favoritos/.test(x.browseTitle))),
            `trilho "${label}" abrir ${sec}`);
          const items = await checkMenuGeometry(page, WIDE_MENU, `trilho em ${label}`);
          const active = items.filter((i) => i.active).map((i) => i.label);
          assert(active.includes(label),
            `item ativo do trilho deveria ser "${label}"; ativos=[${active.join(',')}] section=${s.section}`);
          if (sec === 'search') { await back(page); await ensureHome(page); }
        }
        await tapLabel(page, 'Configurações', { prefer: 'menu' });
        await waitState(page, (x) => x.screen === 'screen-settings', 'trilho Configurações abrir');
        await back(page);
        await waitState(page, (x) => x.screen === 'screen-home', 'Voltar de Configurações (trilho)');
        await checkMenuGeometry(page, WIDE_MENU, 'trilho após Configurações');
      } finally { await context.close(); }
    }],

    ['resize-viewports-sem-quebrar-menu', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 360, height: 800 }, { external, mobile: true });
      try {
        await tapLabel(page, 'Filmes', { prefer: 'menu' });
        await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes 360x800');
        const sizes = [
          [360, 800, NARROW_MENU], [412, 915, NARROW_MENU], [344, 882, NARROW_MENU],
          [820, 900, WIDE_MENU], [800, 1280, WIDE_MENU], [360, 800, NARROW_MENU],
        ];
        for (const [w, h, menu] of sizes) {
          await page.setViewportSize({ width: w, height: h });
          await sleep(700);
          const s = await state(page);
          assert(s.screen === 'screen-home' && (s.section === 'movie' || s.navActive.includes('movie')),
            `resize ${w}x${h} deveria manter a seção Filmes; section=${s.section} tela=${s.screen}`);
          await checkMenuGeometry(page, menu, `menu após resize ${w}x${h}`);
          await shot(page, `12-resize-${w}x${h}`);
        }
        // menu continua funcional depois dos resizes
        await tapLabel(page, 'Séries', { prefer: 'menu' });
        await waitState(page, (x) => x.section === 'series' || x.navActive.includes('series'),
          'menu funcionar após resizes');
      } finally { await context.close(); }
    }],

    ['tv-1920x1080-trilho', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 1920, height: 1080 }, { external, tv: true });
      try {
        await checkMenuGeometry(page, WIDE_MENU, 'trilho TV 1920x1080');
        await shot(page, '13-tv-inicio');
        await tapLabel(page, 'Filmes', { prefer: 'menu' });
        await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes na TV');
        const items = await checkMenuGeometry(page, WIDE_MENU, 'trilho TV em Filmes');
        assert(items.find((i) => i.label === 'Filmes').active, 'Filmes ativo no trilho da TV');
        await shot(page, '13-tv-filmes');
      } finally { await context.close(); }
    }],
  ];
}

/* ---------------- fluxos v5 (correções mobile 2026-12-11) ---------------- */
function v5Flows(ctx) {
  const { browser, origin, external } = ctx;
  return [
    ['v5-fileiras-fold-fechado', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 344, height: 882 }, { external, mobile: true });
      try {
        await waitFor(page, () => page.evaluate(() => {
          const a = window.__AuraApp;
          return a && a.Home && a.Home.rows && a.Home.rows.length > 0 &&
            a.Home.rows[0].state === 'ready' && a.Home.rows[0].el ? true : null;
        }), 'primeira fileira pronta', 9000);
        const res = await page.evaluate(() => {
          const a = window.__AuraApp;
          const row = a.Home.rows[a.Home.rowIdx];
          const cards = row.el._cards;
          const target = Math.min(5, cards.length - 1);
          a.Home.onRowFocus(row, target);
          a.Focus.set(cards[target], { noScroll: true });
          const vp = row.el.getBoundingClientRect();
          const r = cards[target].getBoundingClientRect();
          return {
            n: cards.length, target,
            vis: r.left >= vp.left - 1 && r.right <= vp.right + 1,
            left: Math.round(r.left), right: Math.round(r.right),
            vpLeft: Math.round(vp.left), vpRight: Math.round(vp.right),
            transform: row.el._track.style.transform,
            appTransform: getComputedStyle(document.getElementById('app')).transform,
          };
        });
        assert(res.n >= 4, `fileira deveria ter ao menos 4 cards; n=${res.n}`);
        assert(res.appTransform === 'none',
          `#app não deveria ter scale() no Android; transform=${res.appTransform}`);
        assert(res.vis, `card em foco deveria estar visível na fileira; ${JSON.stringify(res)}`);
        assert(res.transform !== 'translate3d(0px,0,0)' && res.transform !== 'translate3d(0,0,0)',
          `fileira deveria ter rolado p/ o card em foco; transform=${res.transform}`);
        await shot(page, '14-v5-fileiras-344x882');
      } finally { await context.close(); }
    }],

    ['v5-longpress-favoritar-grade', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 344, height: 882 }, { external, mobile: true });
      try {
        await tapLabel(page, 'Filmes', { prefer: 'menu' });
        await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes');
        const before = await page.evaluate(() => {
          const a = window.__AuraApp;
          const it = a.Home.grid.items[0];
          return { fav: a.Store.isFav(it.type, it.id), name: it.name };
        });
        // Long-press real (~600 ms, sem mover) no primeiro card da grade.
        await page.evaluate(() => {
          const cell = document.querySelector('#grid .cell');
          const r = cell.getBoundingClientRect();
          const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
          const t = new Touch({ identifier: 1, target: cell, clientX: cx, clientY: cy });
          cell.dispatchEvent(new TouchEvent('touchstart',
            { bubbles: true, cancelable: true, touches: [t], targetTouches: [t], changedTouches: [t] }));
          window.__lpTouch = { cell, t };
        });
        await sleep(700);
        await page.evaluate(() => {
          const { cell, t } = window.__lpTouch;
          cell.dispatchEvent(new TouchEvent('touchend',
            { bubbles: true, cancelable: true, touches: [], targetTouches: [], changedTouches: [t] }));
          // O clique de "soltar" deve ser suprimido (não abrir o detalhe).
          cell.dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }));
        });
        await sleep(400);
        const after = await page.evaluate(() => {
          const a = window.__AuraApp;
          const it = a.Home.grid.items[0];
          return {
            fav: a.Store.isFav(it.type, it.id),
            screen: [...document.querySelectorAll('.screen.active')].map((e) => e.id)[0] || null,
          };
        });
        assert(after.fav !== before.fav,
          `long-press deveria alternar o favorito de "${before.name}"; antes=${before.fav} depois=${after.fav}`);
        assert(after.screen === 'screen-home',
          `long-press não deveria abrir o detalhe; tela=${after.screen}`);
      } finally { await context.close(); }
    }],

    ['v5-busca-categorias-sem-sobrepor', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 344, height: 882 }, { external, mobile: true });
      try {
        await tapLabel(page, 'Filmes', { prefer: 'menu' });
        await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes');
        const geo = await page.evaluate(() => {
          const s = document.getElementById('search-input').getBoundingClientRect();
          const c = document.getElementById('cat-list').getBoundingClientRect();
          // --cat-h vale no body (herdado pela #cat-list), não no <html>.
          // getPropertyValue devolve o clamp() literal; a altura real da
          // coluna é o valor resolvido.
          const catH = getComputedStyle(document.getElementById('cat-list'))
            .getPropertyValue('--cat-h').trim();
          const catColH = Math.round(document.getElementById('cat-col').getBoundingClientRect().height);
          return {
            searchBottom: Math.round(s.bottom), catTop: Math.round(c.top),
            catH, catColH,
          };
        });
        assert(geo.catTop >= geo.searchBottom,
          `faixa de categorias não deveria cobrir a busca; busca termina em ${geo.searchBottom}px, categorias começam em ${geo.catTop}px`);
        assert(parseFloat(geo.catH) >= 168 || geo.catColH >= 168,
          `--cat-h deveria ter mínimo de 168px; valor=${geo.catH} altura real da coluna=${geo.catColH}px`);
        await shot(page, '14-v5-busca-344x882');
      } finally { await context.close(); }
    }],

    ['v5-grade-zoom-menor-2-fileiras', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 344, height: 882 }, { external, mobile: true });
      try {
        await tapLabel(page, 'Filmes', { prefer: 'menu' });
        await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes');
        const z = await page.evaluate(() => {
          const cs = getComputedStyle(document.documentElement);
          const card = parseFloat(cs.getPropertyValue('--card-zoom'));
          const grid = parseFloat(cs.getPropertyValue('--grid-zoom'));
          const g = document.getElementById('grid').getBoundingClientRect();
          const cells = [...document.querySelectorAll('#grid .cell')]
            .filter((c) => c.style.display !== 'none');
          const rows = new Set(cells.filter((c) => {
            const r = c.getBoundingClientRect();
            return r.bottom <= g.bottom + 1 && r.top >= g.top - 1;
          }).map((c) => Math.round(c.getBoundingClientRect().top)));
          return { card, grid, ratio: grid / card, visibleRows: rows.size, cells: cells.length };
        });
        assert(z.ratio > 0.7 && z.ratio < 0.9,
          `--grid-zoom deveria ser ~0,8× --card-zoom no portrait; card=${z.card} grid=${z.grid} razão=${z.ratio.toFixed(3)}`);
        assert(z.visibleRows >= 2,
          `grade deveria mostrar ao menos 2 fileiras inteiras no Fold fechado; visíveis=${z.visibleRows} células=${z.cells}`);
      } finally { await context.close(); }
    }],

    ['v5-player-transparente-e-state-recupera', async () => {
      const { page } = ctx;
      await ensureHome(page);
      await tapLabel(page, 'Filmes', { prefer: 'menu' });
      await waitFor(page, async () => (await gridNames(page)).includes('Filme Alfa Mock') || null,
        'Filme Alfa Mock na grade', 9000);
      await tapCard(page, 'Filme Alfa Mock');
      await waitState(page, (x) => x.screen === 'screen-detail', 'detalhe do filme');
      await page.evaluate(() => window.__E2E_NATIVE__ && window.__E2E_NATIVE__.clear());
      await tapSelector(page, '[data-fid="d-play"]', 'botão Assistir');
      await assertPlaying(page, `/movie/${CREDS.username}/${CREDS.password}/1001.mp4`, 'filme v5');
      const bg = await page.evaluate(() => {
        const cs = (el) => getComputedStyle(el).backgroundColor;
        return {
          html: cs(document.documentElement), body: cs(document.body),
          app: cs(document.getElementById('app')),
          player: cs(document.getElementById('screen-player')),
          htmlClass: document.documentElement.className,
        };
      });
      assert(bg.html === 'rgba(0, 0, 0, 0)' && bg.body === 'rgba(0, 0, 0, 0)',
        `html/body deveriam ser transparentes com o player ativo (PlayerView atrás); html=${bg.html} body=${bg.body} app=${bg.app} player=${bg.player} classes=${bg.htmlClass}`);
      // Simula o 'playing' perdido: proxy diz pausado + base travada em
      // 'loading'; só um evento 'state' com posição avançando deve
      // recuperar 'playing' e o timeupdate.
      const rec = await page.evaluate(() => {
        const a = window.__AuraApp;
        window.__AuraNativePlayerEvent({ type: 'pause', position: 40, duration: 5400, buffered: 70, paused: true, ended: false, live: false });
        a.Player.setState('loading');
        window.__AuraNativePlayerEvent({ type: 'state', position: 42, duration: 5400, buffered: 70, paused: false, ended: false, live: false });
        return { state: a.Player.state, lastTime: a.Player.lastTime };
      });
      assert(rec.state === 'playing',
        `evento 'state' com posição avançando deveria tirar o player de 'loading'; state=${rec.state}`);
      assert(rec.lastTime === 42,
        `timeupdate do 'state' deveria atualizar a posição; lastTime=${rec.lastTime}`);
      // Controles voltam a funcionar: pausar chama a ponte.
      await ensureOsd(page);
      await tapSelector(page, '#p-play', 'pausar após recuperação');
      await waitFor(page, async () => (await nativeCalls(page, 'playerPause')).length > 0 || null,
        'playerPause chamado após recuperação do state');
      await back(page);
      await waitState(page, (x) => x.screen === 'screen-detail', 'Voltar do player ao detalhe');
      await ensureHome(page);
    }],

    ['v5-menu-estavel-apos-scroll-grade', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 344, height: 882 }, { external, mobile: true });
      try {
        await tapLabel(page, 'Filmes', { prefer: 'menu' });
        await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes');
        await page.evaluate(() => window.__AuraApp.Home.grid.page(1));
        await sleep(300);
        await page.evaluate(() => window.__AuraApp.Home.grid.page(1));
        await sleep(300);
        await page.evaluate(() => window.__AuraApp.Home.grid.page(-1));
        await sleep(400);
        const chk = await page.evaluate(() => {
          const a = window.__AuraApp;
          const cur = a.Focus.cur;
          const inDoc = !!cur && document.contains(cur);
          const vis = inDoc && cur.getBoundingClientRect().width > 0 && cur.style.display !== 'none';
          return {
            hasCur: !!cur, inDoc, vis,
            gi: cur ? cur._gi : null, gridFocus: a.Home.grid.focus,
          };
        });
        assert(chk.hasCur && chk.inDoc && chk.vis,
          `foco deveria ser uma célula visível após rolar a grade (não reciclada); ${JSON.stringify(chk)}`);
        assert(chk.gi === chk.gridFocus,
          `célula em foco deveria ser a da grade; _gi=${chk.gi} grid.focus=${chk.gridFocus}`);
        await checkMenuGeometry(page, NARROW_MENU, 'barra após scroll da grade');
        await shot(page, '14-v5-menu-apos-scroll');
      } finally { await context.close(); }
    }],
  ];
}

/* ---------------- fluxos v6 (correções 2026-12-11: grade, player, menu) ---------------- */
function v6Flows(ctx) {
  const { browser, origin, external } = ctx;
  const gridNoCut = async (page, ctxMsg) => {
    const res = await page.evaluate(() => {
      const g = document.getElementById('grid');
      const gr = g.getBoundingClientRect();
      const cells = [...document.querySelectorAll('#grid .cell')]
        .filter((c) => c.style.display !== 'none')
        .map((c) => c.getBoundingClientRect());
      return {
        vw: window.innerWidth, gridRight: Math.round(gr.right),
        cells: cells.length,
        maxRight: cells.length ? Math.round(Math.max(...cells.map((r) => r.right))) : 0,
      };
    });
    assert(res.cells > 0, `${ctxMsg}: nenhuma célula visível na grade`);
    assert(res.maxRight <= res.gridRight + 1,
      `${ctxMsg}: última capa cortada — right máx ${res.maxRight}px > grade ${res.gridRight}px (viewport ${res.vw}px)`);
    assert(res.maxRight <= res.vw + 1,
      `${ctxMsg}: capa além da viewport — right máx ${res.maxRight}px > ${res.vw}px`);
    return res;
  };
  const menuLabelRects = (page) => page.evaluate(() =>
    [...document.querySelectorAll('#sidebar .nav-item .lbl')].map((el) => {
      const r = el.getBoundingClientRect();
      return { t: el.textContent.trim(), x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10,
        w: Math.round(r.width * 10) / 10, h: Math.round(r.height * 10) / 10 };
    }).filter((i) => i.w > 0 && i.h > 0));
  const dragCDP = async (page, x0, y0, x1, y1, steps) => {
    const cdp = await page.context().newCDPSession(page);
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0, id: 1 }] });
    for (let i = 1; i <= steps; i++) {
      await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove',
        touchPoints: [{ x: x0 + (x1 - x0) * i / steps, y: y0 + (y1 - y0) * i / steps, id: 1 }] });
      await sleep(16);
    }
    return cdp;
  };
  return [
    ['v6-grade-sem-corte-dobrar-desdobrar', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 344, height: 882 }, { external, mobile: true });
      try {
        await tapLabel(page, 'Filmes', { prefer: 'menu' });
        await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes 344px');
        await gridNoCut(page, 'Fold fechado 344px');
        // Desdobrar: largura maior, grade relida sem corte.
        await page.setViewportSize({ width: 768, height: 1024 });
        await sleep(800);
        await gridNoCut(page, 'Fold aberto 768px');
        // Dobrar de novo: volta a 344px sem corte.
        await page.setViewportSize({ width: 344, height: 882 });
        await sleep(800);
        await gridNoCut(page, 'Fold fechado de novo 344px');
        await checkMenuGeometry(page, NARROW_MENU, 'menu após dobrar/desdobrar');
        await shot(page, '15-v6-grade-dobrar-desdobrar');
      } finally { await context.close(); }
    }],

    ['v6-player-faixas-sem-loop-e-rebuffer', async () => {
      const { page } = ctx;
      await ensureHome(page);
      await tapLabel(page, 'Filmes', { prefer: 'menu' });
      await waitFor(page, async () => (await gridNames(page)).includes('Filme Alfa Mock') || null,
        'Filme Alfa Mock na grade', 9000);
      await tapCard(page, 'Filme Alfa Mock');
      await waitState(page, (x) => x.screen === 'screen-detail', 'detalhe do filme v6');
      await page.evaluate(() => window.__E2E_NATIVE__ && window.__E2E_NATIVE__.clear());
      await tapSelector(page, '[data-fid="d-play"]', 'botão Assistir v6');
      await assertPlaying(page, `/movie/${CREDS.username}/${CREDS.password}/1001.mp4`, 'filme v6');
      // O evento 'tracks' do READY não pode disparar chamadas à ponte:
      // o proxy idempotente só chama select* quando a seleção MUDA.
      await sleep(2000);
      const flood = await page.evaluate(() => ({
        selSub: window.__E2E_NATIVE__.callsOf('playerSelectSubtitle').length,
        selAudio: window.__E2E_NATIVE__.callsOf('playerSelectAudio').length,
        tracksEv: window.__E2E_NATIVE__.events.filter((e) => e.type === 'tracks').length,
      }));
      assert(flood.tracksEv >= 1, `READY deveria emitir ao menos 1 evento 'tracks'; eventos=${JSON.stringify(flood)}`);
      assert(flood.selSub === 0 && flood.selAudio === 0,
        `nenhuma chamada select* deveria sair do 'tracks' inicial (loop v5); ${JSON.stringify(flood)}`);
      // Travamento no meio do stream: buffering -> playing, posição avança.
      await page.evaluate(() => window.__E2E_NATIVE__.rebuffer(1200));
      await waitState(page, (x) => x.playerState === 'buffering' || x.playerState === 'playing',
        'rebuffer: estado buffering/playing', 6000);
      const p0 = (await state(page)).native.position;
      await waitFor(page, async () => {
        const s = await state(page);
        return s.playerState === 'playing' && s.native && s.native.position > p0 + 0.5 ? true : null;
      }, 'recuperar do rebuffer com posição avançando', 9000);
      // Troca de legenda: exatamente 1 chamada à ponte, sem inundação.
      // Escolhe o idioma que NÃO está selecionado (o estado persiste
      // entre fluxos na mesma página: outro fluxo pode já ter deixado
      // o inglês ativo, e aí o setter idempotente não chama a ponte).
      const subTarget = await page.evaluate(() => {
        const p = window.__AuraApp.Player;
        const tr = p.subTracks();
        const idx = tr[1] && tr[1].mode !== 'showing' ? 1 : 0;
        const lang = (tr[idx].language || '').toLowerCase();
        return { idx, label: lang.startsWith('eng') || lang === 'en' ? 'Inglês' : 'Português' };
      });
      await ensureOsd(page);
      await tapSelector(page, '#p-subs', 'botão Legendas v6');
      await waitState(page, (x) => x.modalOpen, 'menu de legendas v6 abrir');
      await tapLabel(page, subTarget.label, { prefer: 'modal' });
      await sleep(900);
      const subCalls = await nativeCalls(page, 'playerSelectSubtitle');
      assert(subCalls.length === 1 && subCalls[0].args[0] === subTarget.idx,
        `trocar a legenda deveria chamar playerSelectSubtitle(${subTarget.idx}) exatamente 1×; chamadas=${JSON.stringify(subCalls.map((c) => c.args))}`);
      const subMode = await page.evaluate(() => {
        const p = window.__AuraApp.Player;
        return p.subTracks().map((t) => t.mode);
      });
      assert(subMode[subTarget.idx] === 'showing' && subMode.every((m, i) => i === subTarget.idx || m === 'disabled'),
        `legenda escolhida deveria ficar 'showing' e as demais 'disabled'; modos=${JSON.stringify(subMode)}`);
      // Troca de áudio: exatamente 1 chamada à ponte (mesmo cuidado).
      const auTarget = await page.evaluate(() => {
        const p = window.__AuraApp.Player;
        const a = [...p.v.audioTracks];
        const idx = a[1] && !a[1].enabled ? 1 : 0;
        const lang = (a[idx].language || '').toLowerCase();
        return { idx, label: lang.startsWith('eng') || lang === 'en' ? 'Inglês' : 'Português' };
      });
      await ensureOsd(page);
      await tapSelector(page, '#p-audio', 'botão Áudio v6');
      await waitState(page, (x) => x.modalOpen, 'menu de áudio v6 abrir');
      await tapLabel(page, auTarget.label, { prefer: 'modal' });
      await sleep(900);
      const auCalls = await nativeCalls(page, 'playerSelectAudio');
      assert(auCalls.length === 1 && auCalls[0].args[0] === auTarget.idx,
        `trocar o áudio deveria chamar playerSelectAudio(${auTarget.idx}) exatamente 1×; chamadas=${JSON.stringify(auCalls.map((c) => c.args))}`);
      await back(page);
      await waitState(page, (x) => x.screen === 'screen-detail', 'Voltar do player v6 ao detalhe');
      await ensureHome(page);
    }],

    ['v6-menu-estavel-arraste-real', async () => {
      const { context, page } = await seededPage(browser, origin,
        { width: 344, height: 882 }, { external, mobile: true });
      try {
        await tapLabel(page, 'Filmes', { prefer: 'menu' });
        await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes p/ arraste');
        const before = await menuLabelRects(page);
        assert(before.length === 5, `menu deveria ter 5 rótulos; encontrados=${JSON.stringify(before)}`);
        // Arraste vertical real (toque CDP) com a grade rolando.
        const cdpV = await dragCDP(page, 172, 650, 172, 250, 10);
        const midV = await menuLabelRects(page);
        await cdpV.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(500);
        const afterV = await menuLabelRects(page);
        assert(JSON.stringify(midV) === JSON.stringify(before),
          `rótulos do menu não deveriam mudar DURANTE o arraste vertical; antes=${JSON.stringify(before)} durante=${JSON.stringify(midV)}`);
        assert(JSON.stringify(afterV) === JSON.stringify(before),
          `rótulos do menu não deveriam mudar APÓS o arraste vertical; depois=${JSON.stringify(afterV)}`);
        // Arraste lateral real na grade.
        const cdpH = await dragCDP(page, 300, 400, 60, 400, 10);
        const midH = await menuLabelRects(page);
        await cdpH.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
        await sleep(500);
        const afterH = await menuLabelRects(page);
        assert(JSON.stringify(midH) === JSON.stringify(before),
          `rótulos do menu não deveriam mudar DURANTE o arraste lateral; durante=${JSON.stringify(midH)}`);
        assert(JSON.stringify(afterH) === JSON.stringify(before),
          `rótulos do menu não deveriam mudar APÓS o arraste lateral; depois=${JSON.stringify(afterH)}`);
        const scrolled = await page.evaluate(() => {
          const a = window.__AuraApp;
          return { top: a.Home.grid.top, focus: a.Home.grid.focus, pixels: a.Home.grid.root.scrollTop };
        });
        assert(scrolled.top > 0 || scrolled.focus > 0 || scrolled.pixels > 0,
          `a grade deveria ter rolado com o arraste; ${JSON.stringify(scrolled)}`);
        await checkMenuGeometry(page, NARROW_MENU, 'menu após arrastes reais');
        await shot(page, '15-v6-menu-arraste-real');
      } finally { await context.close(); }
    }],

    ['v6-player-gira-orientacao', async () => {
      const { page } = ctx;
      await ensureHome(page);
      await tapLabel(page, 'Filmes', { prefer: 'menu' });
      await waitFor(page, async () => (await gridNames(page)).includes('Filme Alfa Mock') || null,
        'Filme Alfa Mock na grade p/ girar', 9000);
      await tapCard(page, 'Filme Alfa Mock');
      await waitState(page, (x) => x.screen === 'screen-detail', 'detalhe p/ girar');
      await tapSelector(page, '[data-fid="d-play"]', 'Assistir p/ girar');
      await assertPlaying(page, `/movie/${CREDS.username}/${CREDS.password}/1001.mp4`, 'filme p/ girar');
      // Girar para paisagem no meio da reprodução.
      await page.setViewportSize({ width: 915, height: 412 });
      await sleep(800);
      let s = await state(page);
      assert(s.screen === 'screen-player' && s.playerState === 'playing',
        `girar p/ paisagem não deveria parar o filme; tela=${s.screen} state=${s.playerState}`);
      const pLand = s.native.position;
      await sleep(1200);
      s = await state(page);
      assert(s.native.position > pLand + 0.5,
        `posição deveria avançar em paisagem; ${pLand} -> ${s.native.position}`);
      await ensureOsd(page);
      await tapSelector(page, '#p-play', 'pausar em paisagem');
      await waitFor(page, async () => (await state(page)).native.paused || null,
        'pausar em paisagem');
      await ensureOsd(page);
      await tapSelector(page, '#p-play', 'retomar em paisagem');
      await waitFor(page, async () => {
        const st = await state(page);
        return st.playerState === 'playing' && !st.native.paused ? true : null;
      }, 'retomar em paisagem');
      // Voltar a retrato e sair com Voltar.
      await page.setViewportSize({ width: 412, height: 915 });
      await sleep(800);
      s = await state(page);
      assert(s.screen === 'screen-player' && s.playerState === 'playing',
        `voltar p/ retrato não deveria parar o filme; tela=${s.screen} state=${s.playerState}`);
      await back(page);
      await waitState(page, (x) => x.screen === 'screen-detail', 'Voltar do player após girar');
      await ensureHome(page);
      await checkMenuGeometry(page, NARROW_MENU, 'menu após girar e voltar');
    }],
  ];
}

/* ---------------- fluxos v7 (correções 2026-12-11: fileira + grade fluida) ---------------- */
function v7Flows(ctx) {
  const { browser, origin, external } = ctx;
  // Último card da fileira tem de ficar inteiro na tela (regressão v6: o
  // rect da fileira dentro do zoom devolvia viewport/zoom, vis inflado e
  // o off travava — o card em foco ficava cortado na borda direita).
  const lastCardVisible = async (page, ctxMsg) => {
    const res = await page.evaluate(() => {
      const a = window.__AuraApp;
      const row = a.Home.rows[a.Home.rowIdx];
      const cards = row.el._cards;
      const target = cards.length - 1;
      a.Home.onRowFocus(row, target);
      a.Focus.set(cards[target], { noScroll: true });
      return { n: cards.length, target, transform: row.el._track.style.transform,
        native: document.body.classList.contains('aura-natural'), scrollLeft: row.el._track.scrollLeft };
    });
    assert(res.n >= 2, `${ctxMsg}: fileira deveria ter ao menos 2 cards; n=${res.n}`);
    await sleep(400); // transição do transform (.row-cards, 0.2s)
    const geo = await page.evaluate((target) => {
      const a = window.__AuraApp;
      const row = a.Home.rows[a.Home.rowIdx];
      const r = row.el._cards[target].getBoundingClientRect();
      return { left: Math.round(r.left), right: Math.round(r.right), vw: window.innerWidth };
    }, res.target);
    assert(geo.left >= -1 && geo.right <= geo.vw + 1,
      `${ctxMsg}: último card cortado — left ${geo.left}px right ${geo.right}px viewport ${geo.vw}px`);
    assert(res.native ? res.scrollLeft > 0 :
      (res.transform !== 'translate3d(0px, 0px, 0px)' && res.transform !== 'translate3d(0,0,0)'),
      `${ctxMsg}: fileira deveria ter rolado p/ o último card; transform=${res.transform}`);
    return geo;
  };
  // Grade preenche a largura exata: sem faixa vazia à direita além do padding.
  const gridFillsWidth = async (page, ctxMsg, expectCols) => {
    const res = await page.evaluate(() => {
      const a = window.__AuraApp;
      const g = a.Home.grid;
      const gr = document.getElementById('grid').getBoundingClientRect();
      const cells = [...document.querySelectorAll('#grid .cell')]
        .filter((c) => c.style.display !== 'none')
        .map((c) => c.getBoundingClientRect());
      const firstTop = Math.min(...cells.map((r) => Math.round(r.top)));
      const firstRow = cells.filter((r) => Math.round(r.top) === firstTop);
      const widths = [...new Set(firstRow.map((r) => Math.round(r.width)))];
      const rows = new Set(cells.filter((c) => c.bottom <= gr.bottom + 1 && c.top >= gr.top - 1)
        .map((c) => Math.round(c.top)));
      return {
        cols: g.cols, cells: cells.length, gridRight: Math.round(gr.right),
        maxRight: cells.length ? Math.round(Math.max(...cells.map((r) => r.right))) : 0,
        blankRight: cells.length ? Math.round(gr.right - Math.max(...firstRow.map((r) => r.right))) : 0,
        widths, visibleRows: rows.size,
      };
    });
    assert(res.cells > 0, `${ctxMsg}: nenhuma célula visível na grade`);
    if (expectCols) assert(res.cols === expectCols, `${ctxMsg}: cols=${res.cols} (esperado ${expectCols})`);
    assert(res.blankRight <= 12,
      `${ctxMsg}: faixa vazia à direita de ${res.blankRight}px (grade termina em ${res.gridRight}px, última capa em ${res.maxRight}px)`);
    assert(res.widths.length === 1,
      `${ctxMsg}: capas da 1ª fileira com larguras diferentes: ${res.widths.join(', ')}`);
    assert(res.visibleRows >= 2,
      `${ctxMsg}: grade deveria mostrar ao menos 2 fileiras inteiras; visíveis=${res.visibleRows}`);
    return res;
  };
  return [
    ['v7-fileira-ultimo-card-visivel', async () => {
      for (const [w, h, label] of [[344, 882, 'Fold fechado 344px'], [412, 915, 'Fold fechado 412px']]) {
        const { context, page } = await seededPage(browser, origin,
          { width: w, height: h }, { external, mobile: true });
        try {
          await waitFor(page, () => page.evaluate(() => {
            const a = window.__AuraApp;
            return a && a.Home && a.Home.rows && a.Home.rows.length > 0 &&
              a.Home.rows[0].state === 'ready' && a.Home.rows[0].el ? true : null;
          }), 'primeira fileira pronta', 9000);
          await lastCardVisible(page, label);
          await shot(page, '16-v7-fileira-ultimo-' + w);
        } finally { await context.close(); }
      }
    }],

    ['v7-grade-preenche-largura', async () => {
      for (const [w, h, label, cols] of [
        [344, 882, 'Fold fechado 344px', 3],
        [412, 915, 'Fold fechado 412px', 3],
        [768, 1024, 'Fold aberto 768px', 5],
      ]) {
        const { context, page } = await seededPage(browser, origin,
          { width: w, height: h }, { external, mobile: true });
        try {
          await tapLabel(page, 'Filmes', { prefer: 'menu' });
          await waitFor(page, async () => (await gridNames(page)).length > 0, 'grade de Filmes ' + label);
          await gridFillsWidth(page, label, cols);
          await shot(page, '16-v7-grade-' + w);
        } finally { await context.close(); }
      }
    }],
  ];
}

/* ---------------- runner ---------------- */
async function main() {
  fs.mkdirSync(SHOTS, { recursive: true });
  for (const f of fs.readdirSync(SHOTS)) {
    if (f.endsWith('.png') || f === 'results.json') fs.unlinkSync(path.join(SHOTS, f));
  }
  if (!process.env.E2E_NO_SYNC) {
    const sync = spawnSync('python3', [path.join(REPO, 'android', 'tools', 'sync-web.py')],
      { cwd: REPO, encoding: 'utf8' });
    if (sync.status !== 0) {
      console.error('SETUP FALHOU: sync-web.py\n' + (sync.stdout || '') + (sync.stderr || ''));
      process.exit(2);
    }
    console.log((sync.stdout || '').trim());
  }
  const { chromium } = loadPlaywright();
  const mock = await startMockServer({});
  LOGIN_ORIGIN = mock.origin;
  const external = [];
  console.log(`mock Xtream + www: ${mock.origin} (usuário ${CREDS.username})`);
  let browser;
  try {
    browser = await chromium.launch({ executablePath: findChrome() });
    const context = await browser.newContext({
      viewport: { width: 412, height: 915 }, hasTouch: true, isMobile: true, deviceScaleFactor: 1,
    });
    await context.addInitScript({ path: path.join(E2E_DIR, 'native-stub.js') });
    const page = await context.newPage();
    await guardExternal(page, external);
    page.on('pageerror', (e) => currentNotes.push('pageerror: ' + e.message));

    await page.goto(mock.origin + '/', { waitUntil: 'load' });
    await waitFor(page, () => page.evaluate(() =>
      document.getElementById('boot').classList.contains('hidden')), 'boot inicial');
    const ctx = { page, browser, origin: mock.origin, external };
    const flows = [...controlFlows(ctx), ...remotePlaybackFlows(ctx), ...mainFlows(ctx), ...playerFlows(ctx), ...wideFlows(ctx), ...v5Flows(ctx), ...v6Flows(ctx), ...v7Flows(ctx)]
      .filter(([name]) => !process.env.E2E_ONLY || name.includes(process.env.E2E_ONLY));
    for (const [name, fn] of flows) {
      currentNotes = [];
      const t0 = Date.now();
      try {
        await Promise.race([fn(), sleep(90000).then(() => {
          throw new Error('watchdog: fluxo excedeu 90s (possível travamento do app/harness)');
        })]);
        results.push({ name, ok: true, ms: Date.now() - t0, notes: currentNotes });
        console.log(`PASS  ${name} (${Date.now() - t0}ms)`);
      } catch (e) {
        const msg = String(e && e.message || e);
        results.push({ name, ok: false, ms: Date.now() - t0, error: msg, notes: currentNotes,
          screenshot: `shots/falha-${slug(name)}.png` });
        console.log(`FAIL  ${name} (${Date.now() - t0}ms)\n      ${msg}`);
        const p = name.startsWith('menu-largo') || name.startsWith('resize') || name.startsWith('tv-')
          ? null : page;
        if (p) await shot(p, 'falha-' + name);
        if (p) await ensureHome(p).catch(() => {});
      }
      for (const n of currentNotes) console.log(`      nota: ${n}`);
    }
    await context.close();
  } finally {
    if (browser) await browser.close().catch(() => {});
    await mock.close().catch(() => {});
  }
  const failed = results.filter((r) => !r.ok);
  const report = { when: new Date().toISOString(), origin: mock.origin,
    passed: results.length - failed.length, failed: failed.length,
    externalBlocked: [...new Set(external)].slice(0, 20),
    mockRequests: mock.requests.length, results };
  fs.writeFileSync(path.join(SHOTS, 'results.json'), JSON.stringify(report, null, 2));
  console.log(`\n${report.passed}/${results.length} fluxos passaram; screenshots e results.json em android/e2e/shots/`);
  if (report.externalBlocked.length) {
    console.log('rede externa bloqueada (reprodutibilidade): ' + report.externalBlocked.join(', '));
  }
  process.exit(failed.length ? 1 : 0);
}

main().catch((e) => { console.error('SETUP FALHOU:', e); process.exit(2); });


