const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(__dirname+'/../app/app.js','utf8');
function harness() {
  const memory = new Map(), pending = [], elements = {}, intervals=new Map(), timeouts=new Map(); let timerId=0;
  class XHR {
    open(method,url) {this.method=method;this.url=url;}
    setRequestHeader() {}
    send(body) {this.body=body ? JSON.parse(body) : null;pending.push(this);}
    abort() {if (this.onabort) this.onabort();}
    done(data,status=200) {this.status=status;this.responseText=JSON.stringify(data);this.onload();}
  }
  const localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k)};
  const document={readyState:'loading',addEventListener(){},getElementById(id) {
    return elements[id] ||= {textContent:'',classList:{add(){},remove(){},toggle(){}},style:{}};
  }};
  const context=vm.createContext({window:{localStorage},document,console,Promise,Date,Math,JSON,
    setTimeout:fn=>{timeouts.set(++timerId,fn);return timerId;},clearTimeout:id=>timeouts.delete(id),setInterval:fn=>{intervals.set(++timerId,fn);return timerId;},clearInterval:id=>intervals.delete(id),XMLHttpRequest:XHR});
  vm.runInContext(source.replace(/\}\)\(\);\s*$/, 'window.testing = {Demo:Demo, Sync:Sync, Store:Store, Xtream:Xtream, LS:LS, Player:Player, syncLocalHash:syncLocalHash, Home:Home, ExpiryNotice:ExpiryNotice, CONFIG:CONFIG, Support:Support, Modal:Modal, Screens:Screens, Focus:Focus};})();'),context);
  const api=context.window.testing;
  // Testes do motor de sync usam config falsa; o app publicado roda Local (config vazia).
  api.CONFIG.SUPABASE_URL='https://project.example'; api.CONFIG.SUPABASE_ANON_KEY='public-test-key';
  return {...api,memory,pending,elements,intervals,timeouts,document};
}
function account(h,user='alice',server='https://example.com') {
  const c={server,username:user,password:'private'};h.Xtream.setCreds(c);h.Sync.selectAccount(c);return c;
}
function session(h,id='alice') {h.Sync.saveSession({access_token:'access-'+id,refresh_token:'refresh-'+id,expires_in:3600,user:{id}});}
function favorite(h,id='movie1') {h.Store.toggleFav({type:'movie',id,name:'Filme'});h.Store.flushNow();}
const tick = () => new Promise(resolve=>setImmediate(resolve));

