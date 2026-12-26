-- =====================================================================
--  Migration 012 – Marketing (leads, campaigns, AI plans, report) + Centre management
--  (expenses and profit, teacher payroll, staff tasks, equipment)
--  Run once in Supabase > SQL Editor (after migrations 005, 009 and 011). Safe to run again.
--
--  Who sees what
--    admin  : everything (including expenses, profit, teacher pay rates, payroll)
--    staff  : leads, campaigns, marketing plans/report, tasks, equipment (NOT money records)
--    teacher: none of these
-- =====================================================================

-- last 9 digits of a phone number: "0612345678" and "+212 612-345-678" give the same key
create or replace function public.phone_key(p text)
returns text language sql immutable as $$
  select nullif(right(regexp_replace(coalesce(p, ''), '\D', '', 'g'), 9), '');
$$;

-- ---------------------------------------------------------------- campaigns
create table if not exists public.campaigns (
  id             uuid primary key default gen_random_uuid(),
  name           text not null check (char_length(btrim(name)) between 1 and 120),
  channel        text not null check (channel in ('facebook', 'instagram', 'tiktok', 'whatsapp', 'google', 'flyers', 'radio', 'school_visit', 'referral', 'other')),
  start_date     date not null,
  end_date       date,
  budget_planned numeric(10, 2) not null default 0 check (budget_planned >= 0 and budget_planned <= 10000000),
  goal           text check (goal is null or char_length(goal) <= 300),
  status         text not null default 'planned' check (status in ('planned', 'running', 'done', 'cancelled')),
  notes          text check (notes is null or char_length(notes) <= 1000),
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  constraint campaign_dates check (end_date is null or end_date >= start_date)
);
create index if not exists campaigns_start_idx on public.campaigns (start_date desc);

