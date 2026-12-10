'use strict';
/* Mock Xtream local + servidor estático dos assets www sincronizados.
   Sem dependências: só http/fs/path do Node.
   Uso standalone: node mock-server.cjs [porta]  (imprime a URL e fica no ar)
   Uso pelo harness: const { startMockServer, CREDS, CATALOG } = require('./mock-server.cjs') */
const http = require('http');
const fs = require('fs');
const path = require('path');

const CREDS = { username: 'e2e', password: 'e2e123' };
const WWW_DEFAULT = path.join(__dirname, '..', 'app', 'src', 'main', 'assets', 'www');

/* ---------------- catálogo fictício determinístico ---------------- */
const MOVIE_CATS = [
  { category_id: '10', category_name: 'Lançamentos Mock', parent_id: 0 },
  { category_id: '11', category_name: 'Ação Mock', parent_id: 0 },
  { category_id: '12', category_name: 'Drama Mock', parent_id: 0 },
];
const SERIES_CATS = [
  { category_id: '20', category_name: 'Lançamentos Séries Mock', parent_id: 0 },
  { category_id: '21', category_name: 'Drama Séries Mock', parent_id: 0 },
];
const LIVE_CATS = [
  { category_id: '30', category_name: 'Notícias Mock', parent_id: 0 },
  { category_id: '31', category_name: 'Esportes Mock', parent_id: 0 },
];

const MOVIE_NAMES = [
  ['Filme Alfa Mock', '11'], ['Filme Bravo Mock', '11'], ['Filme Charlie Mock', '11'],
  ['Filme Delta Mock', '12'], ['Filme Eco Mock', '12'], ['Filme Foxtrot Mock', '12'],
  ['Filme Golfe Mock', '10'], ['Filme Hotel Mock', '10'], ['Filme Índia Mock', '10'],
  ['Filme Juliete Mock', '11'], ['Filme Quilo Mock', '12'], ['Filme Lima Mock', '10'],
];
const SERIES_NAMES = [
  ['Série Alfa Mock', '21'], ['Série Bravo Mock', '21'], ['Série Charlie Mock', '20'],
  ['Série Delta Mock', '20'], ['Série Eco Mock', '21'], ['Série Foxtrot Mock', '20'],
  ['Série Golfe Mock', '21'], ['Série Hotel Mock', '20'],
];
const LIVE_NAMES = [
  ['Canal Alfa Mock', '30'], ['Canal Bravo Mock', '30'], ['Canal Charlie Mock', '31'],
  ['Canal Delta Mock', '31'], ['Canal Eco Mock', '30'], ['Canal Foxtrot Mock', '31'],
];

function movies(origin) {
  return MOVIE_NAMES.map(([name, cat], i) => ({
    num: i + 1, name, stream_type: 'movie', stream_id: 1001 + i,
    stream_icon: `${origin}/poster/movie-${1001 + i}.svg`,
    rating: '8.1', rating_5based: 4.05, added: String(1765000000 + i * 86400),
    category_id: cat, container_extension: 'mp4', custom_sid: '', direct_source: '',
    year: '2024', genre: cat === '11' ? 'Ação' : 'Drama',
  }));
}
function series(origin) {
  return SERIES_NAMES.map(([name, cat], i) => ({
    num: i + 1, name, series_id: 2001 + i,
    cover: `${origin}/poster/series-${2001 + i}.svg`,
    plot: `Sinopse fictícia de ${name}.`, cast: 'Atriz Mock, Ator Mock',
    director: 'Diretora Mock', genre: 'Drama', releaseDate: '2024-03-01',
    rating: '8.4', rating_5based: 4.2, category_id: cat,
    last_modified: String(1765000000 + i * 86400),
  }));
}
function live(origin) {
  return LIVE_NAMES.map(([name, cat], i) => ({
    num: 101 + i, name, stream_type: 'live', stream_id: 4001 + i,
    stream_icon: `${origin}/poster/live-${4001 + i}.svg`,
    epg_channel_id: `mock.${4001 + i}`, added: String(1765000000 + i * 86400),
    category_id: cat, custom_sid: '', tv_archive: 0, direct_source: '', tv_archive_duration: 0,
  }));
}
function episodesFor(seriesId) {
  const base = 3000 + (seriesId - 2001) * 100;
  const mk = (season, n) => ({
    id: String(base + season * 10 + n), episode_num: n, title: `Capítulo ${n} Mock`,
    container_extension: 'mp4', custom_sid: '', added: '1765000000', season,
    info: { duration_secs: 3600, duration: '01:00:00', plot: `Episódio fictício T${season}:E${n}.`, movie_image: '' },
  });
  return { '1': [mk(1, 1), mk(1, 2), mk(1, 3)], '2': [mk(2, 1), mk(2, 2)] };
}