test('dados legados ficam intactos e não são importados',()=>{
  const h=harness();h.LS.set('favorites',{old:'preservado'});h.LS.set('sync_pending',{old:1});h.LS.set('sb_session',{access_token:'old'});
  account(h);assert.equal(Object.keys(h.Store.favs).length,0);assert.equal(h.Sync.session,null);assert.equal(h.LS.get('favorites',{}).old,'preservado');
});
test('A e B na mesma TV têm favoritos e pendências separados',()=>{
  const h=harness();account(h);session(h);favorite(h);
  h.Store.setProgress({content_type:'movie',content_id:'movie1',position_seconds:123});h.Store.flushNow();
  const a=h.Sync.scope;account(h,'bob');assert.notEqual(a,h.Sync.scope);assert.equal(h.Store.isFav('movie','movie1'),false);assert.equal(h.Store.getProgress('movie','movie1'),null);assert.equal(h.Sync.pendingCount(),0);
  favorite(h,'movie2');account(h);assert.equal(h.Store.isFav('movie','movie1'),true);assert.equal(h.Store.isFav('movie','movie2'),false);assert.equal(h.Store.getProgress('movie','movie1').position_seconds,123);assert.equal(h.Sync.pendingCount(),1);
});
test('mesmo usuário em outro provedor é outra conta',()=>{
  const h=harness();account(h);favorite(h);account(h,'alice','https://other.example');assert.equal(h.Store.isFav('movie','movie1'),false);
});
test('autenticação usa apenas URL/usuário/senha IPTV e salva sessão individual',async()=>{
  const h=harness();const c=account(h);h.Sync.afterLogin=()=>Promise.resolve();const task=h.Sync.connectIptv();assert.equal(h.pending.length,1);assert.deepEqual(JSON.parse(JSON.stringify(h.pending[0].body)),c);
  assert.match(h.pending[0].url,/functions\/v1\/iptv-login$/);h.pending[0].done({access_token:'a',refresh_token:'r',expires_in:3600,identity_version:3,user:{id:'uid'}});assert.equal(await task,true);assert.equal(h.Sync.session.user.id,'uid');
});
test('login atrasado de A não instala sessão na conta B',async()=>{
  const h=harness();account(h);const task=h.Sync.connectIptv();const old=h.pending[0];account(h,'bob');old.done({access_token:'a',refresh_token:'r',user:{id:'A'}});assert.equal(await task,false);assert.equal(h.Sync.session,null);
});
test('pull atrasado de A não mescla favoritos em B',async()=>{
  const h=harness();account(h);session(h);const sid=h.Xtream.sourceId;const task=h.Sync.pullAll();await tick();const old=[...h.pending];account(h,'bob');for(const r of old)r.done([{source_id:sid,content_type:'movie',content_id:'secret',client_updated_at:new Date().toISOString()}]);await task;assert.equal(Object.keys(h.Store.favs).length,0);
});
test('troca entre lotes não envia favoritos de A com sessão B',async()=>{
  const h=harness();account(h);session(h);favorite(h);const key=h.Store.setProgress({content_type:'movie',content_id:'movie1',position_seconds:30});h.Sync.enqueue('progress',key);
  const task=h.Sync.flush();await tick();const first=h.pending[0];assert.match(first.url,/sync_watch_history$/);first.done(1);account(h,'bob');session(h,'bob');await task;assert.equal(h.pending.length,1);assert.equal(h.Sync.pendingCount(),0);
});
test('refresh atrasado não restaura sessão da conta anterior',async()=>{
  const h=harness();account(h);session(h);h.Sync.session.expires_at=0;const task=h.Sync.token(false);const old=h.pending[0];account(h,'bob');old.done({access_token:'old',refresh_token:'old',user:{id:'alice'}});await assert.rejects(task);assert.equal(h.Sync.session,null);
});
test('falha no serviço mantém favorito local e pendência',async()=>{
  const h=harness();account(h);favorite(h);const task=h.Sync.connectIptv();h.pending[0].done({code:'provider_unavailable'},502);assert.equal(await task,false);assert.equal(h.Store.isFav('movie','movie1'),true);assert.equal(h.Sync.pendingCount(),1);assert.match(h.Sync.lastError,/provedor/);
});
test('mudança da identidade remota bloqueia mistura dos saves existentes',async()=>{
  const h=harness();account(h);h.LS.set(h.Sync.storageKey('owner'),'old-owner');favorite(h);const task=h.Sync.connectIptv();h.pending[0].done({access_token:'new',refresh_token:'new',identity_version:3,user:{id:'new-owner'}});assert.equal(await task,false);assert.equal(h.Sync.session,null);assert.equal(h.Store.isFav('movie','movie1'),true);
});
test('reconectar carrega dados remotos para a sessão correta',async()=>{
  const h=harness();account(h);session(h);const sid=h.Xtream.sourceId;const task=h.Sync.pullAll();await tick();h.pending[0].done([]);h.pending[1].done([{source_id:sid,content_type:'movie',content_id:'cloud',title:'Nuvem',client_updated_at:new Date().toISOString(),is_deleted:false}]);h.pending[2].done([]);assert.equal(await task,true);assert.equal(h.Store.isFav('movie','cloud'),true);
});
test('ícone SVG no botão e ação próximo episódio foram preservados',()=>{
  const html=fs.readFileSync(__dirname+'/../app/index.html','utf8');assert.match(html, /id="p-next-ep"[^>]*>Próximo episódio <svg/);assert.doesNotMatch(html,/Próximo episódio ▸/);
  const h=harness();h.Player.ctx={type:'episode',episodes:[{id:'1'},{id:'2'}],epIndex:0};assert.equal(h.Player.nextEp().id,'2');h.Player.ctx.epIndex=1;assert.equal(h.Player.nextEp(),null);
});


