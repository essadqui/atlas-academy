# Maamoura Language Centre – Full-stack SaaS (React + Supabase + Gemini on Vercel)

| Layer | Tech |
|---|---|
| UI | React 18, Vite, Tailwind CSS 3, Lucide icons, FR / AR (RTL) / EN |
| Database + Auth + Realtime | Supabase (PostgreSQL with Row Level Security) |
| AI grading | `api/placement-finish.js` – Vercel Serverless Function → Google Gemini `gemini-3.5-flash-lite` (override with `GEMINI_MODEL`) |
| Hosting | Vercel |

## Access model

| Route | Who | What |
|---|---|---|
| `/test` | **Everyone** (no login) | AI placement test, real open class groups, one-click enrollment |
| `/`, `/timetable`, `/students`, `/classes`, `/payments`, `/teachers`, `/reports`, `/settings` | **Staff only** | Everything else (settings and team management: admins only) |

Staff = a Supabase Auth user whose id is listed in `public.staff`. Anonymous visitors have **no direct table access**;
the placement test uses three validated `SECURITY DEFINER` functions (`list_open_sessions`, `save_placement_result`,
`enroll_student`). `enroll_student` inserts the student **and** increments `timetable_sessions.enrolled` in one transaction
(rejecting full groups). The database also refuses double-booked rooms/teachers via exclusion constraints.

## 1. Supabase setup (5 min)

1. Create a project at https://supabase.com.
2. **SQL Editor → New query**: paste and run `supabase/schema.sql`, then (optional demo data) `supabase/seed.sql`.
3. **Authentication → Providers → Email**: keep *Email* on, turn **Confirm email** off for staff you create manually,
   and **disable "Allow new users to sign up"** (Authentication → Sign In / Providers) so only invited staff exist.
4. **Authentication → Users → Add user** (your email + password), then run:
   ```sql
   insert into public.staff (user_id, role)
   select id, 'admin' from auth.users where email = 'you@your-school.ma';
   ```
5. **Project Settings → API**: copy the *Project URL* and the *anon public* key.

### Database updates (run in this order, once each, in the SQL Editor)
1. `supabase/schema.sql` – first install (already includes everything below for NEW projects)
2. `supabase/migration-001-student-seats.sql` – keeps class seat counts correct (existing projects only)
3. `supabase/migration-002-teachers-settings.sql` – Teachers, Settings and team management (existing projects only)
4. `supabase/migration-003-weekly-exercises.sql` – Weekly exercises (existing projects only)

## 2. Local development

```cmd
copy .env.example .env        :: then fill in the 3 values
npm ci
npm run dev                   :: UI only – http://localhost:5173
```

Without the AI function the placement test automatically falls back to a local estimate.
To run the real AI endpoint locally too:

```cmd
npm i -g vercel
vercel link
vercel env pull .env.local
vercel dev                    :: UI + /api/placement-finish
```

## 3. Deploy to Vercel

```cmd
npm i -g vercel
vercel login
vercel link
vercel env add VITE_SUPABASE_URL production
vercel env add VITE_SUPABASE_ANON_KEY production
vercel env add GEMINI_API_KEY production
vercel --prod
```

Also add the same three variables for the *Preview* environment if you use preview deployments.
After the first deploy, add your production URL in **Supabase → Authentication → URL Configuration → Site URL**.

## Scripts

| Command | Purpose |
|---|---|
| `npm run dev` | Vite dev server |
| `npm run dev:full` | `vercel dev` (UI + serverless API) |
| `npm run check:i18n` | Fails if FR/AR miss any key that EN has |
| `npm run build` | i18n check + production build into `dist/` |

## Project structure

```
api/placement-finish.js        Placement test: server-side scoring + Gemini grading of the writing
supabase/schema.sql           tables, RLS, RPC functions, realtime
supabase/seed.sql             optional demo data
src/lib/                      supabase client, auth, db layer, realtime hook, metrics, toasts, i18n context, router
src/components/               Login, Dashboard, Timetable, PlacementTest, modals, shells
src/i18n.js                   all FR / AR / EN strings (EN is the reference)
vercel.json                   SPA rewrites, security headers, CSP
```

## Weekly exercises (AI draft -> teacher approval -> WhatsApp)

**How it works**
1. **Sunday 18:00 (Morocco)** – a scheduled job asks Gemini for an exercise for every course that has students and saves it as a *draft*.
2. **During the week** – teachers open **Exercises**, read the draft, edit it if needed and press **Approve**.
3. **Monday 08:00** – a second scheduled job sends every *approved* exercise to each student on WhatsApp.
   The message contains a private link `https://YOUR-SITE/e/<token>` to a page showing only that exercise (no login, no answer key).
   Teachers can also press **Send now**, or **Send manually** (opens WhatsApp with the message ready) if WhatsApp automation is not set up.

