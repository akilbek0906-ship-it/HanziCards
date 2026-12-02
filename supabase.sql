-- Выполните этот файл один раз в Supabase: SQL Editor → New query → вставить → Run.
-- Он создаёт таблицу для прогресса пользователей, правила доступа и функцию удаления аккаунта.

-- 1. Прогресс: одна строка на пользователя, всё содержимое — в поле data (JSON)
create table if not exists public.user_data (
  user_id    uuid primary key references auth.users (id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);

-- 2. Row Level Security: каждый видит и меняет только свою строку.
--    Без этого любой посетитель сайта мог бы прочитать чужие данные — не отключайте!
alter table public.user_data enable row level security;

drop policy if exists "read own"   on public.user_data;
drop policy if exists "insert own" on public.user_data;
drop policy if exists "update own" on public.user_data;
drop policy if exists "delete own" on public.user_data;

create policy "read own"   on public.user_data for select to authenticated using ((select auth.uid()) = user_id);
create policy "insert own" on public.user_data for insert to authenticated with check ((select auth.uid()) = user_id);
create policy "update own" on public.user_data for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
create policy "delete own" on public.user_data for delete to authenticated using ((select auth.uid()) = user_id);

grant select, insert, update, delete on public.user_data to authenticated;

-- 3. Ограничение размера одной записи (~2 МБ) — защита от злоупотреблений
alter table public.user_data drop constraint if exists user_data_size;
alter table public.user_data add constraint user_data_size check (pg_column_size(data) < 2000000);

-- 4. Кнопка «Удалить аккаунт»: пользователь может удалить только самого себя.
--    Его строка в user_data удалится автоматически (on delete cascade).
create or replace function public.delete_user()
returns void
language sql
security definer
set search_path = ''
as $$
  delete from auth.users where id = auth.uid();
$$;

revoke all on function public.delete_user() from public, anon;
grant execute on function public.delete_user() to authenticated;
