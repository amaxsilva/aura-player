/*
 * Aura Player — reprodutor de mídia para LG webOS
 * ---------------------------------------------------------------
 * Escrito em ES5 (sem let/const, arrow functions, classes, template
 * strings, fetch ou async/await) para rodar em webOS 3.x+ (Chromium 38+).
 *
 * Módulos (nesta ordem no arquivo):
 *   CONFIG, utilitários, Log, LS (localStorage), request (XHR), Bus
 *   Xtream   — API do provedor (player_api.php)
 *   Catalog  — categorias/listas/info com cache e LRU
 *   Store    — progresso e favoritos locais
 *   Sync     — Supabase Auth + REST (fila de pendências, pull/push)
 *   Focus    — gerenciador de foco + navegação espacial (geometria)
 *   Screens  — pilha de telas;  Modal, Toast
 *   VirtualGrid — grade virtualizada (reciclagem de células)
 *   Login, Home, Detail, Player, Settings — telas
 *   init     — inicialização, teclado global, ciclo de vida
 */
(function () {
  'use strict';

  var APP_VERSION = '2.0.5';

  // =========================================================================
  // CONFIGURAÇÃO — preencha antes de empacotar
  // =========================================================================
  var CONFIG = {
    // Plano Premium (sincronização). O plano Local (grátis) não usa isto:
    // sem conta Premium ativa, nenhum dado sai da TV para o Supabase.
    // Projeto Supabase dedicado "Aura Player".
    // Supabase > Project Settings > API. Deixe vazio para usar só localmente.
    SUPABASE_URL: 'https://mispwjrqhqpplokokalr.supabase.co',
    // Chave pública "anon" (ou "publishable"). NUNCA coloque a service_role aqui.
    SUPABASE_ANON_KEY: 'sb_publishable_7hE2Wl9yXvQFWGJ7IxUwZA_P-0TSV58',

    REQUEST_TIMEOUT_MS: 25000,
    CATALOG_TTL_MS: 6 * 60 * 60 * 1000,      // validade do cache de categorias
    MAX_CACHED_CATEGORIES: 12,                // listas por categoria mantidas em memória
    PROGRESS_LOCAL_INTERVAL_MS: 5000,         // grava progresso local a cada 5 s
    PROGRESS_REMOTE_INTERVAL_MS: 30000,       // envia ao Supabase a cada 30 s
    SYNC_FLUSH_INTERVAL_MS: 20000,            // tenta esvaziar a fila a cada 20 s
    SYNC_PULL_INTERVAL_MS: 5 * 60 * 1000,     // busca novidades a cada 5 min
    COMPLETE_RATIO: 0.93,                     // >= 93% assistido = concluído
    MIN_RESUME_SECONDS: 30,                   // abaixo disso não oferece "continuar"
    NEXT_EPISODE_NOTICE_SECONDS: 120, // modal aparece faltando 2 min (créditos)
    NEXT_EPISODE_COUNTDOWN_SECONDS: 10, // contagem no modo 'Só ao terminar o episódio'
    NEXT_EPISODE_AUTO_DEFAULT_SECONDS: 30, // padrão do próximo episódio automático (Configurações > Reprodução)
    SUPPORT_EMAIL: 'costac404@gmail.com', // Contato público de suporte e sugestões.
    SEEK_STEP: 10,
    SEARCH_DEBOUNCE_MS: 350,
    SEARCH_MAX_RESULTS: 600,
    LOAD_TIMEOUT_MS: 30000,                   // tempo máx. para começar a tocar
    STALL_TIMEOUT_MS: 25000,                  // buffering travado
    MAX_LOCAL_PROGRESS: 400,
    EPG_CACHE_MS: 5 * 60 * 1000,
    ENTITLEMENT_RECHECK_MS: 10 * 60 * 1000
  };

  var KEY = {
    LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40, ENTER: 13,
    BACK: 461, ESC: 27, BACKSPACE: 8,
    PLAY: 415, PAUSE: 19, PLAY_PAUSE: 179, STOP: 413, FF: 417, RW: 412,
    CH_UP: 33, CH_DOWN: 34, PAGE_UP: 33, PAGE_DOWN: 34, RED: 403, GREEN: 404, YELLOW: 405, BLUE: 406
  };
  var DIRS = {37: 'left', 38: 'up', 39: 'right', 40: 'down'};
  function isBack(code) { return code === KEY.BACK || code === KEY.ESC || code === KEY.BACKSPACE; }

  // =========================================================================
  // Utilitários
  // =========================================================================
  function $(id) { return document.getElementById(id); }
  function el(tag, cls, text) {
    var e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined && text !== null) e.textContent = String(text);
    return e;
  }
  function extend(a, b) { for (var k in b) { if (Object.prototype.hasOwnProperty.call(b, k)) a[k] = b[k]; } return a; }
  function isArr(a) { return Object.prototype.toString.call(a) === '[object Array]'; }
  function clamp(v, a, b) { return v < a ? a : (v > b ? b : v); }
  function num(v) { var n = parseFloat(v); return isFinite(n) ? n : 0; }
  function str(v) { return v === undefined || v === null ? '' : String(v); }
  function pad(n) { return n < 10 ? '0' + n : String(n); }
  function fmtTime(s) {
    s = Math.max(0, Math.floor(s || 0));
    var h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), ss = s % 60;
    return h ? h + ':' + pad(m) + ':' + pad(ss) : m + ':' + pad(ss);
  }
  function firstOf(v) {
    if (isArr(v)) { for (var i = 0; i < v.length; i++) { if (v[i]) return String(v[i]); } return ''; }
    return v ? String(v) : '';
  }
  function nowIso() { return new Date().toISOString(); }
  function toMs(iso) {
    if (!iso) return 0;
    var t = Date.parse(String(iso).replace(/(\.\d{3})\d+/, '$1'));
    return isFinite(t) ? t : 0;
  }
  function makeErr(code, message, status, data) {
    var e = new Error(message);
    e.code = code; e.status = status || 0; e.data = data;
    return e;
  }
  function hash32(s) {
    var h = 0x811c9dc5;
    for (var i = 0; i < s.length; i++) {
      h ^= s.charCodeAt(i);
      h = (h + ((h << 1) + (h << 4) + (h << 7) + (h << 8) + (h << 24))) >>> 0;
    }
    return ('0000000' + h.toString(16)).slice(-8);
  }
  function uuid() {
    var b = [], i;
    if (window.crypto && window.crypto.getRandomValues) {
      var a = new Uint8Array(16); window.crypto.getRandomValues(a);
      for (i = 0; i < 16; i++) b.push(a[i]);
    } else { for (i = 0; i < 16; i++) b.push(Math.floor(Math.random() * 256)); }
    b[6] = (b[6] & 15) | 64; b[8] = (b[8] & 63) | 128;
    var h = '';
    for (i = 0; i < 16; i++) { h += ('0' + b[i].toString(16)).slice(-2); if (i === 3 || i === 5 || i === 7 || i === 9) h += '-'; }
    return h;
  }
  // Normaliza para busca: minúsculas, sem acentos, pontuação vira espaço.
  // Mantém caracteres não latinos (títulos em coreano/japonês continuam pesquisáveis).
  function normalize(s) {
    s = str(s).toLowerCase();
    if (typeof s.normalize === 'function') {
      try { s = s.normalize('NFD').replace(/[̀-ͯ]/g, ''); } catch (e) { /* motor sem suporte: segue o fallback abaixo */ }
    }
    s = s.replace(/[àáâãäå]/g, 'a').replace(/[èéêë]/g, 'e').replace(/[ìíîï]/g, 'i')
         .replace(/[òóôõö]/g, 'o').replace(/[ùúûü]/g, 'u').replace(/ç/g, 'c').replace(/ñ/g, 'n');
    return s.replace(/[\s\-_.,:;!?'"`´()\[\]{}\/\\|·•–—+*&#@%$~^<>=]+/g, ' ').replace(/^\s+|\s+$/g, '');
  }
  function initials(name) {
    var w = str(name).replace(/[^\wÀ-ÿ\s]/g, ' ').split(/\s+/), out = '';
    for (var i = 0; i < w.length && out.length < 2; i++) { if (w[i]) out += w[i].charAt(0).toUpperCase(); }
    return out || '?';
  }
  function hostOf(url) { var m = /^https?:\/\/([^\/?#]+)/i.exec(str(url)); return m ? m[1] : str(url); }
  function findIndex(arr, fn) { for (var i = 0; i < arr.length; i++) { if (fn(arr[i], i)) return i; } return -1; }
  // Categoria adulta pelo nome (controle parental). Conservador: só termos claros.
  function isAdultCategory(name) {
    var n = ' ' + normalize(name) + ' ';
    return / (adult|adulto|adultos|xxx|porn|porno|erotic|erotico|erotica|hentai|18) /.test(n) ||
           /\+18|18\+/.test(str(name));
  }
  // EPG do Xtream vem em base64 (UTF-8). Falha graciosa: devolve o texto cru.
  function decodeB64(s) {
    s = str(s);
    if (!s) return '';
    try {
      var bin = window.atob(s.replace(/\s+/g, ''));
      try { return decodeURIComponent(escape(bin)); } catch (e) { return bin; }
    } catch (e) { return s; }
  }
  function fmtClock(ts) {
    var d = new Date(num(ts) * 1000);
    return isFinite(d.getTime()) ? pad(d.getHours()) + ':' + pad(d.getMinutes()) : '';
  }
  // Texto vindo do serviço: remove marcação e espaços repetidos.
  // Campo ausente continua ausente — detalhe nunca é inventado.
  function cleanText(v) {
    return str(v).replace(/<[^>]*>/g, ' ')
      .replace(/&nbsp;/gi, ' ').replace(/&amp;/gi, '&').replace(/&quot;/gi, '"').replace(/&#39;|&apos;/gi, "'")
      .replace(/\s+/g, ' ').replace(/^\s+|\s+$/g, '');
  }
  // "01:47:00", "107 min", "1h47" ou segundos -> "1h 47min" / "47min".
  function fmtDurationText(v, secs) {
    var s = num(secs), m;
    if (!s) {
      var t = cleanText(v);
      if (!t) return '';
      m = /^(\d+):(\d{2})(?::(\d{2}))?$/.exec(t);
      if (m) s = (+m[1]) * 3600 + (+m[2]) * 60 + (+(m[3] || 0));
      else {
        m = /(\d+)\s*h(?:\s*(\d+)\s*(?:min|m)?)?/i.exec(t);
        if (m) s = (+m[1]) * 3600 + (+(m[2] || 0)) * 60;
        else if (/^\d+$/.test(t)) s = (+t) * 60;   // número solto do serviço = minutos
        else return t;
      }
    }
    if (!s) return '';
    var mins = Math.round(s / 60), h = Math.floor(mins / 60);
    return h ? h + 'h' + (mins % 60 ? ' ' + pad(mins % 60) + 'min' : '') : mins + 'min';
  }
  // Classificação indicativa como o serviço mandar: "16", "L", "PG-13"...
  function ageRatingText(v) {
    var t = cleanText(v).toUpperCase();
    if (!t || t === '0' || t === 'NR' || t === 'N/A') return '';
    if (t === 'L' || t === 'LIVRE' || t === 'G') return 'Livre';
    if (/^\d{1,2}$/.test(t)) return t + ' anos';
    return t.length <= 8 ? t : '';
  }
  function ratingText(r) {
    r = num(r);
    return r > 0 ? '★ ' + (Math.round(r * 10) / 10).toFixed(1).replace('.', ',') : '';
  }
  // Elenco/direção: no máximo alguns nomes, sem cortar no meio da palavra.
  function peopleText(v, max) {
    var parts = cleanText(v).split(/\s*[,;]\s*/), out = [];
    for (var i = 0; i < parts.length && out.length < (max || 6); i++) if (parts[i]) out.push(parts[i]);
    return out.join(', ');
  }

  var Scale = { s: 1 };
  function applyScale() {
    var w = window.innerWidth || 1920, h = window.innerHeight || 1080;
    var s = Math.min(w / 1920, h / 1080);
    if (!isFinite(s) || s <= 0) s = 1;
    Scale.s = s;
    var app = $('app'), t = 'scale(' + s + ')';
    app.style.webkitTransform = t; app.style.transform = t;
  }

  // =========================================================================
  // Log — nunca imprime senha, token ou URL de stream com credenciais
  // =========================================================================
  var Log = (function () {
    function redact(v) {
      var s;
      if (v && typeof v === 'object' && v.message) s = (v.code ? v.code + ': ' : '') + v.message + (v.status ? ' (HTTP ' + v.status + ')' : '');
      else if (typeof v === 'string') s = v;
      else { try { s = JSON.stringify(v); } catch (e) { s = String(v); } }
      return String(s)
        .replace(/(\/(?:live|movie|series)\/)[^\/\s]+\/[^\/\s]+\//gi, '$1***/***/')
        .replace(/(username|password|access_token|refresh_token|apikey)=([^&\s"]+)/gi, '$1=***')
        .replace(/("(?:password|access_token|refresh_token)"\s*:\s*")[^"]*"/gi, '$1***"')
        .replace(/Bearer\s+[A-Za-z0-9\-_.]+/g, 'Bearer ***');
    }
    function out(level, msg, extra) {
      if (!window.console) return;
      var line = '[IPTV] ' + redact(msg) + (extra !== undefined ? ' | ' + redact(extra) : '');
      var fn = console[level] || console.log;
      try { fn.call(console, line); } catch (e) { /* console indisponível */ }
    }
    return {
      redact: redact,
      info: function (m, e) { out('log', m, e); },
      warn: function (m, e) { out('warn', m, e); },
      error: function (m, e) { out('error', m, e); }
    };
  })();

  // =========================================================================
  // LS — localStorage com tratamento de dados corrompidos e cota cheia.
  // Atenção: localStorage NÃO é um cofre seguro (ver README).
  // =========================================================================
  var LS = {
    p: 'iptv.',
    get: function (k, def) {
      try {
        var v = window.localStorage.getItem(this.p + k);
        if (v === null || v === undefined) return def;
        return JSON.parse(v);
      } catch (e) { Log.warn('Dado local inválido descartado: ' + k, e); this.del(k); return def; }
    },
    set: function (k, v) {
      try { window.localStorage.setItem(this.p + k, JSON.stringify(v)); return true; }
      catch (e) { Log.warn('Falha ao gravar localmente: ' + k, e); return false; }
    },
    del: function (k) {
      try { window.localStorage.removeItem(this.p + k); } catch (e) { Log.warn('Falha ao remover ' + k, e); }
    },
    keys: function () {
      var out = [];
      try {
        var ls = window.localStorage;
        if (ls && typeof ls.key === 'function' && typeof ls.length === 'number') {
          for (var i = 0; i < ls.length; i++) { var k = ls.key(i); if (k && k.indexOf(this.p) === 0) out.push(k.slice(this.p.length)); }
        }
      } catch (e) { /* sem varredura: segue com a chave atual */ }
      return out;
    }
  };

  // =========================================================================
  // HTTP (XMLHttpRequest) com timeout e cancelamento
  // =========================================================================
  function Cancel() { this.cancelled = false; this.xhrs = []; }
  Cancel.prototype.cancel = function () {
    this.cancelled = true;
    for (var i = 0; i < this.xhrs.length; i++) { try { this.xhrs[i].abort(); } catch (e) { /* já finalizado */ } }
    this.xhrs = [];
  };

  function request(o) {
    return new Promise(function (resolve, reject) {
      if (o.cancel && o.cancel.cancelled) { reject(makeErr('aborted', 'Cancelado')); return; }
      var xhr = new XMLHttpRequest(), done = false;
      function finish(fn, val) { if (done) return; done = true; fn(val); }
      try { xhr.open(o.method || 'GET', o.url, true); }
      catch (e) { reject(makeErr('bad_url', 'Endereço inválido')); return; }
      xhr.timeout = o.timeout || CONFIG.REQUEST_TIMEOUT_MS;
      if (o.headers) { for (var h in o.headers) { if (o.headers.hasOwnProperty(h)) xhr.setRequestHeader(h, o.headers[h]); } }
      xhr.onload = function () {
        var txt = xhr.responseText, data = null;
        if (txt) { try { data = JSON.parse(txt); } catch (e) { data = txt; } }
        if (xhr.status >= 200 && xhr.status < 300) finish(resolve, data);
        else finish(reject, makeErr('http', 'HTTP ' + xhr.status, xhr.status, data));
      };
      xhr.onerror = function () { finish(reject, makeErr('network', 'Falha de rede')); };
      xhr.ontimeout = function () { finish(reject, makeErr('timeout', 'Tempo esgotado')); };
      xhr.onabort = function () { finish(reject, makeErr('aborted', 'Cancelado')); };
      if (o.cancel) o.cancel.xhrs.push(xhr);
      try { xhr.send(o.body !== undefined ? JSON.stringify(o.body) : null); }
      catch (e) { finish(reject, makeErr('network', 'Falha ao enviar requisição')); }
    });
  }

  function errMsg(err) {
    if (!err) return 'Erro inesperado.';
    switch (err.code) {
      case 'timeout': return 'O servidor demorou demais para responder. Verifique a URL e a conexão da TV.';
      case 'network': return 'Não foi possível conectar. Verifique a URL, a porta e a internet da TV.';
      case 'bad_url': return 'URL do servidor inválida.';
      case 'auth': case 'account': case 'bad_response': return err.message;
      case 'http':
        if (err.status === 401 || err.status === 403) return 'Acesso negado pelo servidor (credenciais inválidas ou bloqueadas).';
        if (err.status === 404) return 'Endereço não encontrado. Confira a URL do servidor.';
        if (err.status >= 500) return 'Servidor indisponível no momento (erro ' + err.status + ').';
        return 'O servidor respondeu com erro ' + err.status + '.';
      default: return err.message || 'Erro inesperado.';
    }
  }

  // =========================================================================
  // Bus — eventos simples entre módulos
  // =========================================================================
  // Som de abertura original e leve: dois tons gerados, sem arquivo.
  var StartupSound = {
    played: false, armed: false,
    enabled: function () { return LS.get('startup_sound', true) !== false; },
    setEnabled: function (on) { LS.set('startup_sound', !!on); },
    play: function () {
      if (this.played || !this.enabled()) return;
      var AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      var self = this;
      try {
        var ctx = this.ctx || (this.ctx = new AC());
        var start = function () {
          if (self.played) return;
          self.played = true;
          var t = ctx.currentTime, notes = [523.25, 783.99, 1046.5];
          for (var i = 0; i < notes.length; i++) {
            var osc = ctx.createOscillator(), gain = ctx.createGain();
            osc.type = 'sine'; osc.frequency.value = notes[i];
            gain.gain.setValueAtTime(0.0001, t + i * 0.16);
            gain.gain.exponentialRampToValueAtTime(0.12, t + i * 0.16 + 0.04);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + i * 0.16 + 0.8);
            osc.connect(gain); gain.connect(ctx.destination);
            osc.start(t + i * 0.16); osc.stop(t + i * 0.16 + 0.9);
          }
        };
        if (ctx.state === 'suspended' && ctx.resume) {
          var pr = ctx.resume();
          if (pr && pr.then) pr.then(function () { if (ctx.state === 'running') start(); else self.arm(); }, function () { self.arm(); });
          else self.arm();
        } else start();
      } catch (e) { /* autoplay bloqueado: silêncio, sem erro */ }
    },
    arm: function () {
      if (this.armed || this.played) return;
      this.armed = true;
      var self = this;
      var once = function () {
        document.removeEventListener('keydown', once, true);
        document.removeEventListener('click', once, true);
        self.play();
      };
      document.addEventListener('keydown', once, true);
      document.addEventListener('click', once, true);
    }
  };

  var Bus = {
    h: {},
    on: function (n, f) { (this.h[n] = this.h[n] || []).push(f); },
    emit: function (n, a) {
      var l = this.h[n] || [];
      for (var i = 0; i < l.length; i++) { try { l[i](a); } catch (e) { Log.error('Falha no handler ' + n, e); } }
    }
  };

  // =========================================================================
  // Toast
  // =========================================================================
  var Toast = {
    t: null,
    show: function (msg, ms) {
      var e = $('toast');
      e.textContent = msg; e.classList.remove('hidden');
      clearTimeout(this.t);
      this.t = setTimeout(function () { e.classList.add('hidden'); }, ms || 2800);
    }
  };

  // =========================================================================
  // Demonstração — catálogo fictício para conhecer o app e para o QA da loja,
  // sem provedor. Só streams públicos de teste e filmes abertos (Blender
  // Foundation, CC BY 3.0, com crédito nas sinopses). Nada aqui é salvo como
  // serviço do usuário: entrar não grava credencial nem perfil, os dados de
  // progresso/favoritos ficam isolados pelo sourceId da demonstração e a
  // sincronização Premium fica desligada enquanto ela está ativa. O uso real
  // exige a fonte licenciada do próprio usuário.
  // =========================================================================
  var Demo = {
    active: false,
    creds: {server: 'demo://aura-player', username: 'demonstracao', password: 'demonstracao'},
    streams: {
      'live:9001': 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      'live:9002': 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
      'live:9003': 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
      'movie:9101': 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      'movie:9102': 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8',
      'movie:9103': 'https://devstreaming-cdn.apple.com/videos/streaming/examples/img_bipbop_adv_example_fmp4/master.m3u8',
      'series:92011': 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
      'series:92012': 'https://demo.unified-streaming.com/k8s/features/stable/video/tears-of-steel/tears-of-steel.ism/.m3u8'
    },
    cats: {
      get_vod_categories: [{category_id: 'demo-filmes', category_name: 'Demonstração — filmes abertos'}],
      get_series_categories: [{category_id: 'demo-series', category_name: 'Demonstração — séries de exemplo'}],
      get_live_categories: [{category_id: 'demo-canais', category_name: 'Demonstração — canais de exemplo'}]
    },
    lists: {
      get_vod_streams: [
        {stream_id: 9101, name: 'Big Buck Bunny (demonstração)', stream_icon: '', rating: 8, container_extension: 'm3u8', category_id: 'demo-filmes', year: '2008'},
        {stream_id: 9102, name: 'Tears of Steel (demonstração)', stream_icon: '', rating: 7, container_extension: 'm3u8', category_id: 'demo-filmes', year: '2012'},
        {stream_id: 9103, name: 'Vídeo de teste HLS (demonstração)', stream_icon: '', rating: 0, container_extension: 'm3u8', category_id: 'demo-filmes', year: ''}
      ],
      get_series: [
        {series_id: 9201, name: 'Série de Exemplo (demonstração)', cover: '', rating: 8, category_id: 'demo-series', releaseDate: '2026'}
      ],
      get_live_streams: [
        {stream_id: 9001, name: 'Canal Exemplo 1 (demonstração)', stream_icon: '', category_id: 'demo-canais', num: 1},
        {stream_id: 9002, name: 'Canal Exemplo 2 (demonstração)', stream_icon: '', category_id: 'demo-canais', num: 2},
        {stream_id: 9003, name: 'Canal Exemplo 3 (demonstração)', stream_icon: '', category_id: 'demo-canais', num: 3}
      ]
    },
    info: {
      '9101': {info: {name: 'Big Buck Bunny (demonstração)', plot: 'Filme aberto da Blender Foundation (CC BY 3.0), exibido só para demonstrar o reprodutor. O uso real do Aura Player exige a fonte licenciada do próprio usuário.', genre: 'Animação', releasedate: '2008', duration: '10 min', duration_secs: 634, rating: 8}, movie_data: {container_extension: 'm3u8'}},
      '9102': {info: {name: 'Tears of Steel (demonstração)', plot: 'Filme aberto da Blender Foundation (CC BY 3.0), exibido só para demonstrar o reprodutor. O uso real do Aura Player exige a fonte licenciada do próprio usuário.', genre: 'Ficção científica', releasedate: '2012', duration: '12 min', duration_secs: 734, rating: 7}, movie_data: {container_extension: 'm3u8'}},
      '9103': {info: {name: 'Vídeo de teste HLS (demonstração)', plot: 'Stream público de teste para demonstrar a reprodução. O uso real do Aura Player exige a fonte licenciada do próprio usuário.', genre: 'Teste', releasedate: '', duration: '', duration_secs: 0, rating: 0}, movie_data: {container_extension: 'm3u8'}}
    },
    seriesInfo: {
      '9201': {
        info: {name: 'Série de Exemplo (demonstração)', plot: 'Episódios de exemplo com filmes abertos da Blender Foundation (CC BY 3.0), só para demonstrar temporadas, episódios e próximo episódio.', genre: 'Exemplo', releaseDate: '2026', rating: 8, cover: ''},
        episodes: {'1': [
          {id: '92011', episode_num: 1, season: 1, title: 'Episódio de exemplo 1 — Big Buck Bunny', container_extension: 'm3u8', info: {plot: 'Demonstração com filme aberto (CC BY 3.0).', duration_secs: 634, duration: '10 min'}},
          {id: '92012', episode_num: 2, season: 1, title: 'Episódio de exemplo 2 — Tears of Steel', container_extension: 'm3u8', info: {plot: 'Demonstração com filme aberto (CC BY 3.0).', duration_secs: 734, duration: '12 min'}}
        ]}
      }
    },
    b64: function (s) {
      try { return btoa(unescape(encodeURIComponent(s))); } catch (e) { return s; }
    },
    response: function (params) {
      var action = params && params.action;
      if (!action) return {user_info: {auth: 1, status: 'Active', username: 'demonstracao'}};
      if (this.cats[action]) return this.cats[action];
      if (this.lists[action]) {
        var list = this.lists[action];
        if (params.category_id) {
          return list.filter(function (x) { return str(x.category_id) === str(params.category_id); });
        }
        return list;
      }
      if (action === 'get_vod_info') return this.info[str(params.vod_id)] || {info: {}, movie_data: {}};
      if (action === 'get_series_info') return this.seriesInfo[str(params.series_id)] || {info: {}, episodes: {}};
      if (action === 'get_short_epg') {
        var now = Math.floor(Date.now() / 1000);
        return {epg_listings: [
          {title: this.b64('Programa de exemplo (demonstração)'), description: this.b64('Guia de programação fictício da demonstração.'), start_timestamp: now - 900, stop_timestamp: now + 2700},
          {title: this.b64('Próximo programa de exemplo'), description: this.b64('Guia de programação fictício da demonstração.'), start_timestamp: now + 2700, stop_timestamp: now + 6300}
        ]};
      }
      return [];
    },
    streamUrl: function (kind, id) {
      return this.streams[kind + ':' + id] || '';
    },
    enter: function () {
      this.active = true;
      Xtream.setCreds(this.creds);
      Sync.selectAccount(this.creds);
      Xtream.userInfo = {auth: 1, status: 'Active', username: 'demonstracao'};
      Catalog.reset();
      Toast.show('Modo demonstração: conteúdo de exemplo. Conecte sua própria fonte licenciada para o uso real.', 5000);
      Screens.replace('home');
    },
    exit: function () {
      this.active = false;
      Sync.selectAccount(null);
      Xtream.setCreds(null);
      Xtream.userInfo = null;
      Catalog.reset();
      Screens.replace('login');
    }
  };

  // =========================================================================
  // Xtream — API do provedor
  // =========================================================================
  var Xtream = {
    creds: null, userInfo: null, sourceId: null,
    // Host normalizado: http/https, barra final e maiúsculas não criam
    // uma "origem" nova (era isso que órfãva o histórico ao reconectar).
    hostOf: function (server) {
      return str(server).toLowerCase().replace(/^https?:\/\//, '').replace(/\/+$/, '');
    },
    sourceIdFor: function (server, username) {
      var base = this.hostOf(server) + '|' + username;
      return 'x' + hash32(base) + hash32(base.split('').reverse().join(''));
    },
    // IDs que versões anteriores geravam para o mesmo serviço (com esquema).
    legacySourceIds: function (c) {
      if (!c) return [];
      var out = [], seen = {}, self = this;
      [c.server, 'http://' + this.hostOf(c.server), 'https://' + this.hostOf(c.server),
       'http://' + this.hostOf(c.server) + '/', 'https://' + this.hostOf(c.server) + '/'].forEach(function (srv) {
        var base = srv.toLowerCase() + '|' + c.username;
        var id = 'x' + hash32(base) + hash32(base.split('').reverse().join(''));
        if (!seen[id]) { seen[id] = 1; out.push(id); }
      });
      var cur = this.sourceIdFor(c.server, c.username);
      if (!seen[cur]) out.push(cur);
      return out;
    },
    setCreds: function (c) {
      this.creds = c;
      // Identificador da origem: hash de host+usuário (sem senha/esquema).
      this.sourceId = c ? this.sourceIdFor(c.server, c.username) : null;
    },
    hasScheme: function (s) { return /^https?:\/\//i.test(str(s).replace(/^\s+/, '')); },
    normalizeServer: function (s, scheme) {
      s = str(s).replace(/\s+/g, '');
      if (!s) return '';
      if (!/^https?:\/\//i.test(s)) s = (scheme || 'https') + '://' + s;
      s = s.replace(/\/(player_api\.php|get\.php|xmltv\.php)(\?.*)?$/i, '');
      s = s.replace(/[?#].*$/, '').replace(/\/+$/, '');
      return s;
    },
    validServer: function (s) { return /^https?:\/\/[^\/\s:]+(:\d{1,5})?(\/.*)?$/i.test(s); },
    call: function (params, cancel, creds) {
      if (Demo.active && !creds) return Promise.resolve(Demo.response(params));
      var c = creds || this.creds;
      if (!c) return Promise.reject(makeErr('auth', 'Sem serviço conectado.'));
      var url = c.server + '/player_api.php?username=' + encodeURIComponent(c.username) + '&password=' + encodeURIComponent(c.password);
      for (var k in params) { if (params.hasOwnProperty(k)) url += '&' + k + '=' + encodeURIComponent(params[k]); }
      return request({url: url, cancel: cancel}).then(function (d) {
        if (d === null || typeof d === 'string') throw makeErr('bad_response', 'Resposta inválida do servidor IPTV.');
        return d;
      });
    },
    authenticate: function (creds) {
      return this.call({}, null, creds).then(function (d) {
        var ui = d.user_info;
        if (!ui) throw makeErr('bad_response', 'O servidor não respondeu como esperado. Confira a URL.');
        if (String(ui.auth) !== '1') throw makeErr('auth', 'Usuário ou senha inválidos.');
        var st = str(ui.status || 'Active');
        if (st.toLowerCase() !== 'active') {
          var map = {expired: 'expirada', banned: 'bloqueada', disabled: 'desativada'};
          throw makeErr('account', 'Conta do serviço ' + (map[st.toLowerCase()] || st) + '.');
        }
        return ui;
      }, function (err) {
        if (err.code === 'http' && (err.status === 401 || err.status === 403)) throw makeErr('auth', 'Usuário ou senha inválidos.');
        throw err;
      });
    },
    // EPG curto (agora/a seguir) do canal ao vivo. Nem todo painel suporta:
    // quem chama trata a falha e simplesmente não mostra a programação.
    shortEpg: function (streamId, cancel) {
      return this.call({action: 'get_short_epg', stream_id: streamId, limit: 4}, cancel).then(function (d) {
        var list = (d && d.epg_listings) || [], out = [], now = Date.now() / 1000;
        for (var i = 0; i < list.length; i++) {
          var e = list[i] || {};
          var start = num(e.start_timestamp), end = num(e.stop_timestamp);
          if (!start && e.start) start = Date.parse(str(e.start).replace(' ', 'T')) / 1000;
          if (!end && e.end) end = Date.parse(str(e.end).replace(' ', 'T')) / 1000;
          out.push({title: decodeB64(e.title), desc: decodeB64(e.description),
            start: start, end: end, now: start <= now && (!end || end > now)});
        }
        out.sort(function (a, b) { return a.start - b.start; });
        return out;
      });
    },
    streamUrl: function (kind, id, ext) {
      if (Demo.active) return Demo.streamUrl(kind, id);
      var c = this.creds;
      return c.server + '/' + kind + '/' + encodeURIComponent(c.username) + '/' + encodeURIComponent(c.password) + '/' + id + '.' + (ext || 'mp4');
    }
  };

  // =========================================================================
  // Parental — PIN local + ocultar categorias adultas.
  // O PIN é um dissuasor doméstico (hash local), não segurança forte:
  // quem tem acesso físico/DevMode à TV pode contornar. Documentado.
  // =========================================================================
  var Parental = {
    unlocked: false, dirty: false,
    cfg: function () { var c = LS.get('parental', null); return (c && typeof c === 'object') ? c : {}; },
    hasPin: function () { return !!this.cfg().pinHash; },
    hideAdult: function () { var c = this.cfg(); return c.hideAdult !== false; },
    filtering: function () { return this.hasPin() && this.hideAdult() && !this.unlocked; },
    hashPin: function (pin) {
      var h = 'aura-pin|' + str(pin), i;
      for (i = 0; i < 200; i++) h = hash32(h + '|' + pin);
      return h;
    },
    setPin: function (pin) { var c = this.cfg(); c.pinHash = this.hashPin(pin); if (c.hideAdult === undefined) c.hideAdult = true; LS.set('parental', c); this.unlocked = true; this.dirty = true; },
    checkPin: function (pin) { return this.hasPin() && this.cfg().pinHash === this.hashPin(pin); },
    removePin: function () { var c = this.cfg(); delete c.pinHash; LS.set('parental', c); this.unlocked = false; this.dirty = true; },
    setHideAdult: function (v) { var c = this.cfg(); c.hideAdult = !!v; LS.set('parental', c); this.dirty = true; }
  };

  // =========================================================================
  // Catalog — categorias, listas e detalhes com cache
  // =========================================================================
  function slim(type, r) {
    var o;
    if (type === 'movie') {
      o = {type: 'movie', id: str(r.stream_id), name: str(r.name), img: str(r.stream_icon),
           rating: num(r.rating) || (num(r.rating_5based) ? num(r.rating_5based) * 2 : 0),
           ext: str(r.container_extension) || 'mp4', cat: str(r.category_id)};
      if (r.year) o.year = str(r.year).slice(0, 4);
      if (r.genre) o.genre = cleanText(r.genre);
    } else if (type === 'series') {
      o = {type: 'series', id: str(r.series_id), name: str(r.name), img: str(r.cover),
           rating: num(r.rating) || (num(r.rating_5based) ? num(r.rating_5based) * 2 : 0),
           cat: str(r.category_id)};
      if (r.genre) o.genre = cleanText(r.genre);
      var rd = str(r.releaseDate || r.release_date || r.year);
      if (rd) o.year = rd.slice(0, 4);
    } else {
      o = {type: 'live', id: str(r.stream_id), name: str(r.name), img: str(r.stream_icon), cat: str(r.category_id), num: str(r.num)};
    }
    var added = num(r.added || r.last_modified);
    if (added) o.added = added;
    o.n = normalize(o.name);
    return o;
  }

  var Catalog = {
    A: {
      movie: {cats: 'get_vod_categories', list: 'get_vod_streams', info: 'get_vod_info', idParam: 'vod_id'},
      series: {cats: 'get_series_categories', list: 'get_series', info: 'get_series_info', idParam: 'series_id'},
      live: {cats: 'get_live_categories', list: 'get_live_streams'}
    },
    catsMem: {}, catsRawMem: {}, adultIds: {}, epgMem: {}, listMem: {}, lru: [], allMem: {}, allP: {}, infoMem: {}, infoLru: [], counts: {}, _countT: null,
    reset: function () { this.catsMem = {}; this.catsRawMem = {}; this.adultIds = {}; this.epgMem = {}; this.listMem = {}; this.lru = []; this.allMem = {}; this.allP = {}; this.infoMem = {}; this.infoLru = []; this.counts = {}; },
    invalidateCats: function () { this.catsMem = {}; this.allMem = {}; this.allP = {}; this.listMem = {}; this.lru = []; },
    clearPersisted: function () {
      var sid = Xtream.sourceId, t = ['movie', 'series', 'live'];
      for (var i = 0; i < t.length; i++) { LS.del('cats.' + sid + '.' + t[i]); LS.del('counts.' + sid + '.' + t[i]); }
    },
    // Quantidade de títulos por categoria (persistida para aparecer já na próxima abertura).
    countsFor: function (type) {
      if (!this.counts[type]) { var c = LS.get('counts.' + Xtream.sourceId + '.' + type, null); this.counts[type] = (c && typeof c === 'object' && !isArr(c)) ? c : {}; }
      return this.counts[type];
    },
    getCount: function (type, catId) { var c = this.countsFor(type)[catId]; return typeof c === 'number' ? c : null; },
    setCount: function (type, catId, n) {
      var self = this, c = this.countsFor(type);
      if (c[catId] === n) return;
      c[catId] = n;
      clearTimeout(this._countT);
      this._countT = setTimeout(function () { for (var t in self.counts) LS.set('counts.' + Xtream.sourceId + '.' + t, self.counts[t]); }, 1500);
    },
    slimAll: function (type, d) {
      var out = [];
      if (!isArr(d)) return out;
      for (var i = 0; i < d.length; i++) { var r = d[i]; if (r && typeof r === 'object') { var s = slim(type, r); if (s.id) out.push(s); } }
      return out;
    },
    categoriesRaw: function (type) {
      var self = this;
      if (this.catsRawMem[type]) return Promise.resolve(this.catsRawMem[type]);
      var key = 'cats.' + Xtream.sourceId + '.' + type, cached = LS.get(key, null);
      if (cached && isArr(cached.items) && Date.now() - cached.ts < CONFIG.CATALOG_TTL_MS) {
        this.catsRawMem[type] = cached.items;
        this.noteAdult(type, cached.items);
        return Promise.resolve(cached.items);
      }
      return Xtream.call({action: this.A[type].cats}).then(function (d) {
        var arr = [];
        if (isArr(d)) {
          for (var i = 0; i < d.length; i++) {
            if (d[i] && d[i].category_id !== undefined) arr.push({id: str(d[i].category_id), name: str(d[i].category_name) || 'Sem nome'});
          }
        }
        self.catsRawMem[type] = arr;
        self.noteAdult(type, arr);
        LS.set(key, {ts: Date.now(), items: arr});
        return arr;
      });
    },
    noteAdult: function (type, cats) {
      var ids = {};
      for (var i = 0; i < cats.length; i++) if (isAdultCategory(cats[i].name)) ids[cats[i].id] = 1;
      this.adultIds[type] = ids;
    },
    categories: function (type) {
      var self = this;
      if (this.catsMem[type]) return Promise.resolve(this.catsMem[type]);
      return this.categoriesRaw(type).then(function (cats) {
        var out = Parental.filtering()
          ? cats.filter(function (c) { return !isAdultCategory(c.name); })
          : cats;
        self.catsMem[type] = out;
        return out;
      });
    },
    filterAdultItems: function (type, items) {
      if (!Parental.filtering()) return items;
      var ids = this.adultIds[type] || {};
      return items.filter(function (it) { return !ids[it.cat]; });
    },
    epg: function (streamId) {
      var self = this, k = Xtream.sourceId + '|' + streamId, m = this.epgMem[k];
      if (m && Date.now() - m.ts < CONFIG.EPG_CACHE_MS) return Promise.resolve(m.items);
      return Xtream.shortEpg(streamId).then(function (items) {
        self.epgMem[k] = {ts: Date.now(), items: items};
        return items;
      });
    },
    items: function (type, catId, cancel) {
      var self = this;
      if (catId === '__all') return this.all(type);
      if (Parental.filtering() && this.adultIds[type] && this.adultIds[type][catId]) return Promise.resolve([]);
      if (this.allMem[type]) {
        var all = this.allMem[type], out = [];
        for (var i = 0; i < all.length; i++) { if (all[i].cat === catId) out.push(all[i]); }
        return Promise.resolve(out);
      }
      var k = type + '|' + catId, m = this.listMem[k];
      if (m && Date.now() - m.ts < CONFIG.CATALOG_TTL_MS) { this.touch(k); return Promise.resolve(m.items); }
      return Xtream.call({action: this.A[type].list, category_id: catId}, cancel).then(function (d) {
        var items = self.slimAll(type, d);
        self.listMem[k] = {ts: Date.now(), items: items};
        self.touch(k);
        self.setCount(type, catId, items.length);
        return items;
      });
    },
    touch: function (k) {
      var i = this.lru.indexOf(k);
      if (i >= 0) this.lru.splice(i, 1);
      this.lru.push(k);
      while (this.lru.length > CONFIG.MAX_CACHED_CATEGORIES) delete this.listMem[this.lru.shift()];
    },
    // Catálogo completo de um tipo (para "Todos" e para a busca).
    // Para controlar memória, só um tipo completo fica em memória por vez.
    all: function (type) {
      var self = this;
      if (this.allMem[type]) return Promise.resolve(this.filterAdultItems(type, this.allMem[type]));
      // Garante os ids adultos conhecidos antes de filtrar (controle parental).
      if (Parental.filtering() && !this.adultIds[type]) {
        return this.categoriesRaw(type).then(function () { return self.all(type); },
          function () { return self.all(type); });
      }
      if (this.allP[type]) return this.allP[type];
      var p = Xtream.call({action: this.A[type].list}).then(function (d) {
        var items = self.slimAll(type, d);
        for (var t in self.allMem) { if (t !== type) delete self.allMem[t]; }
        self.allMem[type] = items;
        self.allP[type] = null;
        items = self.filterAdultItems(type, items);
        var cnt = {};
        for (var x = 0; x < items.length; x++) cnt[items[x].cat] = (cnt[items[x].cat] || 0) + 1;
        for (var cid in cnt) self.setCount(type, cid, cnt[cid]);
        for (var i = self.lru.length - 1; i >= 0; i--) {
          if (self.lru[i].indexOf(type + '|') === 0) { delete self.listMem[self.lru[i]]; self.lru.splice(i, 1); }
        }
        return items;
      }, function (e) { self.allP[type] = null; throw e; });
      this.allP[type] = p;
      return p;
    },
    info: function (type, id, cancel) {
      var self = this, k = type + '|' + id;
      if (this.infoMem[k]) return Promise.resolve(this.infoMem[k]);
      var params = {action: this.A[type].info};
      params[this.A[type].idParam] = id;
      return Xtream.call(params, cancel).then(function (d) {
        self.infoMem[k] = d;
        self.infoLru.push(k);
        while (self.infoLru.length > 40) delete self.infoMem[self.infoLru.shift()];
        return d;
      });
    }
  };

  function searchList(all, nq) {
    var toks = nq.split(' '), starts = [], rest = [];
    for (var i = 0; i < all.length; i++) {
      var n = all[i].n, ok = true;
      for (var j = 0; j < toks.length; j++) { if (n.indexOf(toks[j]) < 0) { ok = false; break; } }
      if (!ok) continue;
      if (n.indexOf(nq) === 0) starts.push(all[i]); else rest.push(all[i]);
      if (starts.length + rest.length >= CONFIG.SEARCH_MAX_RESULTS) break;
    }
    return starts.concat(rest);
  }

  // =========================================================================
  // Store — progresso e favoritos locais (fonte imediata da interface)
  // =========================================================================
  function episodeWatchedRecord(prev, ep, series, watched, hasNext) {
    prev = prev || {};
    ep = ep || {};
    series = series || {};
    var dur = num(prev.duration_seconds) || num(ep.dur) || 0;
    var pos = num(prev.position_seconds);
    if (watched) {
      if (dur > 0) pos = dur;
    } else if (dur > 0 && pos >= dur * CONFIG.COMPLETE_RATIO) {
      pos = 0;
    }
    return {
      content_type: 'episode',
      content_id: String(ep.id),
      series_id: String(series.id),
      season_number: ep.season,
      episode_number: ep.num,
      position_seconds: Math.round(pos * 10) / 10,
      duration_seconds: dur ? Math.round(dur) : null,
      completed: !!watched,
      title: prev.title || ((ep.season !== undefined ? 'T' + ep.season + ':E' + ep.num : '') + (ep.title ? ' · ' + ep.title : '')),
      series_title: prev.series_title || series.title || null,
      poster_url: prev.poster_url || series.poster || null,
      container_ext: prev.container_ext || ep.ext || null,
      has_next: hasNext !== undefined ? !!hasNext : prev.has_next
    };
  }

  // =========================================================================
  // Store — progresso e favoritos locais (fonte imediata da interface)
  // =========================================================================
  var Store = {
    progress: {}, favs: {}, continuePrefs: {}, seriesKnown: {}, deletedProgress: {}, _t: null, profileId: 'principal',
    load: function () {
      this.profileId = ViewerProfiles.effectiveId();
      var p = LS.get(Sync.storageKey('progress'), {}), f = LS.get(Sync.storageKey('favorites'), {});
      this.progress = (p && typeof p === 'object' && !isArr(p)) ? p : {};
      this.favs = (f && typeof f === 'object' && !isArr(f)) ? f : {};
      var cp = LS.get(Sync.storageKey('continue_preferences'), {});
      this.continuePrefs = cp && typeof cp === 'object' && !isArr(cp) ? cp : {};
      var sk = LS.get(Sync.storageKey('series_known'), {});
      this.seriesKnown = sk && typeof sk === 'object' && !isArr(sk) ? sk : {};
      // Remoções de progresso aguardando envio à nuvem (item 10): sem
      // elas, um pull antes do DELETE traria o registro de volta.
      var dp = LS.get(Sync.storageKey('progress_deleted'), {});
      this.deletedProgress = dp && typeof dp === 'object' && !isArr(dp) ? dp : {};
      this.adoptLegacySources();
    },
    // Registros gravados com source_id antigo (URL com http/https ou barra)
    // são re-chaveados para a origem atual, sem apagar o original da nuvem.
    adoptLegacySources: function () {
      var sid = Xtream.sourceId;
      if (!sid || !Xtream.creds) return;
      var legacy = Xtream.legacySourceIds(Xtream.creds), self = this, changed = false;
      ['progress', 'favs', 'continuePrefs', 'deletedProgress'].forEach(function (mapName) {
        var map = self[mapName], adds = [];
        for (var k in map) {
          if (!map.hasOwnProperty(k)) continue;
          var r = map[k];
          if (!r || !r.source_id || r.source_id === sid || legacy.indexOf(r.source_id) < 0) continue;
          var nk = sid + '|' + r.content_type + '|' + r.content_id;
          var cur = map[nk];
          if (!cur || toMs(r.client_updated_at) > toMs(cur.client_updated_at)) {
            var copy = {}; for (var f in r) if (r.hasOwnProperty(f)) copy[f] = r[f];
            copy.source_id = sid; adds.push([nk, copy]);
          }
        }
        adds.forEach(function (pair) { map[pair[0]] = pair[1]; changed = true; });
      });
      if (changed) this.persist();
    },
    key: function (type, id, src) { return (src || Xtream.sourceId) + '|' + type + '|' + id; },
    persist: function () {
      var self = this;
      if (this._t) return;
      this._t = setTimeout(function () { self._t = null; self.flushNow(); }, 1000);
    },
    flushNow: function () {
      if (this._t) { clearTimeout(this._t); this._t = null; }
      this.trim(CONFIG.MAX_LOCAL_PROGRESS);
      // Grava nas chaves do perfil CARREGADO, não do efetivo: ao expirar o
      // Premium o efetivo já voltou ao Principal, mas os dados em memória
      // ainda são do outro perfil e não podem cair nas chaves erradas.
      var pid = this.profileId;
      if (!LS.set(Sync.storageKeyFor('progress', pid), this.progress)) { this.trim(150); LS.set(Sync.storageKeyFor('progress', pid), this.progress); }
      LS.set(Sync.storageKeyFor('favorites', pid), this.favs);
      LS.set(Sync.storageKeyFor('continue_preferences', pid), this.continuePrefs);
      LS.set(Sync.storageKeyFor('series_known', pid), this.seriesKnown);
      LS.set(Sync.storageKeyFor('progress_deleted', pid), this.deletedProgress);
    },
    trim: function (max) {
      var keys = [], k;
      for (k in this.progress) { if (this.progress.hasOwnProperty(k)) keys.push(k); }
      if (keys.length <= max) return;
      var self = this;
      keys.sort(function (a, b) { return toMs(self.progress[b].client_updated_at) - toMs(self.progress[a].client_updated_at); });
      for (var i = max; i < keys.length; i++) {
        if (!Sync.isPending('progress', keys[i])) delete this.progress[keys[i]];
      }
    },
    getProgress: function (type, id) { return this.progress[this.key(type, id)] || null; },
    setProgress: function (rec) {
      rec.source_id = Xtream.sourceId;
      rec.client_updated_at = nowIso();
      var k = this.key(rec.content_type, rec.content_id);
      var prev = this.progress[k];
      if (prev && prev.has_next !== undefined && rec.has_next === undefined) rec.has_next = prev.has_next;
      this.progress[k] = rec;
      // Assistir de novo depois de remover: o registro novo vence — a
      // remoção pendente daquele título deixa de valer.
      if (this.deletedProgress[k]) { delete this.deletedProgress[k]; delete Sync.pending['progress-delete::' + k]; }
      this.persist();
      return k;
    },
    setEpisodeWatched: function (ep, series, watched, hasNext) {
      var prev = this.getProgress('episode', ep.id);
      var rec = episodeWatchedRecord(prev, ep, series, watched, hasNext);
      var k = this.setProgress(rec);
      this.flushNow();
      Sync.enqueue('progress', k);
      return rec;
    },
    seriesRecs: function (seriesId) {
      var out = [], sid = Xtream.sourceId;
      for (var k in this.progress) {
        var r = this.progress[k];
        if (r && r.source_id === sid && r.content_type === 'episode' && String(r.series_id) === String(seriesId)) out.push(r);
      }
      return out;
    },
    // Episódio novo: guarda localmente quantos episódios a série tinha da
    // última vez. Primeira observação só cria a base (sem selo); se depois
    // a contagem crescer, marca hasNew até a pessoa abrir a série.
    noteSeriesEpisodes: function (seriesId, flat, acknowledge) {
      var id = String(seriesId), list = isArr(flat) ? flat : [], last = list.length ? list[list.length - 1] : null;
      var lastKey = last ? (last.season + ':' + last.num + ':' + last.id) : '';
      var prev = this.seriesKnown[id], hasNew = false;
      if (prev && list.length > num(prev.count)) hasNew = !acknowledge;
      else if (prev && prev.hasNew && !acknowledge) hasNew = true;
      this.seriesKnown[id] = {source_id: Xtream.sourceId, count: list.length, last: lastKey,
        hasNew: hasNew, client_updated_at: nowIso()};
      this.persist();
      return hasNew;
    },
    hasNewEpisode: function (seriesId) {
      var r = this.seriesKnown[String(seriesId)];
      return !!(r && r.hasNew && r.source_id === Xtream.sourceId);
    },
    isContinueHidden: function (type, id) {
      var r = this.continuePrefs[this.key(type, id)]; return !!(r && r.is_hidden);
    },
    setContinueHidden: function (type, id, hidden) {
      if ((type !== 'movie' && type !== 'series') || id === undefined || id === null || !str(id)) return;
      var k = this.key(type, id);
      this.continuePrefs[k] = {source_id: Xtream.sourceId, content_type: type, content_id: String(id),
        is_hidden: !!hidden, client_updated_at: nowIso()};
      this.persist(); Bus.emit('data-changed'); // preferência só local: sem tabela no banco Premium dedicado
    },
    // "Remover de Continuar assistindo" apaga de verdade (item 10): tira
    // o registro de progresso desta TV e, com Premium ativo, apaga a linha
    // em watch_history (DELETE via API do app; política
    // watch_history_delete_own já permite). Série apaga os episódios
    // dela; filme apaga o filme; nada mais é tocado.
    noteDeleted: function (key, rec) {
      this.deletedProgress[key] = {source_id: rec.source_id, content_type: rec.content_type, content_id: String(rec.content_id),
        series_id: rec.series_id ? String(rec.series_id) : null,
        profile_id: ViewerProfiles.serverId() || null, client_updated_at: nowIso()};
      Sync.enqueue('progress-delete', key);
    },
    removeContinue: function (type, id) {
      if ((type !== 'movie' && type !== 'series') || id === undefined || id === null || !str(id)) return 0;
      var sid = Xtream.sourceId, self = this, removed = 0, k, r;
      if (type === 'movie') {
        k = this.key('movie', id); r = this.progress[k];
        if (r && r.source_id === sid) { self.noteDeleted(k, r); delete self.progress[k]; removed++; }
      } else {
        for (k in this.progress) {
          if (!this.progress.hasOwnProperty(k)) continue;
          r = this.progress[k];
          if (r && r.source_id === sid && r.content_type === 'episode' && String(r.series_id) === String(id)) {
            self.noteDeleted(k, r); delete self.progress[k]; removed++;
          }
        }
      }
      var pk = this.key(type, id);
      var hadPref = !!this.continuePrefs[pk];
      if (hadPref) delete this.continuePrefs[pk];
      if (removed || hadPref) { this.persist(); Bus.emit('data-changed'); }
      return removed;
    },
    progressInfo: function (item) {
      var r = item.type === 'movie' ? this.getProgress('movie', item.id) : null;
      if (item.type === 'series') {
        var records = this.seriesRecs(item.id);
        for (var i = 0; i < records.length; i++) if (!r || toMs(records[i].client_updated_at) > toMs(r.client_updated_at)) r = records[i];
      }
      var ratio = r && !r.completed && r.duration_seconds && r.position_seconds >= CONFIG.MIN_RESUME_SECONDS ? r.position_seconds / r.duration_seconds : 0;
      var label = '';
      if (r && item.type === 'series') label = (r.completed ? 'Visto: ' : '') +
        (r.season_number ? 'T' + r.season_number + ' · ' : '') + (r.episode_number ? 'Ep. ' + r.episode_number : 'Em andamento');
      else if (ratio) label = fmtTime(r.position_seconds) + ' / ' + fmtTime(r.duration_seconds);
      return {ratio: ratio, label: label};
    },
    continueItems: function (type) {
      var sid = Xtream.sourceId, list = [], k, r;
      if (type === 'movie') {
        for (k in this.progress) {
          r = this.progress[k];
          if (r && r.source_id === sid && r.content_type === 'movie' && !this.isContinueHidden('movie', r.content_id) && !r.completed && r.position_seconds >= CONFIG.MIN_RESUME_SECONDS) {
            list.push({type: 'movie', id: r.content_id, name: r.title || 'Filme', img: r.poster_url || '', ext: r.container_ext || 'mp4',
              prog: r.duration_seconds ? r.position_seconds / r.duration_seconds : 0, _t: toMs(r.client_updated_at)});
          }
        }
      } else if (type === 'series') {
        var latest = {};
        for (k in this.progress) {
          r = this.progress[k];
          if (r && r.source_id === sid && r.content_type === 'episode' && r.series_id) {
            var cur = latest[r.series_id];
            if (!cur || toMs(r.client_updated_at) > toMs(cur.client_updated_at)) latest[r.series_id] = r;
          }
        }
        for (k in latest) {
          r = latest[k];
          // Regra: some de "Continuar" quando o último episódio visto foi concluído
          // e não havia próximo episódio (série terminada).
          if (this.isContinueHidden('series', r.series_id) || (r.completed && r.has_next === false)) continue;
          list.push({type: 'series', id: String(r.series_id), name: r.series_title || r.title || 'Série', img: r.poster_url || '',
            prog: (!r.completed && r.duration_seconds) ? r.position_seconds / r.duration_seconds : 0, _t: toMs(r.client_updated_at)});
        }
      }
      list.sort(function (a, b) { return b._t - a._t; });
      for (var i = 0; i < list.length; i++) list[i].n = normalize(list[i].name);
      return list;
    },
    isFav: function (type, id) { var r = this.favs[this.key(type, id)]; return !!(r && !r.is_deleted); },
    toggleFav: function (item) {
      var k = this.key(item.type, item.id), on = !this.isFav(item.type, item.id);
      this.favs[k] = {
        source_id: Xtream.sourceId, content_type: item.type, content_id: String(item.id),
        title: item.name || null, poster_url: item.img || null, container_ext: item.ext || null,
        is_deleted: !on, client_updated_at: nowIso()
      };
      this.persist();
      Sync.enqueue('favorite', k);
      Bus.emit('fav-changed', k);
      return on;
    },
    favItems: function (filter) {
      var sid = Xtream.sourceId, out = [];
      for (var k in this.favs) {
        var r = this.favs[k];
        if (!r || r.is_deleted || r.source_id !== sid) continue;
        if (filter && filter !== 'all' && r.content_type !== filter) continue;
        out.push({type: r.content_type, id: String(r.content_id), name: r.title || '', img: r.poster_url || '',
          ext: r.container_ext || (r.content_type === 'movie' ? 'mp4' : ''), n: normalize(r.title), _t: toMs(r.client_updated_at)});
      }
      if (LS.get('fav_sort', 'recent') === 'name') out.sort(function (a, b) { return a.n < b.n ? -1 : (a.n > b.n ? 1 : b._t - a._t); });
      else out.sort(function (a, b) { return b._t - a._t; });
      return out;
    },
    // Incorpora linhas vindas do Supabase: vence o client_updated_at mais novo.
    mergeRemote: function (kind, rows) {
      if (!isArr(rows)) return false;
      var map = kind === 'progress' ? this.progress : (kind === 'continue' ? this.continuePrefs : this.favs), changed = false;
      for (var i = 0; i < rows.length; i++) {
        var row = rows[i];
        if (!row || !row.source_id || !row.content_type || row.content_id === undefined) continue;
        var k = row.source_id + '|' + row.content_type + '|' + row.content_id, local = map[k];
        // Remoção pendente (item 10): o pull não pode ressuscitar um
        // registro que o usuário apagou e ainda não subiu como DELETE.
        if (kind === 'progress' && this.deletedProgress[k]) continue;
        if (local && toMs(local.client_updated_at) >= toMs(row.client_updated_at)) continue;
        var rec = {};
        for (var f in row) { if (row.hasOwnProperty(f) && f !== 'user_id' && f !== 'id' && f !== 'profile_id') rec[f] = row[f]; }
        if (kind === 'progress') {
          rec.position_seconds = num(rec.position_seconds);
          rec.duration_seconds = rec.duration_seconds === null ? null : num(rec.duration_seconds);
          if (local && local.has_next !== undefined) rec.has_next = local.has_next;
        }
        rec.content_id = String(rec.content_id);
        map[k] = rec;
        changed = true;
      }
      if (changed) this.persist();
      return changed;
    }
  };

  // SHA-256 somente para separar o armazenamento local por credencial.
  // Não autentica o usuário; a autorização continua sendo JWT + RLS.
  function syncLocalHash(value) {
    var text = unescape(encodeURIComponent(value)), words = [], i, j, t, a, b, c, d, e, f, g, h;
    var H = [0x6a09e667,0xbb67ae85,0x3c6ef372,0xa54ff53a,0x510e527f,0x9b05688c,0x1f83d9ab,0x5be0cd19];
    var K = [0x428a2f98,0x71374491,0xb5c0fbcf,0xe9b5dba5,0x3956c25b,0x59f111f1,0x923f82a4,0xab1c5ed5,
      0xd807aa98,0x12835b01,0x243185be,0x550c7dc3,0x72be5d74,0x80deb1fe,0x9bdc06a7,0xc19bf174,
      0xe49b69c1,0xefbe4786,0x0fc19dc6,0x240ca1cc,0x2de92c6f,0x4a7484aa,0x5cb0a9dc,0x76f988da,
      0x983e5152,0xa831c66d,0xb00327c8,0xbf597fc7,0xc6e00bf3,0xd5a79147,0x06ca6351,0x14292967,
      0x27b70a85,0x2e1b2138,0x4d2c6dfc,0x53380d13,0x650a7354,0x766a0abb,0x81c2c92e,0x92722c85,
      0xa2bfe8a1,0xa81a664b,0xc24b8b70,0xc76c51a3,0xd192e819,0xd6990624,0xf40e3585,0x106aa070,
      0x19a4c116,0x1e376c08,0x2748774c,0x34b0bcb5,0x391c0cb3,0x4ed8aa4a,0x5b9cca4f,0x682e6ff3,
      0x748f82ee,0x78a5636f,0x84c87814,0x8cc70208,0x90befffa,0xa4506ceb,0xbef9a3f7,0xc67178f2];
    function R(x,n) { return (x >>> n) | (x << (32-n)); }
    for (i=0;i<text.length;i++) words[i>>2] = (words[i>>2] || 0) | text.charCodeAt(i) << (24-(i%4)*8);
    words[text.length>>2] = (words[text.length>>2] || 0) | 0x80 << (24-(text.length%4)*8);
    words[(((text.length+8)>>6)+1)*16-1] = text.length*8;
    for (i=0;i<words.length;i+=16) {
      var w=[];
      for (j=0;j<64;j++) {
        if (j<16) w[j]=words[i+j] | 0;
        else { var x=w[j-15], y=w[j-2]; w[j]=((R(x,7)^R(x,18)^(x>>>3)) + w[j-16] + (R(y,17)^R(y,19)^(y>>>10)) + w[j-7]) | 0; }
      }
      a=H[0];b=H[1];c=H[2];d=H[3];e=H[4];f=H[5];g=H[6];h=H[7];
      for (j=0;j<64;j++) {
        t=(h+(R(e,6)^R(e,11)^R(e,25))+((e&f)^((~e)&g))+K[j]+w[j]) | 0;
        var t2=((R(a,2)^R(a,13)^R(a,22))+((a&b)^(a&c)^(b&c))) | 0;
        h=g;g=f;f=e;e=(d+t)|0;d=c;c=b;b=a;a=(t+t2)|0;
      }
      H[0]=(H[0]+a)|0;H[1]=(H[1]+b)|0;H[2]=(H[2]+c)|0;H[3]=(H[3]+d)|0;
      H[4]=(H[4]+e)|0;H[5]=(H[5]+f)|0;H[6]=(H[6]+g)|0;H[7]=(H[7]+h)|0;
    }
    var hex=''; for(i=0;i<8;i++) hex+=('00000000'+(H[i]>>>0).toString(16)).slice(-8); return hex;
  }


  // =========================================================================
  // ViewerProfiles — perfis de exibição do Premium (quem está assistindo).
  // NÃO são perfis de serviço: continua um serviço conectado por vez, com a
  // credencial só na TV. Cada perfil tem favoritos, Continuar assistindo,
  // episódios assistidos e selo de episódio novo separados. Os dados que já
  // existiam são o perfil "Principal" (mesmas chaves locais de sempre).
  // Local (grátis) ou Premium expirado: só o Principal, sem apagar os
  // outros perfis. Na nuvem depende da migração 004; sem ela, os perfis
  // funcionam nesta TV e o sync dos demais perfis aguarda (sem misturar).
  // =========================================================================
  var PROFILE_COLORS = ['#3ee0c5', '#f5c518', '#ff6b9d', '#7c8cff', '#ff8a5c', '#9be15d'];
  // Avatares originais do Aura Player (SVG inline simples, sem arte de
  // terceiros e sem depender de emoji da TV). '' = inicial do nome.
  var PROFILE_AVATARS = [
    {id: 'unicornio', label: 'Unicórnio', svg: '<polygon points="50,4 58,30 42,30" fill="#f5c518"/><path d="M28 34 Q14 58 24 84 L38 78 Q30 56 36 38 Z" fill="#ff6b9d"/><path d="M72 34 Q86 58 76 84 L62 78 Q70 56 64 38 Z" fill="#7c8cff"/><ellipse cx="50" cy="58" rx="27" ry="32" fill="#ffffff"/><ellipse cx="50" cy="76" rx="15" ry="11" fill="#ffd9e8"/><circle cx="41" cy="54" r="4" fill="#20263a"/><circle cx="59" cy="54" r="4" fill="#20263a"/><circle cx="45" cy="76" r="2.6" fill="#c2557f"/><circle cx="55" cy="76" r="2.6" fill="#c2557f"/>'},
    {id: 'raposa', label: 'Raposa', svg: '<polygon points="18,14 40,34 16,44" fill="#e86a2a"/><polygon points="82,14 60,34 84,44" fill="#e86a2a"/><polygon points="23,22 36,34 21,39" fill="#7a3a14"/><polygon points="77,22 64,34 79,39" fill="#7a3a14"/><path d="M14 42 Q50 22 86 42 Q84 78 50 92 Q16 78 14 42 Z" fill="#f07f35"/><path d="M28 62 Q50 52 72 62 Q66 84 50 92 Q34 84 28 62 Z" fill="#ffffff"/><circle cx="37" cy="52" r="4.4" fill="#20263a"/><circle cx="63" cy="52" r="4.4" fill="#20263a"/><polygon points="43,70 57,70 50,79" fill="#20263a"/>'},
    {id: 'panda', label: 'Panda', svg: '<circle cx="26" cy="26" r="15" fill="#20263a"/><circle cx="74" cy="26" r="15" fill="#20263a"/><ellipse cx="50" cy="56" rx="34" ry="32" fill="#ffffff"/><ellipse cx="36" cy="52" rx="9" ry="12" fill="#20263a" transform="rotate(-18 36 52)"/><ellipse cx="64" cy="52" rx="9" ry="12" fill="#20263a" transform="rotate(18 64 52)"/><circle cx="37" cy="51" r="3.4" fill="#ffffff"/><circle cx="63" cy="51" r="3.4" fill="#ffffff"/><ellipse cx="50" cy="68" rx="6" ry="4.4" fill="#20263a"/><path d="M42 79 Q50 84 58 79" stroke="#20263a" stroke-width="3.4" fill="none" stroke-linecap="round"/>'},
    {id: 'coruja', label: 'Coruja', svg: '<path d="M22 30 Q50 10 78 30 Q86 66 70 86 Q50 96 30 86 Q14 66 22 30 Z" fill="#2a9d8f"/><ellipse cx="50" cy="70" rx="19" ry="17" fill="#e9f5ec"/><circle cx="37" cy="46" r="13" fill="#ffffff"/><circle cx="63" cy="46" r="13" fill="#ffffff"/><circle cx="37" cy="47" r="6" fill="#20263a"/><circle cx="63" cy="47" r="6" fill="#20263a"/><polygon points="43,58 57,58 50,67" fill="#f5c518"/><path d="M34 72 q5 5 10 0 M50 76 q5 5 10 0" stroke="#2a9d8f" stroke-width="3" fill="none" stroke-linecap="round"/>'},
    {id: 'planeta', label: 'Planeta', svg: '<circle cx="50" cy="48" r="27" fill="#7c8cff"/><path d="M27 40 Q42 30 58 38 Q44 46 27 40 Z" fill="#9be15d"/><path d="M38 66 Q54 58 72 64 Q58 76 40 72 Z" fill="#3ee0c5"/><circle cx="62" cy="34" r="5" fill="#ff6b9d"/><ellipse cx="50" cy="56" rx="45" ry="13" fill="none" stroke="#f5c518" stroke-width="6" transform="rotate(-14 50 56)"/><circle cx="16" cy="18" r="3" fill="#ffffff"/><circle cx="86" cy="24" r="2.6" fill="#ffffff"/><circle cx="80" cy="84" r="3" fill="#ffffff"/>'},
    {id: 'foguete', label: 'Foguete', svg: '<path d="M50 6 Q68 26 66 56 L34 56 Q32 26 50 6 Z" fill="#ffffff"/><path d="M34 48 Q18 62 16 80 L34 72 Z" fill="#ff5468"/><path d="M66 48 Q82 62 84 80 L66 72 Z" fill="#ff5468"/><circle cx="50" cy="38" r="10" fill="#57b8ff"/><circle cx="50" cy="38" r="10" fill="none" stroke="#20263a" stroke-width="3.4"/><path d="M40 60 Q50 92 60 60 Q50 68 40 60 Z" fill="#f5a623"/><path d="M45 62 Q50 80 55 62 Q50 67 45 62 Z" fill="#ffe08a"/>'},
    {id: 'robo', label: 'Robô', svg: '<line x1="50" y1="10" x2="50" y2="24" stroke="#20263a" stroke-width="5" stroke-linecap="round"/><circle cx="50" cy="9" r="6" fill="#ff5468"/><rect x="18" y="24" width="64" height="52" rx="14" fill="#dfe6f2"/><rect x="10" y="42" width="9" height="18" rx="4" fill="#8c94a8"/><rect x="81" y="42" width="9" height="18" rx="4" fill="#8c94a8"/><circle cx="37" cy="47" r="6.4" fill="#20263a"/><circle cx="63" cy="47" r="6.4" fill="#20263a"/><circle cx="39" cy="45" r="2" fill="#ffffff"/><circle cx="65" cy="45" r="2" fill="#ffffff"/><rect x="38" y="62" width="24" height="6" rx="3" fill="#3ee0c5"/>'},
    {id: 'baleia', label: 'Baleia', svg: '<path d="M44 22 q-4-10-13-12 M50 20 q0-11 7-15 M56 22 q5-9 14-10" stroke="#57b8ff" stroke-width="4.4" fill="none" stroke-linecap="round"/><path d="M12 58 Q20 32 52 30 Q82 30 88 50 L96 38 Q98 58 86 66 Q76 84 44 82 Q16 80 12 58 Z" fill="#3a86d8"/><path d="M18 64 Q48 76 80 62 Q70 82 44 82 Q24 80 18 64 Z" fill="#dceeff"/><circle cx="34" cy="54" r="4.2" fill="#10233d"/><path d="M20 64 Q28 69 36 66" stroke="#10233d" stroke-width="3.2" fill="none" stroke-linecap="round"/>'}];
  function validAvatar(id) {
    id = str(id);
    for (var i = 0; i < PROFILE_AVATARS.length; i++) if (PROFILE_AVATARS[i].id === id) return id;
    return '';
  }
  // Tamanho do ícone dentro do tile/quadrado. O CSS também define, mas o
  // SVG carrega o tamanho explícito (atributos + estilo inline) para não
  // depender só da folha de estilos. Causa raiz na v10 (TV do Amax): a
  // regra genérica `.nav-item svg { position:absolute; left:21px; top:20px }`
  // sequestrava o SVG do avatar no menu lateral e o jogava para fora do
  // quadrado de 44 px — o overflow cortava tudo e sobrava só uma lasca do
  // ícone na borda (o teste v10 só media o tamanho 38x38, não a posição).
  // Por isso o posicionamento também vai explícito no estilo inline.
  var AVATAR_SIZES = {'nav-avatar': 38, 'profile-avatar-opt': 62, 'profile-avatar': 176};
  function avatarSizeFor(node) {
    if (!node || !node.className) return 0;
    var cls = ' ' + node.className + ' ';
    if (cls.indexOf(' nav-avatar ') >= 0) return AVATAR_SIZES['nav-avatar'];
    if (cls.indexOf(' profile-avatar-opt ') >= 0) return AVATAR_SIZES['profile-avatar-opt'];
    if (cls.indexOf(' profile-avatar ') >= 0) return AVATAR_SIZES['profile-avatar'];
    var w = node.clientWidth || 0;
    return w > 0 ? Math.max(16, w - 6) : 0;
  }
  function avatarSvg(id, size) {
    id = validAvatar(id);
    if (!id) return '';
    for (var i = 0; i < PROFILE_AVATARS.length; i++) {
      if (PROFILE_AVATARS[i].id === id) {
        var attrs = size ? ' width="' + size + '" height="' + size + '"' : '';
        return '<svg viewBox="0 0 100 100" xmlns="http://www.w3.org/2000/svg"' + attrs + ' aria-hidden="true" focusable="false">' + PROFILE_AVATARS[i].svg + '</svg>';
      }
    }
    return '';
  }
  // Insere o SVG do avatar e fixa tamanho e posição também no estilo
  // inline: mesmo com a folha de estilos defasada, ou com a regra genérica
  // `.nav-item svg` tentando posicionar o ícone, ele mede o tamanho certo
  // e fica dentro do quadrado.
  function paintAvatarSvg(node, svg, size) {
    node.innerHTML = svg;
    var s = node.querySelector && node.querySelector('svg');
    if (s && size) { s.style.width = size + 'px'; s.style.height = size + 'px'; s.style.display = 'block'; s.style.position = 'static'; }
  }
  // Pinta um avatar (tile grande ou menu): ícone colorido ou inicial.
  function paintAvatar(node, p) {
    if (!node) return;
    var size = avatarSizeFor(node);
    var svg = p ? avatarSvg(p.avatar, size) : '';
    node.style.background = p ? p.color : '';
    if (svg) { paintAvatarSvg(node, svg, size); node.classList.add('has-icon'); }
    else { node.textContent = initials(p ? p.name : ''); node.classList.remove('has-icon'); }
  }
  var ViewerProfiles = {
    MAX: 3, serverState: 'unknown', // unknown | ok | missing (migração 004)
    avatarState: 'unknown', // unknown | ok | missing (migração 005, coluna avatar)
    accountKey: function () {
      var u = Sync.session && Sync.session.user;
      return u && u.id ? 'u.' + u.id : 'local';
    },
    listKey: function () { return 'viewer_profiles.' + this.accountKey(); },
    activeKey: function () { return 'viewer_profile_active.' + this.accountKey(); },
    defaultProfile: function () { return {id: 'principal', name: 'Principal', color: PROFILE_COLORS[0], avatar: '', isDefault: true, serverId: null}; },
    list: function () {
      var raw = LS.get(this.listKey(), null), out = [], seen = {}, i, p;
      if (isArr(raw)) {
        for (i = 0; i < raw.length && out.length < this.MAX; i++) {
          p = raw[i];
          if (!p || !p.id || seen[p.id]) continue;
          seen[p.id] = 1;
          out.push({id: str(p.id), name: cleanText(p.name) || 'Perfil', color: str(p.color) || PROFILE_COLORS[out.length % PROFILE_COLORS.length],
            avatar: validAvatar(p.avatar), isDefault: !!p.isDefault, serverId: p.serverId ? str(p.serverId) : null, dirty: !!p.dirty});
        }
      }
      if (!out.length) out.push(this.defaultProfile());
      var hasDefault = false;
      for (i = 0; i < out.length; i++) if (out[i].isDefault) hasDefault = true;
      if (!hasDefault) out[0].isDefault = true;
      return out;
    },
    save: function (list) { LS.set(this.listKey(), list.slice(0, this.MAX)); },
    byId: function (id) {
      var l = this.list();
      for (var i = 0; i < l.length; i++) if (l[i].id === id) return l[i];
      return null;
    },
    activeId: function () {
      var id = LS.get(this.activeKey(), 'principal');
      return this.byId(id) ? id : 'principal';
    },
    // Perfil cujos dados a interface usa agora.
    effectiveId: function () {
      if (Demo.active || !Sync.isPremium()) return 'principal';
      return this.activeId();
    },
    current: function () { return this.byId(this.effectiveId()) || this.defaultProfile(); },
    serverId: function () { var p = this.current(); return p && p.serverId ? p.serverId : null; },
    serverOk: function () { return this.serverState === 'ok'; },
    serverMessage: function () {
      if (this.serverState === 'missing') return 'Os perfis já funcionam nesta TV. Para sincronizar os perfis entre TVs, falta aplicar a atualização 004 no banco Premium (aguardando aprovação). Nada foi apagado.';
      return '';
    },
    create: function (name, color, avatar) {
      if (!Sync.isPremium()) return null;
      var l = this.list();
      if (l.length >= this.MAX) return null;
      var p = {id: uuid(), name: cleanText(name).slice(0, 30) || ('Perfil ' + (l.length + 1)),
        color: color || PROFILE_COLORS[l.length % PROFILE_COLORS.length], avatar: validAvatar(avatar),
        isDefault: false, serverId: null, dirty: true};
      l.push(p); this.save(l);
      this.refreshFromServer();
      return p;
    },
    update: function (id, name, color, avatar) {
      var l = this.list(), found = null;
      for (var i = 0; i < l.length; i++) {
        if (l[i].id === id) {
          if (cleanText(name)) l[i].name = cleanText(name).slice(0, 30);
          if (color) l[i].color = color;
          if (avatar !== undefined && avatar !== null) l[i].avatar = validAvatar(avatar);
          l[i].dirty = true; found = l[i];
        }
      }
      if (found) { this.save(l); this.refreshFromServer(); }
      return found;
    },
    remove: function (id) {
      var l = this.list(), p = this.byId(id);
      if (!p || p.isDefault || l.length <= 1) return false;
      if (this.effectiveId() === id) this.switchTo('principal');
      // Apaga os dados locais deste perfil no serviço atual.
      var kinds = ['progress', 'favorites', 'continue_preferences', 'series_known', 'progress_deleted', 'pending'];
      for (var i = 0; i < kinds.length; i++) LS.del(Sync.storageKeyFor(kinds[i], id));
      LS.del('subtitle_prefs.' + id);
      this.save(l.filter(function (x) { return x.id !== id; }));
      if (this.serverOk() && p.serverId && Sync.active()) {
        Sync.rest('DELETE', 'viewer_profiles?id=eq.' + encodeURIComponent(p.serverId)).then(null, function (err) {
          Log.warn('Falha ao excluir perfil na nuvem', err);
        });
      }
      Bus.emit('data-changed');
      return true;
    },
    // Troca o perfil ativo recarregando favoritos/progresso dele.
    switchTo: function (id) {
      if (!this.byId(id)) return false;
      if (Store.profileId === id && this.activeId() === id) return true;
      Store.flushNow();
      if (Sync.scope) LS.set(Sync.storageKey('pending'), Sync.pending);
      LS.set(this.activeKey(), id);
      var pending = Sync.scope ? LS.get(Sync.storageKey('pending'), {}) : {};
      Sync.pending = pending && typeof pending === 'object' && !isArr(pending) ? pending : {};
      Store.load();
      Bus.emit('data-changed'); Bus.emit('fav-changed');
      if (Sync.active()) {
        var self = this;
        this.refreshFromServer().then(function () { return Sync.pullAll(true); }).then(function () { return Sync.flush(true); })
          .then(null, function (err) { Log.warn('Sync ao trocar de perfil', err); });
      }
      return true;
    },
    // Entitlement/sessão mudou: se o perfil efetivo mudou, recarrega os dados.
    onEntitlementChanged: function () {
      var eff = this.effectiveId();
      if (Store.profileId === eff) return;
      Store.flushNow();
      if (Sync.scope) LS.set(Sync.storageKeyFor('pending', Store.profileId), Sync.pending);
      var pending = Sync.scope ? LS.get(Sync.storageKey('pending'), {}) : {};
      Sync.pending = pending && typeof pending === 'object' && !isArr(pending) ? pending : {};
      Store.load();
      Bus.emit('data-changed'); Bus.emit('fav-changed');
    },
    // Busca os perfis da conta e sobe os criados nesta TV. Sem a migração
    // 004 a tabela não existe: marca 'missing' e segue só local, sem erro
    // para o usuário além da mensagem nas Configurações.
    refreshFromServer: function () {
      var self = this;
      if (!Sync.active() || this.serverState === 'missing') return Promise.resolve(false);
      // Migração 005 (coluna avatar) pode não existir ainda: tenta com
      // avatar e, se o banco recusar a coluna, repete sem ela. O sync de
      // perfis/favoritos/progresso não quebra; o ícone fica nesta TV até
      // a migração ser aprovada e aplicada.
      var base = 'viewer_profiles?select=id,name,color,is_default,sort_order';
      var tail = '&order=sort_order.asc,created_at.asc';
      var fetchRows = function () {
        if (self.avatarState === 'missing') return Sync.rest('GET', base + tail);
        return Sync.rest('GET', 'viewer_profiles?select=id,name,color,avatar,is_default,sort_order' + tail).then(function (rows) {
          self.avatarState = 'ok';
          return rows;
        }, function (err) {
          if (err && err.status === 400) {
            self.avatarState = 'missing';
            return Sync.rest('GET', base + tail);
          }
          throw err;
        });
      };
      return fetchRows().then(function (rows) {
        self.serverState = 'ok';
        var l = self.list(), i, j;
        if (isArr(rows)) {
          for (i = 0; i < rows.length; i++) {
            var r = rows[i], local = null;
            for (j = 0; j < l.length; j++) if (l[j].serverId === r.id || l[j].id === r.id) local = l[j];
            if (!local && r.is_default) { for (j = 0; j < l.length; j++) if (l[j].isDefault) local = l[j]; }
            if (local) {
              var wasDirty = local.dirty;
              local.serverId = r.id;
              if (!wasDirty) {
                local.name = cleanText(r.name) || local.name; local.color = str(r.color) || local.color;
                // Avatar da nuvem só vale se for um ícone conhecido: quando
                // a linha do servidor ainda não tem avatar (nulo, criado
                // antes da migração 005 ou por outro meio), NÃO apaga o
                // ícone escolhido nesta TV — mantém o local e marca para
                // subir na próxima sincronização.
                var srvAvatar = validAvatar(r.avatar);
                if (srvAvatar) local.avatar = srvAvatar;
                else if (local.avatar) local.dirty = true;
              }
              local.isDefault = !!r.is_default || local.isDefault;
            } else if (l.length < self.MAX) {
              l.push({id: r.id, name: cleanText(r.name) || 'Perfil', color: str(r.color) || PROFILE_COLORS[l.length % PROFILE_COLORS.length],
                avatar: validAvatar(r.avatar), isDefault: !!r.is_default, serverId: r.id, dirty: false});
            }
          }
        }
        self.save(l);
        return self.pushToServer();
      }, function (err) {
        if (err && (err.status === 404 || err.status === 400)) self.serverState = 'missing';
        else Log.warn('Falha ao buscar perfis Premium', err);
        return false;
      });
    },
    pushToServer: function () {
      var self = this, l = this.list(), chain = Promise.resolve(), changed = false;
      l.forEach(function (p, idx) {
        if (p.serverId && !p.dirty) return;
        if (!p.serverId && p.id === 'principal') { p.serverId = uuid(); changed = true; }
        var body = {id: p.serverId || p.id, name: p.name, color: p.color, is_default: !!p.isDefault, sort_order: idx};
        if (self.avatarState !== 'missing') body.avatar = validAvatar(p.avatar);
        chain = chain.then(function () {
          var post = function (b) {
            return Sync.rest('POST', 'viewer_profiles?on_conflict=id', b, 'resolution=merge-duplicates,return=minimal');
          };
          return post(body).then(function () {
            if (body.avatar !== undefined) self.avatarState = 'ok';
            p.serverId = body.id; p.dirty = false; changed = true;
          }, function (err) {
            // Sem a migração 005 a coluna avatar não existe: repete sem
            // ela para o perfil continuar sincronizando normalmente.
            if (err && err.status === 400 && body.avatar !== undefined) {
              self.avatarState = 'missing';
              var retry = {id: body.id, name: body.name, color: body.color, is_default: body.is_default, sort_order: body.sort_order};
              return post(retry).then(function () {
                p.serverId = body.id; p.dirty = false; changed = true;
              }, function (err2) { Log.warn('Falha ao salvar perfil na nuvem', err2); });
            }
            Log.warn('Falha ao salvar perfil na nuvem', err);
          });
        });
      });
      return chain.then(function () { if (changed) self.save(l); return true; });
    }
  };

  // =========================================================================
  // Sync — plano Premium (Supabase Auth + PostgREST) sem SDK, ES5.
  // Plano Local (grátis): tudo fica na TV, nenhuma chamada ao Supabase.
  // Premium: sincroniza somente com assinatura ativa verificada no
  // servidor (RPC my_entitlement + RLS exigindo entitlement). Sem
  // assinatura, volta ao local sem apagar nada; ao ativar, o que está
  // na TV sobe (enqueueAll).
  // =========================================================================
  var PROG_COLS = 'source_id,content_type,content_id,series_id,season_number,episode_number,position_seconds,duration_seconds,completed,title,series_title,poster_url,container_ext,client_updated_at';
  var FAV_COLS = 'source_id,content_type,content_id,title,poster_url,container_ext,is_deleted,client_updated_at';
  // profile_id só entra nas consultas depois que a migração 004 responde;
  // antes disso o sync do Principal segue como sempre foi.
  function progCols() { return ViewerProfiles.serverOk() ? 'profile_id,' + PROG_COLS : PROG_COLS; }
  function favCols() { return ViewerProfiles.serverOk() ? 'profile_id,' + FAV_COLS : FAV_COLS; }
  function profileFilter() {
    var sid = ViewerProfiles.serverOk() ? ViewerProfiles.serverId() : null;
    return sid ? '&profile_id=eq.' + encodeURIComponent(sid) : '';
  }

  var Sync = {
    session: null, pending: {}, deviceKey: null, status: 'off', lastSync: 0, lastError: null,
    entitlement: null, _entCheckedAt: 0,
    _flushing: false, _flushTimer: null, _refreshP: null,
    configured: function () { return !!(CONFIG.SUPABASE_URL && CONFIG.SUPABASE_ANON_KEY); },
    hasSession: function () { return this.configured() && !!this.session; },
    isPremium: function () {
      return !!(this.entitlement && this.entitlement.active &&
        (!this.entitlement.expires_at || toMs(this.entitlement.expires_at) > Date.now()));
    },
    // active() = pode sincronizar agora (sessão + Premium ativo).
    active: function () { return !Demo.active && this.hasSession() && this.isPremium(); },
    planLabel: function () { return this.isPremium() ? 'Premium' : 'Local (grátis)'; },
    // Dados locais isolados por provedor (base em grade); a sessão Premium
    // é global da TV. Trocar de provedor não mistura favoritos/progresso.
    scope: null, epoch: 0, _cancel: null,
    // Principal usa as chaves de sempre (dados existentes sem migração);
    // os outros perfis ganham sufixo próprio, isolados por perfil.
    storageKeyFor: function (kind, profileId) {
      return 'v3.' + (this.scope || 'signed-out') + '.' + kind +
        (profileId && profileId !== 'principal' ? '.' + profileId : '');
    },
    storageKey: function (kind) { return this.storageKeyFor(kind, ViewerProfiles.effectiveId()); },
    current: function (epoch) { return this.epoch === epoch; },
    selectAccount: function (creds, allowLegacyImport) {
      if (this.scope) { Store.flushNow(); LS.set(this.storageKey('pending'), this.pending); }
      this.epoch++;
      if (this._cancel) this._cancel.cancel();
      this._cancel = new Cancel();
      clearTimeout(this._flushTimer);
      this._refreshP = null; this._flushing = false;
      this.lastSync = 0; this.lastError = null;
      this.scope = creds ? encodeURIComponent(JSON.stringify([creds.server, creds.username])) + '.' + syncLocalHash(JSON.stringify([creds.server, creds.username, creds.password])) : null;
      // Dados legados pertencem ao perfil Principal, nunca a outro perfil.
      if (allowLegacyImport && creds && ViewerProfiles.effectiveId() === 'principal') this.importUnboundLegacy(creds);
      if (creds && !Demo.active && ViewerProfiles.effectiveId() === 'principal') this.adoptLegacyScopes(creds);
      var pending = this.scope ? LS.get(this.storageKey('pending'), {}) : {};
      this.pending = pending && typeof pending === 'object' && !isArr(pending) ? pending : {};
      Store.load();
      this.setStatus(this.active() ? (this.pendingCount() ? 'pending' : 'idle')
        : (this.hasSession() ? 'no-premium' : 'off'));
      if (this.active() && creds && !Demo.active) this.afterLogin();
    },
    importUnboundLegacy: function (creds) {
      var old = 'v2.' + encodeURIComponent(JSON.stringify([creds.server, creds.username])) + '.';
      if (LS.get(old + 'owner', null) || LS.get(old + 'migrated_v3', null)) return;
      var kinds = ['progress', 'favorites', 'continue_preferences', 'pending'], ok = true;
      for (var i = 0; i < kinds.length; i++) {
        var kind = kinds[i], data = LS.get(old + kind, null);
        if (data && LS.get(this.storageKey(kind), null) === null) ok = LS.set(this.storageKey(kind), data) && ok;
        else if (data && kind === 'progress') { var curP = LS.get(this.storageKey(kind), {}), dirty = false; for (var pk in data) { if (data.hasOwnProperty(pk) && !curP[pk]) { curP[pk] = data[pk]; dirty = true; } } if (dirty) ok = LS.set(this.storageKey(kind), curP) && ok; }
      }
      if (ok) LS.set(old + 'migrated_v3', this.scope);
    },
    // Histórico gravado sob escopo antigo do MESMO serviço (host+usuário
    // iguais, URL digitada com http/https/barra ou senha trocada) é lido e
    // mesclado no escopo atual, sem apagar a chave antiga. Favoritos,
    // sessão e fila NÃO são adotados: isolamento de conta continua valendo.
    adoptLegacyScopes: function (creds) {
      var host = Xtream.hostOf(creds.server), sid = Xtream.sourceId, self = this;
      ['progress', 'continue_preferences'].forEach(function (kind) {
        var cur = LS.get(self.storageKey(kind), null);
        var merged = (cur && typeof cur === 'object' && !isArr(cur)) ? cur : {};
        var changed = false;
        LS.keys().forEach(function (k) {
          var m = k.match(/^v3\.(.+)\.([0-9a-f]{64})\.(progress|continue_preferences)$/);
          if (!m || m[3] !== kind) return;
          if (k === self.storageKey(kind)) return;
          var pair = null;
          try { pair = JSON.parse(decodeURIComponent(m[1])); } catch (e) { return; }
          if (!isArr(pair) || pair[1] !== creds.username || Xtream.hostOf(pair[0]) !== host) return;
          var data = LS.get(k, null);
          if (!data || typeof data !== 'object' || isArr(data)) return;
          for (var key in data) {
            if (!data.hasOwnProperty(key)) continue;
            var r = data[key];
            if (!r || !r.content_type || r.content_id === undefined) continue;
            var nk = sid + '|' + r.content_type + '|' + r.content_id;
            var existing = merged[nk];
            if (!existing || toMs(r.client_updated_at) > toMs(existing.client_updated_at)) {
              var copy = {}; for (var f in r) if (r.hasOwnProperty(f)) copy[f] = r[f];
              copy.source_id = sid; merged[nk] = copy; changed = true;
            }
          }
        });
        if (changed) LS.set(self.storageKey(kind), merged);
      });
    },
    premiumDaysLeft: function () {
      if (!this.isPremium() || !this.entitlement.expires_at) return null;
      return Math.ceil((toMs(this.entitlement.expires_at) - Date.now()) / 86400000);
    },
    init: function () {
      var self = this;
      this.deviceKey = LS.get('device_key', null);
      if (!this.deviceKey) { this.deviceKey = uuid(); LS.set('device_key', this.deviceKey); }
      var sess = LS.get('aura_premium_session', null);
      this.session = (sess && sess.access_token && sess.refresh_token) ? sess : null;
      var ent = LS.get('aura_premium_entitlement', null);
      this.entitlement = (ent && typeof ent === 'object') ? ent : null;
      this.selectAccount(Xtream.creds, true);
      setInterval(function () { self.flush(); }, CONFIG.SYNC_FLUSH_INTERVAL_MS);
      setInterval(function () { self.pullAll(); }, CONFIG.SYNC_PULL_INTERVAL_MS);
    },
    setStatus: function (s, err) {
      this.status = s;
      this.lastError = err ? errMsg(err) : null;
      Bus.emit('sync-status', s);
    },
    pendingCount: function () { var n = 0; for (var k in this.pending) { if (this.pending.hasOwnProperty(k)) n++; } return n; },
    isPending: function (kind, key) { return !!this.pending[kind + '::' + key]; },
    // Não sincroniza durante a reprodução nem com o app oculto (CPU/rede
    // da TV). Chamadas explícitas usam force=true (sair, ocultar, botão).
    canSyncNow: function () {
      if (typeof document !== 'undefined' && document.hidden) return false;
      if (typeof Player !== 'undefined' && Player.ctx &&
          (Player.state === 'playing' || Player.state === 'buffering' || Player.state === 'loading')) return false;
      return true;
    },
    enqueue: function (kind, key) {
      if (kind === 'continue') return; // preferência local, sem tabela no banco dedicado
      if (!this.active()) return;   // Local/sem Premium: fica só na TV
      this.pending[kind + '::' + key] = 1;
      if (this.scope) LS.set(this.storageKey('pending'), this.pending);
      if (this.status !== 'syncing') this.setStatus('pending');
      this.flushSoon();
    },
    flushSoon: function () {
      var self = this;
      clearTimeout(this._flushTimer);
      this._flushTimer = setTimeout(function () { self.flush(); }, 2000);
    },
    deviceName: function () { return LS.get('device_name', null) || ('TV LG ' + this.deviceKey.slice(0, 4).toUpperCase()); },
    authReq: function (path, body, token) {
      var h = {apikey: CONFIG.SUPABASE_ANON_KEY, 'Content-Type': 'application/json'};
      if (token) h.Authorization = 'Bearer ' + token;
      return request({method: 'POST', url: CONFIG.SUPABASE_URL.replace(/\/+$/, '') + '/auth/v1/' + path, headers: h, body: body, cancel: this._cancel});
    },
    saveSession: function (d) {
      if (!d || !d.access_token || !d.refresh_token) throw makeErr('auth', 'Resposta de login inválida.');
      var u = d.user || (this.session && this.session.user) || {};
      this.session = {
        access_token: d.access_token, refresh_token: d.refresh_token,
        expires_at: d.expires_at ? d.expires_at * 1000 : Date.now() + (d.expires_in || 3600) * 1000,
        user: {id: u.id || null, email: u.email || ''}
      };
      LS.set('aura_premium_session', this.session);
    },
    signIn: function (email, pw) {
      var self = this;
      return this.authReq('token?grant_type=password', {email: email, password: pw}).then(function (d) {
        self.saveSession(d);
        self.setStatus('idle');
        return self.afterLogin();
      });
    },
    signUp: function (email, pw) {
      var self = this;
      return this.authReq('signup', {email: email, password: pw}).then(function (d) {
        if (d && d.access_token) { self.saveSession(d); self.setStatus('idle'); return self.afterLogin().then(function () { return 'ok'; }); }
        return 'confirm';
      });
    },
    checkEntitlement: function () {
      var self = this;
      if (!this.hasSession()) { this.entitlement = null; return Promise.resolve(null); }
      return this.rest('POST', 'rpc/my_entitlement', {}).then(function (d) {
        self.entitlement = (d && typeof d === 'object') ? d : {active: false};
        self._entCheckedAt = Date.now();
        LS.set('aura_premium_entitlement', self.entitlement);
        ViewerProfiles.onEntitlementChanged();
        self.setStatus(self.isPremium() ? (self.pendingCount() ? 'pending' : 'idle') : 'no-premium');
        Bus.emit('entitlement-changed', self.entitlement);
        return self.entitlement;
      }, function (err) {
        // Sem rede ou migração ainda não aplicada: mantém o cache para a
        // interface, mas o servidor (RLS) continua sendo quem autoriza.
        Log.warn('Não foi possível verificar a assinatura Premium', err);
        if (err.status === 404) { self.entitlement = {active: false}; self.setStatus('no-premium'); }
        return self.entitlement;
      });
    },
    redeemCode: function (code) {
      var self = this;
      return this.rest('POST', 'rpc/redeem_activation_code', {p_code: code}).then(function (d) {
        return self.checkEntitlement().then(function () {
          if (self.isPremium()) return self.afterLogin().then(function () { return d; });
          return d;
        });
      });
    },
    resetPassword: function (email) { return this.authReq('recover', {email: email}); },
    deleteAccount: function () {
      var self = this;
      return this.rest('POST', 'rpc/delete_my_account', {}).then(function () {
        self.session = null; self.entitlement = null;
        LS.del('aura_premium_session'); LS.del('aura_premium_entitlement');
        ViewerProfiles.onEntitlementChanged();
        self.setStatus('off');
        Bus.emit('entitlement-changed', null);
      });
    },
    enqueueAll: function () {
      var k;
      for (k in Store.progress) if (Store.progress.hasOwnProperty(k) && Store.progress[k].source_id === Xtream.sourceId) this.pending['progress::' + k] = 1;
      for (k in Store.favs) if (Store.favs.hasOwnProperty(k) && Store.favs[k].source_id === Xtream.sourceId) this.pending['favorite::' + k] = 1;
      // Remoções pendentes (item 10) também sobem ao ativar o Premium,
      // senão um pull posterior traria o registro apagado de volta.
      for (k in Store.deletedProgress) if (Store.deletedProgress.hasOwnProperty(k)) this.pending['progress-delete::' + k] = 1;
      if (this.scope) LS.set(this.storageKey('pending'), this.pending);
    },
    afterLogin: function () {
      var self = this;
      return this.checkEntitlement().then(function () {
        ViewerProfiles.onEntitlementChanged();
        if (!self.isPremium()) return null;   // Local: nada sai da TV
        ViewerProfiles.serverState = 'unknown'; // retesta a migração 004 a cada login/abertura
        // Perfis primeiro: define se a nuvem já separa por perfil (004).
        return ViewerProfiles.refreshFromServer().then(function () {
          self.enqueueAll();                  // dados locais sobem ao ativar
          return self.registerDevice()
            .then(null, function (e) { Log.warn('Falha ao registrar dispositivo', e); })
            .then(function () { return self.pullAll(true); })
            .then(function () { return self.flush(true); });
        });
      });
    },
    signOut: function () {
      var s = this.session;
      this.session = null;
      this.entitlement = null;
      LS.del('aura_premium_session');
      LS.del('aura_premium_entitlement');
      ViewerProfiles.onEntitlementChanged();
      this.setStatus('off');
      if (s) this.authReq('logout', {}, s.access_token).then(null, function (e) { Log.warn('Logout remoto falhou (sessão local já removida)', e); });
    },
    token: function (force) {
      var self = this, s = this.session;
      if (!s) return Promise.reject(makeErr('no_session', 'Sincronização desconectada.'));
      if (!force && s.expires_at - 60000 > Date.now()) return Promise.resolve(s.access_token);
      if (this._refreshP) return this._refreshP;
      this._refreshP = this.authReq('token?grant_type=refresh_token', {refresh_token: s.refresh_token}).then(function (d) {
        self._refreshP = null;
        self.saveSession(d);
        return self.session.access_token;
      }, function (err) {
        self._refreshP = null;
        if (err.code === 'http' && err.status >= 400 && err.status < 500) {
          self.session = null; self.entitlement = null; LS.del('aura_premium_session'); LS.del('aura_premium_entitlement');
          ViewerProfiles.onEntitlementChanged();
          self.setStatus('expired', makeErr('expired', 'Sessão de sincronização expirada. Entre novamente em Configurações.'));
        }
        throw err;
      });
      return this._refreshP;
    },
    rest: function (method, path, body, prefer, retried) {
      var self = this;
      return this.token(false).then(function (tok) {
        var h = {apikey: CONFIG.SUPABASE_ANON_KEY, Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', Accept: 'application/json'};
        if (prefer) h.Prefer = prefer;
        return request({method: method, url: CONFIG.SUPABASE_URL.replace(/\/+$/, '') + '/rest/v1/' + path, headers: h, body: body, cancel: self._cancel})
          .then(null, function (err) {
            if (err.status === 401 && !retried) {
              return self.token(true).then(function () { return self.rest(method, path, body, prefer, true); });
            }
            throw err;
          });
      });
    },
    registerDevice: function () {
      if (!this.active()) return Promise.resolve();
      return this.rest('POST', 'devices?on_conflict=user_id,device_key',
        {device_key: this.deviceKey, name: this.deviceName(), platform: 'webos', last_seen_at: nowIso()},
        'resolution=merge-duplicates,return=minimal');
    },
    netStatus: function (err) { return (err && (err.code === 'network' || err.code === 'timeout')) ? 'offline' : 'error'; },
    flush: function (force) {
      var self = this, epoch = this.epoch;
      if (!this.active() || this._flushing) return Promise.resolve();
      if (!force && !this.canSyncNow()) return Promise.resolve();
      // Sem a migração 004, dados de outro perfil ficam só nesta TV:
      // enviar sem profile_id misturaria tudo no perfil Principal da nuvem.
      if (ViewerProfiles.effectiveId() !== 'principal' && !ViewerProfiles.serverOk()) {
        if (this.pendingCount()) this.setStatus('pending');
        return Promise.resolve();
      }
      var prog = [], fav = [], del = [], sent = {}, k;
      for (k in this.pending) {
        if (!this.pending.hasOwnProperty(k)) continue;
        var i = k.indexOf('::'), kind = k.slice(0, i), key = k.slice(i + 2);
        if (kind === 'progress' && prog.length < 200) {
          var r = Store.progress[key];
          if (r && r.source_id) {
            var item = {source_id: r.source_id, content_type: r.content_type, content_id: String(r.content_id),
              series_id: r.series_id ? String(r.series_id) : null, season_number: r.season_number || null,
              episode_number: r.episode_number || null, position_seconds: r.position_seconds || 0,
              duration_seconds: r.duration_seconds || null, completed: !!r.completed, title: r.title || null,
              series_title: r.series_title || null, poster_url: r.poster_url || null,
              container_ext: r.container_ext || null, client_updated_at: r.client_updated_at};
            if (ViewerProfiles.serverOk() && ViewerProfiles.serverId()) item.profile_id = ViewerProfiles.serverId();
            prog.push(item);
            sent[k] = r.client_updated_at;
          } else delete this.pending[k];
        } else if (kind === 'progress-delete' && del.length < 200) {
          // Remoção de verdade (item 10): apaga a linha em watch_history.
          var t = Store.deletedProgress[key];
          if (t && t.source_id) { del.push(t); sent[k] = t.client_updated_at; }
          else delete this.pending[k];
        } else if (kind === 'favorite' && fav.length < 200) {
          var f = Store.favs[key];
          if (f && f.source_id) {
            var fitem = {source_id: f.source_id, content_type: f.content_type, content_id: String(f.content_id), title: f.title || null,
              poster_url: f.poster_url || null, container_ext: f.container_ext || null, is_deleted: !!f.is_deleted,
              client_updated_at: f.client_updated_at};
            if (ViewerProfiles.serverOk() && ViewerProfiles.serverId()) fitem.profile_id = ViewerProfiles.serverId();
            fav.push(fitem);
            sent[k] = f.client_updated_at;
          } else delete this.pending[k];
        }
      }
      if (!prog.length && !fav.length && !del.length) {
        if (this.scope) LS.set(this.storageKey('pending'), this.pending);
        this.setStatus('idle');
        return Promise.resolve();
      }
      this._flushing = true;
      this.setStatus('syncing');
      var p = Promise.resolve();
      if (prog.length) p = p.then(function () { if (!self.current(epoch)) return null; return self.rest('POST', 'rpc/sync_watch_history', {p_items: prog, p_device_key: self.deviceKey}); });
      if (fav.length) p = p.then(function () { if (!self.current(epoch)) return null; return self.rest('POST', 'rpc/sync_favorites', {p_items: fav}); });
      if (del.length) p = p.then(function () { if (!self.current(epoch)) return null; return self.deleteProgress(del); });
      return p.then(function () {
        if (!self.current(epoch)) { self._flushing = false; return; }
        for (var s in sent) {
          var j = s.indexOf('::'), kd = s.slice(0, j), ky = s.slice(j + 2);
          var cur = kd === 'progress' ? Store.progress[ky] : (kd === 'progress-delete' ? Store.deletedProgress[ky] : Store.favs[ky]);
          // Só remove da fila se o registro não mudou durante o envio.
          if (!cur || cur.client_updated_at === sent[s]) {
            delete self.pending[s];
            if (kd === 'progress-delete' && Store.deletedProgress[ky]) { delete Store.deletedProgress[ky]; Store.persist(); }
          }
        }
        if (self.scope) LS.set(self.storageKey('pending'), self.pending);
        self._flushing = false;
        self.lastSync = Date.now();
        self.setStatus(self.pendingCount() ? 'pending' : 'idle');
        Bus.emit('fav-changed');
      }, function (err) {
        self._flushing = false;
        if (!self.current(epoch)) return;
        Log.warn('Falha ao enviar sincronização (fica na fila)', err);
        if (self.active()) self.setStatus(self.netStatus(err), err);
      });
    },
    // Apaga linhas de watch_history (item 10): DELETE via PostgREST, com
    // os mesmos filtros do upsert (origem, tipo, conteúdo e, quando a
    // nuvem separa por perfil, profile_id). A política
    // watch_history_delete_own já autoriza o próprio usuário.
    deleteProgress: function (items) {
      var self = this, chain = Promise.resolve();
      items.forEach(function (t) {
        chain = chain.then(function () {
          var q = 'watch_history?source_id=eq.' + encodeURIComponent(t.source_id) +
            '&content_type=eq.' + encodeURIComponent(t.content_type) +
            '&content_id=eq.' + encodeURIComponent(t.content_id);
          if (t.profile_id) q += '&profile_id=eq.' + encodeURIComponent(t.profile_id);
          return self.rest('DELETE', q);
        });
      });
      return chain;
    },
    pullAll: function (force) {
      var self = this, epoch = this.epoch;
      if (!this.active() || !Xtream.sourceId) return Promise.resolve(false);
      if (!force && !this.canSyncNow()) return Promise.resolve(false);
      // Sem a migração 004 não dá para separar a nuvem por perfil: não
      // baixa nada para outro perfil (evita misturar com o Principal).
      if (ViewerProfiles.effectiveId() !== 'principal' && !ViewerProfiles.serverOk()) return Promise.resolve(false);
      if (Date.now() - this._entCheckedAt > CONFIG.ENTITLEMENT_RECHECK_MS) {
        return this.checkEntitlement().then(function () {
          return self.isPremium() ? self.pullAll(true) : false;
        });
      }
      var sid = encodeURIComponent(Xtream.sourceId);
      // Pull incremental: depois da primeira busca completa, só o que mudou
      // (com 24 h de sobreposição para pegar TV que sincronizou atrasada;
      // o merge é idempotente pela regra "mais novo vence").
      var wmKey = 'last_pull.' + Xtream.sourceId + '.' + ViewerProfiles.effectiveId(), wm = LS.get(wmKey, null), qProg, qFav;
      var pf = profileFilter();
      if (wm) {
        var since = encodeURIComponent(new Date(toMs(wm) - 24 * 60 * 60 * 1000).toISOString());
        qProg = 'watch_history?select=' + progCols() + '&source_id=eq.' + sid + pf + '&client_updated_at=gt.' + since + '&order=client_updated_at.asc&limit=1000';
        qFav = 'favorites?select=' + favCols() + '&source_id=eq.' + sid + pf + '&client_updated_at=gt.' + since + '&order=client_updated_at.asc&limit=1000';
      } else {
        qProg = 'watch_history?select=' + progCols() + '&source_id=eq.' + sid + pf + '&order=client_updated_at.desc&limit=400';
        qFav = 'favorites?select=' + favCols() + '&source_id=eq.' + sid + pf + '&order=client_updated_at.desc&limit=1000';
      }
      return Promise.all([
        this.rest('GET', qProg),
        this.rest('GET', qFav)
      ]).then(function (res) {
        if (!self.current(epoch)) return false;
        var maxT = toMs(wm), i;
        var rows = (res[0] || []).concat(res[1] || []);
        for (i = 0; i < rows.length; i++) maxT = Math.max(maxT, toMs(rows[i].client_updated_at));
        if (maxT) LS.set(wmKey, new Date(maxT).toISOString());
        var a = Store.mergeRemote('progress', res[0]), b = Store.mergeRemote('favorite', res[1]);
        self.lastSync = Date.now();
        if (self.status !== 'syncing') self.setStatus(self.pendingCount() ? 'pending' : 'idle');
        if (a || b) Bus.emit('data-changed');
        return a || b;
      }, function (err) {
        Log.warn('Falha ao buscar dados do Supabase', err);
        if (self.active()) self.setStatus(self.netStatus(err), err);
        return false;
      });
    },
    // Busca o estado mais recente de UM conteúdo (usado ao abrir os detalhes).
    pullOne: function (item) {
      var self = this, epoch = this.epoch;
      if (!this.active() || !Xtream.sourceId) return Promise.resolve(false);
      if (ViewerProfiles.effectiveId() !== 'principal' && !ViewerProfiles.serverOk()) return Promise.resolve(false);
      var sid = encodeURIComponent(Xtream.sourceId), id = encodeURIComponent(item.id), pf = profileFilter();
      var q = item.type === 'series'
        ? 'watch_history?select=' + progCols() + '&source_id=eq.' + sid + pf + '&content_type=eq.episode&series_id=eq.' + id
        : 'watch_history?select=' + progCols() + '&source_id=eq.' + sid + pf + '&content_type=eq.movie&content_id=eq.' + id;
      return Promise.all([
        this.rest('GET', q),
        this.rest('GET', 'favorites?select=' + favCols() + '&source_id=eq.' + sid + pf + '&content_type=eq.' + item.type + '&content_id=eq.' + id)
      ]).then(function (res) {
        if (!self.current(epoch)) return false;
        var a = Store.mergeRemote('progress', res[0]), b = Store.mergeRemote('favorite', res[1]);
        return a || b;
      }, function (err) { Log.warn('Falha ao buscar progresso remoto', err); if (self.active()) self.setStatus(self.netStatus(err), err); return false; });
    }
  };


  // =========================================================================
  // Trial — teste gratuito de 7 dias (servidor é a autoridade)
  // -------------------------------------------------------------------------
  // O início do teste fica registrado no Supabase (migration
  // 006_trial_7_dias.sql), amarrado à conta Aura e/ou ao identificador
  // estável do aparelho. O app nunca confia em data salva localmente
  // para decidir o prazo: ele pergunta ao servidor (RPC
  // start_or_get_trial) quanto falta. Desinstalar/reinstalar, trocar de
  // conta no mesmo aparelho ou de aparelho na mesma conta não reinicia
  // os 7 dias. O cache local serve só para mostrar a contagem e para
  // segurar o bloqueio quando o aparelho está sem rede.
  //
  // Estados: 'unknown' (ainda não verificou / sem rede e sem cache:
  // não bloqueia, reverifica), 'unavailable' (migration 006 ainda não
  // aplicada no servidor: comportamento antigo, sem bloqueio),
  // 'trial' (dentro dos 7 dias), 'expired' (prazo acabou sem Premium:
  // tela de ativação, sem apagar nada), 'premium' (Premium ativo).
  // =========================================================================
  var Trial = {
    state: 'unknown',
    data: null,          // última resposta do servidor (ou cache)
    _checking: null,
    _timer: null,
    platform: function () {
      try {
        if (window.AuraAndroid) return window.AuraAndroid.isTv && window.AuraAndroid.isTv() ? 'android-tv' : 'android';
      } catch (e) { /* ponte indisponível */ }
      return 'webos';
    },
    // Identificador estável do aparelho. Android: ANDROID_ID via ponte
    // nativa (sobrevive a desinstalar/reinstalar; muda só com reset de
    // fábrica ou troca de usuário do aparelho). LG/webOS: chave local
    // persistente do app — se ela se perder numa reinstalação, quem
    // amarra o teste é a conta Aura (por isso o app incentiva entrar).
    deviceId: function () {
      try {
        if (window.AuraAndroid && window.AuraAndroid.getDeviceId) {
          var id = window.AuraAndroid.getDeviceId();
          if (id) return 'android:' + id;
        }
      } catch (e) { /* segue para a chave local */ }
      return 'local:' + (Sync.deviceKey || LS.get('device_key', 'sem-chave'));
    },
    daysLeft: function () {
      if (!this.data || !this.data.expires_at) return null;
      var ms = toMs(this.data.expires_at) - this.effectiveNow();
      return Math.max(0, Math.ceil(ms / 86400000));
    },
    // "Agora" corrigido pelo relógio do servidor (offset gravado na
    // última verificação): adiantar/atrasar o relógio do aparelho não
    // estica nem encurta o teste.
    effectiveNow: function () {
      var offset = LS.get('trial_clock_offset', 0) || 0;
      return Date.now() + offset;
    },
    blocked: function () {
      return !Demo.active && this.state === 'expired' && !Sync.isPremium();
    },
    label: function () {
      if (Sync.isPremium() || this.state === 'premium') return '';
      if (this.state === 'expired') return 'Teste de 7 dias encerrado';
      if (this.state === 'trial') {
        var d = this.daysLeft();
        if (d === null) return 'Teste gratuito ativo';
        if (d <= 1) return 'Teste gratuito: último dia';
        return 'Teste gratuito: faltam ' + d + ' dias';
      }
      return '';
    },
    apply: function (d, fromCache) {
      if (!d || typeof d !== 'object') return;
      this.data = d;
      if (!fromCache && d.server_now) {
        LS.set('trial_clock_offset', toMs(d.server_now) - Date.now());
      }
      if (d.premium_active || Sync.isPremium()) this.state = 'premium';
      else if (d.expires_at && toMs(d.expires_at) > this.effectiveNow()) this.state = 'trial';
      else if (d.expires_at) this.state = 'expired';
      else this.state = 'unknown';
      if (!fromCache) LS.set('trial_state', d);
      this.paint();
      Bus.emit('trial-changed', this.state);
      if (this.blocked()) this.enforce();
      else if (typeof Screens !== 'undefined' && Screens.top() && Screens.top().name === 'trial') Screens.replace('home');
    },
    paint: function () {
      var chip = $('trial-chip');
      if (chip) {
        var text = Demo.active ? '' : this.label();
        chip.textContent = text;
        chip.classList.toggle('hidden', !text);
        chip.classList.toggle('urgent', this.state === 'expired' || (this.daysLeft() !== null && this.daysLeft() <= 1));
      }
    },
    // Tela de ativação quando o prazo acaba: configurações, conta e
    // dados continuam intactos; só o uso do app fica parado aqui.
    enforce: function () {
      if (!this.blocked()) return;
      if (typeof Screens === 'undefined' || !Screens.map || !Screens.map.trial) return;
      var top = Screens.top();
      if (top && (top.name === 'trial' || top.name === 'settings' || top.name === 'privacy' || top.name === 'login')) return;
      if (Player.active && Player.active()) { try { Player.close(); } catch (e) { /* já parado */ } }
      Screens.replace('trial');
    },
    check: function () {
      var self = this;
      if (Demo.active) { this.state = 'unknown'; this.paint(); return Promise.resolve(null); }
      if (!Sync.configured()) { this.state = 'unavailable'; return Promise.resolve(null); }
      if (this._checking) return this._checking;
      var send = function (tok) {
        return request({
          method: 'POST',
          url: CONFIG.SUPABASE_URL + '/rest/v1/rpc/start_or_get_trial',
          headers: {
            apikey: CONFIG.SUPABASE_ANON_KEY,
            Authorization: 'Bearer ' + (tok || CONFIG.SUPABASE_ANON_KEY),
            'Content-Type': 'application/json', Accept: 'application/json'
          },
          body: {p_device_id: self.deviceId(), p_platform: self.platform()},
          timeout: 15000
        });
      };
      var p = (Sync.hasSession()
        ? Sync.token(false).then(send, function () { return send(null); })
        : send(null)
      ).then(function (d) {
        self._checking = null;
        self.apply(d, false);
        return d;
      }, function (err) {
        self._checking = null;
        if (err && err.status === 404) {
          // Migration 006 ainda não aplicada: sem bloqueio (rollout
          // seguro). Assim que o dono aplicar, o teste passa a valer.
          self.state = 'unavailable'; self.paint();
          Log.warn('Trial indisponível no servidor (migration 006 pendente)');
          return null;
        }
        // Sem rede: usa o cache do servidor. Se o cache diz que venceu,
        // continua bloqueado; se não há cache, não bloqueia e tenta de
        // novo na próxima abertura/volta da rede.
        var cache = LS.get('trial_state', null);
        if (cache && cache.expires_at) self.apply(cache, true);
        else { self.state = 'unknown'; self.paint(); }
        Log.warn('Não foi possível verificar o teste de 7 dias', err);
        return null;
      });
      this._checking = p;
      return p;
    },
    init: function () {
      var self = this;
      var cache = LS.get('trial_state', null);
      if (cache && cache.expires_at && !Sync.isPremium()) this.apply(cache, true);
      this.check();
      // Contagem regressiva viva + reverificação periódica.
      clearInterval(this._timer);
      this._timer = setInterval(function () {
        if (self.state === 'trial' && self.daysLeft() === 0) self.check();
        else self.paint();
      }, 60000);
      setInterval(function () { self.check(); }, CONFIG.ENTITLEMENT_RECHECK_MS);
      Bus.on('entitlement-changed', function () { self.check(); });
      window.addEventListener('online', function () { self.check(); });
    }
  };

  // Tela de ativação (teste encerrado). Não apaga nada: leva para
  // Configurações (conta Aura + código) e permite reverificar depois
  // que o responsável ativar o Premium pelo e-mail.
  var TrialScreen = {
    el: null,
    init: function () {
      this.el = $('screen-trial');
      var self = this;
      var go = $('trial-go-settings'), retry = $('trial-retry');
      if (go) go._action = function () { Screens.show('settings'); };
      if (retry) retry._action = function () {
        Toast.show('Verificando sua ativação…');
        Sync.checkEntitlement().then(function () { return Trial.check(); }).then(function () {
          if (!Trial.blocked()) { Toast.show('Premium ativo. Bom filme!'); Screens.replace('home'); }
          else Toast.show('Ainda não encontramos Premium ativo nesta conta/aparelho.');
        });
      };
      void self;
    },
    onShow: function () {
      var msg = $('trial-msg');
      if (msg) {
        msg.textContent = 'Seu teste gratuito de 7 dias terminou. Para continuar usando o Aura Player, ' +
          'ative o Premium por 12 meses: entre ou crie sua Conta Aura em Configurações e peça a ativação ' +
          'ao responsável informando o e-mail da conta, ou informe um código de ativação. ' +
          'Suas configurações, favoritos e progresso continuam salvos neste aparelho.';
      }
      var first = $('trial-go-settings');
      if (first) Focus.set(first);
    },
    onHide: function () {}
  };

  // =========================================================================
  // Focus — foco lógico (classe .focused) + navegação espacial por geometria
  // =========================================================================
  function isFocusable(n) {
    if (!n || !n.classList || n.classList.contains('disabled') || n.disabled) return false;
    if (!document.body.contains(n)) return false;
    if (n.offsetParent === null) return false;          // oculto (display:none em algum ancestral)
    var r = n.getBoundingClientRect();
    return r.width > 0 && r.height > 0;
  }
  function findFocusable(t) {
    while (t && t !== document) {
      if (t.classList && t.classList.contains('focusable')) return t;
      t = t.parentNode;
    }
    return null;
  }
  function ensureVisible(e) {
    var p = e.parentNode, doneY = false, doneX = false, m = 50;
    while (p && p !== document.body && (!doneY || !doneX)) {
      if (p.classList) {
        var er, sr;
        if (!doneY && p.classList.contains('scroll-y')) {
          er = e.getBoundingClientRect(); sr = p.getBoundingClientRect();
          if (er.top < sr.top + m) p.scrollTop -= (sr.top + m - er.top) / Scale.s;
          else if (er.bottom > sr.bottom - m) p.scrollTop += (er.bottom - (sr.bottom - m)) / Scale.s;
          doneY = true;
        }
        if (!doneX && p.classList.contains('d-seasons')) {
          er = e.getBoundingClientRect(); sr = p.getBoundingClientRect();
          if (er.left < sr.left + m) p.scrollLeft -= (sr.left + m - er.left) / Scale.s;
          else if (er.right > sr.right - m) p.scrollLeft += (er.right - (sr.right - m)) / Scale.s;
          doneX = true;
        }
      }
      p = p.parentNode;
    }
  }
  // Escolhe o melhor candidato na direção pedida: distância na direção
  // principal + desalinhamento no eixo perpendicular (fortemente penalizado).
  function pickSpatial(cur, cands, dir) {
    var a = cur.getBoundingClientRect(), acx = a.left + a.width / 2, acy = a.top + a.height / 2;
    var best = null, bs = Infinity;
    for (var i = 0; i < cands.length; i++) {
      var n = cands[i];
      if (n === cur || n.contains(cur) || cur.contains(n)) continue;
      var b = n.getBoundingClientRect(), bcx = b.left + b.width / 2, bcy = b.top + b.height / 2, prim, ov, sec, s;
      if (dir === 'left' || dir === 'right') {
        if (dir === 'right' ? !(bcx > acx + 1 && b.right > a.right - 1) : !(bcx < acx - 1 && b.left < a.left + 1)) continue;
        prim = dir === 'right' ? Math.max(0, b.left - a.right) : Math.max(0, a.left - b.right);
        ov = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        sec = ov > 0 ? 0 : Math.abs(bcy - acy);
        s = prim + sec * 4 + Math.abs(bcy - acy) * 0.05;
      } else {
        if (dir === 'down' ? !(bcy > acy + 1 && b.bottom > a.bottom - 1) : !(bcy < acy - 1 && b.top < a.top + 1)) continue;
        prim = dir === 'down' ? Math.max(0, b.top - a.bottom) : Math.max(0, a.top - b.bottom);
        ov = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        sec = ov > 0 ? 0 : Math.abs(bcx - acx);
        s = prim + sec * 2 + Math.abs(bcx - acx) * 0.3;
      }
      if (s < bs) { bs = s; best = n; }
    }
    return best;
  }

  var Focus = {
    cur: null, listeners: [],
    set: function (e, opts) {
      if (!e) return false;
      if (Modal && Modal.open && !$('modal').contains(e)) return false;
      if (this.cur && this.cur !== e) this.cur.classList.remove('focused');
      this.cur = e;
      e.classList.add('focused');
      if (!(opts && opts.noScroll)) ensureVisible(e);
      if (e._onFocus) { try { e._onFocus(e); } catch (err) { Log.error('onFocus', err); } }
      for (var i = 0; i < this.listeners.length; i++) this.listeners[i](e);
      return true;
    },
    clear: function () { if (this.cur) this.cur.classList.remove('focused'); this.cur = null; },
    candidates: function (root) {
      var l = root.querySelectorAll('.focusable'), out = [];
      for (var i = 0; i < l.length; i++) { if (isFocusable(l[i])) out.push(l[i]); }
      return out;
    },
    move: function (dir, root) {
      var c = this.cur;
      if (!c || !isFocusable(c) || !root.contains(c)) {
        var cs = this.candidates(root);
        if (cs.length) return this.set(cs[0]);
        return false;
      }
      var best = pickSpatial(c, this.candidates(root), dir);
      return best ? this.set(best) : false;
    },
    first: function (root) { var cs = this.candidates(root); return cs.length ? this.set(cs[0]) : false; }
  };

  function activate(e) {
    if (!e) return;
    if (e.tagName === 'INPUT') { e.focus(); return; }   // abre o teclado virtual do webOS
    if (e._action) { try { e._action(); } catch (err) { Log.error('Falha na ação', err); Toast.show('Algo deu errado. Tente novamente.'); } }
  }

  // =========================================================================
  // Screens — pilha de telas
  // =========================================================================
  var Screens = {
    map: {}, stack: [],
    reg: function (name, c) { c.name = name; this.map[name] = c; },
    top: function () { return this.stack[this.stack.length - 1] || null; },
    show: function (name, p) {
      // Teste de 7 dias encerrado sem Premium: só ativação/configurações.
      if (typeof Trial !== 'undefined' && Trial.blocked() &&
          name !== 'trial' && name !== 'settings' && name !== 'privacy' && name !== 'login') {
        name = 'trial'; p = {};
      }
      var cur = this.top();
      if (cur) { cur.lastFocus = Focus.cur; if (cur.onHide) cur.onHide(); cur.el.classList.remove('active'); }
      var c = this.map[name];
      this.stack.push(c);
      c.el.classList.add('active');
      Focus.clear();
      if (c.onShow) c.onShow(p || {});
    },
    replace: function (name, p) {
      while (this.stack.length) {
        var c = this.stack.pop();
        if (c.onHide) c.onHide();
        if (c.onClose) c.onClose();
        c.el.classList.remove('active');
      }
      this.show(name, p);
    },
    back: function () {
      if (this.stack.length < 2) return false;
      var cur = this.stack.pop();
      if (cur.onHide) cur.onHide();
      if (cur.onClose) cur.onClose();
      cur.el.classList.remove('active');
      var prev = this.top();
      prev.el.classList.add('active');
      Focus.clear();
      if (prev.onResume) prev.onResume();
      else if (prev.lastFocus && isFocusable(prev.lastFocus)) Focus.set(prev.lastFocus);
      else Focus.first(prev.el);
      return true;
    }
  };

  // =========================================================================
  // Modal — prende o foco; Voltar fecha e restaura o foco anterior
  // =========================================================================
  var Modal = {
    open: false, prevFocus: null, onCancel: null,
    show: function (o) {
      var self = this;
      this.prevFocus = Focus.cur;
      this.onCancel = o.onCancel || null;
      $('modal-title').textContent = o.title || '';
      var t = $('modal-text');
      t.textContent = o.text || '';
      t.style.display = o.text ? '' : 'none';
      var b = $('modal-btns');
      b.innerHTML = '';
      b.className = 'modal-btns' + (o.vertical ? ' vertical' : '');
      var first = null, sel = null, btns = o.buttons || [{label: 'OK'}];
      for (var i = 0; i < btns.length; i++) {
        (function (bt, i) {
          var e = el('div', 'btn focusable' + (bt.primary ? ' btn-primary' : '') + (bt.selected ? ' selected' : ''), bt.label);
          e.setAttribute('data-fid', 'm' + i);
          e._action = function () { self.close(true); if (bt.action) bt.action(); };
          b.appendChild(e);
          if (!first) first = e;
          if (bt.selected) sel = e;
        })(btns[i], i);
      }
      $('modal').classList.remove('hidden');
      this.open = true;
      Focus.set(sel || first);
    },
    close: function (skipCancel) {
      if (!this.open) return;
      this.open = false;
      $('modal').classList.add('hidden');
      var cb = this.onCancel, pf = this.prevFocus;
      this.onCancel = null; this.prevFocus = null;
      if (pf && isFocusable(pf)) Focus.set(pf, {noScroll: true});
      else Focus.clear();
      if (!skipCancel && cb) cb();
    },
    onKey: function (code) {
      if (isBack(code)) { this.close(false); return true; }
      var d = DIRS[code];
      if (d) { Focus.move(d, $('modal-btns')); return true; }
      if (code === KEY.ENTER) { activate(Focus.cur); return true; }
      return true;   // demais teclas não vazam para a tela de trás
    }
  };

  // =========================================================================
  // VirtualGrid — renderiza só as linhas visíveis (+1 de margem) e recicla
  // células. Dentro da grade a navegação é por índice: as células fora da
  // tela não existem no DOM (não há geometria para medir) e a grade é
  // uniforme, então índice e geometria são equivalentes. Na saída da grade
  // (bordas) o controle volta para a tela, que decide o próximo contexto.
  // =========================================================================
  // ---- Card (pôster) compartilhado pela grade e pelas fileiras ----
  function makeCard() {
    var c = el('div', 'cell focusable'), art = el('div', 'cell-art'), ph = el('div', 'cell-ph'),
        img = document.createElement('img'), prog = el('div', 'cell-prog'), bar = el('i'),
        fav = el('div', 'cell-fav'), name = el('div', 'cell-name'), resume = el('div', 'cell-resume'), newBadge = el('div', 'cell-new', 'Novo episódio');
    fav.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 20s-8-5-8-11a4.5 4.5 0 0 1 8-2.8A4.5 4.5 0 0 1 20 9c0 6-8 11-8 11z" fill="currentColor"/></svg>';
    fav.setAttribute('aria-label', 'Favorito');
    try { img.decoding = 'async'; } catch (e) {}
    img.onload = function () {
      art.classList.remove('img-loading');
      if (c._img._src && c._img._src === c._want) this.style.visibility = 'visible';
    };
    img.onerror = function () { art.classList.remove('img-loading'); this.style.visibility = 'hidden'; };   // mantém o placeholder com as iniciais
    img.style.visibility = 'hidden';
    prog.appendChild(bar);
    art.appendChild(ph); art.appendChild(img); art.appendChild(prog); art.appendChild(fav); art.appendChild(resume); art.appendChild(newBadge);
    c.appendChild(art); c.appendChild(name);
    c._art = art; c._ph = ph; c._img = img; c._prog = prog; c._bar = bar; c._fav = fav; c._name = name; c._resume = resume; c._new = newBadge;
    return c;
  }
  function setCardImg(c, url) {
    if (c._img._src === url) return;
    c._img.style.visibility = 'hidden';
    // Pulso sutil no placeholder enquanto a capa baixa: parece "carregando",
    // não "quebrado". Sai no onload/onerror (makeCard).
    if (url) { c._art.classList.add('img-loading'); c._img.src = url; }
    else { c._art.classList.remove('img-loading'); c._img.removeAttribute('src'); }
    c._img._src = url;
  }
  function paintBadges(c, it) {
    var details = Store.progressInfo(it), p = it.prog !== undefined ? it.prog : details.ratio;
    c._resume.textContent = details.label;
    c._resume.style.display = details.label ? '' : 'none';
    if (p > 0) { c._prog.style.display = ''; c._bar.style.width = Math.round(clamp(p, 0.02, 1) * 100) + '%'; }
    else c._prog.style.display = 'none';
    c._fav.style.display = Store.isFav(it.type, it.id) ? '' : 'none';
    if (c._new) c._new.style.display = (it.type === 'series' && Store.hasNewEpisode(it.id)) ? '' : 'none';
  }
  // deferImg = true: a imagem só é baixada quando o card entra na área visível.
  function paintCard(c, it, mode, M, deferImg) {
    c.style.width = M.w + 'px';
    c._art.style.height = M.h + 'px';
    c._name.textContent = it.name || '';
    c._ph.textContent = mode === 'wide' ? (it.name || '') : initials(it.name);
    c._want = it.img || '';
    if (!deferImg) setCardImg(c, c._want);
    else if (c._img._src !== c._want) c._img.style.visibility = 'hidden';   // nunca mostra a capa do item anterior
    c._img.className = (it.type === 'live' && mode !== 'wide') ? 'contain' : '';
    paintBadges(c, it);
  }

  var PADX = 18, PADY = 18;
  function VirtualGrid(root, opts) {
    var self = this;
    this.root = root; this.opts = opts; this.items = []; this.focus = 0; this.top = 0;
    this.pool = {}; this.free = []; this.mode = 'poster';
    this.track = el('div', 'vg-track');
    root.appendChild(this.track);
    root.addEventListener('mousewheel', function (e) { self.wheel(e.wheelDelta < 0 ? 1 : -1); e.preventDefault(); });
  }
  VirtualGrid.prototype.layout = function () {
    var M = this.mode === 'wide' ? {w: 300, h: 169, label: 52, gx: 26, gy: 30} : {w: 196, h: 294, label: 56, gx: 22, gy: 26};
    this.m = M;
    var W = this.root.clientWidth || 1340, H = this.root.clientHeight || 930;
    this.cols = Math.max(1, Math.floor((W - 2 * PADX + M.gx) / (M.w + M.gx)));
    this.rowH = M.h + M.label + M.gy;
    this.visRows = Math.max(1, Math.floor((H - PADY) / this.rowH));
  };
  VirtualGrid.prototype.recycleAll = function () {
    for (var k in this.pool) { if (this.pool.hasOwnProperty(k)) { var e = this.pool[k]; e.style.display = 'none'; e._gi = null; this.free.push(e); } }
    this.pool = {};
  };
  VirtualGrid.prototype.setItems = function (items, mode, keepFocus) {
    this.items = items || [];
    this.mode = mode || 'poster';
    this.root.className = 'vgrid ' + this.mode;
    this.recycleAll();
    this.layout();
    var n = this.items.length;
    if (keepFocus && n) { this.focus = clamp(this.focus, 0, n - 1); this.ensureRow(); }
    else { this.focus = 0; this.top = 0; }
    this.render();
  };
  VirtualGrid.prototype.createCell = function () {
    var self = this, c = makeCard();
    c._onFocus = function () { if (c._gi !== null && c._gi !== undefined) { self.focus = c._gi; if (self.opts.onFocus) self.opts.onFocus(self.items[c._gi]); } };
    c._action = function () { if (c._gi !== null && c._gi !== undefined) self.opts.onSelect(self.items[c._gi], c._gi); };
    this.track.appendChild(c);
    return c;
  };
  VirtualGrid.prototype.paint = function (c, it) { paintCard(c, it, this.mode, this.m, false); };
  VirtualGrid.prototype.render = function () {
    var n = this.items.length, c = this.cols, M = this.m;
    var rows = Math.ceil(n / c);
    var r0 = Math.max(0, this.top - 1), r1 = Math.min(rows - 1, this.top + this.visRows + 1);
    var i0 = r0 * c, i1 = Math.min(n - 1, (r1 + 1) * c - 1), k;
    for (k in this.pool) {
      if (!this.pool.hasOwnProperty(k)) continue;
      var idx = +k;
      if (idx < i0 || idx > i1) {
        var e = this.pool[k];
        delete this.pool[k];
        if (Focus.cur === e) e.classList.remove('focused');
        e.style.display = 'none'; e._gi = null;
        this.free.push(e);
      }
    }
    for (var j = i0; j <= i1 && n > 0; j++) {
      if (this.pool[j]) continue;
      var cell = this.free.pop() || this.createCell();
      cell.style.display = '';
      cell._gi = j;
      cell.setAttribute('data-fid', 'g' + j);
      cell.style.left = (PADX + (j % c) * (M.w + M.gx)) + 'px';
      cell.style.top = (PADY + Math.floor(j / c) * this.rowH) + 'px';
      this.paint(cell, this.items[j]);
      this.pool[j] = cell;
    }
    var t = 'translate3d(0,' + (-this.top * this.rowH) + 'px,0)';
    this.track.style.webkitTransform = t; this.track.style.transform = t;
    var self = this;
    clearTimeout(this._preT);
    this._preT = setTimeout(function () { self.preloadAhead(); }, 120);
  };
  VirtualGrid.prototype.preloadAhead = function () {
    if (!this._pre) this._pre = {};
    var c = this.cols, from = (this.top + this.visRows + 1) * c, to = Math.min(this.items.length - 1, from + c * 2 - 1), n = 0;
    for (var j = from; j <= to && n < 16; j++) {
      var url = this.items[j] && this.items[j].img;
      if (url && !this._pre[url]) { this._pre[url] = 1; var im = new Image(); try { im.decoding = 'async'; } catch (e) {} im.src = url; n++; }
    }
    var keys = Object.keys(this._pre);
    if (keys.length > 240) { for (var k = 0; k < keys.length - 240; k++) delete this._pre[keys[k]]; }
  };
  VirtualGrid.prototype.refresh = function () {
    for (var k in this.pool) { if (this.pool.hasOwnProperty(k) && this.items[+k]) this.paint(this.pool[k], this.items[+k]); }
  };
  VirtualGrid.prototype.ensureRow = function () {
    var r = Math.floor(this.focus / this.cols), keep = Math.max(1, this.visRows - 1);
    if (r < this.top) this.top = r;
    else if (r > this.top + keep - 1) this.top = r - keep + 1;
    if (this.top < 0) this.top = 0;
  };
  VirtualGrid.prototype.setFocus = function (i) {
    if (!this.items.length) return false;
    this.focus = clamp(i, 0, this.items.length - 1);
    this.ensureRow();
    this.render();
    return Focus.set(this.pool[this.focus], {noScroll: true});
  };
  VirtualGrid.prototype.focusCurrent = function () { return this.items.length ? this.setFocus(this.focus) : false; };
  VirtualGrid.prototype.wheel = function (d) {
    var rows = Math.ceil(this.items.length / this.cols), maxTop = Math.max(0, rows - this.visRows);
    this.top = clamp(this.top + d, 0, maxTop);
    this.render();
  };
  // Retorna true se a tecla foi consumida; false = saiu pela borda (esquerda/cima).
  VirtualGrid.prototype.page = function (dir) {
    var n = this.items.length;
    if (!n) return false;
    var rows = Math.max(1, (this.visRows || 2) - 1);
    this.setFocus(clamp(this.focus + dir * rows * this.cols, 0, n - 1));
    return true;
  };
  VirtualGrid.prototype.onKey = function (code) {
    var n = this.items.length;
    if (!n) return false;
    var c = this.cols, i = this.focus, r = Math.floor(i / c), col = i % c, lastRow = Math.floor((n - 1) / c);
    switch (code) {
      case KEY.LEFT: if (col === 0) return false; this.setFocus(i - 1); return true;
      case KEY.RIGHT: if (col < c - 1 && i < n - 1) this.setFocus(i + 1); return true;
      case KEY.UP: if (r === 0) return false; this.setFocus(i - c); return true;
      case KEY.DOWN: if (i + c < n) this.setFocus(i + c); else if (r < lastRow) this.setFocus(n - 1); return true;
      case KEY.ENTER: this.opts.onSelect(this.items[i], i); return true;
    }
    return false;
  };

  // =========================================================================
  // CONECTAR MEU SERVIÇO
  // =========================================================================
  var Login = {
    el: null, busy: false,
    init: function () {
      var self = this;
      this.el = $('screen-login');
      $('login-server')._onDone = function () { Focus.set($('login-user')); };
      $('login-user')._onDone = function () { Focus.set($('login-pass')); };
      $('login-pass')._onDone = function () { Focus.set($('login-btn')); self.submit(); };
      bindEyeToggle($('login-pass-eye'), $('login-pass'));
      $('login-btn')._action = function () { self.submit(); };
      if ($('login-demo')) $('login-demo')._action = function () { Demo.enter(); };
      var srv = $('login-server');
      srv.addEventListener('input', function () { self.updateHttpWarn(srv.value); });
    },
    updateHttpWarn: function (v) {
      var warn = $('login-http-warn');
      if (warn) warn.classList.toggle('hidden', !/^http:\/\//i.test(str(v).replace(/^\s+/, '')));
    },
    onShow: function (p) {
      var last = LS.get('last_login', null);
      if (last) { $('login-server').value = last.server || ''; $('login-user').value = last.username || ''; }
      $('login-pass').value = '';
      this.updateHttpWarn($('login-server').value);
      this.setStatus((p && p.message) || '', p && p.message ? 'error' : '');
      Focus.set($('login-server').value ? $('login-pass') : $('login-server'));
    },
    onBack: function () { askExit(); },
    setStatus: function (msg, kind) { var s = $('login-status'); s.textContent = msg; s.className = 'status' + (kind ? ' ' + kind : ''); },
    submit: function () {
      var raw = $('login-server').value,
          user = str($('login-user').value).replace(/^\s+|\s+$/g, ''),
          pass = str($('login-pass').value);
      if (!user) { this.setStatus('Informe o usuário.', 'error'); Focus.set($('login-user')); return; }
      if (!pass) { this.setStatus('Informe a senha.', 'error'); Focus.set($('login-pass')); return; }
      if (Xtream.hasScheme(raw)) {
        var server = Xtream.normalizeServer(raw);
        if (!Xtream.validServer(server)) { this.setStatus('Informe uma URL válida, por exemplo https://servidor:8080', 'error'); Focus.set($('login-server')); return; }
        this.connect({server: server, username: user, password: pass});
      } else {
        // Sem esquema: prefere HTTPS e só cai para HTTP se o servidor não
        // responder em HTTPS (muitos painéis antigos só têm HTTP).
        var httpsServer = Xtream.normalizeServer(raw, 'https');
        if (!Xtream.validServer(httpsServer)) { this.setStatus('Informe um endereço válido, por exemplo servidor:8080', 'error'); Focus.set($('login-server')); return; }
        this.connect({server: httpsServer, username: user, password: pass}, null,
          {server: Xtream.normalizeServer(raw, 'http'), username: user, password: pass});
      }
    },
    connect: function (creds, profileName, fallbackCreds) {
      var self = this;
      if (this.busy) return;
      this.busy = true;
      this.updateHttpWarn(creds.server);
      this.setStatus('Conectando…');
      Xtream.authenticate(creds).then(function (ui) {
        self.busy = false;
        LS.set('iptv_creds', creds);
        LS.set('last_login', {server: creds.server, username: creds.username});
        Xtream.setCreds(creds);
        Sync.selectAccount(creds);
        Xtream.userInfo = ui;
        Catalog.reset();
        self.setStatus('Conectado!', 'ok');
        Screens.replace('home');
      }, function (err) {
        self.busy = false;
        if (fallbackCreds && (err.code === 'network' || err.code === 'timeout' || err.code === 'bad_response')) {
          self.setStatus('HTTPS não respondeu; tentando HTTP (sem criptografia)…');
          self.connect(fallbackCreds, profileName);
          return;
        }
        Log.warn('Falha na conexão com o provedor', err);
        self.setStatus(errMsg(err), 'error');
      });
    }
  };

  // =========================================================================
  // HOME
  //  * Filmes e Séries: visão "fileiras" (destaque no topo + uma fileira por
  //    categoria do provedor, com contagem de títulos). "Ver todos" abre a
  //    visão "grade" daquela categoria.
  //  * TV ao vivo e Favoritos: visão "grade" (categorias + grade virtualizada).
  //  * Voltar sempre retorna ao contexto anterior; sair do app só pelo menu.
  // =========================================================================
  var ROW_H = 410, ROW_CARD = {w: 196, h: 294}, ROW_STEP = 220, ROW_PREVIEW = 30, ROW_LEFT = 80, ROWS_W = 1800;
  // Pré-carga de capas nas fileiras: além da janela visível, libera alguns
  // cards à frente (e poucos atrás) para a capa já estar pronta quando o
  // foco chega — sem baixar a fileira inteira.
  var ROW_IMG_AHEAD = 4, ROW_IMG_BEHIND = 2;
  function fmtCount(n) { var s = String(n), out = ''; while (s.length > 3) { out = '.' + s.slice(-3) + out; s = s.slice(0, -3); } return s + out; }
  function titulos(n) { return fmtCount(n) + (n === 1 ? ' título' : ' títulos'); }
  function previewItems(items, limit) {
    var list = items, hasAdded = false;
    for (var i = 0; i < items.length && !hasAdded; i++) if (items[i].added) hasAdded = true;
    if (hasAdded) { list = items.slice(); list.sort(function (a, b) { return (b.added || 0) - (a.added || 0); }); }
    return list.slice(0, limit || ROW_PREVIEW);
  }
  // Categoria de "recentes" sem baixar o catálogo inteiro: prefere uma
  // categoria de lançamentos/novidades; senão usa a primeira (já em cache).
  function recentCategory(cats) {
    if (!cats || !cats.length) return null;
    for (var i = 0; i < cats.length; i++) {
      if (/lanc|recent|novidad|novo|202[0-9]/.test(normalize(cats[i].name))) return cats[i];
    }
    return cats[0];
  }

  function epgLine(list) {
    if (!list || !list.length) return '';
    var parts = [];
    for (var i = 0; i < list.length && parts.length < 2; i++) {
      var e = list[i];
      if (e.end && e.end < Date.now() / 1000) continue;
      parts.push((e.now ? 'Agora: ' : 'A seguir (' + fmtClock(e.start) + '): ') + e.title);
    }
    return parts.join('   ·   ');
  }
  var Home = {
    el: null, section: 'home', view: 'rows', browseFromRows: false,
    topCategories: function () { return this.section === 'movie' || this.section === 'series'; },
    // visão grade
    cats: [], catIdx: 0, grid: null, cancel: null, catTimer: null, searchTimer: null, searchSeq: 0, searchQ: '', searchLoading: false, loadSeq: 0,
    lastCats: {}, pendingGridFocus: false, retryFn: null, globalSearch: false, prevSection: 'home', epgTimer: null, numBuf: '', numTimer: null,
    // visão fileiras
    rows: [], rowIdx: 0, rowsGen: 0, rowQueue: [], rowBusy: 0, heroInfoTimer: null, heroTimer: null, heroBgToken: 0, heroCancel: null, heroKey: null, rowsRetryFn: null,
    TITLES: {home: 'Início', movie: 'Filmes', series: 'Séries', live: 'TV ao vivo', fav: 'Favoritos'},

    init: function () {
      var self = this;
      this.el = $('screen-home');
      var navs = this.el.querySelectorAll('#sidebar .nav-item');
      for (var i = 0; i < navs.length; i++) {
        (function (n) {
          n._action = function () {
            var s = n.getAttribute('data-section');
            if (s === 'settings') { Screens.show('settings'); return; }
            if (s === 'profiles') { Screens.show('profiles', {mode: 'choose'}); return; }
            if (s === 'search') { self.openSearch(); return; }
            if (s !== self.section) self.setSection(s, true);
            else if (self.view === 'rows') { if (self.rowIdx !== 0) { self.rowIdx = 0; self.renderRows(); } self.focusRowCard(); }
            else self.focusCats();
          };
        })(navs[i]);
      }
      var chips = this.el.querySelectorAll('#home-shortcuts .home-chip');
      for (var ci = 0; ci < chips.length; ci++) {
        (function (chip) {
          chip._action = function () { self.setSection(chip.getAttribute('data-go'), true); };
        })(chips[ci]);
      }
      this.grid = new VirtualGrid($('grid'), {onSelect: function (item) { self.openItem(item); },
        onFocus: function (item) { self.onGridFocus(item); }});
      var si = $('search-input');
      si.addEventListener('input', function () { self.onSearchInput(); });
      si._onDone = function () { clearTimeout(self.searchTimer); self.updateSearchClear(); self.runSearch(si.value); };
      $('grid-retry')._action = function () { if (self.retryFn) self.retryFn(); };
      $('rows-retry')._action = function () { if (self.rowsRetryFn) self.rowsRetryFn(); };
      $('search-clear')._action = function () { self.clearSearch(); if (self.globalSearch) { self.grid.setItems([], 'poster'); self.showState('empty', 'Digite para buscar em filmes, séries e canais.'); } else self.loadItems(false); Focus.set(si); };
      this.lastCats = LS.get('last_cats', {}) || {};
      Focus.listeners.push(function (e) {
        if (Screens.top() !== self) return;
        $('sidebar').classList.toggle('expanded', self.zoneOf(e) === 'nav');
        if (self.zoneOf(e) === 'grid' && e._gi !== undefined && self.grid.items[e._gi]) $('grid-selected').textContent = self.grid.items[e._gi].name || '';
        else $('grid-selected').textContent = '';
      });
      Bus.on('data-changed', function () { self.onDataChanged(); });
      Bus.on('fav-changed', function () { if (Screens.top() === self) self.onDataChanged(true); });
      Bus.on('sync-status', function () { self.updateSyncDot(); });
      // O círculo do perfil no menu lateral precisa refletir o perfil/
      // avatar atual quando a assinatura ou os dados resolvem depois da
      // abertura (antes só repintava em onShow/onResume e sync-status).
      Bus.on('entitlement-changed', function () { self.updateSyncDot(); });
      Bus.on('data-changed', function () { self.updateSyncDot(); });
    },
    zoneOf: function (e) {
      while (e && e !== this.el && e !== document) {
        var z = e.getAttribute && e.getAttribute('data-zone');
        if (z) return z;
        e = e.parentNode;
      }
      return null;
    },
    onShow: function () {
      ExpiryNotice.check();
      // Ao conectar (ou entrar na demonstração) o app abre no Início.
      Focus.set(this.navEl('home'));
      this.setSection('home', true);
      this.updateSyncDot();
    },
    onHide: function () { $('sidebar').classList.remove('expanded'); },
    onClose: function () { this.abort(); this.abortRows(); this.grid.setItems([], 'poster'); },
    onResume: function () {
      ExpiryNotice.check();
      this.updateSyncDot();
      if (Parental.dirty) { Parental.dirty = false; this.globalSearch = false; this.setSection(this.section, true); return; }
      var lf = this.lastFocus, z = this.zoneOf(lf);
      if (this.view === 'rows') {
        this.refreshSpecials();
        this.repaintRows();
        if (z === 'rows' && this.focusRowCard()) return;
        if (lf && isFocusable(lf)) Focus.set(lf); else this.focusRowCard() || this.focusNav();
        return;
      }
      var c = this.cats[this.catIdx];
      if (c && !this.searchQ && (c.id === '__continue' || c.id.indexOf('__fav_') === 0)) this.loadItems(true);
      else this.grid.refresh();
      if (z === 'grid' && this.grid.focusCurrent()) return;
      if (lf && isFocusable(lf)) Focus.set(lf); else this.focusCats() || this.focusNav();
    },
    navEl: function (s) { return this.el.querySelector('.nav-item[data-section="' + s + '"]'); },
    catEl: function (i) { return $('cat-list').querySelector('[data-fid="cat' + i + '"]'); },
    focusNav: function () { return Focus.set(this.navEl(this.section)); },
    focusCats: function () { var e = this.catEl(this.catIdx) || this.catEl(0); return e ? Focus.set(e) : false; },
    focusGrid: function () {
      if (this.grid.items.length) return this.grid.focusCurrent();
      var r = $('grid-retry');
      if (isFocusable(r)) return Focus.set(r);
      return false;
    },
    focusMain: function () {
      if (this.view === 'rows') return this.focusRowCard() || (isFocusable($('rows-retry')) && Focus.set($('rows-retry')));
      return this.focusCats() || this.focusGrid();
    },
    fixFocus: function () {
      if (Screens.top() !== this) return;
      if (!Focus.cur || !isFocusable(Focus.cur)) this.focusMain() || this.focusNav();
    },
    updateSyncDot: function () {
      $('sync-dot').className = 'sync-dot s-' + Sync.status;
      var nav = this.navEl('profiles');
      if (nav) {
        var p = ViewerProfiles.current();
        nav.classList.toggle('hidden', !Sync.isPremium() || Demo.active);
        var av = $('nav-profile-avatar');
        if (av) paintAvatar(av, p);
        var lbl = $('nav-profile-lbl');
        if (lbl) lbl.textContent = p.name;
      }
    },
    abort: function () { if (this.cancel) { this.cancel.cancel(); this.cancel = null; } clearTimeout(this.catTimer); },
    modeFor: function (catId) { return (this.section === 'live' || catId === '__fav_live') ? 'wide' : 'poster'; },
    setView: function (v) {
      this.view = v;
      $('rows-view').classList.toggle('hidden', v !== 'rows');
      $('browse-view').classList.toggle('hidden', v !== 'browse');
    },

    setSection: function (sec, focusAfter) {
      this.globalSearch = false;
      this.section = sec;
      LS.set('last_section', sec);
      var navs = this.el.querySelectorAll('#sidebar .nav-item');
      for (var i = 0; i < navs.length; i++) navs[i].classList.toggle('active', navs[i].getAttribute('data-section') === sec);
      this.clearSearch();
      this.abort();
      $('search-input').setAttribute('placeholder', 'Buscar em ' + this.TITLES[sec]);
      // Filmes e séries usam categorias no topo e o catálogo em grade.
      var top = this.topCategories();
      this.el.classList.toggle('top-categories', top);
      $('cat-list').classList.toggle('d-seasons', top);
      $('browse-section-title').textContent = this.TITLES[sec];
      this.abortRows();
      this.browseFromRows = false;
      this.pendingGridFocus = false;
      $('home-shortcuts').classList.toggle('hidden', sec !== 'home');
      if (sec === 'home') { this.setView('rows'); this.buildHomeRows(focusAfter); return; }
      this.setView('browse');
      this.loadCats(focusAfter);
    },

    // ---------------------------------------------------------------- fileiras
    abortRows: function () {
      this.rowsGen++;
      this.rowQueue = []; this.rowBusy = 0;
      for (var i = 0; i < this.rows.length; i++) this.rows[i].el = null;
      $('rows-track').innerHTML = '';
      clearTimeout(this.heroInfoTimer); clearTimeout(this.heroTimer); this.heroBgToken++;
      if (this.heroCancel) { this.heroCancel.cancel(); this.heroCancel = null; }
    },
    rowsState: function (kind, msg, retry) {
      var s = $('rows-state');
      s.classList.remove('hidden');
      s.classList.toggle('no-spin', kind !== 'loading');
      $('rows-state-msg').textContent = msg || '';
      this.rowsRetryFn = retry || null;
      $('rows-retry').classList.toggle('hidden', !retry);
    },
    hideRowsState: function () { $('rows-state').classList.add('hidden'); this.rowsRetryFn = null; },
    specialRow: function (kind, items, limit) {
      var lim = limit || ROW_PREVIEW;
      return {kind: kind, key: kind, title: kind === 'continue' ? 'Continuar assistindo' : 'Favoritos',
        items: items.slice(0, lim), count: items.length, state: 'ready', focus: 0, el: null, sig: this.sigOf(items), limit: lim};
    },
    homeContinueItems: function () {
      var list = Store.continueItems('movie').concat(Store.continueItems('series'));
      list.sort(function (a, b) { return b._t - a._t; });
      return list;
    },
    // Tela inicial: reaproveita fileiras/hero/cache existentes. Continuar e
    // Favoritos são locais; recentes/ao vivo usam UMA categoria por tipo
    // (a de lançamentos, se houver), nunca o catálogo inteiro.
    buildHomeRows: function (focusAfter) {
      var self = this;
      this.abortRows();
      var gen = this.rowsGen;
      this.rows = []; this.rowIdx = 0;
      this.setTrackY();
      this.resetHero();
      var cont = this.homeContinueItems(), fav = Store.favItems('all');
      if (cont.length) this.rows.push(this.specialRow('continue', cont, 12));
      if (fav.length) this.rows.push(this.specialRow('fav', fav, 12));
      var defs = [{secType: 'movie', title: 'Filmes recentes'}, {secType: 'series', title: 'Séries recentes'},
                  {secType: 'live', title: 'Canais ao vivo'}];
      for (var i = 0; i < defs.length; i++) {
        this.rows.push({kind: 'home-cat', key: 'home-' + defs[i].secType, secType: defs[i].secType,
          title: defs[i].title, catId: null, count: null, items: null, state: 'idle', focus: 0, el: null, limit: 12});
      }
      this.hideRowsState();
      this.renderRows();
      if (focusAfter) this.focusRowCard();
      else if (this.rows.length) this.updateHero(this.rows[0], 0);
      defs.forEach(function (d) {
        Catalog.categories(d.secType).then(function (cats) {
          if (gen !== self.rowsGen || self.section !== 'home') return;
          var r = null;
          for (var k = 0; k < self.rows.length; k++) if (self.rows[k].key === 'home-' + d.secType) r = self.rows[k];
          if (!r) return;
          var cat = recentCategory(cats);
          if (!cat) { self.removeRow(r); return; }
          r.catId = cat.id;
          r.count = Catalog.getCount(d.secType, cat.id);
          self.requestRow(r);
        }, function (err) {
          if (gen !== self.rowsGen) return;
          Log.warn('Início: falha ao carregar ' + d.title, err);
          for (var k = 0; k < self.rows.length; k++) {
            if (self.rows[k].key === 'home-' + d.secType) { self.rows[k].state = 'error'; self.refillRow(self.rows[k]); }
          }
        });
      });
      this.checkNewEpisodes(gen);
    },
    // Aviso de episódio novo: verifica no máximo 6 séries favoritadas ou em
    // andamento, uma por vez, usando o detalhe já cacheado quando houver.
    checkNewEpisodes: function (gen) {
      var self = this, seen = {}, cand = [];
      var src = Store.favItems('series').concat(Store.continueItems('series'));
      for (var i = 0; i < src.length && cand.length < 6; i++) {
        if (!seen[src[i].id]) { seen[src[i].id] = 1; cand.push(src[i]); }
      }
      var chain = Promise.resolve();
      cand.forEach(function (it) {
        chain = chain.then(function () {
          if (gen !== self.rowsGen || self.section !== 'home') return null;
          return Catalog.info('series', it.id).then(function (d) {
            if (gen !== self.rowsGen) return;
            var flat = parseSeries(d, it).flat;
            if (Store.noteSeriesEpisodes(it.id, flat, false)) self.repaintRows();
          }, function () { /* sem detalhe, sem selo: não promete o que não sabe */ });
        });
      });
      return chain;
    },
    sigOf: function (items) { var s = []; for (var i = 0; i < items.length && i < ROW_PREVIEW; i++) s.push(items[i].id + ':' + Math.round((items[i].prog || 0) * 100)); return s.join(','); },
    buildRows: function (focusAfter) {
      var self = this, sec = this.section;
      this.abortRows();
      var gen = this.rowsGen;
      this.rows = []; this.rowIdx = 0;
      this.setTrackY();
      this.resetHero();
      this.rowsState('loading', 'Carregando ' + this.TITLES[sec].toLowerCase() + '…');
      Catalog.categories(sec).then(function (cats) {
        if (gen !== self.rowsGen) return;
        self.hideRowsState();
        var rows = [], cont = Store.continueItems(sec), fav = Store.favItems(sec);
        if (cont.length) rows.push(self.specialRow('continue', cont));
        if (fav.length) rows.push(self.specialRow('fav', fav));
        for (var i = 0; i < cats.length; i++) {
          rows.push({kind: 'cat', key: 'c' + cats[i].id, catId: cats[i].id, title: cats[i].name,
            count: Catalog.getCount(sec, cats[i].id), items: null, state: 'idle', focus: 0, el: null});
        }
        self.rows = rows;
        if (!rows.length) { self.rowsState('empty', 'O provedor não retornou categorias para ' + self.TITLES[sec].toLowerCase() + '.'); return; }
        self.renderRows();
        if (focusAfter) { var z = self.zoneOf(Focus.cur); if (!z || z === 'nav' || z === 'state') self.focusRowCard(); }
        else self.updateHero(self.rows[0], 0);
      }, function (err) {
        if (gen !== self.rowsGen) return;
        Log.warn('Falha ao carregar categorias', err);
        self.rowsState('error', errMsg(err), function () { self.buildRows(true); });
        if (focusAfter) Focus.set($('rows-retry'));
      });
    },
    setTrackY: function () {
      var t = 'translate3d(0,' + (-this.rowIdx * ROW_H) + 'px,0)';
      var tr = $('rows-track'); tr.style.webkitTransform = t; tr.style.transform = t;
    },
    // Só as fileiras próximas da atual existem no DOM (virtualização vertical).
    renderRows: function () {
      var a = Math.max(0, this.rowIdx - 1), b = Math.min(this.rows.length - 1, this.rowIdx + 2), track = $('rows-track'), i, r;
      for (i = 0; i < this.rows.length; i++) {
        r = this.rows[i];
        if (i < a || i > b) { if (r.el) { if (r.el.parentNode) r.el.parentNode.removeChild(r.el); r.el = null; } continue; }
        if (!r.el) { r.el = this.createRowEl(r); track.appendChild(r.el); this.fillRow(r); }
        else if (r.state === 'ready') this.positionRow(r);   // fileira vizinha pronta: capas visíveis liberadas mesmo sem foco
        r.el.style.top = (i * ROW_H) + 'px';
        r.el.classList.toggle('current', i === this.rowIdx);
      }
      this.setTrackY();
      // Descarta da fila fileiras que ficaram longe (navegação rápida): elas
      // voltam a 'idle' e são pedidas de novo quando voltarem para perto.
      var kept = [];
      for (i = 0; i < this.rowQueue.length; i++) {
        var qi = this.rows.indexOf(this.rowQueue[i]);
        if (qi >= this.rowIdx - 1 && qi <= this.rowIdx + 2) kept.push(this.rowQueue[i]);
        else if (this.rowQueue[i].state === 'queued') this.rowQueue[i].state = 'idle';
      }
      this.rowQueue = kept;
      // Pede também a fileira +2: é a que espia parcialmente embaixo da tela.
      // Sem o pedido ela ficava no esqueleto até receber foco, parecendo falha.
      // A fila continua com no máximo 2 requisições, priorizando a mais próxima.
      for (i = this.rowIdx; i <= Math.min(this.rows.length - 1, this.rowIdx + 2); i++) this.requestRow(this.rows[i]);
      if (this.rowIdx > 0) this.requestRow(this.rows[this.rowIdx - 1]);
    },
    createRowEl: function () {
      var e = el('div', 'row'), head = el('div', 'row-head'), t = el('span', 'row-title'), c = el('span', 'row-count'), tr = el('div', 'row-cards');
      head.appendChild(t); head.appendChild(c); e.appendChild(head); e.appendChild(tr);
      e._title = t; e._count = c; e._track = tr; e._cards = [];
      return e;
    },
    fillRow: function (r) {
      var self = this, tr = r.el._track, i, c;
      tr.innerHTML = '';
      r.el._cards = [];
      r.el._title.textContent = r.title;
      r.el._count.textContent = (r.count !== null && r.count !== undefined) ? titulos(r.count) : '';
      if (r.state === 'ready') {
        for (i = 0; i < r.items.length; i++) {
          c = makeCard();
          paintCard(c, r.items[i], 'poster', ROW_CARD, true);
          this.bindRowCard(c, r, i);
          c.style.left = (i * ROW_STEP) + 'px';
          tr.appendChild(c); r.el._cards.push(c);
        }
        if ((r.kind === 'cat' || r.kind === 'home-cat') && r.count > r.items.length) {
          c = el('div', 'cell focusable more');
          var art = el('div', 'cell-art'), inner = el('div', 'more-inner');
          inner.appendChild(el('div', 'more-title', 'Ver todos'));
          inner.appendChild(el('div', 'more-count', titulos(r.count)));
          art.appendChild(inner); art.style.height = ROW_CARD.h + 'px';
          c.style.width = ROW_CARD.w + 'px'; c.appendChild(art); c.appendChild(el('div', 'cell-name', ''));
          c.style.left = (r.items.length * ROW_STEP) + 'px';
          c.setAttribute('data-fid', 'more-' + r.key);
          (function (idx) {
            c._onFocus = function () { self.onRowFocus(r, idx); };
            c._action = function () { if (r.kind === 'home-cat') self.setSection(r.secType, true); else self.openBrowse(r.catId, false); };
          })(r.items.length);
          tr.appendChild(c); r.el._cards.push(c);
        }
      } else {
        var n = r.state === 'error' ? 1 : 7;
        for (i = 0; i < n; i++) {
          c = el('div', 'cell skel' + (i === 0 ? ' focusable' : ''));
          var a2 = el('div', 'cell-art'); a2.style.height = ROW_CARD.h + 'px';
          if (r.state === 'error') { c.className = 'cell focusable skel err'; a2.appendChild(el('div', 'more-inner', 'Falha ao carregar.\nOK para tentar de novo')); }
          c.style.width = ROW_CARD.w + 'px'; c.style.left = (i * ROW_STEP) + 'px';
          c.appendChild(a2);
          if (i === 0) {
            c.setAttribute('data-fid', 'skel-' + r.key);
            c._onFocus = function () { self.onRowFocus(r, 0); };
            c._action = function () { if (r.state === 'error') { if (r.kind === 'home-cat' && !r.catId) { self.buildHomeRows(true); return; } r.state = 'idle'; self.fillRow(r); self.focusRowCard(); self.requestRow(r); } };
          }
          tr.appendChild(c);
          if (i === 0) r.el._cards.push(c);
        }
      }
      r.focus = clamp(r.focus, 0, Math.max(0, r.el._cards.length - 1));
      this.positionRow(r);
    },
    bindRowCard: function (c, r, i) {
      var self = this;
      c.setAttribute('data-fid', 'r-' + r.key + '-' + i);
      c._onFocus = function () { self.onRowFocus(r, i); };
      c._action = function () { self.openItem(r.items[i]); };
    },
    // Rolagem horizontal: o card em foco fica na 2ª posição; nunca sobra espaço vazio à direita.
    positionRow: function (r) {
      if (!r.el) return;
      var cards = r.el._cards, n = cards.length, vis = Math.floor((ROWS_W - ROW_LEFT) / ROW_STEP);
      var off = Math.min(Math.max(0, r.focus - 1), Math.max(0, n - vis));
      var t = 'translate3d(' + (-off * ROW_STEP) + 'px,0,0)';
      r.el._track.style.webkitTransform = t; r.el._track.style.transform = t;
      // Janela visível (vis + card parcial à direita) + pré-carga à frente/atrás.
      for (var k = Math.max(0, off - ROW_IMG_BEHIND); k < Math.min(n, off + vis + 1 + ROW_IMG_AHEAD); k++) { if (cards[k]._want !== undefined) setCardImg(cards[k], cards[k]._want); }
    },
    onRowFocus: function (r, i) {
      var idx = this.rows.indexOf(r);
      if (idx < 0) return;
      r.focus = i;
      if (idx !== this.rowIdx) { this.rowIdx = idx; this.renderRows(); }
      this.positionRow(r);
      this.updateHero(r, i);
    },
    focusRowCard: function () {
      var r = this.rows[this.rowIdx];
      if (!r) return false;
      if (!r.el) this.renderRows();
      var cards = r.el._cards;
      if (!cards.length) return false;
      return Focus.set(cards[clamp(r.focus, 0, cards.length - 1)], {noScroll: true});
    },
    moveRow: function (d) {
      var ni = this.rowIdx + d;
      if (ni < 0 || ni >= this.rows.length) return;
      this.rowIdx = ni;
      this.renderRows();
      this.focusRowCard();
    },
    // Fila de carregamento das fileiras: no máximo 2 requisições simultâneas,
    // priorizando a fileira mais próxima da atual.
    requestRow: function (r) {
      if (!r || (r.kind !== 'cat' && r.kind !== 'home-cat') || !r.catId || r.state !== 'idle') return;
      r.state = 'queued';
      this.rowQueue.push(r);
      this.pumpRows();
    },
    pumpRows: function () {
      var self = this;
      while (this.rowBusy < 2 && this.rowQueue.length) {
        this.rowQueue.sort(function (a, b) { return Math.abs(self.rows.indexOf(a) - self.rowIdx) - Math.abs(self.rows.indexOf(b) - self.rowIdx); });
        var r = this.rowQueue.shift();
        if (this.rows.indexOf(r) < 0) continue;
        this.loadRow(r);
      }
    },
    loadRow: function (r) {
      var self = this, gen = this.rowsGen, sec = r.secType || this.section;
      r.state = 'loading';
      this.rowBusy++;
      Catalog.items(sec, r.catId).then(function (items) {
        if (gen !== self.rowsGen) return;
        self.rowBusy--;
        r.count = items.length;
        if (!items.length) self.removeRow(r);
        else { r.items = previewItems(items, r.limit); r.state = 'ready'; self.refillRow(r); }
        self.pumpRows();
      }, function (err) {
        if (gen !== self.rowsGen) return;
        self.rowBusy--;
        Log.warn('Falha ao carregar a fileira ' + r.title, err);
        r.state = 'error';
        self.refillRow(r);
        self.pumpRows();
      });
    },
    refillRow: function (r) {
      if (!r.el) return;
      var had = Focus.cur && r.el.contains(Focus.cur);
      this.fillRow(r);
      if (had) this.focusRowCard();
      else if (this.rows.indexOf(r) === this.rowIdx && this.zoneOf(Focus.cur) !== 'rows') this.updateHero(r, r.focus);
    },
    removeRow: function (r) {
      var i = this.rows.indexOf(r);
      if (i < 0) return;
      var had = r.el && Focus.cur && r.el.contains(Focus.cur);
      if (r.el && r.el.parentNode) r.el.parentNode.removeChild(r.el);
      r.el = null;
      this.rows.splice(i, 1);
      if (i < this.rowIdx) this.rowIdx--;
      this.rowIdx = clamp(this.rowIdx, 0, Math.max(0, this.rows.length - 1));
      if (!this.rows.length) { this.rowsState('empty', 'Nenhum conteúdo disponível.'); if (had) this.focusNav(); return; }
      this.renderRows();
      if (had) this.focusRowCard();
    },
    upsertSpecial: function (kind, items, pos) {
      var i = findIndex(this.rows, function (r) { return r.kind === kind; });
      if (!items.length) { if (i >= 0) this.removeRow(this.rows[i]); return; }
      var sig = this.sigOf(items);
      if (i >= 0) {
        var r = this.rows[i];
        if (r.sig === sig && r.count === items.length) return;
        r.items = items.slice(0, r.limit || ROW_PREVIEW); r.count = items.length; r.sig = sig;
        this.refillRow(r);
        return;
      }
      this.rows.splice(pos, 0, this.specialRow(kind, items, this.section === 'home' ? 12 : ROW_PREVIEW));
      var inRows = this.zoneOf(Focus.cur) === 'rows';
      if (pos <= this.rowIdx && this.rows.length > 1 && inRows) this.rowIdx++;   // mantém o foco na mesma fileira
      this.renderRows();
    },
    refreshSpecials: function () {
      if (this.view !== 'rows' || !this.rows.length) return;
      if (this.section === 'home') {
        this.upsertSpecial('continue', this.homeContinueItems(), 0);
        var hasC = this.rows.length && this.rows[0].kind === 'continue';
        this.upsertSpecial('fav', Store.favItems('all'), hasC ? 1 : 0);
        return;
      }
      var sec = this.section;
      this.upsertSpecial('continue', Store.continueItems(sec), 0);
      var hasCont = this.rows.length && this.rows[0].kind === 'continue';
      this.upsertSpecial('fav', Store.favItems(sec), hasCont ? 1 : 0);
    },
    repaintRows: function () {
      for (var i = 0; i < this.rows.length; i++) {
        var r = this.rows[i];
        if (!r.el || r.state !== 'ready') continue;
        for (var k = 0; k < r.items.length && k < r.el._cards.length; k++) paintBadges(r.el._cards[k], r.items[k]);
      }
    },

    // ---------------------------------------------------------------- destaque (hero)
    resetHero: function () {
      clearTimeout(this.heroTimer);
      this.heroKey = null;
      this.setHero({kicker: '', title: this.TITLES[this.section], meta: '', plot: '', bg: null});
    },
    // Fundo em duas camadas: a nova imagem só aparece depois de carregar e
    // decodificar; até lá a anterior fica, sem flash na posição errada.
    // poster=true: capa vertical na lateral direita (fallback quando o
    // serviço não manda backdrop largo), sem esticar nem deformar.
    setHeroBg: function (url, poster) {
      var bg = $('hero-bg'), next = $('hero-bg-next'), self = this;
      var cls = poster ? 'hero-poster' : '';
      if (!next) { bg.style.backgroundImage = url ? 'url("' + String(url).replace(/"/g, '%22') + '")' : 'none'; bg.className = cls; bg._url = url || ''; bg._poster = !!poster; return; }
      if (bg._url === (url || '') && !!bg._poster === !!poster) return;
      var token = ++this.heroBgToken;
      if (!url) {
        bg._url = ''; bg._poster = false; bg.style.backgroundImage = 'none'; bg.className = '';
        next.style.opacity = '0'; next._url = ''; next._poster = false; next.className = '';
        return;
      }
      var show = function () {
        if (token !== self.heroBgToken) return;
        next.className = cls;
        next._poster = !!poster;
        next.style.backgroundImage = 'url("' + String(url).replace(/"/g, '%22') + '")';
        next._url = url;
        next.style.opacity = '1';
        setTimeout(function () {
          if (token !== self.heroBgToken) return;
          bg.className = next.className;
          bg.style.backgroundImage = next.style.backgroundImage;
          bg._url = url;
          bg._poster = !!poster;
          next.style.opacity = '0';
        }, 280);
      };
      if (typeof Image === 'undefined') { show(); return; }
      var im = new Image();
      try { im.decoding = 'async'; } catch (e) {}
      im.onload = function () {
        if (im.decode) { var pr = im.decode(); if (pr && pr.then) { pr.then(show, show); return; } }
        show();
      };
      im.onerror = function () { /* mantém o fundo anterior */ };
      im.src = url;
    },
    setHero: function (h) {
      $('hero-kicker').textContent = h.kicker || '';
      $('hero-title').textContent = h.title || '';
      $('hero-meta').textContent = h.meta || '';
      $('hero-plot').textContent = h.plot || '';
      this.setHeroBg(h.bg || '', !!h.poster);
    },
    // Debounce: navegando rápido pelas setas, o destaque só troca quando o
    // foco para (~200 ms), sem trabalho de imagem/texto a cada tecla.
    updateHero: function (r, i) {
      var self = this;
      clearTimeout(this.heroTimer);
      this.heroTimer = setTimeout(function () { self.applyHero(r, i); }, 200);
    },
    applyHero: function (r, i) {
      clearTimeout(this.heroInfoTimer);
      var it = (r.state === 'ready' && r.items && r.items[i]) ? r.items[i] : null;
      if (!it) {
        this.heroKey = 'row:' + r.key;
        this.setHero({kicker: this.TITLES[this.section], title: r.title,
          meta: (r.count !== null && r.count !== undefined) ? titulos(r.count) : '',
          plot: r.kind === 'cat' ? 'Todos os títulos desta categoria, organizados para navegar pelo controle.' : '', bg: null});
        return;
      }
      // O fallback de capa é exclusivo de Continuar assistindo/Favoritos.
      // Incluir isso na chave evita reaproveitar o pôster ao focar o mesmo
      // título numa fileira comum (recentes/categoria), e vice-versa.
      var posterFallback = r.kind === 'continue' || r.kind === 'fav';
      var key = (posterFallback ? 'special' : 'normal') + '|' + it.type + '|' + it.id;
      if (this.heroKey === key) return;
      if (it.type === 'live') {
        this.heroKey = key;
        this.setHero({kicker: r.title, title: it.name, meta: it.num ? 'Canal ' + it.num : '', plot: '',
          bg: null, poster: false});
        return;
      }
      this.heroKey = key;
      var meta = [];
      if (it.year) meta.push(it.year);
      if (it.genre) meta.push(it.genre);
      if (ratingText(it.rating)) meta.push(ratingText(it.rating));
      // Sem flash: mantém a imagem anterior (ou o gradiente neutro) até o
      // detalhe chegar em loadHeroInfo e a nova capa carregar/decodificar.
      // Fora das fileiras especiais, um pôster anterior não pode vazar.
      var keepBg = $('hero-bg')._url || null, keepPoster = !!$('hero-bg')._poster;
      if (!posterFallback && keepPoster) { keepBg = null; keepPoster = false; }
      this.setHero({kicker: r.title, title: it.name, meta: meta.join('   ·   '), plot: '',
        bg: keepBg, poster: keepPoster});
      var self = this;
      // Detalhes (sinopse, banner) só depois que o foco "para" no item.
      this.heroInfoTimer = setTimeout(function () { self.loadHeroInfo(it, key, r.title, posterFallback); }, 550);
    },
    loadHeroInfo: function (it, key, kicker, posterFallback) {
      var self = this;
      if (this.heroCancel) this.heroCancel.cancel();
      this.heroCancel = new Cancel();
      Catalog.info(it.type, it.id, this.heroCancel).then(function (d) {
        if (self.heroKey !== key) return;
        var inf = it.type === 'movie' ? parseMovie(d, it) : parseSeries(d, it);
        var meta = detailMeta(inf, it.type);
        // Backdrop largo é o preferido em todas as fileiras. Sem ele, a
        // capa vertical só entra em Continuar assistindo/Favoritos; nas
        // demais fileiras o hero fica sem imagem, como antes.
        var poster = posterFallback ? (inf.poster || it.img || '') : '';
        self.setHero({kicker: kicker, title: inf.title, meta: meta.join('   ·   '), plot: inf.plot,
          bg: inf.backdrop || poster || null, poster: !inf.backdrop && !!poster});
      }, function (err) {
        if (err.code === 'aborted' || self.heroKey !== key) return;
        Log.warn('Destaque: falha ao buscar detalhes', err);
        if (posterFallback && it.img) self.setHero({kicker: kicker, title: it.name, meta: '', plot: '', bg: it.img, poster: true});
      });
    },

    // ---------------------------------------------------------------- visão grade
    openBrowse: function (catId, focusSearch) {
      this.browseFromRows = this.section === 'movie' || this.section === 'series';
      clearTimeout(this.heroInfoTimer);
      this.setView('browse');
      this.loadCats(true, catId, focusSearch);
    },
    closeBrowse: function () {
      this.abort();
      this.clearSearch();
      this.browseFromRows = false;
      this.setView('rows');
      if (!this.rows.length) { this.buildRows(true); return; }
      this.refreshSpecials();
      this.repaintRows();
      this.renderRows();
      this.focusRowCard() || this.focusNav();
    },
    openSearch: function () {
      // Busca global: filmes, séries e canais de uma vez.
      if (this.globalSearch && this.view === 'browse') { Focus.set($('search-input')); return; }
      this.prevSection = this.TITLES[this.section] ? this.section : 'movie';
      this.globalSearch = true;
      this.browseFromRows = false;
      this.abort(); this.abortRows();
      this.el.classList.remove('top-categories');
      $('cat-list').classList.remove('d-seasons');
      this.setView('browse');
      this.cats = [{id: '__global', name: 'Busca global', pseudo: true}];
      this.catIdx = 0;
      this.renderCats();
      $('search-input').setAttribute('placeholder', 'Buscar em tudo');
      $('browse-section-title').textContent = 'Buscar';
      $('grid-title').textContent = 'Busca global';
      $('grid-count').textContent = '';
      if ($('grid-epg')) $('grid-epg').textContent = '';
      this.grid.setItems([], 'poster');
      this.showState('empty', 'Digite para buscar em filmes, séries e canais.');
      Focus.set($('search-input'));
    },
    closeGlobalSearch: function () {
      this.globalSearch = false;
      this.clearSearch();
      this.setSection(this.prevSection || 'movie', true);
    },
    onGridFocus: function (item) {
      var self = this, box = $('grid-epg');
      if (!box) return;
      clearTimeout(this.epgTimer);
      if (!item || item.type !== 'live') { box.textContent = ''; return; }
      box.textContent = '';
      this.epgTimer = setTimeout(function () {
        Catalog.epg(item.id).then(function (list) {
          if (!self.grid.items[self.grid.focus] || self.grid.items[self.grid.focus].id !== item.id) return;
          box.textContent = epgLine(list);
        }, function () { /* painel sem EPG: silêncio */ });
      }, 450);
    },
    loadCats: function (focusAfter, preferCat, focusSearch) {
      var self = this, sec = this.section, seq = ++this.loadSeq;
      this.abort();
      $('cat-list').innerHTML = '';
      this.cats = [];
      this.grid.setItems([], this.modeFor(preferCat || ''));
      $('grid-title').textContent = this.TITLES[sec];
      $('grid-count').textContent = '';
      this.showState('loading', 'Carregando categorias…');
      if (focusSearch) Focus.set($('search-input'));
      var p;
      if (sec === 'fav') {
        p = Promise.resolve([{id: '__fav_all', name: 'Todos', pseudo: true}, {id: '__fav_movie', name: 'Filmes', pseudo: true},
          {id: '__fav_series', name: 'Séries', pseudo: true}, {id: '__fav_live', name: 'Canais', pseudo: true}]);
      } else {
        p = Catalog.categories(sec).then(function (cats) {
          var pre = sec === 'live' ? [{id: '__all', name: 'Todos os canais', pseudo: true}]
            : [{id: '__continue', name: 'Continuar assistindo', pseudo: true}, {id: '__all', name: 'Todos', pseudo: true}];
          return pre.concat(cats);
        });
      }
      p.then(function (cats) {
        if (seq !== self.loadSeq) return;
        self.cats = cats;
        self.renderCats();
        var want = preferCat || self.lastCats[sec], idx = findIndex(cats, function (c) { return c.id === want; });
        if (idx < 0) idx = (sec !== 'live' && sec !== 'fav' && !Store.continueItems(sec).length) ? 1 : 0;
        self.catIdx = idx;
        if (preferCat) self.pendingGridFocus = true;
        else if (focusAfter && !focusSearch) { var z = self.zoneOf(Focus.cur); if (!z || z === 'nav' || z === 'state' || z === 'rows') self.focusCats(); }
        self.selectCat(idx);
      }, function (err) {
        if (seq !== self.loadSeq) return;
        Log.warn('Falha ao carregar categorias', err);
        self.showState('error', errMsg(err), function () { self.loadCats(true, preferCat); });
        if (focusAfter) Focus.set($('grid-retry'));
      });
    },
    renderCats: function () {
      var self = this, list = $('cat-list'), sec = this.section;
      list.innerHTML = '';
      list.scrollTop = 0; list.scrollLeft = 0;
      for (var i = 0; i < this.cats.length; i++) {
        (function (c, i) {
          var e = el('div', 'cat-item focusable' + (c.pseudo ? ' pseudo' : ''));
          e.appendChild(el('span', 'cat-name', c.name));
          var n = c.pseudo ? null : Catalog.getCount(sec, c.id);
          e.appendChild(el('span', 'cat-count', n !== null ? fmtCount(n) : ''));
          e.setAttribute('data-fid', 'cat' + i);
          e._ci = i;
          // Troca de categoria ao parar o foco (debounce evita requisições ao rolar a lista).
          e._onFocus = function () {
            clearTimeout(self.catTimer);
            if (!self.topCategories() && (i !== self.catIdx || self.searchQ)) {
              self.catTimer = setTimeout(function () { self.clearSearch(); self.selectCat(i); }, 450);
            }
          };
          e._action = function () {
            clearTimeout(self.catTimer);
            if (i !== self.catIdx || self.searchQ) { self.clearSearch(); self.pendingGridFocus = true; self.selectCat(i); }
            else if (!self.focusGrid()) self.pendingGridFocus = true;
          };
          list.appendChild(e);
        })(this.cats[i], i);
      }
    },
    updateCatCount: function (i) {
      var c = this.cats[i], e = this.catEl(i);
      if (!c || !e || c.pseudo) return;
      var n = Catalog.getCount(this.section, c.id);
      e.lastChild.textContent = n !== null ? fmtCount(n) : '';
    },
    selectCat: function (i) {
      this.catIdx = i;
      var els = $('cat-list').children;
      for (var j = 0; j < els.length; j++) els[j].classList.toggle('selected', j === i);
      var c = this.cats[i];
      if (!c) return;
      var e = this.catEl(i);
      if (e && Focus.cur !== e) ensureVisible(e);
      this.lastCats[this.section] = c.id;
      LS.set('last_cats', this.lastCats);
      $('search-input').setAttribute('placeholder', 'Buscar em ' + c.name);
      this.loadItems(false);
    },
    loadItems: function (keepFocus) {
      var self = this, sec = this.section, c = this.cats[this.catIdx], idx = this.catIdx;
      if (!c || c.id === '__global') return;
      var seq = ++this.loadSeq;
      if (this.cancel) this.cancel.cancel();
      this.cancel = new Cancel();
      if (!keepFocus) {
        var wasGrid = this.zoneOf(Focus.cur) === 'grid';
        this.grid.setItems([], this.modeFor(c.id));
        if (wasGrid) this.focusCats();
        this.showState('loading', c.id === '__all' ? 'Carregando catálogo completo… (pode levar alguns segundos na primeira vez)' : 'Carregando…');
      }
      var p;
      if (c.id === '__continue') p = Promise.resolve(Store.continueItems(sec));
      else if (c.id.indexOf('__fav_') === 0) p = Promise.resolve(Store.favItems(c.id.slice(6)));
      else p = Catalog.items(sec, c.id, this.cancel);
      p.then(function (items) {
        if (seq !== self.loadSeq) return;
        self.updateCatCount(idx);
        self.setGrid(items, c.name, keepFocus, c.id);
      }, function (err) {
        if (seq !== self.loadSeq || err.code === 'aborted') return;
        Log.warn('Falha ao carregar itens', err);
        self.showState('error', errMsg(err), function () { self.loadItems(false); });
        self.fixFocus();
      });
    },
    setGrid: function (items, title, keepFocus, catId) {
      var wasGrid = this.zoneOf(Focus.cur) === 'grid';
      this.hideState();
      $('grid-selected').textContent = '';
      $('grid-hint').textContent = catId === '__continue' ? 'Vermelho: favoritos · Amarelo: remover' : 'Vermelho: favoritos';
      $('grid-title').textContent = title;
      $('grid-count').textContent = items.length ? titulos(items.length) : '';
      this.grid.setItems(items, this.modeFor(catId || ''), keepFocus);
      if (!items.length) {
        var msg = 'Nenhum conteúdo nesta categoria.';
        if (catId === '__continue') msg = 'Nada em andamento. O que você começar a assistir aparece aqui.';
        else if (catId && catId.indexOf('__fav_') === 0) msg = 'Nenhum favorito ainda. Use "Favoritar" nos detalhes ou o botão vermelho do controle sobre um item.';
        else if (this.searchQ) msg = 'Nenhum resultado para "' + $('search-input').value + '".';
        this.showState('empty', msg);
      }
      if (items.length && (wasGrid || this.pendingGridFocus)) { this.pendingGridFocus = false; this.grid.setFocus(keepFocus ? this.grid.focus : 0); }
      else if (!items.length) this.pendingGridFocus = false;
      this.fixFocus();
    },
    showState: function (kind, msg, retry) {
      var s = $('grid-state');
      s.classList.remove('hidden');
      s.classList.toggle('no-spin', kind !== 'loading');
      $('grid-state-msg').textContent = msg || '';
      this.retryFn = retry || null;
      $('grid-retry').classList.toggle('hidden', !retry);
    },
    hideState: function () { $('grid-state').classList.add('hidden'); this.retryFn = null; },

    // ---- Busca ----
    updateSearchClear: function () { $('search-clear').classList.toggle('hidden', !$('search-input').value); },
    clearSearch: function () {
      $('search-input').value = '';
      this.updateSearchClear();
      this.searchQ = '';
      this.searchLoading = false;
      this.pendingGridFocus = false;
      this.searchSeq++;
      clearTimeout(this.searchTimer);
    },
    onSearchInput: function () {
      var self = this, v = $('search-input').value;
      this.updateSearchClear();
      this.pendingGridFocus = false;
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(function () { self.runSearch(v); }, CONFIG.SEARCH_DEBOUNCE_MS);
    },
    focusSearchResults: function () {
      clearTimeout(this.catTimer);
      clearTimeout(this.searchTimer);
      var q = $('search-input').value, nq = normalize(q);
      if (!nq) { this.focusCats(); return; }
      // Baixo vai direto aos resultados, sem confirmar uma categoria/limpar a busca.
      // Se o catálogo ainda estiver carregando, setGrid conclui o foco ao chegar.
      this.pendingGridFocus = true;
      if (nq !== this.searchQ) { this.runSearch(q); return; }
      if (this.searchLoading) return;
      this.pendingGridFocus = false;
      this.focusGrid();
    },
    runSearch: function (q) {
      var self = this, nq = normalize(q), sec = this.section;
      if (nq === this.searchQ && (this.searchLoading || this.grid.items.length)) return;
      var seq = ++this.searchSeq;
      this.searchQ = nq;
      this.searchLoading = !!nq;
      if (!nq) {
        if (this.globalSearch) { this.grid.setItems([], 'poster'); this.showState('empty', 'Digite para buscar em filmes, séries e canais.'); }
        else this.loadItems(false);
        return;
      }
      if (this.globalSearch) {
        this.grid.setItems([], 'poster');
        if (this.cancel) this.cancel.cancel();
        this.loadSeq++;
        if (!Catalog.allMem.movie && !Catalog.allMem.series && !Catalog.allMem.live) {
          this.showState('loading', 'Preparando a busca global (carrega os catálogos uma única vez)…');
        }
        var types = ['movie', 'series', 'live'], acc = [];
        var gsrc = types.reduce(function (chain, t) {
          return chain.then(function () {
            return Catalog.all(t).then(function (all) {
              acc = acc.concat(searchList(all, nq).slice(0, 200));
            }, function () { /* um tipo falhou: segue com os outros */ });
          });
        }, Promise.resolve()).then(function () { return acc; });
        gsrc.then(function (results) {
          if (seq !== self.searchSeq || !self.globalSearch) return;
          self.searchLoading = false;
          self.setGrid(results, 'Busca: "' + q + '"', false, '__search');
        }, function (err) {
          if (seq !== self.searchSeq) return;
          self.searchLoading = false;
          self.pendingGridFocus = false;
          self.showState('error', errMsg(err), function () { self.runSearch(q); });
        });
        return;
      }
      this.grid.setItems([], this.modeFor('__search'));
      if (this.cancel) this.cancel.cancel();
      this.loadSeq++;
      var src;
      if (sec === 'fav') src = Promise.resolve(Store.favItems('all'));
      else if (this.topCategories()) {
        var category = this.cats[this.catIdx];
        if (!category) { this.searchLoading = false; this.pendingGridFocus = false; return; }
        if (category.id === '__continue') src = Promise.resolve(Store.continueItems(sec));
        else { this.showState('loading', 'Buscando nesta categoria…'); src = Catalog.items(sec, category.id); }
      } else {
        if (!Catalog.allMem[sec]) this.showState('loading', 'Preparando a busca (carrega o catálogo uma única vez)…');
        src = Catalog.all(sec);
      }
      src.then(function (all) {
        if (seq !== self.searchSeq || sec !== self.section) return;   // busca obsoleta: descarta
        self.searchLoading = false;
        self.setGrid(searchList(all, nq), 'Busca: "' + q + '" · ' + (self.topCategories() && self.cats[self.catIdx] ? self.cats[self.catIdx].name : self.TITLES[sec]), false, '__search');
      }, function (err) {
        if (seq !== self.searchSeq) return;
        self.searchLoading = false;
        self.pendingGridFocus = false;
        self.showState('error', errMsg(err), function () { self.runSearch(q); });
      });
    },

    openItem: function (item) {
      if (!item) return;
      if (item.type === 'live') {
        var list = [], idx = 0, its = this.view === 'rows'
          ? ((this.rows[this.rowIdx] && this.rows[this.rowIdx].items) || []) : this.grid.items;
        for (var i = 0; i < its.length; i++) { if (its[i].type === 'live') { if (its[i] === item) idx = list.length; list.push(its[i]); } }
        if (!list.length) list = [item];
        Screens.show('player', {type: 'live', id: item.id, title: item.name, subtitle: item.num ? 'Canal ' + item.num : '',
          poster: item.img, channels: list, chIndex: idx, liveItem: item});
      } else {
        Screens.show('detail', {item: item});
      }
    },
    onDataChanged: function (favOnly) {
      if (Screens.top() !== this) return;
      if (this.view === 'rows') { this.refreshSpecials(); this.repaintRows(); return; }
      var c = this.cats[this.catIdx];
      if (c && !this.searchQ && (c.id === '__continue' || (c.id.indexOf('__fav_') === 0))) { if (!favOnly || c.id.indexOf('__fav_') === 0) this.loadItems(true); }
      else this.grid.refresh();
    },
    confirmRemoveContinue: function (item) {
      var self = this;
      Modal.show({title: 'Remover de Continuar assistindo?', text: item.name + '\nO progresso e a posição salva serão apagados desta TV e da nuvem Premium. Assistir de novo começa do início.',
        buttons: [{label:'Manter na lista'}, {label:'Remover', action:function () {
          var n = Store.removeContinue(item.type, item.id);
          Toast.show(n ? 'Removido de Continuar assistindo' : 'Nada para remover');
          if (Screens.top() === self) self.onDataChanged();
          if (Screens.top() === Detail) Detail.renderActions();
        }}]});
    },
    toggleFavFocused: function (z) {
      var it = null;
      if (z === 'grid') it = this.grid.items[this.grid.focus];
      else if (z === 'rows') { var r = this.rows[this.rowIdx]; if (r && r.state === 'ready') it = r.items[r.focus]; }
      if (!it) return;
      var on = Store.toggleFav(it);
      Toast.show(on ? 'Adicionado aos favoritos' : 'Removido dos favoritos');
    },
    // Voltar dentro da visão grade: retorna às fileiras quando veio delas.
    browseBack: function () {
      if (this.globalSearch) { this.closeGlobalSearch(); return true; }
      if (this.browseFromRows) { this.closeBrowse(); return true; }
      this.focusNav();
      return true;
    },
    onKey: function (code) {
      var z = this.zoneOf(Focus.cur);
      if ((code === KEY.PAGE_DOWN || code === KEY.PAGE_UP) && z === 'grid') {
        this.grid.page(code === KEY.PAGE_DOWN ? 1 : -1);
        return true;
      }
      if ((code === KEY.PAGE_DOWN || code === KEY.PAGE_UP) && z === 'cats') {
        var ni = clamp((Focus.cur._ci || 0) + (code === KEY.PAGE_DOWN ? 10 : -10), 0, this.cats.length - 1);
        if (this.catEl(ni)) Focus.set(this.catEl(ni));
        return true;
      }
      if (code >= 48 && code <= 57 && z === 'grid' && this.section === 'live' && !this.globalSearch) {
        var selfNum = this;
        this.numBuf += String(code - 48);
        Toast.show('Canal ' + this.numBuf + '…', 1200);
        clearTimeout(this.numTimer);
        this.numTimer = setTimeout(function () {
          var want = selfNum.numBuf; selfNum.numBuf = '';
          var idx = findIndex(selfNum.grid.items, function (it) { return str(it.num) === want; });
          if (idx >= 0) selfNum.grid.setFocus(idx);
          else Toast.show('Canal ' + want + ' não encontrado nesta lista', 2000);
        }, 900);
        return true;
      }
      if (code === KEY.YELLOW && z === 'grid') {
        var removeItem = this.grid.items[this.grid.focus];
        if (removeItem && (removeItem.type === 'movie' || removeItem.type === 'series') && this.cats[this.catIdx] && this.cats[this.catIdx].id === '__continue') this.confirmRemoveContinue(removeItem);
        return true;
      }
      if (code === KEY.RED && (z === 'grid' || z === 'rows')) { this.toggleFavFocused(z); return true; }
      if (!z) { if (DIRS[code] || code === KEY.ENTER) { this.focusMain() || this.focusNav(); return true; } }
      var i, r;
      switch (z) {
        case 'nav':
          if (code === KEY.RIGHT) { this.focusMain(); return true; }
          if (code === KEY.LEFT) return true;
          if (code === KEY.UP || code === KEY.DOWN) { Focus.move(DIRS[code], $('sidebar')); return true; }
          if (isBack(code)) { askExit(); return true; }
          return false;
        case 'shortcuts':
          if (code === KEY.LEFT || code === KEY.RIGHT) { Focus.move(DIRS[code], $('home-shortcuts')); return true; }
          if (code === KEY.DOWN || isBack(code)) { this.focusRowCard(); return true; }
          if (code === KEY.UP) return true;
          return false;
        case 'rows':
          r = this.rows[this.rowIdx];
          var n = r && r.el ? r.el._cards.length : 0;
          if (code === KEY.LEFT) { if (r && r.focus > 0) { r.focus--; this.focusRowCard(); } else this.focusNav(); return true; }
          if (code === KEY.RIGHT) { if (r && r.focus < n - 1) { r.focus++; this.focusRowCard(); } return true; }
          if (code === KEY.PAGE_DOWN && r && n) { r.focus = n - 1; this.focusRowCard(); return true; }
          if (code === KEY.PAGE_UP && r && n) { r.focus = 0; this.focusRowCard(); return true; }
          if (code === KEY.UP) {
            if (this.rowIdx === 0 && this.section === 'home') { var chip = $('home-shortcuts').querySelector('.home-chip'); if (chip) Focus.set(chip); return true; }
            this.moveRow(-1); return true;
          }
          if (code === KEY.DOWN) { this.moveRow(1); return true; }
          if (isBack(code)) {
            if (this.rowIdx > 0) { this.rowIdx = 0; this.renderRows(); this.focusRowCard(); }
            else this.focusNav();
            return true;
          }
          return false;
        case 'search':
          if (code === KEY.DOWN) { this.focusSearchResults(); return true; }
          if (code === KEY.RIGHT) { if (Focus.cur === $('search-input') && $('search-input').value) Focus.set($('search-clear')); else this.focusSearchResults(); return true; }
          if (code === KEY.LEFT) { if (Focus.cur === $('search-clear')) Focus.set($('search-input')); else { this.pendingGridFocus = false; this.focusNav(); } return true; }
          if (code === KEY.UP) return true;
          if (isBack(code)) {
            if ($('search-input').value) {
              this.clearSearch();
              if (this.globalSearch) { this.grid.setItems([], 'poster'); this.showState('empty', 'Digite para buscar em filmes, séries e canais.'); }
              else this.loadItems(false);
              return true;
            }
            return this.browseBack();
          }
          return false;
        case 'cats':
          i = Focus.cur._ci;
          if (this.topCategories()) {
            if (code === KEY.LEFT) { if (i > 0) Focus.set(this.catEl(i - 1)); else this.focusNav(); return true; }
            if (code === KEY.RIGHT) { if (i < this.cats.length - 1) Focus.set(this.catEl(i + 1)); return true; }
            if (code === KEY.UP) { Focus.set($('search-input')); return true; }
            if (code === KEY.DOWN) { Focus.cur._action(); return true; }
            if (isBack(code)) return this.browseBack();
            return false;
          }
          if (code === KEY.UP) { if (i === 0) Focus.set($('search-input')); else Focus.set(this.catEl(i - 1)); return true; }
          if (code === KEY.DOWN) { if (i < this.cats.length - 1) Focus.set(this.catEl(i + 1)); return true; }
          if (code === KEY.RIGHT) { if (!this.focusGrid()) this.pendingGridFocus = true; return true; }
          if (code === KEY.LEFT) { this.focusNav(); return true; }
          if (isBack(code)) return this.browseBack();
          return false;
        case 'grid':
          if (this.grid.onKey(code)) return true;
          if (this.searchQ && (code === KEY.UP || isBack(code))) { Focus.set($('search-input')); return true; }
          if (code === KEY.LEFT || isBack(code)) { if (this.topCategories() && code === KEY.LEFT) this.focusNav(); else this.focusCats(); return true; }
          if (code === KEY.UP) { if (this.topCategories()) this.focusCats(); else Focus.set($('search-input')); return true; }
          return true;
        case 'state':
          if (this.view === 'rows') {
            if (code === KEY.LEFT || isBack(code)) { this.focusNav(); return true; }
            if (DIRS[code]) return true;
            return false;
          }
          if (code === KEY.LEFT) { this.focusCats() || this.focusNav(); return true; }
          if (isBack(code)) { if (this.browseFromRows) return this.browseBack(); this.focusCats() || this.focusNav(); return true; }
          if (code === KEY.UP) { Focus.set($('search-input')); return true; }
          if (code === KEY.RIGHT || code === KEY.DOWN) return true;
          return false;
      }
      return false;
    }
  };

  // =========================================================================
  // DETALHES — filme ou série
  // =========================================================================
  function parseMovie(d, it) {
    var i = (d && d.info) || {}, m = (d && d.movie_data) || {};
    var secs = num(i.duration_secs);
    return {
      title: cleanText(i.name || i.title || m.name) || it.name, plot: cleanText(i.plot || i.description),
      cast: peopleText(i.cast || i.actors), director: peopleText(i.director, 3), genre: cleanText(i.genre) || it.genre || '',
      year: str(i.releasedate || i.release_date || i.year).slice(0, 4) || it.year || '',
      duration: fmtDurationText(i.duration, secs), durationSecs: secs,
      rating: num(i.rating) || (num(i.rating_5based) ? num(i.rating_5based) * 2 : 0) || it.rating || 0,
      age: ageRatingText(i.age || i.mpaa_rating || i.rating_mpaa || i.classification),
      country: cleanText(i.country),
      poster: str(i.movie_image || i.cover_big) || it.img, backdrop: firstOf(i.backdrop_path),
      ext: str(m.container_extension) || it.ext || 'mp4'
    };
  }
  // Linha de metadados dos detalhes/hero: só entra o que o serviço mandou.
  function detailMeta(inf, type) {
    var meta = [];
    if (inf.year) meta.push(inf.year);
    if (inf.age) meta.push(inf.age);
    if (inf.genre) meta.push(inf.genre);
    if (type === 'movie' && inf.duration) meta.push(inf.duration);
    if (type === 'series' && inf.seasons && inf.seasons.length) {
      meta.push(inf.seasons.length + (inf.seasons.length > 1 ? ' temporadas' : ' temporada'));
      if (inf.episodeRunTime) meta.push('~' + inf.episodeRunTime + ' por episódio');
    }
    if (inf.country) meta.push(inf.country);
    var r = ratingText(inf.rating);
    if (r) meta.push(r);
    return meta;
  }
  function parseSeries(d, it) {
    var i = (d && d.info) || {}, eps = (d && d.episodes) || {}, bySeason = {}, seasons = [], flat = [];
    function addEp(e, sKey) {
      if (!e || e.id === undefined) return;
      var s = parseInt(e.season !== undefined ? e.season : sKey, 10);
      if (!isFinite(s)) s = 0;
      var inf = e.info || {};
      var ep = {id: str(e.id), num: parseInt(e.episode_num, 10) || 0, title: cleanText(e.title), season: s,
        plot: cleanText(inf.plot), dur: num(inf.duration_secs), durText: fmtDurationText(inf.duration, inf.duration_secs), ext: str(e.container_extension) || 'mp4'};
      if (!bySeason[s]) { bySeason[s] = []; seasons.push(s); }
      bySeason[s].push(ep);
    }
    var k, j;
    if (isArr(eps)) { for (k = 0; k < eps.length; k++) { if (isArr(eps[k])) { for (j = 0; j < eps[k].length; j++) addEp(eps[k][j], k + 1); } } }
    else { for (k in eps) { if (eps.hasOwnProperty(k) && isArr(eps[k])) { for (j = 0; j < eps[k].length; j++) addEp(eps[k][j], k); } } }
    seasons.sort(function (a, b) { return a - b; });
    for (k = 0; k < seasons.length; k++) {
      bySeason[seasons[k]].sort(function (a, b) { return a.num - b.num; });
      flat = flat.concat(bySeason[seasons[k]]);
    }
    return {
      title: cleanText(i.name) || it.name, plot: cleanText(i.plot || i.description),
      cast: peopleText(i.cast || i.actors), director: peopleText(i.director, 3),
      genre: cleanText(i.genre) || it.genre || '',
      year: str(i.releaseDate || i.release_date || i.year).slice(0, 4) || it.year || '',
      rating: num(i.rating) || (num(i.rating_5based) ? num(i.rating_5based) * 2 : 0) || it.rating || 0,
      age: ageRatingText(i.age || i.mpaa_rating || i.rating_mpaa || i.classification),
      country: cleanText(i.country),
      episodeRunTime: fmtDurationText(i.episode_run_time, 0),
      poster: str(i.cover) || it.img, backdrop: firstOf(i.backdrop_path),
      seasons: seasons, episodes: bySeason, flat: flat
    };
  }
  function epLabel(ep) { return 'T' + ep.season + ':E' + ep.num; }

  var Detail = {
    el: null, item: null, info: null, seq: 0, cancel: null, season: null,
    init: function () {
      var self = this;
      this.el = $('screen-detail');
      Bus.on('data-changed', function () { if (Screens.top() === self && self.info) self.refreshProgress(); });
      Bus.on('fav-changed', function () { if (Screens.top() === self && self.info) self.renderActions(); });
    },
    onShow: function (p) {
      this.item = p.item; this.info = null; this.season = null;
      this.renderLoading();
      this.load();
    },
    onResume: function () {
      var lf = this.lastFocus, fid = lf && lf.getAttribute && lf.getAttribute('data-fid');
      if (this.info) this.refreshProgress();
      var e = fid ? this.byFid(fid) : null;
      if (e && isFocusable(e)) Focus.set(e); else Focus.set(this.primaryBtn()) || Focus.first(this.el);
    },
    onClose: function () {
      this.seq++;
      if (this.cancel) this.cancel.cancel();
      $('d-content').innerHTML = '';
      this.setBackdrop('');
      this.info = null;
    },
    byFid: function (fid) { return this.el.querySelector('[data-fid="' + fid + '"]'); },
    primaryBtn: function () { return this.byFid('d-play') || this.byFid('d-retry'); },
    setBackdrop: function (url) {
      $('d-backdrop').style.backgroundImage = url ? 'url("' + String(url).replace(/"/g, '%22') + '")' : 'none';
    },
    renderLoading: function () {
      var c = $('d-content'), it = this.item;
      c.innerHTML = ''; c.scrollTop = 0;
      this.setBackdrop('');
      var wrap = el('div', 'd-wrap'), pw = el('div', 'd-poster'), info = el('div', 'd-info');
      if (it.img) { var img = document.createElement('img'); img.onerror = function () { this.style.display = 'none'; }; img.src = it.img; pw.appendChild(img); }
      info.appendChild(el('h1', 'd-title', it.name));
      var sp = el('div', 'spinner d-loading');
      info.appendChild(sp);
      wrap.appendChild(pw); wrap.appendChild(info);
      c.appendChild(wrap);
    },
    renderError: function (msg) {
      var self = this, info = $('d-content').querySelector('.d-info');
      if (!info) return;
      var sp = info.querySelector('.d-loading'); if (sp) info.removeChild(sp);
      info.appendChild(el('p', 'd-error', msg));
      var a = el('div', 'd-actions');
      var r = el('div', 'btn btn-primary focusable', 'Tentar novamente'); r.setAttribute('data-fid', 'd-retry');
      r._action = function () { self.renderLoading(); self.load(); };
      var b = el('div', 'btn focusable', 'Voltar'); b.setAttribute('data-fid', 'd-back');
      b._action = function () { Screens.back(); };
      a.appendChild(r); a.appendChild(b); info.appendChild(a);
      Focus.set(r);
    },
    load: function () {
      var self = this, it = this.item, seq = ++this.seq;
      if (this.cancel) this.cancel.cancel();
      this.cancel = new Cancel();
      Catalog.info(it.type, it.id, this.cancel).then(function (d) {
        if (seq !== self.seq) return;
        self.info = it.type === 'movie' ? parseMovie(d, it) : parseSeries(d, it);
        if (it.type === 'series') Store.noteSeriesEpisodes(it.id, self.info.flat, true);
        self.render();
        // Busca o progresso mais recente desta TV e de outras (não bloqueia a tela).
        Sync.pullOne(it).then(function (changed) { if (changed && seq === self.seq) self.refreshProgress(); });
      }, function (err) {
        if (seq !== self.seq || err.code === 'aborted') return;
        Log.warn('Falha ao carregar detalhes', err);
        self.renderError(errMsg(err));
      });
    },
    render: function () {
      var i = this.info, it = this.item, c = $('d-content');
      c.innerHTML = ''; c.scrollTop = 0;
      this.setBackdrop(i.backdrop || null);
      var wrap = el('div', 'd-wrap'), pw = el('div', 'd-poster'), info = el('div', 'd-info');
      if (i.poster) { var img = document.createElement('img'); img.onerror = function () { this.style.display = 'none'; }; img.src = i.poster; pw.appendChild(img); }
      info.appendChild(el('h1', 'd-title', i.title));
      var meta = detailMeta(i, it.type);
      if (meta.length) info.appendChild(el('div', 'd-meta', meta.join('   ·   ')));
      var acts = el('div', 'd-actions'); acts.id = 'd-actions';
      info.appendChild(acts);
      if (i.plot) info.appendChild(el('p', 'd-plot', i.plot));
      if (i.cast) { var l1 = el('p', 'd-line'); l1.appendChild(el('b', '', 'Elenco: ')); l1.appendChild(document.createTextNode(i.cast)); info.appendChild(l1); }
      if (i.director) { var l2 = el('p', 'd-line'); l2.appendChild(el('b', '', 'Direção: ')); l2.appendChild(document.createTextNode(i.director)); info.appendChild(l2); }
      wrap.appendChild(pw); wrap.appendChild(info);
      c.appendChild(wrap);
      if (it.type === 'series') {
        var tabs = el('div', 'd-seasons'); tabs.id = 'd-seasons';
        var hint = el('p', 'd-ep-hint', 'OK assistir  ·  → marcar como assistido');
        var eps = el('div', 'd-episodes'); eps.id = 'd-episodes';
        c.appendChild(tabs); c.appendChild(hint); c.appendChild(eps);
        var t = this.seriesTarget();
        this.season = t ? t.ep.season : i.seasons[0];
        this.renderSeasons();
        this.renderEpisodes();
        if (!i.flat.length) eps.appendChild(el('p', 'd-empty', 'O provedor não retornou episódios para esta série.'));
      }
      this.renderActions();
      Focus.set(this.primaryBtn() || this.byFid('d-fav'));
    },
    favItem: function () {
      var i = this.info, it = this.item;
      return {type: it.type, id: it.id, name: i.title || it.name, img: it.img || i.poster, ext: i.ext || it.ext};
    },
    renderActions: function () {
      var self = this, i = this.info, it = this.item, a = $('d-actions');
      if (!a || !i) return;
      var curFid = (Focus.cur && a.contains(Focus.cur)) ? Focus.cur.getAttribute('data-fid') : null;
      a.innerHTML = '';
      function btn(fid, label, cls, action) {
        var b = el('div', 'btn focusable' + (cls ? ' ' + cls : ''), label);
        // Glifos que a fonte da TV não tem viram SVG inline (mesmo padrão
        // do ▶): ↺ aparecia como quadrado com X no botão "Do início".
        var glyph = null;
        if (label.indexOf('▶') === 0) glyph = ICON_PLAY;
        else if (label.indexOf('↺') === 0) glyph = ICON_RESTART;
        if (glyph) {
          b.textContent = ''; var icon = el('span','btn-icon'); icon.innerHTML = glyph;
          b.appendChild(icon); b.appendChild(document.createTextNode(label.replace(/^[▶↺]\s*/, '')));
        }
        b.setAttribute('data-fid', fid); b._action = action; a.appendChild(b); return b;
      }
      if (it.type === 'movie') {
        var r = Store.getProgress('movie', it.id);
        var resumable = r && !r.completed && r.position_seconds >= CONFIG.MIN_RESUME_SECONDS;
        if (resumable) {
          btn('d-play', '▶  Continuar de ' + fmtTime(r.position_seconds), 'btn-primary', function () { self.playMovie(r.position_seconds); });
          btn('d-restart', '↺  Do início', '', function () { self.playMovie(0); });
        } else {
          btn('d-play', r && r.completed ? '▶  Assistir novamente' : '▶  Assistir', 'btn-primary', function () { self.playMovie(0); });
        }
      } else {
        var t = this.seriesTarget();
        if (t) {
          btn('d-play', '▶  ' + t.label, 'btn-primary', function () { self.playEpisode(t.ep, t.startAt); });
          if (t.startAt > 0) btn('d-restart', '↺  Episódio do início', '', function () { self.playEpisode(t.ep, 0); });
        }
      }
      var fav = Store.isFav(it.type, it.id), pend = Sync.active() && Sync.isPending('favorite', Store.key(it.type, it.id));
      btn('d-fav', (fav ? 'Nos favoritos' : 'Favoritar') + (pend ? '  · sincronizando' : ''), fav ? 'is-fav' : '', function () {
        var on = Store.toggleFav(self.favItem());
        Toast.show(on ? 'Adicionado aos favoritos' : 'Removido dos favoritos');
        self.renderActions();
      });
      var hasProgress = it.type === 'movie' ? !!Store.getProgress('movie',it.id) : Store.seriesRecs(it.id).length > 0;
      var isListed = findIndex(Store.continueItems(it.type), function (item) { return String(item.id) === String(it.id); }) >= 0;
      if (hasProgress && (isListed || Store.isContinueHidden(it.type,it.id))) {
        if (Store.isContinueHidden(it.type,it.id)) btn('d-continue-list','Mostrar em Continuar assistindo','',function () { Store.setContinueHidden(it.type,it.id,false); self.renderActions(); });
        else btn('d-continue-list','Remover de Continuar assistindo','',function () { Home.confirmRemoveContinue(self.favItem()); });
      }
      if (curFid) { var e = this.byFid(curFid) || this.byFid('d-play'); if (e) Focus.set(e, {noScroll: true}); }
    },
    // Decide o episódio do botão principal de uma série.
    seriesTarget: function () {
      var i = this.info, flat = i.flat;
      if (!flat.length) return null;
      var recs = Store.seriesRecs(this.item.id), latest = null;
      for (var k = 0; k < recs.length; k++) { if (!latest || toMs(recs[k].client_updated_at) > toMs(latest.client_updated_at)) latest = recs[k]; }
      if (latest) {
        var idx = findIndex(flat, function (e) { return e.id === String(latest.content_id); });
        if (idx >= 0) {
          var ep = flat[idx];
          if (!latest.completed) {
            if (latest.position_seconds >= CONFIG.MIN_RESUME_SECONDS) return {ep: ep, startAt: latest.position_seconds, label: 'Continuar ' + epLabel(ep) + ' (' + fmtTime(latest.position_seconds) + ')'};
            return {ep: ep, startAt: 0, label: 'Assistir ' + epLabel(ep)};
          }
          var nx = flat[idx + 1];
          if (nx) return {ep: nx, startAt: 0, label: 'Próximo: ' + epLabel(nx)};
          return {ep: flat[0], startAt: 0, label: 'Assistir novamente ' + epLabel(flat[0])};
        }
      }
      return {ep: flat[0], startAt: 0, label: 'Assistir ' + epLabel(flat[0])};
    },
    renderSeasons: function () {
      var self = this, tabs = $('d-seasons');
      if (!tabs) return;
      tabs.innerHTML = '';
      var ss = this.info.seasons;
      for (var k = 0; k < ss.length; k++) {
        (function (s) {
          var t = el('div', 'tab focusable' + (s === self.season ? ' selected' : ''), s === 0 ? 'Especiais' : 'Temporada ' + s);
          t.setAttribute('data-fid', 'season-' + s);
          t._season = s;
          t._onFocus = function () {
            if (self.season !== s) { self.season = s; self.markSeason(); self.renderEpisodes(); }
          };
          t._action = function () { var f = $('d-episodes').querySelector('.ep'); if (f) Focus.set(f); };
          tabs.appendChild(t);
        })(ss[k]);
      }
    },
    markSeason: function () {
      var tabs = $('d-seasons').children;
      for (var k = 0; k < tabs.length; k++) tabs[k].classList.toggle('selected', tabs[k]._season === this.season);
    },
    renderEpisodes: function () {
      var self = this, box = $('d-episodes');
      if (!box) return;
      box.innerHTML = '';
      var list = this.info.episodes[this.season] || [];
      for (var k = 0; k < list.length; k++) {
        (function (ep) {
          var r = Store.getProgress('episode', ep.id);
          var e = el('div', 'ep focusable' + (r && r.completed ? ' watched' : ''));
          e.setAttribute('data-fid', 'ep-' + ep.id);
          e.appendChild(el('div', 'ep-num', r && r.completed ? '✓' : String(ep.num)));
          var body = el('div', 'ep-body');
          body.appendChild(el('div', 'ep-title', ep.title || ('Episódio ' + ep.num)));
          var meta = [epLabel(ep)];
          if (ep.durText) meta.push(ep.durText); else if (ep.dur) meta.push(Math.round(ep.dur / 60) + ' min');
          if (!(r && r.completed) && r && r.position_seconds >= CONFIG.MIN_RESUME_SECONDS) meta.push('Parou em ' + fmtTime(r.position_seconds));
          var metaEl = el('div', 'ep-meta', meta.join('   ·   '));
          if (r && r.completed) metaEl.appendChild(el('span', 'ep-badge', '✓ Assistido'));
          body.appendChild(metaEl);
          if (ep.plot) body.appendChild(el('div', 'ep-plot', ep.plot));
          var dur = (r && r.duration_seconds) || ep.dur;
          if (r && !r.completed && dur && r.position_seconds >= CONFIG.MIN_RESUME_SECONDS) {
            var pr = el('div', 'ep-prog'), bar = el('i');
            bar.style.width = Math.round(clamp(r.position_seconds / dur, 0.02, 1) * 100) + '%';
            pr.appendChild(bar); body.appendChild(pr);
          }
          e.appendChild(body);
          var watched = !!(r && r.completed);
          var toggle = el('div', 'ep-watch focusable' + (watched ? ' is-watched' : ''),
            watched ? '✓ Assistido' : 'Marcar assistido');
          toggle.setAttribute('data-fid', 'ep-watch-' + ep.id);
          toggle.setAttribute('role', 'button');
          toggle.setAttribute('aria-label', (watched ? 'Desmarcar ' : 'Marcar ') + epLabel(ep) + ' como assistido');
          toggle._epId = ep.id;
          toggle._action = function () { self.toggleEpisodeWatched(ep); };
          e.appendChild(toggle);
          e.setAttribute('role', 'button');
          e.setAttribute('aria-label', epLabel(ep) + ' ' + (ep.title || ''));
          e._epId = ep.id;
          e._action = function () { self.onEpisode(ep); };
          box.appendChild(e);
        })(list[k]);
      }
      if (!list.length && this.info.flat.length) box.appendChild(el('p', 'd-empty', 'Nenhum episódio nesta temporada.'));
    },
    refreshProgress: function () {
      var curFid = Focus.cur && this.el.contains(Focus.cur) ? Focus.cur.getAttribute('data-fid') : null;
      this.renderActions();
      if (this.item.type === 'series') this.renderEpisodes();
      if (curFid) { var e = this.byFid(curFid); if (e && isFocusable(e)) Focus.set(e, {noScroll: true}); }
    },
    toggleEpisodeWatched: function (ep) {
      var r = Store.getProgress('episode', ep.id);
      var watched = !(r && r.completed);
      var idx = findIndex(this.info.flat, function (e) { return e.id === ep.id; });
      Store.setEpisodeWatched(ep, {
        id: this.item.id, title: this.info.title, poster: this.item.img || this.info.poster
      }, watched, idx >= 0 && idx < this.info.flat.length - 1);
      Toast.show(watched ? epLabel(ep) + ' marcado como assistido' : epLabel(ep) + ' desmarcado');
      this.refreshProgress();
    },
    onEpisode: function (ep) {
      var self = this, r = Store.getProgress('episode', ep.id);
      if (r && !r.completed && r.position_seconds >= CONFIG.MIN_RESUME_SECONDS) {
        Modal.show({title: epLabel(ep) + (ep.title ? ' · ' + ep.title : ''), text: 'Você parou em ' + fmtTime(r.position_seconds) + '.',
          buttons: [{label: 'Continuar', primary: true, action: function () { self.playEpisode(ep, r.position_seconds); }},
                    {label: 'Do início', action: function () { self.playEpisode(ep, 0); }}]});
      } else this.playEpisode(ep, 0);
    },
    playMovie: function (startAt) {
      var i = this.info, it = this.item, sub = [];
      if (i.year) sub.push(i.year); if (i.genre) sub.push(i.genre);
      Screens.show('player', {type: 'movie', id: it.id, ext: i.ext, title: i.title, subtitle: sub.join(' · '),
        poster: it.img || i.poster, startAt: startAt || 0, durationHint: i.durationSecs});
    },
    playEpisode: function (ep, startAt) {
      var s = this.info, it = this.item, idx = findIndex(s.flat, function (e) { return e.id === ep.id; });
      Screens.show('player', {type: 'episode', id: ep.id, ext: ep.ext, title: s.title,
        subtitle: epLabel(ep) + (ep.title ? ' · ' + ep.title : ''), poster: it.img || s.poster,
        seriesId: it.id, seriesTitle: s.title, season: ep.season, episode: ep.num,
        episodes: s.flat, epIndex: idx, startAt: startAt || 0, durationHint: ep.dur});
    },
    zone: function (e) {
      var a = $('d-actions'), s = $('d-seasons'), p = $('d-episodes');
      if (a && a.contains(e)) return 'actions';
      if (s && s.contains(e)) return 'seasons';
      if (p && p.contains(e)) return 'eps';
      return null;
    },
    onKey: function (code) {
      var cur = Focus.cur;
      if (!cur || !isFocusable(cur)) { if (DIRS[code] || code === KEY.ENTER) { Focus.set(this.primaryBtn()) || Focus.first(this.el); return true; } return false; }
      var z = this.zone(cur), tab;
      if (z === 'actions' && code === KEY.DOWN) { if (Focus.move('down', $('d-actions'))) return true; tab = $('d-seasons') && $('d-seasons').querySelector('.tab.selected'); if (tab) { Focus.set(tab); return true; } return true; }
      if (z === 'actions' && code === KEY.UP) { Focus.move('up', $('d-actions')); return true; }
      if (z === 'seasons' && code === KEY.UP) { Focus.set(this.primaryBtn() || this.byFid('d-fav')); return true; }
      if (z === 'seasons' && code === KEY.DOWN) { var f = $('d-episodes').querySelector('.ep'); if (f) Focus.set(f); return true; }
      if (z === 'eps') {
        if (code === KEY.RIGHT && cur._epId && cur.className.indexOf('ep-watch') < 0) {
          var tg = this.byFid('ep-watch-' + cur._epId); if (tg) Focus.set(tg); return true;
        }
        if (code === KEY.LEFT && cur.className.indexOf('ep-watch') >= 0) {
          var epEl = this.byFid('ep-' + cur._epId); if (epEl) Focus.set(epEl); return true;
        }
        if (code === KEY.LEFT || code === KEY.RIGHT) return true;
        if (code === KEY.UP && cur === $('d-episodes').querySelector('.ep')) { tab = $('d-seasons').querySelector('.tab.selected'); if (tab) Focus.set(tab); return true; }
      }
      return false;
    }
  };

  // =========================================================================
  // PLAYER — <video> HTML5 com máquina de estados explícita
  // idle → loading → (ready) → playing ⇄ paused / buffering / seeking
  //   → ended | error ;  recovering = recarga automática após falha
  // =========================================================================
  var ICON_PLAY = '<svg viewBox="0 0 24 24"><path d="M7 4l13 8-13 8z" fill="currentColor"/></svg>';
  // "Do início": seta circular desenhada (SVG inline). O glifo ↺ (U+21BA)
  // não existe na fonte da TV e aparecia como quadrado com X (tofu).
  var ICON_RESTART = '<svg viewBox="0 0 24 24"><path d="M12 5V1L7 6l5 5V7c3.31 0 6 2.69 6 6s-2.69 6-6 6-6-2.69-6-6H4c0 4.42 3.58 8 8 8s8-3.58 8-8-3.58-8-8-8z" fill="currentColor"/></svg>';
  var ICON_PAUSE = '<svg viewBox="0 0 24 24"><path d="M6 4h4v16H6z M14 4h4v16h-4z" fill="currentColor"/></svg>';
  var LANGS = {por: 'Português', pt: 'Português', 'pt-br': 'Português', eng: 'Inglês', en: 'Inglês', spa: 'Espanhol', es: 'Espanhol',
    jpn: 'Japonês', ja: 'Japonês', kor: 'Coreano', ko: 'Coreano', fre: 'Francês', fra: 'Francês', fr: 'Francês',
    ger: 'Alemão', deu: 'Alemão', de: 'Alemão', ita: 'Italiano', it: 'Italiano', chi: 'Chinês', zho: 'Chinês', zh: 'Chinês'};
  function trackLabel(t, i) {
    var l = str(t.label), lang = str(t.language).toLowerCase(), ln = LANGS[lang] || '';
    if (l && ln && l.toLowerCase() !== ln.toLowerCase()) return l + ' (' + ln + ')';
    return l || ln || (lang ? lang.toUpperCase() : 'Faixa ' + (i + 1));
  }
  // pt/por/pt-BR são o mesmo idioma para casar faixa com a preferência.
  var LANG_NORM = {pt: 'por', 'pt-br': 'por', en: 'eng', es: 'spa', ja: 'jpn', ko: 'kor',
    fr: 'fra', fre: 'fra', de: 'deu', ger: 'deu', it: 'ita', zh: 'zho', chi: 'zho'};
  function normLang(v) {
    var l = str(v).toLowerCase();
    return LANG_NORM[l] || l;
  }
  function matchTrack(tracks, want) {
    if (!want) return -1;
    var i;
    if (want.lang) {
      for (i = 0; i < tracks.length; i++) if (normLang(tracks[i].language) === normLang(want.lang)) return i;
    }
    if (want.label) {
      for (i = 0; i < tracks.length; i++) if (str(tracks[i].label).toLowerCase() === str(want.label).toLowerCase()) return i;
    }
    return -1;
  }

  // =========================================================================
  // SubPrefs — legendas por perfil nesta TV + faixa lembrada por título.
  // Se o stream não trouxer legenda/áudio alternativos, nada quebra: os
  // botões simplesmente não aparecem, como já era.
  // =========================================================================
  var SubPrefs = {
    LANG_CHOICES: [['por', 'Português'], ['eng', 'Inglês'], ['spa', 'Espanhol'], ['', 'Primeira disponível']],
    SIZE_CHOICES: [['pequena', 'Pequena'], ['normal', 'Normal'], ['grande', 'Grande']],
    key: function () { return 'subtitle_prefs.' + ViewerProfiles.effectiveId(); },
    get: function () {
      var p = LS.get(this.key(), null) || LS.get('subtitle_prefs', null) || {};
      return {
        enabled: p.enabled !== false,
        lang: p.lang === undefined ? 'por' : str(p.lang),
        size: ['pequena', 'normal', 'grande'].indexOf(p.size) >= 0 ? p.size : 'normal',
        bg: p.bg !== false
      };
    },
    set: function (patch) {
      var p = this.get();
      for (var k in patch) if (patch.hasOwnProperty(k)) p[k] = patch[k];
      LS.set(this.key(), p);
      return p;
    },
    langLabel: function () {
      var lang = this.get().lang;
      for (var i = 0; i < this.LANG_CHOICES.length; i++) if (this.LANG_CHOICES[i][0] === lang) return this.LANG_CHOICES[i][1];
      return LANGS[lang] || lang;
    },
    cycleLang: function () {
      var lang = this.get().lang, i = 0;
      for (var j = 0; j < this.LANG_CHOICES.length; j++) if (this.LANG_CHOICES[j][0] === lang) i = j;
      return this.set({lang: this.LANG_CHOICES[(i + 1) % this.LANG_CHOICES.length][0]});
    },
    cycleSize: function () {
      var size = this.get().size, i = 1;
      for (var j = 0; j < this.SIZE_CHOICES.length; j++) if (this.SIZE_CHOICES[j][0] === size) i = j;
      return this.set({size: this.SIZE_CHOICES[(i + 1) % this.SIZE_CHOICES.length][0]});
    },
    sizeLabel: function () {
      var size = this.get().size;
      for (var i = 0; i < this.SIZE_CHOICES.length; i++) if (this.SIZE_CHOICES[i][0] === size) return this.SIZE_CHOICES[i][1];
      return 'Normal';
    },
    // Faixa escolhida manualmente, lembrada por título (série = a série toda).
    titleKey: function (ctx) {
      if (!ctx) return '';
      var id = ctx.type === 'episode' ? (ctx.seriesId || ctx.id) : ctx.id;
      return Xtream.sourceId + '|' + ctx.type + '|' + id;
    },
    remembered: function (ctx) {
      var map = LS.get('track_prefs', {}) || {};
      return map[this.titleKey(ctx)] || null;
    },
    remember: function (ctx, patch) {
      var map = LS.get('track_prefs', {}) || {}, k = this.titleKey(ctx);
      if (!k) return;
      map[k] = extend(map[k] || {}, patch);
      var keys = Object.keys(map);
      if (keys.length > 200) delete map[keys[0]];
      LS.set('track_prefs', map);
    }
  };

  // NextEpPrefs — próximo episódio automático (Configurações > Reprodução).
  // Valor local nesta TV (sem sincronizar): 10/30/60 = segundos de contagem
  // no card até avançar sozinho; 'end' = só avança quando o episódio acaba.
  var NextEpPrefs = {
    CHOICES: [[10, '10 segundos'], [30, '30 segundos'], [60, '60 segundos'], ['end', 'Só ao terminar o episódio']],
    get: function () {
      var v = LS.get('next_episode_auto', null);
      for (var i = 0; i < this.CHOICES.length; i++) if (this.CHOICES[i][0] === v) return v;
      return CONFIG.NEXT_EPISODE_AUTO_DEFAULT_SECONDS;
    },
    set: function (v) {
      for (var i = 0; i < this.CHOICES.length; i++) {
        if (this.CHOICES[i][0] === v) { LS.set('next_episode_auto', v); return v; }
      }
      return this.get();
    },
    label: function (v) {
      var cur = v === undefined ? this.get() : v;
      for (var i = 0; i < this.CHOICES.length; i++) if (this.CHOICES[i][0] === cur) return this.CHOICES[i][1];
      return this.label(CONFIG.NEXT_EPISODE_AUTO_DEFAULT_SECONDS);
    }
  };

  var Player = {
    el: null, v: null, ctx: null, state: 'idle', url: null, osdVisible: false,
    timers: {}, resumeAt: 0, lastTime: 0, lastSavedPos: -1, lastCompleted: false,
    lastLocalSave: 0, lastRemoteSave: 0, pendingSeek: null, seekCount: 0, recoverCount: 0,
    cdLeft: 0, cdCancelled: false, cdReady: false, cdMode: null, liveAlt: false, zapIndex: null, numBuf: '',
    init: function () {
      var self = this, v;
      this.el = $('screen-player');
      v = this.v = $('video');
      function on(ev, fn) {
        v.addEventListener(ev, function (e) {
          if (!self.ctx || !self.url || v.getAttribute('src') !== self.url) return;   // evento de mídia antiga
          fn.call(self, e);
        });
      }
      on('loadedmetadata', this.onMeta);
      on('canplay', this.onCanPlay);
      on('playing', function () { this.setState('playing'); this.clearTimer('stall'); this.bumpOsd(); this.markHealthy(); });
      on('pause', function () {
        if (this.state === 'ended' || this.state === 'error' || this.state === 'loading' || this.state === 'recovering') return;
        this.setState('paused'); this.saveProgress(true); this.showOsd(false);
      });
      on('waiting', function () {
        if (this.state === 'loading' || this.state === 'recovering') return;
        this.setState('buffering'); this.startTimer('stall', CONFIG.STALL_TIMEOUT_MS, this.onStall);
      });
      on('seeking', function () { if (this.state !== 'loading') this.setState('seeking'); });
      on('seeked', function () { if (this.state === 'seeking') this.setState(v.paused ? 'paused' : 'playing'); });
      on('timeupdate', this.onTime);
      on('durationchange', function () { this.updateBar(); });
      on('ended', this.onEnded);
      on('error', this.onError);
      if (v.textTracks && v.textTracks.addEventListener) v.textTracks.addEventListener('addtrack', function () { if (self.ctx) { self.updateTrackButtons(); self.applyTrackPrefs(); } });
      if (v.audioTracks && v.audioTracks.addEventListener) v.audioTracks.addEventListener('addtrack', function () { if (self.ctx) { self.updateTrackButtons(); self.applyTrackPrefs(); } });

      $('p-play')._action = function () { self.togglePlay(); };
      $('p-rw')._action = function () { self.queueSeek(-CONFIG.SEEK_STEP); };
      $('p-ff')._action = function () { self.queueSeek(CONFIG.SEEK_STEP); };
      $('p-bar')._action = function () { if (self.pendingSeek !== null) self.applySeek(); else self.togglePlay(); };
      $('p-audio')._action = function () { self.audioMenu(); };
      $('p-subs')._action = function () { self.subsMenu(); };
      $('p-fav')._action = function () { self.toggleLiveFav(); };
      $('p-next-ep')._action = function () { self.playNext(); };
      $('p-next-now')._action = function () { self.playNext(); };
      $('p-next-cancel')._action = function () { self.cancelCountdown(); };
      $('p-error-retry')._action = function () { self.retry(); };
      $('p-error-back')._action = function () { self.close(); };
      $('p-play').innerHTML = ICON_PLAY;
    },
    startTimer: function (name, ms, fn) { var self = this; this.clearTimer(name); this.timers[name] = setTimeout(function () { self.timers[name] = null; fn.call(self); }, ms); },
    clearTimer: function (name) { if (this.timers[name]) { clearTimeout(this.timers[name]); clearInterval(this.timers[name]); this.timers[name] = null; } },
    clearAllTimers: function () { for (var k in this.timers) this.clearTimer(k); },
    markHealthy: function () { var self = this; this.startTimer('healthy', 20000, function () { self.recoverCount = 0; }); },
    active: function () { return !!this.ctx; },
    setState: function (s) {
      this.state = s;
      this.el.setAttribute('data-state', s);
      var spin = s === 'loading' || s === 'buffering' || s === 'recovering' || s === 'seeking';
      $('p-spinner').classList.toggle('hidden', !spin);
      $('p-play').innerHTML = (s === 'playing' || s === 'buffering' || s === 'seeking') ? ICON_PAUSE : ICON_PLAY;
    },
    // ---- ciclo de vida da tela ----
    onShow: function (ctx) { this.start(ctx); },
    onClose: function () { if (this.ctx) { this.saveProgress(true); this.teardown(); this.ctx = null; this.setState('idle'); } },
    start: function (ctx) {
      this.teardown();
      this.ctx = ctx;
      if (ctx.type === 'movie' || ctx.type === 'episode') Store.setContinueHidden(ctx.type === 'movie' ? 'movie' : 'series', ctx.type === 'movie' ? ctx.id : ctx.seriesId, false);
      this.liveAlt = false; this.recoverCount = 0; this.cdCancelled = false; this.cdReady = false; this.cdMode = null; this.zapIndex = null;
      this.lastSavedPos = -1; this.lastCompleted = false; this.lastLocalSave = Date.now(); this.lastRemoteSave = Date.now();
      this.lastTime = ctx.startAt || 0;
      $('p-title').textContent = ctx.title || '';
      $('p-sub').textContent = ctx.subtitle || '';
      this.el.classList.toggle('is-live', ctx.type === 'live');
      $('p-next-ep').classList.toggle('hidden', !this.nextEp());
      $('p-fav').classList.toggle('hidden', ctx.type !== 'live');
      this.updateFavBtn();
      $('p-next').classList.add('hidden');
      $('p-error').classList.add('hidden');
      $('p-audio').classList.add('hidden');
      $('p-subs').classList.add('hidden');
      this.load(ctx.startAt || 0);
      // Na troca de canal mostra só o banner; o OSD completo atrapalharia o zapping.
      if (ctx.fromZap) this.hideOsd(); else this.showOsd(true);
      if (ctx.type === 'live') this.showBanner(ctx.liveItem || {name: ctx.title, img: ctx.poster, num: ''});
    },
    load: function (at) {
      var c = this.ctx, v = this.v;
      this.resumeAt = c.type === 'live' ? 0 : (at || 0);
      var url = c.type === 'live' ? Xtream.streamUrl('live', c.id, this.liveAlt ? 'ts' : 'm3u8')
        : Xtream.streamUrl(c.type === 'movie' ? 'movie' : 'series', c.id, c.ext);
      this.url = url;
      this.setState('loading');
      v.setAttribute('src', url);
      try { v.load(); } catch (e) { Log.warn('video.load() falhou', e); }
      this.tryPlay();
      this.startTimer('stall', CONFIG.LOAD_TIMEOUT_MS, this.onStall);
    },
    tryPlay: function () {
      var p;
      try { p = this.v.play(); } catch (e) { Log.warn('play() lançou exceção', e); }
      if (p && typeof p.then === 'function') p.then(null, function (err) { Log.warn('play() recusado: ' + (err && err.name)); });
    },
    teardown: function () {
      this.clearAllTimers();
      this.pendingSeek = null; this.seekCount = 0;
      this.url = null;
      var v = this.v;
      try { v.pause(); } catch (e) { Log.warn('pause() no encerramento', e); }
      v.removeAttribute('src');
      try { v.load(); } catch (e2) { Log.warn('liberar decodificador', e2); }   // libera o decodificador
      $('p-banner').classList.add('hidden');
    },
    close: function () {
      if (!this.ctx) { Screens.back(); return; }
      this.saveProgress(true);
      this.teardown();
      this.ctx = null;
      this.setState('idle');
      this.hideOsd();
      $('p-next').classList.add('hidden');
      $('p-error').classList.add('hidden');
      Screens.back();
    },
    // ---- eventos de mídia ----
    onMeta: function () {
      var v = this.v;
      if (this.resumeAt > 0) {
        var d = v.duration;
        if (!isFinite(d) || this.resumeAt < d - 5) { try { v.currentTime = this.resumeAt; } catch (e) { Log.warn('Seek inicial adiado', e); } }
        else this.resumeAt = 0;
      }
      if (this.state === 'loading') this.setState('ready');
      this.updateBar();
      this.updateTrackButtons();
      this.applyTrackPrefs();
    },
    onCanPlay: function () {
      var v = this.v;
      if (this.resumeAt > 0 && v.currentTime < this.resumeAt - 3) { try { v.currentTime = this.resumeAt; } catch (e) { Log.warn('Seek de retomada falhou', e); } }
      this.resumeAt = 0;
      if (v.paused && (this.state === 'ready' || this.state === 'loading' || this.state === 'recovering')) this.tryPlay();
      this.updateTrackButtons();
      this.applyTrackPrefs();
    },
    onTime: function () {
      var v = this.v, t = v.currentTime;
      if (t > 0) this.lastTime = t;
      if (this.osdVisible && this.pendingSeek === null) this.updateBar();
      if (this.ctx.type === 'live') return;
      var now = Date.now();
      if (now - this.lastLocalSave >= CONFIG.PROGRESS_LOCAL_INTERVAL_MS) {
        this.lastLocalSave = now;
        var remote = now - this.lastRemoteSave >= CONFIG.PROGRESS_REMOTE_INTERVAL_MS;
        this.saveProgress(remote);
      }
      this.checkCountdown();
    },
    onEnded: function () {
      this.setState('ended');
      this.saveProgress(true, true);
      if (this.nextEp() && !this.cdCancelled) {
        // Episódio acabou de verdade: se o card já estava aberto, avança
        // agora (sem esperar a contagem zerar); senão, abre o card.
        if (this.timers.countdown) this.playNext();
        else this.startCountdown();
      }
      else if (this.ctx.type === 'movie') this.close();
      else this.showOsd(false);
    },
    onError: function () {
      var v = this.v, err = v.error, code = err ? err.code : 0;
      Log.warn('Erro de mídia (código ' + code + ', tipo ' + this.ctx.type + ')');
      if (this.ctx.type === 'live' && !this.liveAlt) { this.liveAlt = true; this.load(0); return; }   // tenta .ts no lugar de .m3u8
      if ((code === 2 || code === 0) && this.recoverCount < 2) { this.recoverCount++; this.recover(); return; }
      if (code === 3 && this.recoverCount < 1) { this.recoverCount++; this.recover(); return; }
      var msg = {
        1: 'A reprodução foi interrompida.',
        2: 'Falha de rede ao carregar o vídeo. Verifique a conexão.',
        3: 'Não foi possível decodificar o vídeo. O formato ou codec pode não ser compatível com esta TV.',
        4: 'Formato não suportado ou conteúdo indisponível no servidor.'
      }[code] || 'Não foi possível reproduzir este conteúdo.';
      this.showError(msg);
    },
    onStall: function () {
      if (!this.ctx) return;
      if (this.state !== 'loading' && this.state !== 'buffering' && this.state !== 'recovering') return;
      Log.warn('Reprodução travada em ' + this.state);
      if (this.ctx.type === 'live' && !this.liveAlt && this.state === 'loading') { this.liveAlt = true; this.load(0); return; }
      if (this.recoverCount < 2) { this.recoverCount++; this.recover(); return; }
      this.showError('O conteúdo não respondeu. O servidor pode estar sobrecarregado ou o conteúdo indisponível.');
    },
    recover: function () {
      var at = this.ctx.type === 'live' ? 0 : (this.lastTime || 0);
      Toast.show('Reconectando…', 2000);
      this.load(at);
      this.setState('recovering');
    },
    showError: function (msg) {
      this.clearAllTimers();
      this.setState('error');
      this.saveProgress(true);
      this.hideOsd();
      $('p-next').classList.add('hidden');
      $('p-error-msg').textContent = msg;
      $('p-error').classList.remove('hidden');
      Focus.set($('p-error-retry'));
    },
    retry: function () {
      $('p-error').classList.add('hidden');
      this.recoverCount = 0;
      this.liveAlt = false;
      this.load(this.ctx.type === 'live' ? 0 : this.lastTime);
    },
    // ---- progresso ----
    saveProgress: function (remote, forceCompleted) {
      var c = this.ctx;
      if (!c || c.type === 'live') return;
      var v = this.v, pos = v.currentTime || this.lastTime || 0, dur = v.duration;
      if (!isFinite(dur) || dur <= 0) dur = c.durationHint || 0;
      if (pos <= 0 && !forceCompleted) return;
      var completed = !!forceCompleted || (dur > 0 && pos >= dur * CONFIG.COMPLETE_RATIO);
      if (Math.abs(pos - this.lastSavedPos) < 2 && completed === this.lastCompleted && !remote) return;
      this.lastSavedPos = pos; this.lastCompleted = completed;
      var rec = {
        content_type: c.type, content_id: String(c.id), position_seconds: Math.round(pos * 10) / 10,
        duration_seconds: dur ? Math.round(dur) : null, completed: completed,
        title: c.type === 'episode' ? c.subtitle : c.title, poster_url: c.poster || null, container_ext: c.ext || null
      };
      if (c.type === 'episode') {
        rec.series_id = String(c.seriesId); rec.season_number = c.season; rec.episode_number = c.episode;
        rec.series_title = c.seriesTitle; rec.has_next = !!this.nextEp();
      }
      var k = Store.setProgress(rec);
      if (remote) { this.lastRemoteSave = Date.now(); Sync.enqueue('progress', k); }
    },
    // ---- próximo episódio ----
    nextEp: function () {
      var c = this.ctx;
      if (!c || c.type !== 'episode' || !c.episodes || c.epIndex < 0) return null;
      return c.episodes[c.epIndex + 1] || null;
    },
    checkCountdown: function () {
      var c = this.ctx, v = this.v;
      if (c.type !== 'episode' || this.cdCancelled || this.timers.countdown || !this.nextEp()) return;
      var d = v.duration;
      if (isFinite(d) && d > CONFIG.NEXT_EPISODE_NOTICE_SECONDS && d - v.currentTime <= CONFIG.NEXT_EPISODE_NOTICE_SECONDS && !v.paused) this.startCountdown();
    },
    startCountdown: function () {
      var self = this, n = this.nextEp();
      if (!n) return;
      this.hideOsd();
      // O card aparece 2 min antes do fim. A contagem é a escolhida em
      // Configurações > Reprodução (10/30/60 s): ao zerar, avança sozinho
      // mesmo com créditos restantes. No modo 'end' ("Só ao terminar o
      // episódio") a contagem é de 10 s e, ao zerar, o card fica em
      // "pronto" esperando o fim real, como antes.
      this.cdMode = NextEpPrefs.get();
      var remaining = (this.v.duration || 0) - (this.v.currentTime || 0);
      if (!isFinite(remaining) || remaining < 0) remaining = 0;
      var chosen = this.cdMode === 'end' ? CONFIG.NEXT_EPISODE_COUNTDOWN_SECONDS : this.cdMode;
      // Seek para perto do fim / episódio curto: nunca exibe contagem maior
      // que o tempo que realmente falta.
      this.cdLeft = Math.min(chosen, Math.ceil(remaining));
      this.cdReady = false;
      $('p-next-name').textContent = epLabel(n) + (n.title ? ' · ' + n.title : '');
      $('p-next-count').textContent = 'Próximo episódio em ' + fmtTime(this.cdLeft);
      $('p-next').classList.remove('hidden');
      Focus.set($('p-next-now'));
      this.clearTimer('countdown');
      this.timers.countdown = setInterval(function () {
        if (!self.ctx || document.hidden || Modal.open || self.state === 'error' || (self.state !== 'ended' && (self.v.paused || self.v.seeking || self.state === 'buffering' || self.state === 'loading'))) {
          $('p-next-count').textContent = self.cdReady ? 'Próximo episódio pronto' : ('Contagem pausada · ' + fmtTime(self.cdLeft)); return;
        }
        var left = (self.v.duration || 0) - (self.v.currentTime || 0);
        if (left <= 0 || self.state === 'ended') { self.playNext(); return; }
        if (self.cdReady) return;
        self.cdLeft = Math.max(0, Math.min(self.cdLeft - 1, Math.ceil(left)));
        if (self.cdLeft <= 0) {
          if (self.cdMode === 'end') { self.cdReady = true; $('p-next-count').textContent = 'Próximo episódio pronto'; }
          else self.playNext();
        }
        else $('p-next-count').textContent = 'Próximo episódio em ' + fmtTime(self.cdLeft);
      }, 1000);
    },
    cancelCountdown: function () {
      this.clearTimer('countdown');
      this.cdCancelled = true;
      this.cdReady = false;
      this.cdMode = null;
      $('p-next').classList.add('hidden');
      this.showOsd(false);
      Focus.set($('p-play'));
    },
    playNext: function () {
      var c = this.ctx, n = this.nextEp();
      if (!n) return;
      // Chegou à contagem final (créditos) ou ao fim: conta como assistido.
      // Pulo manual no meio do episódio mantém o progresso parcial.
      var reachedEnd = !!this.timers.countdown || this.state === 'ended';
      this.clearTimer('countdown');
      $('p-next').classList.add('hidden');
      this.saveProgress(true, reachedEnd);
      var r = Store.getProgress('episode', n.id);
      var start = (r && !r.completed && r.position_seconds >= CONFIG.MIN_RESUME_SECONDS) ? r.position_seconds : 0;
      var ctx = extend({}, c);
      extend(ctx, {id: n.id, ext: n.ext, subtitle: epLabel(n) + (n.title ? ' · ' + n.title : ''), season: n.season,
        episode: n.num, epIndex: c.epIndex + 1, startAt: start, durationHint: n.dur});
      this.start(ctx);
    },
    // ---- OSD ----
    showOsd: function (autoHide) {
      this.osdVisible = true;
      $('p-osd').classList.remove('hidden');
      this.updateBar();
      var osd = $('p-osd');
      if (!$('p-next').classList.contains('hidden') || !$('p-error').classList.contains('hidden')) return;
      if (!Focus.cur || !osd.contains(Focus.cur) || !isFocusable(Focus.cur)) Focus.set($('p-play'));
      if (autoHide === false) this.clearTimer('osd'); else this.bumpOsd();
    },
    bumpOsd: function () {
      this.clearTimer('osd');
      if (this.osdVisible && (this.state === 'playing' || this.state === 'buffering')) this.startTimer('osd', 5000, this.hideOsd);
    },
    hideOsd: function () {
      this.osdVisible = false;
      $('p-osd').classList.add('hidden');
      $('p-seek-label').classList.add('hidden');
      if (Focus.cur && $('p-osd').contains(Focus.cur)) Focus.clear();
    },
    updateBar: function () {
      var v = this.v, d = v.duration, t = this.pendingSeek !== null ? this.pendingSeek : v.currentTime;
      if (isFinite(d) && d > 0) {
        var pct = clamp(t / d, 0, 1) * 100;
        $('p-fill').style.width = pct + '%';
        $('p-knob').style.left = pct + '%';
        $('p-seek-label').style.left = pct + '%';
        $('p-cur').textContent = fmtTime(t);
        $('p-dur').textContent = fmtTime(d);
        try { var b = v.buffered; if (b && b.length) $('p-buf').style.width = clamp(b.end(b.length - 1) / d, 0, 1) * 100 + '%'; }
        catch (e) { /* buffered indisponível neste momento */ }
      } else {
        $('p-cur').textContent = fmtTime(t);
        $('p-dur').textContent = '--:--';
      }
    },
    // Busca acumulada: vários toques somam e o seek só é aplicado após 800 ms.
    queueSeek: function (delta) {
      var v = this.v, d = v.duration;
      if (this.ctx.type === 'live' || !isFinite(d) || d <= 0) return;
      this.seekCount++;
      var mult = this.seekCount > 10 ? 6 : (this.seekCount > 5 ? 3 : 1);
      var base = this.pendingSeek !== null ? this.pendingSeek : v.currentTime;
      this.pendingSeek = clamp(base + delta * mult, 0, Math.max(0, d - 2));
      if (!this.osdVisible) this.showOsd(true);
      Focus.set($('p-bar'));
      var lbl = $('p-seek-label');
      lbl.textContent = fmtTime(this.pendingSeek);
      lbl.classList.remove('hidden');
      this.updateBar();
      this.startTimer('seek', 800, this.applySeek);
      this.bumpOsd();
    },
    applySeek: function () {
      this.clearTimer('seek');
      if (this.pendingSeek === null) return;
      var t = this.pendingSeek;
      this.pendingSeek = null; this.seekCount = 0;
      if (this.state === 'ended') this.setState('paused');
      try { this.v.currentTime = t; } catch (e) { Log.warn('Seek falhou', e); }
      this.lastTime = t;
      $('p-seek-label').classList.add('hidden');
      this.saveProgress(false);
    },
    togglePlay: function () {
      var v = this.v;
      if (this.state === 'error' || this.state === 'loading') return;
      if (this.state === 'ended') { try { v.currentTime = 0; } catch (e) { Log.warn('Reinício falhou', e); } this.tryPlay(); return; }
      if (v.paused) this.tryPlay(); else v.pause();
      this.showOsd(!v.paused);
    },
    // ---- TV ao vivo ----
    zap: function (delta) {
      var self = this, c = this.ctx;
      if (!c.channels || c.channels.length < 2) return;
      var n = c.channels.length;
      if (this.zapIndex === null) this.zapIndex = c.chIndex;
      this.zapIndex = (this.zapIndex + delta + n) % n;
      this.showBanner(c.channels[this.zapIndex]);
      // Debounce: só carrega o stream quando o usuário para de trocar de canal.
      this.startTimer('zap', 600, function () {
        var i = self.zapIndex, ch = c.channels[i];
        self.zapIndex = null;
        if (i === c.chIndex) return;
        self.start(extend(extend({}, c), {id: ch.id, title: ch.name, subtitle: ch.num ? 'Canal ' + ch.num : '', poster: ch.img, chIndex: i, liveItem: ch, fromZap: true}));
      });
    },
    showBanner: function (ch) {
      if (!ch) return;
      $('p-banner-num').textContent = ch.num ? 'Canal ' + ch.num : 'TV ao vivo';
      $('p-banner-name').textContent = ch.name || '';
      var img = $('p-banner-img');
      if (ch.img) { img.style.display = ''; img.onerror = function () { this.style.display = 'none'; }; img.src = ch.img; }
      else img.style.display = 'none';
      $('p-banner').classList.remove('hidden');
      var self = this;
      if ($('p-banner-epg')) {
        $('p-banner-epg').textContent = '';
        Catalog.epg(ch.id).then(function (list) {
          if (self.ctx && String(self.ctx.id) === String(ch.id)) $('p-banner-epg').textContent = epgLine(list);
        }, function () { /* painel sem EPG */ });
      }
      this.startTimer('banner', 3500, function () { $('p-banner').classList.add('hidden'); });
    },
    updateFavBtn: function () {
      var c = this.ctx;
      if (!c || c.type !== 'live') return;
      $('p-fav').textContent = Store.isFav('live', c.id) ? '★ Favorito' : '☆ Favoritar';
    },
    toggleLiveFav: function () {
      var c = this.ctx;
      var on = Store.toggleFav({type: 'live', id: c.id, name: c.title, img: c.poster, ext: 'm3u8'});
      Toast.show(on ? 'Canal adicionado aos favoritos' : 'Canal removido dos favoritos');
      this.updateFavBtn();
    },
    // ---- faixas de áudio e legendas (só aparecem se a TV expuser as APIs) ----
    subTracks: function () {
      var t = this.v.textTracks, out = [];
      if (!t) return out;
      for (var i = 0; i < t.length; i++) { if (t[i].kind === 'subtitles' || t[i].kind === 'captions') out.push(t[i]); }
      return out;
    },
    updateTrackButtons: function () {
      var a = this.v.audioTracks;
      $('p-audio').classList.toggle('hidden', !(a && a.length > 1));
      $('p-subs').classList.toggle('hidden', !this.subTracks().length);
    },
    applySubtitleStyle: function () {
      var p = SubPrefs.get(), v = this.v;
      if (!v || !v.classList) return;
      v.classList.remove('sub-size-pequena'); v.classList.remove('sub-size-normal'); v.classList.remove('sub-size-grande');
      v.classList.add('sub-size-' + p.size);
      v.classList.toggle('sub-bg', p.bg);
      v.classList.toggle('sub-nobg', !p.bg);
    },
    // Aplica preferências de legenda e a faixa lembrada deste título.
    // Sem faixas no stream, não faz nada.
    applyTrackPrefs: function () {
      if (!this.ctx) return;
      this.applySubtitleStyle();
      var prefs = SubPrefs.get(), mem = SubPrefs.remembered(this.ctx), i, idx;
      var a = this.v.audioTracks;
      if (a && a.length > 1 && mem && mem.audio) {
        idx = matchTrack(a, mem.audio);
        if (idx >= 0) for (i = 0; i < a.length; i++) a[i].enabled = (i === idx);
      }
      var tr = this.subTracks();
      if (!tr.length) return;
      if (mem && mem.sub === 'off') {
        for (i = 0; i < tr.length; i++) tr[i].mode = 'disabled';
        return;
      }
      idx = mem && mem.sub ? matchTrack(tr, mem.sub) : -1;
      if (idx < 0 && prefs.enabled) idx = prefs.lang ? matchTrack(tr, {lang: prefs.lang}) : 0;
      if (idx < 0 && prefs.enabled && prefs.lang) idx = 0;   // idioma preferido ausente: primeira faixa
      for (i = 0; i < tr.length; i++) tr[i].mode = (i === idx) ? 'showing' : 'disabled';
    },
    audioMenu: function () {
      var self = this, a = this.v.audioTracks, btns = [];
      if (!a || !a.length) return;
      for (var i = 0; i < a.length; i++) {
        (function (i) {
          btns.push({label: trackLabel(a[i], i), selected: !!a[i].enabled, action: function () {
            for (var j = 0; j < a.length; j++) a[j].enabled = (j === i);
            SubPrefs.remember(self.ctx, {audio: {lang: str(a[i].language), label: str(a[i].label)}});
            Toast.show('Áudio: ' + trackLabel(a[i], i));
          }});
        })(i);
      }
      this.clearTimer('osd');
      Modal.show({title: 'Áudio', vertical: true, buttons: btns});
    },
    subsMenu: function () {
      var self = this, tr = this.subTracks(), btns = [], any = false, i;
      for (i = 0; i < tr.length; i++) if (tr[i].mode === 'showing') any = true;
      btns.push({label: 'Desativadas', selected: !any, action: function () {
        for (var j = 0; j < tr.length; j++) tr[j].mode = 'disabled';
        SubPrefs.remember(self.ctx, {sub: 'off'});
      }});
      for (i = 0; i < tr.length; i++) {
        (function (i) {
          btns.push({label: trackLabel(tr[i], i), selected: tr[i].mode === 'showing', action: function () {
            for (var j = 0; j < tr.length; j++) tr[j].mode = (j === i) ? 'showing' : 'disabled';
            SubPrefs.remember(self.ctx, {sub: {lang: str(tr[i].language), label: str(tr[i].label)}});
          }});
        })(i);
      }
      this.clearTimer('osd');
      Modal.show({title: 'Legendas', vertical: true, buttons: btns});
    },
    scope: function () {
      if (!$('p-error').classList.contains('hidden')) return $('p-error');
      if (!$('p-next').classList.contains('hidden')) return $('p-next');
      return $('p-osd');
    },
    onKey: function (code) {
      var c = this.ctx, v = this.v;
      if (!c) { if (isBack(code)) { Screens.back(); return true; } return true; }
      // Painéis com foco próprio
      if (!$('p-error').classList.contains('hidden')) {
        if (isBack(code)) { this.close(); return true; }
        return !(DIRS[code] || code === KEY.ENTER) || false;
      }
      if (!$('p-next').classList.contains('hidden')) {
        if (code === KEY.PLAY_PAUSE || code === KEY.PLAY || code === KEY.PAUSE) {
          if (code === KEY.PLAY_PAUSE || (code === KEY.PLAY && v.paused) || (code === KEY.PAUSE && !v.paused)) this.togglePlay();
          return true;
        }
        if (code === KEY.STOP) { this.close(); return true; }
        if (isBack(code)) { this.cancelCountdown(); return true; }
        return !(DIRS[code] || code === KEY.ENTER) || false;
      }
      if (c.type === 'live' && code >= 48 && code <= 57) {
        var selfNum = this;
        this.numBuf += String(code - 48);
        Toast.show('Canal ' + this.numBuf + '…', 1200);
        this.startTimer('numch', 900, function () {
          var want = selfNum.numBuf; selfNum.numBuf = '';
          var chans = selfNum.ctx && selfNum.ctx.channels;
          if (!chans) return;
          var idx = findIndex(chans, function (ch) { return str(ch.num) === want; });
          if (idx < 0) { Toast.show('Canal ' + want + ' não encontrado', 2000); return; }
          if (idx === selfNum.ctx.chIndex) return;
          var ch = chans[idx];
          selfNum.start(extend(extend({}, selfNum.ctx), {id: ch.id, title: ch.name, subtitle: ch.num ? 'Canal ' + ch.num : '', poster: ch.img, chIndex: idx, liveItem: ch, fromZap: true}));
        });
        return true;
      }
      // Teclas de mídia funcionam em qualquer estado
      switch (code) {
        case KEY.PLAY: if (v.paused) this.togglePlay(); else this.showOsd(true); return true;
        case KEY.PAUSE: if (!v.paused) this.togglePlay(); return true;
        case KEY.PLAY_PAUSE: this.togglePlay(); return true;
        case KEY.STOP: this.close(); return true;
        case KEY.FF: this.queueSeek(CONFIG.SEEK_STEP * 3); return true;
        case KEY.RW: this.queueSeek(-CONFIG.SEEK_STEP * 3); return true;
        case KEY.CH_UP: if (c.type === 'live') this.zap(1); return true;
        case KEY.CH_DOWN: if (c.type === 'live') this.zap(-1); return true;
        case KEY.RED: if (c.type === 'live') this.toggleLiveFav(); return true;
      }
      // TV ao vivo: ↑/↓ sempre trocam de canal (os botões do OSD são só horizontais).
      if (c.type === 'live' && (code === KEY.UP || code === KEY.DOWN)) { this.zap(code === KEY.UP ? 1 : -1); return true; }
      if (!this.osdVisible) {
        if (isBack(code)) { this.close(); return true; }
        if (c.type === 'live') {
          if (code === KEY.UP) { this.zap(1); return true; }
          if (code === KEY.DOWN) { this.zap(-1); return true; }
          if (code === KEY.ENTER || code === KEY.LEFT || code === KEY.RIGHT) { this.showOsd(true); return true; }
          return true;
        }
        if (code === KEY.LEFT) { this.queueSeek(-CONFIG.SEEK_STEP); return true; }
        if (code === KEY.RIGHT) { this.queueSeek(CONFIG.SEEK_STEP); return true; }
        if (code === KEY.ENTER || code === KEY.UP || code === KEY.DOWN) { this.showOsd(true); return true; }
        return true;
      }
      // OSD visível
      this.bumpOsd();
      if (isBack(code)) { this.hideOsd(); return true; }
      if (Focus.cur === $('p-bar')) {
        if (code === KEY.LEFT) { this.queueSeek(-CONFIG.SEEK_STEP); return true; }
        if (code === KEY.RIGHT) { this.queueSeek(CONFIG.SEEK_STEP); return true; }
        if (code === KEY.DOWN) { if (this.pendingSeek !== null) this.applySeek(); Focus.set($('p-play')); return true; }
        if (code === KEY.UP) return true;
      }
      if (code === KEY.UP && Focus.cur && $('p-osd').contains(Focus.cur) && c.type !== 'live') { Focus.set($('p-bar')); return true; }
      if (code === KEY.DOWN || (code === KEY.UP && c.type === 'live')) return true;
      return false;   // esquerda/direita/OK nos botões: navegação espacial padrão
    }
  };

  // =========================================================================
  // PERFIS — tela "Quem está assistindo?" e gerenciamento (Premium)
  // =========================================================================
  var ProfileScreen = {
    el: null, mode: 'choose', fromBoot: false, editingId: null, editColor: null, editAvatar: '',
    init: function () {
      var self = this;
      this.el = $('screen-profiles');
      Bus.on('entitlement-changed', function () {
        if (Screens.top() === self && !Sync.isPremium()) Screens.replace('home');
        else if (Screens.top() === self) self.render(true); // assinatura confirmada: repinta os avatares
      });
    },
    onShow: function (p) {
      this.mode = (p && p.mode) || 'choose';
      this.fromBoot = !!(p && p.fromBoot);
      this.render();
      if (Sync.active()) {
        var self = this;
        ViewerProfiles.refreshFromServer().then(function () {
          if (Screens.top() === self && self.mode === 'choose') self.render(true);
        });
      }
    },
    onResume: function () { this.render(true); },
    onKey: function (code) {
      if (isBack(code) && this.mode !== 'choose') { this.mode = 'choose'; this.render(); return true; }
      return false;
    },
    tile: function (parent, p, action) {
      var t = el('div', 'profile-tile focusable' + (ViewerProfiles.effectiveId() === p.id ? ' current' : ''));
      t.setAttribute('data-fid', 'profile-' + p.id);
      t.setAttribute('role', 'button');
      t.setAttribute('aria-label', 'Perfil ' + p.name);
      var av = el('div', 'profile-avatar');
      paintAvatar(av, p);
      t.appendChild(av);
      t.appendChild(el('div', 'profile-name', p.name));
      t._action = action;
      parent.appendChild(t);
      return t;
    },
    render: function (keepFocus) {
      var self = this, c = $('profiles-content');
      var fid = keepFocus && Focus.cur && Focus.cur.getAttribute ? Focus.cur.getAttribute('data-fid') : null;
      c.innerHTML = '';
      if (this.mode === 'edit') { this.renderEdit(c); return; }
      var manage = this.mode === 'manage';
      c.appendChild(el('h1', 'profiles-title', manage ? 'Gerenciar perfis' : 'Quem está assistindo?'));
      c.appendChild(el('p', 'profiles-sub', manage
        ? 'Até 3 perfis por conta Premium. Cada um tem favoritos e Continuar assistindo próprios.'
        : 'Cada perfil tem favoritos e Continuar assistindo próprios.'));
      var row = el('div', 'profiles-row');
      var list = ViewerProfiles.list();
      list.forEach(function (p) {
        self.tile(row, p, function () {
          if (manage) { self.editingId = p.id; self.editColor = p.color; self.editAvatar = p.avatar || ''; self.mode = 'edit'; self.render(); return; }
          if (!Sync.isPremium()) { Screens.replace('home'); return; }
          ViewerProfiles.switchTo(p.id);
          Toast.show('Perfil: ' + p.name);
          if (self.fromBoot || Screens.stack.length < 2) Screens.replace('home');
          else Screens.back();
        });
      });
      if (list.length < ViewerProfiles.MAX) {
        var add = el('div', 'profile-tile focusable');
        add.setAttribute('data-fid', 'profile-add');
        add.setAttribute('role', 'button');
        add.setAttribute('aria-label', 'Adicionar perfil');
        add.appendChild(el('div', 'profile-avatar add', '+'));
        add.appendChild(el('div', 'profile-name', 'Adicionar'));
        add._action = function () { self.editingId = null; self.editColor = PROFILE_COLORS[list.length % PROFILE_COLORS.length]; self.editAvatar = ''; self.mode = 'edit'; self.render(); };
        row.appendChild(add);
      }
      c.appendChild(row);
      var msg = ViewerProfiles.serverMessage();
      if (msg) c.appendChild(el('p', 'profiles-sub warn', msg));
      var btns = el('div', 's-btns profiles-btns');
      var b = el('div', 'btn focusable', manage ? 'Pronto' : 'Gerenciar perfis');
      b.setAttribute('data-fid', 'profiles-manage');
      b._action = function () { self.mode = manage ? 'choose' : 'manage'; self.render(); };
      btns.appendChild(b);
      c.appendChild(btns);
      var e = fid ? this.el.querySelector('[data-fid="' + fid + '"]') : null;
      if (e && isFocusable(e)) Focus.set(e);
      else {
        var cur = this.el.querySelector('[data-fid="profile-' + ViewerProfiles.effectiveId() + '"]');
        Focus.set(cur) || Focus.first(this.el);
      }
    },
    renderEdit: function (c) {
      var self = this, p = this.editingId ? ViewerProfiles.byId(this.editingId) : null;
      c.appendChild(el('h1', 'profiles-title', p ? 'Editar perfil' : 'Novo perfil'));
      var form = el('div', 'profiles-form');
      var name = el('input', 's-input focusable');
      name.id = 'profile-name-input';
      name.type = 'text';
      name.placeholder = 'Nome do perfil';
      name.setAttribute('data-fid', 'profile-name');
      name.setAttribute('aria-label', 'Nome do perfil');
      name.setAttribute('autocapitalize', 'off');
      name.setAttribute('autocomplete', 'off');
      if (p) name.value = p.name;
      form.appendChild(name);
      var colors = el('div', 'profile-colors');
      PROFILE_COLORS.forEach(function (color, i) {
        var sw = el('div', 'profile-swatch focusable' + (self.editColor === color ? ' selected' : ''));
        sw.style.background = color;
        sw.setAttribute('data-fid', 'profile-color-' + i);
        sw.setAttribute('role', 'button');
        sw.setAttribute('aria-label', 'Cor ' + (i + 1));
        sw._action = function () { self.editColor = color; self.renderEditKeep(name.value, 'profile-color-' + i); };
        colors.appendChild(sw);
      });
      form.appendChild(colors);
      var avatars = el('div', 'profile-avatars');
      var none = el('div', 'profile-avatar-opt focusable' + (!self.editAvatar ? ' selected' : ''), initials(name.value || (p ? p.name : 'P')));
      none.style.background = self.editColor;
      none.setAttribute('data-fid', 'profile-avatar-none');
      none.setAttribute('role', 'button');
      none.setAttribute('aria-label', 'Avatar com a inicial do nome');
      none._action = function () { self.editAvatar = ''; self.renderEditKeep(name.value, 'profile-avatar-none'); };
      avatars.appendChild(none);
      PROFILE_AVATARS.forEach(function (a) {
        var opt = el('div', 'profile-avatar-opt has-icon focusable' + (self.editAvatar === a.id ? ' selected' : ''));
        paintAvatarSvg(opt, avatarSvg(a.id, 62), 62);
        opt.style.background = self.editColor;
        opt.setAttribute('data-fid', 'profile-avatar-' + a.id);
        opt.setAttribute('role', 'button');
        opt.setAttribute('aria-label', 'Avatar ' + a.label);
        opt._action = function () { self.editAvatar = a.id; self.renderEditKeep(name.value, 'profile-avatar-' + a.id); };
        avatars.appendChild(opt);
      });
      form.appendChild(avatars);
      var btns = el('div', 's-btns');
      var save = el('div', 'btn btn-primary focusable', 'Salvar');
      save.setAttribute('data-fid', 'profile-save');
      save._action = function () {
        var nm = cleanText(name.value).slice(0, 30);
        if (!nm) { Toast.show('Dê um nome ao perfil.'); Focus.set(name); return; }
        if (p) { ViewerProfiles.update(p.id, nm, self.editColor, self.editAvatar); Toast.show('Perfil atualizado'); }
        else {
          var created = ViewerProfiles.create(nm, self.editColor, self.editAvatar);
          if (!created) { Toast.show('Limite de 3 perfis por conta Premium.'); return; }
          Toast.show('Perfil criado: ' + created.name);
        }
        self.mode = 'manage'; self.render();
      };
      btns.appendChild(save);
      var cancel = el('div', 'btn focusable', 'Cancelar');
      cancel.setAttribute('data-fid', 'profile-cancel');
      cancel._action = function () { self.mode = 'manage'; self.render(); };
      btns.appendChild(cancel);
      if (p && !p.isDefault) {
        var del = el('div', 'btn focusable', 'Excluir perfil');
        del.setAttribute('data-fid', 'profile-delete');
        del._action = function () {
          Modal.show({title: 'Excluir o perfil ' + p.name + '?',
            text: 'Isso apaga favoritos, progresso e episódios assistidos deste perfil nesta TV e na nuvem. Os outros perfis não são afetados.',
            buttons: [{label: 'Excluir perfil', primary: true, action: function () {
              ViewerProfiles.remove(p.id);
              Toast.show('Perfil excluído');
              self.mode = 'manage'; self.render();
            }}, {label: 'Cancelar'}]});
        };
        btns.appendChild(del);
      }
      form.appendChild(btns);
      c.appendChild(form);
      name._onDone = function () { Focus.set(save); };
      var keep = this._editFocusFid ? this.el.querySelector('[data-fid="' + this._editFocusFid + '"]') : null;
      this._editFocusFid = null;
      if (!(keep && Focus.set(keep))) Focus.set(name);
    },
    renderEditKeep: function (value, fid) {
      this._editFocusFid = fid || null;
      this.render();
      var name = $('profile-name-input');
      if (name) name.value = value;
    }
  };

  // =========================================================================
  // CONFIGURAÇÕES — plano, conta Premium, provedores, parental, privacidade
  // =========================================================================
  function authErrMsg(err) {
    var d = err && err.data, m = d && typeof d === 'object' ? str(d.error_description || d.msg || d.message || d.error) : '';
    if (/invalid login credentials/i.test(m)) return 'E-mail ou senha incorretos.';
    if (/email not confirmed/i.test(m)) return 'Confirme o e-mail antes de entrar (verifique sua caixa de entrada).';
    if (/already registered|already exists/i.test(m)) return 'Este e-mail já tem conta. Use "Entrar".';
    if (/password/i.test(m) && /least|short|weak/i.test(m)) return 'Senha fraca: use pelo menos 6 caracteres.';
    if (/invalid.*code|code.*invalid|not found/i.test(m)) return 'Código de ativação inválido, expirado ou já usado.';
    if (m) return m;
    return errMsg(err);
  }
  var SYNC_LABELS = {off: 'Plano Local — dados só nesta TV', idle: 'Premium sincronizado', pending: 'Alterações pendentes',
    syncing: 'Sincronizando…', offline: 'Sem conexão — tentará de novo', error: 'Erro — tentará de novo',
    expired: 'Sessão expirada', 'no-premium': 'Conta sem Premium ativo — dados só nesta TV'};

  // Aviso local diário; a validade vem da resposta atual do provedor.
  var ExpiryNotice = {
    due: function (info, now) {
      var seconds = info && Number(info.exp_date), expiry = seconds * 1000;
      if (!seconds || !isFinite(expiry) || expiry <= now) return null;
      var days = Math.ceil((expiry - now) / 86400000);
      return days <= 5 ? {expiry: expiry, days: days} : null;
    },
    check: function () {
      var epoch = Sync.epoch;
      setTimeout(function () {
        if (!Sync.current(epoch) || !Xtream.creds || Screens.top() !== Home || Modal.open || Player.active()) return;
        var due = ExpiryNotice.due(Xtream.userInfo, Date.now());
        if (!due) return;
        var date = new Date(), day = date.getFullYear() + '-' + (date.getMonth() + 1) + '-' + date.getDate();
        var key = Sync.storageKey('expiry_notice'), seen = LS.get(key, null);
        if (seen && seen.expiry === due.expiry && seen.day === day) return;
        Modal.show({title: due.days === 1 ? 'Sua conta IPTV vence em até 24 horas' : 'Sua conta IPTV vence em ' + due.days + ' dias',
          text: 'Validade: ' + new Date(due.expiry).toLocaleDateString('pt-BR') + '. Entre em contato com seu provedor IPTV para renovar. O suporte do aplicativo não realiza a renovação.',
          buttons: [{label: 'Entendi', primary: true}]});
        LS.set(key, {expiry:due.expiry, day:day});
      }, 0);
    }
  };

  var Support = {
    email: function () {
      var value = str(CONFIG.SUPPORT_EMAIL).replace(/^\s+|\s+$/g, '');
      return /^[^\s@<>]+@[^\s@<>]+\.[^\s@<>]+$/.test(value) ? value : '';
    },
    show: function () {
      if (!this.email()) return;
      Modal.show({title:'Suporte e sugestões', text:'Escreva para ' + this.email() + '\nInforme a versão ' + APP_VERSION + ', o modelo da TV e o que aconteceu. Nunca envie sua senha IPTV ou tokens de sincronização.', buttons:[{label:'Entendi',primary:true}]});
    }
  };


  function settingsNavIndex(count, current, dir) {
    if (!count) return -1;
    if (current < 0) return dir > 0 ? 0 : count - 1;
    return clamp(current + dir, 0, count - 1);
  }
  var EYE_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M2 12s3.5-6.5 10-6.5S22 12 22 12s-3.5 6.5-10 6.5S2 12 2 12z" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/></svg>';
  var EYE_OFF_SVG = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M3 3l18 18M10.6 6.1A9.8 9.8 0 0 1 12 6c6.5 0 10 6 10 6a17.6 17.6 0 0 1-3.2 3.7M6.6 7.3A16.9 16.9 0 0 0 2 12s3.5 6 10 6c1.5 0 2.9-.3 4.1-.9" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>';
  function bindEyeToggle(eye, input) {
    if (!eye || !input) return;
    eye.innerHTML = EYE_SVG;
    eye._action = function () {
      var show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      eye.innerHTML = show ? EYE_OFF_SVG : EYE_SVG;
      eye.setAttribute('aria-label', show ? 'Ocultar senha' : 'Mostrar senha');
    };
  }
  var Settings = {
    el: null, busy: false,
    init: function () {
      var self = this;
      this.el = $('screen-settings');
      Bus.on('sync-status', function () {
        var ae = document.activeElement;
        if (Screens.top() === self && !self.busy && !(ae && ae.tagName === 'INPUT')) self.render(true);
      });
      Bus.on('entitlement-changed', function () {
        if (Screens.top() === self && !self.busy) self.render(true);
      });
    },
    onShow: function () { this.render(false); },
    // Navegação sequencial pela ordem da página: cima/baixo (e esquerda/
    // direita fora da edição) percorrem TODOS os itens, inclusive saindo
    // dos campos de e-mail/senha. A rolagem acompanha via ensureVisible.
    move: function (dir) {
      var list = [], nodes = $('settings-content').querySelectorAll('.focusable'), i;
      for (i = 0; i < nodes.length; i++) if (isFocusable(nodes[i])) list.push(nodes[i]);
      if (!list.length) return true;
      var cur = list.indexOf(Focus.cur);
      if (cur < 0 && document.activeElement) cur = list.indexOf(document.activeElement);
      var next = list[settingsNavIndex(list.length, cur, dir)];
      var ae = document.activeElement;
      if (ae && ae.tagName === 'INPUT' && ae.blur) ae.blur();
      if (next && next !== Focus.cur) Focus.set(next);
      else if (next) ensureVisible(next);
      return true;
    },
    onKey: function (code) {
      var ae = document.activeElement;
      var editing = ae && ae.tagName === 'INPUT' && ae === Focus.cur;
      if (code === KEY.UP) return this.move(-1);
      if (code === KEY.DOWN) return this.move(1);
      if (code === KEY.LEFT || code === KEY.RIGHT) {
        if (editing) return true;   // cursor dentro do texto
        return this.move(code === KEY.RIGHT ? 1 : -1);
      }
      if (isBack(code)) {
        if (editing) { ae.blur(); return true; }   // 1º Voltar só fecha o teclado
        return false;                               // 2º Voltar sai da tela
      }
      return false;
    },
    row: function (parent, label, value) {
      var r = el('div', 's-row'); r.appendChild(el('b', '', label)); r.appendChild(document.createTextNode(value)); parent.appendChild(r);
    },
    btn: function (parent, fid, label, primary, action) {
      var b = el('div', 'btn focusable' + (primary ? ' btn-primary' : ''), label);
      b.setAttribute('data-fid', fid);
      b.setAttribute('role', 'button');
      b.setAttribute('aria-label', label);
      b._action = action; parent.appendChild(b); return b;
    },
    input: function (parent, fid, type, placeholder, value) {
      var i = el('input', 's-input focusable');
      i.id = fid; i.type = type; i.placeholder = placeholder || '';
      i.setAttribute('data-fid', fid);
      i.setAttribute('aria-label', placeholder || fid);
      i.setAttribute('autocapitalize', 'off');
      i.setAttribute('autocomplete', 'off');
      if (value) i.value = value;
      if (type === 'password') {
        var wrap = el('div', 'pass-wrap'), eye = el('div', 'pass-eye focusable');
        eye.setAttribute('data-fid', fid + '-eye');
        eye.setAttribute('role', 'button');
        eye.setAttribute('aria-label', 'Mostrar senha');
        wrap.appendChild(i); wrap.appendChild(eye);
        bindEyeToggle(eye, i);
        parent.appendChild(wrap);
      } else parent.appendChild(i);
      return i;
    },
    msg: function (text, isErr) { var m = $('s-msg'); if (m) { m.textContent = text; m.className = 's-msg' + (isErr ? ' error' : ''); } },
    render: function (keepFocus) {
      var self = this, fid = keepFocus && Focus.cur && Focus.cur.getAttribute ? Focus.cur.getAttribute('data-fid') : null;
      var c = $('settings-content');
      var keepEmail = $('s-email') ? $('s-email').value : '';
      c.innerHTML = '';
      c.appendChild(el('h1', 's-title', 'Configurações'));
      if (Demo.active) {
        var demoCard = el('div', 's-card');
        demoCard.appendChild(el('h2', '', 'Modo demonstração'));
        demoCard.appendChild(el('p', 's-text',
          'Você está vendo conteúdo de exemplo (filmes abertos e streams públicos de teste), ' +
          'sem nenhum provedor conectado. Para o uso real, conecte a fonte licenciada do seu próprio serviço.'));
        var demoBtns = el('div', 's-btns');
        this.btn(demoBtns, 's-demo-exit', 'Sair da demonstração', true, function () { logoutIptv(); });
        demoCard.appendChild(demoBtns);
        c.appendChild(demoCard);
      }

      // --- Plano Local x Premium
      var plan = el('div', 's-card focusable'); plan.setAttribute('data-fid', 's-plan'); plan.setAttribute('aria-label', 'Seu plano: ' + Sync.planLabel()); plan.appendChild(el('h2', '', 'Seu plano'));
      this.row(plan, 'Plano atual', Sync.planLabel());
      if (!Sync.isPremium() && Trial.label()) this.row(plan, 'Teste gratuito', Trial.label().replace('Teste gratuito: ', ''));
      plan.appendChild(el('p', 's-text',
        'Teste gratuito: 7 dias completos a partir do primeiro uso, registrados no servidor. Depois, o uso continua com o Premium. ' +
        'Premium (pago, 12 meses): progresso e favoritos sincronizam entre as suas TVs pela sua Conta Aura Premium. ' +
        'A ativação é feita pelo responsável no e-mail da sua Conta Aura Premium (ou com código de ativação). ' +
        'Na loja da LG, qualquer cobrança seguirá as regras de billing da LG.'));
      if (Sync.isPremium()) {
        var exp = Sync.entitlement && Sync.entitlement.expires_at;
        this.row(plan, 'Premium até', exp ? new Date(toMs(exp)).toLocaleDateString('pt-BR') : 'sem data de expiração');
        var daysLeft = Sync.premiumDaysLeft();
        if (daysLeft !== null && daysLeft <= 30) {
          plan.appendChild(el('p', 's-text warn', daysLeft <= 0
            ? 'Seu Premium vence hoje. Sem renovação, o app volta ao plano Local sem apagar nada desta TV.'
            : 'Seu Premium vence em ' + daysLeft + (daysLeft === 1 ? ' dia' : ' dias') + '. Sem renovação, o app volta ao plano Local sem apagar nada desta TV.'));
        }
      } else if (Sync.hasSession()) {
        plan.appendChild(el('p', 's-text', 'Sua Conta Aura Premium ainda não tem Premium ativo. Peça a ativação ao responsável informando o e-mail da conta, ou informe um código de ativação:'));
        var codeIn = this.input(plan, 's-code', 'text', 'Código de ativação');
        var codeBtns = el('div', 's-btns');
        this.btn(codeBtns, 's-redeem', 'Ativar Premium', true, function () { self.doRedeem(codeIn.value); });
        plan.appendChild(codeBtns);
      } else {
        plan.appendChild(el('p', 's-text', 'Para ativar o Premium, crie ou acesse sua Conta Aura Premium (opcional) abaixo e peça a ativação ao responsável informando o e-mail da conta.'));
      }
      c.appendChild(plan);

      // --- Conta Aura (Premium)
      var s = el('div', 's-card'); s.appendChild(el('h2', '', 'Conta Aura Premium (opcional)'));
      if (!Sync.configured()) {
        s.appendChild(el('p', 's-text', 'A sincronização Premium não está configurada neste pacote. O plano Local funciona normalmente, com os dados só nesta TV.'));
      } else if (!Sync.hasSession()) {
        s.appendChild(el('p', 's-text', (Sync.status === 'expired' ? 'Sua sessão expirou. ' : '') +
          'E-mail e senha criados aqui no app, só para sincronizar favoritos e progresso. Use a MESMA conta nas suas TVs. Não é a conta do seu serviço: URL, usuário e senha do serviço ficam só nesta TV.'));
        var em = this.input(s, 's-email', 'text', 'E-mail', keepEmail);
        var pw = this.input(s, 's-pass', 'password', 'Senha');
        em._onDone = function () { Focus.set(pw); };
        pw._onDone = function () { Focus.set(self.el.querySelector('[data-fid="s-login"]')); self.doAuth(false); };
        var sb = el('div', 's-btns');
        this.btn(sb, 's-login', 'Entrar', true, function () { self.doAuth(false); });
        this.btn(sb, 's-signup', 'Criar conta', false, function () { self.doAuth(true); });
        this.btn(sb, 's-recover', 'Esqueci a senha', false, function () { self.doRecover(); });
        s.appendChild(sb);
      } else {
        this.row(s, 'Conta', (Sync.session.user && Sync.session.user.email) || '—');
        this.row(s, 'Status', SYNC_LABELS[Sync.status] || Sync.status);
        if (Sync.lastError && (Sync.status === 'error' || Sync.status === 'offline')) this.row(s, 'Detalhe', Sync.lastError);
        if (Sync.isPremium()) {
          this.row(s, 'Pendências', String(Sync.pendingCount()));
          this.row(s, 'Última sincronização', Sync.lastSync ? new Date(Sync.lastSync).toLocaleTimeString('pt-BR') : '—');
          this.row(s, 'Esta TV', Sync.deviceName());
        }
        var sb2 = el('div', 's-btns');
        if (Sync.isPremium()) {
          this.btn(sb2, 's-sync-now', 'Sincronizar agora', true, function () {
            self.msg('Sincronizando…');
            Sync.flush(true).then(function () { return Sync.pullAll(true); }).then(function () {
              self.msg(''); Toast.show('Sincronização concluída'); self.render(true);
            });
          });
        }
        this.btn(sb2, 's-sync-out', 'Sair da conta', false, function () {
          Modal.show({title: 'Sair da Conta Aura Premium?', text: 'Os dados continuam salvos nesta TV. Sem Premium ativo, nada é enviado para a nuvem.',
            buttons: [{label: 'Sair', primary: true, action: function () { Sync.signOut(); self.render(false); }}, {label: 'Cancelar'}]});
        });
        this.btn(sb2, 's-delete-account', 'Excluir minha conta', false, function () {
          Modal.show({title: 'Excluir a Conta Aura Premium?', text: 'Isso apaga sua conta e os dados sincronizados na nuvem. Os dados desta TV permanecem. Esta ação não pode ser desfeita.',
            buttons: [{label: 'Excluir conta', primary: true, action: function () { self.doDeleteAccount(); }}, {label: 'Cancelar'}]});
        });
        s.appendChild(sb2);
      }
      var sm = el('p', 's-msg'); sm.id = 's-msg'; s.appendChild(sm);
      c.appendChild(s);

      // --- Perfis de exibição (Premium)
      var pf = el('div', 's-card'); pf.appendChild(el('h2', '', 'Perfis'));
      if (Sync.isPremium()) {
        var cur = ViewerProfiles.current();
        this.row(pf, 'Perfil atual', cur.name);
        pf.appendChild(el('p', 's-text',
          'Até 3 perfis por conta Premium, cada um com favoritos, Continuar assistindo e episódios assistidos próprios. ' +
          'Os dados que já existiam são o perfil Principal.'));
        var pmsg = ViewerProfiles.serverMessage();
        if (pmsg) pf.appendChild(el('p', 's-text warn', pmsg));
        var pfb = el('div', 's-btns');
        this.btn(pfb, 's-profiles-switch', 'Trocar de perfil', true, function () { Screens.show('profiles', {mode: 'choose'}); });
        this.btn(pfb, 's-profiles-manage', 'Gerenciar perfis', false, function () { Screens.show('profiles', {mode: 'manage'}); });
        pf.appendChild(pfb);
      } else {
        pf.appendChild(el('p', 's-text',
          'Com o Premium ativo, até 3 pessoas usam a mesma conta, cada uma com favoritos e Continuar assistindo próprios. ' +
          'No plano Local é um perfil só, nesta TV.'));
      }
      c.appendChild(pf);

      // --- Provedores salvos
      var a = el('div', 's-card'); a.appendChild(el('h2', '', 'Meu serviço'));
      var cr = Xtream.creds, ui = Xtream.userInfo || {};
      if (cr) {
        this.row(a, 'Servidor', hostOf(cr.server));
        this.row(a, 'Usuário', cr.username);
        if (/^http:\/\//i.test(cr.server)) {
          a.appendChild(el('p', 's-text warn', 'Este servidor usa HTTP sem criptografia: usuário e senha trafegam sem proteção nesta rede.'));
        }
        if (ui.status) this.row(a, 'Situação', ui.status === 'Active' ? 'Ativa' : str(ui.status));
        if (ui.exp_date && +ui.exp_date > 0) this.row(a, 'Validade', new Date(+ui.exp_date * 1000).toLocaleDateString('pt-BR'));
        else if (ui.status) this.row(a, 'Validade', 'Sem data de expiração informada');
        if (ui.max_connections) this.row(a, 'Conexões', str(ui.active_cons || 0) + ' em uso de ' + ui.max_connections);
      }
      var ab = el('div', 's-btns');
      this.btn(ab, 's-provider-out', 'Sair / trocar de serviço', false, function () {
        Modal.show({title: 'Sair / trocar de serviço?', text: 'Isso apaga a URL, o usuário e a senha do serviço salvos nesta TV e volta para a tela Conectar meu serviço. Progresso e favoritos ficam guardados.',
          buttons: [{label: 'Sair e apagar dados do serviço', primary: true, action: logoutIptv}, {label: 'Cancelar'}]});
      });
      a.appendChild(ab);
      c.appendChild(a);

      // --- Controle parental
      var pc = el('div', 's-card'); pc.appendChild(el('h2', '', 'Controle parental'));
      if (!Parental.hasPin()) {
        pc.appendChild(el('p', 's-text', 'Defina um PIN para ocultar categorias adultas do serviço. O PIN fica só nesta TV.'));
        var pinNew = this.input(pc, 's-pin-new', 'password', 'Novo PIN (4 a 8 dígitos)');
        var pinBtns = el('div', 's-btns');
        this.btn(pinBtns, 's-pin-set', 'Definir PIN', true, function () { self.doSetPin(pinNew.value); });
        pc.appendChild(pinBtns);
      } else {
        this.row(pc, 'Categorias adultas', Parental.filtering() ? 'Ocultas' : (Parental.hideAdult() ? 'Visíveis (desbloqueado)' : 'Visíveis'));
        var pinIn = this.input(pc, 's-pin', 'password', 'PIN');
        var pBtns = el('div', 's-btns');
        if (Parental.unlocked) {
          this.btn(pBtns, 's-pin-lock', 'Bloquear agora', true, function () {
            Parental.unlocked = false; Parental.dirty = true;
            Catalog.invalidateCats();
            Toast.show('Categorias adultas ocultas');
            self.render(false);
          });
        } else {
          this.btn(pBtns, 's-pin-unlock', 'Desbloquear', true, function () { self.doUnlock(pinIn.value); });
        }
        this.btn(pBtns, 's-pin-hide', Parental.hideAdult() ? 'Não ocultar adultas' : 'Ocultar adultas', false, function () {
          if (!Parental.unlocked && !Parental.checkPin(pinIn.value)) { self.msg('Informe o PIN para alterar.', true); return; }
          Parental.setHideAdult(!Parental.hideAdult());
          Catalog.invalidateCats();
          self.render(false);
        });
        this.btn(pBtns, 's-pin-remove', 'Remover PIN', false, function () {
          if (!Parental.checkPin(pinIn.value)) { self.msg('PIN incorreto.', true); return; }
          Parental.removePin();
          Catalog.invalidateCats();
          Toast.show('PIN removido');
          self.render(false);
        });
        pc.appendChild(pBtns);
      }
      c.appendChild(pc);

      // --- Armazenamento
      var st = el('div', 's-card'); st.appendChild(el('h2', '', 'Armazenamento'));
      st.appendChild(el('p', 's-text', 'O catálogo fica em cache por até 6 horas. Limpe se o serviço adicionou categorias novas.'));
      var stb = el('div', 's-btns');
      this.btn(stb, 's-cache', 'Limpar cache do catálogo', false, function () {
        Catalog.clearPersisted(); Catalog.reset();
        Home.loadCats(false);
        Toast.show('Cache do catálogo limpo');
      });
      this.btn(stb, 's-test-conn', 'Testar conexão do serviço', false, function () {
        if (Demo.active) { Toast.show('Demonstração ativa: nenhum serviço conectado.'); return; }
        if (!Xtream.creds) { Toast.show('Nenhum serviço conectado.'); return; }
        self.msg('Testando conexão…');
        Xtream.authenticate(Xtream.creds).then(function (ui) {
          Xtream.userInfo = ui;
          self.msg('Conexão OK: serviço respondeu e a conta está ativa.');
          Toast.show('Conexão do serviço OK');
        }, function (err) {
          self.msg('Falha na conexão: ' + errMsg(err), true);
        });
      });
      this.btn(stb, 's-fav-sort', 'Favoritos: ' + (LS.get('fav_sort', 'recent') === 'name' ? 'ordem alfabética' : 'mais recentes'), false, function () {
        var next = LS.get('fav_sort', 'recent') === 'name' ? 'recent' : 'name';
        LS.set('fav_sort', next);
        Toast.show(next === 'name' ? 'Favoritos em ordem alfabética' : 'Favoritos por mais recentes');
        Bus.emit('data-changed');
        self.render(true);
      });
      st.appendChild(stb);
      c.appendChild(st);

      // --- Reprodução
      var rp = el('div', 's-card'); rp.appendChild(el('h2', '', 'Reprodução'));
      rp.appendChild(el('p', 's-text',
        'Próximo episódio automático: o aviso aparece faltando 2 minutos para o episódio acabar. ' +
        'Escolha em quantos segundos ele passa sozinho para o próximo, sem esperar os créditos terminarem — ' +
        'ou só ao terminar o episódio. Durante a contagem dá para pular na hora ou continuar assistindo. ' +
        'Vale só nesta TV.'));
      var rpb = el('div', 's-btns'), nextEpCur = NextEpPrefs.get();
      NextEpPrefs.CHOICES.forEach(function (choice) {
        var value = choice[0], selected = value === nextEpCur;
        var b = self.btn(rpb, 's-next-ep-' + value,
          'Próximo episódio automático: ' + choice[1] + (selected ? ' (atual)' : ''), selected, function () {
            NextEpPrefs.set(value);
            Toast.show('Próximo episódio automático: ' + NextEpPrefs.label());
            self.render(true);
          });
        b.setAttribute('aria-label', 'Próximo episódio automático: ' + choice[1] + (selected ? ', opção atual' : ''));
      });
      rp.appendChild(rpb);
      c.appendChild(rp);

      // --- Legendas
      var lg = el('div', 's-card'); lg.appendChild(el('h2', '', 'Legendas'));
      var sp = SubPrefs.get();
      lg.appendChild(el('p', 's-text',
        'Valem para o perfil atual nesta TV, quando o conteúdo traz faixas de legenda. ' +
        'A faixa de áudio e legenda escolhida no player fica lembrada por título.'));
      var lgb = el('div', 's-btns');
      this.btn(lgb, 's-sub-enabled', 'Legenda ao reproduzir: ' + (sp.enabled ? 'ligada' : 'desligada'), false, function () {
        SubPrefs.set({enabled: !SubPrefs.get().enabled});
        Player.applyTrackPrefs();
        self.render(true);
      });
      this.btn(lgb, 's-sub-lang', 'Idioma preferido: ' + SubPrefs.langLabel(), false, function () {
        SubPrefs.cycleLang();
        Player.applyTrackPrefs();
        self.render(true);
      });
      this.btn(lgb, 's-sub-size', 'Tamanho da legenda: ' + SubPrefs.sizeLabel(), false, function () {
        SubPrefs.cycleSize();
        Player.applySubtitleStyle();
        self.render(true);
      });
      this.btn(lgb, 's-sub-bg', 'Fundo da legenda: ' + (sp.bg ? 'com fundo' : 'sem fundo'), false, function () {
        SubPrefs.set({bg: !SubPrefs.get().bg});
        Player.applySubtitleStyle();
        self.render(true);
      });
      lg.appendChild(lgb);
      c.appendChild(lg);

      // --- Abertura
      var op = el('div', 's-card'); op.appendChild(el('h2', '', 'Abertura'));
      op.appendChild(el('p', 's-text', 'Som curto e original ao abrir o aplicativo. Não pesa: é gerado na hora, sem arquivo.'));
      var opb = el('div', 's-btns');
      this.btn(opb, 's-startup-sound', 'Som de abertura: ' + (StartupSound.enabled() ? 'ligado' : 'desligado'), false, function () {
        StartupSound.setEnabled(!StartupSound.enabled());
        Toast.show(StartupSound.enabled() ? 'Som de abertura ligado' : 'Som de abertura desligado');
        self.render(true);
      });
      op.appendChild(opb);
      c.appendChild(op);

      // --- Privacidade
      var pv = el('div', 's-card'); pv.appendChild(el('h2', '', 'Privacidade'));
      pv.appendChild(el('p', 's-text',
        'O Aura Player não fornece conteúdo, listas nem assinaturas. No plano Local, seus dados ficam só nesta TV. ' +
        'No Premium, progresso e favoritos são sincronizados na sua Conta Aura Premium.'));
      var pvb = el('div', 's-btns');
      this.btn(pvb, 's-privacy', 'Ler a política de privacidade', false, function () { Screens.show('privacy'); });
      pv.appendChild(pvb);
      c.appendChild(pv);

      // --- Suporte
      if (Support.email()) {
        var support = el('div', 's-card'); support.appendChild(el('h2', '', 'Suporte e sugestões'));
        this.row(support, 'E-mail', Support.email());
        support.appendChild(el('p', 's-text', 'Problemas no aplicativo ou ideias de melhoria? Fale com a gente.'));
        var supportButtons = el('div', 's-btns');
        this.btn(supportButtons, 's-support', 'Como entrar em contato', false, function () { Support.show(); });
        support.appendChild(supportButtons); c.appendChild(support);
      }

      // --- Sobre
      var ab2 = el('div', 's-card'); ab2.appendChild(el('h2', '', 'Sobre'));
      var aboutLogo = document.createElement('img'); aboutLogo.src = 'assets/aura-play-mark.png';
      aboutLogo.className = 'about-brand-logo'; aboutLogo.alt = 'Aura Player'; ab2.appendChild(aboutLogo);
      this.row(ab2, 'Versão', APP_VERSION);
      var ua = navigator.userAgent || '', chrome = /Chrome\/(\d+)/.exec(ua), webos = /Web0S|webOS/i.test(ua);
      this.row(ab2, 'Plataforma', (webos ? 'LG webOS' : 'Navegador') + (chrome ? ' · Chromium ' + chrome[1] : ''));
      c.appendChild(ab2);

      var e = fid ? this.el.querySelector('[data-fid="' + fid + '"]') : null;
      if (e && isFocusable(e)) Focus.set(e);
      else { c.scrollTop = 0; Focus.first(c); }
    },
    doAuth: function (signup) {
      var self = this;
      if (this.busy) return;
      var email = str($('s-email').value).replace(/^\s+|\s+$/g, ''), pw = str($('s-pass').value);
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { this.msg('Informe um e-mail válido.', true); Focus.set($('s-email')); return; }
      if (pw.length < 6) { this.msg('A senha precisa ter pelo menos 6 caracteres.', true); Focus.set($('s-pass')); return; }
      this.busy = true;
      this.msg(signup ? 'Criando conta…' : 'Entrando…');
      var p = signup ? Sync.signUp(email, pw) : Sync.signIn(email, pw).then(function () { return 'ok'; });
      p.then(function (res) {
        self.busy = false;
        if (res === 'confirm') { self.msg('Conta criada. Confirme o e-mail enviado e depois toque em "Entrar".'); return; }
        Toast.show(Sync.isPremium() ? 'Premium ativo — sincronizando' : 'Conta conectada (plano Local)');
        self.render(false);
        Bus.emit('data-changed');
      }, function (err) {
        self.busy = false;
        Log.warn('Falha na autenticação da conta Aura', err);
        self.msg(authErrMsg(err), true);
      });
    },
    doRecover: function () {
      var self = this;
      var email = str($('s-email').value).replace(/^\s+|\s+$/g, '');
      if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) { this.msg('Informe seu e-mail para recuperar a senha.', true); Focus.set($('s-email')); return; }
      this.msg('Enviando e-mail de recuperação…');
      Sync.resetPassword(email).then(function () {
        self.msg('Se o e-mail tiver conta, você receberá um link para redefinir a senha.');
      }, function (err) { self.msg(authErrMsg(err), true); });
    },
    doRedeem: function (code) {
      var self = this;
      code = str(code).replace(/^\s+|\s+$/g, '');
      if (!code) { this.msg('Informe o código de ativação.', true); return; }
      if (this.busy) return;
      this.busy = true;
      this.msg('Ativando Premium…');
      Sync.redeemCode(code).then(function () {
        self.busy = false;
        if (Sync.isPremium()) { Toast.show('Premium ativado! Seus dados serão sincronizados.'); self.render(false); Bus.emit('data-changed'); }
        else self.msg('Código aceito, mas a assinatura não apareceu ativa. Tente entrar novamente.', true);
      }, function (err) {
        self.busy = false;
        Log.warn('Falha ao ativar Premium', err);
        self.msg(authErrMsg(err), true);
      });
    },
    doDeleteAccount: function () {
      var self = this;
      this.msg('Excluindo conta…');
      Sync.deleteAccount().then(function () {
        Toast.show('Conta excluída. Você continua no plano Local.');
        self.render(false);
      }, function (err) {
        Log.warn('Falha ao excluir conta', err);
        self.msg('Não foi possível excluir agora. ' + authErrMsg(err), true);
      });
    },
    doSetPin: function (pin) {
      pin = str(pin).replace(/\s+/g, '');
      if (!/^\d{4,8}$/.test(pin)) { this.msg('O PIN deve ter de 4 a 8 dígitos.', true); return; }
      Parental.setPin(pin);
      Parental.unlocked = false;
      Catalog.invalidateCats();
      Toast.show('PIN definido — categorias adultas ocultas');
      this.render(false);
    },
    doUnlock: function (pin) {
      if (!Parental.checkPin(str(pin).replace(/\s+/g, ''))) { this.msg('PIN incorreto.', true); return; }
      Parental.unlocked = true; Parental.dirty = true;
      Catalog.invalidateCats();
      Toast.show('Desbloqueado até bloquear de novo ou fechar o app');
      this.render(false);
    }
  };

  // =========================================================================
  // PRIVACIDADE — texto dentro do app (versão pública em docs/privacidade.html)
  // =========================================================================
  var Privacy = {
    el: null,
    init: function () { this.el = $('screen-privacy'); },
    onShow: function () {
      var c = $('privacy-content');
      c.innerHTML = '';
      c.appendChild(el('h1', 's-title', 'Política de privacidade'));
      var blocks = [
        ['Player neutro', 'O Aura Player é apenas um reprodutor de mídia. Ele não fornece conteúdo, canais, filmes, séries, listas nem assinaturas. Você conecta a fonte do seu próprio provedor licenciado e é responsável por ter direitos sobre o conteúdo que acessa.'],
        ['Plano Local (grátis)', 'Sem Premium ativo, nenhum dado é enviado para a nuvem. Ficam somente nesta TV: serviços salvos (URL, usuário e senha fornecidos por quem vende o serviço), progresso de reprodução, favoritos, PIN parental e caches do catálogo.'],
        ['Credenciais do meu serviço', 'A URL, usuário e senha do seu serviço ficam guardados no armazenamento local da TV e são enviados somente ao servidor que você informou, para autenticar e reproduzir. Se esse servidor usa HTTP sem criptografia, as credenciais trafegam sem proteção na rede; o app avisa quando isso acontece.'],
        ['Plano Premium (pago)', 'Com o Premium ativo, sincronizamos na sua Conta Aura Premium: e-mail da conta, progresso de reprodução e favoritos separados por perfil de exibição (nome e cor do perfil, até 3 por conta) e um identificador aleatório desta TV. Não enviamos a senha do seu serviço. A sincronização só acontece com assinatura ativa verificada no servidor.'],
        ['Exclusão', 'Você pode excluir sua Conta Aura Premium em Configurações, o que apaga a conta e os dados sincronizados na nuvem. Para apagar os dados locais, exclua os serviços salvos ou desinstale o app.'],
        ['Contato', 'Dúvidas sobre privacidade: ' + (Support.email() || 'use o contato de suporte indicado na loja do aplicativo') + '. Política pública: aura-player-alpha.vercel.app/privacidade.html']
      ];
      for (var i = 0; i < blocks.length; i++) {
        var card = el('div', 's-card');
        card.appendChild(el('h2', '', blocks[i][0]));
        card.appendChild(el('p', 's-text', blocks[i][1]));
        c.appendChild(card);
      }
      var btns = el('div', 's-btns');
      var back = el('div', 'btn btn-primary focusable', 'Voltar');
      back.setAttribute('data-fid', 'pv-back');
      back.setAttribute('role', 'button');
      back._action = function () { Screens.back(); };
      btns.appendChild(back);
      c.appendChild(btns);
      c.scrollTop = 0;
      Focus.set(back);
    }
  };

  // =========================================================================
  // Ações globais
  // =========================================================================
  function logoutIptv() {
    Store.flushNow();
    if (Demo.active) { Demo.exit(); return; }
    // Trocar de serviço não desloga a Conta Aura Premium.
    Sync.selectAccount(null);
    LS.del('iptv_creds');
    LS.del('last_login');
    LS.del('profiles');
    LS.del('active_profile_id');
    Xtream.setCreds(null);
    Xtream.userInfo = null;
    Catalog.reset();
    Screens.replace('login');
  }
  function exitApp() {
    if (Player.active()) Player.saveProgress(true);
    Store.flushNow();
    var closed = false;
    function doClose() { if (closed) return; closed = true; try { window.close(); } catch (e) { Log.warn('window.close falhou', e); } }
    Sync.flush(true).then(doClose, doClose);
    setTimeout(doClose, 1500);
  }
  function askExit() {
    Modal.show({title: 'Sair do Aura Player?', buttons: [{label: 'Sair', primary: true, action: exitApp}, {label: 'Cancelar'}]});
  }
  function validateSession() {
    if (Demo.active) return;
    var creds = Xtream.creds;
    Xtream.authenticate(creds).then(function (ui) {
      if (Xtream.creds !== creds) return;
      Xtream.userInfo = ui;
      ExpiryNotice.check();
    }, function (err) {
      if (Xtream.creds !== creds) return;
      Log.warn('Validação da sessão do serviço', err);
      if (err.code === 'auth' || err.code === 'account') {
        Modal.show({title: 'Meu serviço', text: errMsg(err) + ' Conecte-se novamente.', buttons: [{label: 'Sair e apagar dados do serviço', primary: true, action: logoutIptv}],
          onCancel: logoutIptv});
      } else {
        Toast.show('Não foi possível verificar o provedor agora. ' + errMsg(err), 4500);
      }
    });
  }

  // =========================================================================
  // Teclado global — um único ponto de despacho por contexto
  // =========================================================================
  var booting = true;
  function handleKey(code) {
    if (booting) return true;
    if (Modal.open) return Modal.onKey(code);
    var c = Screens.top();
    if (!c) return false;
    if (c.onKey && c.onKey(code)) return true;
    var dir = DIRS[code];
    if (dir) { Focus.move(dir, (c.scope && c.scope()) || c.el); return true; }
    if (code === KEY.ENTER) { activate(Focus.cur); return true; }
    if (isBack(code)) { if (c.onBack) c.onBack(); else if (!Screens.back()) askExit(); return true; }
    return false;
  }
  function onKeyDown(ev) {
    var code = ev.keyCode, ae = document.activeElement;
    if (ae && (ae.tagName === 'INPUT' || ae.tagName === 'TEXTAREA')) {
      if (ae.id === 'search-input' && code === KEY.RIGHT && ae.value && ae.selectionStart === ae.value.length && ae.selectionEnd === ae.value.length) {
        ev.preventDefault(); ae.blur(); handleKey(code); return;
      }
      // Com o teclado virtual aberto, só tratamos Enter/Voltar/Cima/Baixo.
      if (code === KEY.ENTER || code === KEY.BACK || code === KEY.ESC || code === KEY.UP || code === KEY.DOWN) {
        ev.preventDefault();
        if (Focus.cur !== ae && findFocusable(ae)) Focus.set(ae, {noScroll: true});
        ae.blur();
        if (code === KEY.ENTER && ae._onDone) ae._onDone();
        else if (code === KEY.UP || code === KEY.DOWN || code === KEY.BACK || code === KEY.ESC) handleKey(code);
      }
      return;
    }
    if (handleKey(code)) { ev.preventDefault(); ev.stopPropagation(); }
  }

  // Magic Remote (ponteiro): passar por cima foca, clicar ativa.
  function onMouseOver(ev) {
    if (booting) return;
    var t = findFocusable(ev.target);
    if (!t || t === Focus.cur) return;
    var root = Modal.open ? $('modal') : (Screens.top() && Screens.top().el);
    if (root && root.contains(t) && isFocusable(t)) Focus.set(t, {noScroll: true});
  }
  function onClick(ev) {
    if (booting) return;
    var t = findFocusable(ev.target);
    if (!t || t.tagName === 'INPUT') return;
    var root = Modal.open ? $('modal') : (Screens.top() && Screens.top().el);
    if (root && root.contains(t)) { Focus.set(t, {noScroll: true}); activate(t); }
  }

  // =========================================================================
  // Inicialização
  // =========================================================================
  function init() {
    applyScale();
    window.addEventListener('resize', applyScale);
    window.onerror = function (msg, src, line) { Log.error('Erro não tratado: ' + msg + ' (linha ' + line + ')'); };

    var creds = LS.get('iptv_creds', null);
    if (creds && creds.server && creds.username && creds.password) {
      Xtream.setCreds(creds);
    }
    Sync.init();

    Login.init(); Home.init(); Detail.init(); Player.init(); Settings.init(); Privacy.init(); ProfileScreen.init();
    Screens.reg('login', Login); Screens.reg('home', Home); Screens.reg('detail', Detail);
    Screens.reg('player', Player); Screens.reg('settings', Settings); Screens.reg('privacy', Privacy);
    Screens.reg('profiles', ProfileScreen);
    TrialScreen.init(); Screens.reg('trial', TrialScreen);

    document.addEventListener('keydown', onKeyDown, true);
    document.addEventListener('mouseover', onMouseOver, false);
    document.addEventListener('click', onClick, false);

    // Ciclo de vida: ao ir para segundo plano, salva e sincroniza.
    document.addEventListener('visibilitychange', function () {
      if (document.hidden) {
        if (Player.active()) { Player.saveProgress(true); try { if (!Player.v.paused) Player.v.pause(); } catch (e) { Log.warn('pause ao ocultar', e); } }
        Store.flushNow();
        Sync.flush(true);
      } else if (Sync.active()) {
        Sync.pullAll();
      }
    });
    window.addEventListener('beforeunload', function () { if (Player.active()) Player.saveProgress(false); Store.flushNow(); });
    window.addEventListener('online', function () { if (Sync.active()) Sync.flush(true); });

    // Abertura com logo visível por ~1,4 s (som original junto); o app já
    // monta atrás dela e nenhuma tecla fica presa depois disso.
    setTimeout(function () { booting = false; $('boot').classList.add('hidden'); }, 1400);

    // Apenas a marca da tela inicial anima; catálogo e controle não esperam.
    document.body.classList.add('startup-motion');
    setTimeout(function () { document.body.classList.remove('startup-motion'); }, 800);

    if (Xtream.creds) {
      // Premium ativo: "Quem está assistindo?" ao abrir. Local: direto ao Início.
      if (Sync.isPremium()) Screens.replace('profiles', {mode: 'choose', fromBoot: true});
      else Screens.replace('home');
      validateSession();   // uma validação por abertura, sem bloquear a interface
    } else {
      Screens.replace('login');
    }
    Trial.init();
    StartupSound.play();
    // Premium revalida no servidor a cada abertura (Sync.init/selectAccount).
    var daysLeft = Sync.premiumDaysLeft();
    if (daysLeft !== null && daysLeft <= 30) {
      var today = new Date().toISOString().slice(0, 10);
      if (LS.get('premium_expiry_notice_day', '') !== today) {
        LS.set('premium_expiry_notice_day', today);
        setTimeout(function () {
          Toast.show(daysLeft <= 0 ? 'Seu Premium vence hoje. Sem renovação, volta ao Local sem apagar nada.'
            : 'Seu Premium vence em ' + daysLeft + (daysLeft === 1 ? ' dia' : ' dias') + '.', 6000);
        }, 1200);
      }
    }
    Log.info('Aura Player ' + APP_VERSION + ' iniciado');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
