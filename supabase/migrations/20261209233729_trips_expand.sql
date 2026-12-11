-- Schema redesign, step 2 (expand) for trips and trip cards. See docs/SCHEMA_REDESIGN_PLAN.md.
--
-- trip_cards.trip_id stops being a generated column and becomes a real foreign key
-- to trips (on delete cascade). The trips_delete_cards trigger is now redundant and
-- is dropped in step 4. Existing RLS policies (can_read_trip / can_edit_trip) are unchanged.

-- '$' and friends to ISO 4217. Three-letter codes pass through.
create or replace function private.currency_code(v text) returns char(3)
language sql immutable
as $$
  select case
    when v is null or btrim(v) = '' then null
    when upper(btrim(v)) ~ '^[A-Z]{3}$' then upper(btrim(v))
    else case btrim(v)
      when '$' then 'USD'  when 'US$' then 'USD'  when 'U$S' then 'USD'
      when '€' then 'EUR'  when '£' then 'GBP'  when '¥' then 'JPY'  when '円' then 'JPY'
    end
  end
$$;
revoke all on function private.currency_code(text) from public, anon, authenticated;

-- 'HH:MM' (or 'H:MM') as a time; anything else is null.
create or replace function private.try_time(v text) returns time
language plpgsql immutable
as $$
begin
  if v ~ '^\d{1,2}:\d{2}$' then
    return v::time;
  end if;
  return null;
exception when others then
  return null;
end
$$;
revoke all on function private.try_time(text) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Trips
-- ---------------------------------------------------------------------------
alter table public.trips
  add column name        text,
  add column subtitle    text,
  add column start_date  date,
  add column end_date    date,
  add column day_count   smallint,
  add column budget      numeric(12,2),
  add column currency    char(3) not null default 'USD',
  add column cover       text,                    -- CSS gradient for now; an image later
  add column companions  jsonb not null default '[]',  -- display-only list of {initial, color}
  add column visibility  text not null default 'private',
  add column extra       jsonb not null default '{}',
  add column created_at  timestamptz not null default now();

create or replace function private.trips_sync_from_data() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      jsonb := coalesce(new.data, '{}');
  v_text text;
begin
  new.name := private.blank_null(d->>'name');
  if new.name is null or length(new.name) > 200 then
    perform private.reject('trips', new.owner_id, new.id, 'name', d->>'name', 'missing or longer than 200');
    new.name := left(new.name, 200);
  end if;
  new.subtitle := private.blank_null(d->>'subtitle');
  new.cover := private.blank_null(d->>'cover');

  v_text := private.blank_null(d->>'start');
  new.start_date := private.try_date(v_text);
  if v_text is not null and new.start_date is null then
    perform private.reject('trips', new.owner_id, new.id, 'start', v_text, 'not a valid YYYY-MM-DD date');
  end if;
  v_text := private.blank_null(d->>'end');
  new.end_date := private.try_date(v_text);
  if v_text is not null and new.end_date is null then
    perform private.reject('trips', new.owner_id, new.id, 'end', v_text, 'not a valid YYYY-MM-DD date');
  end if;
  if new.end_date < new.start_date then
    perform private.reject('trips', new.owner_id, new.id, 'end', d->>'end', 'before the start, left empty');
    new.end_date := null;
  end if;

  new.day_count := private.num_in('trips', new.owner_id, new.id, 'dayCount', d->'dayCount', 1, 3650, true);
  new.budget    := private.num_in('trips', new.owner_id, new.id, 'budget', d->'budget', 0, 9999999999.99);

  v_text := private.blank_null(d->>'currency');
  new.currency := coalesce(private.currency_code(v_text), 'USD');
  if v_text is not null and private.currency_code(v_text) is null then
    perform private.reject('trips', new.owner_id, new.id, 'currency', v_text, 'unknown currency, set to USD, kept in extra');
  end if;

  new.companions := case when jsonb_typeof(d->'companions') = 'array' then d->'companions' else '[]' end;

  new.extra := d - array['id', 'name', 'subtitle', 'start', 'end', 'dayCount', 'budget', 'currency',
                         'cover', 'companions'];
  if v_text is not null and private.currency_code(v_text) is null then
    new.extra := new.extra || jsonb_build_object('currency', v_text);
  end if;
  return new;
end
$$;
revoke all on function private.trips_sync_from_data() from public, anon, authenticated;

create trigger trips_sync_from_data
  before insert or update of data on public.trips
  for each row execute function private.trips_sync_from_data();

