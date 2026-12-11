SET local check_function_bodies = off;

CREATE TABLE "public"."books" (
  "user_id"    uuid                     NOT NULL,
  "id"         text                     NOT NULL,
  "data"       jsonb                    NOT NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "books_pkey" PRIMARY KEY (user_id, id)
);

ALTER TABLE "public"."books"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."expenses" (
  "user_id"    uuid                     NOT NULL,
  "id"         text                     NOT NULL,
  "data"       jsonb                    NOT NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "expenses_pkey" PRIMARY KEY (user_id, id)
);

ALTER TABLE "public"."expenses"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."games" (
  "user_id"    uuid                     NOT NULL,
  "id"         text                     NOT NULL,
  "data"       jsonb                    NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now(),
  CONSTRAINT "games_pkey" PRIMARY KEY (user_id, id)
);

ALTER TABLE "public"."games"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."goals" (
  "collection" text                     NOT NULL,
  "year"       integer                  NOT NULL,
  "target"     integer                  NOT NULL,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "goals_target_check" CHECK (((target > 0) AND (target <= 100000))),
  CONSTRAINT "goals_year_check" CHECK (((year >= 1900) AND (year <= 2200))),
  "user_id"    uuid                     NOT NULL DEFAULT auth.uid(),
  CONSTRAINT "goals_pkey" PRIMARY KEY (user_id, collection, year)
);

ALTER TABLE "public"."goals"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."movies" (
  "user_id" uuid  NOT NULL,
  "id"      text  NOT NULL,
  "data"    jsonb NOT NULL,
  CONSTRAINT "movies_pkey" PRIMARY KEY (user_id, id)
);

ALTER TABLE "public"."movies"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."trip_cards" (
  "id"         text                     NOT NULL,
  "data"       jsonb,
  "added_by"   uuid,
  "updated_at" timestamp with time zone DEFAULT now(),
  "trip_id"    text                     GENERATED ALWAYS AS ((DATA ->> 'trip'::text)) STORED,
  CONSTRAINT "trip_cards_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."trip_cards"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."trip_shares" (
  "trip_id"    text                     NOT NULL,
  "user_id"    uuid                     NOT NULL,
  "role"       text                     NOT NULL DEFAULT 'editor'::text,
  "created_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "trip_shares_pkey" PRIMARY KEY (trip_id, user_id),
  CONSTRAINT "trip_shares_role_check" CHECK ((role = ANY (ARRAY['editor'::text, 'viewer'::text])))
);

ALTER TABLE "public"."trip_shares"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."trips" (
  "id"         text                     NOT NULL,
  "data"       jsonb,
  "added_by"   uuid,
  "updated_at" timestamp with time zone DEFAULT now(),
  CONSTRAINT "trips_pkey" PRIMARY KEY (id),
  "owner_id"   uuid                     NOT NULL DEFAULT auth.uid()
);

ALTER TABLE "public"."trips"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."wine_members" (
  "user_id" uuid NOT NULL,
  CONSTRAINT "wine_members_pkey" PRIMARY KEY (user_id)
);

ALTER TABLE "public"."wine_members"
  ENABLE ROW LEVEL SECURITY;

CREATE TABLE "public"."wines" (
  "id"         text                     NOT NULL,
  "data"       jsonb                    NOT NULL,
  "added_by"   uuid,
  "updated_at" timestamp with time zone NOT NULL DEFAULT now(),
  CONSTRAINT "wines_pkey" PRIMARY KEY (id)
);

ALTER TABLE "public"."wines"
  ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.admin_usage()
  RETURNS json
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  caller uuid := auth.uid();
  admin_id uuid := '8ca752c7-962b-4bcf-98a6-392d168b6481';
  result json;
begin
  if caller is null or caller <> admin_id then
    raise exception 'not authorized';
  end if;
  with owned as (
    select user_id as uid, pg_column_size(g.*) as bytes from public.games g
    union all select user_id, pg_column_size(b.*) from public.books b
    union all select user_id, pg_column_size(e.*) from public.expenses e
    union all select added_by, pg_column_size(w.*) from public.wines w
  ),
  per_user as (
    select uid, sum(bytes)::bigint as bytes, count(*)::bigint as rows
    from owned where uid is not null group by uid
  )
  select json_build_object(
    'total_bytes', pg_database_size(current_database()),
    'limit_bytes', 500 * 1024 * 1024,
    'users', coalesce((
      select json_agg(json_build_object(
        'user_id', p.uid, 'email', u.email, 'bytes', p.bytes, 'rows', p.rows
      ) order by p.bytes desc)
      from per_user p left join auth.users u on u.id = p.uid), '[]'::json)
  ) into result;
  return result;
end; $function$;

