-- =====================================================================
--  Optional demo data (run AFTER schema.sql). Safe to skip in production.
-- =====================================================================

-- Timetable (no conflicts)
insert into public.timetable_sessions (id, title, track, level, teacher, room, day, start_min, dur_min, cap, enrolled, price_mad) values
 ('a0000000-0000-0000-0000-000000000001','German B1','German','B1','Karim Benali',1,0,540,90,16,14,650),
 ('a0000000-0000-0000-0000-000000000002','French Communication','French','B1','Nadia Fassi',2,0,540,90,14,12,600),
 ('a0000000-0000-0000-0000-000000000003','Web Dev Bootcamp','Web Dev',null,'Youssef Amrani',5,0,840,180,20,18,900),
 ('a0000000-0000-0000-0000-000000000004','English IELTS','English','B2','Sarah Mitchell',3,0,1080,90,12,12,700),
 ('a0000000-0000-0000-0000-000000000005','Spanish A2','Spanish','A2','Carlos Ruiz',4,1,600,90,14,9,550),
 ('a0000000-0000-0000-0000-000000000006','German A2','German','A2','Karim Benali',1,1,1080,90,16,11,600),
 ('a0000000-0000-0000-0000-000000000007','French DELF B2','French','B2','Imane Tazi',2,1,1080,90,12,10,700),
 ('a0000000-0000-0000-0000-000000000008','German B1','German','B1','Karim Benali',1,2,540,90,16,14,650),
 ('a0000000-0000-0000-0000-000000000009','French Communication','French','B1','Nadia Fassi',2,2,540,90,14,12,600),
 ('a0000000-0000-0000-0000-000000000010','English Business','English','B2','Sarah Mitchell',3,2,660,90,12,8,750),
 ('a0000000-0000-0000-0000-000000000011','Web Dev Bootcamp','Web Dev',null,'Youssef Amrani',5,2,1020,180,20,18,900),
 ('a0000000-0000-0000-0000-000000000012','Spanish A2','Spanish','A2','Carlos Ruiz',4,3,600,90,14,9,550),
 ('a0000000-0000-0000-0000-000000000013','English IELTS','English','B2','Sarah Mitchell',3,3,1080,90,12,12,700),
 ('a0000000-0000-0000-0000-000000000014','French DELF B2','French','B2','Imane Tazi',2,3,1080,90,12,10,700),
 ('a0000000-0000-0000-0000-000000000015','Web Dev Lab','Web Dev',null,'Youssef Amrani',6,4,840,120,20,15,900),
 ('a0000000-0000-0000-0000-000000000016','German A2','German','A2','Karim Benali',1,4,1080,90,16,11,600),
 ('a0000000-0000-0000-0000-000000000017','English Kids','English','A1','Sarah Mitchell',3,5,600,120,15,13,500),
 ('a0000000-0000-0000-0000-000000000018','German Intensive','German','B1','Karim Benali',1,5,600,180,16,15,800),
 ('a0000000-0000-0000-0000-000000000019','Spanish Conversation','Spanish','B1','Carlos Ruiz',4,5,840,90,14,7,550)
on conflict (id) do nothing;

-- Recent registrations (one of each payment status)
insert into public.students (id, full_name, phone, language, level, track, session_id, status, tuition_fee, due_date, source, registered_at) values
 ('b0000000-0000-0000-0000-000000000001','Yasmine El Idrissi','06 12 34 56 78','German','B1','German B1','a0000000-0000-0000-0000-000000000001','active',4800,current_date+20,'staff',now()-interval '2 days'),
 ('b0000000-0000-0000-0000-000000000002','Omar Benjelloun','06 61 22 33 44','Web Dev',null,'Web Dev','a0000000-0000-0000-0000-000000000003','active',9500,current_date+10,'staff',now()-interval '3 days'),
 ('b0000000-0000-0000-0000-000000000003','Salma Aït Taleb','06 70 11 22 33','French','B1','French B1','a0000000-0000-0000-0000-000000000002','active',3200,current_date+5,'placement_test',now()-interval '4 days'),
 ('b0000000-0000-0000-0000-000000000004','Mehdi Raji','06 55 44 33 22','English','B2','English B2','a0000000-0000-0000-0000-000000000004','pending',5400,current_date-6,'staff',now()-interval '16 days'),
 ('b0000000-0000-0000-0000-000000000005','Khadija Bouhssini','06 18 29 38 47','German','B1','German B1','a0000000-0000-0000-0000-000000000001','active',4800,current_date-2,'staff',now()-interval '18 days'),
 ('b0000000-0000-0000-0000-000000000006','Anas Lamrani','06 99 88 77 66','Web Dev',null,'Web Dev','a0000000-0000-0000-0000-000000000003','active',9500,current_date+25,'staff',now()-interval '6 days'),
 ('b0000000-0000-0000-0000-000000000007','Imane Zahraoui','06 41 52 63 74','Spanish','A2','Spanish A2','a0000000-0000-0000-0000-000000000005','pending',3600,current_date+9,'placement_test',now()-interval '1 day')
on conflict (id) do nothing;

insert into public.payments (student_id, amount, method, paid_at) values
 ('b0000000-0000-0000-0000-000000000001', 4800, 'transfer', now()-interval '2 days'),
 ('b0000000-0000-0000-0000-000000000002', 4750, 'cash',     now()-interval '3 days'),
 ('b0000000-0000-0000-0000-000000000003', 3200, 'card',     now()-interval '4 days'),
 ('b0000000-0000-0000-0000-000000000005', 2400, 'cash',     now()-interval '17 days'),
 ('b0000000-0000-0000-0000-000000000006', 9500, 'transfer', now()-interval '5 days');

-- Six months of history so the revenue chart has data
do $$
declare
  m int; k int; sid uuid; fee numeric; due date; paid numeric;
  names text[] := array['Hamza Ouazzani','Lina Berrada','Reda Chraibi','Meryem Alaoui','Ayoub Kettani','Sofia Benkirane','Zakaria Mouline','Nour El Fassi','Ilyas Tahiri','Hajar Slaoui'];
  langs text[] := array['German','French','English','Spanish','Web Dev'];
  fees  numeric[] := array[3600,4800,5400,3200,9500];
  i int;
begin
  if (select count(*) from public.students) > 12 then return; end if;
  perform setseed(0.42);
  for m in 1..5 loop
    for k in 1..8 loop
      sid  := gen_random_uuid();
      i    := 1 + floor(random() * 5)::int;
      fee  := fees[i];
      due  := (date_trunc('month', current_date) - make_interval(months => m) + interval '12 days')::date;
      paid := case when random() < 0.82 then fee when random() < 0.5 then round(fee * 0.5) else 0 end;
      insert into public.students (id, full_name, phone, language, level, track, status, tuition_fee, due_date, source, registered_at)
      values (sid, names[1 + (m * 8 + k) % 10], '06 ' || lpad((10000000 + m * 100 + k)::text, 8, '0'),
              langs[i], case when i < 5 then 'B1' end, langs[i] || case when i < 5 then ' B1' else '' end,
              'active', fee, due, 'staff', due - interval '20 days');
      if paid > 0 then
        insert into public.payments (student_id, amount, method, paid_at)
        values (sid, paid, (array['cash','card','transfer'])[1 + floor(random() * 3)::int], due - interval '3 days' + (k || ' hours')::interval);
      end if;
    end loop;
  end loop;
end $$;
