-- Removes to dos 12 hours after they're checked off.
-- Run this once in your Supabase project's SQL editor.

-- 1. Remember when each to do was checked off.
alter table public.todos add column if not exists completed_at timestamptz;

-- Set it automatically whenever a to do is checked or unchecked, from any device or the widget.
create or replace function public.set_todo_completed_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.is_done and (tg_op = 'INSERT' or not old.is_done) then
    new.completed_at := now();
  elsif not new.is_done then
    new.completed_at := null;
  end if;
  return new;
end;
$$;

drop trigger if exists todos_set_completed_at on public.todos;
create trigger todos_set_completed_at
  before insert or update of is_done on public.todos
  for each row execute function public.set_todo_completed_at();

-- To dos already checked off start their 12 hours now.
update public.todos set completed_at = now() where is_done and completed_at is null;

-- 2. Every hour, delete to dos that have been done for more than 12 hours.
create extension if not exists pg_cron;

select cron.unschedule('sprig-clear-done')
where exists (select 1 from cron.job where jobname = 'sprig-clear-done');

select cron.schedule(
  'sprig-clear-done',
  '0 * * * *',
  $$delete from public.todos where is_done and completed_at < now() - interval '12 hours'$$
);