CREATE OR REPLACE FUNCTION public.can_edit_trip (
  t text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select exists (select 1 from trips where id = t and owner_id = auth.uid())
      or exists (select 1 from trip_shares where trip_id = t and user_id = auth.uid() and role = 'editor');
$function$;

CREATE OR REPLACE FUNCTION public.can_read_trip (
  t text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select exists (select 1 from trips where id = t and owner_id = auth.uid())
      or exists (select 1 from trip_shares where trip_id = t and user_id = auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.is_trip_owner (
  t text
)
  RETURNS boolean
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select exists (select 1 from trips where id = t and owner_id = auth.uid());
$function$;

CREATE OR REPLACE FUNCTION public.share_trip (
  p_trip  text,
  p_email text
)
  RETURNS text
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
declare
  v uuid;
begin
  if not is_trip_owner(p_trip) then return 'not_owner'; end if;
  select id into v from auth.users where lower(email) = lower(trim(p_email)) limit 1;
  if v is null then return 'not_found'; end if;
  if v = auth.uid() then return 'self'; end if;
  insert into trip_shares (trip_id, user_id) values (p_trip, v) on conflict do nothing;
  return 'ok';
end $function$;

REVOKE ALL ON FUNCTION "public"."share_trip"(text, text) FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.trip_people()
  RETURNS TABLE (
    trip_id text,
    user_id uuid,
    email   text,
    role    text
  )
  LANGUAGE sql
  STABLE
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
  select t.id, t.owner_id, u.email::text, 'owner'
    from trips t join auth.users u on u.id = t.owner_id
   where can_read_trip(t.id)
  union all
  select s.trip_id, s.user_id, u.email::text, s.role
    from trip_shares s join auth.users u on u.id = s.user_id
   where can_read_trip(s.trip_id);
$function$;

REVOKE ALL ON FUNCTION "public"."trip_people"() FROM PUBLIC, "anon";

CREATE OR REPLACE FUNCTION public.trips_delete_cards()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path TO 'public'
  AS $function$
begin
  delete from trip_cards where trip_id = old.id;
  return old;
end $function$;

CREATE OR REPLACE FUNCTION public.trips_keep_owner()
  RETURNS TRIGGER
  LANGUAGE plpgsql
  AS $function$
begin
  new.owner_id := old.owner_id;
  return new;
end $function$;

ALTER TABLE "public"."books"
  ADD CONSTRAINT "books_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."expenses"
  ADD CONSTRAINT "expenses_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."games"
  ADD CONSTRAINT "games_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."movies"
  ADD CONSTRAINT "movies_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."trip_shares"
  ADD CONSTRAINT "trip_shares_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."trip_shares"
  ADD CONSTRAINT "trip_shares_trip_id_fkey" FOREIGN KEY (trip_id) REFERENCES public.trips(id) ON DELETE CASCADE;

ALTER TABLE "public"."wine_members"
  ADD CONSTRAINT "wine_members_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

ALTER TABLE "public"."wines"
  ADD CONSTRAINT "wines_added_by_fkey" FOREIGN KEY (added_by) REFERENCES auth.users(id);

CREATE INDEX trip_cards_trip_id ON public.trip_cards USING btree (trip_id);

CREATE INDEX trip_shares_user_id ON public.trip_shares USING btree (user_id);

CREATE TRIGGER trips_delete_cards
  AFTER DELETE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.trips_delete_cards();

CREATE TRIGGER trips_keep_owner
  BEFORE UPDATE ON public.trips
  FOR EACH ROW
  EXECUTE FUNCTION public.trips_keep_owner();

CREATE POLICY "books_delete_own" ON "public"."books"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "books_insert_own" ON "public"."books"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "books_select_own" ON "public"."books"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "books_update_own" ON "public"."books"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id))
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "expenses_delete_own" ON "public"."expenses"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "expenses_insert_own" ON "public"."expenses"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "expenses_select_own" ON "public"."expenses"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "expenses_update_own" ON "public"."expenses"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id))
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "own rows" ON "public"."games"
  FOR ALL
  TO PUBLIC
  USING ((auth.uid() = user_id))
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "movies_delete_own" ON "public"."movies"
  FOR DELETE
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "movies_insert_own" ON "public"."movies"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "movies_select_own" ON "public"."movies"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "movies_update_own" ON "public"."movies"
  FOR UPDATE
  TO PUBLIC
  USING ((auth.uid() = user_id))
  WITH CHECK ((auth.uid() = user_id));

CREATE POLICY "cards_delete" ON "public"."trip_cards"
  FOR DELETE
  TO PUBLIC
  USING (public.can_edit_trip(trip_id));

CREATE POLICY "cards_insert" ON "public"."trip_cards"
  FOR INSERT
  TO PUBLIC
  WITH CHECK (public.can_edit_trip(trip_id));

CREATE POLICY "cards_select" ON "public"."trip_cards"
  FOR SELECT
  TO PUBLIC
  USING (public.can_read_trip(trip_id));