update public.trips set data = data;
update public.trips set created_at = coalesce(updated_at, created_at);

create trigger trips_set_updated_at
  before update on public.trips
  for each row execute function public.set_updated_at();

alter table public.trips
  add constraint trips_name_len       check (length(name) between 1 and 200) not valid,
  add constraint trips_dates_order    check (end_date >= start_date) not valid,
  add constraint trips_day_count      check (day_count between 1 and 3650) not valid,
  add constraint trips_budget_range   check (budget >= 0) not valid,
  add constraint trips_currency_iso   check (currency ~ '^[A-Z]{3}$') not valid,
  add constraint trips_companions_arr check (jsonb_typeof(companions) = 'array') not valid,
  add constraint trips_visibility     check (visibility in ('private', 'friends', 'public')) not valid,
  add constraint trips_extra_object   check (jsonb_typeof(extra) = 'object') not valid;

alter table public.trips validate constraint trips_name_len;
alter table public.trips validate constraint trips_dates_order;
alter table public.trips validate constraint trips_day_count;
alter table public.trips validate constraint trips_budget_range;
alter table public.trips validate constraint trips_currency_iso;
alter table public.trips validate constraint trips_companions_arr;
alter table public.trips validate constraint trips_visibility;
alter table public.trips validate constraint trips_extra_object;

create index trips_shared on public.trips (owner_id) where visibility <> 'private';

-- ---------------------------------------------------------------------------
-- Trip cards
-- ---------------------------------------------------------------------------
-- Keeps today's values; from here on the sync trigger fills it.
alter table public.trip_cards alter column trip_id drop expression;

alter table public.trip_cards
  add column title       text,
  add column type        text,
  add column status      text,
  add column priority    text,
  add column tags        text[] not null default '{}',
  add column price       numeric(12,2),            -- in the trip's currency
  add column region      text,
  add column country     char(2),                  -- ISO 3166-1 alpha-2, lower case
  add column notes       text,
  add column source      text,                     -- usually a URL
  add column start_time  time,
  add column duration    text,
  add column day         smallint,
  add column sort_order  integer,
  add column lat         double precision,
  add column lng         double precision,
  add column extra       jsonb not null default '{}',
  add column created_at  timestamptz not null default now();

create or replace function private.trip_cards_sync_from_data() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      jsonb := coalesce(new.data, '{}');
  v_text text;
  v_lat  numeric;
  v_lng  numeric;
begin
  -- The trip, only if it exists (cards of a missing trip keep their data, unlinked).
  v_text := private.blank_null(d->>'trip');
  if v_text is not null and exists (select 1 from public.trips where id = v_text) then
    new.trip_id := v_text;
  else
    perform private.reject('trip_cards', new.added_by, new.id, 'trip', v_text, 'trip does not exist, left unlinked');
    new.trip_id := null;
  end if;

  new.title := private.blank_null(d->>'title');
  if length(new.title) > 300 then
    perform private.reject('trip_cards', new.added_by, new.id, 'title', d->>'title', 'longer than 300');
    new.title := left(new.title, 300);
  end if;

  new.type := private.blank_null(d->>'type');
  if new.type is null or new.type not in ('place', 'food', 'activity', 'lodging', 'transport', 'watch', 'research', 'todo', 'important') then
    perform private.reject('trip_cards', new.added_by, new.id, 'type', d->>'type', 'unknown type, set to place');
    new.type := 'place';
  end if;

  new.status := private.blank_null(d->>'status');
  if new.status is null or new.status not in ('idea', 'researched', 'confirmed', 'booked') then
    perform private.reject('trip_cards', new.added_by, new.id, 'status', d->>'status', 'unknown status, set to idea');
    new.status := 'idea';
  end if;

  new.priority := private.blank_null(d->>'priority');
  if new.priority is not null and new.priority not in ('must', 'nice', 'backup') then
    perform private.reject('trip_cards', new.added_by, new.id, 'priority', new.priority, 'unknown priority, left empty');
    new.priority := null;
  end if;

  new.tags     := private.text_array(d->'tags');
  new.price    := private.num_in('trip_cards', new.added_by, new.id, 'price', d->'price', 0, 9999999999.99);
  new.region   := private.blank_null(d->>'region');
  new.notes    := private.blank_null(d->>'notes');
  new.source   := private.blank_null(d->>'source');
  new.duration := private.blank_null(d->>'duration');
  new.day      := private.num_in('trip_cards', new.added_by, new.id, 'day', d->'day', 0, 3650, true);
  new.sort_order := private.num_in('trip_cards', new.added_by, new.id, 'order', d->'order', -2147483648, 2147483647, true);

  v_text := lower(private.blank_null(d->>'country'));
  new.country := case when v_text ~ '^[a-z]{2}$' then v_text end;
  if v_text is not null and new.country is null then
    perform private.reject('trip_cards', new.added_by, new.id, 'country', v_text, 'not a two-letter code');
  end if;

  v_text := private.blank_null(d->>'startTime');
  new.start_time := private.try_time(v_text);
  if v_text is not null and new.start_time is null then
    perform private.reject('trip_cards', new.added_by, new.id, 'startTime', v_text, 'not HH:MM, kept in extra');
  end if;

  -- Location: both coordinates in range, or neither.
  v_lat := private.try_numeric(d->'loc'->'lat');
  v_lng := private.try_numeric(d->'loc'->'lng');
  if v_lat between -90 and 90 and v_lng between -180 and 180 then
    new.lat := v_lat;
    new.lng := v_lng;
  else
    new.lat := null;
    new.lng := null;
    if v_lat is not null or v_lng is not null then
      perform private.reject('trip_cards', new.added_by, new.id, 'loc', d->>'loc', 'incomplete or out of range');
    end if;
  end if;

  -- addedBy is a legacy display name ("Me"); added_by holds the real user.
  new.extra := d - array['id', 'trip', 'title', 'type', 'status', 'priority', 'tags', 'price', 'region',
                         'country', 'notes', 'source', 'startTime', 'duration', 'day', 'order', 'loc', 'addedBy'];
  if new.start_time is null and private.blank_null(d->>'startTime') is not null then
    new.extra := new.extra || jsonb_build_object('startTime', d->>'startTime');
  end if;
  if new.trip_id is null and private.blank_null(d->>'trip') is not null then
    new.extra := new.extra || jsonb_build_object('trip', d->>'trip');
  end if;
  return new;
