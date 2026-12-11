import test from 'node:test';
import assert from 'node:assert/strict';
import {PGlite} from '@electric-sql/pglite';
import {readFile} from 'node:fs/promises';
const A='00000000-0000-4000-8000-000000000001', B='00000000-0000-4000-8000-000000000002', C='00000000-0000-4000-8000-000000000003';
const db=new PGlite();
const scalar=async(q,args=[])=>Object.values((await db.query(q,args)).rows[0])[0];
await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create table auth.users(id uuid primary key);
create function auth.uid() returns uuid language sql stable as $$select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid$$;
grant usage on schema auth, public to anon, authenticated, service_role;
grant execute on function auth.uid() to anon,authenticated,service_role;`);
const initial=await readFile(new URL('../supabase/migrations/001_initial_schema.sql',import.meta.url),'utf8');
const migration=await readFile(new URL('../supabase/migrations/003_sync_v3.sql',import.meta.url),'utf8');
const migration4=await readFile(new URL('../supabase/migrations/004_continue_preferences.sql',import.meta.url),'utf8');
await db.exec(initial);await db.exec(migration);await db.exec(migration4);
await db.query('insert into auth.users(id) values($1),($2),($3)',[A,B,C]);
await db.query(`insert into public.favorites(user_id,source_id,content_type,content_id,title,is_deleted,client_updated_at) values
($1,'old','movie','keep-new','origem',false,'2026-01-01'),
($1,'old','series','copy','série',false,'2026-01-02'),
($1,'old','movie','deleted','removido',true,'2026-01-03'),
($2,'new','movie','keep-new','destino novo',false,'2026-02-01'),
($3,'other','movie','friend','amigo',false,'2026-01-01')`,[A,B,C]);
await db.query(`insert into public.watch_history(user_id,source_id,content_type,content_id,series_id,season_number,episode_number,position_seconds,client_updated_at)
 values($1,'old','episode','ep1','series1',1,2,321,'2026-01-01')`,[A]);
test('migração idempotente preserva esquema e registros',async()=>{
 await db.exec(migration4);assert.equal(await scalar('select count(*)::int from public.favorites'),5);
 assert.equal(await scalar("select count(*)::int from pg_tables where schemaname='public' and tablename in ('favorites','watch_history','devices','profiles') and rowsecurity"),4);
});
let run;
test('recuperação copia favoritos e episódio, preserva origem e mais novo, audita',async()=>{
 const r=await scalar('select aura_private.copy_saves_v3($1,$2,$3,$4,$5)',[A,B,'old','new','Troca de senha solicitada pelo titular']);run=r.recovery_id;
 assert.equal(r.favorites_copied_or_updated,2);assert.equal(r.history_copied_or_updated,1);
 assert.equal(await scalar('select count(*)::int from public.favorites where user_id=$1',[A]),3);
 assert.equal(await scalar("select title from public.favorites where user_id=$1 and content_id='keep-new'",[B]),'destino novo');
 assert.equal(await scalar("select is_deleted from public.favorites where user_id=$1 and content_id='deleted'",[B]),true);
 assert.equal(await scalar("select position_seconds::float from public.watch_history where user_id=$1",[B]),321);
 assert.equal(await scalar('select count(*)::int from public.favorites where user_id=$1',[C]),1);
 assert.equal(await scalar('select jsonb_array_length(target_before->\'favorites\') from aura_private.recovery_runs_v3 where id=$1',[run]),1);
});
test('repetir cópia não duplica nem altera timestamps dos saves',async()=>{
 const before=await scalar('select aura_private.snapshot_saves_v3($1,$2)',[B,'new']);
 const r=await scalar('select aura_private.copy_saves_v3($1,$2,$3,$4,$5)',[A,B,'old','new','Repetição segura de recuperação']);
 assert.equal(r.favorites_copied_or_updated,0);assert.equal(r.history_copied_or_updated,0);
 assert.deepEqual(await scalar('select aura_private.snapshot_saves_v3($1,$2)',[B,'new']),before);
});
test('desfazer restaura exatamente o destino anterior sem apagar a origem',async()=>{
 await db.query('select aura_private.undo_copy_v3($1)',[run]);
 assert.equal(await scalar('select count(*)::int from public.favorites where user_id=$1',[B]),1);
 assert.equal(await scalar('select count(*)::int from public.watch_history where user_id=$1',[B]),0);
 assert.equal(await scalar('select count(*)::int from public.favorites where user_id=$1',[A]),3);
 await assert.rejects(db.query('select aura_private.undo_copy_v3($1)',[run]),/já desfeita/);
});
test('desfazer bloqueia se houver novo progresso após a recuperação',async()=>{
 const r=await scalar('select aura_private.copy_saves_v3($1,$2,$3,$4,$5)',[A,B,'old','new','Outra recuperação com alteração posterior']);
 await db.query('update public.watch_history set position_seconds=999 where user_id=$1',[B]);
 await assert.rejects(db.query('select aura_private.undo_copy_v3($1)',[r.recovery_id]),/Destino alterado/);
 assert.equal(await scalar('select position_seconds::float from public.watch_history where user_id=$1',[B]),999);
});
test('origem ausente e cópia para si mesmo são recusadas sem backup parcial',async()=>{
 const n=await scalar('select count(*)::int from aura_private.recovery_runs_v3');
 await assert.rejects(db.query('select aura_private.copy_saves_v3($1,$2,$3,$4,$5)',[A,A,'old','new','Motivo válido de teste']),/diferentes/);
 await assert.rejects(db.query('select aura_private.copy_saves_v3($1,$2,$3,$4,$5)',[A,B,'missing','new','Motivo válido de teste']),/Nenhum save/);
 assert.equal(await scalar('select count(*)::int from aura_private.recovery_runs_v3'),n);
});
test('RLS deixa cada UUID ler só os próprios favoritos e bloqueia escrita para outro',async()=>{
 await db.exec(`set role authenticated; set request.jwt.claim.sub='${C}'`);
 try {
  assert.equal(await scalar('select count(*)::int from public.favorites'),1);
  await assert.rejects(db.query("insert into public.favorites(user_id,source_id,content_type,content_id) values($1,'s','movie','intrusion')",[A]),/row-level security/);
  await assert.rejects(db.query('select aura_private.copy_saves_v3($1,$2,$3,$4,$5)',[A,C,'old','other','Tentativa pelo aplicativo']),/permission denied/);
 } finally {await db.exec('reset role; reset request.jwt.claim.sub');}
});
test('anon e service_role não executam recuperação; só serviço consome orçamento',async()=>{
 await db.exec('set role anon');
 try {await assert.rejects(db.query('select * from public.favorites'),/permission denied/);
  await assert.rejects(db.query('select public.aura_login_budget_v2($1)',['a'.repeat(64)]),/permission denied/);
 }finally{await db.exec('reset role');}
 await db.exec('set role service_role');
 try {
  assert.equal(await scalar('select public.aura_login_budget_v2($1)',['a'.repeat(64)]),true);
  await assert.rejects(db.query('select aura_private.undo_copy_v3($1)',[run]),/permission denied/);
 }finally{await db.exec('reset role');}
});
test('orçamento de login bloqueia 11ª tentativa e de criação a 6ª',async()=>{
 for(let i=0;i<10;i++)assert.equal(await scalar('select public.aura_login_budget_v2($1)',['b'.repeat(64)]),true);
 assert.equal(await scalar('select public.aura_login_budget_v2($1)',['b'.repeat(64)]),false);
 for(let i=0;i<5;i++)assert.equal(await scalar('select public.aura_provision_budget_v3($1)',['c'.repeat(64)]),true);
 assert.equal(await scalar('select public.aura_provision_budget_v3($1)',['c'.repeat(64)]),false);
});
test('RPC de progresso permite duas TVs do mesmo UUID e rejeita vazamento entre usuários',async()=>{
 await db.exec(`set role authenticated; set request.jwt.claim.sub='${B}'`);
 try {
  assert.equal(await scalar('select count(*)::int from public.watch_history where user_id=$1',[A]),0);
  const item={source_id:'new',content_type:'episode',content_id:'ep1',series_id:'series1',position_seconds:450,client_updated_at:new Date().toISOString()};
  await db.query('select public.sync_watch_history($1::jsonb,$2)',[JSON.stringify([item]),null]);
  assert.equal(await scalar("select position_seconds::float from public.watch_history where content_id='ep1'"),450);
  item.position_seconds=100;item.client_updated_at='2026-01-01T00:00:00Z';
  await db.query('select public.sync_watch_history($1::jsonb,$2)',[JSON.stringify([item]),null]);
  assert.equal(await scalar("select position_seconds::float from public.watch_history where content_id='ep1'"),450);
 }finally{await db.exec('reset role; reset request.jwt.claim.sub');}
 assert.equal(await scalar('select position_seconds::float from public.watch_history where user_id=$1',[A]),321);
});
test('scripts administrativos de leitura e modelo de cópia executam no esquema real',async()=>{
 const read=async name=>readFile(new URL('../admin/'+name,import.meta.url),'utf8');
 const results=await db.exec(await read('00_VERIFICAR_INSTALACAO.sql'));assert.ok(results[0].rows.every(r=>r.ok));assert.ok(results[1].rows.every(r=>r.rls_ativo));
 await db.exec(await read('01_LISTAR_SAVES.sql'));
 const params=s=>s.replaceAll('UUID_ORIGEM',A).replaceAll('UUID_DESTINO',B).replaceAll('CATALOGO_ORIGEM','old').replaceAll('CATALOGO_DESTINO','new');
 await db.exec(params(await read('02_CONFERIR_ORIGEM_DESTINO.sql')));
 const copied=await db.exec(params(await read('03_COPIAR_SAVES.sql')));const id=copied[0].rows[0].resultado.recovery_id;
 await db.exec((await read('04_DESFAZER_COPIA.sql')).replace('RECOVERY_ID_DA_COPIA',id));
});
test('preferências: duas TVs do mesmo UUID, remoção/restauração e isolamento por RLS',async()=>{
 await db.exec(`set role authenticated; set request.jwt.claim.sub='${A}'`);
 try {
  const row={source_id:'old',content_type:'series',content_id:'series1',is_hidden:true,client_updated_at:'2026-02-01T00:00:00Z'};
  await db.query('select public.sync_continue_preferences($1::jsonb)',[JSON.stringify([row])]);
  assert.equal(await scalar("select is_hidden from public.continue_preferences where content_id='series1'"),true);
  row.is_hidden=false;row.client_updated_at='2026-03-01T00:00:00Z';await db.query('select public.sync_continue_preferences($1::jsonb)',[JSON.stringify([row])]);
  row.is_hidden=true;row.client_updated_at='2026-01-01T00:00:00Z';await db.query('select public.sync_continue_preferences($1::jsonb)',[JSON.stringify([row])]);
  assert.equal(await scalar("select is_hidden from public.continue_preferences where content_id='series1'"),false);
  await assert.rejects(db.query("insert into public.continue_preferences(user_id,source_id,content_type,content_id) values($1,'s','movie','intrusion')",[B]),/row-level security/);
 }finally{await db.exec('reset role; reset request.jwt.claim.sub');}
 await db.exec(`set role authenticated; set request.jwt.claim.sub='${B}'`);
 try {assert.equal(await scalar('select count(*)::int from public.continue_preferences'),0);}
 finally{await db.exec('reset role; reset request.jwt.claim.sub');}
 assert.equal(await scalar('select position_seconds::float from public.watch_history where user_id=$1',[A]),321);
});
test('recuperação e desfazer incluem preferências sem afetar a origem',async()=>{
 const r=await scalar('select aura_private.copy_saves_v3($1,$2,$3,$4,$5)',[A,B,'old','new','Recuperação incluindo preferência de continuar']);
 assert.equal(r.continue_preferences_copied_or_updated,1);
 assert.equal(await scalar('select count(*)::int from public.continue_preferences where user_id=$1',[B]),1);
 await db.query('select aura_private.undo_copy_v3($1)',[r.recovery_id]);
 assert.equal(await scalar('select count(*)::int from public.continue_preferences where user_id=$1',[B]),0);
 assert.equal(await scalar('select count(*)::int from public.continue_preferences where user_id=$1',[A]),1);
});
test('desfazer continua compatível com backups antigos sem preferências',async()=>{
 const r=await scalar('select aura_private.copy_saves_v3($1,$2,$3,$4,$5)',[A,B,'old','new','Simulação de backup da versão anterior']);
 await db.query("update aura_private.recovery_runs_v3 set target_after=target_after-'continue_preferences',target_before=target_before-'continue_preferences' where id=$1",[r.recovery_id]);
 await db.query('select aura_private.undo_copy_v3($1)',[r.recovery_id]);
 assert.equal(await scalar('select count(*)::int from public.continue_preferences where user_id=$1',[B]),1);
});
test.after(async()=>{await db.close();});
