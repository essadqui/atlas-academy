-- Example class seed for Atlas Academy (4 rooms, weekday evening slots: 18:30–20:00 & 20:00–21:30)
insert into public.timetable_sessions
  (title, subject, level, room, teacher, day_of_week, start_time, end_time, capacity, enrolled, monthly_fee_mad, is_open)
values
  -- English (Mon / Wed)
  ('English A1 – Starter', 'English', 'A1', 'Room 1', 'TBD', 'Monday',    '18:30', '20:00', 12, 0, 350, true),
  ('English A2 – Elementary', 'English', 'A2', 'Room 1', 'TBD', 'Monday', '20:00', '21:30', 12, 0, 350, true),
  ('English B1 – Intermediate', 'English', 'B1', 'Room 1', 'TBD', 'Wednesday', '18:30', '20:00', 12, 0, 400, true),
  ('English B2 – Upper Int.', 'English', 'B2', 'Room 1', 'TBD', 'Wednesday', '20:00', '21:30', 12, 0, 400, true),

  -- French FLE (Tue / Thu)
  ('French A1 – Débutant', 'French', 'A1', 'Room 2', 'TBD', 'Tuesday',  '18:30', '20:00', 12, 0, 350, true),
  ('French A2 – Élémentaire', 'French', 'A2', 'Room 2', 'TBD', 'Tuesday', '20:00', '21:30', 12, 0, 350, true),
  ('French B1 – Intermédiaire', 'French', 'B1', 'Room 2', 'TBD', 'Thursday', '18:30', '20:00', 12, 0, 400, true),
  ('French B2 – Avancé', 'French', 'B2', 'Room 2', 'TBD', 'Thursday', '20:00', '21:30', 12, 0, 400, true),

  -- IT & AI (Fri)
  ('IT & AI Foundations', 'IT & AI', 'Beginner', 'Room 3', 'TBD', 'Friday', '18:30', '20:00', 10, 0, 450, true),
  ('AI Tools & Automation', 'IT & AI', 'Applied', 'Room 3', 'TBD', 'Friday', '20:00', '21:30', 10, 0, 450, true),

  -- Academic Tutoring (Mon–Thu)
  ('Math – Middle School', 'Math', 'Collège', 'Room 4', 'TBD', 'Monday',    '18:30', '20:00', 12, 0, 300, true),
  ('Physics – High School', 'Physics', 'Lycée', 'Room 4', 'TBD', 'Tuesday',  '18:30', '20:00', 12, 0, 350, true),
  ('SVT – High School', 'SVT', 'Lycée', 'Room 4', 'TBD', 'Wednesday', '18:30', '20:00', 12, 0, 350, true);
