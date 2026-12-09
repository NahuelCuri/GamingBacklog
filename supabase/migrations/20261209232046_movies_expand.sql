-- Schema redesign, step 2 (expand) for movies. See docs/SCHEMA_REDESIGN_PLAN.md.
-- Same pattern as games and books. Movies had no updated_at column; it gets one.

-- A number from JSON within [p_min, p_max] (whole when p_whole), else null and a reject.
create or replace function private.num_in(
  p_table text, p_user uuid, p_row text, p_field text, v jsonb,
  p_min numeric, p_max numeric, p_whole boolean default false
) returns numeric
language plpgsql
set search_path = ''
as $$
declare
  n numeric := private.try_numeric(v);
begin
  if n is null then
    if private.blank_null(v #>> '{}') is not null and jsonb_typeof(v) <> 'null' then
      perform private.reject(p_table, p_user, p_row, p_field, v #>> '{}', 'not a number');
    end if;
    return null;
  end if;
  if n not between p_min and p_max or (p_whole and n <> trunc(n)) then
    perform private.reject(p_table, p_user, p_row, p_field, v #>> '{}',
      format('outside %s-%s%s', p_min, p_max, case when p_whole then ', whole' else '' end));
    return null;
  end if;
  return n;
end
$$;
revoke all on function private.num_in(text, uuid, text, text, jsonb, numeric, numeric, boolean) from public, anon, authenticated;

alter table public.movies
  add column title       text,
  add column type        text,
  add column status      text,
  add column director    text,
  add column creator     text,
  add column studio      text,
  add column "cast"      text[] not null default '{}',
  add column genres      text[] not null default '{}',
  add column year        smallint,
  add column runtime     smallint,              -- minutes
  add column seasons     smallint,
  add column episodes    smallint,
  add column ep_length   smallint,              -- minutes
  add column imdb        numeric(3,1),
  add column rt          smallint,              -- Rotten Tomatoes %
  add column rating      numeric(3,1),          -- my rating /10
  add column watched_on  text,
  add column date_added  date,
  add column finished    date,
  add column awards      text,
  add column notes       text,
  add column visibility  text not null default 'private',
  add column extra       jsonb not null default '{}',
  add column created_at  timestamptz not null default now(),
  add column updated_at  timestamptz not null default now();

-- Temporary (removed in step 4): fills the columns from `data` on every write.
create or replace function private.movies_sync_from_data() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      jsonb := coalesce(new.data, '{}');
  v_text text;
begin
  new.title := private.blank_null(d->>'title');
  if new.title is null or length(new.title) > 300 then
    perform private.reject('movies', new.user_id, new.id, 'title', d->>'title', 'missing or longer than 300');
    new.title := left(new.title, 300);
  end if;

  new.status := private.blank_null(d->>'status');
  if new.status is null or new.status not in ('watching', 'completed', 'backlog', 'dropped') then
    perform private.reject('movies', new.user_id, new.id, 'status', d->>'status', 'unknown status, set to backlog');
    new.status := 'backlog';
  end if;

  new.type := private.blank_null(d->>'type');
  if new.type is not null and new.type not in ('Movie', 'Series', 'Mini-series', 'Documentary', 'Anime') then
    perform private.reject('movies', new.user_id, new.id, 'type', new.type, 'unknown type, kept in extra');
    new.type := null;
  end if;

  new.watched_on := private.blank_null(d->>'watchedOn');
  if new.watched_on is not null and new.watched_on not in ('Home', 'Cinema') then
    perform private.reject('movies', new.user_id, new.id, 'watchedOn', new.watched_on, 'unknown place, kept in extra');
    new.watched_on := null;
  end if;

  new.director := private.blank_null(d->>'director');
  new.creator  := private.blank_null(d->>'creator');
  new.studio   := private.blank_null(d->>'studio');
  new.awards   := private.blank_null(d->>'awards');
  new.notes    := private.blank_null(d->>'notes');
  new."cast"   := private.text_array(d->'cast');
  new.genres   := private.text_array(d->'genres');

  new.year      := private.num_in('movies', new.user_id, new.id, 'year',     d->'year',     1870, 2200, true);
  new.runtime   := private.num_in('movies', new.user_id, new.id, 'runtime',  d->'runtime',  1, 32000, true);
  new.seasons   := private.num_in('movies', new.user_id, new.id, 'seasons',  d->'seasons',  0, 1000, true);
  new.episodes  := private.num_in('movies', new.user_id, new.id, 'episodes', d->'episodes', 0, 32000, true);
  new.ep_length := private.num_in('movies', new.user_id, new.id, 'epLength', d->'epLength', 0, 32000, true);
  new.imdb      := private.num_in('movies', new.user_id, new.id, 'imdb',     d->'imdb',     0, 10);
  new.rt        := private.num_in('movies', new.user_id, new.id, 'rt',       d->'rt',       0, 100, true);
  new.rating    := private.num_in('movies', new.user_id, new.id, 'rating',   d->'rating',   0, 10);

  v_text := private.blank_null(d->>'dateAdded');
  new.date_added := private.try_date(v_text);
  if v_text is not null and new.date_added is null then
    perform private.reject('movies', new.user_id, new.id, 'dateAdded', v_text, 'not a valid YYYY-MM-DD date');
  end if;

  v_text := private.blank_null(d->>'finished');
  new.finished := private.try_date(v_text);
  if v_text is not null and new.finished is null then
    perform private.reject('movies', new.user_id, new.id, 'finished', v_text, 'not a valid YYYY-MM-DD date');
  end if;

  new.extra := d - array['id', 'title', 'type', 'status', 'director', 'creator', 'studio', 'cast', 'genres',
                         'year', 'runtime', 'seasons', 'episodes', 'epLength', 'imdb', 'rt', 'rating',
                         'watchedOn', 'dateAdded', 'finished', 'awards', 'notes'];
  if new.type is null and private.blank_null(d->>'type') is not null then
    new.extra := new.extra || jsonb_build_object('type', d->>'type');
  end if;
  if new.watched_on is null and private.blank_null(d->>'watchedOn') is not null then
    new.extra := new.extra || jsonb_build_object('watchedOn', d->>'watchedOn');
  end if;

  return new;
end
$$;
revoke all on function private.movies_sync_from_data() from public, anon, authenticated;

create trigger movies_sync_from_data
  before insert or update of data on public.movies
  for each row execute function private.movies_sync_from_data();

-- Backfill. No history of changes here, so created_at is the date added.
update public.movies set data = data;
update public.movies set created_at = coalesce(date_added::timestamptz, created_at),
                         updated_at = coalesce(date_added::timestamptz, updated_at);

create trigger movies_set_updated_at
  before update on public.movies
  for each row execute function public.set_updated_at();

alter table public.movies
  add constraint movies_title_len     check (length(title) between 1 and 300) not valid,
  add constraint movies_status_check  check (status in ('watching', 'completed', 'backlog', 'dropped')) not valid,
  add constraint movies_type_check    check (type in ('Movie', 'Series', 'Mini-series', 'Documentary', 'Anime')) not valid,
  add constraint movies_watched_on    check (watched_on in ('Home', 'Cinema')) not valid,
  add constraint movies_year_range    check (year between 1870 and 2200) not valid,
  add constraint movies_counts        check (runtime > 0 and seasons >= 0 and episodes >= 0 and ep_length >= 0) not valid,
  add constraint movies_imdb_range    check (imdb between 0 and 10) not valid,
  add constraint movies_rt_range      check (rt between 0 and 100) not valid,
  add constraint movies_rating_range  check (rating between 0 and 10) not valid,
  add constraint movies_visibility    check (visibility in ('private', 'friends', 'public')) not valid,
  add constraint movies_extra_object  check (jsonb_typeof(extra) = 'object') not valid;

alter table public.movies validate constraint movies_title_len;
alter table public.movies validate constraint movies_status_check;
alter table public.movies validate constraint movies_type_check;
alter table public.movies validate constraint movies_watched_on;
alter table public.movies validate constraint movies_year_range;
alter table public.movies validate constraint movies_counts;
alter table public.movies validate constraint movies_imdb_range;
alter table public.movies validate constraint movies_rt_range;
alter table public.movies validate constraint movies_rating_range;
alter table public.movies validate constraint movies_visibility;
alter table public.movies validate constraint movies_extra_object;

create index movies_user_status  on public.movies (user_id, status);
create index movies_user_updated on public.movies (user_id, updated_at desc);
create index movies_shared       on public.movies (user_id) where visibility <> 'private';
create index movies_genres       on public.movies using gin (genres);
