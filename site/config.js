/* Configuração pública do site/painel do Aura Player.
 *
 * A chave abaixo é a publishable/anon do Supabase: ela é pública por
 * desenho (vai no app da TV também) e NÃO dá acesso de administrador.
 * Quem autoriza é o banco: login (Supabase Auth) + checagem de admin
 * no servidor (supabase/003_admin_painel.sql).
 * NUNCA coloque aqui a chave service_role/secret.
 *
 * Ao trocar para um projeto Supabase dedicado, atualize os dois valores
 * aqui e também SUPABASE_URL/SUPABASE_ANON_KEY no app/app.js.
 */
window.AURA_CONFIG = {
  SUPABASE_URL: 'https://bnflihuudcqjehhoxjcg.supabase.co',
  SUPABASE_ANON_KEY: 'sb_publishable__HcflNHnHAf-XIpNZyLs_g_dO8sFaYx'
};
