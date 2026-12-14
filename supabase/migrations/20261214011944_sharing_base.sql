-- Sharing S1 (docs/SHARING_PLAN.md): profiles, friendships, share settings.
-- Nothing becomes visible to other users here; the *_shared views come in S2.

begin;

-- 1. Profiles ---------------------------------------------------------------

create table public.profiles (
  user_id      uuid primary key references auth.users on delete cascade,
  handle       text not null unique check (handle ~ '^[a-z0-9_]{3,20}$'),
  display_name text check (length(display_name) <= 50),
  is_public    boolean not null default false,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now()
);

create trigger profiles_set_updated_at before update on public.profiles
  for each row execute function public.set_updated_at();

insert into public.profiles (user_id, handle)
select id, 'user_' || left(replace(id::text, '-', ''), 8) from auth.users;

-- 2. Friendships ------------------------------------------------------------

-- Mutual friends, one row per pair (user_a is always the smaller id).
create table public.friendships (
  user_a       uuid not null references auth.users on delete cascade,
  user_b       uuid not null references auth.users on delete cascade,
  requested_by uuid not null,
  status       text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at   timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b),
  check (requested_by in (user_a, user_b))
);

create index friendships_user_b on public.friendships (user_b);

-- 3. Shareable fields -------------------------------------------------------

-- Fixed list of fields that can be shared. locked = always shown to whoever
-- can see the item. Fields that must never leave are simply not listed.
create table public.shareable_fields (
  scope           text not null,
  field           text not null,
  locked          boolean not null default false,
  default_friends boolean not null default false,
  default_public  boolean not null default false,
  primary key (scope, field)
);

insert into public.shareable_fields (scope, field, locked, default_friends, default_public)
select scope, field, kind = 'locked', true, kind in ('locked', 'both')
from (values
  ('games', 'title', 'locked'), ('games', 'igdb_id', 'locked'), ('games', 'cover_id', 'locked'),
  ('games', 'status', 'both'), ('games', 'score', 'both'), ('games', 'year_completed', 'both'),
  ('games', 'release_date', 'both'), ('games', 'platform_id', 'both'),
  ('games', 'hours', 'friends'), ('games', 'hltb', 'friends'), ('games', 'tags', 'friends'),
  ('games', 'review', 'friends'),

  ('books', 'title', 'locked'),
  ('books', 'author', 'both'), ('books', 'status', 'both'), ('books', 'score', 'both'),
  ('books', 'genres', 'both'), ('books', 'pub_year', 'both'),
  ('books', 'series', 'friends'), ('books', 'volume', 'friends'), ('books', 'pages', 'friends'),
  ('books', 'language', 'friends'), ('books', 'started', 'friends'), ('books', 'finished', 'friends'),
  ('books', 'isbn', 'friends'), ('books', 'synopsis', 'friends'), ('books', 'review', 'friends'),

  ('movies', 'title', 'locked'), ('movies', 'type', 'locked'),
  ('movies', 'status', 'both'), ('movies', 'rating', 'both'), ('movies', 'year', 'both'),
  ('movies', 'genres', 'both'), ('movies', 'director', 'both'), ('movies', 'creator', 'both'),
  ('movies', 'studio', 'friends'), ('movies', 'cast', 'friends'), ('movies', 'runtime', 'friends'),
  ('movies', 'seasons', 'friends'), ('movies', 'episodes', 'friends'), ('movies', 'ep_length', 'friends'),
  ('movies', 'imdb', 'friends'), ('movies', 'rt', 'friends'), ('movies', 'watched_on', 'friends'),
  ('movies', 'finished', 'friends'), ('movies', 'awards', 'friends'), ('movies', 'notes', 'friends')
) as v (scope, field, kind);

-- Every seeded field must be a real column (a typo would otherwise only show up in S2).
do $$
declare bad text;
begin
  select string_agg(s.scope || '.' || s.field, ', ') into bad
  from public.shareable_fields s
  where not exists (
    select 1 from information_schema.columns c
    where c.table_schema = 'public' and c.table_name = s.scope and c.column_name = s.field);
  if bad is not null then
    raise exception 'shareable_fields lists missing columns: %', bad;
  end if;
end $$;

-- 4. Per-library rules and settings ------------------------------------------

-- One row = one field visible to that audience, for that user's library.
create table public.library_share_rules (
  user_id    uuid not null references auth.users on delete cascade,
  collection text not null check (collection in ('games', 'books', 'movies')),
  audience   text not null check (audience in ('friends', 'public')),
  field      text not null,
  primary key (user_id, collection, audience, field),
  foreign key (collection, field) references public.shareable_fields (scope, field)
);

-- What new items start as.
create table public.library_settings (
  user_id            uuid not null references auth.users on delete cascade,
  collection         text not null check (collection in ('games', 'books', 'movies')),
  default_visibility text not null default 'private'
    check (default_visibility in ('private', 'friends', 'public')),
  primary key (user_id, collection)
);

-- 5. Default visibility, applied by the database (app and MCP alike) --------

alter table public.games  alter column visibility drop default;
alter table public.books  alter column visibility drop default;
alter table public.movies alter column visibility drop default;

create function private.apply_default_visibility()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.visibility is null then
    select s.default_visibility into new.visibility
    from public.library_settings s
    where s.user_id = new.user_id and s.collection = tg_table_name;
    new.visibility := coalesce(new.visibility, 'private');
  end if;
  return new;
end $$;

revoke all on function private.apply_default_visibility() from public, anon, authenticated;

create trigger games_default_visibility before insert on public.games
  for each row execute function private.apply_default_visibility();