end
$$;
revoke all on function private.trip_cards_sync_from_data() from public, anon, authenticated;

create trigger trip_cards_sync_from_data
  before insert or update of data on public.trip_cards
  for each row execute function private.trip_cards_sync_from_data();

update public.trip_cards set data = data;
update public.trip_cards set created_at = coalesce(updated_at, created_at);

create trigger trip_cards_set_updated_at
  before update on public.trip_cards
  for each row execute function public.set_updated_at();

alter table public.trip_cards
  add constraint trip_cards_trip_fk foreign key (trip_id) references public.trips(id) on delete cascade not valid,
  add constraint trip_cards_title_len   check (length(title) between 1 and 300) not valid,
  add constraint trip_cards_type_check  check (type in ('place', 'food', 'activity', 'lodging', 'transport', 'watch', 'research', 'todo', 'important')) not valid,
  add constraint trip_cards_status      check (status in ('idea', 'researched', 'confirmed', 'booked')) not valid,
  add constraint trip_cards_priority    check (priority in ('must', 'nice', 'backup')) not valid,
  add constraint trip_cards_price_range check (price >= 0) not valid,
  add constraint trip_cards_country_iso check (country ~ '^[a-z]{2}$') not valid,
  add constraint trip_cards_loc_pair    check ((lat is null) = (lng is null)) not valid,
  add constraint trip_cards_loc_range   check (lat between -90 and 90 and lng between -180 and 180) not valid,
  add constraint trip_cards_extra_obj   check (jsonb_typeof(extra) = 'object') not valid;

alter table public.trip_cards validate constraint trip_cards_trip_fk;
alter table public.trip_cards validate constraint trip_cards_title_len;
alter table public.trip_cards validate constraint trip_cards_type_check;
alter table public.trip_cards validate constraint trip_cards_status;
alter table public.trip_cards validate constraint trip_cards_priority;
alter table public.trip_cards validate constraint trip_cards_price_range;
alter table public.trip_cards validate constraint trip_cards_country_iso;
alter table public.trip_cards validate constraint trip_cards_loc_pair;
alter table public.trip_cards validate constraint trip_cards_loc_range;
alter table public.trip_cards validate constraint trip_cards_extra_obj;

-- Board order; it also covers the foreign key, so the old single-column index goes.
create index trip_cards_trip_order on public.trip_cards (trip_id, sort_order);
drop index public.trip_cards_trip_id;
create index trip_cards_added_by on public.trip_cards (added_by);
