// Avatar do perfil renderizado nos dois locais (item 8): tile da tela de
// perfis e círculo lateral do menu. Roda com Chromium real (Playwright):
//   AURA_PLAYWRIGHT_MODULE=<caminho do playwright-core> AURA_CHROMIUM_PATH=<chrome-headless-shell> node tests/avatar.browser.cjs
const fs = require('node:fs'), http = require('node:http'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require(process.env.AURA_PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const root = process.env.AURA_APP_ROOT || path.join(__dirname, '../app'), errors = [], missing = [];
  const server = http.createServer((req, res) => {
    let f = req.url.split('?')[0]; if (f === '/') f = '/index.html';
    try {
      let data = fs.readFileSync(path.join(root, f));
      if (f === '/app.js') data = Buffer.from(data.toString().replace(/\}\)\(\);\s*$/, 'window.testing={paintAvatar:paintAvatar,avatarSvg:avatarSvg,ViewerProfiles:ViewerProfiles,Screens:Screens};})();'));
      res.setHeader('Content-Type', f.endsWith('.js') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.png') ? 'image/png' : 'text/html');
      res.end(data);
    } catch { res.statusCode = 404; res.end(); if (f !== '/favicon.ico') missing.push(f); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.AURA_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript(() => {
      localStorage.setItem('iptv.iptv_creds', JSON.stringify({ server: 'https://iptv.test', username: 'demo', password: 'demo' }));
      localStorage.setItem('iptv.viewer_profiles.local', JSON.stringify([{ id: 'principal', name: 'Amax', color: '#7c8cff', avatar: 'unicornio', isDefault: true, serverId: null, dirty: false }]));
    });
    await page.route('https://**/*', r => r.fulfill({ status: 503, contentType: 'application/json', body: '{}' }));
    await page.goto('http://127.0.0.1:' + server.address().port);
    await page.waitForFunction(() => window.testing && document.getElementById('boot').classList.contains('hidden'));
    // 1) Tela de perfis ("Quem está assistindo?", como abre o app): tile do Unicórnio.
    await page.evaluate(() => window.testing.Screens.show('profiles', { mode: 'choose', fromBoot: true }));
    await page.waitForFunction(() => document.querySelector('.profile-avatar svg'));
    const tile = await page.evaluate(() => {
      const el = document.querySelector('.profile-avatar'), svg = el.querySelector('svg'), b = el.getBoundingClientRect(), sb = svg.getBoundingClientRect();
      return { hasIcon: el.classList.contains('has-icon'), children: svg.childNodes.length, box: [b.width, b.height], svgBox: [sb.width, sb.height] };
    });
    assert.equal(tile.hasIcon, true);
    assert.equal(tile.children, 9);
    assert.deepEqual(tile.box, [220, 220]);
    assert.deepEqual(tile.svgBox, [176, 176]);
    if (process.env.AURA_CAPTURE_DIR) await page.screenshot({ path: path.join(process.env.AURA_CAPTURE_DIR, 'aura-avatar-perfis.png') });
    // 2) Círculo lateral do menu: pinta com o perfil real, como faz Home.updateSyncDot.
    await page.evaluate(() => {
      window.testing.Screens.show('home');
      const p = window.testing.ViewerProfiles.list()[0];
      window.testing.paintAvatar(document.getElementById('nav-profile-avatar'), p);
      const nav = document.querySelector('.nav-item[data-section="profiles"]');
      if (nav) nav.classList.remove('hidden');
    });
    await page.waitForFunction(() => document.querySelector('#nav-profile-avatar svg'));
    const nav = await page.evaluate(() => {
      const el = document.getElementById('nav-profile-avatar'), svg = el.querySelector('svg'), b = el.getBoundingClientRect(), sb = svg.getBoundingClientRect();
      return { hasIcon: el.classList.contains('has-icon'), children: svg.childNodes.length, box: [b.width, b.height], svgBox: [sb.width, sb.height] };
    });
    assert.equal(nav.hasIcon, true);
    assert.equal(nav.children, 9);
    assert.deepEqual(nav.box, [44, 44]);
    assert.deepEqual(nav.svgBox, [38, 38]);
    if (process.env.AURA_CAPTURE_DIR) await page.screenshot({ path: path.join(process.env.AURA_CAPTURE_DIR, 'aura-avatar-nav.png') });
    assert.deepEqual(errors, []);
    assert.deepEqual(missing, []);
    console.log(JSON.stringify({ result: 'PASS', checks: 'avatar Unicórnio renderizado no tile (220px) e no círculo lateral (44px); sem erro de página nem recurso ausente' }));
  } finally { await browser.close(); await new Promise(r => server.close(r)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