const CATALOG = { MOVIE_CATS, SERIES_CATS, LIVE_CATS, MOVIE_NAMES, SERIES_NAMES, LIVE_NAMES };

function vodInfo(origin, id) {
  const m = movies(origin).find((x) => x.stream_id === id);
  if (!m) return { info: {}, movie_data: {} };
  return {
    info: {
      name: m.name, plot: `Sinopse fictícia de ${m.name}.`, genre: m.genre,
      cast: 'Atriz Mock, Ator Mock', director: 'Diretora Mock', country: 'Brasil',
      releasedate: '2024-05-10', year: '2024', duration_secs: 5400, duration: '01:30:00',
      rating: '8.1', rating_5based: 4.05, age: '12',
      movie_image: m.stream_icon, cover_big: m.stream_icon,
      backdrop_path: [`${origin}/poster/backdrop-${id}.svg`],
    },
    movie_data: { stream_id: id, name: m.name, container_extension: 'mp4', category_id: m.category_id },
  };
}
function seriesInfo(origin, id) {
  const s = series(origin).find((x) => x.series_id === id);
  if (!s) return { info: {}, episodes: {} };
  return {
    info: {
      name: s.name, cover: s.cover, plot: s.plot, cast: s.cast, director: s.director,
      genre: s.genre, releaseDate: s.releaseDate, rating: s.rating, rating_5based: s.rating_5based,
      episode_run_time: '60', backdrop_path: [`${origin}/poster/backdrop-${id}.svg`],
    },
    episodes: episodesFor(id),
    seasons: [
      { season_number: 1, name: 'Temporada 1', episode_count: 3 },
      { season_number: 2, name: 'Temporada 2', episode_count: 2 },
    ],
  };
}
function shortEpg(streamId) {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (s) => Buffer.from(s, 'utf8').toString('base64');
  return {
    epg_listings: [
      { id: '1', epg_id: '1', title: b64('Programa Atual Mock'), description: b64('Descrição fictícia.'),
        start: '', end: '', start_timestamp: now - 900, stop_timestamp: now + 2700, channel_id: `mock.${streamId}` },
      { id: '2', epg_id: '2', title: b64('Programa Seguinte Mock'), description: b64('Descrição fictícia.'),
        start: '', end: '', start_timestamp: now + 2700, stop_timestamp: now + 6300, channel_id: `mock.${streamId}` },
    ],
  };
}

function playerApi(origin, q) {
  if (q.username !== CREDS.username || q.password !== CREDS.password) {
    return { user_info: { auth: 0, status: 'Disabled' }, server_info: {} };
  }
  const action = q.action || '';
  const filterCat = (list) => (q.category_id ? list.filter((x) => String(x.category_id) === String(q.category_id)) : list);
  switch (action) {
    case '':
      return {
        user_info: {
          username: CREDS.username, password: CREDS.password, message: 'mock',
          auth: 1, status: 'Active', exp_date: String(Math.floor(Date.now() / 1000) + 365 * 86400),
          is_trial: '0', active_cons: '0', created_at: '1765000000', max_connections: '2',
          allowed_output_formats: ['m3u8', 'ts', 'mp4'],
        },
        server_info: { url: origin, port: '', https_port: '', server_protocol: 'http', timezone: 'America/Manaus', timestamp_now: Math.floor(Date.now() / 1000) },
      };
    case 'get_vod_categories': return MOVIE_CATS;
    case 'get_vod_streams': return filterCat(movies(origin));
    case 'get_vod_info': return vodInfo(origin, Number(q.vod_id));
    case 'get_series_categories': return SERIES_CATS;
    case 'get_series': return filterCat(series(origin));
    case 'get_series_info': return seriesInfo(origin, Number(q.series_id));
    case 'get_live_categories': return LIVE_CATS;
    case 'get_live_streams': return filterCat(live(origin));
    case 'get_short_epg': return shortEpg(q.stream_id);
    case 'get_simple_data_table': return shortEpg(q.stream_id);
    default: return [];
  }
}

