-- =====================================================================
-- Migration 018 – Passwords for a whole class + students change their own password
-- Run after 017. Safe to run more than once.
-- =====================================================================

-- staff: passwords for every student of a class (or every student without a class), once; returns the clear text ONCE
-- only_missing = true keeps the passwords that already exist (nobody is locked out by mistake)
create or replace function public.class_set_passwords(p_session uuid, p_only_missing boolean default true)
returns table (student_id uuid, full_name text, phone text, password text)
language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  r record; v text; i int; n int := 0;
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  for r in select s.id, s.full_name, s.phone from public.students s
            where s.status <> 'inactive'
              and (p_session is null or s.session_id = p_session)
              and (not p_only_missing or not exists (select 1 from public.student_credentials c where c.student_id = s.id))
            order by s.full_name limit 300 loop
    v := '';
    for i in 1..8 loop v := v || substr(alphabet, 1 + (get_byte(gen_random_bytes(1), 0) % 31), 1); end loop;
    insert into public.student_credentials (student_id, pass_hash) values (r.id, crypt(v, gen_salt('bf', 8)))
    on conflict on constraint student_credentials_pkey do update set pass_hash = excluded.pass_hash, updated_at = now(), updated_by = auth.uid();
    delete from public.student_login_failures where name_key = public.name_key(r.full_name);
    student_id := r.id; full_name := r.full_name; phone := r.phone; password := substr(v, 1, 4) || '-' || substr(v, 5, 4);
    return next;
  end loop;
end;
$$;

-- how many students of a class still have no password (to show before generating)
create or replace function public.class_password_counts(p_session uuid)
returns table (total integer, without_password integer)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  return query select count(*)::int, count(*) filter (where not exists (select 1 from public.student_credentials c where c.student_id = s.id))::int
    from public.students s where s.status <> 'inactive' and (p_session is null or s.session_id = p_session);
end;
$$;

-- the student changes their own password (called by the server, which already checked the signed session)
create or replace function public.student_change_password(p_student uuid, p_current text, p_new text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  st public.students; c public.student_credentials; k text;
  cur text := lower(regexp_replace(coalesce(p_current, ''), '[\s-]', '', 'g'));
  nw text := lower(regexp_replace(coalesce(p_new, ''), '[\s-]', '', 'g'));
begin
  select * into st from public.students where id = p_student and status <> 'inactive';
  if not found then return jsonb_build_object('status', 'wrong'); end if;
  k := public.name_key(st.full_name);
  if (select count(*) from public.student_login_failures where name_key = k and at > now() - interval '15 minutes') >= 8 then
    return jsonb_build_object('status', 'locked');
  end if;
  select * into c from public.student_credentials where student_id = p_student;
  if not found or char_length(cur) < 4 or crypt(cur, c.pass_hash) <> c.pass_hash then
    insert into public.student_login_failures (name_key) values (k);
    return jsonb_build_object('status', 'wrong');
  end if;
  -- at least 8 characters, not only digits, not the name
  if char_length(nw) < 8 or char_length(nw) > 64 or nw ~ '^[0-9]+$' or nw = regexp_replace(k, '\s', '', 'g') or nw = cur then
    return jsonb_build_object('status', 'weak');
  end if;
  update public.student_credentials set pass_hash = crypt(nw, gen_salt('bf', 8)), updated_at = now(), updated_by = null where student_id = p_student;
  delete from public.student_login_failures where name_key = k;
  return jsonb_build_object('status', 'ok');
end;
$$;

revoke all on function public.class_set_passwords(uuid, boolean), public.class_password_counts(uuid), public.student_change_password(uuid, text, text) from public, anon;
grant execute on function public.class_set_passwords(uuid, boolean), public.class_password_counts(uuid) to authenticated;
revoke all on function public.student_change_password(uuid, text, text) from authenticated;
grant execute on function public.student_change_password(uuid, text, text) to service_role;
