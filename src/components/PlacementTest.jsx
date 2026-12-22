import { useState, useEffect } from 'react';
import { Sparkles, User, Phone, ListChecks, Pencil, Timer, ArrowRight, X, Loader, Check, Brain, RotateCcw, CalendarDays, Clock, Users, Layers, AlertTriangle } from 'lucide-react';
import { Card } from './ui';
import { CEFR, LANGS, WPROMPT, TOTAL, pickQ, evaluate, mcqSummary } from '../placementData';
import { dayName, fmtTime } from '../timetableData';
import { useLang } from '../lib/lang';
import { useToast } from '../lib/toast';
import { isConfigured } from '../lib/supabase';
import { gradePlacement } from '../lib/api';
import { listOpenSessions, savePlacementResult, enrollStudent, errKind } from '../lib/db';

const FACT_ICONS = [ListChecks, Pencil, Timer];
const PHONE = /^\+?[0-9 ()-]{8,20}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const words = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0);
const slotKey = (g) => (g.day === 5 ? 'weekend' : g.start_min < 720 ? 'morning' : g.start_min < 1020 ? 'afternoon' : 'evening');

/** shown only when Supabase is not configured (local demo) */
const demoGroups = (est, language) => [
  { id: 'demo-0', title: language + ' ' + CEFR[est], level: CEFR[est], day: 0, start_min: 1110, dur_min: 90, seats_left: 4, price_mad: 500 + est * 50 },
  { id: 'demo-1', title: language + ' ' + CEFR[est], level: CEFR[est], day: 5, start_min: 600, dur_min: 120, seats_left: 7, price_mad: 500 + est * 50 },
  { id: 'demo-2', title: language + ' ' + CEFR[est], level: CEFR[est], day: 1, start_min: 570, dur_min: 90, seats_left: 2, price_mad: 500 + est * 50 }
];

function Field({ label, Icon, children }) {
  return (
    <label className="block">
      <span className="text-sm font-medium text-slate-700">{label}</span>
      <div className="relative mt-1.5">
        <Icon size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
        {children}
      </div>
    </label>
  );
}

function Bar({ label, value, on, tone }) {
  return (
    <div>
      <div className="mb-1.5 flex justify-between text-sm"><span className="font-medium text-slate-700">{label}</span><span className="font-semibold">{value}%</span></div>
      <div className="h-2.5 overflow-hidden rounded-full bg-slate-100"><div className={'h-full rounded-full transition-all duration-1000 ease-out ' + tone} style={{ width: on ? value + '%' : '0%' }}></div></div>
    </div>
  );
}

