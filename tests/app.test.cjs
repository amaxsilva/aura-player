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
  const localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k),key:i=>[...memory.keys()][i]??null,get length(){return memory.size;}};
  function fakeEl(tag) {
    const classes=new Set();
    const e={tagName:String(tag||'div').toUpperCase(),children:[],style:{},textContent:'',className:'',parentNode:null,_html:'',
      classList:{add:(...cs)=>cs.forEach(c=>classes.add(c)),remove:(...cs)=>cs.forEach(c=>classes.delete(c)),
        toggle:(c,f)=>{const on=f===undefined?!classes.has(c):!!f;if(on)classes.add(c);else classes.delete(c);return on;},
        contains:c=>classes.has(c)},
      appendChild(ch){ch.parentNode=e;e.children.push(ch);return ch;},
      removeChild(ch){e.children=e.children.filter(x=>x!==ch);ch.parentNode=null;return ch;},
      setAttribute(k,v){e[k]=v;},getAttribute(k){return e[k]??null;},removeAttribute(k){delete e[k];},
      querySelectorAll:()=>[],contains:()=>false};
    Object.defineProperty(e,'innerHTML',{get:()=>e._html,set:v=>{e._html=v;if(v==='')e.children=[];}});
    return e;
  }
  const document={readyState:'loading',addEventListener(){},createElement:tag=>fakeEl(tag),getElementById(id) {
    return elements[id] ||= fakeEl('div');
  }};
  const context=vm.createContext({window:{localStorage,atob:(x)=>Buffer.from(x,'base64').toString('binary')},document,console,Promise,Date,Math,JSON,
    setTimeout:fn=>{timeouts.set(++timerId,fn);return timerId;},clearTimeout:id=>timeouts.delete(id),setInterval:fn=>{intervals.set(++timerId,fn);return timerId;},clearInterval:id=>intervals.delete(id),XMLHttpRequest:XHR});
  vm.runInContext(source.replace(/\}\)\(\);\s*$/, 'window.testing = {Demo:Demo, Sync:Sync, Store:Store, Xtream:Xtream, LS:LS, Player:Player, syncLocalHash:syncLocalHash, Home:Home, ExpiryNotice:ExpiryNotice, CONFIG:CONFIG, Support:Support, Modal:Modal, Screens:Screens, Focus:Focus, Parental:Parental, Catalog:Catalog, epgLine:epgLine, recentCategory:recentCategory, settingsNavIndex:settingsNavIndex, StartupSound:StartupSound, isAdultCategory:isAdultCategory, decodeB64:decodeB64, ViewerProfiles:ViewerProfiles, Trial:Trial, TrialScreen:TrialScreen, PROFILE_AVATARS:PROFILE_AVATARS, avatarSvg:avatarSvg, validAvatar:validAvatar, paintAvatar:paintAvatar, SubPrefs:SubPrefs, NextEpPrefs:NextEpPrefs, makeCard:makeCard, setCardImg:setCardImg, parseMovie:parseMovie, parseSeries:parseSeries, detailMeta:detailMeta, fmtDurationText:fmtDurationText, ageRatingText:ageRatingText};})();'),context);
  const api=context.window.testing;
  // Testes do motor de sync usam config falsa; o app publicado roda Local (config vazia).
  api.CONFIG.SUPABASE_URL='https://project.example'; api.CONFIG.SUPABASE_ANON_KEY='public-test-key';
  api.Sync.afterLogin=()=>Promise.resolve(); // testes de afterLogin restauram o comportamento via protótipo abaixo
  return {...api,memory,pending,elements,intervals,timeouts,document};
}
function account(h,user='alice',server='https://example.com') {
  const c={server,username:user,password:'private'};h.Xtream.setCreds(c);h.Sync.selectAccount(c);return c;
}
function session(h,id='alice') {h.Sync.saveSession({access_token:'access-'+id,refresh_token:'refresh-'+id,expires_in:3600,user:{id,email:id+'@example.com'}});h.Sync.entitlement={active:true,expires_at:new Date(Date.now()+365*86400000).toISOString()};h.Sync._entCheckedAt=Date.now();}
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
test('Premium: login usa e-mail/senha da Conta Aura, sem credencial do serviço',async()=>{
  const h=harness();account(h);const task=h.Sync.signIn('a@example.com','segredo');
  assert.equal(h.pending.length,1);assert.match(h.pending[0].url,/auth\/v1\/token\?grant_type=password$/);
  assert.deepEqual(JSON.parse(JSON.stringify(h.pending[0].body)),{email:'a@example.com',password:'segredo'});
  h.pending[0].done({access_token:'a',refresh_token:'r',expires_in:3600,user:{id:'uid',email:'a@example.com'}});
  await task;assert.equal(h.Sync.session.user.id,'uid');
});
test('Local sem Premium não chama o Supabase ao favoritar',()=>{
  const h=harness();account(h);favorite(h);
  assert.equal(h.Sync.active(),false);assert.equal(h.Sync.pendingCount(),0);assert.equal(h.pending.length,0);
  assert.equal(h.Store.isFav('movie','movie1'),true);
});
test('pull atrasado de A não mescla favoritos em B',async()=>{
  const h=harness();account(h);session(h);const sid=h.Xtream.sourceId;const task=h.Sync.pullAll();await tick();const old=[...h.pending];account(h,'bob');for(const r of old)r.done([{source_id:sid,content_type:'movie',content_id:'secret',client_updated_at:new Date().toISOString()}]);await task;assert.equal(Object.keys(h.Store.favs).length,0);
});
test('troca entre lotes não envia favoritos de A com sessão B',async()=>{
  const h=harness();account(h);session(h);favorite(h);const key=h.Store.setProgress({content_type:'movie',content_id:'movie1',position_seconds:30});h.Sync.enqueue('progress',key);
  const task=h.Sync.flush(true);await tick();await tick();await tick();const first=h.pending[0];assert.match(first.url,/sync_watch_history$/);first.done(1);account(h,'bob');session(h,'bob');await task;assert.equal(h.pending.length,1);assert.equal(h.Sync.pendingCount(),0);
});
test('refresh atrasado não restaura sessão da conta anterior',async()=>{
  const h=harness();account(h);session(h);h.Sync.session.expires_at=0;const task=h.Sync.token(false);const old=h.pending[0];account(h,'bob');await assert.rejects(task);assert.equal(h.Sync.session.user.id,'alice');
});
test('sem Premium ativo, flush não envia nada e dado fica local',async()=>{
  const h=harness();account(h);session(h);h.Sync.entitlement={active:false};favorite(h);
  await h.Sync.flush(true);assert.equal(h.pending.length,0);assert.equal(h.Store.isFav('movie','movie1'),true);
  assert.equal(h.Sync.planLabel(),'Local (grátis)');
});
test('entitlement expirado volta ao Local sem apagar dados da TV',()=>{
  const h=harness();account(h);session(h);favorite(h);
  h.Sync.entitlement={active:true,expires_at:new Date(Date.now()-1000).toISOString()};
  assert.equal(h.Sync.isPremium(),false);assert.equal(h.Sync.active(),false);
  assert.equal(h.Store.isFav('movie','movie1'),true);
});
test('reconectar carrega dados remotos para a sessão correta',async()=>{
  const h=harness();account(h);session(h);const sid=h.Xtream.sourceId;const task=h.Sync.pullAll(true);await tick();await tick();await tick();h.pending[0].done([]);h.pending[1].done([{source_id:sid,content_type:'movie',content_id:'cloud',title:'Nuvem',client_updated_at:new Date().toISOString(),is_deleted:false}]);assert.equal(await task,true);assert.equal(h.Store.isFav('movie','cloud'),true);
});
test('ícone SVG no botão e ação próximo episódio foram preservados',()=>{
  const html=fs.readFileSync(__dirname+'/../app/index.html','utf8');assert.match(html, /id="p-next-ep"[^>]*>Próximo episódio <svg/);assert.doesNotMatch(html,/Próximo episódio ▸/);
  const h=harness();h.Player.ctx={type:'episode',episodes:[{id:'1'},{id:'2'}],epIndex:0};assert.equal(h.Player.nextEp().id,'2');h.Player.ctx.epIndex=1;assert.equal(h.Player.nextEp(),null);
});
test('botão "Do início" usa SVG inline, sem glifo ausente na fonte da TV',()=>{
  assert.match(source,/var ICON_RESTART = '<svg viewBox="0 0 24 24"><path d="M12 5V1L7 6l5 5V7c3\.31 0 6 2\.69 6 6s-2\.69 6-6 6-6-2\.69-6-6H4c0 4\.42 3\.58 8 8 8s8-3\.58 8-8-3\.58-8-8-8z" fill="currentColor"\/><\/svg>';/);
  assert.match(source,/else if \(label\.indexOf\('↺'\) === 0\) glyph = ICON_RESTART;/);
  assert.match(source,/label\.replace\(\/\^?\[▶↺\]\\s\*\/, ''\)/);
  assert.match(source,/↺  Do início/);assert.match(source,/↺  Episódio do início/);
});


