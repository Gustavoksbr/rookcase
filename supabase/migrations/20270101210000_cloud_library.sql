-- Etapa 5: a pasta Nuvem em tabelas (em vez de um arquivo rookcase.pgn por conta).
-- Cada pasta e cada partida é uma linha; cada conta só vê e mexe nas próprias linhas.
-- Nada é apagado de verdade pelo app: "deleted" marca o que saiu, para os outros
-- aparelhos saberem na próxima sincronização.

create table if not exists public.folders (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  parent_id uuid,
  name text not null check (char_length(name) between 1 and 300),
  kind text not null default '' check (kind in ('', 'player', 'source')),
  meta jsonb not null default '{}'::jsonb check (pg_column_size(meta) <= 2000000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

create table if not exists public.games (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  folder_id uuid,
  pgn text not null check (char_length(pgn) <= 300000),
  -- campos da lista (o PGN continua sendo a fonte de tudo)
  white text not null default '',
  black text not null default '',
  result text not null default '*',
  date text not null default '',
  event text not null default '',
  opening text not null default '',
  eco text not null default '',
  white_elo text not null default '',
  black_elo text not null default '',
  speed text not null default '',
  subject text not null default '',
  key text not null default '',
  tour text not null default '',
  uid text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted boolean not null default false
);

create index if not exists folders_user_updated on public.folders (user_id, updated_at);
create index if not exists games_user_updated on public.games (user_id, updated_at);
create index if not exists games_user_folder on public.games (user_id, folder_id) where not deleted;

-- updated_at sempre do servidor (a sincronização pede "o que mudou desde…")
create or replace function public.touch_updated_at() returns trigger
language plpgsql set search_path = '' as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists folders_touch on public.folders;
create trigger folders_touch before insert or update on public.folders
  for each row execute function public.touch_updated_at();
drop trigger if exists games_touch on public.games;
create trigger games_touch before insert or update on public.games
  for each row execute function public.touch_updated_at();

-- Limite por conta (para ninguém encher o projeto sozinho). Alto por ora; mude aqui.
-- O app reconhece a mensagem 'rookcase_quota' e mostra "A Nuvem está cheia".
create or replace function public.check_quota() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  max_games constant int := 1000000;
  max_folders constant int := 50000;
  n int;
begin
  if tg_table_name = 'games' then
    select count(*) into n from public.games where user_id = new.user_id and not deleted;
    if n >= max_games then
      raise exception 'rookcase_quota: limite de % partidas por conta', max_games using errcode = 'P0001';
    end if;
  else
    select count(*) into n from public.folders where user_id = new.user_id and not deleted;
    if n >= max_folders then
      raise exception 'rookcase_quota: limite de % pastas por conta', max_folders using errcode = 'P0001';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists games_quota on public.games;
create trigger games_quota before insert on public.games
  for each row execute function public.check_quota();
drop trigger if exists folders_quota on public.folders;
create trigger folders_quota before insert on public.folders
  for each row execute function public.check_quota();

-- A API (PostgREST) só enxerga a tabela com permissão para o papel "authenticated";
-- quais linhas cada conta vê quem decide são as políticas logo abaixo.
grant select, insert, update, delete on public.folders, public.games to authenticated;

-- Segurança: cada conta só enxerga e altera o que é dela
alter table public.folders enable row level security;
alter table public.games enable row level security;

drop policy if exists "folders: dono lê" on public.folders;
drop policy if exists "folders: dono cria" on public.folders;
drop policy if exists "folders: dono altera" on public.folders;
drop policy if exists "folders: dono apaga" on public.folders;
create policy "folders: dono lê" on public.folders for select to authenticated using (user_id = (select auth.uid()));
create policy "folders: dono cria" on public.folders for insert to authenticated with check (user_id = (select auth.uid()));
create policy "folders: dono altera" on public.folders for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "folders: dono apaga" on public.folders for delete to authenticated using (user_id = (select auth.uid()));

drop policy if exists "games: dono lê" on public.games;
drop policy if exists "games: dono cria" on public.games;
drop policy if exists "games: dono altera" on public.games;
drop policy if exists "games: dono apaga" on public.games;
create policy "games: dono lê" on public.games for select to authenticated using (user_id = (select auth.uid()));
create policy "games: dono cria" on public.games for insert to authenticated with check (user_id = (select auth.uid()));
create policy "games: dono altera" on public.games for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
create policy "games: dono apaga" on public.games for delete to authenticated using (user_id = (select auth.uid()));

revoke all on function public.check_quota() from public, anon, authenticated;