create trigger books_default_visibility before insert on public.books
  for each row execute function private.apply_default_visibility();
create trigger movies_default_visibility before insert on public.movies
  for each row execute function private.apply_default_visibility();

-- 6. A private profile for every new user ------------------------------------

create function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  begin
    insert into public.profiles (user_id, handle)
    values (new.id, 'user_' || left(replace(new.id::text, '-', ''), 8));
  exception when unique_violation then
    insert into public.profiles (user_id, handle)
    values (new.id, 'user_' || left(replace(new.id::text, '-', ''), 15));
  end;
  return new;
end $$;

revoke all on function private.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users
  for each row execute function private.handle_new_user();

-- 7. Functions ---------------------------------------------------------------

create function public.are_friends(a uuid, b uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.friendships f
    where f.user_a = least(a, b) and f.user_b = greatest(a, b) and f.status = 'accepted');
$$;

create function public.request_friend(p_handle text)
returns text
language plpgsql
security definer
set search_path = ''
as $$
declare
  me    uuid := (select auth.uid());
  other uuid;
  f     public.friendships;
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  select p.user_id into other from public.profiles p where p.handle = lower(trim(p_handle));
  if other is null then
    raise exception 'no such user' using errcode = 'P0002';
  end if;
  if other = me then
    raise exception 'cannot befriend yourself' using errcode = '22023';
  end if;

  select * into f from public.friendships
  where user_a = least(me, other) and user_b = greatest(me, other);

  if not found then
    insert into public.friendships (user_a, user_b, requested_by)
    values (least(me, other), greatest(me, other), me);
    return 'pending';
  end if;
  if f.status = 'pending' and f.requested_by = other then
    update public.friendships set status = 'accepted'
    where user_a = f.user_a and user_b = f.user_b;
    return 'accepted';
  end if;
  return f.status;
end $$;

create function public.respond_friend(p_user uuid, p_accept boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  perform 1 from public.friendships
  where user_a = least(me, p_user) and user_b = greatest(me, p_user)
    and status = 'pending' and requested_by = p_user and p_user <> me;
  if not found then
    raise exception 'no pending request from that user' using errcode = 'P0002';
  end if;
  if p_accept then
    update public.friendships set status = 'accepted'
    where user_a = least(me, p_user) and user_b = greatest(me, p_user);
  else
    delete from public.friendships
    where user_a = least(me, p_user) and user_b = greatest(me, p_user);
  end if;
end $$;

create function public.remove_friend(p_user uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from public.friendships
  where user_a = least(me, p_user) and user_b = greatest(me, p_user);
end $$;

create function public.friend_list()
returns table (user_id uuid, handle text, display_name text, status text, incoming boolean)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  return query
  select p.user_id, p.handle, p.display_name, f.status,
         f.status = 'pending' and f.requested_by <> me
  from public.friendships f
  join public.profiles p
    on p.user_id = case when f.user_a = me then f.user_b else f.user_a end
  where me in (f.user_a, f.user_b)
  order by p.handle;
end $$;

-- Replaces one audience's rule set for one library in a single call.
create function public.set_share_rules(p_collection text, p_audience text, p_fields text[])
returns void
language plpgsql
security invoker
set search_path = ''
as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then
    raise exception 'not signed in' using errcode = '42501';
  end if;
  delete from public.library_share_rules
  where user_id = me and collection = p_collection and audience = p_audience;

  -- Locked fields are always shown and never get rows. Unknown fields fall
  -- through to the insert, where the foreign key rejects them.
  insert into public.library_share_rules (user_id, collection, audience, field)
  select distinct me, p_collection, p_audience, f
  from unnest(p_fields) as f
  where not exists (
    select 1 from public.shareable_fields s
    where s.scope = p_collection and s.field = f and s.locked);
end $$;

revoke all on function public.request_friend(text) from public, anon;
revoke all on function public.respond_friend(uuid, boolean) from public, anon;
revoke all on function public.remove_friend(uuid) from public, anon;
revoke all on function public.friend_list() from public, anon;
revoke all on function public.set_share_rules(text, text, text[]) from public, anon;
grant execute on function public.request_friend(text) to authenticated;
grant execute on function public.respond_friend(uuid, boolean) to authenticated;
grant execute on function public.remove_friend(uuid) to authenticated;
grant execute on function public.friend_list() to authenticated;
grant execute on function public.set_share_rules(text, text, text[]) to authenticated;

-- are_friends: S2 grants it to what its views need.
revoke all on function public.are_friends(uuid, uuid) from public, anon, authenticated;

-- 8. RLS ---------------------------------------------------------------------

alter table public.profiles            enable row level security;
alter table public.friendships         enable row level security;
alter table public.shareable_fields    enable row level security;
alter table public.library_share_rules enable row level security;
alter table public.library_settings    enable row level security;

create policy profiles_select_signed_in on public.profiles
  for select to authenticated
  using (
    user_id = (select auth.uid())
    or is_public
    or exists (
      select 1 from public.friendships f
      where f.user_a = least(profiles.user_id, (select auth.uid()))
        and f.user_b = greatest(profiles.user_id, (select auth.uid()))));

create policy profiles_select_public on public.profiles
  for select to anon
  using (is_public);

create policy profiles_update_own on public.profiles
  for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy friendships_select_own on public.friendships
  for select to authenticated
  using ((select auth.uid()) in (user_a, user_b));

create policy shareable_fields_read on public.shareable_fields
  for select to anon, authenticated
  using (true);

create policy library_share_rules_own on public.library_share_rules
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy library_settings_own on public.library_settings
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

commit;
