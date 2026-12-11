import test from 'node:test';
import assert from 'node:assert/strict';
import {deriveIdentity as modular} from '../supabase/functions/iptv-login/handler.mjs';
globalThis.Deno={serve(fn){globalThis.auraServe=fn;},env:{get(){return undefined;}}};
const standalone=await import('../FUNCAO_PARA_COLAR.ts');
test('arquivo único do painel produz a mesma identidade do código modular',async()=>{
 const c={server:'http://provider.example',username:'a',password:'private'},secret='x'.repeat(64);
 assert.deepEqual(await standalone.deriveIdentity(secret,c),await modular(secret,c));
 assert.equal(typeof globalThis.auraServe,'function');
 assert.equal((await globalThis.auraServe(new Request('https://project.example',{method:'POST',body:'{}'}))).status,503);
});
test('arquivo único emite a sessão e identifica a versão 3',async()=>{
 const secret='s'.repeat(64), c={server:'https://provider.example',username:'alice',password:'IPTV_PRIVATE'};
 const identity=await modular(secret,c);
 const r=await standalone.handler(new Request('https://project.example',{method:'POST',body:JSON.stringify(c)}),{
  env:n=>({SUPABASE_URL:'https://project.example',SUPABASE_SERVICE_ROLE_KEY:'admin-private',IPTV_IDENTITY_SECRET:secret})[n],
  api:async url=>url.includes('/rpc/')?{status:200,body:true}:{status:200,body:{access_token:'user-token',refresh_token:'refresh',expires_in:3600,user:{id:'uid',email:identity.email}}}
 });
 assert.equal(r.status,200);assert.equal((await r.json()).identity_version,3);
});
