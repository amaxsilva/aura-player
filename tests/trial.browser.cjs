// Trial de 7 dias no navegador real: contagem visível, bloqueio ao
// vencer (tela de ativação) e destrave com Premium. O RPC do Supabase
// é simulado por rota — o servidor de verdade é a migration 006.
//   AURA_PLAYWRIGHT_MODULE=<playwright-core> AURA_CHROMIUM_PATH=<chrome> node tests/trial.browser.cjs
const fs = require('node:fs'), http = require('node:http'), path = require('node:path'), assert = require('node:assert/strict');
const { chromium } = require(process.env.AURA_PLAYWRIGHT_MODULE || 'playwright');
(async () => {
  const root = process.env.AURA_APP_ROOT || path.join(__dirname, '../app'), errors = [];
  const server = http.createServer((req, res) => {
    let f = req.url.split('?')[0]; if (f === '/') f = '/index.html';
    try {
      const data = fs.readFileSync(path.join(root, f));
      res.setHeader('Content-Type', f.endsWith('.js') ? 'application/javascript' : f.endsWith('.css') ? 'text/css' : f.endsWith('.png') ? 'image/png' : 'text/html');
      res.end(data);
    } catch { res.statusCode = 404; res.end(); }
  });
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  const browser = await chromium.launch({ headless: true, executablePath: process.env.AURA_CHROMIUM_PATH || undefined, args: ['--no-sandbox'] });
  try {
    const page = await browser.newPage({ viewport: { width: 1920, height: 1080 } });
    page.on('pageerror', e => errors.push(e.message));
    let mode = 'trial';
    await page.route('https://**/*', r => {
      const url = r.request().url();
      if (url.includes('start_or_get_trial')) {
        const now = Date.now();
        const body = mode === 'trial'
          ? { premium_active: false, trial_active: true, started_at: new Date(now).toISOString(), expires_at: new Date(now + 5 * 86400000).toISOString(), server_now: new Date(now).toISOString(), days_left: 5 }
          : mode === 'expired'
            ? { premium_active: false, trial_active: false, started_at: new Date(now - 8 * 86400000).toISOString(), expires_at: new Date(now - 86400000).toISOString(), server_now: new Date(now).toISOString(), days_left: 0 }
            : { premium_active: true, premium_until: new Date(now + 365 * 86400000).toISOString(), trial_active: false, started_at: null, expires_at: null, server_now: new Date(now).toISOString(), days_left: null };
        return r.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(body) });
      }
      return r.fulfill({ status: 503, contentType: 'application/json', body: '{}' });
    });
    await page.addInitScript(() => {
      localStorage.setItem('iptv.iptv_creds', JSON.stringify({ server: 'https://iptv.test', username: 'demo', password: 'demo' }));
    });
    await page.goto('http://127.0.0.1:' + server.address().port);
    // 1) Dentro do teste: chip de contagem visível, sem bloqueio.
    await page.waitForFunction(() => {
      const c = document.getElementById('trial-chip');
      return c && !c.classList.contains('hidden') && /faltam 5 dias/.test(c.textContent);
    }, null, { timeout: 10000 });
    // 2) Venceu: recarrega e cai na tela de ativação.
    mode = 'expired';
    await page.reload();
    await page.waitForFunction(() => document.getElementById('screen-trial').classList.contains('active'), null, { timeout: 10000 });
    const msg = await page.evaluate(() => document.getElementById('trial-msg').textContent);
    assert.match(msg, /7 dias terminou/);
    assert.match(msg, /continuam salvos/);
    if (process.env.AURA_CAPTURE_DIR) await page.screenshot({ path: path.join(process.env.AURA_CAPTURE_DIR, 'aura-trial-encerrado.png') });
    // 3) Premium ativo: destrava e o chip some.
    mode = 'premium';
    await page.reload();
    await page.waitForFunction(() => !document.getElementById('screen-trial').classList.contains('active')
      && document.getElementById('trial-chip').classList.contains('hidden'), null, { timeout: 10000 });
    assert.deepEqual(errors, []);
    console.log(JSON.stringify({ result: 'PASS', checks: 'chip "faltam 5 dias", tela de ativação ao vencer, destrave com Premium; sem erro de página' }));
  } finally { await browser.close(); await new Promise(r => server.close(r)); }
})().catch(e => { console.error(e); process.exitCode = 1; });