-- ---------------------------------------------------------------- leads
create table if not exists public.leads (
  id             uuid primary key default gen_random_uuid(),
  full_name      text not null check (char_length(btrim(full_name)) between 2 and 100),
  phone          text check (phone is null or phone ~ '^\+?[0-9 ()-]{8,20}$'),
  phone_key      text generated always as (public.phone_key(phone)) stored,
  language       text check (language is null or language in ('German', 'French', 'English', 'Spanish', 'Web Dev')),
  level          text check (level is null or level in ('A1', 'A2', 'B1', 'B2', 'C1', 'C2')),
  source         text not null default 'other' check (source in ('facebook', 'instagram', 'tiktok', 'whatsapp', 'google', 'walk_in', 'referral', 'flyers', 'website', 'placement_test', 'other')),
  status         text not null default 'new' check (status in ('new', 'contacted', 'trial', 'enrolled', 'lost')),
  campaign_id    uuid references public.campaigns (id) on delete set null,
  student_id     uuid references public.students (id) on delete set null,
  notes          text check (notes is null or char_length(notes) <= 1000),
  lost_reason    text check (lost_reason is null or char_length(lost_reason) <= 200),
  next_follow_up date,
  enrolled_at    timestamptz,
  created_by     uuid default auth.uid() references auth.users (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists leads_status_idx on public.leads (status, next_follow_up);
create index if not exists leads_phone_key_idx on public.leads (phone_key);
create index if not exists leads_created_idx on public.leads (created_at desc);

create or replace function public.leads_normalise()
returns trigger language plpgsql set search_path = public as $$
begin
  new.full_name := btrim(new.full_name);
  new.updated_at := now();
  if new.status = 'enrolled' and new.enrolled_at is null then new.enrolled_at := now(); end if;
  if new.status <> 'enrolled' then new.enrolled_at := null; end if;
  if new.status <> 'lost' then new.lost_reason := null; end if;
  if new.status in ('enrolled', 'lost') then new.next_follow_up := null; end if;
  return new;
end;
$$;
drop trigger if exists leads_before on public.leads;
create trigger leads_before before insert or update on public.leads
  for each row execute function public.leads_normalise();

create table if not exists public.lead_notes (
  id         uuid primary key default gen_random_uuid(),
  lead_id    uuid not null references public.leads (id) on delete cascade,
  kind       text not null default 'note' check (kind in ('note', 'call', 'whatsapp', 'visit')),
  note       text not null check (char_length(btrim(note)) between 1 and 500),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists lead_notes_lead_idx on public.lead_notes (lead_id, created_at desc);

-- a student who is put into a class automatically closes the matching open lead (same phone number)
create or replace function public.link_lead_on_student()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.session_id is not null and public.phone_key(new.phone) is not null then
    update public.leads set status = 'enrolled', student_id = new.id
     where id = (select id from public.leads
                  where phone_key = public.phone_key(new.phone) and student_id is null and status <> 'enrolled'
                  order by created_at desc limit 1);
  end if;
  return new;
end;
$$;
drop trigger if exists students_link_lead on public.students;
create trigger students_link_lead after insert or update of session_id on public.students
  for each row execute function public.link_lead_on_student();

-- someone who finishes the online placement test becomes a lead (or moves an open lead to "trial")
-- this must NEVER break saving the placement result, so every error is swallowed
create or replace function public.lead_from_placement()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_key text := public.phone_key(new.phone); v_id uuid;
begin
  begin
    if v_key is not null then
      select id into v_id from public.leads where phone_key = v_key and status in ('new', 'contacted', 'trial') order by created_at desc limit 1;
    end if;
    if v_id is not null then
      update public.leads set status = 'trial', level = coalesce(level, new.cefr_level) where id = v_id and status in ('new', 'contacted');
    elsif not exists (select 1 from public.leads where phone_key = v_key and v_key is not null and status = 'enrolled') then
      insert into public.leads (full_name, phone, language, level, source, status, notes, next_follow_up)
      values (left(btrim(new.full_name), 100),
              case when new.phone ~ '^\+?[0-9 ()-]{8,20}$' then new.phone end,
              case when new.language in ('German', 'French', 'English', 'Spanish', 'Web Dev') then new.language end,
              new.cefr_level, 'placement_test', 'trial',
              'Placement test result: ' || new.cefr_level, (now() at time zone 'Africa/Casablanca')::date + 1);
    end if;
  exception when others then
    null;
  end;
  return new;
end;
$$;
drop trigger if exists placement_to_lead on public.placement_results;
create trigger placement_to_lead after insert on public.placement_results
  for each row execute function public.lead_from_placement();

-- ---------------------------------------------------------------- money (admin only)
create table if not exists public.expenses (
  id          uuid primary key default gen_random_uuid(),
  spent_on    date not null default ((now() at time zone 'Africa/Casablanca')::date),
  category    text not null check (category in ('rent', 'salaries', 'utilities', 'marketing', 'supplies', 'maintenance', 'equipment', 'taxes', 'other')),
  amount      numeric(10, 2) not null check (amount > 0 and amount <= 10000000),
  description text check (description is null or char_length(description) <= 200),
  campaign_id uuid references public.campaigns (id) on delete set null,
  teacher_id  uuid references public.teachers (id) on delete set null,
  pay_month   date check (pay_month is null or pay_month = date_trunc('month', pay_month)::date),
  created_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at  timestamptz not null default now(),
  constraint pay_month_is_salary check (pay_month is null or category = 'salaries')
);
create index if not exists expenses_date_idx on public.expenses (spent_on desc);
-- one salary payment per teacher per month
create unique index if not exists expenses_one_salary_per_month on public.expenses (teacher_id, pay_month) where pay_month is not null and teacher_id is not null;

create table if not exists public.teacher_rates (
  teacher_id  uuid primary key references public.teachers (id) on delete cascade,
  hourly_rate numeric(8, 2) not null default 0 check (hourly_rate >= 0 and hourly_rate <= 5000),
  updated_at  timestamptz not null default now()
);

-- ---------------------------------------------------------------- tasks, equipment, plans
create table if not exists public.tasks (
  id         uuid primary key default gen_random_uuid(),
  title      text not null check (char_length(btrim(title)) between 1 and 160),
  details    text check (details is null or char_length(details) <= 1000),
  owner      text check (owner is null or char_length(owner) <= 80),
  due_date   date,
  priority   text not null default 'normal' check (priority in ('low', 'normal', 'high')),
  status     text not null default 'open' check (status in ('open', 'done')),
  done_at    timestamptz,
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists tasks_status_idx on public.tasks (status, due_date);

create or replace function public.tasks_normalise()
returns trigger language plpgsql set search_path = public as $$
begin
  new.title := btrim(new.title);
  if new.status = 'done' and new.done_at is null then new.done_at := now(); end if;
  if new.status = 'open' then new.done_at := null; end if;
  return new;
end;
$$;
drop trigger if exists tasks_before on public.tasks;
create trigger tasks_before before insert or update on public.tasks
  for each row execute function public.tasks_normalise();

create table if not exists public.equipment_items (
  id         uuid primary key default gen_random_uuid(),
  name       text not null check (char_length(btrim(name)) between 1 and 120),
  category   text not null default 'other' check (category in ('furniture', 'electronics', 'books', 'teaching_aids', 'safety', 'other')),
  room       smallint check (room is null or room between 1 and 6),
  quantity   integer not null default 1 check (quantity between 1 and 10000),
  condition  text not null default 'good' check (condition in ('good', 'fair', 'needs_repair', 'broken')),
  next_check date,
  notes      text check (notes is null or char_length(notes) <= 300),
  created_by uuid default auth.uid() references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.marketing_plans (
  id           uuid primary key default gen_random_uuid(),
  title        text not null check (char_length(btrim(title)) between 1 and 140),
  period_month date,
  language     text not null default 'en' check (language in ('en', 'fr', 'ar')),
  content      text not null check (char_length(content) between 1 and 30000),
  inputs       jsonb,
  created_by   uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now()
);

-- ---------------------------------------------------------------- row level security
do $$
declare t text;
begin
  foreach t in array array['campaigns', 'leads', 'lead_notes', 'expenses', 'teacher_rates', 'tasks', 'equipment_items', 'marketing_plans'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('revoke all on public.%I from anon', t);
  end loop;
end $$;

-- office staff (admin + staff): marketing, tasks, equipment
drop policy if exists "staff full access" on public.campaigns;
create policy "staff full access" on public.campaigns for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff full access" on public.leads;
create policy "staff full access" on public.leads for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff read" on public.lead_notes;
create policy "staff read" on public.lead_notes for select to authenticated using (public.is_staff());
drop policy if exists "staff add" on public.lead_notes;
create policy "staff add" on public.lead_notes for insert to authenticated with check (public.is_staff());
drop policy if exists "staff full access" on public.tasks;
create policy "staff full access" on public.tasks for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff full access" on public.equipment_items;
create policy "staff full access" on public.equipment_items for all to authenticated using (public.is_staff()) with check (public.is_staff());
drop policy if exists "staff full access" on public.marketing_plans;
create policy "staff full access" on public.marketing_plans for all to authenticated using (public.is_staff()) with check (public.is_staff());

-- money: admin only
drop policy if exists "admin only" on public.expenses;
create policy "admin only" on public.expenses for all to authenticated using (public.is_admin()) with check (public.is_admin());
drop policy if exists "admin only" on public.teacher_rates;
create policy "admin only" on public.teacher_rates for all to authenticated using (public.is_admin()) with check (public.is_admin());

-- ---------------------------------------------------------------- payroll (admin only)
-- hours = duration of every class session for which the teacher logged a lesson in the month
create or replace function public.payroll_overview(p_month date)
returns table (teacher_id uuid, full_name text, hourly_rate numeric, lessons integer, hours numeric, amount numeric,
               paid boolean, paid_on date, paid_amount numeric)
language plpgsql stable security definer set search_path = public as $$
declare m date := date_trunc('month', coalesce(p_month, (now() at time zone 'Africa/Casablanca')::date))::date;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query
  select t.id, t.full_name, coalesce(r.hourly_rate, 0)::numeric,
         coalesce(l.n, 0)::integer, round(coalesce(l.mins, 0) / 60.0, 2),
         round(coalesce(l.mins, 0) / 60.0 * coalesce(r.hourly_rate, 0), 2),
         e.id is not null, e.spent_on, e.amount
    from public.teachers t
    left join public.teacher_rates r on r.teacher_id = t.id
    left join lateral (
      select count(*) as n, sum(s.dur_min) as mins
        from public.lesson_logs ll join public.timetable_sessions s on s.id = ll.session_id
       where s.teacher = t.full_name and ll.lesson_date >= m and ll.lesson_date < (m + interval '1 month')::date
    ) l on true
    left join public.expenses e on e.teacher_id = t.id and e.pay_month = m
   where t.active or coalesce(l.n, 0) > 0 or e.id is not null
   order by t.full_name;
end;
$$;

create or replace function public.pay_teacher(p_teacher uuid, p_month date)
returns uuid language plpgsql security definer set search_path = public as $$
declare m date := date_trunc('month', p_month)::date; v_row record; v_id uuid;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  if m > date_trunc('month', (now() at time zone 'Africa/Casablanca')::date)::date then raise exception 'future_month'; end if;
  select * into v_row from public.payroll_overview(m) where teacher_id = p_teacher;
  if not found then raise exception 'teacher_not_found'; end if;
  if v_row.paid then raise exception 'already_paid'; end if;
  if v_row.amount <= 0 then raise exception 'nothing_to_pay'; end if;
  insert into public.expenses (category, amount, description, teacher_id, pay_month)
  values ('salaries', v_row.amount, 'Salary ' || v_row.full_name || ' ' || to_char(m, 'YYYY-MM') || ' (' || v_row.hours || ' h)', p_teacher, m)
  returning id into v_id;
  return v_id;
end;
$$;

-- money in (payments received) vs money out (expenses), per month – cash basis
create or replace function public.finance_monthly(p_months integer default 12)
returns table (month date, income numeric, expenses numeric, profit numeric)
language plpgsql stable security definer set search_path = public as $$
declare n integer := least(greatest(coalesce(p_months, 12), 1), 36);
        first_m date := (date_trunc('month', (now() at time zone 'Africa/Casablanca')::date) - ((n - 1) || ' months')::interval)::date;
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query
  select g.m::date,
         coalesce((select sum(p.amount) from public.payments p where date_trunc('month', p.paid_at at time zone 'Africa/Casablanca')::date = g.m::date), 0),
         coalesce((select sum(e.amount) from public.expenses e where date_trunc('month', e.spent_on)::date = g.m::date), 0),
         coalesce((select sum(p.amount) from public.payments p where date_trunc('month', p.paid_at at time zone 'Africa/Casablanca')::date = g.m::date), 0)
         - coalesce((select sum(e.amount) from public.expenses e where date_trunc('month', e.spent_on)::date = g.m::date), 0)
    from generate_series(first_m, date_trunc('month', (now() at time zone 'Africa/Casablanca')::date)::date, interval '1 month') as g(m)
   order by 1;
end;
$$;

create or replace function public.finance_breakdown(p_from date, p_to date)
returns table (category text, total numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not public.is_admin() then raise exception 'forbidden'; end if;
  return query select e.category, sum(e.amount) from public.expenses e where e.spent_on between p_from and p_to group by e.category order by 2 desc;
end;
$$;

-- ---------------------------------------------------------------- marketing report (office staff)
-- leads are counted by the day they were created; "enrolled" = how many of those became students
-- money columns are filled only for admins
create or replace function public.marketing_report(p_from date, p_to date)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare v jsonb; adm boolean := public.is_admin(); today date := (now() at time zone 'Africa/Casablanca')::date;
begin
  if not public.is_staff() then raise exception 'forbidden'; end if;
  if p_from is null or p_to is null or p_from > p_to then raise exception 'invalid_period'; end if;
  with l as (
    select * from public.leads where (created_at at time zone 'Africa/Casablanca')::date between p_from and p_to
  ), tot as (
    select count(*) n, count(*) filter (where status = 'enrolled') enrolled, count(*) filter (where status = 'lost') lost,
           count(*) filter (where status in ('new', 'contacted', 'trial')) open_n,
           round(avg(extract(epoch from (enrolled_at - created_at)) / 86400.0) filter (where status = 'enrolled')::numeric, 1) days_to_enrol
      from l
  ), src as (
    select source, count(*) leads, count(*) filter (where status = 'enrolled') enrolled from l group by source
  ), cam as (
    select c.id, c.name, c.channel, c.status, c.start_date, c.end_date, c.budget_planned,
           case when adm then (select coalesce(sum(e.amount), 0) from public.expenses e where e.campaign_id = c.id) end spent,
           (select count(*) from l where l.campaign_id = c.id) leads,
           (select count(*) from l where l.campaign_id = c.id and l.status = 'enrolled') enrolled
      from public.campaigns c where c.start_date <= p_to and coalesce(c.end_date, c.start_date) >= p_from
  )
  select jsonb_build_object(
    'period', jsonb_build_object('from', p_from, 'to', p_to),
    'totals', (select jsonb_build_object('leads', n, 'enrolled', enrolled, 'lost', lost, 'open', open_n,
               'conversion_pct', case when n > 0 then round(enrolled * 100.0 / n, 1) end, 'avg_days_to_enrol', days_to_enrol) from tot),
    'by_source', coalesce((select jsonb_agg(jsonb_build_object('source', source, 'leads', leads, 'enrolled', enrolled,
               'conversion_pct', round(enrolled * 100.0 / leads, 1)) order by leads desc) from src), '[]'::jsonb),
    'by_campaign', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'name', name, 'channel', channel, 'status', status,
               'budget_planned', budget_planned, 'spent', spent, 'leads', leads, 'enrolled', enrolled,
               'cost_per_lead', case when spent is not null and leads > 0 then round(spent / leads, 2) end,
               'cost_per_enrolled', case when spent is not null and enrolled > 0 then round(spent / enrolled, 2) end) order by start_date desc) from cam), '[]'::jsonb),
    'follow_ups_overdue', (select count(*) from public.leads where status in ('new', 'contacted', 'trial') and next_follow_up < today),
    'follow_ups_today', (select count(*) from public.leads where status in ('new', 'contacted', 'trial') and next_follow_up = today),
    'money_visible', adm
  ) into v;
  return v;
end;
$$;

-- ---------------------------------------------------------------- function privileges
-- Supabase lets anon run new functions by default: close that, then open only what each function needs.
revoke all on function public.phone_key(text) from public, anon;
grant execute on function public.phone_key(text) to authenticated, service_role;
revoke all on function public.leads_normalise(), public.tasks_normalise(), public.link_lead_on_student(), public.lead_from_placement() from public, anon, authenticated;
revoke all on function public.payroll_overview(date), public.pay_teacher(uuid, date), public.finance_monthly(integer), public.finance_breakdown(date, date), public.marketing_report(date, date) from public, anon;
grant execute on function public.payroll_overview(date), public.pay_teacher(uuid, date), public.finance_monthly(integer), public.finance_breakdown(date, date), public.marketing_report(date, date) to authenticated;

-- ---------------------------------------------------------------- realtime
do $$ begin
  begin alter publication supabase_realtime add table public.leads;           exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.campaigns;       exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.expenses;        exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.tasks;           exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.equipment_items; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.marketing_plans; exception when duplicate_object then null; end;
exception when undefined_object then null;
end $$;
