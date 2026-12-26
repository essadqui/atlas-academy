-- =====================================================================
--  Migration 010 – Online live classes (no room, optional meeting link)
--  Run once in Supabase > SQL Editor. Safe to run again.
-- =====================================================================
alter table public.timetable_sessions add column if not exists mode text not null default 'in_person';
alter table public.timetable_sessions add column if not exists meeting_url text;
alter table public.timetable_sessions alter column room drop not null;

alter table public.timetable_sessions drop constraint if exists session_mode_valid;
alter table public.timetable_sessions add constraint session_mode_valid check (mode in ('in_person', 'online'));

-- in-person = a room and no link; online = no room, and the link (if any) must be a plain https address
alter table public.timetable_sessions drop constraint if exists session_mode_rules;
alter table public.timetable_sessions add constraint session_mode_rules check (
  (mode = 'in_person' and room is not null and meeting_url is null)
  or (mode = 'online' and room is null and (meeting_url is null or (meeting_url ~ '^https://[^[:space:]<>"]+$' and char_length(meeting_url) between 12 and 500)))
);
-- the room double-booking rule ignores online classes (no room); the teacher double-booking rule still applies to them
