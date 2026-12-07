// Exportação de tamanho/formato: a marca foi criada com a ferramenta de imagem.
// Não modifica o desenho da marca. Dependência de desenvolvimento: sharp.
const sharp=require('sharp'),fs=require('node:fs/promises'),path=require('node:path');
const root=path.join(__dirname,'..'),master=path.join(root,'marca/aura-play-original.png');
async function symbol(size){return sharp(master).resize(size,size,{fit:'contain'}).png({compressionLevel:9}).toBuffer();}
async function square(size,out){await sharp(master).resize(size,size).flatten({background:'#07090e'}).removeAlpha().withMetadata({density:72}).png({compressionLevel:9}).toFile(path.join(root,out));}
(async()=>{
 for(const [size,out] of [[80,'app/icon.png'],[130,'app/largeIcon.png'],[400,'lojas/lg/icone-400x400.png'],[512,'marca/icone-512x512.png'],[1024,'marca/icone-1024x1024.png']])await square(size,out);
 await sharp(master).resize(256,256).png({compressionLevel:9}).toFile(path.join(root,'app/assets/aura-play-mark.png'));
 await sharp(master).resize(1024,1024).png({compressionLevel:9}).toFile(path.join(root,'marca/aura-play-transparente-1024.png'));
 const mark=await symbol(480);
 await sharp({create:{width:1920,height:1080,channels:4,background:{r:0,g:0,b:0,alpha:0}}}).composite([{input:mark,left:720,top:300}]).withMetadata({density:72}).png({compressionLevel:9}).toFile(path.join(root,'lojas/samsung/logo-1920x1080.png'));
 await sharp({create:{width:1920,height:1080,channels:3,background:'#0e1522'}}).withMetadata({density:72}).jpeg({quality:94}).toFile(path.join(root,'lojas/samsung/fundo-1920x1080.jpg'));
 await sharp({create:{width:512,height:423,channels:3,background:'#07090e'}}).composite([{input:await symbol(350),left:81,top:36}]).removeAlpha().withMetadata({density:72}).png({compressionLevel:9}).toFile(path.join(root,'lojas/samsung/icone-512x423.png'));
 await sharp(path.join(root,'lojas/samsung/fundo-1920x1080.jpg')).composite([{input:mark,left:720,top:300}]).jpeg({quality:94}).toFile(path.join(root,'lojas/samsung/previa-composicao.jpg'));
 // Apenas diagramação do nome com tipografia de sistema; o símbolo permanece idêntico.
 const title=Buffer.from('<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg"><text x="960" y="815" text-anchor="middle" font-family="Arial,Helvetica,sans-serif" font-size="64" font-weight="700" fill="#eef1f7">Aura Player</text></svg>');
 await sharp({create:{width:1920,height:1080,channels:3,background:'#101827'}}).composite([{input:await symbol(480),left:720,top:230},{input:title}]).removeAlpha().png({compressionLevel:9}).toFile(path.join(root,'app/splash.png'));
 const manifest=[];
 for(const folder of ['app','marca','lojas']){
  async function walk(dir){for(const e of await fs.readdir(dir,{withFileTypes:true})){const f=path.join(dir,e.name);if(e.isDirectory())await walk(f);else if(/\.(png|jpg)$/.test(f)){const m=await sharp(f).metadata();manifest.push({file:path.relative(root,f),width:m.width,height:m.height,channels:m.channels,alpha:m.hasAlpha,bytes:(await fs.stat(f)).size});}}}
  await walk(path.join(root,folder));
 }
 await fs.writeFile(path.join(root,'marca/arquivos.json'),JSON.stringify(manifest,null,2)+'\n');
 console.log(JSON.stringify(manifest));
})().catch(e=>{console.error(e);process.exitCode=1;});
