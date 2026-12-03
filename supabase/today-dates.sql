-- sprig: remember which day each to do was put in today,
-- so open ones from earlier days can show as overdue.
-- Run once in the Supabase SQL editor.

alter table public.todos add column if not exists today_on date;

-- Anything already in today counts as today's.
update public.todos set today_on = current_date where is_today and today_on is null;
