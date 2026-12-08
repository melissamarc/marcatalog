-- ============================================================
-- Marcatalog: índices para as consultas que o sistema já faz.
-- Rode UMA vez: Supabase > SQL Editor > New query > Run.
--
-- É SEGURO: só cria índices (IF NOT EXISTS). Não apaga nem altera
-- dados, políticas RLS, triggers ou restrições.
--
-- ANTES DE RODAR, confira o que já existe (rode no SQL Editor):
--   select tablename, indexname, indexdef
--     from pg_indexes
--    where schemaname = 'public'
--      and tablename in ('produtos','variacoes_produto','vendedores',
--                        'pedidos_catalogo','empresas')
--    order by tablename, indexname;
-- Se algum destes já existir com outro nome e as mesmas colunas, pule-o:
-- índice duplicado só ocupa espaço e deixa as escritas mais lentas.
-- ============================================================

-- Catálogo público e painel: produtos de uma empresa, mais recentes
-- primeiro (.eq empresa_id [+ ativo] .order criado_em desc).
create index if not exists produtos_empresa_ativo_criado_idx
  on public.produtos (empresa_id, ativo, criado_em desc);

-- Embed variacoes_produto(...) do catálogo e tela de variações:
-- busca por produto_id (chave estrangeira não ganha índice sozinha
-- no PostgreSQL).
create index if not exists variacoes_produto_produto_idx
  on public.variacoes_produto (produto_id);

-- Catálogo público e tela de vendedores: vendedores da empresa.
create index if not exists vendedores_empresa_idx
  on public.vendedores (empresa_id);

-- Aba Pedidos: últimos pedidos da empresa
-- (.eq empresa_id .order criado_em desc .limit).
create index if not exists pedidos_catalogo_empresa_criado_idx
  on public.pedidos_catalogo (empresa_id, criado_em desc);

-- Painel do dono: empresa pelo usuário (.eq usuario_id) — usado em
-- praticamente toda tela do admin e nas políticas RLS.
create index if not exists empresas_usuario_idx
  on public.empresas (usuario_id);

-- Obs.: empresas.slug (consulta do catálogo público) já deve ter índice
-- por causa da regra de slug único (erro 23505 tratado em
-- ConfiguracoesEmpresa). Confira com a consulta acima.
