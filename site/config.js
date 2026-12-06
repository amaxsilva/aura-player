/* Configuração pública do site/painel do Aura Player.
 *
 * A chave abaixo é a publishable/anon do Supabase: ela é pública por
 * desenho (vai no app da TV também) e NÃO dá acesso de administrador.
 * Quem autoriza é o banco: login (Supabase Auth) + checagem de admin
 * no servidor (supabase/003_admin_painel.sql).
 * NUNCA coloque aqui a chave service_role/secret.
 *
 * Projeto Supabase dedicado "Aura Player" (banco novo montado em
 * 2026-12-06). Se trocar de projeto, atualize os dois valores aqui e
 * também SUPABASE_URL/SUPABASE_ANON_KEY no app/app.js.
 */
window.AURA_CONFIG = {
  SUPABASE_URL: 'https://mispwjrqhqpplokokalr.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable_7hE2Wl9yXvQFWGJ7IxUwZA_P-0TSV58'
};
