const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const source = fs.readFileSync(__dirname+'/../app/app.js','utf8');
function harness() {
  const memory = new Map(), pending = [], elements = {}, intervals=new Map(), timeouts=new Map(); let timerId=0;
  function makeEl(tag) {
    return {tagName:(tag||'div').toUpperCase(),className:'',textContent:'',innerHTML:'',style:{},children:[],_attrs:{},_rect:null,clientWidth:0,clientHeight:0,
      appendChild(c){this.children.push(c);return c;},
      setAttribute(k,v){this._attrs[k]=v;},getAttribute(k){return this._attrs[k];},removeAttribute(k){delete this._attrs[k];},
      addEventListener(){},removeEventListener(){},
      getBoundingClientRect(){return this._rect||{width:0,height:0,left:0,top:0,right:0,bottom:0};},
      querySelector(){return null;},querySelectorAll(){return [];},
      classList:{add(){},remove(){},toggle(){},contains(){return false;}}};
  }
  class XHR {
    open(method,url) {this.method=method;this.url=url;}
    setRequestHeader() {}
    send(body) {this.body=body ? JSON.parse(body) : null;pending.push(this);}
    abort() {if (this.onabort) this.onabort();}
    done(data,status=200) {this.status=status;this.responseText=JSON.stringify(data);this.onload();}
  }
  const localStorage={getItem:k=>memory.get(k)??null,setItem:(k,v)=>memory.set(k,v),removeItem:k=>memory.delete(k),key:i=>[...memory.keys()][i]??null,get length(){return memory.size;}};
  const document={readyState:'loading',addEventListener(){},createElement(tag){return makeEl(tag);},body:{className:'',classList:{add(){},remove(){},toggle(){},contains(){return false;}}},getElementById(id) {
    return elements[id] ||= {textContent:'',classList:{add(){},remove(){},toggle(){}},style:{}};
  }};
  const context=vm.createContext({window:{localStorage,atob:(x)=>Buffer.from(x,'base64').toString('binary')},document,console,Promise,Date,Math,JSON,
    getComputedStyle:()=>({getPropertyValue:(name)=>name==='--card-zoom'?'0.467':''}),
    setTimeout:fn=>{timeouts.set(++timerId,fn);return timerId;},clearTimeout:id=>timeouts.delete(id),setInterval:fn=>{intervals.set(++timerId,fn);return timerId;},clearInterval:id=>intervals.delete(id),XMLHttpRequest:XHR});
  vm.runInContext(source.replace(/\}\)\(\);\s*$/, 'window.testing = {Demo:Demo, Sync:Sync, Store:Store, Xtream:Xtream, LS:LS, Player:Player, syncLocalHash:syncLocalHash, Home:Home, ExpiryNotice:ExpiryNotice, CONFIG:CONFIG, Support:Support, Modal:Modal, Screens:Screens, Focus:Focus, Parental:Parental, Catalog:Catalog, epgLine:epgLine, recentCategory:recentCategory, settingsNavIndex:settingsNavIndex, StartupSound:StartupSound, isAdultCategory:isAdultCategory, decodeB64:decodeB64, ViewerProfiles:ViewerProfiles, PROFILE_AVATARS:PROFILE_AVATARS, avatarSvg:avatarSvg, validAvatar:validAvatar, SubPrefs:SubPrefs, parseMovie:parseMovie, parseSeries:parseSeries, detailMeta:detailMeta, fmtDurationText:fmtDurationText, ageRatingText:ageRatingText, Scale:Scale, applyScale:applyScale, VirtualGrid:VirtualGrid};})();'),context);
  const api=context.window.testing;
  // Testes do motor de sync usam config falsa; o app publicado roda Local (config vazia).
  api.CONFIG.SUPABASE_URL='https://project.example'; api.CONFIG.SUPABASE_ANON_KEY='public-test-key';
  api.Sync.afterLogin=()=>Promise.resolve(); // testes de afterLogin restauram o comportamento via protótipo abaixo
  return {...api,memory,pending,elements,intervals,timeouts,document,win:context.window};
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
 assert.match(source,/NEXT_EPISODE_NOTICE_SECONDS: 120/);assert.match(fs.readFileSync(__dirname+'/../app/index.html','utf8'),/data-section="home"/);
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
test('remover de Continuar é preferência local, sem fila Premium',async()=>{
 const h=harness();account(h);session(h);h.Store.setContinueHidden('series','s1',true);
 assert.equal(h.Sync.pendingCount(),0);await h.Sync.flush(true);assert.equal(h.pending.length,0);
 assert.equal(h.Store.isContinueHidden('series','s1'),true);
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

test('base grade: Local padrão sem sessão, Premium configurado e demonstração isolada',()=>{
  const info=JSON.parse(fs.readFileSync(__dirname+'/../app/appinfo.json','utf8'));
  assert.equal(info.id,'com.amaxsilva.aura.player'); assert.equal(info.version,'2.0.1');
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

/* ---- Android v5: escala, fileiras e foco (Fold fechado) ---- */
test('Android v5: applyScale não escala com a camada Android (Scale.s=1)',()=>{
  const h=harness();
  h.win.innerWidth=344; h.win.innerHeight=882; // Fold fechado
  h.document.body.className='and-portrait and-phone';
  h.applyScale();
  assert.equal(h.Scale.s,1);
  assert.equal(h.elements.app.style.transform,'none');
  // Sem a classe Android (LG/TV), a escala real do palco volta.
  h.document.body.className='';
  h.applyScale();
  assert.ok(Math.abs(h.Scale.s-Math.min(344/1920,882/1080))<1e-9);
  assert.match(h.elements.app.style.transform,/^scale\(0\.17/);
});
test('Android v5: positionRow usa a largura real medida, não ROWS_W=1800',()=>{
  const h=harness();
  h.win.innerWidth=344; h.win.innerHeight=882;
  h.document.body.className='and-portrait and-phone';
  h.applyScale(); // Scale.s=1 no Android
  const track={style:{}};
  const cards=Array.from({length:10},()=>({style:{}}));
  const row={el:{getBoundingClientRect:()=>({width:344}),_cards:cards,_track:track},focus:5};
  h.Home.positionRow(row);
  // --card-zoom 0.467 (stub): vis=floor((344-80*0.467)/(220*0.467))=2,
  // off=min(5-1, 10-2)=4 -> -880px. Com a constante antiga de TV
  // (1800) seriam 7 visíveis e off=3 (-660px), e o card em foco ficava
  // fora da tela no Fold fechado.
  assert.equal(track.style.transform,'translate3d(-880px,0,0)');
});

/* ---- Android v6: grade sem corte (última capa cortada no Fold) ---- */
function v6Grid(h, w, hh) {
  const root = h.document.createElement('div');
  root.clientWidth = w; root.clientHeight = hh || 800;
  root._rect = {width: w, height: hh || 800, left: 0, top: 0, right: w, bottom: hh || 800};
  const g = new h.VirtualGrid(root, {onFocus() {}, onSelect() {}});
  return {root, g};
}
function v6Items(n) {
  return Array.from({length: n}, (_, i) => ({type: 'movie', id: 'm' + i, name: 'Filme ' + (i + 1)}));
}
test('Android v6: VirtualGrid calcula colunas inteiras na largura medida, sem corte', () => {
  const h = harness();
  // Varredura de larguras (Fold fechado 344, celular 412, Fold aberto 768, tablet 920/1100):
  // a borda direita da última coluna nunca passa da largura medida.
  for (const W of [344, 412, 768, 920, 1100]) {
    const {g} = v6Grid(h, W);
    g.setItems(v6Items(12), 'poster');
    // poster: w=196, gx=22, PADX=18 -> cols=floor((W-36+22)/218)
    const expect = Math.max(1, Math.floor((W - 14) / 218));
    assert.equal(g.cols, expect, `cols em ${W}px`);
    // v7: card fluido — a última coluna termina exatamente no padding
    // direito (nunca além da largura, nunca com faixa vazia).
    const lastRight = 18 + (g.cols - 1) * (g.m.w + 22) + g.m.w;
    assert.ok(Math.abs(lastRight - (W - 18)) < 0.01, `última coluna em ${W}px: right=${lastRight} (esperado ${W - 18})`);
    assert.ok(lastRight <= W, `última coluna em ${W}px: right=${lastRight}`);
    assert.equal(g.m.h, Math.round(g.m.w * 294 / 196), `altura 2:3 em ${W}px`);
  }
});
test('Android v6: VirtualGrid reposiciona as células do pool ao trocar de largura', () => {
  const h = harness();
  const {root, g} = v6Grid(h, 920);
  g.setItems(v6Items(12), 'poster');
  assert.equal(g.cols, 4);
  // v7: card fluido em 920px: w=(920-36-3*22)/4=204.5 -> coluna 1 em 18+226.5px
  assert.equal(g.pool[1].style.left, '244.5px'); // coluna 1 na largura aberta
  // Dobrar o Fold: largura medida cai para 344px e a grade é relida.
  root.clientWidth = 344; root._rect = {width: 344, height: 800, left: 0, top: 0, right: 344, bottom: 800};
  g.layout(); g.render();
  assert.equal(g.cols, 1);
  assert.equal(g.pool[1].style.left, '18px'); // agora coluna 0, não a posição antiga
  // v7: 1 coluna fluida em 344px: w=344-36=308, h=462, fileira 1 em 18+544px
  assert.equal(g.pool[1].style.top, '562px'); // fileira 1: PADY + 1*rowH (462+56+26)
  // v7: a célula do pool foi REPINTADA com a largura fluida nova (308px),
  // não manteve a largura antiga de 204.5px da largura aberta.
  assert.equal(g.pool[1].style.width, '308px');
  assert.ok(18 + g.m.w <= 344, 'capa cabe inteira em 344px');
});
test('Android v6: VirtualGrid prende o topo após o resize (grade nunca vazia)', () => {
  const h = harness();
  const {root, g} = v6Grid(h, 920);
  g.setItems(v6Items(12), 'poster'); // 4 cols -> 3 fileiras, visRows=2 -> topo máx 1
  g.top = 5;
  g.layout();
  assert.equal(g.top, 1);
  g.render();
  assert.ok(Object.keys(g.pool).length > 0, 'há células visíveis após o resize');
});

/* ---- Android v7: fileira com último card visível + grade fluida ---- */
test('Android v7: positionRow ignora o rect inflado da fileira (zoom) e mostra o último card', () => {
  const h = harness();
  h.win.innerWidth = 344; h.win.innerHeight = 882;
  h.document.body.className = 'and-portrait and-phone';
  h.applyScale(); // Scale.s=1 no Android
  const track = {style: {}};
  const cards = Array.from({length: 13}, () => ({style: {}}));
  // O rect da .row dentro de #rows-track (zoom 0.467) devolve a largura de
  // layout 344/0.467 ≈ 737 — a v6 usava esse valor, vis virava 6, o off
  // travava e o último card ficava cortado. A v7 mede a janela/viewport.
  const row = {el: {getBoundingClientRect: () => ({width: 737}), _cards: cards, _track: track}, focus: 12};
  h.Home.positionRow(row);
  // vis=3 (344px, passo 102.7), off=min(11, 13-3)=10 -> -2200px: o último
  // card cai na 3ª posição, inteiro na tela. A v6 dava -1540px (off=7).
  assert.equal(track.style.transform, 'translate3d(-2200px,0,0)');
  row.focus = 5;
  h.Home.positionRow(row);
  assert.equal(track.style.transform, 'translate3d(-880px,0,0)');
});
test('Android v7: VirtualGrid fluida — card maior, sem faixa vazia, 16:9 no wide', () => {
  const h = harness();
  // Fold fechado (largura interna 834 = 312 visual / 0.374): 3 cols.
  const a = v6Grid(h, 834);
  a.g.setItems(v6Items(12), 'poster');
  assert.equal(a.g.cols, 3);
  assert.ok(Math.abs(a.g.m.w - (834 - 36 - 2 * 22) / 3) < 0.01, `card fluido em 834px: w=${a.g.m.w}`);
  assert.ok(a.g.m.w > 196, 'card fluido maior que o fixo de 196px');
  assert.equal(a.g.m.h, Math.round(a.g.m.w * 294 / 196));
  // Fold aberto (largura interna 1108): 5 cols, preenchimento exato.
  const b = v6Grid(h, 1108);
  b.g.setItems(v6Items(12), 'poster');
  assert.equal(b.g.cols, 5);
  assert.ok(Math.abs(18 + 4 * (b.g.m.w + 22) + b.g.m.w - (1108 - 18)) < 0.01);
  // TV (sem zoom, 1370px): 6 cols como antes, só que com preenchimento exato.
  const c = v6Grid(h, 1370);
  c.g.setItems(v6Items(12), 'poster');
  assert.equal(c.g.cols, 6);
  assert.ok(Math.abs(c.g.m.w - (1370 - 36 - 5 * 22) / 6) < 0.01);
  // Wide (canais ao vivo): 2 cols em 834px, altura 16:9.
  const d = v6Grid(h, 834);
  d.g.setItems(v6Items(12), 'wide');
  assert.equal(d.g.cols, 2);
  assert.ok(Math.abs(d.g.m.w - (834 - 36 - 26) / 2) < 0.01);
  assert.equal(d.g.m.h, Math.round(d.g.m.w * 169 / 300));
});