test('SHA-256 local é compatível com vetores e UTF-8 do Node',()=>{
 const h=harness(), crypto=require('node:crypto');
 for(const x of ['', 'abc', 'a'.repeat(55),'a'.repeat(56),'a'.repeat(64),'a'.repeat(1000),'usuário 🎬 senha'])
  assert.equal(h.syncLocalHash(x),crypto.createHash('sha256').update(x).digest('hex'));
});
test('senha alterada não reutiliza sessão, favoritos ou fila da senha anterior',()=>{
 const h=harness(),c=account(h);session(h);favorite(h);const old=h.Sync.scope;
 const next={...c,password:'different'};h.Xtream.setCreds(next);h.Sync.selectAccount(next);
 assert.notEqual(h.Sync.scope,old);assert.equal(h.Sync.session,null);assert.equal(h.Sync.pendingCount(),0);assert.equal(h.Store.isFav('movie','movie1'),false);
 account(h);assert.equal(h.Store.isFav('movie','movie1'),true);assert.equal(h.Sync.session.user.id,'alice');
 assert.ok([...h.memory.keys()].every(k=>!k.includes('private')&&!k.includes('different')));
});
test('upgrade importa saves v2 sem owner uma única vez; nunca importa tokens',()=>{
 const h=harness();const c={server:'https://example.com',username:'alice',password:'private'};
 h.Xtream.setCreds(c);const old='v2.'+encodeURIComponent(JSON.stringify([c.server,c.username]))+'.';
 h.LS.set(old+'favorites',{old:{source_id:h.Xtream.sourceId,content_type:'movie',content_id:'old'}});
 h.LS.set(old+'session',{access_token:'old',refresh_token:'old',user:{id:'v2'}});
 h.Sync.selectAccount(c,true);assert.equal(h.Store.isFav('movie','old'),false);assert.equal(Object.keys(h.Store.favs).length,1);assert.equal(h.Sync.session,null);
 const changed={...c,password:'changed'};h.Xtream.setCreds(changed);h.Sync.selectAccount(changed,true);assert.equal(Object.keys(h.Store.favs).length,0);
 assert.ok(h.LS.get(old+'favorites',null));
});
test('upgrade não importa dados locais vinculados a outro UUID',()=>{
 const h=harness(),c={server:'https://example.com',username:'alice',password:'private'},old='v2.'+encodeURIComponent(JSON.stringify([c.server,c.username]))+'.';
 h.LS.set(old+'owner','old-uid');h.LS.set(old+'favorites',{old:{}});h.Xtream.setCreds(c);h.Sync.selectAccount(c,true);assert.equal(Object.keys(h.Store.favs).length,0);
});
test('app exige a função v3, recusando o login do modelo antigo',async()=>{
 const h=harness();account(h);const task=h.Sync.connectIptv();h.pending[0].done({access_token:'old',refresh_token:'old',user:{id:'old'}});
 assert.equal(await task,false);assert.equal(h.Sync.session,null);assert.match(h.Sync.lastError,/Atualize a função/);
});
test('sessão válida é reutilizada sem novo login no servidor',async()=>{
 const h=harness();account(h);session(h);h.Sync.afterLogin=()=>Promise.resolve();assert.equal(await h.Sync.connectIptv(),true);assert.equal(h.pending.length,0);
});
test('app continua ES5 e contrato de login/identidade preservado',()=>{
 require('acorn').parse(source,{ecmaVersion:5});
 assert.match(source,/identity_version !== 3/);assert.match(source,/functions\/v1\/iptv-login/);
 assert.match(source,/NEXT_EPISODE_NOTICE_SECONDS: 120/);assert.doesNotMatch(source,/data-section="home"/);
});

test('falha ao buscar saves não é ocultada por flush de fila vazia',async()=>{
 const h=harness();account(h);session(h);h.Sync.registerDevice=()=>Promise.resolve();
 const p=h.Sync.afterLogin();await tick();assert.equal(h.pending.length,3);
 for(const r of h.pending)r.done({message:'permission denied'},403);
 await p;assert.equal(h.Sync.status,'error');assert.ok(h.Sync.lastError);
 await h.Sync.flush();assert.equal(h.Sync.status,'error');assert.ok(h.Sync.lastError);
});


