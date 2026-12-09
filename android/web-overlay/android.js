/* Aura Player Android — ponte e responsivo (só entra no APK, nunca na LG).
   Carregado antes de app.js. Responsabilidades:
   - classificar o aparelho (TV/tablet/celular) para o android.css;
   - centralizar o palco 1920x1080 quando a tela não é exatamente 16:9;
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

  function classify() {
    var w = window.innerWidth || 1920, h = window.innerHeight || 1080;
    var cls = 'and-tv';
    if (!isTv()) cls = Math.min(w, h) <= 500 ? 'and-phone' : 'and-tablet';
    document.body.classList.remove('and-tv', 'and-tablet', 'and-phone');
    document.body.classList.add(cls);
    if ('ontouchstart' in window) document.body.classList.add('and-touch');
    centerStage(w, h);
  }

  function centerStage(w, h) {
    var app = document.getElementById('app');
    if (!app) return;
    var s = Math.min(w / 1920, h / 1080);
    if (!isFinite(s) || s <= 0) s = 1;
    app.style.left = Math.max(0, Math.round((w - 1920 * s) / 2)) + 'px';
    app.style.top = Math.max(0, Math.round((h - 1080 * s) / 2)) + 'px';
  }

  classify();
  window.addEventListener('resize', classify);
  window.addEventListener('orientationchange', function () { setTimeout(classify, 60); });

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
      try { if (window.AuraAndroid) AuraAndroid.setInputFocused(true); } catch (e) {}
    }
  }, true);
  document.addEventListener('focusout', function (ev) {
    var t = ev.target;
    if (t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA')) {
      try { if (window.AuraAndroid) AuraAndroid.setInputFocused(false); } catch (e) {}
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
