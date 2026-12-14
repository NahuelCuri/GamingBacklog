-- Step 4: contract. Removes the JSON side of the schema and adds the NOT NULLs the data meets.
-- No down migration; the rollback is the backup taken before applying.

begin;

-- 1. The orphan card (trip_id null, invisible to everyone).
delete from public.trip_cards where id = 'c1785092233417';

-- 2. Triggers.
drop trigger games_sync_from_data on public.games;
drop trigger games_to_data on public.games;
drop trigger books_sync_from_data on public.books;
drop trigger books_to_data on public.books;
drop trigger movies_sync_from_data on public.movies;
drop trigger movies_to_data on public.movies;
drop trigger expenses_sync_from_data on public.expenses;
drop trigger expenses_to_data on public.expenses;
drop trigger wines_sync_from_data on public.wines;
drop trigger wines_to_data on public.wines;
drop trigger trips_sync_from_data on public.trips;
drop trigger trips_to_data on public.trips;
drop trigger trip_cards_sync_from_data on public.trip_cards;
drop trigger trip_cards_to_data on public.trip_cards;
drop trigger trips_delete_cards on public.trips;

-- 3. Functions.
drop function private.games_sync_from_data();
drop function private.games_to_data();
drop function private.books_sync_from_data();
drop function private.books_to_data();
drop function private.movies_sync_from_data();
drop function private.movies_to_data();
drop function private.expenses_sync_from_data();
drop function private.expenses_to_data();
drop function private.wines_sync_from_data();
drop function private.wines_to_data();
drop function private.trips_sync_from_data();
drop function private.trips_to_data();
drop function private.trip_cards_sync_from_data();
drop function private.trip_cards_to_data();
drop function public.trips_delete_cards();
drop function private.reject(text, uuid, text, text, text, text);
drop function private.blank_null(text);
drop function private.try_numeric(jsonb);
drop function private.try_bool(jsonb);
drop function private.try_date(text);
drop function private.try_time(text);
drop function private.text_array(jsonb);
drop function private.num_in(text, uuid, text, text, jsonb, numeric, numeric, boolean);
drop function private.platform_id(text);
drop function private.language_code(text);
drop function private.currency_code(text);

-- 4. The data column.
alter table public.games drop column data;
alter table public.books drop column data;
alter table public.movies drop column data;
alter table public.expenses drop column data;
alter table public.wines drop column data;
alter table public.trips drop column data;
alter table public.trip_cards drop column data;

-- 5. Old tables.
drop table public.wine_members;
drop table public.migration_rejects;

-- 6. NOT NULLs.
alter table public.games alter column title set not null;
alter table public.books alter column title set not null;
alter table public.movies alter column title set not null;
alter table public.expenses alter column title set not null;
alter table public.wines alter column title set not null;
alter table public.trip_cards alter column title set not null;
alter table public.trips alter column name set not null;
alter table public.expenses alter column amount set not null;
alter table public.wines alter column cellar_id set not null;
alter table public.trip_cards alter column trip_id set not null;

commit;
