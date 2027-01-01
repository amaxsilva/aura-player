/* Stub da ponte nativa (window.AuraAndroid) injetado via addInitScript ANTES
   do android.js/app.js. Simula o player Media3 do APK v4:
   - registra toda chamada em window.__E2E_NATIVE__.calls [{method,args,at}]
   - emite eventos via window.__AuraNativePlayerEvent({type,position,duration,
     buffered,paused,errorCode,tracks:{audio,subtitles}}) com posição avançando
   - erro sob demanda: __E2E_NATIVE__.failNextLoads = n (próximos n playerLoad
     emitem error) ou __E2E_NATIVE__.emitError(code) / .emitEnded()
   Também cobre os métodos legados da ponte (isTv/setPlayerActive/
   setInputFocused/exit) para o overlay funcionar fora do aparelho. */
(function () {
  'use strict';
  var calls = [];
  var timer = null;
  var state = {
    url: null, position: 0, duration: 0, paused: true, playing: false,
    audio: [
      { label: 'Português', language: 'por', selected: true },
      { label: 'Inglês', language: 'eng', selected: false }
    ],
    subtitles: [
      { label: 'Português', language: 'por', selected: true },
      { label: 'Inglês', language: 'eng', selected: false }
    ],
    subtitleStyle: null
  };

  function tracks() {
    return {
      audio: state.audio.map(function (t) { return { label: t.label, language: t.language, selected: !!t.selected }; }),
      subtitles: state.subtitles.map(function (t) { return { label: t.label, language: t.language, selected: !!t.selected }; })
    };
  }
  function emit(type, extra) {
    var ev = {
      type: type,
      position: state.position,
      duration: state.duration,
      buffered: state.position + 30,
      paused: state.paused,
      ended: type === 'ended',
      errorCode: 0,
      tracks: tracks(),
      audio: tracks().audio,        // formato do MainActivity real (topo)
      subtitles: tracks().subtitles,
      url: state.url
    };
    if (extra) for (var k in extra) ev[k] = extra[k];
    ctl.events.push({ type: type, position: ev.position, errorCode: ev.errorCode });
    if (typeof window.__AuraNativePlayerEvent === 'function') {
      try { window.__AuraNativePlayerEvent(ev); } catch (e) { ctl.handlerErrors.push(String(e && e.message || e)); }
    } else {
      ctl.undelivered.push(type);
    }
  }
  function stopTimer() { if (timer) { clearInterval(timer); timer = null; } }
  function startTimer() {
    stopTimer();
    var last = Date.now();
    timer = setInterval(function () {
      var now = Date.now();
      if (!state.paused && state.playing) {
        state.position += (now - last) / 1000;
        if (state.duration > 0 && state.position >= state.duration) {
          state.position = state.duration;
          state.paused = true; state.playing = false;
          emit('timeupdate'); emit('ended');
          stopTimer();
          return;
        }
        emit('timeupdate');
      }
      last = now;
    }, 200);
  }
  function record(method, args) {
    calls.push({ method: method, args: Array.prototype.slice.call(args), at: Date.now() });
  }

  var ctl = {
    calls: calls,
    events: [],
    undelivered: [],
    handlerErrors: [],
    failNextLoads: 0,
    failErrorCode: 4,
    state: state,
    rebuffer: function (ms) {
      var url = state.url;
      var resume = !state.paused;
      state.playing = false; state.paused = true;
      emit('waiting'); emit('state');
      setTimeout(function () {
        if (state.url !== url) return;
        state.paused = !resume; state.playing = resume;
        if (resume) { startTimer(); emit('playing'); }
        emit('state');
      }, ms || 1000);
    },
    emitError: function (code) {
      state.paused = true; state.playing = false; stopTimer();
      emit('error', { errorCode: code || 4 });
    },
    emitEnded: function () {
      if (state.duration > 0) state.position = state.duration;
      state.paused = true; state.playing = false; stopTimer();
      emit('timeupdate'); emit('ended');
    },
    callsOf: function (method) { return calls.filter(function (c) { return c.method === method; }); },
    clear: function () { calls.length = 0; ctl.events.length = 0; }
  };
  window.__E2E_NATIVE__ = ctl;

  window.AuraAndroid = {
    /* legados do overlay */
    isTv: function () { record('isTv', arguments); return /[?&]tv=1/.test(location.search); },
    setPlayerActive: function (active) { record('setPlayerActive', arguments); },
    setInputFocused: function (focused) { record('setInputFocused', arguments); },
    exit: function () { record('exit', arguments); },
    /* player nativo (v4) */
    playerLoad: function (url) {
      record('playerLoad', arguments);
      state.url = String(url || '');
      state.position = 0;
      state.duration = /\/live\//.test(state.url) ? null : 5400; // live: duration null, como o nativo
      state.paused = true; state.playing = false;
      stopTimer();
      if (ctl.failNextLoads > 0) {
        ctl.failNextLoads--;
        setTimeout(function () { ctl.emitError(ctl.failErrorCode); }, 60);
        return;
      }
      setTimeout(function () {
        emit('loadedmetadata');
        emit('canplay');
        emit('tracks');
      }, 40);
    },
    playerPlay: function () {
      record('playerPlay', arguments);
      if (!state.url) return;
      state.paused = false; state.playing = true;
      startTimer();
      setTimeout(function () { emit('playing'); emit('timeupdate'); }, 30);
    },
    playerPause: function () {
      record('playerPause', arguments);
      state.paused = true;
      setTimeout(function () { emit('pause'); emit('paused'); emit('timeupdate'); }, 20);
    },
    playerSeek: function (seconds) {
      record('playerSeek', arguments);
      var t = Number(seconds) || 0;
      if (state.duration > 0) t = Math.max(0, Math.min(t, state.duration));
      state.position = t;
      emit('seeking');
      setTimeout(function () { emit('seeked'); emit('timeupdate'); }, 30);
    },
    playerStop: function () {
      record('playerStop', arguments);
      state.paused = true; state.playing = false; state.url = null; state.position = 0;
      stopTimer();
      emit('stopped');
    },
    playerSelectAudio: function (i) {
      record('playerSelectAudio', arguments);
      // Como o Media3: evento de faixas é assíncrono e só quando muda
      // (emitir sempre/síncrono criaria loop com applyTrackPrefs do app).
      var changed = state.audio.some(function (t, j) { return t.selected !== (j === i); });
      state.audio.forEach(function (t, j) { t.selected = j === i; });
      if (changed) setTimeout(function () { emit('tracks'); emit('timeupdate'); }, 0);
    },
    playerSelectSubtitle: function (i) {
      record('playerSelectSubtitle', arguments);
      var changed = state.subtitles.some(function (t, j) { return t.selected !== (j === i); });
      state.subtitles.forEach(function (t, j) { t.selected = j === i; }); // -1 = desligada
      if (changed) setTimeout(function () { emit('tracks'); emit('timeupdate'); }, 0);
    },
    playerSetSubtitleStyle: function (size, bg) {
      record('playerSetSubtitleStyle', arguments);
      state.subtitleStyle = { size: size, bg: bg };
    }
  };
})();

