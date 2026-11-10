-- Brain dump pages: run this once in your Supabase project's SQL editor.
-- Like the to dos, each page belongs to the signed-in user and only they can see it.

create table public.brain_dumps (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null default 'brain dump',
  body text not null default '',
  position double precision not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index brain_dumps_user_id_idx on public.brain_dumps (user_id);

alter table public.brain_dumps enable row level security;

create policy "own brain dumps" on public.brain_dumps
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Live sync across devices.
alter publication supabase_realtime add table public.brain_dumps;
