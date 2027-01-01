/* Experiência de toque/desktop. Instalada somente no celular/tablet e web. */
(function (global) {
  'use strict';
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function playbackMessage(error) {
    if (!error) return '';
    var status = error.httpStatus || 0;
    if (status === 401 || status === 403) return 'O serviço recusou a reprodução. Confira sua assinatura e o limite de aparelhos conectados.';
    if (status === 404 || status === 410) return 'Este conteúdo não está disponível no serviço. Volte ao catálogo e escolha outro título.';
    if (status === 429) return 'O serviço está recebendo muitas conexões. Aguarde um pouco antes de tentar novamente.';
    if (status >= 500) return 'O servidor do seu serviço está com uma falha. Tente novamente mais tarde.';
    if (error.code === 3) return 'O aparelho não conseguiu decodificar este áudio ou vídeo. Se disponível, escolha outra faixa de áudio ou outra versão do título.';
    if (error.code === 2) return 'A conexão com o serviço foi interrompida. Confira sua internet e tente novamente.';
    if (error.code === 4) return 'Não foi possível abrir este formato de conteúdo. Tente outro título para verificar se a falha é deste arquivo.';
    return '';
  }
  function install(api, options) {
    options = options || {};
    if (!api || options.disabled || api._naturalInstalled) return;
    api._naturalInstalled = true;
    var H = api.Home, P = api.Player, F = api.Focus, M = api.Modal;
    var doc = global.document;
    function $(id) { return doc.getElementById(id); }
    doc.body.classList.add('aura-natural');
    if (!options.web) {
      var originalError = P.showError;
      P.showError = function (message) {
        originalError.call(P, playbackMessage(P.v && P.v.error) || message);
      };
    }
    function rowZoom() {
      return parseFloat(getComputedStyle(doc.documentElement).getPropertyValue('--card-zoom')) || 1;
    }
    var viewport = $('rows-viewport'), track = $('rows-track'), scrollingRows = false;
    var rowH = 410;
    H.setTrackY = function () {
      track.style.transform = track.style.webkitTransform = 'none';
      track.style.height = (H.rows.length * rowH) + 'px';
    };
    H.renderRows = function () {
      var zoom = rowZoom();
      var visible = Math.max(2, Math.ceil(viewport.clientHeight / (rowH * zoom)));
      var first = Math.max(0, H.rowIdx - 1), last = Math.min(H.rows.length - 1, H.rowIdx + visible);
      for (var i = 0; i < H.rows.length; i++) {
        var r = H.rows[i];
        if (i < first || i > last) {
          if (r.el) { if (r.el.contains(F.cur)) F.clear(); r.el.remove(); r.el = null; }
          continue;
        }
        if (!r.el) { r.el = H.createRowEl(r); track.appendChild(r.el); H.fillRow(r); }
        r.el.style.top = (i * rowH) + 'px';
        var width = viewport.getBoundingClientRect().width;
        r.el.style.width = (width / zoom) + 'px';
        if (r._naturalWidth !== width) { r._naturalWidth = width; H.positionRow(r); }
        r.el.classList.toggle('current', i === H.rowIdx);
        r.el.classList.toggle('aura-continue', r.kind === 'continue');
      }
      H.setTrackY();
      if (!scrollingRows) {
        var top = H.rowIdx * rowH * zoom, bottom = top + rowH * zoom;
        if (top < viewport.scrollTop) viewport.scrollTop = top;
        else if (bottom > viewport.scrollTop + viewport.clientHeight) {
          viewport.scrollTop = Math.max(0, bottom - viewport.clientHeight);
        }
      }
      for (var j = first; j <= last; j++) H.requestRow(H.rows[j]);
    };
    viewport.addEventListener('scroll', function () {
      if (!H.rows.length) return;
      var index = clamp(Math.floor(viewport.scrollTop / (rowH * rowZoom())), 0, H.rows.length - 1);
      if (index !== H.rowIdx) {
        scrollingRows = true; H.rowIdx = index; H.renderRows(); scrollingRows = false;
      }
    }, {passive: true});
    function loadVisible(r) {
      var tr = r.el && r.el._track;
      if (!tr) return;
      var first = Math.max(0, Math.floor(tr.scrollLeft / 220) - 1);
      var last = Math.min(r.el._cards.length, first + Math.ceil(tr.clientWidth / 220) + 3);
      for (var i = first; i < last; i++) {
        var c = r.el._cards[i];
        if (c && c._want !== undefined) api.setCardImg(c, c._want);
      }
    }
    H.positionRow = function (r) {
      if (!r.el) return;
      var tr = r.el._track, card = r.el._cards[r.focus];
      tr.style.transform = tr.style.webkitTransform = 'none';
      var zoom = rowZoom();
      var vpRect = viewport.getBoundingClientRect(), rect = tr.getBoundingClientRect();
      tr.style.width = Math.max(120, (vpRect.right - rect.left - 8) / zoom) + 'px';
      if (card) {
        var cr = card.getBoundingClientRect(), bounds = tr.getBoundingClientRect();
        if (cr.left < bounds.left) tr.scrollLeft -= (bounds.left - cr.left) / zoom;
        else if (cr.right > bounds.right) tr.scrollLeft += (cr.right - bounds.right) / zoom;
      }
      loadVisible(r);
    };
    var fill = H.fillRow;
    H.fillRow = function (r) {
      fill.call(H, r);
      var tr = r.el._track;
      if (r._naturalScrollLeft && !tr.scrollLeft) tr.scrollLeft = r._naturalScrollLeft;
      if (!tr._naturalBound) {
        tr._naturalBound = true;
        tr.addEventListener('scroll', function () { r._naturalScrollLeft = tr.scrollLeft; loadVisible(r); }, {passive: true});
      }
      loadVisible(r);
    };

    // Conserva a reciclagem de células, mas deixa a rolagem com o navegador.
    var grid = H.grid, renderGrid = grid.render, setItems = grid.setItems;
    var scrollGrid = false;
    grid.render = function () {
      renderGrid.call(grid);
      grid.track.style.transform = grid.track.style.webkitTransform = 'none';
      grid.track.style.height = (Math.ceil(grid.items.length / grid.cols) * grid.rowH + 36) + 'px';
      if (!scrollGrid) {
        var y = grid.top * grid.rowH;
        if (grid.root.scrollTop < y || grid.root.scrollTop >= y + grid.rowH) grid.root.scrollTop = y;
      }
    };
    grid.setItems = function (items, mode, keepFocus) {
      if (!keepFocus) grid.root.scrollTop = 0;
      setItems.call(grid, items, mode, keepFocus);
    };
    grid.root.addEventListener('scroll', function () {
      var top = Math.floor(grid.root.scrollTop / grid.rowH);
      if (top !== grid.top && isFinite(top)) {
        scrollGrid = true; grid.top = top; grid.render(); scrollGrid = false;
      }
    }, {passive: true});
    grid.root.addEventListener('mousewheel', function (e) { e.stopImmediatePropagation(); }, true);
    grid.wheel = function (d) { grid.root.scrollTop += d * Math.max(60, grid.rowH * 0.4); };

    // Busca direta, disponível também quando o menu inferior é compacto.
    var search = doc.createElement('button');
    search.id = 'aura-search'; search.type = 'button';
    search.className = 'focusable'; search.setAttribute('data-fid', 'home-direct-search');
    search.setAttribute('data-zone', 'shortcuts');
    search.textContent = 'Buscar filmes e séries';
    search.setAttribute('aria-label', options.web ? 'Buscar filmes e séries' : 'Buscar filmes, séries e canais');
    search._action = function () { H.openSearch(); };
    search.addEventListener('focus', function () { F.set(search, {noScroll: true}); });
    search.addEventListener('click', function (e) { e.stopImmediatePropagation(); search._action(); });
    $('rows-view').appendChild(search);

    // Qualquer controle expõe nome/foco de teclado sem alterar a identidade visual.
    var labels = {'p-play': 'Reproduzir ou pausar', 'p-rw': 'Voltar 10 segundos',
      'p-ff': 'Avançar 10 segundos', 'p-audio': 'Selecionar áudio',
      'p-subs': 'Selecionar legenda', 'p-back': 'Voltar', 'p-bar': 'Posição da reprodução'};
    Object.keys(labels).forEach(function (id) {
      var e = $(id); if (!e) return;
      e.setAttribute('aria-label', labels[id]);
      e.setAttribute('role', id === 'p-bar' ? 'slider' : 'button');
      e.setAttribute('tabindex', '0');
      e.addEventListener('focus', function () { F.set(e, {noScroll: true}); });
    });

    var pip = global.AuraAndroid;
    var video = $('video');
    var supportsPip = pip && pip.canPictureInPicture ? pip.canPictureInPicture() :
      !!(options.web && doc.pictureInPictureEnabled && video.requestPictureInPicture);
    if (supportsPip) {
      var pipBtn = doc.createElement('button'); pipBtn.type = 'button';
      pipBtn.id = 'p-pip'; pipBtn.className = 'pbtn txt focusable';
      pipBtn.textContent = 'Mini player'; pipBtn.setAttribute('aria-label', 'Assistir em janela flutuante');
      pipBtn.setAttribute('data-fid', 'p-pip');
      pipBtn.addEventListener('focus', function () { F.set(pipBtn, {noScroll: true}); });
      pipBtn._action = function () {
        if (pip && pip.enterPip) pip.enterPip();
        else video.requestPictureInPicture().catch(function () {
          if (api.Toast) api.Toast.show('Não foi possível abrir a janela flutuante neste navegador.');
        });
      };
      doc.querySelector('#p-osd .p-ctrls').appendChild(pipBtn);
    }

    // No web, fundo nunca reutiliza a ação do botão focado. No APK o
    // overlay Android já aplica esta regra e seu timer de toque.
    if (options.web) {
      var hideTimer;
      function scheduleHide() {
        clearTimeout(hideTimer); P.clearTimer('osd');
        if (!P.active() || !P.osdVisible || M.open || !panelsClear()) return;
        var ctx = P.ctx;
        hideTimer = setTimeout(function () {
          if (P.ctx === ctx && !M.open && panelsClear()) P.hideOsd();
        }, 5000);
      }
      function panelsClear() { return $('p-next').classList.contains('hidden') && $('p-error').classList.contains('hidden'); }
      doc.addEventListener('click', function (e) {
        if (!P.active() || M.open || !panelsClear() || !$('screen-player').contains(e.target)) return;
        var n = e.target;
        while (n && n !== $('screen-player')) {
          if ((n.classList && n.classList.contains('focusable')) ||
              /^(INPUT|BUTTON|SELECT|TEXTAREA|A)$/.test(n.tagName)) { setTimeout(scheduleHide, 0); return; }
          n = n.parentNode;
        }
        e.preventDefault(); e.stopImmediatePropagation();
        clearTimeout(hideTimer);
        if (P.osdVisible) P.hideOsd(); else { P.showOsd(true); scheduleHide(); }
      }, true);
      doc.addEventListener('click', function (e) {
        if ($('modal').contains(e.target) && P.active()) setTimeout(scheduleHide, 0);
      });
      doc.addEventListener('pointerdown', function (e) {
        if (P.active() && $('screen-player').contains(e.target)) { clearTimeout(hideTimer); P.clearTimer('osd'); }
      });
      doc.addEventListener('pointerup', function (e) {
        if (P.active() && $('screen-player').contains(e.target)) setTimeout(scheduleHide, 0);
      });
      doc.addEventListener('input', function (e) {
        if (P.active() && $('screen-player').contains(e.target)) scheduleHide();
      });
    }

    // Depois de fechar os detalhes a busca e a posição continuam intactas:
    // estas estruturas já pertencem à Home, sem reconstruir o catálogo.
    H.renderRows();
    return {refresh: function () {
      H.rows.forEach(function (r) { if (r.el) loadVisible(r); });
      if (H.view === 'browse') { grid.layout(); grid.render(); }
      else H.renderRows();
    }};
  }
  global.AuraExperience = {install: install, playbackMessage: playbackMessage};
})(window);
