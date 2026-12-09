-- Schema redesign, step 2 (expand) for games. See docs/SCHEMA_REDESIGN_PLAN.md.
--
-- Adds typed columns next to the `data` blob and fills them from it. A temporary
-- trigger keeps them in sync on every write, so the app and the MCP keep writing
-- `data` unchanged until step 3. Nothing is dropped here; that is step 4.

-- ---------------------------------------------------------------------------
-- Shared helpers (reused by the other collections' expand migrations).
-- `private` is not exposed through the API.
-- ---------------------------------------------------------------------------
create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

-- Rows or values that could not be converted. Kept for review, never blocks a write.
create table if not exists public.migration_rejects (
  id          bigint generated always as identity primary key,
  table_name  text not null,
  user_id     uuid,
  row_id      text,
  field       text not null,
  value       text,
  reason      text not null,
  created_at  timestamptz not null default now(),
  unique nulls not distinct (table_name, user_id, row_id, field, value)
);
alter table public.migration_rejects enable row level security;
-- No policies: only the service role and the SQL editor can read it.

create or replace function private.reject(
  p_table text, p_user uuid, p_row text, p_field text, p_value text, p_reason text
) returns void
language sql
security definer
set search_path = ''
as $$
  insert into public.migration_rejects (table_name, user_id, row_id, field, value, reason)
  values (p_table, p_user, p_row, p_field, left(p_value, 500), p_reason)
  on conflict do nothing;
$$;

-- '' and whitespace become null.
create or replace function private.blank_null(v text) returns text
language sql immutable
as $$ select nullif(btrim(v), '') $$;

-- Numbers come as JSON numbers or numeric strings; anything else is null.
create or replace function private.try_numeric(v jsonb) returns numeric
language sql immutable
as $$
  select case
    when jsonb_typeof(v) = 'number' then (v #>> '{}')::numeric
    when jsonb_typeof(v) = 'string' and btrim(v #>> '{}') ~ '^-?\d+(\.\d+)?$' then btrim(v #>> '{}')::numeric
  end
$$;

-- JSON true/false (or "true"/"false"); anything else is null.
create or replace function private.try_bool(v jsonb) returns boolean
language sql immutable
as $$
  select case
    when jsonb_typeof(v) = 'boolean' then (v #>> '{}')::boolean
    when jsonb_typeof(v) = 'string' and lower(btrim(v #>> '{}')) in ('true', 'false') then lower(btrim(v #>> '{}'))::boolean
  end
$$;

-- 'YYYY-MM-DD' that is a real date; anything else is null.
create or replace function private.try_date(v text) returns date
language plpgsql immutable
as $$
begin
  if v ~ '^\d{4}-\d{2}-\d{2}$' then
    return v::date;
  end if;
  return null;
exception when others then
  return null;
end
$$;

-- A JSON array of strings as text[], trimmed, without blanks or duplicates.
-- Keeps the original order (cast billing, tags as entered); a duplicate keeps its first place.
create or replace function private.text_array(v jsonb) returns text[]
language sql immutable
as $$
  select coalesce(array_agg(t order by first_pos), '{}')
  from (
    select btrim(e) as t, min(pos) as first_pos
    from jsonb_array_elements_text(case when jsonb_typeof(v) = 'array' then v else '[]'::jsonb end)
         with ordinality as a(e, pos)
    where btrim(e) <> ''
    group by btrim(e)
  ) x
$$;

revoke all on all functions in schema private from public, anon, authenticated;

-- Shared by every table from now on.
create or replace function public.set_updated_at() returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end
$$;

-- ---------------------------------------------------------------------------
-- Platforms: where a game is played. Shared, read-only to users.
-- ---------------------------------------------------------------------------
create table public.platforms (
  id          smallint generated always as identity primary key,
  name        text not null unique,
  family      text not null check (family in ('pc', 'xbox', 'playstation', 'nintendo', 'mobile')),
  sort_order  smallint not null default 0
);
alter table public.platforms enable row level security;
create policy "platforms_read_all" on public.platforms for select to anon, authenticated using (true);

insert into public.platforms (name, family, sort_order) values
  ('Steam',            'pc',          10),
  ('Epic Games',       'pc',          20),
  ('GOG',              'pc',          30),
  ('Xbox app (PC)',    'pc',          40),
  ('EA app',           'pc',          50),
  ('Ubisoft Connect',  'pc',          60),
  ('Battle.net',       'pc',          70),
  ('itch.io',          'pc',          80),
  ('Other PC',         'pc',          90),
  ('Xbox Series X|S',  'xbox',        110),
  ('Xbox One',         'xbox',        120),
  ('PlayStation 5',    'playstation', 210),
  ('PlayStation 4',    'playstation', 220),
  ('Nintendo Switch 2','nintendo',    310),
  ('Nintendo Switch',  'nintendo',    320),
  ('iOS',              'mobile',      410),
  ('Android',          'mobile',      420);

-- Today's free-text values (and the current form's options) to a platform.
-- Plain "Xbox" is the Xbox app on PC: every game in the data was played on PC.
create or replace function private.platform_id(p_name text) returns smallint
language sql stable
set search_path = ''
as $$
  select id from public.platforms
  where lower(name) = lower(case lower(btrim(p_name))
    when 'epic'        then 'Epic Games'
    when 'ea'          then 'EA app'
    when 'origin'      then 'EA app'
    when 'xbox'        then 'Xbox app (PC)'
    when 'gamepass'    then 'Xbox app (PC)'
    when 'game pass'   then 'Xbox app (PC)'
    when 'playstation' then 'PlayStation 5'
    when 'ps5'         then 'PlayStation 5'
    when 'ps4'         then 'PlayStation 4'
    when 'switch'      then 'Nintendo Switch'
    else btrim(p_name)
  end)
$$;
revoke all on function private.platform_id(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Games: typed columns, nullable for now (NOT NULL lands in step 4).
-- ---------------------------------------------------------------------------
alter table public.games
  add column title          text,
  add column status         text,
  add column score          numeric(3,1),
  add column hours          numeric(7,1),
  add column hltb           numeric(6,1),
  add column platform_id    smallint references public.platforms(id),
  add column source         text,
  add column owned          boolean not null default false,
  add column price          numeric(12,2),            -- USD
  add column purchase_date  date,
  add column release_date   date,
  add column year_completed smallint,
  add column review         text,
  add column tags           text[] not null default '{}',
  add column igdb_id        bigint,                   -- SOCIAL_IGDB_PLAN
  add column cover_id       text,                     -- IGDB image_id
  add column visibility     text not null default 'private',
  add column extra          jsonb not null default '{}',
  add column created_at     timestamptz not null default now();

-- Temporary (removed in step 4): fills the columns from `data` on every write.
create or replace function private.games_sync_from_data() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d        jsonb := coalesce(new.data, '{}');
  v_plat   text  := private.blank_null(d->>'platform');
  v_source text  := private.blank_null(d->>'source');
  v_num    numeric;
  v_text   text;
begin
  -- Title and status.
  new.title := private.blank_null(d->>'title');
  if new.title is null or length(new.title) > 300 then
    perform private.reject('games', new.user_id, new.id, 'title', d->>'title', 'missing or longer than 300');
    new.title := left(new.title, 300);
  end if;

  new.status := private.blank_null(d->>'status');
  if new.status is null or new.status not in ('playing', 'played', 'backlog') then
    perform private.reject('games', new.user_id, new.id, 'status', d->>'status', 'unknown status, set to backlog');
    new.status := 'backlog';
  end if;

  -- Numbers, null when out of range.
  v_num := private.try_numeric(d->'score');
  if v_num is not null and v_num not between 0 and 10 then
    perform private.reject('games', new.user_id, new.id, 'score', d->>'score', 'outside 0-10');
    v_num := null;
  end if;
  new.score := v_num;

  v_num := private.try_numeric(d->'hours');
  if v_num is not null and v_num not between 0 and 999999 then
    perform private.reject('games', new.user_id, new.id, 'hours', d->>'hours', 'out of range');
    v_num := null;
  end if;
  new.hours := v_num;

  v_num := private.try_numeric(d->'hltb');
  if v_num is not null and v_num not between 0 and 99999 then
    perform private.reject('games', new.user_id, new.id, 'hltb', d->>'hltb', 'out of range');
    v_num := null;
  end if;
  new.hltb := v_num;

  v_num := private.try_numeric(d->'price');
  if v_num is not null and v_num < 0 then
    perform private.reject('games', new.user_id, new.id, 'price', d->>'price', 'negative');
    v_num := null;
  end if;
  new.price := v_num;

  new.owned := coalesce(private.try_bool(d->'owned'), false);

  -- How it was got. Older rows stored Pirated / GamePass as platforms or flags.
  if v_plat = 'Pirated' then
    v_source := coalesce(v_source, 'Pirated');
    v_plat := null;
  elsif v_plat = 'GamePass' then
    v_source := coalesce(v_source, 'Game Pass');
  end if;
  if v_source is null and coalesce(private.try_bool(d->'pirated'), false) then v_source := 'Pirated'; end if;
  if v_source is null and coalesce(private.try_bool(d->'gamepass'), false) then v_source := 'Game Pass'; end if;
  if v_source is null and (new.owned or coalesce(new.price, 0) > 0) then v_source := 'Bought'; end if;
  if v_source is not null and v_source not in ('Bought', 'Game Pass', 'Pirated', 'Gift', 'Free') then
    perform private.reject('games', new.user_id, new.id, 'source', v_source, 'unknown source');
    v_source := null;
  end if;
  new.source := v_source;

  -- Where it is played. Game Pass with no platform is the Xbox app on PC.
  if v_plat is null and v_source = 'Game Pass' then v_plat := 'Xbox app (PC)'; end if;
  new.platform_id := case when v_plat is not null then private.platform_id(v_plat) end;
  if v_plat is not null and new.platform_id is null then
    perform private.reject('games', new.user_id, new.id, 'platform', v_plat, 'unknown platform, kept in extra');
  end if;

  -- Dates.
  v_text := private.blank_null(d->>'releaseDate');
  new.release_date := private.try_date(v_text);
  if v_text is not null and new.release_date is null then
    perform private.reject('games', new.user_id, new.id, 'releaseDate', v_text, 'not a valid YYYY-MM-DD date');
  end if;

  v_text := private.blank_null(d->>'purchaseDate');
  new.purchase_date := private.try_date(v_text);
  if v_text is not null and new.purchase_date is null then
    perform private.reject('games', new.user_id, new.id, 'purchaseDate', v_text, 'not a valid YYYY-MM-DD date');
  end if;

  v_num := private.try_numeric(d->'yearCompleted');
  if v_num is not null and (v_num <> trunc(v_num) or v_num not between 1970 and 2200) then
    perform private.reject('games', new.user_id, new.id, 'yearCompleted', d->>'yearCompleted', 'not a year');
    v_num := null;
  end if;
  new.year_completed := v_num;

  new.review := private.blank_null(d->>'review');
  new.tags := private.text_array(d->'tags');

  -- Anything the columns don't cover, so nothing is lost when `data` goes.
  new.extra := d - array['id', 'title', 'status', 'score', 'hours', 'hltb', 'platform', 'source', 'owned',
                         'price', 'purchaseDate', 'releaseDate', 'yearCompleted', 'review', 'tags',
                         'gamepass', 'pirated'];
  if v_plat is not null and new.platform_id is null then
    new.extra := new.extra || jsonb_build_object('platform', v_plat);
  end if;

  return new;
end
$$;
revoke all on function private.games_sync_from_data() from public, anon, authenticated;

create trigger games_sync_from_data
  before insert or update of data on public.games
  for each row execute function private.games_sync_from_data();

-- Backfill. created_at: the best we have is the last change.
update public.games set data = data;
update public.games set created_at = coalesce(updated_at, created_at);

-- From here on the server stamps every change.
create trigger games_set_updated_at
  before update on public.games
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Constraints: added NOT VALID, then validated against the backfilled rows.
-- ---------------------------------------------------------------------------
alter table public.games
  add constraint games_title_len      check (length(title) between 1 and 300) not valid,
  add constraint games_status_check   check (status in ('playing', 'played', 'backlog')) not valid,
  add constraint games_score_range    check (score between 0 and 10) not valid,
  add constraint games_hours_range    check (hours >= 0) not valid,
  add constraint games_hltb_range     check (hltb >= 0) not valid,
  add constraint games_price_range    check (price >= 0) not valid,
  add constraint games_source_check   check (source in ('Bought', 'Game Pass', 'Pirated', 'Gift', 'Free')) not valid,
  add constraint games_year_range     check (year_completed between 1970 and 2200) not valid,
  add constraint games_visibility     check (visibility in ('private', 'friends', 'public')) not valid,
  add constraint games_extra_object   check (jsonb_typeof(extra) = 'object') not valid;

alter table public.games validate constraint games_title_len;
alter table public.games validate constraint games_status_check;
alter table public.games validate constraint games_score_range;
alter table public.games validate constraint games_hours_range;
alter table public.games validate constraint games_hltb_range;
alter table public.games validate constraint games_price_range;
alter table public.games validate constraint games_source_check;
alter table public.games validate constraint games_year_range;
alter table public.games validate constraint games_visibility;
alter table public.games validate constraint games_extra_object;

-- ---------------------------------------------------------------------------
-- Indexes. The primary key (user_id, id) already covers "my games".
-- platform_id gets no index: platforms is a small lookup table that is never deleted from.
-- ---------------------------------------------------------------------------
create index games_user_status  on public.games (user_id, status);
create index games_user_updated on public.games (user_id, updated_at desc);
create index games_shared       on public.games (user_id) where visibility <> 'private';
create index games_tags         on public.games using gin (tags);
