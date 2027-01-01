-- Gifts and Family Sharing (docs/GIFTED_GAMES_PLAN.md, G1).
-- "Family Sharing" joins the ways a game was got, and source_from says who gave
-- it or shares it. It names a person, so it's in no shared view and has no
-- sharing switch: only the owner reads it, through the existing RLS on games.
begin;

alter table public.games
  add column source_from text,
  add constraint games_source_from_len check (length(source_from) between 1 and 100),
  drop constraint games_source_check,
  add constraint games_source_check check (source in ('Bought', 'Game Pass', 'Family Sharing', 'Pirated', 'Gift', 'Free'));

commit;