A *course* = classes sharing the same title + language + level (e.g. both weekly "German B1" sessions get one exercise).

**One-time setup**
1. Run `supabase/migration-003-weekly-exercises.sql` in the Supabase SQL Editor.
2. Add these environment variables in Vercel (Settings > Environment Variables), then redeploy:
   `GEMINI_API_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `CRON_SECRET` (+ the four `WHATSAPP_*` ones for automatic sending). See `.env.example`.
3. WhatsApp Cloud API (Meta):
   - https://developers.facebook.com > create an app (type *Business*) > add the **WhatsApp** product.
   - Add and verify the phone number you want to send from. Copy its **Phone number ID** -> `WHATSAPP_PHONE_ID`.
   - Create a **System User** token with the `whatsapp_business_messaging` permission (permanent) -> `WHATSAPP_TOKEN`.
   - WhatsApp Manager > **Message templates** > create `weekly_exercise`, category *Utility*, language *French* (`fr`):
     - Body: `Bonjour {{1}}, votre exercice de la semaine pour {{2}} est prêt. Bon courage !`
     - Button: type *Visit website*, dynamic URL `https://YOUR-SITE.vercel.app/e/{{1}}`, text "Ouvrir l'exercice".
     - Wait for Meta's approval. Create the same template in other languages if you want, and set `WHATSAPP_TEMPLATE_LANG`.
   - Only message students who agreed to receive WhatsApp messages (add consent to your registration form). Meta charges per template message – check their current price list.
4. Vercel runs the two jobs from `vercel.json` (`crons`). On the Hobby plan jobs run once per schedule, within the scheduled hour.

**Endpoints** (all in `api/`): `exercises.js` (staff: status / generate / send), `cron-generate-exercises.js`, `cron-send-exercises.js`. Shared code is in `api/_lib/`.

## Student answers (migration 004)

Students open their private link `/e/<token>`, type an answer under each task and press **Send**.
They can edit and re-send until the teacher grades it. In **Exercises → course → Student answers** the teacher
reads the answers, gives a score out of 20 and a comment; the student sees both on the same link.
Run `supabase/migration-004-exercise-submissions.sql` once in the Supabase SQL Editor (after migration 003).

## Teacher logins and the notification bell (migration 005)

