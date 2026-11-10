-- jackie's to dos: run this once in your Supabase project's SQL editor.
-- Every row belongs to the signed-in user, and row level security means
-- each person can only ever see and change their own sections and to dos.

create table public.sections (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null default 'new section',
  tint text not null default 'sage',
  position double precision not null default 0,
  created_at timestamptz not null default now()
);

create table public.todos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  section_id uuid not null references public.sections on delete cascade,
  title text not null,
  is_done boolean not null default false,
  is_priority boolean not null default false,
  is_today boolean not null default false,
  position double precision not null default 0,
  created_at timestamptz not null default now()
);

create index todos_section_id_idx on public.todos (section_id);
create index sections_user_id_idx on public.sections (user_id);
create index todos_user_id_idx on public.todos (user_id);

alter table public.sections enable row level security;
alter table public.todos enable row level security;

create policy "own sections" on public.sections
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "own todos" on public.todos
  for all to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

-- Live sync: changes on one device show up on the others right away.
alter publication supabase_realtime add table public.sections, public.todos;
