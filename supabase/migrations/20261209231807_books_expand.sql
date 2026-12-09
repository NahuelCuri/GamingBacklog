-- Schema redesign, step 2 (expand) for books. See docs/SCHEMA_REDESIGN_PLAN.md.
-- Same pattern as games: typed columns, a temporary sync trigger from `data`,
-- backfill, then constraints. Helpers live in the `private` schema (games_expand).

-- Free-text language to ISO 639-1. Two-letter codes pass through.
create or replace function private.language_code(v text) returns text
language sql immutable
as $$
  select case
    when v is null then null
    when lower(btrim(v)) ~ '^[a-z]{2}$' then lower(btrim(v))
    else case lower(btrim(v))
      when 'english'    then 'en'  when 'inglés'    then 'en'  when 'ingles'   then 'en'
      when 'spanish'    then 'es'  when 'español'   then 'es'  when 'espanol'  then 'es'
      when 'epañol'     then 'es'  when 'castellano' then 'es'
      when 'portuguese' then 'pt'  when 'portugués' then 'pt'  when 'português' then 'pt'
      when 'french'     then 'fr'  when 'francés'   then 'fr'  when 'français' then 'fr'
      when 'german'     then 'de'  when 'alemán'    then 'de'  when 'deutsch'  then 'de'
      when 'italian'    then 'it'  when 'italiano'  then 'it'
      when 'japanese'   then 'ja'  when 'japonés'   then 'ja'
      when 'russian'    then 'ru'  when 'ruso'      then 'ru'
    end
  end
$$;
revoke all on function private.language_code(text) from public, anon, authenticated;

alter table public.books
  add column title       text,
  add column author      text,
  add column series      text,
  add column volume      numeric(5,1),
  add column pages       integer,
  add column pub_year    smallint,
  add column status      text,
  add column score       numeric(3,1),
  add column language    char(2),
  add column started     date,
  add column finished    date,
  add column isbn        text,
  add column genres      text[] not null default '{}',
  add column date_added  date,
  add column synopsis    text,
  add column review      text,
  add column visibility  text not null default 'private',
  add column extra       jsonb not null default '{}',
  add column created_at  timestamptz not null default now();

-- Temporary (removed in step 4): fills the columns from `data` on every write.
create or replace function private.books_sync_from_data() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      jsonb := coalesce(new.data, '{}');
  v_num  numeric;
  v_text text;
  v_note text;