CREATE POLICY "cards_update" ON "public"."trip_cards"
  FOR UPDATE
  TO PUBLIC
  USING (public.can_edit_trip(trip_id))
  WITH CHECK (public.can_edit_trip(trip_id));

CREATE POLICY "shares_delete" ON "public"."trip_shares"
  FOR DELETE
  TO PUBLIC
  USING (((user_id = auth.uid()) OR public.is_trip_owner(trip_id)));

CREATE POLICY "shares_select" ON "public"."trip_shares"
  FOR SELECT
  TO PUBLIC
  USING (((user_id = auth.uid()) OR public.is_trip_owner(trip_id)));

CREATE POLICY "members_read_self" ON "public"."wine_members"
  FOR SELECT
  TO PUBLIC
  USING ((auth.uid() = user_id));

CREATE POLICY "wines_member_all" ON "public"."wines"
  FOR ALL
  TO PUBLIC
  USING ((EXISTS ( SELECT 1
   FROM public.wine_members m
  WHERE (m.user_id = auth.uid()))))
  WITH CHECK ((EXISTS ( SELECT 1
   FROM public.wine_members m
  WHERE (m.user_id = auth.uid()))));

ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."trip_cards";

ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."trip_shares";

ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."trips";

ALTER PUBLICATION "supabase_realtime" ADD TABLE "public"."wines";

GRANT EXECUTE ON FUNCTION "public"."admin_usage"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."admin_usage"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_usage"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."admin_usage"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."can_edit_trip"(text) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."can_edit_trip"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_edit_trip"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_edit_trip"(text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."can_read_trip"(text) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."can_read_trip"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_read_trip"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."can_read_trip"(text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."is_trip_owner"(text) TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."is_trip_owner"(text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_trip_owner"(text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."is_trip_owner"(text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."share_trip"(text, text) TO "authenticated";

REVOKE ALL ON FUNCTION "public"."share_trip"(text, text) FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."share_trip"(text, text) TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."share_trip"(text, text) TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trip_people"() TO "authenticated";

REVOKE ALL ON FUNCTION "public"."trip_people"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trip_people"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trip_people"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trips_delete_cards"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trips_delete_cards"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trips_delete_cards"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trips_delete_cards"() TO "service_role";

GRANT EXECUTE ON FUNCTION "public"."trips_keep_owner"() TO PUBLIC, "anon", "authenticated";

REVOKE ALL ON FUNCTION "public"."trips_keep_owner"() FROM "postgres";

GRANT EXECUTE ON FUNCTION "public"."trips_keep_owner"() TO "postgres";

GRANT EXECUTE ON FUNCTION "public"."trips_keep_owner"() TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."books" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."books" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."books" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."books" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."expenses" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."expenses" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."expenses" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."expenses" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."games" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."games" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."games" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."games" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goals" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."goals" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goals" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."goals" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."movies" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."movies" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."movies" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."movies" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_cards" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."trip_cards" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_cards" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_cards" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_shares" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."trip_shares" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_shares" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trip_shares" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trips" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."trips" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trips" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."trips" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."wine_members" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."wine_members" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."wine_members" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."wine_members" TO "service_role";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."wines" TO "anon", "authenticated";

REVOKE ALL ON TABLE "public"."wines" FROM "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."wines" TO "postgres";

GRANT DELETE, INSERT, MAINTAIN, REFERENCES, SELECT, TRIGGER, TRUNCATE, UPDATE ON TABLE "public"."wines" TO "service_role";

ALTER TABLE "public"."goals"
  ADD CONSTRAINT "goals_user_id_fkey" FOREIGN KEY (user_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE POLICY "own goals" ON "public"."goals"
  FOR ALL
  TO PUBLIC
  USING ((user_id = auth.uid()))
  WITH CHECK ((user_id = auth.uid()));

ALTER TABLE "public"."trips"
  ADD CONSTRAINT "trips_owner_id_fkey" FOREIGN KEY (owner_id) REFERENCES auth.users(id) ON DELETE CASCADE;

CREATE INDEX trips_owner_id ON public.trips USING btree (owner_id);

CREATE POLICY "trips_delete" ON "public"."trips"
  FOR DELETE
  TO PUBLIC
  USING ((owner_id = auth.uid()));

CREATE POLICY "trips_insert" ON "public"."trips"
  FOR INSERT
  TO PUBLIC
  WITH CHECK ((owner_id = auth.uid()));

CREATE POLICY "trips_select" ON "public"."trips"
  FOR SELECT
  TO PUBLIC
  USING (((owner_id = auth.uid()) OR public.can_read_trip(id)));

CREATE POLICY "trips_update" ON "public"."trips"
  FOR UPDATE
  TO PUBLIC
  USING (((owner_id = auth.uid()) OR public.can_edit_trip(id)))
  WITH CHECK (((owner_id = auth.uid()) OR public.can_edit_trip(id)));

