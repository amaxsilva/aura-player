-- =====================================================================
-- 005_avatar_perfil.sql — Aura Player: avatar (ícone) do perfil Premium
-- ---------------------------------------------------------------------
-- NÃO foi aplicado automaticamente. Rode manualmente no SQL Editor do
-- projeto Supabase dedicado "Aura Player", DEPOIS de 001, 002, 003 e
-- 004, somente com aprovação do dono. Não rode no Conta Certa nem no
-- projeto antigo ("Pronto iptv").
--
-- O que faz: adiciona a coluna `avatar` em viewer_profiles para o ícone
-- escolhido no perfil (unicórnio, raposa, panda, coruja, planeta,
-- foguete, robô, baleia; vazio = inicial do nome) sincronizar entre TVs.
--
-- Sem esta migração o app já funciona: o ícone fica salvo nesta TV e o
-- sync de perfis/favoritos/progresso segue normal (o app repete as
-- consultas sem a coluna). Depois de aplicar, o ícone passa a
-- sincronizar sozinho na próxima abertura/login.
--
-- Idempotente: pode rodar de novo sem apagar dados. RLS e grants da
-- tabela continuam os da migração 004 (próprio usuário + Premium ativo).
-- =====================================================================

alter table public.viewer_profiles
  add column if not exists avatar text not null default '';

-- Só os ícones originais do app (ou vazio = inicial do nome).
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'viewer_profiles_avatar_valido'
  ) then
    alter table public.viewer_profiles
      add constraint viewer_profiles_avatar_valido
      check (avatar in ('', 'unicornio', 'raposa', 'panda', 'coruja',
                        'planeta', 'foguete', 'robo', 'baleia'));
  end if;
end;
$$;

-- =====================================================================
-- Validação sugerida depois de aplicar (SQL Editor):
--   select column_name, data_type, column_default
--     from information_schema.columns
--    where table_schema = 'public' and table_name = 'viewer_profiles'
--      and column_name = 'avatar';
--   -> 1 linha, text, default ''.
-- =====================================================================
