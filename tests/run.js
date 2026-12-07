/* Testes unitários sem dependências: node tests/run.js */
'use strict';
var assert = require('assert');
var fs = require('fs');
var path = require('path');

global.window = {
  atob: function (s) { return Buffer.from(s, 'base64').toString('binary'); }
};
var app = require(path.join(__dirname, '..', 'app', 'app.js'));
var passed = 0;
function t(name, fn) { fn(); passed++; console.log('ok - ' + name); }

t('normalize remove acentos e pontuação', function () {
  assert.strictEqual(app.normalize('Ação: O Filme!'), 'acao o filme');
  assert.strictEqual(app.normalize('  Série—Teste  '), 'serie teste');
});
t('hash32 é estável e hexadecimal', function () {
  assert.strictEqual(app.hash32('aura'), app.hash32('aura'));
  assert.ok(/^[0-9a-f]{8}$/.test(app.hash32('aura')));
  assert.notStrictEqual(app.hash32('aura'), app.hash32('player'));
});
t('fmtTime', function () {
  assert.strictEqual(app.fmtTime(65), '1:05');
  assert.strictEqual(app.fmtTime(3661), '1:01:01');
  assert.strictEqual(app.fmtTime(0), '0:00');
});
t('normalizeServer com esquema preferido e limpeza', function () {
  assert.strictEqual(app.normalizeServer('servidor:8080', 'https'), 'https://servidor:8080');
  assert.strictEqual(app.normalizeServer('servidor:8080'), 'http://servidor:8080');
  assert.strictEqual(app.normalizeServer('https://servidor:8080/player_api.php?x=1'), 'https://servidor:8080');
  assert.strictEqual(app.hasScheme('https://a'), true);
  assert.strictEqual(app.hasScheme('servidor:8080'), false);
  assert.strictEqual(app.validServer('https://servidor:8080'), true);
  assert.strictEqual(app.validServer('servidor'), false);
});
t('isAdultCategory', function () {
  assert.strictEqual(app.isAdultCategory('Adultos'), true);
  assert.strictEqual(app.isAdultCategory('XXX'), true);
  assert.strictEqual(app.isAdultCategory('Canais 18+'), true);
  assert.strictEqual(app.isAdultCategory('Filmes de Ação'), false);
  assert.strictEqual(app.isAdultCategory('Infantil'), false);
});
t('decodeB64 (EPG) com UTF-8 e falha graciosa', function () {
  var b64 = Buffer.from('Jornal da Noite — edição', 'utf8').toString('base64');
  assert.strictEqual(app.decodeB64(b64), 'Jornal da Noite — edição');
  assert.strictEqual(app.decodeB64(''), '');
});
t('searchList prioriza quem começa com a busca', function () {
  var all = [
    {name: 'O Rei Leão', n: app.normalize('O Rei Leão')},
    {name: 'Rei Arthur', n: app.normalize('Rei Arthur')}
  ];
  var out = app.searchList(all, 'rei');
  assert.strictEqual(out[0].name, 'Rei Arthur');
  assert.strictEqual(out.length, 2);
});
t('epgLine agora/a seguir', function () {
  var now = Date.now() / 1000;
  var line = app.epgLine([
    {title: 'Passado', start: now - 7200, end: now - 3600, now: false},
    {title: 'Atual', start: now - 600, end: now + 600, now: true},
    {title: 'Depois', start: now + 600, end: now + 3600, now: false}
  ]);
  assert.ok(line.indexOf('Agora: Atual') === 0);
  assert.ok(line.indexOf('Depois') > 0);
  assert.strictEqual(app.epgLine([]), '');
});
t('parseSeries agrupa temporadas e episódios', function () {
  var d = {info: {name: 'Série X'}, episodes: {'1': [
    {id: '2', episode_num: 2, season: 1, title: 'B', container_extension: 'mkv', info: {}},
    {id: '1', episode_num: 1, season: 1, title: 'A', container_extension: 'mkv', info: {}}
  ]}};
  var s = app.parseSeries(d, {name: 'Série X', img: ''});
  assert.deepStrictEqual(s.seasons, [1]);
  assert.strictEqual(s.flat[0].title, 'A');
  assert.strictEqual(s.flat.length, 2);
});
t('appinfo consistente com o código', function () {
  var info = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'app', 'appinfo.json'), 'utf8'));
  assert.strictEqual(info.id, 'com.amaxsilva.aura.player');
  assert.strictEqual(info.version, app.APP_VERSION);
  assert.ok(info.appDescription.length <= 60);
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'app', info.icon)));
  assert.ok(fs.existsSync(path.join(__dirname, '..', 'app', info.largeIcon)));
});
t('app.js sem sintaxe moderna (ES5) e sem o id antigo', function () {
  var src = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  assert.ok(src.indexOf('=>') < 0, 'arrow function encontrada');
  assert.ok(!/(^|\s)(let|const)\s/.test(src), 'let/const encontrado');
  assert.ok(!/`[^`]*\$\{/.test(src), 'template string encontrada');
  assert.ok(src.toLowerCase().indexOf('iptv') < 0, 'termo antigo encontrado');
});

