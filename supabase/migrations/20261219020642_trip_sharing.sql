-- Sharing S7a (docs/SHARING_PLAN.md): trips shown to friends or the public.
--
-- Per trip, the owner picks which trip and card fields each audience sees
-- (trip_share_rules), how precise the dates are and which card types stay
-- hidden (trip_share_settings). Co-editors (trip_shares) keep their access
-- through the base tables and can't change any of this.
--
-- As in S2, the views are owned by postgres and bypass RLS on the base
-- tables: their WHERE clause and per-field CASEs are the access control, so
-- they are security_barrier, not auto-updatable, and SELECT-only.

begin;

-- 1. Shareable fields --------------------------------------------------------
-- Never listed: trips.budget, currency, companions, extra; cards.price,
-- added_by, extra. Dates are decided by trip_share_settings.date_mode.
-- `lat` stands for the location (lat and lng).
-- Locked rows get both defaults, as the S1 seed does.

insert into public.shareable_fields (scope, field, locked, default_friends, default_public)
select scope, field, kind = 'locked', kind <> 'none', kind in ('locked', 'both')
from (values
  ('trips', 'name', 'locked'),
  ('trips', 'subtitle', 'both'), ('trips', 'cover', 'both'),

  ('trip_cards', 'title', 'locked'), ('trip_cards', 'type', 'locked'),
  ('trip_cards', 'sort_order', 'locked'),
  ('trip_cards', 'status', 'friends'), ('trip_cards', 'priority', 'friends'),
  ('trip_cards', 'tags', 'both'), ('trip_cards', 'region', 'both'),
  ('trip_cards', 'country', 'both'), ('trip_cards', 'lat', 'friends'),
  ('trip_cards', 'notes', 'none'), ('trip_cards', 'source', 'friends'),
  ('trip_cards', 'start_time', 'friends'), ('trip_cards', 'duration', 'both'),
  ('trip_cards', 'day', 'both')
) as v (scope, field, kind);

do $$
declare bad text;
begin
  select string_agg(s.scope || '.' || s.field, ', ') into bad
  from public.shareable_fields s
  where s.scope in ('trips', 'trip_cards')
    and not exists (
      select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = s.scope and c.column_name = s.field);
  if bad is not null then
    raise exception 'shareable_fields lists missing columns: %', bad;
  end if;
end $$;

-- 2. Per-trip rules and settings ---------------------------------------------

-- One row = one field visible to that audience, for that trip.
create table public.trip_share_rules (
  trip_id  text not null references public.trips on delete cascade,
  audience text not null check (audience in ('friends', 'public')),
  scope    text not null check (scope in ('trips', 'trip_cards')),
  field    text not null,
  primary key (trip_id, audience, scope, field),
  foreign key (scope, field) references public.shareable_fields (scope, field)
);

-- A trip with no row for an audience gets the defaults: dates hidden, lodging hidden.
create table public.trip_share_settings (
  trip_id           text not null references public.trips on delete cascade,
  audience          text not null check (audience in ('friends', 'public')),
  date_mode         text not null default 'hidden'
                    check (date_mode in ('exact', 'month', 'duration', 'hidden')),
  hidden_card_types text[] not null default '{lodging}',
  primary key (trip_id, audience)
);

alter table public.trip_share_rules    enable row level security;
alter table public.trip_share_settings enable row level security;

create policy owner on public.trip_share_rules
  for all to authenticated
  using (public.is_trip_owner(trip_id))
  with check (public.is_trip_owner(trip_id));

create policy owner on public.trip_share_settings
  for all to authenticated
  using (public.is_trip_owner(trip_id))
  with check (public.is_trip_owner(trip_id));

-- Reset Supabase's default privileges (which include TRUNCATE) to what RLS covers.
revoke all on public.trip_share_rules    from public, anon, authenticated;
revoke all on public.trip_share_settings from public, anon, authenticated;
grant select, insert, update, delete on public.trip_share_rules    to authenticated;
grant select, insert, update, delete on public.trip_share_settings to authenticated;

-- 3. Replace one trip's rules for an audience and scope ----------------------

