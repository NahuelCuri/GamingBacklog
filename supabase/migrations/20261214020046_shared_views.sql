-- Sharing S2 (docs/SHARING_PLAN.md): what friends and visitors can read.
--
-- The views are owned by postgres and so bypass RLS on the base tables: their
-- WHERE clause and the per-field CASEs are the access control. That is why:
--  - they are security_barrier, so a caller's filter can't run first;
--  - they join two laterals, so they are not auto-updatable;
--  - grants are reset to SELECT only (Supabase's default privileges would
--    otherwise give anon INSERT/UPDATE/DELETE on them).

begin;

-- Step 2's partial indexes took the names the views need.
alter index public.games_shared  rename to games_visible_idx;
alter index public.books_shared  rename to books_visible_idx;
alter index public.movies_shared rename to movies_visible_idx;
alter index public.trips_shared  rename to trips_visible_idx;

-- Which audience the caller is for this owner's item: 'friends', 'public' or null.
create function public.viewer_audience(p_owner uuid, p_visibility text)
returns text
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if p_visibility is null or p_visibility = 'private' then
    return null;
  end if;
  if me is not null and me <> p_owner and public.are_friends(me, p_owner) then
    return 'friends';
  end if;
  if p_visibility = 'public'
     and exists (select 1 from public.profiles p where p.user_id = p_owner and p.is_public) then
    return 'public';
  end if;
  return null;
end $$;

revoke all on function public.viewer_audience(uuid, text) from public;
grant execute on function public.viewer_audience(uuid, text) to anon, authenticated;

-- Games ------------------------------------------------------------------------

create view public.games_shared with (security_barrier = true) as
select g.id, g.user_id, a.aud as audience,
       g.title, g.igdb_id, g.cover_id,
       case when 'status'         = any(r.fields) then g.status         end as status,
       case when 'score'          = any(r.fields) then g.score          end as score,
       case when 'year_completed' = any(r.fields) then g.year_completed end as year_completed,
       case when 'release_date'   = any(r.fields) then g.release_date   end as release_date,
       case when 'platform_id'    = any(r.fields) then g.platform_id    end as platform_id,
       case when 'hours'          = any(r.fields) then g.hours          end as hours,
       case when 'hltb'           = any(r.fields) then g.hltb           end as hltb,
       case when 'tags'           = any(r.fields) then g.tags           end as tags,
       case when 'review'         = any(r.fields) then g.review         end as review
from public.games g
cross join lateral (select public.viewer_audience(g.user_id, g.visibility) as aud) a
cross join lateral (
  select coalesce(array_agg(s.field), '{}') as fields
  from public.library_share_rules s
  where s.user_id = g.user_id and s.collection = 'games' and s.audience = a.aud
) r
where a.aud is not null;

-- Books ------------------------------------------------------------------------

create view public.books_shared with (security_barrier = true) as
select b.id, b.user_id, a.aud as audience,
       b.title,
       case when 'author'   = any(r.fields) then b.author   end as author,
       case when 'status'   = any(r.fields) then b.status   end as status,
       case when 'score'    = any(r.fields) then b.score    end as score,
       case when 'genres'   = any(r.fields) then b.genres   end as genres,
       case when 'pub_year' = any(r.fields) then b.pub_year end as pub_year,
       case when 'series'   = any(r.fields) then b.series   end as series,
       case when 'volume'   = any(r.fields) then b.volume   end as volume,
       case when 'pages'    = any(r.fields) then b.pages    end as pages,
       case when 'language' = any(r.fields) then b.language end as language,
       case when 'started'  = any(r.fields) then b.started  end as started,
       case when 'finished' = any(r.fields) then b.finished end as finished,
       case when 'isbn'     = any(r.fields) then b.isbn     end as isbn,
       case when 'synopsis' = any(r.fields) then b.synopsis end as synopsis,
       case when 'review'   = any(r.fields) then b.review   end as review
from public.books b
cross join lateral (select public.viewer_audience(b.user_id, b.visibility) as aud) a
cross join lateral (
  select coalesce(array_agg(s.field), '{}') as fields
  from public.library_share_rules s
  where s.user_id = b.user_id and s.collection = 'books' and s.audience = a.aud
) r
where a.aud is not null;

-- Movies -----------------------------------------------------------------------

create view public.movies_shared with (security_barrier = true) as
select m.id, m.user_id, a.aud as audience,
       m.title, m.type,
       case when 'status'     = any(r.fields) then m.status     end as status,
       case when 'rating'     = any(r.fields) then m.rating     end as rating,
       case when 'year'       = any(r.fields) then m.year       end as year,
       case when 'genres'     = any(r.fields) then m.genres     end as genres,
       case when 'director'   = any(r.fields) then m.director   end as director,
       case when 'creator'    = any(r.fields) then m.creator    end as creator,
       case when 'studio'     = any(r.fields) then m.studio     end as studio,
       case when 'cast'       = any(r.fields) then m."cast"     end as "cast",
       case when 'runtime'    = any(r.fields) then m.runtime    end as runtime,
       case when 'seasons'    = any(r.fields) then m.seasons    end as seasons,
       case when 'episodes'   = any(r.fields) then m.episodes   end as episodes,
       case when 'ep_length'  = any(r.fields) then m.ep_length  end as ep_length,
       case when 'imdb'       = any(r.fields) then m.imdb       end as imdb,
       case when 'rt'         = any(r.fields) then m.rt         end as rt,
       case when 'watched_on' = any(r.fields) then m.watched_on end as watched_on,
       case when 'finished'   = any(r.fields) then m.finished   end as finished,
       case when 'awards'     = any(r.fields) then m.awards     end as awards,
       case when 'notes'      = any(r.fields) then m.notes      end as notes
from public.movies m
cross join lateral (select public.viewer_audience(m.user_id, m.visibility) as aud) a
cross join lateral (
  select coalesce(array_agg(s.field), '{}') as fields
  from public.library_share_rules s
  where s.user_id = m.user_id and s.collection = 'movies' and s.audience = a.aud
) r
where a.aud is not null;

-- Read-only, for everyone -------------------------------------------------------

revoke all on public.games_shared, public.books_shared, public.movies_shared
  from public, anon, authenticated;
grant select on public.games_shared, public.books_shared, public.movies_shared
  to anon, authenticated;

-- Every shareable field must appear in its view (a field added to
-- shareable_fields later must be added here too).
do $$
declare missing text;
begin
  select string_agg(s.scope || '.' || s.field, ', ') into missing
  from public.shareable_fields s
  where s.scope in ('games', 'books', 'movies')
    and not exists (
      select 1 from information_schema.columns c
      where c.table_schema = 'public' and c.table_name = s.scope || '_shared'
        and c.column_name = s.field);
  if missing is not null then
    raise exception 'shared views lack shareable fields: %', missing;
  end if;
end $$;

commit;
