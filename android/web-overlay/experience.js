/* Experiência de toque/desktop. Instalada somente no celular/tablet e web. */
(function (global) {
  'use strict';
  function clamp(n, lo, hi) { return Math.max(lo, Math.min(hi, n)); }
  function connectionInfo(ui) {
    ui = ui || {};
    function count(value, positive) {
      if (value === undefined || value === null || !/^\d+$/.test(String(value))) return null;
      var n = Number(value);
      return isFinite(n) && (!positive || n > 0) ? n : null;
    }
    return {limit: count(ui.max_connections, true), active: count(ui.active_cons, false)};
  }
  function installNavigation(api, options) {
    options = options || {};
    if (api._navigationInstalled) return;
    api._navigationInstalled = true;
    var control = global.AuraPlaybackControl && global.AuraPlaybackControl.install(api, {platform:options.web?'web':options.tv?'android-tv':'android'});
    var doc = global.document, S = api.Screens, H = api.Home, F = api.Focus;
    doc.body.classList.add('aura-navigation');
    var back = options.web ? doc.getElementById('nav-back') : doc.createElement('button');
    if (!options.web) {
      back.id = 'aura-back'; back.type = 'button'; back.className = 'aura-back-button focusable hidden';
      back.textContent = '‹ Voltar'; back.setAttribute('aria-label', 'Voltar à tela anterior');
      back.setAttribute('data-fid', 'aura-back'); back.setAttribute('data-zone', 'nav');
      back._action = function () {
        var top = S.top();
        // A seção é uma camada da Home, não uma tela na pilha. Na TV,
        // Escape com foco no menu significa sair; o botão visível deve
        // voltar da seção para o contexto anterior, sem abrir esse modal.
        if (top && top.name === 'home') {
          if (H.globalSearch) H.closeGlobalSearch();
          else if (H.browseFromRows) H.closeBrowse();
          else if (H.section !== 'home') H.setSection('home', true);
          api.refreshNavigation();
          return;
        }
        var e = new KeyboardEvent('keydown', {bubbles:true, cancelable:true});
        Object.defineProperty(e, 'keyCode', {value:27});
        Object.defineProperty(e, 'which', {value:27}); doc.dispatchEvent(e);
      };
      back.addEventListener('click', function (e) { e.stopPropagation(); back._action(); });
      back.addEventListener('focus', function () { F.set(back, {noScroll:true}); });
    }
    if (back) global.addEventListener('keydown', function (e) {
      if (e.target === back && !back.classList.contains('hidden') && !(api.Modal && api.Modal.open) &&
          (e.key === 'Enter' || e.key === ' ' || e.keyCode === 13 || e.keyCode === 32)) {
        e.preventDefault(); e.stopImmediatePropagation(); back._action();
      }
    }, true);
    api.refreshNavigation = function () {
      if (options.web) return; // a web mantém sua pilha History API existente
      var top = S.top(), name = top && top.name;
      var show = !!top && !(api.Modal && api.Modal.open) && name !== 'login' && name !== 'player' && name !== 'trial';
      if (name === 'home' && H.section === 'home' && H.view === 'rows' && !H.globalSearch) show = false;
      if (top && top.el && back.parentNode !== top.el) top.el.appendChild(back);
      if (back.classList.contains('hidden') === show) back.classList.toggle('hidden', !show);
      var homeBack = show && name === 'home';
      if (H.el && H.el.classList.contains('aura-has-back') !== homeBack) H.el.classList.toggle('aura-has-back', homeBack);
    };
    if (!options.web) {
      var observer = new MutationObserver(api.refreshNavigation);
      Array.prototype.forEach.call(doc.querySelectorAll('.screen'), function (screen) {
        observer.observe(screen, {attributes:true, attributeFilter:['class']});
      });
      var modal = doc.getElementById('modal');
      if (modal) observer.observe(modal, {attributes:true, attributeFilter:['class']});
      api.refreshNavigation();
    }
    var playerBack = doc.getElementById('p-back'), heading = doc.querySelector('#p-osd .p-top');
    if (playerBack && heading) {
      heading.insertBefore(playerBack, heading.firstChild);
      var titles = doc.createElement('div'); titles.className = 'aura-player-titles';
      ['p-title','p-sub'].forEach(function (id) { var e = doc.getElementById(id); if (e) titles.appendChild(e); });
      heading.appendChild(titles);
    }
    if (api.Settings && api.Xtream) {
      var original = api.Settings.render;
      api.Settings.render = function () {
        var result = original.apply(this, arguments), root = doc.getElementById('settings-content');
        if (!root || !api.Xtream.creds || (api.Demo && api.Demo.active) || doc.getElementById('aura-connection-status')) return result;
        var card = doc.createElement('section'); card.className = 's-card'; card.id = 'aura-connection-status';
        var title = doc.createElement('h2'); title.textContent = 'Reprodução do serviço'; card.appendChild(title);
        var text = doc.createElement('p'); text.className = 's-text'; text.setAttribute('role','status'); card.appendChild(text);
        var note = doc.createElement('p'); note.className = 's-text';
        note.textContent = 'O limite é definido pelo seu provedor. A consulta informa a quantidade de conexões, sem identificar qual aparelho está reproduzindo.';
        card.appendChild(note);
        var button = doc.createElement('button'); button.type = 'button'; button.className = 'btn focusable';
        button.setAttribute('data-fid','connections-refresh'); button.textContent = 'Atualizar conexões';
        function paint(fresh) {
          var c = connectionInfo(api.Xtream.userInfo);
          text.textContent = 'Limite simultâneo: ' + (c.limit === null ? 'não informado' : c.limit) +
            ' · Em uso: ' + (c.active === null ? 'não informado' : c.active) +
            (fresh ? ' · Consultado às ' + new Date().toLocaleTimeString() : ' · Dados da última consulta ao serviço');
        }
        button._action = function () {
          if (button.disabled) return;
          button.disabled = true; button.textContent = 'Consultando…';
          api.Xtream.authenticate(api.Xtream.creds).then(function (ui) {
            api.Xtream.userInfo = ui; paint(true);
          }, function () { text.textContent = 'Não foi possível atualizar as conexões. Tente novamente.'; })
            .then(function () { button.disabled = false; button.textContent = 'Atualizar conexões'; });
        };
        button.addEventListener('click', function (e) { e.stopPropagation(); button._action(); });
        button.addEventListener('focus', function () { F.set(button, {noScroll:true}); });
        card.appendChild(button);
        if (control) {
          var status = doc.createElement('p'); status.className = 's-text'; status.setAttribute('role','status');
          status.textContent = 'Consulte a reprodução nas versões atualizadas do Aura desta conta. Perfis compartilham o limite do serviço.';
          card.appendChild(status);
          function actionButton(label, id, fn) {
            var b=doc.createElement('button'); b.type='button'; b.className='btn focusable'; b.textContent=label;
            b.setAttribute('data-fid',id); b._action=function(){if(!b.disabled)fn(b);};
            b.addEventListener('click',function(e){e.stopPropagation();b._action();});
            b.addEventListener('focus',function(){F.set(b,{noScroll:true});});card.appendChild(b);return b;
          }
          var stopButton=actionButton('Encerrar no outro aparelho','playback-stop',function(){control.requestStop();});
          stopButton.style.display='none';
          actionButton('Ver reprodução no Aura','playback-inspect',function(b){
            b.disabled=true;stopButton.style.display='none';
            control.inspect().then(function(r){
              var messages={signed_out:'Entre na Conta Aura Premium para consultar os aparelhos.',
                unknown_limit:'Atualize as conexões do serviço para consultar o limite. O provedor ainda não informou um valor válido.',
                not_single:'O serviço informa mais de uma conexão permitida. A troca exclusiva é usada apenas nos planos de uma conexão.',
                unavailable:'Controle de aparelhos aguardando configuração no servidor Aura.',
                unsupported:'Este navegador não oferece os recursos necessários para controlar aparelhos.',
                demo:'A demonstração não consulta aparelhos reais.'};
              if(messages[r.state])status.textContent=messages[r.state];
              else if(r.owner){
                status.textContent=(r.owner.name||'Aparelho Aura')+' · Perfil '+(r.owner.profile||'Principal')+
                  ' · Última confirmação: '+new Date(r.owner.last_seen_at).toLocaleTimeString()+
                  '. Somente versões atualizadas do Aura aparecem aqui. A liberação do provedor pode demorar.';
                stopButton.style.display='';
              }else status.textContent='Nenhuma reprodução coordenada pelo Aura nesta conta e serviço. Outros players e versões antigas não aparecem nesta consulta.';
            },function(){status.textContent='Não foi possível consultar os aparelhos. Confira sua conexão e tente novamente.';})
              .then(function(){b.disabled=false;});
          });
        }
        root.appendChild(card); paint(false);
        return result;
      };
    }
  }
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
    installNavigation(api, options);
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
  global.AuraExperience = {install: install, installNavigation: installNavigation,
    connectionInfo: connectionInfo, playbackMessage: playbackMessage};
})(window);

