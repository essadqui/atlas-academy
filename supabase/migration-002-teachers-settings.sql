-- =====================================================================
--  Migration 002 – Teachers, Center settings, Staff management
--  Run once in Supabase > SQL Editor (safe to run again).
-- =====================================================================

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (select 1 from public.staff where user_id = auth.uid() and role = 'admin');
$$;
revoke all on function public.is_admin() from public;
grant execute on function public.is_admin() to authenticated;

-- ------------------------------ teachers ------------------------------
create table if not exists public.teachers (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null unique check (char_length(full_name) between 2 and 80),
  track      text check (track in ('German', 'French', 'English', 'Spanish', 'Web Dev')),
  phone      text check (phone is null or phone ~ '^\+?[0-9 ()-]{8,20}$'),
  email      text check (email is null or email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);
alter table public.teachers enable row level security;
drop policy if exists "staff full access" on public.teachers;
create policy "staff full access" on public.teachers
  for all to authenticated using (public.is_staff()) with check (public.is_staff());
revoke all on public.teachers from anon;

-- teachers that already appear in your timetable become teacher records
insert into public.teachers (full_name, track)
select distinct on (teacher) teacher, track from public.timetable_sessions order by teacher, created_at
on conflict (full_name) do nothing;

-- renaming a teacher renames them in every class; deleting one with classes is refused
create or replace function public.teacher_rename_cascade()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  update public.timetable_sessions set teacher = new.full_name where teacher = old.full_name;
  return new;
end;
$$;
drop trigger if exists teachers_rename on public.teachers;
create trigger teachers_rename after update of full_name on public.teachers
  for each row when (old.full_name is distinct from new.full_name)
  execute function public.teacher_rename_cascade();

create or replace function public.teacher_delete_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.timetable_sessions where teacher = old.full_name) then
    raise exception 'teacher_has_sessions';
  end if;
  return old;
end;
$$;
drop trigger if exists teachers_delete_guard on public.teachers;
create trigger teachers_delete_guard before delete on public.teachers
  for each row execute function public.teacher_delete_guard();

-- ------------------------------ center settings ------------------------------
create table if not exists public.center_settings (
  id         smallint primary key default 1 check (id = 1),
  name       text not null default 'Maamoura Language Centre' check (char_length(name) between 2 and 80),
  city       text not null default 'Marrakech campus' check (char_length(city) <= 80),
  phone      text check (char_length(phone) <= 30),
  email      text check (char_length(email) <= 120),
  address    text check (char_length(address) <= 200),
  updated_at timestamptz not null default now()
);
insert into public.center_settings (id) values (1) on conflict (id) do nothing;
alter table public.center_settings enable row level security;
drop policy if exists "staff read" on public.center_settings;
create policy "staff read" on public.center_settings for select to authenticated using (public.is_staff());
drop policy if exists "admin update" on public.center_settings;
create policy "admin update" on public.center_settings for update to authenticated
  using (public.is_admin()) with check (public.is_admin());
revoke all on public.center_settings from anon;

-- name + city only, readable by anyone (login page, public placement test)
create or replace function public.get_center_profile()
returns table (name text, city text)
language sql stable security definer set search_path = public as $$
  select c.name, c.city from public.center_settings c where c.id = 1;
$$;
revoke all on function public.get_center_profile() from public;
grant execute on function public.get_center_profile() to anon, authenticated;

-- ------------------------------ staff management (admins only) ------------------------------
create or replace function public.list_staff()
returns table (user_id uuid, email text, role text, created_at timestamptz)
language sql stable security definer set search_path = public as $$
  select s.user_id, u.email::text, s.role, s.created_at
  from public.staff s join auth.users u on u.id = s.user_id
  where public.is_admin()
  order by s.created_at;
$$;

create or replace function public.add_staff(p_email text, p_role text default 'staff')
returns void language plpgsql security definer set search_path = public as $$
declare v uuid;
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_role not in ('admin', 'staff') then raise exception 'invalid_role'; end if;
  select id into v from auth.users where lower(email) = lower(btrim(p_email));
  if v is null then raise exception 'user_not_found'; end if;
  insert into public.staff (user_id, role) values (v, p_role)
  on conflict (user_id) do update set role = excluded.role;
end;
$$;

create or replace function public.remove_staff(p_user uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'not_admin'; end if;
  if p_user = auth.uid() then raise exception 'cannot_remove_self'; end if;
  delete from public.staff where user_id = p_user;
end;
$$;

revoke all on function public.list_staff() from public;
revoke all on function public.add_staff(text, text) from public;
revoke all on function public.remove_staff(uuid) from public;
grant execute on function public.list_staff() to authenticated;
grant execute on function public.add_staff(text, text) to authenticated;
grant execute on function public.remove_staff(uuid) to authenticated;

-- realtime
do $$
begin
  begin alter publication supabase_realtime add table public.teachers; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.center_settings; exception when duplicate_object then null; end;
end $$;
