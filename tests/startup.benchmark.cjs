const fs=require('node:fs'),path=require('node:path'),http=require('node:http'),assert=require('node:assert/strict');
const {chromium}=require(process.env.AURA_PLAYWRIGHT_MODULE||'playwright');
const current=path.join(__dirname,'../app'),baseline=process.env.AURA_BASELINE_ROOT||path.join(__dirname,'../avaliacao/baseline-app');
const out=path.join(__dirname,'../avaliacao');
const items=Array.from({length:1500},(_,i)=>({stream_id:String(i+1),name:'Filme de teste '+(i+1),category_id:'1',container_extension:'mp4'}));
const median=a=>[...a].sort((a,b)=>a-b)[Math.floor(a.length/2)];
const pct=(a,p)=>[...a].sort((a,b)=>a-b)[Math.min(a.length-1,Math.floor(a.length*p))]||0;
(async()=>{
 const errors=[];
 const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://local');
  if(url.pathname==='/provider/player_api.php') {
   const a=url.searchParams.get('action');const body=a?.endsWith('_categories')?[{category_id:'1',category_name:'Categoria teste'}]:a==='get_vod_streams'?items:{user_info:{auth:1,status:'Active'}};
   return setTimeout(()=>{res.setHeader('Content-Type','application/json');res.end(JSON.stringify(body));},100);
  }
  const animated=url.pathname.startsWith('/animated/'),dir=animated?current:baseline;
  const rel=url.pathname.replace(/^\/(animated|baseline)\//,'')||'index.html';
  try {
   let data=fs.readFileSync(path.join(dir,rel));
   if(rel==='app.js')data=Buffer.from(data.toString().replace(/\}\)\(\);\s*$/,'window.startupTesting={Home:Home,Focus:Focus,ready:function(){return !booting;}};})();'));
   res.setHeader('Content-Type',rel.endsWith('.js')?'application/javascript':rel.endsWith('.css')?'text/css':rel.endsWith('.png')?'image/png':'text/html');res.end(data);
  }catch{res.statusCode=404;res.end();}
 });
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const origin='http://127.0.0.1:'+server.address().port;
 const browser=await chromium.launch({headless:true,executablePath:process.env.AURA_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 const samples=[];
 async function run(variant,cpu,reduced=false,save=false,login=false) {
  const page=await browser.newPage({viewport:{width:1920,height:1080},reducedMotion:reduced?'reduce':'no-preference'});
  page.on('pageerror',e=>errors.push(e.message));
  await page.route('https://**/*',r=>r.fulfill({status:503,contentType:'application/json',body:'{"code":"setup_required"}'}));
  const cdp=await page.context().newCDPSession(page);await cdp.send('Emulation.setCPUThrottlingRate',{rate:cpu});
  await page.addInitScript(({origin,login})=>{
   if(!login)localStorage.setItem('iptv.iptv_creds',JSON.stringify({server:origin+'/provider',username:'fake',password:'fake'}));
   window.bench={frames:[],longTasks:[],opacity:[],ready:null,catalog:null};let last;
   try{new PerformanceObserver(list=>{for(const x of list.getEntries())window.bench.longTasks.push(x.duration);}).observe({entryTypes:['longtask']});}catch{}
   function frame(now){
    if(last!==undefined)window.bench.frames.push(now-last);last=now;
    const t=window.startupTesting;
    if(t&&t.ready()&&window.bench.ready===null)window.bench.ready=performance.now();
    if(t&&t.Home.grid&&t.Home.grid.items.length&&window.bench.catalog===null)window.bench.catalog=performance.now();
    const logo=document.querySelector('.screen.active .nav-brand-logo,.screen.active .aura-logo');
    if(logo)window.bench.opacity.push(Number(getComputedStyle(logo).opacity));
    if(now<1400)requestAnimationFrame(frame);
   }
   requestAnimationFrame(frame);
  },{origin,login});
  await page.goto(origin+'/'+variant+'/index.html',{waitUntil:'load'});
  await page.waitForFunction(login?()=>window.bench?.ready!==null:()=>window.bench?.catalog!==null);
  const interaction=await page.evaluate(()=>{
   const t=window.startupTesting,active=document.querySelector('.screen.active');
   const before=t.Focus.cur?.getAttribute('data-fid'),start=performance.now();
   document.dispatchEvent(new KeyboardEvent('keydown',{keyCode:40,which:40,bubbles:true}));
   return {at:start,handlerMs:performance.now()-start,before,after:t.Focus.cur?.getAttribute('data-fid'),zone:active.id==='screen-home'?t.Home.zoneOf(t.Focus.cur):'login',animations:document.getAnimations().filter(a=>a.playState==='running').length};
  });
  if(!login)assert.equal(interaction.zone,'grid');
  if(save){await page.screenshot({path:path.join(out,'preview-interno.png')});}
  await page.waitForTimeout(1450);
  const data=await page.evaluate(()=>({...window.bench,remainingAnimations:document.getAnimations().filter(a=>a.playState==='running').length,startupClass:document.body.classList.contains('startup-motion')}));
  assert.equal(data.startupClass,false);
  const sample={variant,cpu,reduced,login,readyMs:data.ready,catalogMs:data.catalog,keyHandlerMs:interaction.handlerMs,keyAtMs:interaction.at,keyDuringAnyAnimation:interaction.animations>0,frameP95Ms:pct(data.frames,.95),framesOver50ms:data.frames.filter(n=>n>50).length,longTasks:data.longTasks.length,maxLongTaskMs:Math.max(0,...data.longTasks),sawFade:data.opacity.some(n=>n>0&&n<.99)};
  if(reduced)assert.equal(sample.sawFade,false);if(variant==='animated'&&!reduced)assert.equal(sample.sawFade,true);
  await page.close();return sample;
 }
 try {
  // Warm-up is discarded. Alternate variant order to reduce ordering bias.
  await run('baseline',1);await run('animated',1);
  for(const cpu of [1,4]) {
   for(let i=0;i<8;i++)for(const v of (i%2?['animated','baseline']:['baseline','animated']))samples.push(await run(v,cpu));
   console.log('Concluída comparação com CPU '+cpu+'x');
  }
  const reduced=await run('animated',4,true);const login=await run('animated',4,false,false,true);
  assert.deepEqual(errors,[]);
  const groups=[];
  for(const cpu of [1,4])for(const variant of ['baseline','animated']){
   const a=samples.filter(s=>s.cpu===cpu&&s.variant===variant);
   groups.push({cpu,variant,runs:a.length,medianReadyMs:median(a.map(s=>s.readyMs)),medianCatalogMs:median(a.map(s=>s.catalogMs)),medianKeyHandlerMs:median(a.map(s=>s.keyHandlerMs)),medianFrameP95Ms:median(a.map(s=>s.frameP95Ms)),medianFramesOver50ms:median(a.map(s=>s.framesOver50ms)),medianLongTasks:median(a.map(s=>s.longTasks)),medianMaxLongTaskMs:median(a.map(s=>s.maxLongTaskMs)),inputDuringAnyAnimation:a.filter(s=>s.keyDuringAnyAnimation).length});
  }
  const result={environment:'Chromium desktop headless, 1920x1080, CPU 1x/4x (não emula hardware LG), catálogo fictício 1500 títulos, API local com atraso de 100ms por chamada',groups,reducedMotion:reduced,login,samples};
  fs.writeFileSync(path.join(out,'medicoes.json'),JSON.stringify(result,null,2)+'\n');console.log(JSON.stringify({groups,reducedMotion:'PASS',login:'PASS',errors:errors.length}));
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
