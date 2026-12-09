-- Schema redesign, step 2 (expand) for wines. See docs/SCHEMA_REDESIGN_PLAN.md.
--
-- The shared cellar becomes real tables: `cellars` + `cellar_members`, and
-- `wines.cellar_id`. Today's single shared table and `wine_members` keep working
-- unchanged: the current RLS policy stays until step 3 switches to cellar_id,
-- and `wine_members` is dropped in step 4. Until then, a new member is added to both.

-- ---------------------------------------------------------------------------
-- Cellars
-- ---------------------------------------------------------------------------
create table public.cellars (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(name) between 1 and 100),
  created_by  uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create table public.cellar_members (
  cellar_id   uuid not null references public.cellars(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  role        text not null default 'editor' check (role in ('owner', 'editor', 'viewer')),
  created_at  timestamptz not null default now(),
  primary key (cellar_id, user_id)
);
-- "My cellars": the primary key covers lookups by cellar, this one by user.
create index cellar_members_user on public.cellar_members (user_id);

create trigger cellars_set_updated_at
  before update on public.cellars
  for each row execute function public.set_updated_at();

-- Security definer, so policies on cellar_members can use it without recursing.
create or replace function public.is_cellar_member(p_cellar uuid) returns boolean
language sql stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.cellar_members
    where cellar_id = p_cellar and user_id = (select auth.uid())
  )
$$;
revoke all on function public.is_cellar_member(uuid) from public, anon;
grant execute on function public.is_cellar_member(uuid) to authenticated;

alter table public.cellars enable row level security;
alter table public.cellar_members enable row level security;
-- Read-only for now; adding members and renaming cellars come with the sharing work.
create policy "cellars_select_member" on public.cellars
  for select to authenticated using (public.is_cellar_member(id));
create policy "cellar_members_select_member" on public.cellar_members
  for select to authenticated using (public.is_cellar_member(cellar_id));

-- Today's one shared cellar. Its owner is whoever added the wines, if a member.
do $$
declare
  v_cellar uuid;
  v_owner  uuid;
begin
  if not exists (select 1 from public.wine_members) then
    return;
  end if;
  select m.user_id into v_owner
  from public.wine_members m
  left join (select added_by, count(*) n from public.wines group by added_by) w on w.added_by = m.user_id
  order by w.n desc nulls last, m.user_id
  limit 1;

  insert into public.cellars (name, created_by) values ('Shared cellar', v_owner) returning id into v_cellar;
  insert into public.cellar_members (cellar_id, user_id, role)
  select v_cellar, user_id, case when user_id = v_owner then 'owner' else 'editor' end
  from public.wine_members;
end
$$;

-- ---------------------------------------------------------------------------
-- Wines: typed columns
-- ---------------------------------------------------------------------------
alter table public.wines
  add column cellar_id   uuid references public.cellars(id) on delete cascade,
  add column title       text,
  add column winery      text,
  add column region      text,
  add column grape       text[] not null default '{}',
  add column vintage     smallint,
  add column aging       text,
  add column storage     text,
  add column pairings    text[] not null default '{}',
  add column status      text,
  add column awards      text,
  add column notes       text,
  add column visibility  text not null default 'private',
  add column extra       jsonb not null default '{}',
  add column created_at  timestamptz not null default now();

-- Temporary (removed in step 4): fills the columns from `data` on every write.
create or replace function private.wines_sync_from_data() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d jsonb := coalesce(new.data, '{}');
begin
  -- The app doesn't know about cellars yet: put the wine in the writer's cellar.
  if new.cellar_id is null then
    select cellar_id into new.cellar_id from public.cellar_members
    where user_id = coalesce((select auth.uid()), new.added_by)
    order by created_at, cellar_id
    limit 1;
    if new.cellar_id is null then
      perform private.reject('wines', new.added_by, new.id, 'cellar_id', null, 'writer is in no cellar');
    end if;
  end if;

  new.title := private.blank_null(d->>'title');
  if new.title is null or length(new.title) > 300 then
    perform private.reject('wines', new.added_by, new.id, 'title', d->>'title', 'missing or longer than 300');
    new.title := left(new.title, 300);
  end if;

  new.status := private.blank_null(d->>'status');
  if new.status is null or new.status not in ('cellar', 'opened') then
    perform private.reject('wines', new.added_by, new.id, 'status', d->>'status', 'unknown status, set to cellar');
    new.status := 'cellar';
  end if;

  new.winery   := private.blank_null(d->>'winery');
  new.region   := private.blank_null(d->>'region');
  new.aging    := private.blank_null(d->>'aging');
  new.storage  := private.blank_null(d->>'storage');
  new.awards   := private.blank_null(d->>'awards');
  new.notes    := private.blank_null(d->>'notes');
  new.grape    := private.text_array(d->'grape');
  new.pairings := private.text_array(d->'pairings');
  new.vintage  := private.num_in('wines', new.added_by, new.id, 'vintage', d->'vintage', 1800, 2200, true);

  new.extra := d - array['id', 'title', 'winery', 'region', 'grape', 'vintage', 'aging', 'storage',
                         'pairings', 'status', 'awards', 'notes'];
  -- Keeps labels like "NV" (non-vintage) that aren't a year.
  if new.vintage is null and private.blank_null(d->>'vintage') is not null then
    new.extra := new.extra || jsonb_build_object('vintage', d->>'vintage');
  end if;
  return new;
end
$$;
revoke all on function private.wines_sync_from_data() from public, anon, authenticated;

create trigger wines_sync_from_data
  before insert or update of data on public.wines
  for each row execute function private.wines_sync_from_data();

-- Backfill.
update public.wines set data = data;
update public.wines set created_at = coalesce(updated_at, created_at);

create trigger wines_set_updated_at
  before update on public.wines
  for each row execute function public.set_updated_at();

alter table public.wines
  add constraint wines_title_len     check (length(title) between 1 and 300) not valid,
  add constraint wines_status_check  check (status in ('cellar', 'opened')) not valid,
  add constraint wines_vintage_range check (vintage between 1800 and 2200) not valid,
  add constraint wines_visibility    check (visibility in ('private', 'friends', 'public')) not valid,
  add constraint wines_extra_object  check (jsonb_typeof(extra) = 'object') not valid;

alter table public.wines validate constraint wines_title_len;
alter table public.wines validate constraint wines_status_check;
alter table public.wines validate constraint wines_vintage_range;
alter table public.wines validate constraint wines_visibility;
alter table public.wines validate constraint wines_extra_object;

create index wines_cellar_status on public.wines (cellar_id, status);
create index wines_added_by      on public.wines (added_by);
create index wines_grape         on public.wines using gin (grape);
