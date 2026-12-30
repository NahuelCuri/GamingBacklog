begin;

-- The palette someone picked for a library. No row = that library's default,
-- which lives in the app (config/palettes.ts), as do the palettes themselves:
-- the check is only on the key's shape, so adding one needs no migration.
create table public.library_palettes (
  user_id    uuid not null references auth.users on delete cascade,
  collection text not null check (collection in ('games', 'books', 'movies', 'expenses', 'trips')),
  palette    text not null check (palette ~ '^[a-z]{2,20}$'),
  updated_at timestamptz not null default now(),
  primary key (user_id, collection)
);

create trigger library_palettes_set_updated_at before update on public.library_palettes
  for each row execute function public.set_updated_at();

-- Private: only the owner reads or writes. No anon access at all.
alter table public.library_palettes enable row level security;

create policy library_palettes_own on public.library_palettes
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

revoke all on public.library_palettes from public, anon, authenticated;
grant select, insert, update, delete on public.library_palettes to authenticated;

commit;
