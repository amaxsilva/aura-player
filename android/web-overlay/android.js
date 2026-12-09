/* Aura Player Android — ponte e responsivo (só entra no APK, nunca na LG).
   Carregado antes de app.js. Responsabilidades:
   - classificar o aparelho (TV/tablet/celular) para o android.css;
   - palco portrait 1080x1920 na navegação de celular/tablet e palco
     landscape 1920x1080 na TV e durante a reprodução;
   - avisar o nativo do estado real da tela do player (orientação);
   - traduzir window.close() para sair do app Android;
   - avisar o nativo quando um campo de texto está focado (teclado virtual);
   - gestos de toque: deslizar move o foco (listas/grades) e tocar na área
     livre do player abre o OSD, como apertar OK no controle. */
(function () {
  'use strict';

  function isTv() {
    if (/[?&]tv=1/.test(location.search)) return true;
    try { return !!(window.AuraAndroid && AuraAndroid.isTv()); } catch (e) { return false; }
  }

  var playerActive = false;
  var inputFocused = false;

  function portraitMode() { return !isTv() && !playerActive; }

  function classify() {
    var w = window.innerWidth || 1920, h = window.innerHeight || 1080;
    var cls = 'and-tv';
    if (!isTv()) cls = Math.min(w, h) <= 500 ? 'and-phone' : 'and-tablet';
    document.body.classList.remove('and-tv', 'and-tablet', 'and-phone');
    document.body.classList.add(cls);
    document.body.classList.toggle('and-portrait', portraitMode());
    document.body.classList.toggle('and-player', playerActive);
    document.body.classList.toggle('and-keyboard', inputFocused && portraitMode());
    if ('ontouchstart' in window) document.body.classList.add('and-touch');
    fitStage(w, h);
  }

  // Palco lógico: portrait 1080x1920 fora do player (celular/tablet),
  // landscape 1920x1080 na TV e na reprodução. Sobrescreve a escala da
  // base web (que só conhece 1920x1080) sem alterá-la.
  function fitStage(w, h) {
    var app = document.getElementById('app');
    if (!app) return;
    var sw = portraitMode() ? 1080 : 1920;
    var sh = portraitMode() ? 1920 : 1080;
    var s = Math.min(w / sw, h / sh);
    // Com o teclado aberto a altura útil cai; escalar pela largura mantém
    // login/campos legíveis em vez de encolher o palco inteiro.
    if (portraitMode() && inputFocused) s = w / sw;
    if (!isFinite(s) || s <= 0) s = 1;
    app.style.left = Math.max(0, Math.round((w - sw * s) / 2)) + 'px';
    app.style.top = (portraitMode() && inputFocused)
      ? '0px'
      : Math.max(0, Math.round((h - sh * s) / 2)) + 'px';
    var t = 'scale(' + s + ')';
    app.style.webkitTransform = t;
    app.style.transform = t;
  }

  // Estado real da tela de reprodução: observa a classe .active do
  // #screen-player (cobre filme, série, canal, próximo episódio, erro e
  // fechamento) e avisa o nativo, que gira a Activity. Poll de reserva.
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
  window.addEventListener('resize', classify);
  window.addEventListener('orientationchange', function () {
    setTimeout(classify, 60);
    setTimeout(classify, 350);
  });
  // A base web registra o próprio resize (escala 1920x1080) depois deste
  // script; registrar de novo no load garante que fitStage rode por último.
  window.addEventListener('load', function () {
    window.addEventListener('resize', classify);
    classify();
  });

  // Texto do login fala "nesta TV"; no Android é "neste aparelho".
  var subs = document.querySelectorAll('.login-sub');
  for (var i = 0; i < subs.length; i++) {
    if (subs[i].textContent.indexOf('nesta TV') >= 0) {
      subs[i].textContent = subs[i].textContent.replace('nesta TV', 'neste aparelho');
    }
  }

  // Sair do app: a base web chama window.close() após confirmar a saída.
  window.close = function () {
    try { if (window.AuraAndroid) AuraAndroid.exit(); } catch (e) {}
  };

  // Campo de texto focado: o nativo para de interceptar D-pad/digitação.
  document.addEventListener('focusin', function (ev) {
    var t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
      inputFocused = true;
      try { if (window.AuraAndroid) AuraAndroid.setInputFocused(true); } catch (e) {}
      setTimeout(classify, 80);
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

  // Deslizar = mover o foco na direção do gesto (como as setas do controle).
  var startX = 0, startY = 0, tracking = false;
  document.addEventListener('touchstart', function (ev) {
    if (ev.touches.length !== 1) { tracking = false; return; }
    var t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) { tracking = false; return; }
    // Áreas com rolagem natural no portrait não viram gesto de foco.
    var n = t;
    while (n && n !== document.body) {
      if (n.id === 'cat-list' || n.id === 'd-content' ||
          n.id === 'settings-content' || n.id === 'privacy-content' ||
          n.id === 'profiles-content' ||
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
    if (Math.max(ax, ay) < 56) return; // foi toque, não deslize
    if (ax > ay) sendKey(dx < 0 ? 39 : 37);       // deslizou p/ esquerda: próximo à direita
    else sendKey(dy < 0 ? 40 : 38);               // deslizou p/ cima: próximo abaixo
  }, { passive: true });

  // Toque na área livre do player abre o OSD (equivale ao OK do controle).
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