begin
  new.title := private.blank_null(d->>'title');
  if new.title is null or length(new.title) > 300 then
    perform private.reject('books', new.user_id, new.id, 'title', d->>'title', 'missing or longer than 300');
    new.title := left(new.title, 300);
  end if;

  new.status := private.blank_null(d->>'status');
  if new.status is null or new.status not in ('reading', 'finished', 'backlog', 'paused', 'dropped') then
    perform private.reject('books', new.user_id, new.id, 'status', d->>'status', 'unknown status, set to backlog');
    new.status := 'backlog';
  end if;

  new.author := private.blank_null(d->>'author');
  new.series := private.blank_null(d->>'series');

  v_num := private.try_numeric(d->'volume');
  if v_num is not null and v_num not between 0 and 9999 then
    perform private.reject('books', new.user_id, new.id, 'volume', d->>'volume', 'out of range');
    v_num := null;
  end if;
  new.volume := v_num;

  v_num := private.try_numeric(d->'pages');
  if v_num is not null and (v_num <> trunc(v_num) or v_num not between 1 and 100000) then
    perform private.reject('books', new.user_id, new.id, 'pages', d->>'pages', 'not a page count');
    v_num := null;
  end if;
  new.pages := v_num;

  v_num := private.try_numeric(d->'pubYear');
  if v_num is not null and (v_num <> trunc(v_num) or v_num not between -3000 and 2200) then
    perform private.reject('books', new.user_id, new.id, 'pubYear', d->>'pubYear', 'not a year');
    v_num := null;
  end if;
  new.pub_year := v_num;

  v_num := private.try_numeric(d->'score');
  if v_num is not null and v_num not between 0 and 10 then
    perform private.reject('books', new.user_id, new.id, 'score', d->>'score', 'outside 0-10');
    v_num := null;
  end if;
  new.score := v_num;

  v_text := private.blank_null(d->>'language');
  new.language := private.language_code(v_text);
  if v_text is not null and new.language is null then
    perform private.reject('books', new.user_id, new.id, 'language', v_text, 'unknown language, kept in extra');
  end if;

  v_text := private.blank_null(d->>'started');
  new.started := private.try_date(v_text);
  if v_text is not null and new.started is null then
    perform private.reject('books', new.user_id, new.id, 'started', v_text, 'not a valid YYYY-MM-DD date');
  end if;

  v_text := private.blank_null(d->>'finished');
  new.finished := private.try_date(v_text);
  if v_text is not null and new.finished is null then
    perform private.reject('books', new.user_id, new.id, 'finished', v_text, 'not a valid YYYY-MM-DD date');
  end if;

  v_text := private.blank_null(d->>'dateAdded');
  new.date_added := private.try_date(v_text);
  if v_text is not null and new.date_added is null then
    perform private.reject('books', new.user_id, new.id, 'dateAdded', v_text, 'not a valid YYYY-MM-DD date');
  end if;

  -- ISBN without hyphens or spaces: 10 (last may be X) or 13 digits.
  v_text := upper(regexp_replace(coalesce(d->>'isbn', ''), '[\s-]', '', 'g'));
  if v_text = '' then
    new.isbn := null;
  elsif v_text ~ '^(\d{9}[\dX]|\d{13})$' then
    new.isbn := v_text;
  else
    perform private.reject('books', new.user_id, new.id, 'isbn', d->>'isbn', 'not an ISBN-10 or ISBN-13, kept in extra');
    new.isbn := null;
  end if;

  new.genres := private.text_array(d->'genres');
  new.synopsis := private.blank_null(d->>'synopsis');

  -- The old `notes` field joins the review.
  new.review := private.blank_null(d->>'review');
  v_note := private.blank_null(d->>'notes');
  if v_note is not null and v_note is distinct from new.review then
    new.review := concat_ws(E'\n\n', new.review, v_note);
  end if;

  -- Dropped on purpose: `tags` (hidden legacy list) and `rereads` (always null).
  new.extra := d - array['id', 'title', 'author', 'series', 'volume', 'pages', 'pubYear', 'status', 'score',
                         'language', 'started', 'finished', 'isbn', 'genres', 'dateAdded', 'synopsis',
                         'review', 'notes', 'tags', 'rereads'];
  if private.blank_null(d->>'language') is not null and new.language is null then
    new.extra := new.extra || jsonb_build_object('language', d->>'language');
  end if;
  if new.isbn is null and private.blank_null(d->>'isbn') is not null then
    new.extra := new.extra || jsonb_build_object('isbn', d->>'isbn');
  end if;

  return new;
end
$$;
revoke all on function private.books_sync_from_data() from public, anon, authenticated;

create trigger books_sync_from_data
  before insert or update of data on public.books
  for each row execute function private.books_sync_from_data();

-- Backfill. created_at: the date it was added, else the last change.
update public.books set data = data;
update public.books set created_at = coalesce(date_added::timestamptz, updated_at, created_at);

create trigger books_set_updated_at
  before update on public.books
  for each row execute function public.set_updated_at();

alter table public.books
  add constraint books_title_len     check (length(title) between 1 and 300) not valid,
  add constraint books_status_check  check (status in ('reading', 'finished', 'backlog', 'paused', 'dropped')) not valid,
  add constraint books_score_range   check (score between 0 and 10) not valid,
  add constraint books_volume_range  check (volume >= 0) not valid,
  add constraint books_pages_range   check (pages > 0) not valid,
  add constraint books_pub_year      check (pub_year between -3000 and 2200) not valid,
  add constraint books_language_iso  check (language ~ '^[a-z]{2}$') not valid,
  add constraint books_isbn_format   check (isbn ~ '^(\d{9}[\dX]|\d{13})$') not valid,
  add constraint books_visibility    check (visibility in ('private', 'friends', 'public')) not valid,
  add constraint books_extra_object  check (jsonb_typeof(extra) = 'object') not valid;

alter table public.books validate constraint books_title_len;
alter table public.books validate constraint books_status_check;
alter table public.books validate constraint books_score_range;
alter table public.books validate constraint books_volume_range;
alter table public.books validate constraint books_pages_range;
alter table public.books validate constraint books_pub_year;
alter table public.books validate constraint books_language_iso;
alter table public.books validate constraint books_isbn_format;
alter table public.books validate constraint books_visibility;
alter table public.books validate constraint books_extra_object;

create index books_user_status  on public.books (user_id, status);
create index books_user_updated on public.books (user_id, updated_at desc);
create index books_shared       on public.books (user_id) where visibility <> 'private';
create index books_genres       on public.books using gin (genres);