test('ocultar filme e série mantém o progresso e isola a conta local',()=>{
 const h=harness();account(h);
 h.Store.setProgress({content_type:'movie',content_id:'m1',position_seconds:100,duration_seconds:1000,completed:false,title:'Filme'});
 h.Store.setProgress({content_type:'episode',content_id:'e1',series_id:'s1',season_number:1,episode_number:2,position_seconds:200,duration_seconds:1000,completed:false});
 assert.equal(h.Store.continueItems('movie').length,1);assert.equal(h.Store.continueItems('series').length,1);
 h.Store.setContinueHidden('movie','m1',true);h.Store.setContinueHidden('series','s1',true);h.Store.flushNow();
 assert.equal(h.Store.continueItems('movie').length,0);assert.equal(h.Store.continueItems('series').length,0);
 assert.equal(h.Store.getProgress('movie','m1').position_seconds,100);assert.equal(h.Store.getProgress('episode','e1').completed,false);
 account(h,'bob');assert.equal(h.Store.isContinueHidden('movie','m1'),false);
 account(h);assert.equal(h.Store.isContinueHidden('movie','m1'),true);
 h.Store.setContinueHidden('movie','m1',false);assert.equal(h.Store.continueItems('movie').length,1);
});
test('remoção sincroniza em lote e sai da fila após confirmação',async()=>{
 const h=harness();account(h);session(h);h.Store.setContinueHidden('series','s1',true);
 const p=h.Sync.flush();await tick();assert.equal(h.pending.length,1);assert.match(h.pending[0].url,/rpc\/sync_continue_preferences$/);
 assert.equal(h.pending[0].body.p_items[0].is_hidden,true);h.pending[0].done(1);await p;assert.equal(h.Sync.pendingCount(),0);
});
test('preferência remota oculta a série em outra TV e respeita atualização mais recente',()=>{
 const h=harness();account(h);h.Store.setProgress({content_type:'episode',content_id:'e1',series_id:'s1',position_seconds:100});
 const row={source_id:h.Xtream.sourceId,content_type:'series',content_id:'s1',is_hidden:true,client_updated_at:'2026-01-01T00:00:00Z'};
 h.Store.mergeRemote('continue',[row]);assert.equal(h.Store.continueItems('series').length,0);
 h.Store.setContinueHidden('series','s1',false);h.Store.mergeRemote('continue',[row]);assert.equal(h.Store.isContinueHidden('series','s1'),false);
});
test('paginação das remoções inclui mais de mil títulos',async()=>{
 const h=harness();account(h);session(h);const p=h.Sync.pullContinuePrefs();await tick();
 h.pending[0].done(Array.from({length:1000},(_,i)=>({content_id:String(i)})));await tick();
 assert.match(h.pending[1].url,/offset=1000/);h.pending[1].done([{content_id:'1000'}]);assert.equal((await p).length,1001);
});
test('série mostra episódio e progresso da posição mais recente',()=>{
 const h=harness();account(h);h.Store.setProgress({content_type:'episode',content_id:'e',series_id:'s',season_number:2,episode_number:4,position_seconds:100,duration_seconds:1000});
 const d=h.Store.progressInfo({type:'series',id:'s'});assert.equal(d.ratio,.1);assert.equal(d.label,'T2 · Ep. 4');
});
function countdownHarness(){
 const h=harness();account(h);h.Player.ctx={type:'episode',id:'1',episodes:[{id:'1'},{id:'2',num:2,season:1}],epIndex:0};
 h.Player.v={duration:1000,currentTime:939,paused:false,seeking:false};h.Player.state='playing';h.Player.hideOsd=()=>{};h.Player.showOsd=()=>{};
 return h;
}
test('aviso começa faltando 2 min, conta o tempo restante, pausa e avança no fim',()=>{
 const h=countdownHarness();let next=0;h.Player.playNext=()=>{next++;h.Player.clearTimer('countdown');};
 h.Player.v.currentTime=879;h.Player.checkCountdown();assert.equal(h.intervals.size,0);
 h.Player.v.currentTime=880;h.Player.checkCountdown();assert.equal(h.Player.cdLeft,120);
 const run=()=>h.intervals.get(h.Player.timers.countdown)();h.Player.v.paused=true;run();assert.equal(h.Player.cdLeft,120);
 h.Player.v.paused=false;h.document.hidden=true;run();assert.equal(h.Player.cdLeft,120);h.document.hidden=false;
 h.Player.v.currentTime=999;run();assert.equal(h.Player.cdLeft,1);assert.equal(next,0);
 h.Player.v.currentTime=1000;run();assert.equal(next,1);
});
test('cancelar bloqueia nova contagem no episódio e sem próximo não há aviso',()=>{
 const h=countdownHarness();h.Player.v.currentTime=880;h.Player.checkCountdown();h.Player.cancelCountdown();assert.equal(h.Player.cdCancelled,true);assert.equal(h.intervals.size,0);
 h.Player.checkCountdown();assert.equal(h.intervals.size,0);h.Player.ctx.epIndex=1;h.Player.cdCancelled=false;h.Player.checkCountdown();assert.equal(h.intervals.size,0);
});
test('Próximo imediato marca o episódio concluído no aviso e inicia o seguinte',()=>{
 const h=countdownHarness();h.Player.v.currentTime=880;h.Player.checkCountdown();let save,started;
 h.Player.saveProgress=(remote,completed)=>{save={remote,completed};};h.Player.start=ctx=>{started=ctx;};
 h.Player.playNext();assert.equal(save.completed,true);assert.equal(started.id,'2');assert.equal(started.epIndex,1);assert.equal(h.intervals.size,0);
});
test('validade avisa só nos últimos cinco dias com data válida e não vencida',()=>{
 const h=harness(),now=Date.now(),info=days=>({exp_date:String((now+days*86400000)/1000)});
 for(const days of [5,3,1])assert.equal(h.ExpiryNotice.due(info(days),now).days,days);
 for(const i of [info(6),info(-1),{exp_date:'0'},{exp_date:'abc'},{}])assert.equal(h.ExpiryNotice.due(i,now),null);
});
test('e-mail de suporte vazio ou inválido não inventa canal; aceita endereço configurado',()=>{
 const h=harness();assert.equal(h.Support.email(),'costac404@gmail.com');h.CONFIG.SUPPORT_EMAIL='';assert.equal(h.Support.email(),'');h.CONFIG.SUPPORT_EMAIL='invalid';assert.equal(h.Support.email(),'');
 h.CONFIG.SUPPORT_EMAIL='suporte@example.com';assert.equal(h.Support.email(),'suporte@example.com');
});