test('SHA-256 local é compatível com vetores e UTF-8 do Node',()=>{
 const h=harness(), crypto=require('node:crypto');
 for(const x of ['', 'abc', 'a'.repeat(55),'a'.repeat(56),'a'.repeat(64),'a'.repeat(1000),'usuário 🎬 senha'])
  assert.equal(h.syncLocalHash(x),crypto.createHash('sha256').update(x).digest('hex'));
});
test('senha alterada não reutiliza sessão, favoritos ou fila da senha anterior',()=>{
 const h=harness(),c=account(h);session(h);favorite(h);const old=h.Sync.scope;
 const next={...c,password:'different'};h.Xtream.setCreds(next);h.Sync.selectAccount(next);
 assert.notEqual(h.Sync.scope,old);assert.equal(h.Sync.session.user.id,'alice');assert.equal(h.Sync.pendingCount(),0);assert.equal(h.Store.isFav('movie','movie1'),false);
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
test('Premium: código de ativação e recuperação usam RPC/auth do banco dedicado',async()=>{
  const h=harness();account(h);session(h);h.Sync.entitlement={active:false};
  const t=h.Sync.redeemCode('CODIGO-123');await tick();await tick();await tick();
  assert.match(h.pending[0].url,/rpc\/redeem_activation_code$/);
  h.pending[0].done({active:true});await tick();await tick();await tick();
  assert.match(h.pending[1].url,/rpc\/my_entitlement$/);
  h.pending[1].done({active:true,expires_at:new Date(Date.now()+86400000).toISOString()});
  await t;assert.equal(h.Sync.isPremium(),true);
});
test('sessão Premium válida é reutilizada sem novo login',async()=>{
  const h=harness();account(h);session(h);
  assert.equal(await h.Sync.token(false),'access-alice');assert.equal(h.pending.length,0);
});
test('app continua ES5 e contrato Premium preservado',()=>{
 require('acorn').parse(source,{ecmaVersion:5});
 assert.doesNotMatch(source,/iptv-login/);assert.match(source,/my_entitlement/);assert.match(source,/mispwjrqhqpplokokalr/);
 assert.match(source,/NEXT_EPISODE_NOTICE_SECONDS: 120/);assert.match(source,/NEXT_EPISODE_COUNTDOWN_SECONDS: 10/);assert.match(source,/NEXT_EPISODE_AUTO_DEFAULT_SECONDS: 30/);assert.match(fs.readFileSync(__dirname+'/../app/index.html','utf8'),/data-section="home"/);
});

test('falha ao buscar saves Premium aparece no status',async()=>{
 const h=harness();account(h);session(h);
 const p=h.Sync.pullAll(true);await tick();await tick();await tick();assert.equal(h.pending.length,2);
 for(const r of h.pending)r.done({message:'permission denied'},403);
 assert.equal(await p,false);assert.equal(h.Sync.status,'error');assert.ok(h.Sync.lastError);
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
test('remover de Continuar apaga o registro local e enfileira DELETE Premium',async()=>{
 const h=harness();account(h);
 h.Store.toggleFav({type:'movie',id:'m1',name:'Filme'}); // favorito criado sem Premium: não enfileira
 session(h);
 h.Store.setProgress({content_type:'movie',content_id:'m1',position_seconds:100,duration_seconds:1000,completed:false,title:'Filme'});
 h.Store.setProgress({content_type:'episode',content_id:'e1',series_id:'s1',season_number:1,episode_number:2,position_seconds:200,duration_seconds:1000,completed:false});
 h.Store.setProgress({content_type:'episode',content_id:'e2',series_id:'s1',season_number:1,episode_number:3,position_seconds:50,duration_seconds:1000,completed:false});
 h.Store.setProgress({content_type:'movie',content_id:'m2',position_seconds:100,duration_seconds:1000,completed:false,title:'Outro'});
 assert.equal(h.Store.removeContinue('series','s1'),2); // apaga os 2 episódios da série
 assert.equal(h.Store.getProgress('episode','e1'),null);
 assert.equal(h.Store.getProgress('episode','e2'),null);
 assert.equal(h.Store.continueItems('series').length,0);
 assert.equal(h.Store.getProgress('movie','m1').position_seconds,100); // filme intacto
 assert.equal(h.Store.getProgress('movie','m2').position_seconds,100); // outro título intacto
 assert.equal(h.Store.isFav('movie','m1'),true); // favorito intacto
 assert.equal(h.Store.removeContinue('movie','m1'),1);
 assert.equal(h.Store.getProgress('movie','m1'),null);
 assert.equal(h.Sync.pendingCount(),3); // 1 filme + 2 episódios na fila de DELETE
 const task=h.Sync.flush(true);
 const drain=async()=>{await tick();await tick();await tick();};
 await drain();assert.equal(h.pending.length,1);
 assert.equal(h.pending[0].method,'DELETE');
 assert.match(h.pending[0].url,/rest\/v1\/watch_history\?source_id=eq\./);
 assert.match(h.pending[0].url,/content_type=eq\.episode&content_id=eq\.e1/);
 assert.doesNotMatch(h.pending[0].url,/sync_watch_history/);
 h.pending[0].done(null,204);await drain();assert.equal(h.pending.length,2);
 assert.match(h.pending[1].url,/content_type=eq\.episode&content_id=eq\.e2/);
 h.pending[1].done(null,204);await drain();assert.equal(h.pending.length,3);
 assert.match(h.pending[2].url,/content_type=eq\.movie&content_id=eq\.m1/);
 h.pending[2].done(null,204);
 await task;
 assert.equal(h.Sync.pendingCount(),0);
 assert.equal(Object.keys(h.Store.deletedProgress).length,0);
 assert.equal(h.Store.continueItems('movie').length,1); // só o outro filme segue listado
});
test('pull antes do DELETE não ressuscita o título removido; assistir de novo vale',()=>{
 const h=harness();account(h);
 h.Store.setProgress({content_type:'movie',content_id:'m1',position_seconds:100,duration_seconds:1000,completed:false,title:'Filme'});
 h.Store.removeContinue('movie','m1');
 assert.equal(h.Store.getProgress('movie','m1'),null);
 const row={source_id:h.Xtream.sourceId,content_type:'movie',content_id:'m1',position_seconds:100,duration_seconds:1000,completed:false,title:'Filme',client_updated_at:new Date().toISOString()};
 assert.equal(h.Store.mergeRemote('progress',[row]),false);
 assert.equal(h.Store.getProgress('movie','m1'),null);
 h.Store.setProgress({content_type:'movie',content_id:'m1',position_seconds:5,duration_seconds:1000,completed:false,title:'Filme'});
 assert.equal(h.Store.deletedProgress[h.Store.key('movie','m1')],undefined); // re-assistir limpa a remoção
 const newer={...row,client_updated_at:new Date(Date.now()+60000).toISOString()};
 assert.equal(h.Store.mergeRemote('progress',[newer]),true);
 assert.equal(h.Store.getProgress('movie','m1').position_seconds,100);
});
test('remover sem Premium apaga local, guarda a remoção e não chama o Supabase',async()=>{
 const h=harness();account(h);
 h.Store.setProgress({content_type:'movie',content_id:'m1',position_seconds:100,duration_seconds:1000,completed:false,title:'Filme'});
 assert.equal(h.Store.removeContinue('movie','m1'),1);
 assert.equal(h.Store.getProgress('movie','m1'),null);
 assert.equal(h.Sync.pendingCount(),0);
 await h.Sync.flush(true);assert.equal(h.pending.length,0);
 assert.equal(Object.keys(h.Store.deletedProgress).length,1); // aguarda um futuro Premium
 session(h);h.Sync.enqueueAll();
 assert.equal(h.Sync.isPending('progress-delete',h.Store.key('movie','m1')),true); // sobe ao ativar
});
test('preferência remota oculta a série em outra TV e respeita atualização mais recente',()=>{
 const h=harness();account(h);h.Store.setProgress({content_type:'episode',content_id:'e1',series_id:'s1',position_seconds:100});
 const row={source_id:h.Xtream.sourceId,content_type:'series',content_id:'s1',is_hidden:true,client_updated_at:'2026-01-01T00:00:00Z'};
 h.Store.mergeRemote('continue',[row]);assert.equal(h.Store.continueItems('series').length,0);
 h.Store.setContinueHidden('series','s1',false);h.Store.mergeRemote('continue',[row]);assert.equal(h.Store.isContinueHidden('series','s1'),false);
});
test('favoritos ordenam por recentes ou nome conforme preferência',()=>{
 const h=harness();account(h);
 h.Store.toggleFav({type:'movie',id:'2',name:'Zebra'});h.Store.toggleFav({type:'movie',id:'1',name:'Água'});
 for(const k in h.Store.favs)h.Store.favs[k].client_updated_at=h.Store.favs[k].title==='Água'?'2026-01-02T00:00:00Z':'2026-01-01T00:00:00Z';
 assert.equal(h.Store.favItems('all')[0].name,'Água');
 h.LS.set('fav_sort','name');assert.equal(h.Store.favItems('all').map(x=>x.name).join(','),'Água,Zebra');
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
test('próximo episódio automático: padrão 30 s, opções persistem localmente e valor inválido volta ao padrão',()=>{
 const h=harness();
 assert.equal(h.NextEpPrefs.get(),30);assert.equal(h.NextEpPrefs.label(),'30 segundos');
 assert.equal(h.NextEpPrefs.CHOICES.map(c=>c[0]).join(','),'10,30,60,end');
 for(const v of [10,60,'end',30]){assert.equal(h.NextEpPrefs.set(v),v);assert.equal(h.NextEpPrefs.get(),v);}
 assert.equal(h.memory.get('iptv.next_episode_auto'),'30'); // localStorage, sem nuvem
 assert.equal(h.NextEpPrefs.set(45),30);assert.equal(h.NextEpPrefs.get(),30);
 h.LS.set('next_episode_auto',45);assert.equal(h.NextEpPrefs.get(),30);
 assert.equal(h.NextEpPrefs.label('end'),'Só ao terminar o episódio');
 assert.match(source,/Reprodução/);assert.match(source,/Próximo episódio automático: ' \+ choice\[1\] \+ \(selected \? ' \(atual\)' : ''\)/);
});
test('aviso começa faltando 2 min e contagem padrão de 30 s avança sozinha ao zerar, mesmo com créditos',()=>{
 const h=countdownHarness();let next=0;h.Player.playNext=()=>{next++;h.Player.clearTimer('countdown');};
 h.Player.v.currentTime=879;h.Player.checkCountdown();assert.equal(h.intervals.size,0); // antes dos 2 min: nada
 h.Player.v.currentTime=880;h.Player.checkCountdown();assert.equal(h.Player.cdLeft,30); // card aos 2 min, contagem padrão de 30 s
 assert.equal(h.Player.cdMode,30);
 assert.equal(h.elements['p-next-count'].textContent,'Próximo episódio em 0:30');
 const run=()=>h.intervals.get(h.Player.timers.countdown)();
 h.Player.v.paused=true;run();assert.equal(h.Player.cdLeft,30); // pausa não desconta
 h.Player.v.paused=false;h.document.hidden=true;run();assert.equal(h.Player.cdLeft,30);h.document.hidden=false;
 h.Player.state='buffering';run();assert.equal(h.Player.cdLeft,30);h.Player.state='playing'; // buffering pausa a contagem
 run();assert.equal(h.Player.cdLeft,29);
 for(let i=0;i<28;i++)run();
 assert.equal(h.Player.cdLeft,1);assert.equal(next,0);
 run();assert.equal(next,1); // zerou e avançou, ainda faltando ~90 s de episódio
});
test('contagens de 10 s e 60 s avançam ao zerar',()=>{
 for(const mode of [10,60]){
  const h=countdownHarness();h.NextEpPrefs.set(mode);let next=0;
  h.Player.playNext=()=>{next++;h.Player.clearTimer('countdown');};
  h.Player.v.currentTime=880;h.Player.checkCountdown();assert.equal(h.Player.cdLeft,mode);
  const run=()=>h.intervals.get(h.Player.timers.countdown)();
  for(let i=0;i<mode-1;i++)run();
  assert.equal(next,0,mode+'s ainda contando');
  run();assert.equal(next,1,mode+'s avançou ao zerar');
 }
});
test("modo 'Só ao terminar o episódio' mantém o comportamento atual: 10 s, pronto e avanço só no fim real",()=>{
 const h=countdownHarness();h.NextEpPrefs.set('end');let next=0;h.Player.playNext=()=>{next++;h.Player.clearTimer('countdown');};
 h.Player.v.currentTime=880;h.Player.checkCountdown();assert.equal(h.Player.cdLeft,10);assert.equal(h.Player.cdMode,'end');
 assert.equal(h.elements['p-next-count'].textContent,'Próximo episódio em 0:10');
 const run=()=>h.intervals.get(h.Player.timers.countdown)();
 for(let i=0;i<10;i++)run();
 assert.equal(h.Player.cdLeft,0);assert.equal(h.Player.cdReady,true);
 assert.equal(h.elements['p-next-count'].textContent,'Próximo episódio pronto');assert.equal(next,0); // zerou e NÃO avançou
 run();assert.equal(next,0); // episódio ainda rolando: segue esperando
 h.Player.v.currentTime=1000;run();assert.equal(next,1); // fim real: avança
});
test('contagem exibida nunca passa do tempo restante (seek para o fim) e fim do episódio avança na hora',()=>{
 const h=countdownHarness();h.NextEpPrefs.set(60);let next=0;h.Player.playNext=()=>{next++;h.Player.clearTimer('countdown');};
 h.Player.v.currentTime=970;h.Player.checkCountdown(); // faltam 30 s, contagem escolhida é 60 s
 assert.equal(h.Player.cdLeft,30);assert.equal(h.elements['p-next-count'].textContent,'Próximo episódio em 0:30');
 const run=()=>h.intervals.get(h.Player.timers.countdown)();
 h.Player.v.currentTime=995;run();assert.equal(h.Player.cdLeft,5); // seek para frente reduz o teto exibido
 h.Player.v.currentTime=1000;run();assert.equal(next,1); // episódio acabou antes de zerar: avança já
});
test('cancelar bloqueia nova contagem no episódio, não avança no fim e sem próximo não há aviso',()=>{
 const h=countdownHarness();h.Player.v.currentTime=880;h.Player.checkCountdown();h.Player.cancelCountdown();assert.equal(h.Player.cdCancelled,true);assert.equal(h.intervals.size,0);
 h.Player.checkCountdown();assert.equal(h.intervals.size,0);
 let next=0;h.Player.playNext=()=>{next++;};h.Player.saveProgress=()=>{};h.Player.el={setAttribute(){}};
 h.Player.onEnded();assert.equal(next,0); // cancelou: nem no fim avança sozinho
 h.Player.ctx.epIndex=1;h.Player.cdCancelled=false;h.Player.checkCountdown();assert.equal(h.intervals.size,0);
});
test('Próximo imediato marca o episódio concluído no aviso e inicia o seguinte',()=>{
 const h=countdownHarness();h.Player.v.currentTime=880;h.Player.checkCountdown();let save,started;
 h.Player.saveProgress=(remote,completed)=>{save={remote,completed};};h.Player.start=ctx=>{started=ctx;};
 h.Player.playNext();assert.equal(save.completed,true);assert.equal(started.id,'2');assert.equal(started.epIndex,1);assert.equal(h.intervals.size,0);
});
test('fileiras: pede também a fileira +2 (a que espia embaixo) e descarta fila distante',()=>{
 const h=harness();account(h);
 const mk=(i,state)=>({kind:'cat',key:'c'+i,catId:String(i),title:'Cat '+i,count:0,items:[],state:state||'ready',focus:0,el:null});
 h.Home.rows=[0,1,2,3,4,5].map(i=>mk(i));h.Home.rowIdx=1;
 const asked=[];h.Home.requestRow=r=>asked.push(h.Home.rows.indexOf(r));
 const far=mk(99,'queued');h.Home.rows.push(far);h.Home.rowQueue=[far,h.Home.rows[2]];
 h.Home.rows[2].state='queued';
 h.Home.renderRows();
 assert.equal(asked.join(','),'1,2,3,0'); // atual, +1, +2 e anterior
 assert.equal(far.state,'idle'); // longe demais: sai da fila e volta a idle
 assert.equal(h.Home.rowQueue.length,1);assert.equal(h.Home.rowQueue[0],h.Home.rows[2]);
});
test('fileiras: janela de capas cobre o visível e pré-carrega à frente, inclusive em fileira vizinha sem foco',()=>{
 const h=harness();account(h);
 const card=i=>{const c=h.makeCard();c._want='https://img.example/'+i+'.jpg';return c;};
 const cards=Array.from({length:30},(_,i)=>card(i));
 const r={kind:'cat',key:'cx',title:'X',count:30,items:[],state:'ready',focus:0,el:{_track:{style:{}},_cards:cards,classList:{toggle(){}},style:{}}};
 h.Home.positionRow(r);
 assert.equal(cards[0]._img.src,'https://img.example/0.jpg');
 assert.equal(cards[11]._img.src,'https://img.example/11.jpg'); // visível/parcial + 4 à frente
 assert.equal(cards[12]._img.src,undefined); // não baixa a fileira inteira
 r.focus=10;h.Home.positionRow(r); // off=9: libera de 7 até 20
 assert.equal(cards[20]._img.src,'https://img.example/20.jpg');
 assert.equal(cards[21]._img.src,undefined);
 // Fileira vizinha pronta, nunca focada: renderRows libera as capas visíveis dela.
 const mkRow=(i,withCards)=>({kind:'cat',key:'c'+i,catId:String(i),title:'Cat '+i,count:0,items:[],state:'ready',focus:0,
   el:{_track:{style:{}},_cards:withCards?Array.from({length:10},(_,k)=>card(100+k)):[],classList:{toggle(){}},style:{}}});
 h.Home.rows=[mkRow(0),mkRow(1,true),mkRow(2)];h.Home.rowIdx=0;h.Home.rowQueue=[];h.Home.requestRow=()=>{};
 h.Home.renderRows();
 assert.equal(h.Home.rows[1].el._cards[0]._img.src,'https://img.example/100.jpg');
 assert.equal(h.Home.rows[1].el._cards[9]._img.src,'https://img.example/109.jpg');
});
test('capa baixando pulsa o placeholder e erro volta às iniciais sem pulso',()=>{
 const h=harness();const c=h.makeCard();c._want='https://img.example/a.jpg';
 h.setCardImg(c,c._want);
 assert.equal(c._art.classList.contains('img-loading'),true);
 assert.equal(c._img.style.visibility,'hidden');
 c._img.onload();
 assert.equal(c._art.classList.contains('img-loading'),false);
 assert.equal(c._img.style.visibility,'visible');
 const c2=h.makeCard();c2._want='https://img.example/b.jpg';h.setCardImg(c2,c2._want);c2._img.onerror();
 assert.equal(c2._art.classList.contains('img-loading'),false);
 assert.equal(c2._img.style.visibility,'hidden'); // placeholder com iniciais continua
 const css=fs.readFileSync(__dirname+'/../app/styles.css','utf8');
 assert.match(css,/\.cell-art\.img-loading \.cell-ph/);assert.match(css,/prefers-reduced-motion:reduce\) \{\s*\.cell-art\.img-loading/);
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

test('base grade: Local padrão sem sessão, Premium configurado e demonstração isolada',()=>{
  const info=JSON.parse(fs.readFileSync(__dirname+'/../app/appinfo.json','utf8'));
  assert.equal(info.id,'com.amaxsilva.aura.player'); assert.equal(info.version,'2.0.5');
  assert.match(source,/mispwjrqhqpplokokalr\.supabase\.co/); assert.match(source,/Ver demonstração|login-demo/);
  assert.doesNotMatch(source,/var Profiles|login-profiles/);
  const h=harness();
  assert.equal(h.Sync.hasSession(),false);assert.equal(h.Sync.active(),false);
  assert.equal(h.Demo.response({}).user_info.username,'demonstracao');
  assert.ok(h.Demo.response({action:'get_vod_streams'}).length>=3);
  assert.ok(h.Demo.response({action:'get_short_epg',stream_id:9001}).epg_listings.length>=2);
  assert.match(h.Demo.streamUrl('movie','9101'),/^https:/);
});
test('EPG agora/a seguir e categoria adulta',()=>{
  const h=harness();const now=Math.floor(Date.now()/1000);
  const line=h.epgLine([{title:'Jornal',start:now-60,end:now+600,now:true},{title:'Filme',start:now+600,end:now+3600,now:false}]);
  assert.match(line,/Agora: Jornal/);assert.match(line,/A seguir/);
  assert.equal(h.isAdultCategory('Adultos +18'),true);assert.equal(h.isAdultCategory('Filmes de ação'),false);
  assert.equal(h.decodeB64(Buffer.from('Programação','utf8').toString('base64')),'Programação');
});
test('PIN parental oculta categorias adultas',async()=>{
  const h=harness();account(h);h.Parental.setPin('1234');h.Parental.unlocked=false;
  assert.equal(h.Parental.filtering(),true);assert.equal(h.Parental.checkPin('1234'),true);assert.equal(h.Parental.checkPin('0000'),false);
  h.Catalog.catsRawMem.movie=[{id:'1',name:'Ação'},{id:'2',name:'Adultos'}];h.Catalog.noteAdult('movie',h.Catalog.catsRawMem.movie);
  assert.equal((await h.Catalog.categories('movie')).map(c=>c.name).join(','),'Ação');
  assert.deepEqual(h.Catalog.filterAdultItems('movie',[{cat:'1'},{cat:'2'}]).length,1);
});
test('episódio assistido manual grava completed e desmarcar preserva regra',()=>{
  const h=harness();account(h);session(h);
  const ep={id:'e1',season:1,num:2,title:'Capítulo',dur:1000};
  h.Store.setEpisodeWatched(ep,{id:'s1',title:'Série',poster:''},true,true);
  let r=h.Store.getProgress('episode','e1');assert.equal(r.completed,true);assert.equal(r.position_seconds,1000);
  assert.equal(h.Sync.pendingCount(),1);
  h.Store.setEpisodeWatched(ep,{id:'s1',title:'Série',poster:''},false,true);
  r=h.Store.getProgress('episode','e1');assert.equal(r.completed,false);assert.equal(r.position_seconds,0);
});

test('tela inicial: Início no menu, abre nela e recentes usam uma categoria',()=>{
  const html=fs.readFileSync(__dirname+'/../app/index.html','utf8');
  assert.match(html,/data-section="home"[^>]*>[\s\S]*?<span class="lbl">Início<\/span>/);
  assert.match(source,/setSection\('home', true\)/);
  assert.doesNotMatch(source,/Porque você assistiu/);
  const h=harness();
  assert.equal(h.Home.TITLES.home,'Início');
  assert.equal(h.recentCategory([{id:'1',name:'Ação'},{id:'2',name:'Lançamentos'}]).id,'2');
  assert.equal(h.recentCategory([{id:'1',name:'Ação'},{id:'2',name:'Drama'}]).id,'1');
  assert.equal(h.recentCategory([]),null);
});
test('continuar da tela inicial mistura filmes e séries por recência',()=>{
  const h=harness();account(h);
  h.Store.setProgress({content_type:'movie',content_id:'m1',position_seconds:100,duration_seconds:1000,title:'Filme'});
  h.Store.setProgress({content_type:'episode',content_id:'e1',series_id:'s1',season_number:1,episode_number:1,position_seconds:100,duration_seconds:1000,series_title:'Série'});
  for(const k in h.Store.progress)h.Store.progress[k].client_updated_at=h.Store.progress[k].content_type==='episode'?'2026-01-02T00:00:00Z':'2026-01-01T00:00:00Z';
  assert.equal(h.Home.homeContinueItems().map(x=>x.type).join(','),'series,movie');
});
test('selo de episódio novo: base sem selo, crescimento marca, abrir limpa',()=>{
  const h=harness();account(h);
  const eps=n=>Array.from({length:n},(_,i)=>({id:'e'+(i+1),season:1,num:i+1}));
  assert.equal(h.Store.noteSeriesEpisodes('s1',eps(3),false),false);
  assert.equal(h.Store.hasNewEpisode('s1'),false);
  assert.equal(h.Store.noteSeriesEpisodes('s1',eps(4),false),true);
  assert.equal(h.Store.hasNewEpisode('s1'),true);
  h.Store.flushNow();
  assert.equal(h.Store.noteSeriesEpisodes('s1',eps(4),true),false);
  assert.equal(h.Store.hasNewEpisode('s1'),false);
  assert.equal(h.Store.noteSeriesEpisodes('s1',eps(4),false),false);
  account(h,'bob');assert.equal(h.Store.hasNewEpisode('s1'),false);
});

test('hero sem flash: duas camadas, pré-carga e debounce do foco',()=>{
  const html=fs.readFileSync(__dirname+'/../app/index.html','utf8');
  const css=fs.readFileSync(__dirname+'/../app/styles.css','utf8');
  assert.match(html,/id="hero-bg-next"/);
  assert.match(source,/setHeroBg: function/);
  assert.match(source,/im\.onload/);
  assert.match(source,/this\.heroTimer = setTimeout\(function \(\) \{ self\.applyHero\(r, i\); \}, 200\)/);
  assert.doesNotMatch(css,/#hero-bg\.poster \{[^}]*mask-image: -webkit-linear-gradient/);
});
test('Início: continuar primeiro, atalhos diretos e fileiras enxutas',()=>{
  const html=fs.readFileSync(__dirname+'/../app/index.html','utf8');
  for(const sec of ['movie','series','live','fav']) assert.match(html,new RegExp('data-go="'+sec+'"'));
  assert.match(source,/if \(cont\.length\) this\.rows\.push\(this\.specialRow\('continue', cont, 12\)\)/);
  assert.match(source,/case 'shortcuts':/);
  assert.match(source,/KEY\.PAGE_DOWN && r && n/);
});
test('som de abertura original gerado, desligável nas configurações',()=>{
  const h=harness();
  assert.equal(h.StartupSound.enabled(),true);
  h.StartupSound.setEnabled(false);
  assert.equal(h.StartupSound.enabled(),false);
  assert.match(source,/createOscillator/);
  assert.match(source,/s-startup-sound/);
  assert.doesNotMatch(source,/netflix/i);
});
test('configurações: navegação sequencial sai dos campos e percorre tudo',()=>{
  const h=harness();
  assert.equal(h.settingsNavIndex(5,2,1),3);
  assert.equal(h.settingsNavIndex(5,2,-1),1);
  assert.equal(h.settingsNavIndex(5,0,-1),0);
  assert.equal(h.settingsNavIndex(5,4,1),4);
  assert.equal(h.settingsNavIndex(5,-1,1),0);
  assert.equal(h.settingsNavIndex(0,0,1),-1);
  assert.match(source,/move: function \(dir\) \{[\s\S]*?settings-content/);
  assert.match(source,/if \(code === KEY\.UP\) return this\.move\(-1\)/);
});
test('olhinho mostrar/ocultar senha no login e nas configurações',()=>{
  const html=fs.readFileSync(__dirname+'/../app/index.html','utf8');
  assert.match(html,/id="login-pass-eye"[^>]*aria-label="Mostrar senha"/);
  assert.match(source,/bindEyeToggle\(\$\('login-pass-eye'\), \$\('login-pass'\)\)/);
  assert.match(source,/eye\.setAttribute\('data-fid', fid \+ '-eye'\)/);
  assert.match(source,/input\.type = show \? 'text' : 'password'/);
});

test('continuar assistindo adota histórico de escopo legado do mesmo serviço',()=>{
  const h=harness();
  // Escopo antigo: URL com http e outra senha; filme + série em andamento.
  const oldScope=encodeURIComponent(JSON.stringify(['http://example.com/','alice']))+'.'+'a'.repeat(64);
  const oldSid='xlegado';
  const prog={};
  prog[oldSid+'|movie|m1']={source_id:oldSid,content_type:'movie',content_id:'m1',position_seconds:300,duration_seconds:1000,title:'Filme antigo',client_updated_at:'2026-01-01T00:00:00Z'};
  prog[oldSid+'|episode|e1']={source_id:oldSid,content_type:'episode',content_id:'e1',series_id:'s1',season_number:1,episode_number:2,position_seconds:200,duration_seconds:1000,series_title:'Série antiga',client_updated_at:'2026-01-02T00:00:00Z'};
  h.LS.set('v3.'+oldScope+'.progress',prog);
  h.LS.set('v3.'+oldScope+'.favorites',{[oldSid+'|movie|m1']:{source_id:oldSid,content_type:'movie',content_id:'m1',title:'Filme antigo'}});
  account(h); // https://example.com, alice
  const items=h.Home.homeContinueItems();
  assert.equal(items.map(x=>x.type).join(','),'series,movie');
  assert.ok(items[1].prog>0);
  assert.equal(h.Store.isFav('movie','m1'),false); // favoritos não são adotados
  assert.ok(h.LS.get('v3.'+oldScope+'.progress',null)); // chave antiga intacta
});
test('hero: capa vertical só em Continuar/Favoritos; demais fileiras intactas',async()=>{
  const css=fs.readFileSync(__dirname+'/../app/styles.css','utf8');
  const h=harness(), calls=[];
  h.Home.setHero=hero=>calls.push(hero);
  h.document.getElementById('hero-bg')._url='poster-anterior.jpg';
  h.document.getElementById('hero-bg')._poster=true;
  let backdrop='';
  h.Catalog.info=()=>Promise.resolve({info:{name:'Série',plot:'Sinopse',cover:'capa.jpg',backdrop_path:backdrop?[backdrop]:[]},episodes:{}});
  const item={type:'series',id:'s1',name:'Série',img:'capa-card.jpg'};
  async function focus(kind){
    calls.length=0; h.Home.heroKey=null;
    h.Home.applyHero({kind,key:kind,title:kind,state:'ready',items:[item]},0);
    const initial=calls[calls.length-1];
    [...h.timeouts.values()].pop()(); await tick();
    return {initial,final:calls[calls.length-1]};
  }
  for(const kind of ['continue','fav']){
    const r=await focus(kind);
    assert.equal(r.final.bg,'capa.jpg',kind);
    assert.equal(r.final.poster,true,kind);
  }
  for(const kind of ['home-cat','cat']){
    const r=await focus(kind);
    assert.equal(r.initial.bg,null,kind+' não reaproveita pôster anterior');
    assert.equal(r.final.bg,null,kind+' sem backdrop fica vazio');
    assert.equal(r.final.poster,false,kind);
  }
  backdrop='backdrop.jpg';
  const recent=await focus('home-cat');
  assert.equal(recent.final.bg,'backdrop.jpg'); // recentes mantêm backdrop largo
  assert.equal(recent.final.poster,false);
  calls.length=0; h.Home.heroKey=null;
  h.Home.applyHero({kind:'home-cat',key:'home-live',title:'TV ao vivo',state:'ready',
    items:[{type:'live',id:'c1',name:'Canal',img:'logo.png',num:7}]},0);
  assert.equal(calls[calls.length-1].bg,null); // TV ao vivo sem imagem no hero
  assert.equal(calls[calls.length-1].poster,false);
  // Troca só após carregar/decodificar (duas camadas), como na v5.
  assert.match(source,/setHeroBg: function \(url, poster\)/);
  assert.match(source,/im\.onload/);
  // Capa 2:3 inteira (contain), sem esticar.
  assert.match(css,/#hero-bg\.hero-poster, #hero-bg-next\.hero-poster \{[^}]*width:424px; height:636px; background-size:contain/);
});
test('configurações: bloco do plano é focável antes do e-mail',()=>{
  assert.match(source,/data-fid', 's-plan'/);
  assert.match(source,/s-card focusable/);
});
test('abertura com logo visível e som de três tons',()=>{
  assert.match(source,/notes = \[523\.25, 783\.99, 1046\.5\]/);
  assert.match(source,/1400/);
  assert.match(source,/boot.*classList\.add\('hidden'\)/);
});

test('detalhes ricos: só o que o serviço manda, formatado e sem inventar',()=>{
  const h=harness();
  const inf=h.parseMovie({info:{name:'Filme',plot:'<p>Sinopse &amp; teste</p>',genre:'Drama',releasedate:'2024-05-01',
    duration:'01:47:00',rating_5based:4.2,age:'16',country:'Brasil',cast:'A, B, C, D, E, F, G',director:'Diretora'},
    movie_data:{container_extension:'mkv'}},{name:'Filme',img:'',rating:0});
  assert.equal(inf.plot,'Sinopse & teste');
  assert.equal(inf.duration,'1h 47min');
  assert.equal(inf.age,'16 anos');
  assert.equal(Math.round(inf.rating*10)/10,8.4);
  assert.equal(inf.cast,'A, B, C, D, E, F');
  assert.deepEqual([...h.detailMeta(inf,'movie')],['2024','16 anos','Drama','1h 47min','Brasil','★ 8,4']);
  const vazio=h.parseMovie({info:{},movie_data:{}},{name:'Sem dados',img:'',rating:0});
  assert.equal(vazio.plot,'');assert.equal(vazio.age,'');assert.equal(vazio.duration,'');
  assert.deepEqual([...h.detailMeta(vazio,'movie')],[]);
  const serie=h.parseSeries({info:{name:'Série',genre:'Crime',releaseDate:'2023',episode_run_time:'45',rating:9},
    episodes:{'1':[{id:'e1',episode_num:1,season:1,title:'Piloto',info:{duration_secs:2700}}]}},{name:'Série',img:'',rating:0});
  assert.deepEqual([...h.detailMeta(serie,'series')],['2023','Crime','1 temporada','~45min por episódio','★ 9,0']);
  assert.equal(h.fmtDurationText('107',0),'1h 47min');
  assert.equal(h.ageRatingText('L'),'Livre');
  assert.equal(h.ageRatingText(''),'');
});
test('perfis Premium: até 3, dados existentes no Principal e isolamento total',async()=>{
  const h=harness();account(h);session(h);
  favorite(h); // dado existente = Principal
  h.Store.setProgress({content_type:'movie',content_id:'m1',position_seconds:100,duration_seconds:1000,title:'Filme'});
  h.Store.flushNow();
  const p2=h.ViewerProfiles.create('Esposa','#ff6b9d');
  const p3=h.ViewerProfiles.create('Filho','#f5c518');
  assert.ok(p2&&p3);
  assert.equal(h.ViewerProfiles.create('Quarto'),null); // limite de 3
  assert.equal(h.ViewerProfiles.list().length,3);
  h.ViewerProfiles.switchTo(p2.id);
  assert.equal(h.Store.isFav('movie','movie1'),false);
  assert.equal(h.Store.continueItems('movie').length,0);
  h.Store.toggleFav({type:'movie',id:'dela',name:'Dela'});
  h.Store.setEpisodeWatched({id:'e1',season:1,num:1,dur:1000},{id:'s1',title:'Série'},true,false);
  h.Store.noteSeriesEpisodes('s1',[{id:'e1',season:1,num:1}],false);
  h.Store.noteSeriesEpisodes('s1',[{id:'e1',season:1,num:1},{id:'e2',season:1,num:2}],false);
  assert.equal(h.Store.hasNewEpisode('s1'),true);
  h.Store.flushNow();
  h.ViewerProfiles.switchTo('principal');
  assert.equal(h.Store.isFav('movie','movie1'),true);
  assert.equal(h.Store.isFav('movie','dela'),false);
  assert.equal(h.Store.continueItems('movie').length,1);
  assert.equal(h.Store.getProgress('episode','e1'),null);
  assert.equal(h.Store.hasNewEpisode('s1'),false);
  h.ViewerProfiles.switchTo(p2.id);
  assert.equal(h.Store.isFav('movie','dela'),true);
  assert.equal(h.Store.getProgress('episode','e1').completed,true);
});
test('Local não cria perfil e Premium expirado volta ao Principal sem apagar',()=>{
  const h=harness();account(h);
  assert.equal(h.ViewerProfiles.create('Sem Premium'),null);
  session(h);
  const p2=h.ViewerProfiles.create('Esposa');
  h.ViewerProfiles.switchTo(p2.id);
  h.Store.toggleFav({type:'movie',id:'dela',name:'Dela'});h.Store.flushNow();
  h.Sync.entitlement={active:true,expires_at:new Date(Date.now()-1000).toISOString()};
  h.ViewerProfiles.onEntitlementChanged();
  assert.equal(h.ViewerProfiles.effectiveId(),'principal');
  assert.equal(h.Store.isFav('movie','dela'),false);
  h.Sync.entitlement={active:true,expires_at:new Date(Date.now()+86400000).toISOString()};
  h.ViewerProfiles.onEntitlementChanged();
  assert.equal(h.ViewerProfiles.effectiveId(),p2.id);
  assert.equal(h.Store.isFav('movie','dela'),true); // nada apagado
});
test('sem migração 004: perfis locais degradam sem misturar a nuvem',async()=>{
  const h=harness();account(h);session(h);
  const task=h.ViewerProfiles.refreshFromServer();await tick();await tick();await tick();
  assert.match(h.pending[0].url,/viewer_profiles/);
  h.pending[0].done({message:'relation does not exist'},404);
  assert.equal(await task,false);
  assert.equal(h.ViewerProfiles.serverState,'missing');
  assert.match(h.ViewerProfiles.serverMessage(),/004/);
  const p2=h.ViewerProfiles.create('Esposa');
  h.ViewerProfiles.switchTo(p2.id);
  h.Store.toggleFav({type:'movie',id:'dela',name:'Dela'});h.Store.flushNow();
  const before=h.pending.length;
  await h.Sync.flush(true);
  assert.equal(h.pending.length,before); // não envia sem profile_id
  assert.equal(await h.Sync.pullAll(true),false); // nem baixa misturando
  assert.ok(h.Sync.pendingCount()>0); // fica na fila, sem perder
});
test('avatar de perfil: ícones originais, persistência local e inicial como padrão',()=>{
  const h=harness();account(h);session(h);
  assert.equal(h.PROFILE_AVATARS.length,8);
  for(const a of h.PROFILE_AVATARS) assert.match(h.avatarSvg(a.id),/^<svg viewBox="0 0 100 100"/);
  assert.equal(h.avatarSvg('personagem-de-terceiro'),'');
  assert.equal(h.validAvatar('unicornio'),'unicornio');
  const p=h.ViewerProfiles.create('Amax','#7c8cff','unicornio');
  assert.equal(p.avatar,'unicornio');
  assert.equal(h.ViewerProfiles.byId(p.id).avatar,'unicornio'); // persiste local
  h.ViewerProfiles.update(p.id,'Amax','#7c8cff','planeta');
  assert.equal(h.ViewerProfiles.byId(p.id).avatar,'planeta');
  h.ViewerProfiles.update(p.id,'Amax','#7c8cff','');
  assert.equal(h.ViewerProfiles.byId(p.id).avatar,''); // volta à inicial
  assert.equal(h.ViewerProfiles.byId('principal').avatar,''); // existente intacto
  assert.match(source,/profile-avatar-/); // seletor no editar perfil
  assert.match(source,/paintAvatar\(av, p\)/); // menu lateral e tiles
});
test('v11 avatar: tamanho explícito no SVG, sem depender só do CSS (menu lateral)',()=>{
  const h=harness();
  // Atributos no SVG: o tamanho viaja no próprio markup.
  for(const a of h.PROFILE_AVATARS) {
    assert.match(h.avatarSvg(a.id,38),/xmlns="http:\/\/www\.w3\.org\/2000\/svg"/);
    assert.match(h.avatarSvg(a.id,38),/ width="38" height="38"/);
    assert.match(h.avatarSvg(a.id,176),/ width="176" height="176"/);
  }
  assert.match(h.avatarSvg('foguete',38),/ width="38" height="38"/);
  // paintAvatar no quadrado do menu lateral (44 px): ícone de 38 px com
  // tamanho também no estilo inline — igual ao tile (220 px -> 176 px).
  const fakeNode=(cls)=>{const n={className:cls,style:{},textContent:'',innerHTML:'',classList:{add(){},remove(){}}};
    n.querySelector=()=>({style:n.style});return n;};
  const nav=fakeNode('nav-avatar');
  h.paintAvatar(nav,{name:'Amax',color:'#9be15d',avatar:'foguete'});
  assert.match(nav.innerHTML,/ width="38" height="38"/);
  assert.equal(nav.style.width,'38px'); assert.equal(nav.style.height,'38px'); assert.equal(nav.style.display,'block');
  assert.equal(nav.style.position,'static'); // não herda o absolute de `.nav-item svg`
  assert.equal(nav.style.background,'#9be15d');
  const tile=fakeNode('profile-avatar');
  h.paintAvatar(tile,{name:'Amax',color:'#9be15d',avatar:'foguete'});
  assert.match(tile.innerHTML,/ width="176" height="176"/);
  assert.equal(tile.style.width,'176px');
  // Sem avatar continua a inicial (fallback visível, nunca quadrado vazio).
  const none=fakeNode('nav-avatar');
  h.paintAvatar(none,{name:'Amax',color:'#9be15d',avatar:''});
  assert.equal(none.textContent,'A'); assert.equal(none.innerHTML,'');
});
test('v11 fileiras: título abaixo do anel de seleção, sem invadir a próxima fileira',()=>{
  const css=fs.readFileSync(__dirname+'/../app/styles.css','utf8');
  const nameMargin=Number(/\.cell-name \{[^}]*margin-top: (\d+)px/.exec(css)[1]);
  const nameH=Number(/\.cell-name \{[^}]*height: (\d+)px/.exec(css)[1]);
  const scale=Number(/\.cell\.focused \.cell-art \{[^}]*scale\(([\d.]+)\)/.exec(css)[1]);
  const cardH=Number(/ROW_CARD = \{w: \d+, h: (\d+)\}/.exec(source)[1]);
  const rowH=Number(/var ROW_H = (\d+)/.exec(source)[1]);
  // Coordenadas do trilho: fileiras a 58 px + célula a 10 px dentro delas.
  const ringBottom=58+10+cardH+(cardH*(scale-1)/2)+10; // arte escalada + sombra de 10 px
  const titleTop=58+10+cardH+nameMargin;
  assert.ok(titleTop>ringBottom,'título ('+titleTop+' px) começa abaixo do anel ('+ringBottom.toFixed(1)+' px)');
  const textBottom=titleTop+28; // linha de 22 px dentro da área do nome
  const nextHeadTextTop=rowH+(50-31)/2; // texto do cabeçalho da próxima fileira (linha 50 px, fonte 31 px)
  assert.ok(textBottom<nextHeadTextTop,'texto do título ('+textBottom+' px) termina antes do cabeçalho da próxima fileira ('+nextHeadTextTop.toFixed(1)+' px)');
  assert.ok(titleTop+nameH<rowH+50,'área do nome não alcança o texto da próxima fileira');
  // v11 avatar: o CSS do menu lateral desfaz o absolute genérico de `.nav-item svg`.
  assert.match(css,/\.nav-avatar\.has-icon svg \{[^}]*position:\s*static/);
});
test('sem migração 005: avatar fica local e sync de perfis não quebra',async()=>{
  const h=harness();account(h);session(h);
  const p=h.ViewerProfiles.create('Amax','#7c8cff','raposa'); // create já dispara o refresh
  await tick();await tick();await tick();
  assert.match(h.pending[0].url,/avatar/); // tenta com a coluna
  h.pending[0].done({message:'column viewer_profiles.avatar does not exist'},400);
  await tick();await tick();await tick();
  assert.doesNotMatch(h.pending[1].url,/avatar/); // repete sem ela
  h.pending[1].done([]);
  await tick();await tick();await tick();
  const posts=h.pending.slice(2);
  assert.ok(posts.length>=1);
  for(const req of posts) assert.equal(req.body.avatar,undefined); // push sem avatar
  for(const req of posts) req.done(null,201);
  await tick();await tick();await tick();
  assert.equal(h.ViewerProfiles.serverState,'ok'); // 004 ok, sync segue
  assert.equal(h.ViewerProfiles.avatarState,'missing');
  assert.equal(h.ViewerProfiles.byId(p.id).avatar,'raposa'); // ícone preservado local
});
test('com migração 005: avatar sobe e desce da nuvem',async()=>{
  const h=harness();account(h);session(h);
  const task=h.ViewerProfiles.refreshFromServer();await tick();await tick();await tick();
  h.pending[0].done([{id:'srv-1',name:'Principal',color:'#3ee0c5',avatar:'coruja',is_default:true,sort_order:0}]);
  assert.equal(await task,true);
  assert.equal(h.ViewerProfiles.avatarState,'ok');
  assert.equal(h.ViewerProfiles.byId('principal').avatar,'coruja');
});
test('pull com avatar nulo no servidor não apaga o ícone escolhido na TV',async()=>{
  const h=harness();account(h);session(h);
  // Perfil local já sincronizado antes (sem dirty), com Unicórnio; a linha
  // do servidor ainda não tem avatar (criada antes da migração 005).
  h.LS.set(h.ViewerProfiles.listKey(),[{id:'principal',name:'Amax',color:'#7c8cff',avatar:'unicornio',isDefault:true,serverId:'srv-1',dirty:false}]);
  const task=h.ViewerProfiles.refreshFromServer();await tick();await tick();await tick();
  h.pending[0].done([{id:'srv-1',name:'Principal',color:'#3ee0c5',avatar:null,is_default:true,sort_order:0}]);
  await tick();await tick();await tick();
  assert.equal(h.ViewerProfiles.byId('principal').avatar,'unicornio'); // ícone mantido
  assert.equal(h.ViewerProfiles.byId('principal').dirty,true); // marca para subir o ícone
  const post=h.pending[1];
  assert.equal(post.method,'POST');assert.match(post.url,/viewer_profiles/);
  assert.equal(post.body.avatar,'unicornio'); // servidor passa a ter o ícone
  post.done(null,201);
  assert.equal(await task,true);
  assert.equal(h.ViewerProfiles.byId('principal').avatar,'unicornio');
  assert.equal(h.ViewerProfiles.byId('principal').dirty,false);
});
test('legendas: preferência por perfil, idioma, tamanho/fundo e faixa lembrada',()=>{
  const h=harness();account(h);
  assert.deepEqual({...h.SubPrefs.get()},{enabled:true,lang:'por',size:'normal',bg:true});
  h.SubPrefs.set({size:'grande',bg:false});
  const classes=new Set();
  h.Player.v={textTracks:[{kind:'subtitles',language:'eng',label:'English',mode:'disabled'},
      {kind:'subtitles',language:'pt-BR',label:'Português',mode:'disabled'}],
    audioTracks:[{language:'eng',label:'English',enabled:true},{language:'por',label:'Português',enabled:false}],
    classList:{add:c=>classes.add(c),remove:c=>classes.delete(c),toggle:(c,on)=>on?classes.add(c):classes.delete(c)}};
  h.Player.ctx={type:'movie',id:'m1'};
  h.Player.applyTrackPrefs();
  assert.equal(h.Player.v.textTracks[1].mode,'showing'); // pt-BR casa com por
  assert.ok(classes.has('sub-size-grande')&&classes.has('sub-nobg'));
  h.SubPrefs.remember(h.Player.ctx,{sub:'off',audio:{lang:'por',label:'Português'}});
  h.Player.applyTrackPrefs();
  assert.equal(h.Player.v.textTracks[1].mode,'disabled'); // lembrada vence a preferência
  assert.equal(h.Player.v.audioTracks[1].enabled,true);
  h.SubPrefs.set({enabled:false});
  h.Player.ctx={type:'movie',id:'m2'};
  h.Player.applyTrackPrefs();
  assert.equal(h.Player.v.textTracks[0].mode,'disabled');
  h.Player.v.textTracks=[];h.Player.applyTrackPrefs(); // sem legenda no stream: nada quebra
  const html=fs.readFileSync(__dirname+'/../app/index.html','utf8');
  assert.match(html,/id="screen-profiles"/);
  assert.match(source,/Quem está assistindo\?/);
  assert.doesNotMatch(source,/Minha lista/);
});
test('trial 7 dias: servidor manda no prazo, contagem visível e bloqueio ao vencer',async()=>{
  const h=harness();account(h);
  const now=Date.now();
  const task=h.Trial.check();await tick();
  assert.equal(h.pending.length,1);
  assert.match(h.pending[0].url,/rpc\/start_or_get_trial$/);
  assert.ok(h.pending[0].body.p_device_id.length>8);
  h.pending[0].done({premium_active:false,trial_active:true,started_at:new Date(now).toISOString(),expires_at:new Date(now+7*86400000).toISOString(),server_now:new Date(now).toISOString(),days_left:7});
  await task;
  assert.equal(h.Trial.state,'trial');
  assert.equal(h.Trial.daysLeft(),7);
  assert.match(h.Trial.label(),/faltam 7 dias/);
  assert.equal(h.Trial.blocked(),false);
  // Venceu no servidor: bloqueia, sem apagar dados locais.
  favorite(h);
  h.Trial.apply({premium_active:false,trial_active:false,started_at:new Date(now-8*86400000).toISOString(),expires_at:new Date(now-86400000).toISOString(),server_now:new Date(now).toISOString(),days_left:0},false);
  assert.equal(h.Trial.state,'expired');
  assert.equal(h.Trial.blocked(),true);
  assert.equal(h.Store.isFav('movie','movie1'),true);
  // Premium ativo destrava na hora.
  h.Trial.apply({premium_active:true,premium_until:new Date(now+365*86400000).toISOString(),trial_active:false,expires_at:null,server_now:new Date(now).toISOString()},false);
  assert.equal(h.Trial.state,'premium');
  assert.equal(h.Trial.blocked(),false);
});
test('trial: migration 006 ausente (404) não bloqueia ninguém',async()=>{
  const h=harness();account(h);
  const task=h.Trial.check();await tick();
  h.pending[0].done({message:'function not found'},404);
  await task;
  assert.equal(h.Trial.state,'unavailable');
  assert.equal(h.Trial.blocked(),false);
});
test('trial: relógio do aparelho adiantado não encurta o teste',async()=>{
  const h=harness();account(h);
  const serverNow=Date.now()-3600000; // servidor 1h atrás do relógio local
  h.Trial.apply({premium_active:false,trial_active:true,started_at:new Date(serverNow).toISOString(),expires_at:new Date(serverNow+7*86400000).toISOString(),server_now:new Date(serverNow).toISOString(),days_left:7},false);
  assert.equal(h.Trial.daysLeft(),7);
});
