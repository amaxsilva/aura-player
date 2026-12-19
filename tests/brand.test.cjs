const test=require('node:test'),assert=require('node:assert/strict'),fs=require('node:fs'),path=require('node:path'),sharp=require('sharp');
const root=path.join(__dirname,'..');
test('ícones e splash do app existem e têm as dimensões declaradas',async()=>{
 const info=JSON.parse(fs.readFileSync(path.join(root,'app/appinfo.json')));assert.equal(info.version,'2.0.5');assert.equal(info.id,'com.amaxsilva.aura.player');
 for(const [key,w,h] of [['icon',80,80],['largeIcon',130,130],['splashBackground',1920,1080]]) {
  const m=await sharp(path.join(root,'app',info[key])).metadata();assert.equal(m.width,w);assert.equal(m.height,h);assert.equal(m.format,'png');assert.equal(m.hasAlpha,false);
 }
 const logo=await sharp(path.join(root,'app/assets/aura-play-mark.png')).metadata();assert.equal(logo.width,256);assert.equal(logo.hasAlpha,true);
});
test('arquivos das lojas respeitam dimensões, canais e limites de tamanho',async()=>{
 for(const [file,w,h,channels,max] of [['lojas/lg/icone-400x400.png',400,400,3,5000000],['lojas/samsung/logo-1920x1080.png',1920,1080,4,300000],['lojas/samsung/fundo-1920x1080.jpg',1920,1080,3,300000],['lojas/samsung/icone-512x423.png',512,423,3,300000]]){
  const f=path.join(root,file),m=await sharp(f).metadata();assert.equal(m.width,w);assert.equal(m.height,h);assert.equal(m.channels,channels);assert.equal(m.depth,'uchar');assert.ok(fs.statSync(f).size<max,file);assert.equal(m.density,72);
 }
});
test('marca é local no HTML e aviso de próximo episódio: 120 s de aviso, automático padrão de 30 s',()=>{
 const html=fs.readFileSync(path.join(root,'app/index.html'),'utf8'),code=fs.readFileSync(path.join(root,'app/app.js'),'utf8');
 assert.equal((html.match(/src="assets\/aura-play-mark.png"/g)||[]).length,3);
 assert.doesNotMatch(html,/class="mark">a</);assert.match(code,/NEXT_EPISODE_NOTICE_SECONDS: 120/);assert.match(code,/NEXT_EPISODE_COUNTDOWN_SECONDS: 10/);assert.match(code,/NEXT_EPISODE_AUTO_DEFAULT_SECONDS: 30/);assert.match(code,/Só ao terminar o episódio/);assert.match(code,/SUPPORT_EMAIL: 'costac404@gmail.com'/);
});
