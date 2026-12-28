import { useState, useEffect } from 'react';
import { Sparkles, User, Phone, ListChecks, Pencil, Timer, ArrowRight, X, Loader, Check, Brain, RotateCcw, CalendarDays, Clock, Users, Layers, AlertTriangle, BookOpen, Printer, MessageCircle, Headphones } from 'lucide-react';
import { Card } from './ui';
import { CEFR, LANGS, WPROMPT } from '../placementData';
import { dayName, fmtTime } from '../timetableData';
import { useLang } from '../lib/lang';
import { useToast } from '../lib/toast';
import { isConfigured } from '../lib/supabase';
import { useCenter } from '../lib/center';
import { listOpenSessions, enrollStudent, errKind, placementStart, placementAnswer, finishPlacement, placementAudioUrl } from '../lib/db';

const FACT_ICONS = [ListChecks, Pencil, Timer];
const PHONE = /^\+?[0-9 ()-]{8,20}$/;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const words = (s) => (s.trim() ? s.trim().split(/\s+/).length : 0);
/** wa.me needs the number with country code and digits only (Moroccan local numbers start with 0) */
const waNumber = (raw) => { let d = String(raw).replace(/[^0-9+]/g, ''); if (d.startsWith('+')) return d.slice(1); if (d.startsWith('00')) return d.slice(2); if (d.startsWith('0') && d.length === 10) return '212' + d.slice(1); return d; };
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
  const center = useCenter();
  const p = t.pt;
  const [stage, setStage] = useState('intro');
  const [code, setCode] = useState('en');
  const [name, setName] = useState('');
  const [phone, setPhone] = useState('');
  const [sid, setSid] = useState(null);          // server-side test session
  const [cur, setCur] = useState(null);          // current question from the server, or { writing: true }
  const [pos, setPos] = useState(0);
  const [total, setTotal] = useState(12);
  const [writingOn, setWritingOn] = useState(true);
  const [sel, setSel] = useState(null);
  const [text, setText] = useState('');
  const [left, setLeft] = useState(900);
  const [tick, setTick] = useState(0);
  const [attempt, setAttempt] = useState(0);
  const [on, setOn] = useState(false);
  const [res, setRes] = useState(null);
  const [groups, setGroups] = useState(null);      // null = still loading
  const [resultId, setResultId] = useState(null);
  const [busy, setBusy] = useState(null);
  const [done, setDone] = useState(null);
  const [err, setErr] = useState(null);
  const [starting, setStarting] = useState(false);
  const valid = name.trim().length >= 2 && PHONE.test(phone.trim());
  const lang = LANGS.find((l) => l.c === code);

  const explain = (e) => {
    const m = String(e?.message || '') + ' ' + String(e?.code || '');
    if (/busy/.test(m)) return p.errBusy;
    if (/expired|session_closed/.test(m)) return p.errExpired;
    if (/no_questions/.test(m)) return p.errNoQuestions;
    if (/migration_missing|does not exist|schema cache|PGRST202|42883|42P01/.test(m)) return p.errMigration;
    if (/server_not_configured|server_key_invalid/.test(m)) return p.errServer;
    return p.errGeneric;
  };

  /* ---------- timer (covers the questions and the writing) ---------- */
  useEffect(() => {
    if (stage !== 'quiz') return undefined;
    const id = setInterval(() => setLeft((s) => Math.max(0, s - 1)), 1000);
    return () => clearInterval(id);
  }, [stage]);
  useEffect(() => {
    if (stage === 'quiz' && left === 0) {
      if (cur?.writing) setStage('analyzing');
      else { setErr(p.errTime); setStage('intro'); }
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [left, stage]);

  /* ---------- finish: the SERVER scores the answers, grades the writing (Gemini) and stores the result ---------- */
  useEffect(() => {
    if (stage !== 'analyzing') return undefined;
    let alive = true;
    setTick(0);
    const timer = setInterval(() => setTick((x) => x + 1), 700);
    (async () => {
      const minWait = sleep(2300);
      try {
        const r = await finishPlacement({ sessionId: sid, name: name.trim(), phone: phone.trim(), text, uiLanguage: ui });
        await minWait;
        if (!alive) return;
        setResultId(r.resultId);
        setRes({ est: r.levelIndex, g: r.grammar, v: r.vocabulary, rd: r.reading, ls: r.listening, w: r.writing, conf: r.confidence, feedback: r.feedback, ai: r.ai, fallback: writingOn && words(text) >= 3 && !r.ai });
        setStage('results');
      } catch (e) {
        await minWait;
        if (!alive) return;
        setErr(explain(e));
        setStage('retry');
      }
    })();
    return () => { alive = false; clearInterval(timer); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, attempt]);

  /* ---------- results: animate bars and load the real open groups ---------- */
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
    if (!isConfigured) setGroups(demoGroups(res.est, lang.en));
    else loadGroups(res.est);
    return () => clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage, res]);

  /* ---------- actions ---------- */
  const start = async () => {
    if (starting) return;
    setErr(null); setStarting(true);
    try {
      const r = await placementStart(code);
      setSid(r.session); setCur(r.question); setTotal(r.total || r.question.total); setWritingOn(r.writing !== false); setPos(0);
      setText(''); setLeft((r.minutes || 20) * 60); setSel(null); setDone(null); setRes(null); setResultId(null);
      setStage('quiz');
    } catch (e) { setErr(explain(e)); } finally { setStarting(false); }
  };

  const answer = async (k) => {
    if (sel !== null || !cur || cur.writing) return;
    setSel(k);
    try {
      const [r] = await Promise.all([placementAnswer(sid, cur.id, cur.options[k].i), sleep(650)]);
      setSel(null);
      if (r.done) { if (writingOn) { setPos(total); setCur({ writing: true }); } else setStage('analyzing'); } else { setPos(r.question.position); setCur(r.question); }
    } catch (e) { setSel(null); setErr(explain(e)); setStage('intro'); }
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

  /** result sheet: a ready WhatsApp message (opens a chat with the student's own number) and a print/PDF view */
  /** only the parts this test really had (no listening clip or no writing = no bar) */
  const parts = () => [[p.grammar, res.g, 'bg-brand'], [p.vocab, res.v, 'bg-violet-500'], [p.reading, res.rd, 'bg-teal-500'], [p.listening, res.ls, 'bg-amber-500'], [p.writing, res.w, 'bg-sky-500']].filter((x) => x[1] != null);
  const sheetText = () => {
    const lines = [p.shareHead.replace('{centre}', center.name), '', p.shareLine.replace('{name}', name.trim()).replace('{lang}', p.langs[code]).replace('{level}', CEFR[res.est]),
      parts().map(([k, v]) => `${k} ${v}%`).join(' · ')];
    if (groups && groups.length) { lines.push('', p.shareClasses); groups.forEach((g) => lines.push(`• ${g.title} — ${dayName(t.locale, g.day)} ${fmtTime(g.start_min)}–${fmtTime(g.start_min + g.dur_min)} — ${num.format(g.price_mad)} ${p.month}`)); }
    return lines.join('\n');
  };
  const whatsapp = () => window.open('https://wa.me/' + waNumber(phone) + '?text=' + encodeURIComponent(sheetText()), '_blank', 'noopener,noreferrer');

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
            {err && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{err}</div>}
            <button disabled={!valid || starting} onClick={start} className={'flex w-full items-center justify-center gap-2 rounded-lg px-4 py-3 text-sm font-semibold transition-all ' + (valid && !starting ? 'bg-brand text-white shadow-sm shadow-brand/30 hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md' : 'cursor-not-allowed bg-slate-100 text-slate-400')}>
              {starting ? <Loader size={16} className="animate-spin" /> : <>{p.start}<ArrowRight size={16} className="rtl:-scale-x-100" /></>}
            </button>
          </div>
        </Card>
      </div>
    );
  }


  /* ================= QUIZ (full screen) ================= */
  if (stage === 'quiz' && cur) {
    const all = total + (writingOn ? 1 : 0);
    const n = cur.writing ? total + 1 : pos + 1;
    const pct = ((n - 1) / all) * 100;
    const mm = String(Math.floor(left / 60)).padStart(2, '0') + ':' + String(left % 60).padStart(2, '0');
    const wc = words(text);
    const kindTone = { g: 'bg-indigo-50 text-brand', v: 'bg-violet-50 text-violet-700', r: 'bg-sky-50 text-sky-700', l: 'bg-amber-50 text-amber-700' };
    const kindLabel = { g: p.grammar, v: p.vocab, r: p.reading, l: p.listening };
    return (
      <div className="fixed inset-0 z-[60] flex flex-col bg-canvas" dir={t.dir}>
        <div className="h-1.5 w-full bg-slate-200"><div className="h-full rounded-e-full bg-brand transition-all duration-500" style={{ width: pct + '%' }}></div></div>
        <div className="flex items-center justify-between px-4 py-4 sm:px-8">
          <button onClick={() => setStage('intro')} className="flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-sm font-medium text-slate-500 transition-colors hover:bg-white hover:text-ink"><X size={16} />{p.exit}</button>
          <span className="text-sm font-medium text-slate-500">{p.q} <b className="text-ink">{n}</b> {p.of} {all}</span>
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
                <button onClick={() => setStage('analyzing')} className="mt-5 flex w-full items-center justify-center gap-2 rounded-lg bg-brand px-4 py-3 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-all hover:-translate-y-px hover:bg-indigo-600">
                  {p.finish}<ArrowRight size={16} className="rtl:-scale-x-100" />
                </button>
              </>
            ) : (
              <>
                <span className={'inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-semibold ' + kindTone[cur.kind]}>{cur.kind === 'r' && <BookOpen size={12} />}{cur.kind === 'l' && <Headphones size={12} />}{kindLabel[cur.kind]}</span>
                {cur.kind === 'l' && cur.audio && <div className="mt-4 rounded-xl border border-line bg-white p-4"><p className="mb-2 text-sm text-slate-500">{p.listenHint}</p><audio key={cur.id} controls preload="auto" src={placementAudioUrl(cur.audio)} className="w-full" /></div>}
                {cur.passage && <div className="mt-4 rounded-xl border border-line bg-white p-4 text-[15px] leading-7 text-slate-700" dir="ltr" lang={code}>{cur.passage}</div>}
                <h2 className="mt-4 text-xl font-semibold leading-snug sm:text-2xl" dir="ltr" lang={code}>{cur.prompt}</h2>
                <div className="mt-6 space-y-3" dir="ltr" lang={code}>
                  {cur.options.map((o, k) => (
                    <button key={o.i} disabled={sel !== null} onClick={() => answer(k)} className={'flex w-full items-center gap-3 rounded-xl border p-4 text-start text-base font-medium transition-all ' + (sel === k ? 'border-brand bg-indigo-50 ring-2 ring-brand/20' : 'border-line bg-white hover:border-indigo-300 hover:bg-indigo-50/40')}>
                      <span className={'flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-xs font-semibold ' + (sel === k ? 'bg-brand text-white' : 'bg-slate-100 text-slate-500')}>{'ABCDE'[k]}</span>{o.t}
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

  /* ================= GRADING FAILED (the answers are safe on the server; retry) ================= */
  if (stage === 'retry') {
    return (
      <div className="mx-auto max-w-md pt-10">
        <Card className="p-8 text-center">
          <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-rose-50 text-rose-600"><AlertTriangle size={26} /></div>
          <p className="mt-5 text-sm text-slate-700" role="alert">{err}</p>
          <button onClick={() => { setErr(null); setAttempt((a) => a + 1); setStage('analyzing'); }} className="mt-6 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-600"><RotateCcw size={15} />{p.retry}</button>
        </Card>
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
  const fb = res.feedback || (res.g != null && res.v != null && res.g >= res.v + 10 ? p.fbG : res.g != null && res.v != null && res.v >= res.g + 10 ? p.fbV : p.fbB);
  const today = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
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
            {parts().map(([k, v, tone]) => <Bar key={k} label={k} value={v} on={on} tone={tone} />)}
            <div className="rounded-xl border border-line bg-canvas p-4">
              <div className="flex items-center gap-2 text-sm font-semibold"><Sparkles size={15} className="text-brand" />{p.fbT}</div>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-600">{fb}</p>
            </div>
            <div className="flex flex-wrap gap-2 print:hidden">
              <button onClick={() => window.print()} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium transition-colors hover:bg-slate-50"><Printer size={15} />{p.printSheet}</button>
              <button onClick={whatsapp} className="inline-flex items-center gap-2 rounded-lg bg-emerald-600 px-3 py-2 text-sm font-semibold text-white transition-colors hover:bg-emerald-700"><MessageCircle size={15} />{p.whatsappSheet}</button>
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

      <div className="print-only" aria-hidden="true">
        <h1 style={{ fontSize: 22, fontWeight: 700 }}>{center.name}</h1>
        <p style={{ color: '#475569', marginTop: 2 }}>{p.sheetTitle} · {today}</p>
        <hr style={{ margin: '14px 0' }} />
        <p style={{ fontSize: 18 }}><b>{name.trim()}</b> — {p.langs[code]}</p>
        <p style={{ fontSize: 40, fontWeight: 700, margin: '10px 0' }}>{CEFR[res.est]} <span style={{ fontSize: 18, fontWeight: 500 }}>{p.lv[res.est]}</span></p>
        <table style={{ borderCollapse: 'collapse', width: '100%', margin: '8px 0 14px' }}><tbody>
          {parts().map(([k, v]) => (<tr key={k}><td style={{ padding: '6px 0', width: '40%' }}>{k}</td><td style={{ padding: '6px 0', fontWeight: 600 }}>{v}%</td></tr>))}
        </tbody></table>
        <p style={{ lineHeight: 1.6 }}>{fb}</p>
        {groups && groups.length > 0 && (<><h2 style={{ fontSize: 16, fontWeight: 700, marginTop: 18 }}>{p.shareClasses}</h2><ul style={{ marginTop: 6, paddingInlineStart: 18 }}>{groups.map((g) => <li key={g.id}>{g.title} — {dayName(t.locale, g.day)} {range(g)} — {num.format(g.price_mad)} {p.month}</li>)}</ul></>)}
      </div>
    </div>
  );
}
