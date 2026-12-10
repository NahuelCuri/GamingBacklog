-- Schema redesign, step 3 (switch the code). See docs/SCHEMA_REDESIGN_PLAN.md.
--
-- The app and the MCP now write the typed columns and leave `data` out. Until
-- step 4 drops it, `data` keeps working both ways:
--  - The step 2 sync triggers (data -> columns) only run when a write carries
--    `data` (an old open tab, the MCP before its deploy). A write without it
--    inserts the default '{}' and must not wipe the columns.
--  - A new `<table>_to_data` trigger rebuilds `data` from the columns on every
--    write, so old clients, and a rollback to the previous build, still see
--    every row as it is now. It runs after the sync trigger (triggers fire in
--    name order: `_sync_from_data` < `_to_data`).
-- Wines access moves from `wine_members` to the cellar the wine is in.

-- ---------------------------------------------------------------------------
-- 1. `data` is optional; the sync triggers only run when it's sent.
-- ---------------------------------------------------------------------------
alter table public.games      alter column data set default '{}';
alter table public.books      alter column data set default '{}';
alter table public.movies     alter column data set default '{}';
alter table public.expenses   alter column data set default '{}';
alter table public.wines      alter column data set default '{}';
alter table public.trips      alter column data set default '{}';
alter table public.trip_cards alter column data set default '{}';

drop trigger games_sync_from_data on public.games;
create trigger games_sync_from_data
  before insert or update of data on public.games
  for each row when (new.data is not null and new.data <> '{}'::jsonb)
  execute function private.games_sync_from_data();

drop trigger books_sync_from_data on public.books;
create trigger books_sync_from_data
  before insert or update of data on public.books
  for each row when (new.data is not null and new.data <> '{}'::jsonb)
  execute function private.books_sync_from_data();

drop trigger movies_sync_from_data on public.movies;
create trigger movies_sync_from_data
  before insert or update of data on public.movies
  for each row when (new.data is not null and new.data <> '{}'::jsonb)
  execute function private.movies_sync_from_data();

drop trigger expenses_sync_from_data on public.expenses;
create trigger expenses_sync_from_data
  before insert or update of data on public.expenses
  for each row when (new.data is not null and new.data <> '{}'::jsonb)
  execute function private.expenses_sync_from_data();

drop trigger wines_sync_from_data on public.wines;
create trigger wines_sync_from_data
  before insert or update of data on public.wines
  for each row when (new.data is not null and new.data <> '{}'::jsonb)
  execute function private.wines_sync_from_data();

drop trigger trips_sync_from_data on public.trips;
create trigger trips_sync_from_data
  before insert or update of data on public.trips
  for each row when (new.data is not null and new.data <> '{}'::jsonb)
  execute function private.trips_sync_from_data();

drop trigger trip_cards_sync_from_data on public.trip_cards;
create trigger trip_cards_sync_from_data
  before insert or update of data on public.trip_cards
  for each row when (new.data is not null and new.data <> '{}'::jsonb)
  execute function private.trip_cards_sync_from_data();

-- ---------------------------------------------------------------------------
-- 2. Columns -> `data` (temporary, removed in step 4). Same keys the app used.
--    `extra` holds whatever the columns don't; the columns win on overlap.
-- ---------------------------------------------------------------------------
create or replace function private.games_to_data() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.data := new.extra || jsonb_strip_nulls(jsonb_build_object(
    'id', new.id, 'title', new.title, 'status', new.status, 'score', new.score,
    'hours', new.hours, 'hltb', new.hltb,
    'platform', (select p.name from public.platforms p where p.id = new.platform_id),
    'source', new.source, 'owned', new.owned, 'price', new.price,
    'purchaseDate', new.purchase_date, 'releaseDate', new.release_date,
    'yearCompleted', new.year_completed, 'review', new.review, 'tags', new.tags));
  return new;
end $$;

create or replace function private.books_to_data() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.data := new.extra || jsonb_strip_nulls(jsonb_build_object(
    'id', new.id, 'title', new.title, 'author', new.author, 'series', new.series,
    'volume', new.volume, 'pages', new.pages, 'pubYear', new.pub_year, 'status', new.status,
    'score', new.score, 'language', new.language, 'started', new.started, 'finished', new.finished,
    'isbn', new.isbn, 'genres', new.genres, 'dateAdded', new.date_added,
    'synopsis', new.synopsis, 'review', new.review));
  return new;
end $$;

create or replace function private.movies_to_data() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.data := new.extra || jsonb_strip_nulls(jsonb_build_object(
    'id', new.id, 'title', new.title, 'type', new.type, 'status', new.status,
    'director', new.director, 'creator', new.creator, 'studio', new.studio,
    'cast', new."cast", 'genres', new.genres, 'year', new.year, 'runtime', new.runtime,
    'seasons', new.seasons, 'episodes', new.episodes, 'epLength', new.ep_length,
    'imdb', new.imdb, 'rt', new.rt, 'rating', new.rating, 'watchedOn', new.watched_on,
    'dateAdded', new.date_added, 'finished', new.finished, 'awards', new.awards, 'notes', new.notes));
  return new;
