-- =====================================================================
--  Migration 013 – let office staff see which placement-test questions each person got right or wrong
--  Run once in Supabase > SQL Editor (after migration 011). Safe to run again.
--  The person's name, phone, level and scores were already stored in placement_results; this only adds the per-question detail.
-- =====================================================================
create or replace function public.placement_result_detail(p_result uuid)
returns table (pos integer, lvl smallint, kind text, prompt text, correct boolean)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  return query
  select a.position, a.level, a.kind, q.prompt, a.correct
    from public.placement_sessions s
    join public.placement_answers a on a.session_id = s.id
    join public.placement_questions q on q.id = a.question_id
   where s.result_id = p_result
   order by a.position;
end;
$$;
revoke all on function public.placement_result_detail(uuid) from public, anon;
grant execute on function public.placement_result_detail(uuid) to authenticated;