test('aviso de validade aparece uma vez por dia, por conta, e não interrompe o player',()=>{
 const h=harness();account(h);h.Xtream.userInfo={exp_date:String(Math.floor(Date.now()/1000)+3*86400)};
 h.Screens.top=()=>h.Home;let notices=0;h.Modal.show=()=>{notices++;};h.Player.ctx=null;
 const run=()=>{const work=[...h.timeouts.values()];h.timeouts.clear();for(const f of work)f();};
 h.ExpiryNotice.check();run();assert.equal(notices,1);h.ExpiryNotice.check();run();assert.equal(notices,1);
 account(h,'bob');h.Player.ctx={type:'episode'};h.ExpiryNotice.check();run();assert.equal(notices,1);
 h.Player.ctx=null;h.ExpiryNotice.check();run();assert.equal(notices,2);
 h.Xtream.userInfo={exp_date:String(Math.floor(Date.now()/1000)+30*86400)};h.ExpiryNotice.check();run();assert.equal(notices,2);
});
test('aviso agendado da conta antiga não aparece depois de trocar a conta',()=>{
 const h=harness();account(h);h.Xtream.userInfo={exp_date:String(Math.floor(Date.now()/1000)+86400)};h.Screens.top=()=>h.Home;
 let notices=0;h.Modal.show=()=>{notices++;};h.ExpiryNotice.check();account(h,'bob');
 for(const f of h.timeouts.values())f();assert.equal(notices,0);
});

test('base mesclada: Local padrão, id novo e demonstração isolada',()=>{
  const info=JSON.parse(fs.readFileSync(__dirname+'/../app/appinfo.json','utf8'));
  assert.equal(info.id,'com.amaxsilva.aura.player'); assert.equal(info.version,'2.0.0');
  assert.match(source,/SUPABASE_URL: ''/); assert.match(source,/Ver demonstração|login-demo/);
  const h=harness(); h.CONFIG.SUPABASE_URL=''; h.CONFIG.SUPABASE_ANON_KEY='';
  assert.equal(h.Sync.configured(),false);
  assert.equal(h.Demo.response({}).user_info.username,'demonstracao');
  assert.ok(h.Demo.response({action:'get_vod_streams'}).length>=3);
  assert.match(h.Demo.streamUrl('movie','9101'),/^https:/);
});