end $$;

create or replace function private.expenses_to_data() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.data := new.extra || jsonb_strip_nulls(jsonb_build_object(
    'id', new.id, 'title', new.title, 'type', new.type, 'amount', new.amount,
    'date', new.date, 'category', new.category, 'account', new.account, 'notes', new.notes));
  return new;
end $$;

create or replace function private.wines_to_data() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.data := new.extra || jsonb_strip_nulls(jsonb_build_object(
    'id', new.id, 'title', new.title, 'winery', new.winery, 'region', new.region,
    'grape', new.grape, 'vintage', new.vintage, 'aging', new.aging, 'storage', new.storage,
    'pairings', new.pairings, 'status', new.status, 'awards', new.awards, 'notes', new.notes));
  return new;
end $$;

create or replace function private.trips_to_data() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.data := new.extra || jsonb_strip_nulls(jsonb_build_object(
    'id', new.id, 'name', new.name, 'subtitle', new.subtitle,
    'start', new.start_date, 'end', new.end_date, 'dayCount', new.day_count,
    'budget', new.budget, 'currency', new.currency, 'cover', new.cover,
    'companions', new.companions));
  return new;
end $$;

create or replace function private.trip_cards_to_data() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  new.data := new.extra || jsonb_strip_nulls(jsonb_build_object(
    'id', new.id, 'trip', new.trip_id, 'title', new.title, 'type', new.type,
    'status', new.status, 'priority', new.priority, 'tags', new.tags, 'price', new.price,
    'region', new.region, 'country', new.country, 'notes', new.notes, 'source', new.source,
    'startTime', to_char(new.start_time, 'HH24:MI'), 'duration', new.duration,
    'day', new.day, 'order', new.sort_order,
    'loc', case when new.lat is not null and new.lng is not null
                then jsonb_build_object('lat', new.lat, 'lng', new.lng) end));
  return new;
end $$;

revoke all on function private.games_to_data()      from public, anon, authenticated;
revoke all on function private.books_to_data()      from public, anon, authenticated;
revoke all on function private.movies_to_data()     from public, anon, authenticated;
revoke all on function private.expenses_to_data()   from public, anon, authenticated;
revoke all on function private.wines_to_data()      from public, anon, authenticated;
revoke all on function private.trips_to_data()      from public, anon, authenticated;
revoke all on function private.trip_cards_to_data() from public, anon, authenticated;

create trigger games_to_data      before insert or update on public.games      for each row execute function private.games_to_data();
create trigger books_to_data      before insert or update on public.books      for each row execute function private.books_to_data();
create trigger movies_to_data     before insert or update on public.movies     for each row execute function private.movies_to_data();
create trigger expenses_to_data   before insert or update on public.expenses   for each row execute function private.expenses_to_data();
create trigger wines_to_data      before insert or update on public.wines      for each row execute function private.wines_to_data();
create trigger trips_to_data      before insert or update on public.trips      for each row execute function private.trips_to_data();
create trigger trip_cards_to_data before insert or update on public.trip_cards for each row execute function private.trip_cards_to_data();

-- ---------------------------------------------------------------------------
-- 3. Wines: a new wine goes into the writer's cellar (the sync trigger did
--    this, but it no longer runs for writes without `data`). Kept after step 4.
-- ---------------------------------------------------------------------------
create or replace function private.wines_default_cellar() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  select cellar_id into new.cellar_id from public.cellar_members
  where user_id = coalesce((select auth.uid()), new.added_by)
    and role in ('owner', 'editor')
  order by created_at, cellar_id
  limit 1;
  return new;
end $$;
revoke all on function private.wines_default_cellar() from public, anon, authenticated;

create trigger wines_default_cellar
  before insert on public.wines
  for each row when (new.cellar_id is null)
  execute function private.wines_default_cellar();

-- ---------------------------------------------------------------------------
-- 4. Wines access by cellar: members read, owners and editors write.
-- ---------------------------------------------------------------------------
create or replace function public.can_edit_cellar(p_cellar uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.cellar_members
    where cellar_id = p_cellar and user_id = (select auth.uid()) and role in ('owner', 'editor')
  )
$$;
revoke all on function public.can_edit_cellar(uuid) from public, anon;
grant execute on function public.can_edit_cellar(uuid) to authenticated;

drop policy "wines_member_all" on public.wines;
create policy "wines_select_member" on public.wines
  for select to authenticated using (public.is_cellar_member(cellar_id));
create policy "wines_insert_editor" on public.wines
  for insert to authenticated with check (public.can_edit_cellar(cellar_id));
create policy "wines_update_editor" on public.wines
  for update to authenticated using (public.can_edit_cellar(cellar_id)) with check (public.can_edit_cellar(cellar_id));
create policy "wines_delete_editor" on public.wines
  for delete to authenticated using (public.can_edit_cellar(cellar_id));
