-- Personal apps (Daily Log, Follow The Bear, time tracker): database set-up.
-- Paste this whole file into the Supabase SQL editor and run it once.
-- Safe to run again: it only creates what is missing.
--
-- One table holds every app's records. Each row belongs to the person who wrote it,
-- and the rules below mean a signed-in person can only ever see and change their own rows.

create table if not exists public.records (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  app text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  t bigint not null default 0,              -- when the record was last changed, set by the device
  deleted boolean not null default false,   -- deleted records keep their last contents
  updated_at timestamptz not null default now(),
  primary key (user_id, app, id)
);

create or replace function public.records_touch() returns trigger
language plpgsql as $$ begin new.updated_at = now(); return new; end $$;
drop trigger if exists records_touch on public.records;
create trigger records_touch before update on public.records
  for each row execute function public.records_touch();

grant select, insert, update, delete on public.records to authenticated;
grant all on public.records to service_role;

alter table public.records enable row level security;

drop policy if exists records_own on public.records;
create policy records_own on public.records for all to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
