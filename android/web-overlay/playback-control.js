/* Transferência cooperativa entre aparelhos da mesma Conta Aura Premium.
   Requer a migração 007. Nunca recebe ou envia credenciais do IPTV. */
(function (global) {
  'use strict';
  function create(api, options) {
    options = options || {};
    var P=api.Player, S=api.Sync, X=api.Xtream, M=api.Modal, timer=null, poll=null;
    var held=null, pending=null, generation=0, inflight=false, lastPing=0, unavailable=false;
    var start=P.start, close=P.close, onClose=P.onClose;
    function uuid() {
      if (!global.crypto || !global.crypto.getRandomValues) return null;
      var a=new Uint8Array(16); global.crypto.getRandomValues(a);
      a[6]=(a[6]&15)|64; a[8]=(a[8]&63)|128;
      var h=Array.prototype.map.call(a,function(n){return ('0'+n.toString(16)).slice(-2);}).join('');
      return h.slice(0,8)+'-'+h.slice(8,12)+'-'+h.slice(12,16)+'-'+h.slice(16,20)+'-'+h.slice(20);
    }
    var session=uuid();
    function eligibility() {
      if (api.Demo && api.Demo.active) return 'demo';
      if (!S || !S.hasSession() || !S.isPremium() || !(S.session.user && S.session.user.id)) return 'signed_out';
      var n=X && X.userInfo && Number(X.userInfo.max_connections);
      if (!(n>0)) return 'unknown_limit';
      if (n!==1) return 'not_single';
      if (!session) return 'unsupported';
      if (unavailable) return 'unavailable';
      return 'ready';
    }
    function snapshot() {
      var name=S.deviceName(), platform=options.platform || 'web';
      if (/^TV LG [A-F0-9]{4}$/.test(name)) name=(platform==='android-tv'?'Android TV ':platform==='web'?'Navegador ':'Android ')+S.deviceKey.slice(0,4).toUpperCase();
      var profile=api.ViewerProfiles && api.ViewerProfiles.current ? api.ViewerProfiles.current().name : (api.Store.profileId || 'Principal');
      return {source:X.sourceId, uid:S.session.user.id, device:S.deviceKey, session:session,
        name:name, platform:platform, profile:profile};
    }
    function current(l) {
      return !!(l && S.session && S.session.user && S.session.user.id===l.uid && X.sourceId===l.source);
    }
    function rpc(action,l) {
      return S.rest('POST','rpc/aura_playback_control',{
        p_source_id:l.source,p_device_id:l.device,p_session_id:l.session,
        p_device_name:l.name,p_platform:l.platform,p_profile:l.profile,p_action:action
      });
    }
    function missing(e) { return e && (e.status===404 || e.code==='PGRST202' || (e.data && e.data.code==='PGRST202')); }
    function notify(text) { if(api.Toast) api.Toast.show(text,6500); }
    function quiet(action,l) { if(current(l)) return rpc(action,l).catch(function(){}); return Promise.resolve(); }
    function cancelPending() {
      generation++; clearTimeout(poll); poll=null;
      var l=pending, wasHeld=!!(l && held && held.session===l.session); pending=null;
      if(l) quiet('cancel',l).then(function(){
        if(!wasHeld && (!held || held.session!==l.session)) return quiet('release',l);
      });
    }
    function releaseAfterStop(l,fn) {
      if (!l) return fn();
      var v=P.v, native=!!(global.AuraAndroid && global.AuraAndroid.playerStop);
      var event=native?'stopped':'emptied', done=false;
      function release() {
        if(done)return; done=true; v.removeEventListener(event,release); quiet('release',l);
      }
      v.addEventListener(event,release);
      var result=fn();
      // HTMLMediaElement.load limpa a fonte sincronamente; no Media3
      // aguardamos o evento nativo emitido APÓS stop/clearMediaItems.
      if(!native && !v.getAttribute('src') && v.readyState===0) release();
      // Sem confirmação nativa não há ACK falso: o lease expira no servidor.
      setTimeout(function(){if(!done)v.removeEventListener(event,release);},10000);
      return result;
    }
    function stop(message) {
      var l=held; held=null; clearInterval(timer); timer=null;
      if(M.open) M.close(true);
      releaseAfterStop(l,function(){return close.call(P);});
      notify(message);
    }
    function heartbeat() {
      if(!held || inflight || Date.now()-lastPing<4500)return;
      if(!current(held) || eligibility()!=='ready') {stop('A reprodução foi encerrada após a alteração da conta ou do serviço.');return;}
      var l=held; inflight=true; lastPing=Date.now();
      rpc('heartbeat',l).then(function(r){
        inflight=false; if(held!==l)return;
        if(r.state==='stop_requested') stop('A reprodução foi transferida para '+(r.requested_by||'outro aparelho da sua Conta Aura')+'.');
        else if(r.state!=='owned') stop('Esta reprodução perdeu a sessão ativa no Aura. Você pode iniciar novamente.');
      },function(){inflight=false;if(held===l)stop('A reprodução foi encerrada porque não foi possível confirmar a sessão no Aura. Tente novamente.');});
    }
    function begin(ctx,l) {
      held=l; pending=null; clearTimeout(poll); poll=null;
      if(M.open)M.close(true);
      lastPing=Date.now(); clearInterval(timer);
      timer=setInterval(heartbeat,5000);
      start.call(P,ctx);
    }
    function cancelScreen() {
      cancelPending();
      if(!P.ctx && api.Screens.top()===P) close.call(P);
    }
    function failure(ctx,l,e) {
      pending=null;
      if(missing(e) && !held) {
        unavailable=true;
        notify('Controle de aparelhos ainda não configurado no Aura. A reprodução segue com o limite do seu provedor.');
        if(ctx)start.call(P,ctx);
        return;
      }
      M.show({title:'Não foi possível verificar a reprodução',
        text:'Confira sua conexão e tente novamente. Nenhuma reprodução foi iniciada por esta solicitação.',
        buttons:[{label:'Tentar novamente',primary:true,action:function(){claim(ctx,false);}},
          {label:'Cancelar',action:cancelScreen}],onCancel:cancelScreen});
    }
    function waitForRelease(ctx,l,g) {
      var until=Date.now()+55000;
      M.show({title:'Aguardando o outro aparelho',text:'O Aura pediu para encerrar a reprodução anterior. A liberação pelo provedor pode levar alguns segundos.',
        buttons:[{label:'Cancelar',action:cancelScreen}],onCancel:cancelScreen});
      function check() {
        if(g!==generation || !current(l))return;
        rpc('status',l).then(function(r){
          if(g!==generation)return;
          if(r.state==='owned') {
            if(ctx)begin(ctx,l);
            else {pending=null;M.close(true);quiet('release',l);notify('Sessão anterior liberada no Aura. Você pode assistir neste aparelho.');}
          } else if(r.state!=='waiting' || Date.now()>until) {
            cancelPending();M.show({title:'Não foi possível concluir a troca',
              text:'O outro aparelho não confirmou a liberação ou a solicitação perdeu a vez. Encerre a reprodução nele e tente novamente.',
              buttons:[{label:'Entendi',action:cancelScreen}],onCancel:cancelScreen});
          } else poll=setTimeout(check,1000);
        },function(e){if(g===generation)failure(ctx,l,e);});
      }
      check();
    }
    function claim(ctx,takeover) {
      if(eligibility()!=='ready') {notify('O controle de aparelhos não está disponível para esta conta ou serviço.');return;}
      cancelPending();
      var l=held && current(held) ? held : snapshot(), g=++generation;
      if(l!==held)l.session=uuid();
      pending=l;
      rpc(takeover?'takeover':'claim',l).then(function(r){
        if(g!==generation || !current(l)) {quiet('cancel',l).then(function(){
          if(!held || held.session!==l.session) return quiet('release',l);
        });return;}
        if(r.state==='owned') {
          if(ctx)begin(ctx,l);else{pending=null;quiet('release',l);notify('Nenhuma reprodução anterior precisa ser encerrada.');}
        } else if(r.state==='stop_requested') {pending=null;held=l;stop('Outro aparelho já solicitou esta reprodução.');}
        else if(r.state==='waiting')waitForRelease(ctx,l,g);
        else {
          pending=null;
          var owner=r.owner||{};
          M.show({title:'Reprodução em outro aparelho',
            text:(owner.name||'Outro aparelho Aura')+(owner.profile?' · Perfil '+owner.profile:'')+
              '\nÚltima confirmação: '+(owner.last_seen_at?new Date(owner.last_seen_at).toLocaleTimeString():'não informada')+
              '\nDeseja pedir a liberação para usar aqui? Players externos e versões antigas não recebem este comando.',
            buttons:[{label:ctx?'Assistir neste aparelho':'Encerrar no outro aparelho',primary:true,action:function(){claim(ctx,true);}},
              {label:'Cancelar',action:cancelScreen}],onCancel:cancelScreen});
        }
      },function(e){if(g===generation)failure(ctx,l,e);});
    }
    P.start=function(ctx) {
      if(eligibility()!=='ready')return start.call(P,ctx);
      if(held && !current(held))stop('O serviço foi alterado.');
      claim(ctx,false);
    };
    P.close=function(){
      cancelPending(); clearInterval(timer);timer=null;
      var l=held;held=null;
      var args=arguments;
      return releaseAfterStop(l,function(){return close.apply(P,args);});
    };
    P.onClose=function(){
      cancelPending();clearInterval(timer);timer=null;
      var l=held,args=arguments;held=null;
      return releaseAfterStop(l,function(){return onClose.apply(P,args);});
    };
    if(P.v)P.v.addEventListener('timeupdate',heartbeat);
    return {eligibility:eligibility,
      inspect:function(){
        var e=eligibility();
        if(e!=='ready')return Promise.resolve({state:e});
        return rpc('status',snapshot()).catch(function(err){if(missing(err)){unavailable=true;return {state:'unavailable'};}throw err;});
      },
      requestStop:function(){if(held)stop('Reprodução encerrada neste aparelho.');else if(eligibility()==='ready')claim(null,false);},
      heartbeat:heartbeat};
  }
  function install(api,options) {
    if(api.PlaybackControl)return api.PlaybackControl;
    api.PlaybackControl=create(api,options);
    return api.PlaybackControl;
  }
  global.AuraPlaybackControl={install:install,create:create};
})(window);
