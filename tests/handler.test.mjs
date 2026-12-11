import test from 'node:test';
import assert from 'node:assert/strict';
import {handler, deriveIdentity, jsonApi} from '../supabase/functions/iptv-login/handler.mjs';
import {readCredentials} from '../supabase/functions/iptv-login/core.mjs';
const secret='s'.repeat(64), creds={server:'https://provider.example',username:'alice',password:'IPTV_PRIVATE'};
const req=(body=creds)=>new Request('https://project.example/functions/v1/iptv-login',{method:'POST',body:JSON.stringify(body)});
function deps() {
 const calls=[], users=new Map(); let nextId=1;
 return {calls,users,env:n=>({SUPABASE_URL:'https://project.example',SUPABASE_SERVICE_ROLE_KEY:'ADMIN_PRIVATE',IPTV_IDENTITY_SECRET:secret})[n],
 api:async(url,options)=>{
  const body=JSON.parse(options.body);calls.push({url,body});
  if(url.endsWith('budget_v2') || url.endsWith('budget_v3'))return {status:200,body:true};
  if(url.endsWith('/admin/users')) {
   if(users.has(body.email))return {status:422,body:{error_code:'email_exists'}};
   users.set(body.email,{id:'uid-'+nextId++,password:body.password});return {status:200,body:{id:users.get(body.email).id}};
  }
  if(url.endsWith('grant_type=password')) {
   const user=users.get(body.email);
   if(!user || user.password!==body.password)return {status:400,body:{error_code:'invalid_credentials'}};
   return {status:200,body:{access_token:'access-'+user.id,refresh_token:'refresh-'+user.id,expires_in:3600,user:{id:user.id,email:body.email}}};
  }
  throw new Error('Unexpected outbound request');
 }};
}
test('duas TVs obtêm mesmo UUID; contas ou senhas diferentes ficam isoladas',async()=>{
 const d=deps();const a=await (await handler(req(),d)).json(), b=await (await handler(req(),d)).json();assert.equal(a.user.id,b.user.id);assert.equal(a.identity_version,3);
 for(const c of [{...creds,username:'bob'},{...creds,password:'changed'},{...creds,server:'https://other.example'}]) {
  const out=await (await handler(req(c),d)).json();assert.notEqual(out.user.id,a.user.id);
 }
 assert.equal(d.users.size,4);
 assert.ok(d.calls.every(c=>c.url.startsWith('https://project.example/')));
 assert.ok(d.calls.every(c=>!JSON.stringify(c).includes('IPTV_PRIVATE')));
});
test('identidade usa HMAC com domínios distintos e normalização',async()=>{
 const a=await deriveIdentity(secret,creds);assert.match(a.email,/^[a-f0-9]{64}@sync-v3\.aura\.invalid$/);assert.match(a.password,/^Au3![a-f0-9]{64}$/);
 assert.notEqual(a.email.split('@')[0],a.password.slice(4));
 assert.deepEqual(await deriveIdentity(secret,readCredentials({...creds,server:'HTTPS://PROVIDER.EXAMPLE:443/player_api.php?password=x'})),a);
 assert.notDeepEqual(await deriveIdentity('x'.repeat(64),creds),a);
});
test('limite de tentativas não muda quando muda a senha',async()=>{
 const d=deps();await handler(req(),d);await handler(req({...creds,password:'guess'}),d);
 const limits=d.calls.filter(x=>x.url.endsWith('budget_v2'));assert.equal(limits[0].body.p_key,limits[1].body.p_key);
 d.api=async()=>({status:200,body:false});assert.equal((await handler(req(),d)).status,429);
});
test('limite de criação bloqueia antes de criar usuários',async()=>{
 const d=deps(), api=d.api;d.api=async(u,o)=>u.endsWith('provision_budget_v3')?{status:200,body:false}:api(u,o);
 const r=await handler(req(),d);assert.equal(r.status,429);assert.equal((await r.json()).code,'provision_limited');assert.equal(d.users.size,0);
});
test('corrida na primeira conexão aceita duplicata e não redefine senha',async()=>{
 const d=deps(), api=d.api;let first=true;
 d.api=async(u,o)=>{
  if(u.endsWith('/admin/users') && first){first=false;await api(u,o);return {status:422,body:{error_code:'email_exists'}};}
  return api(u,o);
 };
 assert.equal((await handler(req(),d)).status,200);assert.ok(d.calls.every(x=>!x.url.includes('generate_link')));
});
test('erros de Auth e configuração falham fechados sem vazar segredos',async()=>{
 const d=deps(), logs=[];d.log=x=>logs.push(x);d.api=async()=>{throw Error('ADMIN_PRIVATE IPTV_PRIVATE');};
 const r=await handler(req(),d);assert.equal(r.status,503);assert.doesNotMatch(await r.text(),/ADMIN_PRIVATE|IPTV_PRIVATE/);assert.deepEqual(logs,['budget']);
 d.env=()=>undefined;assert.equal((await handler(req(),d)).status,503);
});
test('falha do Auth diferente de credencial inválida não cria usuário',async()=>{
 const d=deps(), api=d.api;d.api=async(u,o)=>u.includes('/token?')?{status:503,body:{}}:api(u,o);
 assert.equal((await handler(req(),d)).status,503);assert.equal(d.users.size,0);
 d.api=async(u,o)=>u.includes('/token?')?{status:429,body:{}}:api(u,o);assert.equal((await handler(req(),d)).status,429);
});
test('retorna somente sessão individual e cabeçalhos seguros',async()=>{
 const r=await handler(req(),deps());assert.equal(r.status,200);const text=await r.text();assert.doesNotMatch(text,/ADMIN_PRIVATE|IPTV_PRIVATE|sync-v3.aura|Au3!/);
 assert.equal(r.headers.get('cache-control'),'no-store');
});
test('body inválido, excessivo e métodos',async()=>{
 const d=deps();assert.equal((await handler(req({...creds,password:''}),d)).status,400);
 assert.equal((await handler(new Request('https://x',{method:'POST',body:'x'.repeat(8193)}),d)).status,413);
 assert.equal((await handler(new Request('https://x'),d)).status,405);
 assert.equal((await handler(new Request('https://x',{method:'OPTIONS'}),d)).status,204);
});
test('cliente não escolhe destino de rede nem consegue emitir sessão de e-mail arbitrário',async()=>{
 const d=deps();assert.equal((await handler(req({...creds,email:'victim@example.com',user_id:'victim',server:'http://127.0.0.1'}),d)).status,200);
 assert.ok(d.calls.every(c=>c.url.startsWith('https://project.example/')));assert.ok(d.calls.every(c=>!JSON.stringify(c).includes('victim')));
});
test('sessão de outro e-mail é recusada',async()=>{
 const d=deps(), api=d.api;d.api=async(u,o)=>{
  const r=await api(u,o);if(r.status===200 && r.body?.user)r.body.user.email='wrong@example.com';return r;
 };assert.equal((await handler(req(),d)).status,503);
});
test('transporte limita tamanho e não segue redirects',async()=>{
 const original=globalThis.fetch;let init;
 try {
  globalThis.fetch=async(u,o)=>{init=o;return new Response('x'.repeat(65537));};
  await assert.rejects(jsonApi('https://project.example',{}),/response_too_large/);assert.equal(init.redirect,'error');
 }finally{globalThis.fetch=original;}
});