const MIME = { '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.svg': 'image/svg+xml', '.json': 'application/json' };

function posterSvg(label, wide) {
  const hues = [190, 220, 260, 320, 20, 140];
  const hue = hues[[...label].reduce((a, c) => a + c.charCodeAt(0), 0) % hues.length];
  const w = wide ? 960 : 400, h = wide ? 540 : 600;
  const initials = (label.match(/(\d{4})/) || [])[1] || 'MOCK';
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">` +
    `<rect width="100%" height="100%" fill="hsl(${hue},45%,22%)"/>` +
    `<text x="50%" y="52%" font-family="sans-serif" font-size="${wide ? 120 : 110}" fill="#fff" text-anchor="middle">${initials}</text></svg>`;
}

function startMockServer(opts = {}) {
  const wwwDir = opts.wwwDir || WWW_DEFAULT;
  const requests = [];
  const server = http.createServer((req, res) => {
    const u = new URL(req.url, 'http://127.0.0.1');
    const origin = `http://127.0.0.1:${server.address().port}`;
    const send = (code, body, type) => {
      res.writeHead(code, { 'Content-Type': type || 'application/json', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-store' });
      res.end(body);
    };
    if (u.pathname === '/player_api.php') {
      const q = Object.fromEntries(u.searchParams.entries());
      requests.push({ action: q.action || '(auth)', category_id: q.category_id || '', id: q.vod_id || q.series_id || q.stream_id || '' });
      return send(200, JSON.stringify(playerApi(origin, q)));
    }
    if (u.pathname.startsWith('/poster/')) {
      const wide = u.pathname.includes('backdrop') || u.pathname.includes('live-');
      return send(200, posterSvg(decodeURIComponent(u.pathname), wide), 'image/svg+xml');
    }
    if (/^\/(movie|series|live)\//.test(u.pathname)) {
      // Stream de verdade não existe no mock: quem reproduz é o stub nativo.
      // Se o HTML5 tentar carregar, recebe 404 (erro visível, não trava).
      requests.push({ action: '(stream)', path: u.pathname });
      return send(404, JSON.stringify({ error: 'mock: sem stream real' }));
    }
    // estático (assets www)
    let p = decodeURIComponent(u.pathname);
    if (p === '/') p = '/index.html';
    const file = path.normalize(path.join(wwwDir, p));
    if (!file.startsWith(path.normalize(wwwDir))) return send(403, 'forbidden', 'text/plain');
    fs.readFile(file, (err, data) => {
      if (err) return send(404, 'not found: ' + p, 'text/plain');
      send(200, data, MIME[path.extname(file)] || 'application/octet-stream');
    });
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(opts.port || 0, '127.0.0.1', () => {
      const port = server.address().port;
      resolve({ server, port, origin: `http://127.0.0.1:${port}`, requests,
        close: () => new Promise((r) => server.close(r)) });
    });
  });
}

if (require.main === module) {
  startMockServer({ port: Number(process.argv[2]) || 0 }).then(({ origin }) => {
    console.log(`mock Xtream + www em ${origin}  (usuário ${CREDS.username} / senha ${CREDS.password})`);
  });
}
module.exports = { startMockServer, CREDS, CATALOG };
