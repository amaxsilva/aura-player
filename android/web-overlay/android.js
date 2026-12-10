/* Aura Player Android — ponte e responsivo fluido (só entra no APK).
   Publica as dimensões REAIS da viewport (visualViewport quando há) em
   variáveis CSS: o layout preenche 100% de qualquer tela — celular alto,
   Fold fechado/aberto quase quadrado, tablet, 21:9, TV — sem palco fixo
   escalado nem faixas pretas. Também avisa o nativo do estado do player
   (orientação), traduz window.close() e trata gestos de toque. */
(function () {
  'use strict';

  function isTv() {
    if (/[?&]tv=1/.test(location.search)) return true;
    try { return !!(window.AuraAndroid && AuraAndroid.isTv()); } catch (e) { return false; }
  }

  var playerActive = false;
  var inputFocused = false;

  function portraitMode() { return !isTv() && !playerActive; }

  function viewport() {
    var vv = window.visualViewport;
    return {
      w: Math.round((vv && vv.width) || window.innerWidth || 1920),
      h: Math.round((vv && vv.height) || window.innerHeight || 1080)
    };
  }

  // Cards da base têm 196px lógicos; o zoom escolhe a largura visual pela
  // largura real da tela e o CSS compensa o contêiner (100%/zoom), então
  // colunas da grade e cards das fileiras recalculam em cada tamanho.
  function cardZoom(w) {
    // Largura útil estimada da grade (desconta trilho/menu e respiros) e
    // número de colunas desejado para ela; o zoom sai da conta inversa
    // da grade da base (card 196 + vão 22, respiro lateral 18).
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
    root.style.setProperty('--card-zoom', String(cardZoom(w)));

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

    // A base web escala um palco 1920x1080 via transform; no Android o
    // layout é fluido em 100% da viewport (CSS força transform:none).
    var app = document.getElementById('app');
    if (app) {
      app.style.left = '0px';
      app.style.top = '0px';
      app.style.webkitTransform = 'none';
      app.style.transform = 'none';
    }
  }

  // Estado real da reprodução (#screen-player.active): cobre filme, série,
  // canal, próximo episódio, erro e fechamento; o nativo gira a Activity.
  function syncPlayerState() {
    var el = document.getElementById('screen-player');
    var active = !!(el && el.classList.contains('active'));
    if (active === playerActive) return;
    playerActive = active;
    try {
      if (window.AuraAndroid && AuraAndroid.setPlayerActive) {
        AuraAndroid.setPlayerActive(active);
      }
    } catch (e) {}
    classify();
  }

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

  // Resize cobre rotação, fold/unfold e teclado (adjustResize);
  // visualViewport cobre o teclado quando a janela não redimensiona.
  // Sem reload: só variáveis/classes mudam, o estado fica intacto.
  window.addEventListener('resize', classify);
  if (window.visualViewport) {
    window.visualViewport.addEventListener('resize', classify);
    window.visualViewport.addEventListener('scroll', classify);
  }
  window.addEventListener('orientationchange', function () {
    setTimeout(classify, 60);
    setTimeout(classify, 350);
  });
  window.addEventListener('load', classify);

  var subs = document.querySelectorAll('.login-sub');
  for (var i = 0; i < subs.length; i++) {
    if (subs[i].textContent.indexOf('nesta TV') >= 0) {
      subs[i].textContent = subs[i].textContent.replace('nesta TV', 'neste aparelho');
    }
  }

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
        try { t.scrollIntoView({ block: 'center' }); } catch (e) {}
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
    var e = new KeyboardEvent('keydown', { key: '', bubbles: true, cancelable: true });
    Object.defineProperty(e, 'keyCode', { value: code });
    Object.defineProperty(e, 'which', { value: code });
    document.dispatchEvent(e);
  }

  // Deslizar = mover o foco na direção do gesto (como as setas).
  var startX = 0, startY = 0, tracking = false;
  document.addEventListener('touchstart', function (ev) {
    if (ev.touches.length !== 1) { tracking = false; return; }
    var t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) { tracking = false; return; }
    var n = t;
    while (n && n !== document.body) {
      if (n.id === 'cat-list' || n.id === 'd-content' ||
          n.id === 'settings-content' || n.id === 'privacy-content' ||
          n.id === 'profiles-content' || n.id === 'screen-login' ||
          n.id === 'home-shortcuts' ||
          (n.classList && (n.classList.contains('d-seasons') || n.classList.contains('modal-box')))) {
        tracking = false; return;
      }
      n = n.parentNode;
    }
    startX = ev.touches[0].clientX;
    startY = ev.touches[0].clientY;
    tracking = true;
  }, { passive: true });
  document.addEventListener('touchend', function (ev) {
    if (!tracking || !ev.changedTouches.length) return;
    tracking = false;
    var dx = ev.changedTouches[0].clientX - startX;
    var dy = ev.changedTouches[0].clientY - startY;
    var ax = Math.abs(dx), ay = Math.abs(dy);
    if (Math.max(ax, ay) < 56) return;
    if (ax > ay) sendKey(dx < 0 ? 39 : 37);
    else sendKey(dy < 0 ? 40 : 38);
  }, { passive: true });

  // Toque na área livre do player abre o OSD (equivale ao OK).
  document.addEventListener('click', function (ev) {
    var player = document.getElementById('screen-player');
    if (!player || !player.classList.contains('active')) return;
    var t = ev.target;
    while (t && t !== player) {
      if (t.classList && t.classList.contains('focusable')) return;
      t = t.parentNode;
    }
    sendKey(13);
  }, false);
})();
