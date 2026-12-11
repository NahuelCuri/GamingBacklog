-- Schema redesign, step 2 (expand) for expenses. See docs/SCHEMA_REDESIGN_PLAN.md.
-- Same pattern as games, books and movies. Amounts are in the user's currency (ARS).
-- No `visibility`: expenses are never shared.

alter table public.expenses
  add column title       text,
  add column type        text,
  add column amount      numeric(12,2),
  add column date        date,
  add column category    text,
  add column account     text,
  add column notes       text,
  add column extra       jsonb not null default '{}',
  add column created_at  timestamptz not null default now();

-- Temporary (removed in step 4): fills the columns from `data` on every write.
create or replace function private.expenses_sync_from_data() returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  d      jsonb := coalesce(new.data, '{}');
  v_text text;
begin
  new.title := private.blank_null(d->>'title');
  if length(new.title) > 300 then
    perform private.reject('expenses', new.user_id, new.id, 'title', d->>'title', 'longer than 300');
    new.title := left(new.title, 300);
  end if;

  new.type := private.blank_null(d->>'type');
  if new.type is null or new.type not in ('expense', 'income', 'transfer') then
    perform private.reject('expenses', new.user_id, new.id, 'type', d->>'type', 'unknown type, set to expense');
    new.type := 'expense';
  end if;

  new.amount := private.num_in('expenses', new.user_id, new.id, 'amount', d->'amount', 0, 9999999999.99);
  if private.blank_null(d->>'amount') is null then
    perform private.reject('expenses', new.user_id, new.id, 'amount', d->>'amount', 'missing');
  end if;

  v_text := private.blank_null(d->>'date');
  new.date := private.try_date(v_text);
  if new.date is null then
    perform private.reject('expenses', new.user_id, new.id, 'date', v_text, 'missing or not a valid YYYY-MM-DD date');
  end if;

  new.category := private.blank_null(d->>'category');
  new.account  := private.blank_null(d->>'account');
  new.notes    := private.blank_null(d->>'notes');

  new.extra := d - array['id', 'title', 'type', 'amount', 'date', 'category', 'account', 'notes'];
  return new;
end
$$;
revoke all on function private.expenses_sync_from_data() from public, anon, authenticated;

create trigger expenses_sync_from_data
  before insert or update of data on public.expenses
  for each row execute function private.expenses_sync_from_data();

-- Backfill.
update public.expenses set data = data;
update public.expenses set created_at = coalesce(updated_at, created_at);

create trigger expenses_set_updated_at
  before update on public.expenses
  for each row execute function public.set_updated_at();

alter table public.expenses
  add constraint expenses_title_len     check (length(title) between 1 and 300) not valid,
  add constraint expenses_type_check    check (type in ('expense', 'income', 'transfer')) not valid,
  add constraint expenses_amount_range  check (amount >= 0) not valid,
  add constraint expenses_extra_object  check (jsonb_typeof(extra) = 'object') not valid;

alter table public.expenses validate constraint expenses_title_len;
alter table public.expenses validate constraint expenses_type_check;
alter table public.expenses validate constraint expenses_amount_range;
alter table public.expenses validate constraint expenses_extra_object;

-- Month view and MCP date ranges; category totals.
create index expenses_user_date     on public.expenses (user_id, date desc);
create index expenses_user_category on public.expenses (user_id, category);