var adminCore = require(path.join(__dirname, '..', 'site', 'admin-core.js'));
var DAY = 86400000, NOW = Date.UTC(2026, 11, 6, 12, 0, 0);
t('painel: dias restantes e status do cliente', function () {
  assert.strictEqual(adminCore.daysRemaining(new Date(NOW + 10 * DAY).toISOString(), NOW), 10);
  assert.strictEqual(adminCore.daysRemaining(new Date(NOW - 3 * DAY).toISOString(), NOW), -3);
  assert.strictEqual(adminCore.daysRemaining(null, NOW), null);
  assert.strictEqual(adminCore.customerStatus({premium_active: true, expires_at: new Date(NOW + 200 * DAY).toISOString()}, NOW).key, 'premium');
  assert.strictEqual(adminCore.customerStatus({premium_active: true, expires_at: new Date(NOW + 30 * DAY).toISOString()}, NOW).key, 'vencendo');
  assert.strictEqual(adminCore.customerStatus({premium_active: true, expires_at: null}, NOW).key, 'premium');
  assert.strictEqual(adminCore.customerStatus({premium_active: false, sub_status: 'active', expires_at: new Date(NOW - DAY).toISOString()}, NOW).key, 'vencido');
  assert.strictEqual(adminCore.customerStatus({premium_active: false, sub_status: 'canceled', expires_at: new Date(NOW + 90 * DAY).toISOString()}, NOW).key, 'cancelado');
  assert.strictEqual(adminCore.customerStatus({premium_active: false, sub_status: null, expires_at: null}, NOW).key, 'local');
});
t('painel: valor pago manual (parse e formato)', function () {
  assert.strictEqual(adminCore.parseAmount('49,90'), 49.9);
  assert.strictEqual(adminCore.parseAmount('R$ 1.234,56'), 1234.56);
  assert.strictEqual(adminCore.parseAmount('49.90'), 49.9);
  assert.strictEqual(adminCore.parseAmount(''), null);
  assert.strictEqual(adminCore.parseAmount('abc'), null);
  assert.strictEqual(adminCore.formatBRL(1234.5), 'R$ 1.234,50');
  assert.strictEqual(adminCore.formatBRL(null), '—');
});
t('painel: cadastro de conta Aura (desfechos e mensagens)', function () {
  assert.strictEqual(adminCore.signupOutcome({access_token: 'x', user: {id: '1', identities: [{id: '1'}]}}), 'logada');
  assert.strictEqual(adminCore.signupOutcome({user: {id: '1', identities: [{id: '1'}]}}), 'confirmar-email');
  assert.strictEqual(adminCore.signupOutcome({id: '1', identities: [{id: '1'}]}), 'confirmar-email');
  assert.strictEqual(adminCore.signupOutcome({user: {id: '1', identities: []}}), 'ja-cadastrado');
  assert.ok(/já tem conta/.test(adminCore.signupErrorMessage(new Error('User already registered'))));
  assert.ok(/curta ou fraca/.test(adminCore.signupErrorMessage(new Error('Password should be at least 6 characters'))));
  assert.ok(/curta ou fraca/.test(adminCore.signupErrorMessage(new Error('weak password'))));
  assert.ok(/inválido/.test(adminCore.signupErrorMessage(new Error('Invalid email'))));
  assert.ok(/Não foi possível/.test(adminCore.signupErrorMessage(new Error('boom'))));
  var html = fs.readFileSync(path.join(__dirname, '..', 'site', 'admin.html'), 'utf8');
  assert.ok(html.indexOf('Primeira vez? Criar minha conta Aura') >= 0);
  assert.ok(html.indexOf('signup-pass2') >= 0);
  assert.ok(/não<\/b> dá acesso ao painel/.test(html));
});
t('site sem segredo e sem termo antigo na UI nova', function () {
  var files = ['index.html', 'admin.html', 'admin.js', 'admin-core.js', 'config.js', 'privacidade.html'];
  files.forEach(function (f) {
    var src = fs.readFileSync(path.join(__dirname, '..', 'site', f), 'utf8');
    assert.ok(src.indexOf('service_role') < 0 || /nunca|NUNCA/.test(src), f + ': service_role citado sem aviso');
    assert.ok(!/sb_secret_|service_role['"]?\s*[:=]\s*['"][A-Za-z0-9]/.test(src), f + ': segredo encontrado');
    assert.ok(src.toLowerCase().indexOf('iptv') < 0, f + ': termo antigo encontrado');
  });
  var cfg = fs.readFileSync(path.join(__dirname, '..', 'site', 'config.js'), 'utf8');
  assert.ok(cfg.indexOf('sb_publishable_') >= 0, 'config.js sem chave publishable');
});

t('teclas Samsung normalizadas para os códigos internos', function () {
  assert.strictEqual(app.mapRemoteKey(10009), 461);   // Return -> Back
  assert.strictEqual(app.mapRemoteKey(10252), 179);   // MediaPlayPause
  assert.strictEqual(app.mapRemoteKey(427), 33);      // ChannelUp
  assert.strictEqual(app.mapRemoteKey(428), 34);      // ChannelDown
  assert.strictEqual(app.mapRemoteKey(415), 415);     // Play já é igual
  assert.strictEqual(app.mapRemoteKey(13), 13);
  assert.strictEqual(app.mapRemoteKey(53), 53);       // numérica
});
t('detecção de plataforma', function () {
  assert.strictEqual(app.detectPlatform({webapis: {avplay: {}}}), 'tizen');
  assert.strictEqual(app.detectPlatform({tizen: {}}), 'tizen');
  assert.strictEqual(app.detectPlatform({webOS: {}}), 'webos');
  assert.strictEqual(app.detectPlatform({PalmSystem: {}}), 'webos');
  assert.strictEqual(app.detectPlatform({}), 'browser');
  assert.strictEqual(app.detectPlatform(null), 'browser');
});
t('episódio assistido manual: marcar, desmarcar e preservar', function () {
  var ep = {id: '42', num: 3, season: 2, title: 'O Retorno', dur: 2700, ext: 'mkv'};
  var series = {id: '7', title: 'Série X', poster: 'p.jpg'};
  var novo = app.episodeWatchedRecord(null, ep, series, true, true);
  assert.strictEqual(novo.completed, true);
  assert.strictEqual(novo.position_seconds, 2700);
  assert.strictEqual(novo.duration_seconds, 2700);
  assert.strictEqual(novo.series_id, '7');
  assert.strictEqual(novo.has_next, true);
  var parcial = {position_seconds: 600, duration_seconds: 2700, completed: false,
    title: 'T2:E3 · O Retorno', series_title: 'Série X', poster_url: 'p.jpg', container_ext: 'mkv'};
  var marcado = app.episodeWatchedRecord(parcial, ep, series, true, false);
  assert.strictEqual(marcado.completed, true);
  assert.strictEqual(marcado.position_seconds, 2700);
  assert.strictEqual(marcado.title, 'T2:E3 · O Retorno');
  var desmarcado = app.episodeWatchedRecord(marcado, ep, series, false, false);
  assert.strictEqual(desmarcado.completed, false);
  assert.strictEqual(desmarcado.position_seconds, 0);
  var parcialMantido = app.episodeWatchedRecord(parcial, ep, series, false, true);
  assert.strictEqual(parcialMantido.completed, false);
  assert.strictEqual(parcialMantido.position_seconds, 600);
  var semDuracao = app.episodeWatchedRecord(null, {id: '9', num: 1, season: 1, title: '', dur: 0}, series, true, false);
  assert.strictEqual(semDuracao.completed, true);
  assert.strictEqual(semDuracao.duration_seconds, null);
});
t('pacote Samsung: config.xml, AVPlay e script de build', function () {
  var cfg = fs.readFileSync(path.join(__dirname, '..', 'app', 'config.xml'), 'utf8');
  assert.ok(cfg.indexOf('AuraPlayer.AuraPlayer') >= 0);
  assert.ok(cfg.indexOf('version="' + app.APP_VERSION + '"') >= 0);
  assert.ok(cfg.indexOf('http://tizen.org/privilege/internet') >= 0);
  assert.ok(cfg.indexOf('http://tizen.org/privilege/tv.inputdevice') >= 0);
  assert.ok(cfg.indexOf('src="index.html"') >= 0);
  assert.ok(cfg.toLowerCase().indexOf('iptv') < 0);
  var html = fs.readFileSync(path.join(__dirname, '..', 'app', 'index.html'), 'utf8');
  assert.ok(html.indexOf('$WEBAPIS/webapis/webapis.js') >= 0);
  assert.ok(html.indexOf('application/avplayer') >= 0);
  var src = fs.readFileSync(path.join(__dirname, '..', 'app', 'app.js'), 'utf8');
  assert.ok(src.indexOf('webapis.avplay') >= 0);
  assert.ok(src.indexOf('registerKey') >= 0);
  assert.ok(src.indexOf('✓ Assistido') >= 0);
  var build = fs.readFileSync(path.join(__dirname, '..', 'scripts', 'build-tizen.sh'), 'utf8');
  assert.ok(build.indexOf('TIZEN_PROFILE') >= 0);
  assert.ok(build.indexOf('tizen package -t wgt') >= 0);
  assert.ok(!/password\s*=|senha\s*=/i.test(build), 'script de build com senha');
  var readme = fs.readFileSync(path.join(__dirname, '..', 'README-SAMSUNG.md'), 'utf8');
  assert.ok(readme.indexOf('12345') >= 0);
  assert.ok(readme.indexOf('sdb connect') >= 0);
  assert.ok(readme.indexOf('DUID') >= 0);
});

console.log('\n' + passed + ' testes passaram.');
