-- Sharing S8a (docs/SHARING_PLAN.md): what each person's card shows on the
-- People tab of a library. Stats are computed in the viewer's browser from the
-- *_shared views, so this table holds only choices, never numbers.

begin;

create table public.profile_cards (
  user_id     uuid not null references auth.users on delete cascade,
  collection  text not null check (collection in ('games', 'books', 'movies')),
  -- An item id in that collection, or null = automatic (the current item).
  featured_id text,
  -- Stat keys from the app's config; the client ignores unknown ones.
  stats       text[] not null default '{}'
              check (cardinality(stats) <= 4 and array_position(stats, null) is null),
  updated_at  timestamptz not null default now(),
  primary key (user_id, collection)
);

create trigger profile_cards_set_updated_at before update on public.profile_cards
  for each row execute function public.set_updated_at();

-- The featured item must be the card owner's own item, in that collection.
-- No foreign key: the target table varies, and deleting the item must not
-- fail. A deleted item leaves a stale id; the client falls back to automatic.
create function private.check_featured_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  found boolean;
begin
  if new.featured_id is null then
    return new;
  end if;
  found := case new.collection
    when 'games'  then exists (select 1 from public.games  t where t.user_id = new.user_id and t.id = new.featured_id)
    when 'books'  then exists (select 1 from public.books  t where t.user_id = new.user_id and t.id = new.featured_id)
    when 'movies' then exists (select 1 from public.movies t where t.user_id = new.user_id and t.id = new.featured_id)
    else false
  end;
  if not found then
    raise exception 'featured item % is not one of your %', new.featured_id, new.collection
      using errcode = '23503';
  end if;
  return new;
end $$;

revoke all on function private.check_featured_item() from public, anon, authenticated;

create trigger profile_cards_check_featured
  before insert or update of featured_id, collection, user_id on public.profile_cards
  for each row execute function private.check_featured_item();

-- RLS: readable by whoever can read the person's profile (RLS on profiles
-- applies inside the subquery: own, friends, pending requests, public; anon
-- only public). Only the owner writes.
alter table public.profile_cards enable row level security;

create policy read_if_profile_readable on public.profile_cards
  for select to anon, authenticated
  using (exists (select 1 from public.profiles p where p.user_id = profile_cards.user_id));

create policy own_write on public.profile_cards
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Supabase's default privileges also give TRUNCATE, TRIGGER and REFERENCES.
revoke all on public.profile_cards from public, anon, authenticated;
grant select on public.profile_cards to anon, authenticated;
grant insert, update, delete on public.profile_cards to authenticated;

commit;
