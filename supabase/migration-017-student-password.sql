-- =====================================================================
-- Migration 017 – Student login with name + password (first page)
--   * staff create a password for a student (generated, shown once, stored hashed with bcrypt)
--   * the server checks name + password; 8 wrong tries per name per 15 minutes lock the name for a while
-- Run after 016. Safe to run more than once.
-- =====================================================================

-- "Salma  Aït-Taleb" and "salma ait-taleb" give the same key
create or replace function public.name_key(p text)
returns text language sql immutable as $$
  select nullif(btrim(regexp_replace(lower(translate(coalesce(p, ''),
    'àáâãäåçèéêëìíîïñòóôõöùúûüýÿÀÁÂÃÄÅÇÈÉÊËÌÍÎÏÑÒÓÔÕÖÙÚÛÜÝ', 'aaaaaaceeeeiiiinooooouuuuyyAAAAAACEEEEIIIINOOOOOUUUUY')), '\s+', ' ', 'g')), '');
$$;

create table if not exists public.student_credentials (
  student_id uuid primary key references public.students (id) on delete cascade,
  pass_hash  text not null,
  updated_at timestamptz not null default now(),
  updated_by uuid default auth.uid()
);
create table if not exists public.student_login_failures (
  id       bigserial primary key,
  name_key text not null,
  at       timestamptz not null default now()
);
create index if not exists student_login_failures_idx on public.student_login_failures (name_key, at desc);
alter table public.student_credentials enable row level security;     -- no policy and no grant: only the functions below touch them
alter table public.student_login_failures enable row level security;
revoke all on public.student_credentials, public.student_login_failures from anon, authenticated;
revoke all on sequence public.student_login_failures_id_seq from anon, authenticated;

-- staff (admin / office) create or reset a student's password; the clear text is returned ONCE and never stored
create or replace function public.student_set_password(p_student uuid)
returns text language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  alphabet constant text := 'abcdefghjkmnpqrstuvwxyz23456789';
  v text := ''; i int; st public.students;
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  select * into st from public.students where id = p_student;
  if not found then raise exception 'not_found'; end if;
  for i in 1..8 loop v := v || substr(alphabet, 1 + (get_byte(gen_random_bytes(1), 0) % 31), 1); end loop;
  insert into public.student_credentials (student_id, pass_hash) values (p_student, crypt(v, gen_salt('bf', 8)))
  on conflict (student_id) do update set pass_hash = excluded.pass_hash, updated_at = now(), updated_by = auth.uid();
  delete from public.student_login_failures where name_key = public.name_key(st.full_name);
  return substr(v, 1, 4) || '-' || substr(v, 5, 4);
end;
$$;

create or replace function public.student_password_info(p_student uuid)
returns timestamptz language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  return (select updated_at from public.student_credentials where student_id = p_student);
end;
$$;

-- the server checks name + password (never callable from the browser)
create or replace function public.student_password_login(p_name text, p_password text)
returns jsonb language plpgsql volatile security definer set search_path = public, extensions as $$
declare
  k text := public.name_key(p_name); pw text := lower(regexp_replace(coalesce(p_password, ''), '[\s-]', '', 'g')); r record;
begin
  if k is null or char_length(pw) < 4 or char_length(pw) > 64 or char_length(k) > 120 then return jsonb_build_object('status', 'bad'); end if;
  delete from public.student_login_failures where at < now() - interval '1 day';
  if (select count(*) from public.student_login_failures where name_key = k and at > now() - interval '15 minutes') >= 8 then
    return jsonb_build_object('status', 'locked');
  end if;
  for r in select s.id, s.full_name, c.pass_hash from public.students s join public.student_credentials c on c.student_id = s.id
            where public.name_key(s.full_name) = k and s.status <> 'inactive' loop
    if crypt(pw, r.pass_hash) = r.pass_hash then
      delete from public.student_login_failures where name_key = k;
      return jsonb_build_object('status', 'ok', 'id', r.id, 'full_name', r.full_name);
    end if;
  end loop;
  perform crypt(pw, '$2a$08$abcdefghijklmnopqrstuuS3fT3W3p0y1LJ6p7mQWkSaq9M5Pz0yC');   -- same work for unknown names
  insert into public.student_login_failures (name_key) values (k);
  return jsonb_build_object('status', 'bad');
end;
$$;

revoke all on function public.student_set_password(uuid), public.student_password_info(uuid), public.student_password_login(text, text) from public, anon;
grant execute on function public.student_set_password(uuid), public.student_password_info(uuid) to authenticated;
grant execute on function public.student_password_login(text, text) to service_role;
revoke all on function public.student_password_login(text, text) from authenticated;