Run `supabase/migration-005-teacher-access.sql` once (after 003 and 004).
1. Supabase → Authentication → Users → **Add user** (the teacher's email and a password).
2. In the app: **Settings → Team → Role = Teacher**, pick the teacher record, add their email.
3. The teacher signs in and sees only the **Exercises** page for the classes where they are the teacher
   (name must match the Teachers page). No payments, reports, settings or other teachers' classes.

The bell in the top bar shows how many student answers are waiting for a grade (teachers: their own courses; office staff: all).

## Centre logo (migration 006)

Run `supabase/migration-006-center-logo.sql` once. Then **Settings → Centre profile → Upload logo** (admins only).
The logo is resized to 256 px and shown in the menu, the login page, the public level test and as the browser-tab icon.

## Attendance (migration 007)

Run `supabase/migration-007-attendance.sql` once. Then **Attendance** in the menu: choose a class and a date (only days the class actually meets, never the future), mark Present / Late / Absent, and save. Teachers see only their own classes. The AI assistant reads this data.

## MAAMOURA AI assistant (migration 008) – read-only

Run `supabase/migration-008-ai-assistant.sql` once (after 007). Then upload the `api` folder, `src` and `vercel.json` to GitHub.

- Needs `GEMINI_API_KEY` and `VITE_SUPABASE_ANON_KEY` in Vercel (already used elsewhere). It does **not** use the service-role key: the assistant runs with the signed-in user's own permissions, so a teacher can never read payments or other teachers' classes.
- It can only look things up (students, payments, unpaid fees, classes, attendance, exercise status, registrations). It cannot change data, send WhatsApp messages or run SQL. Money totals are computed by code, not by the AI.
- Each tool call is recorded in `ai_action_log` (append-only, readable by admins only).
- Optional `ASSISTANT_DAILY_LIMIT` (default 60 messages per user per 24 hours).
- If it shows an error banner, the banner says what to fix (key, quota, missing table, missing upload).

## Lesson log and exams (migration 009)

Run `supabase/migration-009-lessons-exams.sql` once (after 007 and 008), then upload `src`, `api`, `supabase`.

- **Lessons** page: for each class and class date, write the topic, what was covered and the homework. Teachers see only their own classes. When the weekly exercise is generated, the lessons of the last 3 weeks are sent to the AI so the exercise practises what was really taught (a focus typed by the teacher still takes priority).
- **Exams** page: create an exam for a class (type, date, maximum score), then enter each student's score or mark them absent. A score can never exceed the maximum; the database refuses it too.
- The AI assistant can now answer questions about exam results (averages, best/lowest, students below 50%, students whose last result dropped) and about what each class studied.

## Online live classes (migration 010)

Run `supabase/migration-010-online-classes.sql` once, then upload `src`, `api`, `supabase`.

In **Timetable → Add new session** choose *Online*: no room is needed (online classes never clash with room bookings; a teacher still cannot be in two classes at once), you keep the seat limit, and you can paste the Zoom / Google Meet / Teams link (must start with `https://`). Click the class to open the link or **Copy WhatsApp message** (title, day and time, link) and send it to the students yourself. The Classes page and the timetable show an *Online* badge, and the room filter has an *Online* option.

## Real placement test (migration 011)

Run `supabase/migration-011-placement-test.sql` once (after 010; it can be pasted whole, it is safe to run again), then upload `src`, `api`, `supabase`, `vercel.json`. `api/grade-placement.js` is replaced by `api/placement-finish.js` (delete the old file on GitHub).

- **160 questions** (English, French, German, Spanish): grammar, vocabulary and reading texts from A1 to C1. Each test draws 10 adaptive grammar/vocabulary questions (they get harder or easier with the answers) + one reading text with 2 questions, then a short writing task. About 15 minutes.
- **Answers stay on the server.** The correct answers live only in the database. The browser receives the question and the options, never the answer, and each answer is scored by the database. A student cannot read the answers in the page code, replay a question or fake a result (the old browser-side save function is closed).
- **Writing** is graded by Gemini together with the verified score. The AI can move the level by at most 2 steps from what the questions show. If Gemini is unavailable the level comes from the questions alone and the result is marked as an automatic estimate.
- **Result sheet:** *Print / save as PDF* and *Send result on WhatsApp* (opens a WhatsApp chat with the student's number and a ready message with the level, scores and the recommended classes). The recommended classes (open groups of the right language and level, with seats left and price) are shown on the result and enrol in one click.
- To add or fix questions, edit rows in `placement_questions` (Supabase > Table editor is blocked for the public; use the SQL Editor).

## Marketing and centre management (migration 012)

Run `supabase/migration-012-marketing-management.sql` once in the Supabase SQL Editor (safe to run again).

**Marketing** (admin + office staff)
- *Leads*: every enquiry with source, interest, status (new, contacted, trial, enrolled, lost), next follow-up and an activity log. People who finish the placement test become leads automatically; a student put in a class closes the lead with the same phone number.
- *Campaigns*: dates, channel, planned budget and goal. Spend = expenses linked to the campaign (admin only).
- *AI plan*: `POST /api/marketing-plan` builds a monthly plan from real numbers (leads, free seats, campaigns, and finances for the admin). Needs `GEMINI_API_KEY`. Limit: 10 plans per day (`MARKETING_PLAN_DAILY_LIMIT`).
- *Results*: leads, conversion and cost per student by source and by campaign.

**Centre management**
- *Finance* (admin only): income (payments received) vs expenses, profit per month, expenses by category.
- *Payroll* (admin only): hours come from the Lessons log × hourly rate. "Mark as paid" creates the salary expense (one per teacher per month).
- *Tasks* and *Rooms and equipment* (admin + office staff): to-do list with owner and due date; equipment list with condition and next check; weekly room usage from the timetable.

Teachers see none of these pages. The MAAMOURA AI assistant gained 4 read-only tools (marketing results, follow-ups, tasks and equipment, and — admin only — finance and payroll). `vercel.json` now lists `api/marketing-plan.js`, so upload both together.

## Placement test results (migration 013)

Run `supabase/migration-013-placement-results-detail.sql` once. Marketing > **Test results** lists everyone who took the placement test (name, phone, language, level, scores, feedback, writing sample) and, per person, which questions were right or wrong. The result itself was already stored; migration 013 only adds the per-question detail for office staff.

## Test builder (migration 014)

A page for teachers, office staff and the admin (menu: **Test builder**, route `/test-builder`) to write the placement test.

* **Run `supabase/migration-014-test-builder.sql` once in the Supabase SQL Editor** (after 011 and 013; never run 011 again afterwards). It also adds 12 starter C2 questions and creates the public `placement-audio` storage bucket for listening clips.
* The test is now **fixed, not adaptive**: every student gets the same number of grammar/vocabulary questions at each level A1 to C2, then the reading texts and listening clips you chose, then (optionally) a short writing task.
* **Level rule**: a student reaches a level when they score at least that level's pass mark (default A2 to B2 60 %, C1 65 %, C2 70 %) and have reached every level below. They get the highest level reached. Writing graded by AI can move the level by one step at most.
* Questions and answers stay in the database; the browser never receives the correct answer. Questions that students have already answered cannot be deleted, only disabled (this keeps old results readable).
* Scoring tab: questions per level (1 to 6), number of reading and listening texts, writing on or off, time limit, pass mark per level, and warnings when a level has too few questions. The Questions tab shows how many students got each question right and flags suspicious ones (needs at least 10 answers).
* Accuracy: a computer simulation (not real students) found the exact level for about 7 in 10 students with 3 questions per level and about 9 in 10 with 6. Write at least twice as many questions as each test uses, then check the Marketing, Test results tab and adjust.
* Test results now also show the listening score, the score per level and, for wrong answers, what the student chose and the right answer. Office staff and admin can delete a result (for example your own trial).
* Upload `src`, `api`, `supabase`, `vercel.json` and `README.md` together.

## Student progression page (migration 015)

Click a student's name (Students page, or the attendance sheet for teachers) to open `/student/<id>`.

* **Run `supabase/migration-015-student-progress.sql` once** in the Supabase SQL Editor. It starts recording each student's level changes (existing students count from their registration date) and adds the function that builds the page.
* Shows: level journey, placement tests (admin and office staff only), exam marks as a chart next to the class average, attendance by month, weekly exercises with grades, and payments (admin and office staff only).
* **Who sees what**: admin and office staff open any student. A teacher can only open students of their own classes, and never sees phone, payments or placement tests. This is enforced in the database, not only in the screen.
* **Print progress report** makes a one-page sheet for the parents (no phone, no money). **Send on WhatsApp** (staff only) opens a ready message with the main figures.
* Upload `src`, `supabase` and `README.md`.

## Student portal (migration 016)

Students open `https://<your-site>/me`, type the phone number they gave the centre, receive a 6-digit code on WhatsApp, and see their own progress page (level journey, exams, attendance, exercises and grades, fee balance and due date, placement tests, printable report). Brothers and sisters who share one phone number switch between children at the top.

* **Run `supabase/migration-016-student-portal.sql` once** (after 015). Upload `src`, `api`, `supabase`, `vercel.json`, `README.md` together.
* **WhatsApp template (needed)**: in Meta Business, create an **Authentication** message template named `student_login_code` (language French `fr`) with a "copy code" button, and wait for approval. If you use another name or language, set `WHATSAPP_OTP_TEMPLATE` and `WHATSAPP_OTP_LANG` in Vercel. `WHATSAPP_TOKEN` and `WHATSAPP_PHONE_ID` are the same variables as for the weekly exercises. No new secret is needed.
* Security: codes are stored hashed, valid 10 minutes, 5 tries, 3 codes per 15 minutes per number; unknown numbers get the same answer as known ones and nothing is sent. The session lasts 14 days and is signed with a key derived from the server-only service key. Students only ever see their own data (checked on the server).
* The "Send on WhatsApp" message that staff send from a student's page now ends with the link to this page.

## Student login with name and password (migration 017)

The first page now has two tabs: **Staff** and **Student**. A student types their full name and the password the centre gave them and lands on their own progress page (`/me`).

* **Run `supabase/migration-017-student-password.sql` once** (after 015 and 016). Upload `src`, `api`, `supabase`, `vercel.json`, `README.md` together.
* **Create the password**: open the student's page (click the name in Students) and click **Student password**. A strong password such as `k7mp-x4n2` is generated and shown **once**; copy it or send it on WhatsApp. Only a bcrypt hash is stored, so nobody (not even you) can read it again. **Reset password** makes a new one and the old one stops working. Only admin and office staff can do this; teachers cannot.
* Security: names are not secret, so the password is what protects the page. After 8 wrong tries for a name the name is locked for 15 minutes. Unknown names and wrong passwords get the same message. Inactive students cannot sign in. If two students have exactly the same name, the password decides who signs in. The session lasts 14 days.
* The phone number + WhatsApp code login (migration 016) still exists on `/me` as a second way in, but it needs an approved WhatsApp template. The name + password way needs nothing from Meta.

## Passwords for a whole class and changing your own password (migration 018)

* **Run `supabase/migration-018-passwords-bulk.sql` once** (after 017), then `notify pgrst, 'reload schema';`. Upload `src`, `api`, `supabase`, `vercel.json`, `README.md` together.
* **Students page → "Passwords for a class"** (admin and office staff, not teachers): choose a class (or all students), keep "Only students without a password" ticked, press Generate. The list appears **once**: Copy all, Print list (one slip per student, to cut out), or a WhatsApp link per student. Only a hash is stored, so a lost password cannot be shown again; reset it from the student page.
* **Student portal → "Change password"**: current password + new one twice (8+ characters, not only digits, not the name). Wrong attempts count toward the same 8-per-15-minutes lock as the sign-in.
