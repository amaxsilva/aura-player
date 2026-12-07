const fs=require('node:fs'),http=require('node:http'),path=require('node:path'),assert=require('node:assert/strict');
const {chromium}=require(process.env.AURA_PLAYWRIGHT_MODULE||'playwright');
(async()=>{
 const root=path.join(__dirname,'../app'),errors=[],missing=[];
 const server=http.createServer((req,res)=>{let f=req.url.split('?')[0];if(f==='/')f='/index.html';try{
  let data=fs.readFileSync(root+f);if(f==='/app.js')data=Buffer.from(data.toString().replace(/\}\)\(\);\s*$/,'window.testing={Home:Home,Screens:Screens,Focus:Focus};})();'));
  res.setHeader('Content-Type',f.endsWith('.js')?'application/javascript':f.endsWith('.css')?'text/css':f.endsWith('.png')?'image/png':'text/html');res.end(data);
 }catch{res.statusCode=404;res.end();if(f!='/favicon.ico')missing.push(f);}});
 await new Promise(r=>server.listen(0,'127.0.0.1',r));
 const browser=await chromium.launch({headless:true,executablePath:process.env.AURA_CHROMIUM_PATH||undefined,args:['--no-sandbox']});
 try{
  const login=await browser.newPage({viewport:{width:1920,height:1080}});login.on('pageerror',e=>errors.push(e.message));
  await login.goto('http://127.0.0.1:'+server.address().port);await login.waitForFunction(()=>document.getElementById('screen-login').classList.contains('active'));
  await login.waitForFunction(()=>document.querySelector('#screen-login .aura-logo').naturalWidth===256);
  const left=await login.locator('.login-left').boundingBox(),box=await login.locator('.login-box').boundingBox();assert.ok(left.x+left.width<=box.x);assert.ok(left.y+left.height<1080);
  if(process.env.AURA_CAPTURE_DIR)await login.screenshot({path:path.join(process.env.AURA_CAPTURE_DIR,'aura112-login.png')});
  const home=await browser.newPage({viewport:{width:1920,height:1080}});home.on('pageerror',e=>errors.push(e.message));
  await home.addInitScript(()=>{localStorage.setItem('iptv.iptv_creds',JSON.stringify({server:'https://iptv.test',username:'demo',password:'demo'}));});
  await home.route('https://**/*',r=>{
   const u=new URL(r.request().url());if(u.hostname!=='iptv.test')return r.fulfill({status:503,contentType:'application/json',body:'{"code":"setup_required"}'});
   const a=u.searchParams.get('action');let data={user_info:{auth:1,status:'Active'}};
   if(a?.endsWith('_categories'))data=[{category_id:'1',category_name:'Categoria de teste'}];
   else if(a==='get_vod_streams')data=[{stream_id:'1',name:'Filme de teste',category_id:'1'}];
   return r.fulfill({status:200,contentType:'application/json',body:JSON.stringify(data)});
  });
  await home.goto('http://127.0.0.1:'+server.address().port);await home.waitForFunction(()=>window.testing?.Home.grid.items.length===1);
  await home.waitForFunction(()=>document.querySelector('.nav-brand-logo').naturalWidth===256);
  await home.keyboard.press('ArrowLeft');await home.keyboard.press('ArrowLeft');
  await home.waitForFunction(()=>document.getElementById('sidebar').classList.contains('expanded'));
  const sidebar=await home.locator('#sidebar').boundingBox(),word=await home.locator('.nav-logo .word').boundingBox();assert.ok(word.x+word.width<=sidebar.x+340);
  if(process.env.AURA_CAPTURE_DIR)await home.screenshot({path:path.join(process.env.AURA_CAPTURE_DIR,'aura112-menu.png')});
  await home.evaluate(()=>window.testing.Screens.show('settings'));await home.waitForFunction(()=>document.querySelector('.about-brand-logo').naturalWidth===256);
  assert.match(await home.locator('#settings-content').innerText(),/1\.1\.3/);
  assert.deepEqual(errors,[]);assert.deepEqual(missing,[]);
  console.log(JSON.stringify({result:'PASS',checks:'marca na entrada, menu e Sobre; imagens locais carregadas; sem sobreposição no login; controle e menu expandido; sem recurso ausente'}));
 }finally{await browser.close();await new Promise(r=>server.close(r));}
})().catch(e=>{console.error(e);process.exitCode=1;});
