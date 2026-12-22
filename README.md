# Atlas Academy – Full-stack SaaS (React + Supabase + Gemini on Vercel)

| Layer | Tech |
|---|---|
| UI | React 18, Vite, Tailwind CSS 3, Lucide icons, FR / AR (RTL) / EN |
| Database + Auth + Realtime | Supabase (PostgreSQL with Row Level Security) |
| AI grading | `api/grade-placement.js` – Vercel Serverless Function → Google Gemini `gemini-2.5-flash` |
| Hosting | Vercel |

## Access model

| Route | Who | What |
|---|---|---|
| `/test` | **Everyone** (no login) | AI placement test, real open class groups, one-click enrollment |
| `/`, `/timetable` | **Staff only** | Dashboard, financial KPIs, payments, timetable |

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
vercel dev                    :: UI + /api/grade-placement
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
api/grade-placement.js        Gemini grader (server-side, strict JSON schema)
supabase/schema.sql           tables, RLS, RPC functions, realtime
supabase/seed.sql             optional demo data
src/lib/                      supabase client, auth, db layer, realtime hook, metrics, toasts, i18n context, router
src/components/               Login, Dashboard, Timetable, PlacementTest, modals, shells
src/i18n.js                   all FR / AR / EN strings (EN is the reference)
vercel.json                   SPA rewrites, security headers, CSP
```
