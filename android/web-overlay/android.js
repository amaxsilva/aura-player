/* Aura Player Android — camada só do APK (nunca entra no pacote LG).
   - Layout fluido em 100% da viewport real (sem palco fixo escalado).
   - Menu mobile portrait estreito: 5 itens primários + folha "Mais"
     (Buscar/Favoritos/Perfis/Configurações); trilho lateral no largo/TV.
   - Botão Voltar com máquina de estados previsível no celular/tablet.
   - Player nativo Media3: o <video> vira proxy da ponte AuraAndroid,
     mantendo OSD/progresso/próximo episódio/zapping da base web.
   - Gestos de toque com supressão de clique após arrastar. */
(function () {
  'use strict';

  function isTv() {
    if (/[?&]tv=1/.test(location.search)) return true;
    try { return !!(window.AuraAndroid && AuraAndroid.isTv()); } catch (e) { return false; }
  }
  function bridge() {
    return (window.AuraAndroid && AuraAndroid.playerLoad) ? window.AuraAndroid : null;
  }
  function app() { return window.__AuraApp || null; }

  var playerActive = false;
  var inputFocused = false;
  var sheetOpen = false;

  function portraitMode() { return !isTv() && !playerActive; }
  function narrowPortrait() {
    return portraitMode() && viewport().w < 700;
  }

  function viewport() {
    var vv = window.visualViewport;
    return {
      w: Math.round((vv && vv.width) || window.innerWidth || 1920),
      h: Math.round((vv && vv.height) || window.innerHeight || 1080)
    };
  }

  function cardZoom(w) {
    var pad = portraitMode()
      ? Math.max(16, Math.min(40, w * 0.045))
      : Math.max(16, Math.min(80, w * 0.04));
    var rail = portraitMode() ? (w >= 700 ? 92 : 0)
      : Math.max(64, Math.min(110, w * 0.058));
    var avail = Math.max(240, w - rail - 2 * pad);
    var cols = Math.max(3, Math.min(8, Math.round(avail / 150)));
    var zoom = avail / (cols * 218 - 22 + 36);
    return Math.round(zoom * 1000) / 1000;
  }

  function classify() {
    var vp = viewport(), w = vp.w, h = vp.h;
    var root = document.documentElement;
    root.style.setProperty('--app-w', w + 'px');
    root.style.setProperty('--app-h', h + 'px');
    var cz = cardZoom(w);
    root.style.setProperty('--card-zoom', String(cz));
    // v5: a grade usa zoom menor só no portrait (~0,8×) para caberem
    // 2 fileiras legíveis; fileiras e TV mantêm o zoom cheio.
    root.style.setProperty('--grid-zoom',
      String(portraitMode() ? Math.round(cz * 0.8 * 1000) / 1000 : cz));
    root.classList.toggle('and-player', playerActive);

    var cls = 'and-tv';
    if (!isTv()) cls = Math.min(w, h) <= 500 ? 'and-phone' : 'and-tablet';
    var body = document.body;
    body.classList.remove('and-tv', 'and-tablet', 'and-phone');
    body.classList.add(cls);
    body.classList.toggle('and-portrait', portraitMode());
    body.classList.toggle('and-player', playerActive);
    body.classList.toggle('and-wide', w >= 700);
    body.classList.toggle('and-short', h < 620);
    body.classList.toggle('and-keyboard', inputFocused && portraitMode());
    if ('ontouchstart' in window) body.classList.add('and-touch');
    if (!narrowPortrait() && sheetOpen) closeSheet();

    var appEl = document.getElementById('app');
    if (appEl) {
      appEl.style.left = '0px';
      appEl.style.top = '0px';
      appEl.style.webkitTransform = 'none';
      appEl.style.transform = 'none';
    }
    updateMenuState();
  }

  // =====================================================================
  // Menu mobile: primários + "Mais"; favoritos locais vs sincronizados
  // =====================================================================
  function premiumActive() {
    var a = app();
    try { return !!(a && a.Sync && a.Sync.isPremium && a.Sync.isPremium()); }
    catch (e) { return false; }
  }

  function navItem(section) {
    return document.querySelector('.nav-item[data-section="' + section + '"]');
  }

  function buildMoreMenu() {
    var bottom = document.querySelector('#sidebar .nav-bottom');
    if (!bottom || document.getElementById('nav-more')) return;
    var more = document.createElement('div');
    more.className = 'nav-item and-more-item';
    more.id = 'nav-more';
    more.setAttribute('data-section', 'more');
    more.setAttribute('role', 'button');
    more.setAttribute('aria-label', 'Mais opções');
    more.innerHTML = '<svg viewBox="0 0 24 24"><circle cx="5" cy="12" r="2" fill="currentColor"/>' +
      '<circle cx="12" cy="12" r="2" fill="currentColor"/><circle cx="19" cy="12" r="2" fill="currentColor"/></svg>' +
      '<span class="lbl">Mais</span><i class="and-more-dot"></i>';
    bottom.appendChild(more);

    var sheet = document.createElement('div');
    sheet.id = 'and-more-sheet';
    sheet.className = 'hidden';
    sheet.innerHTML =
      '<div class="and-sheet-backdrop"></div>' +
      '<div class="and-sheet-panel" role="dialog" aria-label="Mais opções">' +
      '<div class="and-sheet-title">Mais</div>' +
      sheetBtn('search', 'Buscar', 'Filmes, séries e canais') +
      sheetBtn('fav', 'Favoritos', '') +
      sheetBtn('profiles', 'Perfis', 'Quem está assistindo') +
      sheetBtn('settings', 'Configurações', 'Conta, serviço e legendas') +
      '</div>';
    document.body.appendChild(sheet);

    function sheetBtn(section, label, sub) {
      return '<div class="and-sheet-btn" data-go="' + section + '" role="button">' +
        '<span class="and-sheet-label">' + label + '</span>' +
        '<span class="and-sheet-sub" data-sub="' + section + '">' + sub + '</span></div>';
    }

    more.addEventListener('click', function (ev) {
      ev.preventDefault(); ev.stopPropagation();
      sheetOpen ? closeSheet() : openSheet();
    });
    sheet.querySelector('.and-sheet-backdrop').addEventListener('click', closeSheet);
    var btns = sheet.querySelectorAll('.and-sheet-btn');
    for (var i = 0; i < btns.length; i++) {
      (function (btn) {
        btn.addEventListener('click', function (ev) {
          ev.preventDefault(); ev.stopPropagation();
          var section = btn.getAttribute('data-go');
          closeSheet();
          var target = navItem(section);
          if (target && target._action) target._action();
          else if (target) target.click();
          setTimeout(classify, 60);
        });
      })(btns[i]);
    }
  }

  function openSheet() {
    var sheet = document.getElementById('and-more-sheet');
    if (!sheet) return;
    // Perfis só aparece com Premium (mesma regra do item do menu).
    var profiles = navItem('profiles');
    var btn = sheet.querySelector('[data-go="profiles"]');
    if (btn) btn.style.display = (profiles && !profiles.classList.contains('hidden')) ? '' : 'none';
    updateMenuState();
    sheet.classList.remove('hidden');
    sheetOpen = true;
  }
  function closeSheet() {
    var sheet = document.getElementById('and-more-sheet');
    if (sheet) sheet.classList.add('hidden');
    sheetOpen = false;
  }

  function buildFavHint() {
    var gridCol = document.getElementById('grid-col');
    if (!gridCol || document.getElementById('and-fav-hint')) return;
    var hint = document.createElement('div');
    hint.id = 'and-fav-hint';
    hint.className = 'hidden';
    gridCol.appendChild(hint);
  }

  function updateMenuState() {
    var a = app();
    var section = a && a.Home ? a.Home.section : null;
    var topName = a && a.Screens && a.Screens.top() ? a.Screens.top().name : null;
    var more = document.getElementById('nav-more');
    if (more) {
      var secondary = section === 'fav' || (a && a.Home && a.Home.globalSearch) ||
        topName === 'settings' || topName === 'profiles' || topName === 'privacy';
      more.classList.toggle('active', !!secondary && topName === 'home' || topName === 'settings' || topName === 'profiles');
    }
    var favSub = document.querySelector('.and-sheet-sub[data-sub="fav"]');
    if (favSub) {
      favSub.textContent = premiumActive()
        ? 'Sincronizados com a Conta Aura Premium'
        : 'Só neste aparelho (sem Premium)';
    }
    var hint = document.getElementById('and-fav-hint');
    if (hint) {
      var show = portraitMode() && topName === 'home' && section === 'fav';
      hint.classList.toggle('hidden', !show);
      if (show) {
        hint.textContent = premiumActive()
          ? 'Favoritos e progresso sincronizados com a Conta Aura Premium.'
          : 'Favoritos e progresso só neste aparelho. Para acompanhar entre TV e celular, entre na Conta Aura com Premium ativo.';
      }
    }
    // Busca global: a base não marca o item Buscar como ativo no trilho.
    var searching = topName === 'home' && a && a.Home && a.Home.globalSearch;
    var searchItem = document.querySelector('.nav-item[data-section="search"]');
    if (searchItem) searchItem.classList.toggle('active', !!searching);
    if (searching) {
      var items = document.querySelectorAll('#sidebar .nav-item.active');
      for (var i = 0; i < items.length; i++) {
        if (items[i] !== searchItem && items[i].id !== 'nav-more') {
          items[i].classList.remove('active');
        }
      }
    }
    document.body.classList.toggle('and-fav-section', section === 'fav');
  }

  // =====================================================================
  // Player nativo Media3 via proxy do <video>
  // =====================================================================
  function installNativePlayerProxy() {
    var b = bridge();
    var v = document.getElementById('video');
    if (!b || !v) return; // sem ponte (QA web): mantém o <video> HTML5
    document.body.classList.add('and-native-player');

    var st = {
      src: '', position: 0, duration: NaN, buffered: 0,
      paused: true, seeking: false, ended: false, error: null, wantPlay: false
    };
    var audioTracks = [], textTracks = [];
    var trackListeners = [];
    var subtitleTimer = null;
    function selectSubtitle(index) {
      if (isTv()) { b.playerSelectSubtitle(index); return; }
      // A base desmarca a faixa antiga antes de marcar a nova. Envia
      // somente o resultado final dessa operação ao Media3.
      clearTimeout(subtitleTimer);
      subtitleTimer = setTimeout(function () { subtitleTimer = null; b.playerSelectSubtitle(index); }, 0);
    }
    [audioTracks, textTracks].forEach(function (list) {
      list.addEventListener = function (ev, fn) { if (ev === 'addtrack') trackListeners.push(fn); };
      list.removeEventListener = function () {};
    });

    function dispatch(type) {
      var e;
      try { e = new Event(type); } catch (err) {
        e = document.createEvent('Event'); e.initEvent(type, false, false);
      }
      v.dispatchEvent(e);
    }

    function makeTrack(t, kind, index) {
      var track = {kind: kind, language: t.language || '', label: t.label || '',
                   _selected: !!t.selected, _index: index};
      if (kind === 'subtitles') {
        Object.defineProperty(track, 'mode', {
          get: function () { return track._selected ? 'showing' : 'disabled'; },
          set: function (mode) {
            if (!isTv() && (mode === 'showing') === track._selected) return;
            if (mode === 'showing') selectSubtitle(track._index);
            else if (track._selected) selectSubtitle(-1);
          }
        });
      } else {
        Object.defineProperty(track, 'enabled', {
          get: function () { return track._selected; },
          set: function (on) { if (on && (isTv() || !track._selected)) b.playerSelectAudio(track._index); }
        });
      }
      return track;
    }

    function rebuildTracks(list, items, kind) {
      list.length = 0;
      (items || []).forEach(function (t, i) { list.push(makeTrack(t, kind, i)); });
    }

    window.__AuraNativePlayerEvent = function (o) {
      if (!o) return;
      // v5: guarda o estado anterior antes de aplicar o evento — o bloco
      // 'state' abaixo precisa saber se o proxy estava pausado.
      var wasPaused = st.paused;
      if (typeof o.position === 'number') st.position = o.position;
      if (o.duration === null) st.duration = NaN;
      else if (typeof o.duration === 'number') st.duration = o.duration;
      if (typeof o.buffered === 'number') st.buffered = o.buffered;
      if (typeof o.paused === 'boolean') st.paused = o.paused;
      if (typeof o.ended === 'boolean') st.ended = o.ended;
      if (o.errorCode) st.error = {code: o.errorCode, name: o.errorName || '', httpStatus: o.httpStatus || 0};
      if (o.type === 'tracks') {
        rebuildTracks(audioTracks, o.audio, 'audio');
        rebuildTracks(textTracks, o.subtitles, 'subtitles');
        trackListeners.slice().forEach(function (fn) { try { fn(); } catch (e) {} });
        return;
      }
      if (o.type === 'state') {
        // v5 (defensivo): o nativo emite 'state' com posição a cada 500 ms.
        // Se o 'playing' se perder no caminho, a base fica em 'loading'
        // para sempre (togglePlay bloqueado, OSD nunca some). Posição
        // avançando + não pausado = tocando de fato: reemite 'playing' e
        // 'timeupdate' a partir do estado, sem depender do evento.
        if (typeof o.paused === 'boolean' && !o.paused) {
          if (wasPaused) { st.paused = false; st.error = null; dispatch('playing'); }
          if (typeof o.position === 'number' && o.position !== st._lastTuPos) {
            st._lastTuPos = o.position;
            dispatch('timeupdate');
          }
        }
        return;
      }
      if (o.type === 'playing') { st.paused = false; st.error = null; }
      if (o.type === 'pause' && st.wantPlay && !st.ended) return; // buffering não é pausa
      if (o.type === 'seeked') st.seeking = false;
      if (o.type === 'ended') { st.ended = true; st.paused = true; }
      dispatch(o.type);
    };

    var origSet = Element.prototype.setAttribute;
    var origGet = Element.prototype.getAttribute;
    var origRemove = Element.prototype.removeAttribute;
    v.setAttribute = function (name, value) {
      if (name === 'src') { st.src = String(value); st.error = null; st.ended = false; return; }
      return origSet.call(v, name, value);
    };
    v.getAttribute = function (name) {
      if (name === 'src') return st.src || null;
      return origGet.call(v, name);
    };
    v.removeAttribute = function (name) {
      if (name === 'src') { st.src = ''; return; }
      return origRemove.call(v, name);
    };

    Object.defineProperties(v, {
      currentTime: {
        get: function () { return st.position; },
        set: function (t) {
          st.position = t; st.seeking = true; dispatch('seeking');
          b.playerSeek(t);
        }
      },
      duration: {get: function () { return st.duration; }},
      paused: {get: function () { return st.paused; }},
      seeking: {get: function () { return st.seeking; }},
      ended: {get: function () { return st.ended; }},
      error: {get: function () { return st.error; }},
      buffered: {get: function () {
        return {length: st.buffered > 0 ? 1 : 0,
                start: function () { return 0; },
                end: function () { return st.buffered; }};
      }},
      audioTracks: {get: function () { return audioTracks; }},
      textTracks: {get: function () { return textTracks; }}
    });

    v.load = function () {
      clearTimeout(subtitleTimer);
      if (st.src) { st.error = null; b.playerLoad(st.src); }
      else { st.position = 0; st.duration = NaN; b.playerStop(); }
    };
    v.play = function () {
      st.wantPlay = true;
      b.playerPlay();
      return Promise.resolve();
    };
    v.pause = function () {
      st.wantPlay = false;
      b.playerPause();
    };

    // Estilo de legenda escolhido na base web -> legenda nativa.
    function syncSubtitleStyle() {
      var size = v.classList.contains('sub-size-pequena') ? 'pequena'
        : v.classList.contains('sub-size-grande') ? 'grande' : 'normal';
      if (b.playerSetSubtitleStyle) {
        b.playerSetSubtitleStyle(size, !v.classList.contains('sub-nobg'));
      }
    }
    if (window.MutationObserver) {
      new MutationObserver(syncSubtitleStyle).observe(v, {
        attributes: true, attributeFilter: ['class']
      });
    }
    syncSubtitleStyle();
  }

  function buildPlayerBackButton() {
    var ctrls = document.querySelector('#p-osd .p-ctrls');
    if (!ctrls || document.getElementById('p-back')) return;
    var btn = document.createElement('div');
    btn.id = 'p-back';
    btn.className = 'pbtn txt focusable';
    btn.setAttribute('data-fid', 'p-back');
    btn.textContent = '← Voltar';
    btn._action = function () {
      var a = app();
      if (a && a.Player) a.Player.close();
    };
    ctrls.insertBefore(btn, ctrls.firstChild);
  }

  // =====================================================================
  // Estado do player / orientação
  // =====================================================================
  function syncPlayerState() {
    var api = app();
    if (api && api.Home && api.Home.grid && window.AuraExperience) {
      window.AuraExperience.installNavigation(api, {tv:isTv()});
      api.refreshNavigation();
    }
    if (!isTv() && api && api.Home && api.Home.grid && window.AuraExperience && !api._naturalInstalled) {
      window.AuraExperience.install(api);
    }
    var el = document.getElementById('screen-player');
    var active = !!(el && el.classList.contains('active'));
    if (active !== playerActive) {
      playerActive = active;
      try {
        if (window.AuraAndroid && AuraAndroid.setPlayerActive) {
          AuraAndroid.setPlayerActive(active);
        }
      } catch (e) {}
      classify();
    }
    updateMenuState();
  }

  // =====================================================================
  // Botão Voltar (celular/tablet): máquina de estados previsível.
  // Na TV mantém o comportamento D-pad da base web.
  // =====================================================================
  function repairMenus() {
    classify();
    var sidebar = document.getElementById('sidebar');
    if (sidebar) sidebar.classList.remove('expanded');
    var selectedCat = document.querySelector('#cat-list .cat-item.selected');
    if (selectedCat && selectedCat.scrollIntoView) {
      try { selectedCat.scrollIntoView({block: 'nearest', inline: 'nearest'}); } catch (e) {}
    }
    var activeNav = document.querySelector('#sidebar .nav-item.active');
    if (activeNav && activeNav.scrollIntoView) {
      try { activeNav.scrollIntoView({block: 'nearest', inline: 'nearest'}); } catch (e) {}
    }
    setTimeout(classify, 60);
    setTimeout(classify, 380);
  }

  // Capture: a base web também escuta keydown em capture no document e
  // trataria o Voltar uma segunda vez (player->home pulando o detalhe,
  // modal de sair abrindo/fechando). Como android.js carrega antes de
  // app.js, este handler roda primeiro e barra o da base quando trata.
  document.addEventListener('keydown', function (ev) {
    if (ev.keyCode !== 27) return;
    var a = app();
    if (!a) return;
    if (sheetOpen) {
      ev.preventDefault(); ev.stopImmediatePropagation();
      closeSheet();
      return;
    }
    if (a.Modal && a.Modal.open) return; // modal fecha pela base web
    var top = a.Screens.top();
    var name = top && top.name;

    if (name === 'player') {
      var next = document.getElementById('p-next');
      if (next && !next.classList.contains('hidden')) return; // cancela contagem
      ev.preventDefault(); ev.stopImmediatePropagation();
      a.Player.close();
      setTimeout(repairMenus, 60);
      return;
    }
    if (isTv()) return; // TV: Voltar D-pad da base web

    if (name === 'detail' || name === 'settings' || name === 'privacy') {
      ev.preventDefault(); ev.stopImmediatePropagation();
      a.Screens.back();
      setTimeout(repairMenus, 60);
      return;
    }
    if (name === 'profiles') {
      if (a.ProfileScreen.mode !== 'choose') return; // volta p/ escolher
      ev.preventDefault(); ev.stopImmediatePropagation();
      if (a.Screens.stack.length > 1) a.Screens.back();
      else a.Screens.replace('home');
      setTimeout(repairMenus, 60);
      return;
    }
    if (name === 'home') {
      ev.preventDefault(); ev.stopImmediatePropagation();
      var Home = a.Home;
      var search = document.getElementById('search-input');
      if (search && search.value) {
        Home.clearSearch();
        if (search.blur) search.blur();
        if (Home.globalSearch) {
          Home.grid.setItems([], 'poster');
          Home.showState('empty', 'Digite para buscar em filmes, séries e canais.');
        } else Home.loadItems(false);
        repairMenus();
        return;
      }
      if (Home.globalSearch) { Home.closeGlobalSearch(); repairMenus(); return; }
      if (Home.view === 'browse' && Home.browseFromRows) { Home.closeBrowse(); repairMenus(); return; }
      if (Home.section !== 'home') { Home.setSection('home', true); repairMenus(); return; }
      a.askExit();
      return;
    }
    // login e demais: base web (confirmar sair)
  }, true);

  // =====================================================================
  // Inicialização / viewport / foco de campo
  // =====================================================================
  buildMoreMenu();
  buildFavHint();
  buildPlayerBackButton();
  installNativePlayerProxy();
  classify();
  syncPlayerState();
  if (window.MutationObserver) {
    var playerEl = document.getElementById('screen-player');
    if (playerEl) {
      new MutationObserver(syncPlayerState).observe(playerEl, {
        attributes: true, attributeFilter: ['class']
      });
    }
  }
  setInterval(syncPlayerState, 300);

  window.addEventListener('resize', classify);
  if (window.visualViewport) {
    // v5: só resize — reclassificar no evento scroll do visualViewport
    // (teclado/pinch/scroll) reancorava menu e grade no meio da rolagem.
    window.visualViewport.addEventListener('resize', classify);
  }
  window.addEventListener('orientationchange', function () {
    setTimeout(classify, 60);
    setTimeout(classify, 380);
  });
  window.addEventListener('load', classify);

  var subs = document.querySelectorAll('.login-sub');
  for (var i = 0; i < subs.length; i++) {
    if (subs[i].textContent.indexOf('nesta TV') >= 0) {
      subs[i].textContent = subs[i].textContent.replace('nesta TV', 'neste aparelho');
    }
  }
  var settingsNav = navItem('settings');
  if (settingsNav) settingsNav.setAttribute('aria-label', 'Configurações');

  window.close = function () {
    try { if (window.AuraAndroid) AuraAndroid.exit(); } catch (e) {}
  };

  document.addEventListener('focusin', function (ev) {
    var t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
      inputFocused = true;
      try { if (window.AuraAndroid) AuraAndroid.setInputFocused(true); } catch (e) {}
      setTimeout(classify, 80);
      setTimeout(function () {
        try { t.scrollIntoView({block: 'center'}); } catch (e) {}
      }, 320);
    }
  }, true);
  document.addEventListener('focusout', function (ev) {
    var t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
      inputFocused = false;
      try { if (window.AuraAndroid) AuraAndroid.setInputFocused(false); } catch (e) {}
      setTimeout(classify, 80);
    }
  }, true);

  function sendKey(code) {
    var e = new KeyboardEvent('keydown', {key: '', bubbles: true, cancelable: true});
    Object.defineProperty(e, 'keyCode', {value: code});
    Object.defineProperty(e, 'which', {value: code});
    document.dispatchEvent(e);
  }

  // =====================================================================
  // Toque: arrastar move foco/grade; clique após arrastar é suprimido
  // (antes, deslizar sobre um card também abria o título no clique).
  // =====================================================================
  var drag = null;
  var suppressClickUntil = 0;

  // =====================================================================
  // Long-press favoritar (v5): segurar ~500 ms sem mover >10 px sobre um
  // card (.cell) alterna o favorito, vibra e suprime o clique seguinte
  // (para não abrir o detalhe). Antes só existia pela tecla RED/botão.
  // =====================================================================
  var lp = null; // {x, y, cell, timer, fired}
  function lpCell(t) {
    var n = t;
    while (n && n !== document.body) {
      if (n.classList && n.classList.contains('cell')) return n;
      n = n.parentNode;
    }
    return null;
  }
  function lpZone(cell) {
    var n = cell;
    while (n && n !== document.body) {
      if (n.id === 'grid') return 'grid';
      if (n.id === 'rows-viewport') return 'rows';
      n = n.parentNode;
    }
    return null;
  }
  function cancelLp() {
    if (lp && lp.timer) clearTimeout(lp.timer);
    lp = null;
  }
  function startLp(t, x, y) {
    cancelLp();
    var cell = lpCell(t);
    if (!cell) return;
    lp = {x: x, y: y, cell: cell, fired: false, timer: null};
    lp.timer = setTimeout(function () {
      if (!lp) return;
      var zone = lpZone(lp.cell);
      var a = app();
      if (zone && a && a.Home && a.Home.toggleFavFocused) {
        a.Home.toggleFavFocused(zone);
        try { if (navigator.vibrate) navigator.vibrate(30); } catch (e) {}
        // Suprime o clique de "soltar" e qualquer arrastar posterior.
        suppressClickUntil = Date.now() + 600;
        drag = null;
        lp.fired = true;
      }
      lp = null;
    }, 500);
  }

  function inNativeScroll(t) {
    var n = t;
    if (!isTv() && document.body.classList.contains('aura-natural')) {
      while (n && n !== document.body) {
        if (n.id === 'grid' || n.id === 'rows-viewport' ||
            (n.classList && n.classList.contains('row-cards'))) return true;
        n = n.parentNode;
      }
      n = t;
    }
    while (n && n !== document.body) {
      if (n.id === 'cat-list' || n.id === 'd-content' ||
          n.id === 'settings-content' || n.id === 'privacy-content' ||
          n.id === 'profiles-content' || n.id === 'screen-login' ||
          n.id === 'home-shortcuts' || n.id === 'and-more-sheet' ||
          (n.classList && (n.classList.contains('d-seasons') ||
                           n.classList.contains('modal-box')))) {
        return true;
      }
      n = n.parentNode;
    }
    return false;
  }

  document.addEventListener('touchstart', function (ev) {
    if (ev.touches.length !== 1) { drag = null; cancelLp(); return; }
    var t = ev.target;
    var player = document.getElementById('screen-player');
    if (!isTv() && player && player.classList.contains('active')) {
      clearTimeout(touchHideTimer);
      var a = app();
      if (a && a.Player) a.Player.clearTimer('osd');
      cancelLp();
      drag = {x: ev.touches[0].clientX, y: ev.touches[0].clientY,
              moved: false, playerTouch: true};
      return;
    }
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) { drag = null; cancelLp(); return; }
    if (inNativeScroll(t)) {
      drag = {x: ev.touches[0].clientX, y: ev.touches[0].clientY, moved: false, nativeTouch: true};
      startLp(t, drag.x, drag.y);
      return;
    }
    drag = {
      x: ev.touches[0].clientX, y: ev.touches[0].clientY,
      accX: 0, accY: 0, moved: false
    };
    startLp(t, drag.x, drag.y);
  }, {passive: true});

  document.addEventListener('touchmove', function (ev) {
    if (!drag || ev.touches.length !== 1) return;
    var x = ev.touches[0].clientX, y = ev.touches[0].clientY;
    if (drag.playerTouch || drag.nativeTouch) {
      if (lp && (Math.abs(x - lp.x) > 10 || Math.abs(y - lp.y) > 10)) cancelLp();
      if (Math.abs(x - drag.x) + Math.abs(y - drag.y) > 10) drag.moved = true;
      return; // arrastar o vídeo não deve enviar setas/seek/zapping
    }
    if (lp && (Math.abs(x - lp.x) > 10 || Math.abs(y - lp.y) > 10)) cancelLp();
    var dx = x - drag.x, dy = y - drag.y;
    drag.x = x; drag.y = y;
    if (Math.abs(dx) + Math.abs(dy) > 4) drag.moved = true;
    drag.accX += dx; drag.accY += dy;
    var stepX = 56, stepY = 64;
    while (drag.accX <= -stepX) { sendKey(39); drag.accX += stepX; }
    while (drag.accX >= stepX) { sendKey(37); drag.accX -= stepX; }
    while (drag.accY <= -stepY) { sendKey(40); drag.accY += stepY; }
    while (drag.accY >= stepY) { sendKey(38); drag.accY -= stepY; }
  }, {passive: true});

  document.addEventListener('touchend', function () {
    cancelLp();
    if (drag && drag.moved) suppressClickUntil = Date.now() + 450;
    if (drag && drag.playerTouch) armTouchOsdHide();
    drag = null;
  }, {passive: true});

  document.addEventListener('touchcancel', function () {
    cancelLp();
    if (drag && drag.playerTouch) armTouchOsdHide();
    drag = null;
  }, {passive: true});

  // No celular, tocar no vídeo controla só a visibilidade do OSD.
  // Enter pertence ao controle remoto: reutilizá-lo aqui repete a ação
  // do último botão focado (pausa, legenda, seek...).
  var touchHideTimer = null;
  function armTouchOsdHide() {
    clearTimeout(touchHideTimer);
    touchHideTimer = null;
    if (isTv()) return;
    var a = app();
    var player = document.getElementById('screen-player');
    if (!a || !a.Player || !player || !player.classList.contains('active')) return;
    a.Player.clearTimer('osd');
    if ((a.Modal && a.Modal.open) || !a.Player.osdVisible) return;
    var next = document.getElementById('p-next');
    var error = document.getElementById('p-error');
    if ((next && !next.classList.contains('hidden')) ||
        (error && !error.classList.contains('hidden'))) return;
    var ctx = a.Player.ctx;
    touchHideTimer = setTimeout(function () {
      touchHideTimer = null;
      if (isTv() || !player.classList.contains('active') || a.Player.ctx !== ctx ||
          (a.Modal && a.Modal.open) ||
          (next && !next.classList.contains('hidden')) ||
          (error && !error.classList.contains('hidden'))) return;
      // Pode esconder também pausado; o próximo toque só revela os controles.
      a.Player.hideOsd();
    }, 5000);
  }

  document.addEventListener('click', function (ev) {
    if (Date.now() < suppressClickUntil) {
      ev.preventDefault();
      ev.stopPropagation();
      return;
    }
    var player = document.getElementById('screen-player');
    if (!player || !player.classList.contains('active')) return;
    var a = app();
    if (!isTv()) {
      if (!a || !a.Player || (a.Modal && a.Modal.open) || !player.contains(ev.target)) return;
      var next = document.getElementById('p-next');
      var error = document.getElementById('p-error');
      if ((next && !next.classList.contains('hidden')) ||
          (error && !error.classList.contains('hidden'))) return;
    }
    var t = ev.target;
    while (t && t !== player) {
      if ((t.classList && t.classList.contains('focusable')) ||
          /^(INPUT|BUTTON|SELECT|TEXTAREA|A)$/.test(t.tagName)) return;
      t = t.parentNode;
    }
    if (isTv()) { sendKey(13); return; }
    ev.preventDefault();
    ev.stopImmediatePropagation();
    clearTimeout(touchHideTimer);
    if (a.Player.osdVisible) a.Player.hideOsd();
    else { a.Player.showOsd(true); armTouchOsdHide(); }
  }, true);

  // Executa depois da ação da base, inclusive ao escolher uma legenda/áudio.
  // Não depende do keydown, pois um clique direto não passa pelo controle remoto.
  document.addEventListener('click', function (ev) {
    if (isTv()) return;
    var player = document.getElementById('screen-player');
    var modal = document.getElementById('modal');
    if (!player || !player.classList.contains('active')) return;
    if (!player.contains(ev.target) && !(modal && modal.contains(ev.target))) return;
    setTimeout(armTouchOsdHide, 0);
  }, false);
})();


