const assert=require('node:assert/strict'),fs=require('node:fs'),http=require('node:http'),path=require('node:path');
const {chromium}=require(process.env.AURA_PLAYWRIGHT_MODULE || 'playwright');
const root=process.env.AURA_APP_ROOT || path.join(__dirname,'../app');
const fixture=type=>Array.from({length:1500},(_,i)=>({stream_id:String(i+1),series_id:String(i+1),name:(type==='series'?'Série':'Filme')+' Teste '+String(i+1).padStart(4,'0'),category_id:'net',container_extension:'mp4'}));
(async()=>{
 const server=http.createServer((req,res)=>{let file=req.url.split('?')[0];if(file==='/')file='/index.html';try {
  let bytes=fs.readFileSync(root+file);if(file==='/app.js')bytes=Buffer.from(bytes.toString().replace(/\}\)\(\);\s*$/,'window.testing={Home:Home,Focus:Focus,Screens:Screens,Catalog:Catalog};})();'));
  res.setHeader('Content-Type',file.endsWith('.js')?'application/javascript':file.endsWith('.css')?'text/css':'text/html');res.end(bytes);
 }catch{res.statusCode=404;res.end();}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.AURA_CHROMIUM_PATH || undefined,args:['--no-sandbox']});
 const passed=[];
 try {
  for(const section of ['series','movie']) {
   const page=await browser.newPage({viewport:{width:1920,height:1080}}),errors=[];
   page.on('pageerror',e=>errors.push(e.message));
   await page.addInitScript(section=>{localStorage.setItem('iptv.iptv_creds',JSON.stringify({server:'https://iptv.test',username:'demo',password:'demo'}));localStorage.setItem('iptv.last_section',JSON.stringify(section));},section);
   await page.route('https://**/*',async route=>{
    const url=new URL(route.request().url());if(url.hostname!=='iptv.test')return route.fulfill({status:503,contentType:'application/json',body:'{"code":"setup_required"}'});
    const action=url.searchParams.get('action');let body={user_info:{auth:1,status:'Active'}};
    if(action?.endsWith('_categories'))body=[{category_id:'net',category_name:'Netflix'}];
    else if(action==='get_series'||action==='get_vod_streams')body=fixture(action==='get_series'?'series':'movie');
    else if(action==='get_series_info')body={info:{name:'Detalhes de teste'},episodes:{1:[{id:'ep1',episode_num:1,title:'Episódio',season:1}]}};
    else if(action==='get_vod_info')body={info:{name:'Detalhes de teste'},movie_data:{}};
    return route.fulfill({status:200,contentType:'application/json',body:JSON.stringify(body)});
   });
   await page.goto('http://127.0.0.1:'+server.address().port);
   await page.waitForFunction(()=>window.testing?.Home.grid.items.length===1500);
   const state=()=>page.evaluate(()=>({zone:window.testing.Home.zoneOf(window.testing.Focus.cur),q:window.testing.Home.searchQ,value:document.getElementById('search-input').value,cat:window.testing.Home.catIdx,items:window.testing.Home.grid.items.length,focus:window.testing.Home.grid.focus}));
   await page.keyboard.press('ArrowUp');await page.keyboard.press('Enter');await page.keyboard.type('1500');await page.keyboard.press('Enter');
   await page.waitForFunction(()=>window.testing.Home.grid.items.length===1);
   const before=await state();await page.keyboard.press('ArrowDown');
   let after=await state();assert.equal(after.zone,'grid',JSON.stringify(after));assert.equal(after.q,'1500');assert.equal(after.value,'1500');assert.equal(after.cat,before.cat);
   await page.keyboard.press('Enter');await page.waitForFunction(()=>window.testing.Screens.top().item);
   await page.keyboard.press('Escape');await page.waitForFunction(()=>window.testing.Screens.top()===window.testing.Home);
   after=await state();assert.equal(after.zone,'grid');assert.equal(after.q,'1500');assert.equal(after.items,1);
   await page.keyboard.press('ArrowUp');after=await state();assert.equal(after.zone,'search');assert.equal(after.value,'1500');
   // Down before the debounce expires must run the current input, not focus old results/categories.
   await page.keyboard.press('Enter');await page.keyboard.press('Control+a');await page.keyboard.type('Teste');await page.keyboard.press('ArrowDown');
   await page.waitForFunction(()=>window.testing.Home.grid.items.length===600 && window.testing.Home.zoneOf(window.testing.Focus.cur)==='grid');
   await page.keyboard.press('ArrowDown');await page.keyboard.press('ArrowRight');after=await state();assert.equal(after.focus,9);assert.equal(after.q,'teste');
   await page.keyboard.press('Escape');after=await state();assert.equal(after.zone,'search');assert.equal(after.value,'Teste');
   // Simulate a slow category load, and press Done again while it is pending.
   await page.evaluate(()=>{const t=window.testing;window.oldItems=t.Catalog.items;window.slowItems=t.Catalog.allMem[t.Home.section];t.Catalog.items=()=>new Promise(resolve=>{window.resolveSearch=resolve;});});
   await page.keyboard.press('Enter');await page.keyboard.press('Control+a');await page.keyboard.type('1499');await page.keyboard.press('ArrowDown');
   await page.waitForFunction(()=>typeof window.resolveSearch==='function');
   after=await state();assert.equal(after.zone,'search');assert.equal(after.items,0);
   await page.keyboard.press('Enter');await page.keyboard.press('Enter'); // open input / repeat Done
   await page.evaluate(()=>window.resolveSearch(window.slowItems));
   await page.waitForFunction(()=>window.testing.Home.grid.items.length===1 && window.testing.Home.zoneOf(window.testing.Focus.cur)==='grid');
   after=await state();assert.equal(after.q,'1499');assert.equal(after.value,'1499');
   await page.evaluate(()=>window.testing.Catalog.items=window.oldItems);
   // Empty search results stay in search; normal categories remain available when cleared.
   await page.keyboard.press('ArrowUp');await page.keyboard.press('Enter');await page.keyboard.press('Control+a');await page.keyboard.type('inexistenteZZZ');await page.keyboard.press('Enter');
   await page.waitForFunction(()=>window.testing.Home.searchQ==='inexistentezzz' && window.testing.Home.grid.items.length===0 && !window.testing.Home.searchLoading);
   await page.keyboard.press('ArrowDown');after=await state();assert.equal(after.zone,'search');assert.equal(after.value,'inexistenteZZZ');
   await page.keyboard.press('Escape');after=await state();assert.equal(after.value,'');
   await page.keyboard.press('ArrowDown');assert.equal((await state()).zone,'cats');
   assert.deepEqual(errors,[]);passed.push({section,result:'PASS',checks:'controle sem mouse, Baixo, Cima, Voltar, detalhes, várias linhas, debounce, carregamento lento, OK repetido, vazio e categorias'});
   await page.close();
  }
  console.log(JSON.stringify(passed));
 } finally {await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