create function public.set_trip_share_rules(p_trip text, p_audience text, p_scope text, p_fields text[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_trip_owner(p_trip) then
    raise exception 'only the trip owner can share it' using errcode = '42501';
  end if;
  delete from public.trip_share_rules
  where trip_id = p_trip and audience = p_audience and scope = p_scope;

  -- Locked fields are always shown and never get rows. Unknown fields fall
  -- through to the insert, where the foreign key rejects them.
  insert into public.trip_share_rules (trip_id, audience, scope, field)
  select distinct p_trip, p_audience, p_scope, f
  from unnest(p_fields) as f
  where not exists (
    select 1 from public.shareable_fields s
    where s.scope = p_scope and s.field = f and s.locked);
end $$;

revoke all on function public.set_trip_share_rules(text, text, text, text[]) from public, anon;
grant execute on function public.set_trip_share_rules(text, text, text, text[]) to authenticated;

-- 4. Only the owner changes a trip's visibility ------------------------------

create or replace function public.trips_keep_owner()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.owner_id := old.owner_id;
  -- Sharing is the owner's call: an editor's save keeps the trip's visibility.
  if (select auth.uid()) is not null and (select auth.uid()) <> old.owner_id then
    new.visibility := old.visibility;
  end if;
  return new;
end $$;

-- 5. Views -------------------------------------------------------------------

create view public.trips_shared with (security_barrier = true) as
select t.id, t.owner_id, a.aud as audience,
       coalesce(s.date_mode, 'hidden') as date_mode,
       t.name,
       case when 'subtitle' = any(r.fields) then t.subtitle end as subtitle,
       case when 'cover'    = any(r.fields) then t.cover    end as cover,
       case coalesce(s.date_mode, 'hidden')
         when 'exact' then t.start_date
         when 'month' then date_trunc('month', t.start_date)::date
       end as start_date,
       case coalesce(s.date_mode, 'hidden')
         when 'exact' then t.end_date
         when 'month' then date_trunc('month', t.end_date)::date
       end as end_date,
       case when coalesce(s.date_mode, 'hidden') <> 'hidden'
         then coalesce(t.day_count, (t.end_date - t.start_date + 1)::smallint)
       end as day_count
from public.trips t
cross join lateral (select public.viewer_audience(t.owner_id, t.visibility) as aud) a
left join public.trip_share_settings s on s.trip_id = t.id and s.audience = a.aud
cross join lateral (
  select coalesce(array_agg(x.field), '{}') as fields
  from public.trip_share_rules x
  where x.trip_id = t.id and x.scope = 'trips' and x.audience = a.aud
) r
where a.aud is not null;

create view public.trip_cards_shared with (security_barrier = true) as
select c.id, c.trip_id, a.aud as audience,
       c.title, c.type, c.sort_order,
       case when 'status'     = any(r.fields) then c.status     end as status,
       case when 'priority'   = any(r.fields) then c.priority   end as priority,
       case when 'tags'       = any(r.fields) then c.tags       end as tags,
       case when 'region'     = any(r.fields) then c.region     end as region,
       case when 'country'    = any(r.fields) then c.country    end as country,
       case when 'lat'        = any(r.fields) then c.lat        end as lat,
       case when 'lat'        = any(r.fields) then c.lng        end as lng,
       case when 'notes'      = any(r.fields) then c.notes      end as notes,
       case when 'source'     = any(r.fields) then c.source     end as source,
       case when 'start_time' = any(r.fields) then c.start_time end as start_time,
       case when 'duration'   = any(r.fields) then c.duration   end as duration,
       case when 'day'        = any(r.fields) then c.day        end as day
from public.trip_cards c
join public.trips t on t.id = c.trip_id
cross join lateral (select public.viewer_audience(t.owner_id, t.visibility) as aud) a
left join public.trip_share_settings s on s.trip_id = c.trip_id and s.audience = a.aud
cross join lateral (
  select coalesce(array_agg(x.field), '{}') as fields
  from public.trip_share_rules x
  where x.trip_id = c.trip_id and x.scope = 'trip_cards' and x.audience = a.aud
) r
where a.aud is not null
  and (c.type is null or not c.type = any(coalesce(s.hidden_card_types, '{lodging}')));

revoke all on public.trips_shared      from public, anon, authenticated;
revoke all on public.trip_cards_shared from public, anon, authenticated;
grant select on public.trips_shared      to anon, authenticated;
grant select on public.trip_cards_shared to anon, authenticated;

commit;