export default function PlacementTest({ staff = false, goDashboard }) {
  const { t, lang: ui, num } = useLang();
  const toast = useToast();
  const p = t.pt;
  const [stage, setStage] = useState('intro');
  const [code, setCode] = useState('en');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [L, setL] = useState(1);
  const [used, setUsed] = useState([]);
  const [asked, setAsked] = useState([]);
  const [cur, setCur] = useState(null);
  const [sel, setSel] = useState(null);
  const [text, setText] = useState('');
  const [left, setLeft] = useState(600);
  const [tick, setTick] = useState(0);
  const [on, setOn] = useState(false);
  const [res, setRes] = useState(null);
  const [groups, setGroups] = useState(null);      // null = still loading
  const [resultId, setResultId] = useState(null);
  const [busy, setBusy] = useState(null);
  const [done, setDone] = useState(null);
  const valid = name.trim().length >= 2 && PHONE.test(phone.trim());
  const lang = LANGS.find((l) => l.c === code);

  /* ---------- timers ---------- */
  useEffect(() => {
    if (stage !== 'quiz') return undefined;
    const id = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [stage]);
  useEffect(() => { if (stage === 'quiz' && left === 0) setStage('analyzing'); }, [left, stage]);

  /* ---------- AI grading (server-side Gemini) with automatic fallback ---------- */
  useEffect(() => {
    if (stage !== 'analyzing') return undefined;
    let alive = true;
    setTick(0);
    const timer = setInterval(() => setTick((x) => x + 1), 700);
    (async () => {
      const local = evaluate(asked, L, text);
      let out = { g: local.g, v: local.v, w: local.w, est: local.est, conf: 84 + local.est * 2, feedback: null, ai: false, fallback: false };
      const minWait = sleep(2300);
      if (words(text) >= 3) {
        const m = mcqSummary(asked, L);
        try {
          const r = await gradePlacement({ targetLanguage: lang.en, prompt: WPROMPT[code], studentResponse: text, mcqScore: m.score, mcqBreakdown: { grammar: m.grammar, vocabulary: m.vocabulary, ability: m.ability }, uiLanguage: ui });
          const est = CEFR.indexOf(r.cefrLevel);
          if (est < 0) throw new Error('bad_level');
          out = { g: r.grammarScore, v: r.vocabularyScore, w: r.writingScore, est, conf: r.confidence, feedback: r.feedbackNote, ai: true, fallback: false };
        } catch {
          out.fallback = true;
        }
      }
      await minWait;
      if (!alive) return;
      setRes(out);
      setStage('results');
    })();
    return () => { alive = false; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);

  /* ---------- results: animate bars, store the lead, load real open groups ---------- */
  const rank = (rows, est) => [...rows]
    .sort((a, b) => {
      const da = a.level ? Math.abs(CEFR.indexOf(a.level) - est) : 2;
      const db = b.level ? Math.abs(CEFR.indexOf(b.level) - est) : 2;
      return da - db || a.day - b.day || a.start_min - b.start_min;
    })
    .slice(0, 3);

  const loadGroups = async (est) => {
    try { setGroups(rank(await listOpenSessions(lang.en), est)); } catch { setGroups([]); toast.error(t.msg.loadError); }
  };

  useEffect(() => {
    setOn(false);
    if (stage !== 'results' || !res) return undefined;
    const id = setTimeout(() => setOn(true), 80);
    setGroups(null);
    setResultId(null);
    if (!isConfigured) {
      setGroups(demoGroups(res.est, lang.en));
    } else {
      const m = mcqSummary(asked, L);
      savePlacementResult({ name: name.trim(), phone: phone.trim(), language: lang.en, cefr: CEFR[res.est], confidence: res.conf, grammar: res.g, vocabulary: res.v, writing: res.w, mcq: m.score, feedback: res.feedback, sample: text.slice(0, 2000), ai: res.ai })
        .then(setResultId).catch(() => {});
      loadGroups(res.est);
    }
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, res]);

  /* ---------- actions ---------- */
  const start = () => {
    const q = pickQ(code, 1, [], 0);
    setL(1); setUsed([q.i]); setAsked([]); setText(''); setLeft(600); setSel(null); setDone(null); setRes(null); setCur(q); setStage('quiz');
  };

  const answer = (k) => {
    if (sel !== null || !cur || cur.writing) return;
    setSel(k);
    const ok = cur.opts[k].ok;
    const nA = [...asked, { lvl: cur.lvl, type: cur.type, ok }];
    const nL = Math.max(0, Math.min(4, L + (ok ? 1 : -1)));
    setAsked(nA); setL(nL);
    setTimeout(() => {
      setSel(null);
      if (nA.length >= TOTAL) { setCur({ writing: true }); return; }
      const q = pickQ(code, nL, used, nA.length);
      setUsed([...used, q.i]); setCur(q);
    }, 800);
  };

  /** inserts the student AND increments the seat count (one atomic DB function) */
  const enroll = async (g) => {
    if (busy) return;
    const key = g ? g.id : 'wait';
    setBusy(key);
    try {
      if (isConfigured) {
        await enrollStudent({ name: name.trim(), phone: phone.trim(), language: lang.en, level: CEFR[res.est], sessionId: g && !String(g.id).startsWith('demo') ? g.id : null, resultId });
      }
      setDone(key);
      toast.success(staff ? name.trim() + ' ' + p.ok : p.okPublic);
    } catch (e) {
      const k = errKind(e);
      if (k === 'full') { toast.error(p.full); loadGroups(res.est); }
      else if (k === 'already') toast.error(p.already);
      else toast.error(p.enrollError);
    } finally {
      setBusy(null);
    }
  };

  /* ================= INTRO ================= */
  if (stage === 'intro') {
    const inp = 'w-full rounded-lg border border-line bg-white py-2.5 ps-9 pe-3 text-sm outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:ring-4 focus:ring-brand/10';
    return (
      <div className="mx-auto max-w-2xl">
        <Card className="overflow-hidden">
          <div className="border-b border-line bg-gradient-to-br from-indigo-50 via-white to-white p-6 sm:p-8">
            <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand text-white shadow-sm shadow-brand/30"><Sparkles size={20} /></div>
            <h1 className="mt-4 text-2xl font-semibold tracking-tight">{p.title}</h1>
            <p className="mt-1 text-sm text-slate-500">{p.sub}</p>
          </div>
          <div className="space-y-6 p-6 sm:p-8">
            <div>
              <div className="text-sm font-medium text-slate-700">{p.pick}</div>
              <div className="mt-2 grid grid-cols-2 gap-3 sm:grid-cols-4">
                {LANGS.map((l) => (
                  <button key={l.c} onClick={() => setCode(l.c)} className={'rounded-xl border p-3 text-start transition-all hover:-translate-y-px hover:border-indigo-300 ' + (code === l.c ? 'border-brand bg-indigo-50 ring-2 ring-brand/20' : 'border-line bg-white')}>
                    <div className="text-2xl">{l.flag}</div>
                    <div className="mt-1 text-sm font-semibold">{p.langs[l.c]}</div>
                    <div className="text-xs text-slate-500">{l.nat}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label={p.nameL} Icon={User}><input value={name} onChange={(e) => setName(e.target.value)} placeholder={p.namePh} className={inp} /></Field>
              <Field label={p.phoneL} Icon={Phone}><input type="tel" dir="ltr" value={phone} onChange={(e) => setPhone(e.target.value)} placeholder={p.phonePh} className={inp + ' text-start'} /></Field>
            </div>
            <div className="flex flex-wrap gap-x-5 gap-y-2 text-xs font-medium text-slate-500">
              {p.facts.map((f, i) => { const FI = FACT_ICONS[i]; return <span key={i} className="flex items-center gap-1.5"><FI size={14} className="text-brand" />{f}</span>; })}
            </div>
            <button disabled={!valid} onClick={start} className={'flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition-all ' + (valid ? 'bg-brand text-white shadow-sm shadow-brand/30 hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md' : 'cursor-not-allowed bg-slate-100 text-slate-400')}>
              {p.start}<ArrowRight size={16} className="rtl:-scale-x-100" />
            </button>
          </div>
        </Card>
      </div>
    );
  }

  /* ================= QUIZ (full screen) ================= */
  if (stage === 'quiz' && cur) {
    const n = cur.writing ? TOTAL + 1 : asked.length + 1;
    const pct = ((n - 1) / (TOTAL + 1)) * 100;
    const mm = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
    const wc = words(text);
    return (
      <div className="fixed inset-0 z-[60] flex flex-col bg-canvas" dir={t.dir}>
        <div className="h-1.5 w-full bg-slate-200"><div className="h-full rounded-e-full bg-brand transition-all duration-500" style={{ width: pct + '%' }}></div></div>
        <div className="flex items-center justify-between px-4 py-4 sm:px-8">
          <button onClick={() => setStage('intro')} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-500 transition-colors hover:bg-white hover:text-ink"><X size={16} />{p.exit}</button>
          <span className="text-sm font-medium text-slate-500">{p.q} <b className="text-ink">{n}</b> {p.of} {TOTAL + 1}</span>
          <span className={'flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold tabular-nums ' + (left < 60 ? 'border-rose-200 bg-rose-50 text-rose-600' : 'border-line bg-white text-ink')}><Timer size={15} />{mm}</span>
        </div>
        <div className="flex flex-1 items-start justify-center overflow-y-auto px-4 pb-10 pt-4 sm:items-center sm:px-8">
          <div className="pop w-full max-w-xl" key={n}>
            {cur.writing ? (
              <>
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-2.5 py-1 text-xs font-semibold text-brand"><Pencil size={12} />{p.wTitle}</span>
                <h2 className="mt-4 text-xl font-semibold leading-snug sm:text-2xl" dir="ltr" lang={code}>{WPROMPT[code]}</h2>
                <textarea value={text} maxLength={1200} onChange={(e) => setText(e.target.value)} rows={6} dir="ltr" lang={code} className="mt-5 w-full resize-none rounded-xl border border-line bg-white p-4 text-base outline-none transition-all focus:border-brand focus:ring-4 focus:ring-brand/10"></textarea>
                <div className="mt-2 flex items-center justify-between text-xs text-slate-500"><span>{p.wHint}</span><span className="font-semibold text-ink">{wc} {p.words}</span></div>
                <button disabled={wc < 3} onClick={() => setStage('analyzing')} className={'mt-5 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition-all ' + (wc >= 3 ? 'bg-brand text-white shadow-sm shadow-brand/30 hover:bg-indigo-600' : 'cursor-not-allowed bg-slate-100 text-slate-400')}><Sparkles size={16} />{p.submit}</button>
              </>
            ) : (
              <>
                <span className={'inline-flex rounded-full px-2.5 py-1 text-xs font-semibold ' + (cur.type === 'g' ? 'bg-indigo-50 text-brand' : 'bg-violet-50 text-violet-700')}>{cur.type === 'g' ? p.grammar : p.vocab}</span>
                <h2 className="mt-4 text-xl font-semibold leading-snug sm:text-2xl" dir="ltr" lang={code}>{cur.prompt}</h2>
                <div className="mt-6 space-y-3" dir="ltr" lang={code}>
                  {cur.opts.map((o, k) => (
                    <button key={k} onClick={() => answer(k)} className={'flex w-full items-center gap-3 rounded-xl border p-4 text-start text-base font-medium transition-all ' + (sel === k ? 'border-brand bg-indigo-50 ring-2 ring-brand/20' : 'border-line bg-white hover:-translate-y-px hover:border-indigo-300 hover:shadow-sm')}>
                      <span className={'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ' + (sel === k ? 'bg-brand text-white' : 'bg-slate-100 text-slate-500')}>{'ABC'[k]}</span>{o.t}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    );
  }

  /* ================= ANALYZING ================= */
  if (stage === 'analyzing' || !res) {
    return (
      <div className="mx-auto max-w-md pt-10">
        <Card className="p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-indigo-50 text-brand"><Loader size={26} className="animate-spin" /></div>
          <h2 className="mt-5 text-lg font-semibold">{p.analyzing}</h2>
          <ul className="mt-6 space-y-3 text-start text-sm">
            {p.steps.map((s, i) => (
              <li key={i} className={'flex items-center gap-3 transition-opacity duration-500 ' + (tick > i ? 'opacity-100' : 'opacity-30')}>
                <span className={'flex h-5 w-5 items-center justify-center rounded-full ' + (tick > i ? 'bg-emerald-500 text-white' : 'bg-slate-200')}>{tick > i && <Check size={12} />}</span>{s}
              </li>
            ))}
          </ul>
        </Card>
      </div>
    );
  }

  /* ================= RESULTS ================= */
  const lvl = CEFR[res.est];
  const fb = res.feedback || (res.g >= res.v + 10 ? p.fbG : res.v >= res.g + 10 ? p.fbV : p.fbB);
  const range = (g) => fmtTime(g.start_min) + ' – ' + fmtTime(g.start_min + g.dur_min);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <Card className="overflow-hidden">
        <div className="grid lg:grid-cols-5">
          <div className="flex flex-col items-center justify-center gap-4 border-b border-line bg-gradient-to-br from-indigo-50 via-white to-violet-50 p-8 text-center lg:col-span-2 lg:border-b-0 lg:border-e">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">{p.resFor} {name.trim()}</span>
            <div className="pop flex h-32 w-32 flex-col items-center justify-center rounded-3xl bg-gradient-to-br from-brand to-violet-500 text-white shadow-xl shadow-brand/30"><span className="text-5xl font-bold tracking-tight">{lvl}</span></div>
            <div><div className="text-xl font-semibold">{p.lv[res.est]}</div><div className="mt-0.5 text-sm text-slate-500">{lang.flag} {p.langs[code]} · {p.est}</div></div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full bg-emerald-50 px-3 py-1 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20"><Brain size={13} />{p.conf} {res.conf}%</span>
              <span className={'rounded-full px-3 py-1 text-xs font-semibold ring-1 ring-inset ' + (res.ai ? 'bg-indigo-50 text-brand ring-brand/20' : 'bg-slate-100 text-slate-600 ring-slate-500/20')}>{res.ai ? p.aiBadge : p.localBadge}</span>
            </div>
          </div>
          <div className="space-y-5 p-6 sm:p-8 lg:col-span-3">
            <h2 className="text-base font-semibold">{p.brk}</h2>
            <Bar label={p.grammar} value={res.g} on={on} tone="bg-brand" />
            <Bar label={p.vocab} value={res.v} on={on} tone="bg-violet-500" />
            <Bar label={p.writing} value={res.w} on={on} tone="bg-sky-500" />
            <div className="rounded-xl border border-line bg-canvas p-4">
              <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles size={15} className="text-brand" />{p.fbT}</div>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{fb}</p>
            </div>
            {res.fallback && <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs font-medium text-amber-800"><AlertTriangle size={14} className="mt-0.5 shrink-0" />{p.aiNote}</div>}
          </div>
        </div>
      </Card>

      <div>
        <div className="flex flex-wrap items-end justify-between gap-2">
          <div><h2 className="text-lg font-semibold">{p.rec}</h2><p className="mt-0.5 text-sm text-slate-500">{p.recSub}</p></div>
          <button onClick={() => setStage('intro')} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium transition-colors hover:bg-slate-50"><RotateCcw size={13} />{p.retake}</button>
        </div>

        {done !== null && (
          <div className="pop mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800">
            <span className="flex items-center gap-2"><Check size={16} />{staff ? <><b>{name.trim()}</b> {p.ok}</> : p.okPublic}</span>
            {staff && <button onClick={goDashboard} className="rounded-lg bg-white px-3 py-1.5 text-xs font-semibold text-emerald-700 ring-1 ring-inset ring-emerald-600/20 transition-colors hover:bg-emerald-100">{p.toDash}</button>}
          </div>
        )}

        {groups === null ? (
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {[0, 1, 2].map((i) => <Card key={i} className="space-y-3 p-5"><div className="h-3 w-20 animate-pulse rounded bg-slate-200"></div><div className="h-6 w-32 animate-pulse rounded bg-slate-200"></div><div className="h-20 w-full animate-pulse rounded bg-slate-100"></div></Card>)}
          </div>
        ) : groups.length === 0 ? (
          <Card className="mt-4 flex flex-wrap items-center justify-between gap-4 p-5">
            <p className="max-w-md text-sm text-slate-600">{p.noGroups}</p>
            <button disabled={busy !== null || done !== null} onClick={() => enroll(null)} className={'inline-flex items-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ' + (done === 'wait' ? 'bg-emerald-500 text-white' : 'bg-brand text-white shadow-sm shadow-brand/30 hover:bg-indigo-600 disabled:opacity-60')}>
              {busy === 'wait' ? <><Loader size={16} className="animate-spin" />{p.enrolling}</> : done === 'wait' ? <><Check size={16} />{p.enrolled}</> : p.waitlist}
            </button>
          </Card>
        ) : (
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {groups.map((g, i) => (
              <Card key={g.id} className={'flex flex-col p-5 transition-all duration-200 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-indigo-500/5 ' + (i === 0 ? 'border-brand/40 ring-1 ring-brand/20' : '')}>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wide text-slate-500">{p.slots[slotKey(g)]}</span>
                  {i === 0 && <span className="rounded-full bg-indigo-50 px-2 py-0.5 text-xs font-semibold text-brand">{p.best}</span>}
                </div>
                <div className="mt-2 text-lg font-semibold">{g.title}</div>
                <div className="mt-3 space-y-2 text-sm text-slate-600">
                  <div className="flex items-center gap-2"><CalendarDays size={15} className="text-slate-400" />{dayName(t.locale, g.day)}</div>
                  <div className="flex items-center gap-2" dir="ltr"><Clock size={15} className="text-slate-400" />{range(g)}</div>
                  <div className="flex items-center gap-2"><Layers size={15} className="text-slate-400" />{p.levelWord} {g.level || '—'}</div>
                  <div className={'flex items-center gap-2 ' + (g.seats_left <= 2 ? 'font-medium text-amber-600' : '')}><Users size={15} className={g.seats_left <= 2 ? '' : 'text-slate-400'} />{g.seats_left} {p.seats}</div>
                </div>
                <div className="mt-4 flex items-baseline gap-1 border-t border-line pt-4"><span className="text-xl font-semibold">{num.format(g.price_mad)}</span><span className="text-xs text-slate-500">{p.month}</span></div>
                <button disabled={busy !== null || done !== null} onClick={() => enroll(g)} className={'mt-3 flex w-full items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ' + (done === g.id ? 'bg-emerald-500 text-white' : done !== null ? 'cursor-not-allowed bg-slate-100 text-slate-400' : 'bg-brand text-white shadow-sm shadow-brand/30 hover:bg-indigo-600 hover:shadow-md disabled:opacity-60')}>
                  {busy === g.id ? <><Loader size={16} className="animate-spin" />{p.enrolling}</> : done === g.id ? <><Check size={16} />{p.enrolled}</> : p.enroll}
                </button>
              </Card>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
