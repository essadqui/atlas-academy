-- =====================================================================
--  Migration 006 – Centre logo (editable in Settings)
--  Run once in Supabase > SQL Editor. Safe to run again.
--  The logo is stored as a small image inside center_settings (no Storage setup needed).
-- =====================================================================
alter table public.center_settings add column if not exists logo text;
alter table public.center_settings drop constraint if exists center_logo_ok;
alter table public.center_settings add constraint center_logo_ok
  check (logo is null or (logo like 'data:image/png;base64,%' or logo like 'data:image/webp;base64,%' or logo like 'data:image/jpeg;base64,%') and char_length(logo) <= 200000);

-- name + city + logo, readable by anyone (login page, public placement test)
drop function if exists public.get_center_profile();
create or replace function public.get_center_profile()
returns table (name text, city text, logo text)
language sql stable security definer set search_path = public as $$
  select c.name, c.city, c.logo from public.center_settings c where c.id = 1;
$$;
revoke all on function public.get_center_profile() from public;
grant execute on function public.get_center_profile() to anon, authenticated;
