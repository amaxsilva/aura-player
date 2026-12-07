const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require(process.env.AURA_PLAYWRIGHT_MODULE || 'playwright');
const root=path.join(__dirname,'../app');
const data={watch_history:[],favorites:[],continue_preferences:[]};
const fixture=type=>Array.from({length:40},(_,i)=>({stream_id:String(i+1),series_id:String(i+1),name:(type==='series'?'Série':'Filme')+' de demonstração '+String(i+1).padStart(2,'0'),category_id:'net',container_extension:'mp4'}));
(async()=>{
 const server=http.createServer((req,res)=>{let file=req.url.split('?')[0];if(file==='/')file='/index.html';try {
  let bytes=fs.readFileSync(root+file);if(file==='/app.js')bytes=Buffer.from(bytes.toString().replace(/\}\)\(\);\s*$/,'window.testing={Home:Home,Focus:Focus,Screens:Screens,Catalog:Catalog,Store:Store,Sync:Sync,Player:Player,Modal:Modal,CONFIG:CONFIG,ExpiryNotice:ExpiryNotice,Xtream:Xtream,Settings:Settings};})();'));
  res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(bytes);
 }catch{res.statusCode=404;res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.AURA_CHROMIUM_PATH || undefined,args:['--no-sandbox']});
 const errors=[];
 async function makePage(expiring=false){
  const p=await browser.newPage({viewport:{width:1920,height:1080}});p.on('pageerror',e=>errors.push(e.message));
  await p.addInitScript(()=>{localStorage.setItem('iptv.iptv_creds',JSON.stringify({server:'https://iptv.test',username:'demo',password:'demo'}));localStorage.setItem('iptv.last_section',JSON.stringify('movie'));});
  await p.route('https://**/*',async route=>{
   const url=new URL(route.request().url());let body;
   if(url.hostname==='iptv.test'){
    const action=url.searchParams.get('action');body={user_info:{auth:1,status:'Active'}};if(expiring)body.user_info.exp_date=String(Math.floor(Date.now()/1000)+3*86400);
    if(action?.endsWith('_categories')){if(expiring)await new Promise(r=>setTimeout(r,250));body=[{category_id:'net',category_name:'Netflix'}];}
    else if(action==='get_series'||action==='get_vod_streams')body=fixture(action==='get_series'?'series':'movie');
    else if(action==='get_series_info')body={info:{name:'Série de demonstração'},episodes:{1:[{id:'ep1',episode_num:1,title:'Episódio 1',season:1},{id:'ep2',episode_num:2,title:'Episódio 2',season:1}]}};
    else if(action==='get_vod_info')body={info:{name:'Filme de demonstração 01',plot:'Sinopse de teste para conferir a leitura na tela da TV.'},movie_data:{}};
   }else if(url.pathname==='/functions/v1/iptv-login')body={identity_version:3,access_token:'user-demo',refresh_token:'refresh-demo',expires_in:3600,user:{id:'00000000-0000-4000-8000-000000000001'}};
   else if(url.pathname.startsWith('/rest/v1/rpc/')) {
    const input=route.request().postDataJSON(), name=url.pathname.split('/').pop();
    const table=name==='sync_watch_history'?'watch_history':name==='sync_favorites'?'favorites':'continue_preferences';
    for(const r of input.p_items){const i=data[table].findIndex(x=>x.source_id===r.source_id&&x.content_type===r.content_type&&x.content_id===r.content_id);if(i<0)data[table].push(r);else data[table][i]=r;}
    body=input.p_items.length;
   }else if(url.pathname.startsWith('/rest/v1/')) {
    const table=url.pathname.split('/').pop();body=data[table]||[];
    if(route.request().method()==='GET')body=body.filter(r=>['source_id','content_type','content_id','series_id'].every(k=>!url.searchParams.has(k)||String(r[k])===url.searchParams.get(k).slice(3)));
   }else body={};
   return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
  });
  await p.goto('http://127.0.0.1:'+server.address().port);
  await p.waitForFunction(()=>window.testing?.Home.grid.items.length===40&&window.testing.Sync.active()&&window.testing.Sync.lastSync>0);
  return p;
 }
 const key=(p,k)=>p.keyboard.press(k);
 const remote=(p,code)=>p.evaluate(code=>document.dispatchEvent(new KeyboardEvent('keydown',{keyCode:code,which:code,bubbles:true})),code);
 const fid=p=>p.evaluate(()=>window.testing.Focus.cur?.getAttribute('data-fid'));
 try {
  const p=await makePage(),room=await makePage();
  // Clear X is reachable with a remote, and returns focus to the input.
  await key(p,'ArrowUp');await key(p,'Enter');await p.keyboard.type('demonstração');await key(p,'Enter');
  await p.waitForFunction(()=>window.testing.Home.searchQ==='demonstracao'&&!window.testing.Home.searchLoading);
  await key(p,'ArrowRight');assert.equal(await fid(p),'search-clear');await key(p,'Enter');
  assert.equal(await p.locator('#search-input').inputValue(),'');assert.equal(await fid(p),'search');assert.ok(await p.locator('#search-clear').evaluate(e=>e.classList.contains('hidden')));
  await p.waitForFunction(()=>window.testing.Home.grid.items.length===40);
  // Seed a real client progress write and send to the fake backend.
  await p.evaluate(async()=>{const t=window.testing,k=t.Store.setProgress({content_type:'movie',content_id:'1',position_seconds:120,duration_seconds:1000,title:'Filme de demonstração 01',completed:false});t.Sync.enqueue('progress',k);t.Store.flushNow();await t.Sync.flush();});
  await room.evaluate(()=>window.testing.Sync.pullAll());assert.equal(await room.evaluate(()=>window.testing.Store.continueItems('movie').length),1);
  await key(p,'ArrowDown'); // categories
  await key(p,'ArrowLeft');await key(p,'ArrowDown'); // Continue -> grid
  await p.waitForFunction(()=>window.testing.Home.grid.items.length===1&&window.testing.Home.zoneOf(window.testing.Focus.cur)==='grid');
  assert.equal(await p.locator('#grid-selected').innerText(),'Filme de demonstração 01');
  assert.equal(await p.locator('#grid .cell-resume').first().innerText(),'2:00 / 16:40');
  await remote(p,405);await p.waitForFunction(()=>window.testing.Modal.open);await key(p,'ArrowRight');await key(p,'Enter');
  await p.waitForFunction(()=>window.testing.Home.grid.items.length===0);assert.equal(await p.evaluate(()=>window.testing.Store.getProgress('movie','1').position_seconds),120);
  await p.evaluate(()=>window.testing.Sync.flush());await room.evaluate(()=>window.testing.Sync.pullAll());assert.equal(await room.evaluate(()=>window.testing.Store.continueItems('movie').length),0);
  // Restore using the detail action, reachable through wrapped buttons by arrows.
  await key(p,'ArrowRight');await key(p,'ArrowDown');await p.waitForFunction(()=>window.testing.Home.grid.items.length===40&&window.testing.Home.zoneOf(window.testing.Focus.cur)==='grid');
  await remote(p,403);assert.equal(await p.locator('#grid .cell.focused .cell-fav').evaluate(e=>getComputedStyle(e).display!=='none'),true);
  if(process.env.AURA_CAPTURE_DIR)await p.screenshot({path:path.join(process.env.AURA_CAPTURE_DIR,'aura110-grade.png')});
  await key(p,'Enter');await p.waitForFunction(()=>window.testing.Screens.top().name==='detail'&&document.querySelector('[data-fid="d-continue-list"]'));
  await key(p,'ArrowRight');await key(p,'ArrowRight');await key(p,'ArrowDown');
  if(process.env.AURA_CAPTURE_DIR)await p.screenshot({path:path.join(process.env.AURA_CAPTURE_DIR,'aura110-detalhes-debug.png')});
  assert.equal(await fid(p),'d-continue-list');await key(p,'Enter');assert.equal(await p.evaluate(()=>window.testing.Store.isContinueHidden('movie','1')),false);
  assert.equal(await p.evaluate(()=>window.testing.Store.getProgress('movie','1').position_seconds),120);
  if(process.env.AURA_CAPTURE_DIR)await p.screenshot({path:path.join(process.env.AURA_CAPTURE_DIR,'aura110-detalhes.png')});
  await key(p,'Escape');
  // Media adapter: verify the real screen/buttons/key routing without real IPTV.
  await p.evaluate(()=>{
   const t=window.testing,P=t.Player,v=P.v;window.media={paused:false,time:940};
   Object.defineProperty(v,'duration',{configurable:true,get:()=>1000});Object.defineProperty(v,'currentTime',{configurable:true,get:()=>window.media.time,set:x=>window.media.time=x});
   Object.defineProperty(v,'paused',{configurable:true,get:()=>window.media.paused});
   v.pause=()=>{window.media.paused=true;};v.play=()=>{window.media.paused=false;return Promise.resolve();};v.load=()=>{};
   P.load=function(at){window.media.time=at||0;window.media.paused=false;this.setState('playing');};
   t.Screens.show('player',{type:'episode',id:'ep1',seriesId:'1',seriesTitle:'Série teste',title:'Série teste',season:1,episode:1,episodes:[{id:'ep1',num:1,season:1},{id:'ep2',num:2,season:1}],epIndex:0});
   window.media.time=940;P.checkCountdown();
  });
  assert.equal(await fid(p),'p-next-now');assert.equal(await p.locator('#p-next-now').innerText(),'Próximo episódio');assert.equal(await p.locator('#p-next-cancel').innerText(),'Continuar neste episódio');
  const panel=await p.locator('#p-next').boundingBox();
  for(const id of ['p-next-now','p-next-cancel']) {const b=await p.locator('#'+id).boundingBox();assert.ok(b.x>=panel.x&&b.x+b.width<=panel.x+panel.width);}
  if(process.env.AURA_CAPTURE_DIR)await p.screenshot({path:path.join(process.env.AURA_CAPTURE_DIR,'aura110-proximo.png')});
  await remote(p,19);await p.waitForTimeout(1100);assert.equal(await p.evaluate(()=>window.testing.Player.cdLeft),10);
  await remote(p,415);await key(p,'ArrowRight');assert.equal(await fid(p),'p-next-cancel');await key(p,'Enter');
  assert.equal(await p.evaluate(()=>window.testing.Player.cdCancelled),true);
  await p.evaluate(()=>{window.testing.Player.checkCountdown();window.testing.Player.onEnded();});assert.ok(await p.locator('#p-next').evaluate(e=>e.classList.contains('hidden')));
  // Explicit next via normal player controls still works; repeat prompt to test immediate action.
  await p.evaluate(()=>{const P=window.testing.Player;P.cdCancelled=false;P.state='playing';window.media.paused=false;window.media.time=940;P.checkCountdown();});
  await key(p,'Enter');assert.equal(await p.evaluate(()=>window.testing.Player.ctx.id),'ep2');assert.equal(await p.evaluate(()=>window.testing.Store.getProgress('episode','ep1').completed),true);
  await key(p,'Escape');await key(p,'Escape');await p.waitForFunction(()=>window.testing.Screens.top().name==='home');
  // Daily validity warning is in-app, dismissible and not repeated on return from settings.
  await p.evaluate(()=>{const t=window.testing;t.Xtream.userInfo={exp_date:String(Math.floor(Date.now()/1000)+3*86400)};t.ExpiryNotice.check();});
  await p.waitForFunction(()=>window.testing.Modal.open);assert.match(await p.locator('#modal-title').innerText(),/3 dias/);await key(p,'Enter');
  await p.evaluate(()=>window.testing.ExpiryNotice.check());await p.waitForTimeout(30);assert.equal(await p.evaluate(()=>window.testing.Modal.open),false);
  // Test address only: it is not baked into the delivered app.
  await p.evaluate(()=>{window.testing.CONFIG.SUPPORT_EMAIL='suporte@example.invalid';window.testing.Screens.show('settings');});
  assert.match(await p.locator('#settings-content').innerText(),/suporte@example.invalid/);
  const slow=await makePage(true);
  await slow.waitForFunction(()=>window.testing.Modal.open);
  assert.equal(await slow.evaluate(()=>document.getElementById('modal').contains(window.testing.Focus.cur)),true);
  await key(slow,'Enter');assert.equal(await slow.evaluate(()=>window.testing.Modal.open),false);await slow.close();
  assert.deepEqual(errors,[]);console.log(JSON.stringify({result:'PASS',checks:'X pelo controle, contexto, progresso, coração, ocultar e sincronizar entre TVs, restaurar nos detalhes, botões em linhas, aviso aos 60s, pausa, cancelamento até o fim, próximo imediato, validade diária e suporte',columns:await room.evaluate(()=>window.testing.Home.grid.cols)}));
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
