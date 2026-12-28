import { useCallback, useMemo, useState, useEffect } from 'react';
import { KeyRound, Copy, Loader, ArrowLeft, Printer, MessageCircle, TrendingUp, TrendingDown, Minus, Check, AlertTriangle } from 'lucide-react';
import { Card, Skeleton } from './ui';
import { LoadError, btnGhost, btnPrimary, isMissing } from './formKit';
import { useToast } from '../lib/toast';
import { useLive } from '../lib/useLive';
import { studentProgress, setStudentPassword, studentPasswordInfo } from '../lib/db';
import { navigate } from '../lib/router';
import { toWhatsAppNumber } from '../lib/phone';
import { useLang } from '../lib/lang';
import { useCenter } from '../lib/center';
import { dayName, fmtTime } from '../timetableData';

const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const mean = (a) => (a.length ? Math.round(a.reduce((x, y) => x + y, 0) / a.length) : null);

/** exam line chart: the student's % per exam, with the class average dashed */
function ExamChart({ rows, a }) {
  const pts = rows.filter((r) => r.pct != null);
  if (!pts.length) return null;
  const W = 480, H = 170, L = 30, R = 10, T = 10, B = 24;
  const x = (i) => (pts.length === 1 ? (L + W - R) / 2 : L + (i * (W - L - R)) / (pts.length - 1));
  const y = (v) => T + (1 - v / 100) * (H - T - B);
  const line = (key) => pts.map((p, i) => (p[key] != null ? (i ? 'L' : 'M') + x(i) + ' ' + y(p[key]) : '')).join(' ');
  return (
    <div>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full" role="img" aria-label={a.examsT} dir="ltr">
        {[0, 50, 100].map((g) => <g key={g}><line x1={L} x2={W - R} y1={y(g)} y2={y(g)} stroke="#E2E8F0" /><text x={L - 6} y={y(g) + 4} fontSize="10" textAnchor="end" fill="#64748B">{g}</text></g>)}
        <path d={line('class_avg_pct')} fill="none" stroke="#94A3B8" strokeWidth="2" strokeDasharray="5 4" />
        <path d={line('pct')} fill="none" stroke="#4F46E5" strokeWidth="2.5" />
        {pts.map((p, i) => <g key={p.exam_id}><circle cx={x(i)} cy={y(p.pct)} r="4" fill="#4F46E5" /><text x={x(i)} y={y(p.pct) - 8} fontSize="10" textAnchor="middle" fill="#0F172A" fontWeight="600">{p.pct}</text></g>)}
      </svg>
      <div className="mt-1 flex gap-4 text-xs text-slate-500"><span className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-5 bg-brand" />{a.you}</span><span className="flex items-center gap-1.5"><i className="inline-block h-0.5 w-5 border-t-2 border-dashed border-slate-400" />{a.classAvg}</span></div>
    </div>
  );
}

function Stat({ label, value, help, tone = '' }) {
  return <Card className="p-4"><div className="text-xs font-medium text-slate-500">{label}</div><div className={'mt-1 text-2xl font-semibold ' + tone}>{value}</div><div className="mt-0.5 text-xs text-slate-400">{help}</div></Card>;
}

export default function StudentProgress({ id }) {
  const { t, fmt } = useLang();
  const a = t.sp;
  const center = useCenter();
  const load = useCallback(() => studentProgress(id), [id]);
  const { data: d, loading, error, reload } = useLive(load, []);
  const dfmt = useMemo(() => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', year: 'numeric' }), [t.locale]);
  const mfmt = useMemo(() => new Intl.DateTimeFormat(t.locale, { month: 'short', year: '2-digit' }), [t.locale]);
  const back = <button onClick={() => navigate(d && !d.staff_view ? '/attendance' : '/students')} className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-500 hover:text-ink"><ArrowLeft size={15} className="rtl:-scale-x-100" />{a.back}</button>;

  if (loading && !d) return <div className="space-y-4">{back}<Skeleton className="h-24" /><Skeleton className="h-40" /></div>;
  if (error && !d) {
    const m = String(error?.message || '');
    return <div className="space-y-4">{back}<Card className="p-8 text-center text-sm text-slate-600">{/forbidden/.test(m) ? a.forbidden : /not_found/.test(m) ? a.notFound : isMissing(error) ? a.errMigration : <LoadError t={{ ...t, msg: { ...t.msg, loadError: a.loadError } }} onRetry={reload} />}</Card></div>;
  }
  if (!d) return null;
  return <ProgressView d={d} top={back} />;
}

/** the page itself – used by staff/teachers (top = back button) and by the student's own portal (top = child switcher) */
export function ProgressView({ d, top }) {
  const { t, fmt } = useLang();
  const a = t.sp;
  const center = useCenter();
  const [pw, setPw] = useState(false);
  const dfmt = useMemo(() => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', year: 'numeric' }), [t.locale]);
  const mfmt = useMemo(() => new Intl.DateTimeFormat(t.locale, { month: 'short', year: '2-digit' }), [t.locale]);

  const s = d.student; const at = d.attendance; const ex = d.exams; const exr = d.exercises;
  const attRate = at.total ? Math.round(((at.present + at.late) / at.total) * 100) : null;
  const pcts = ex.filter((e) => e.pct != null).map((e) => e.pct);
  const examAvg = mean(pcts);
  const done = exr.filter((e) => e.submitted_at).length;
  const trend = pcts.length >= 3 ? (mean(pcts.slice(-2)) - mean(pcts.slice(0, 2)) >= 5 ? 'up' : mean(pcts.slice(-2)) - mean(pcts.slice(0, 2)) <= -5 ? 'down' : 'flat') : null;
  const TrendIcon = { up: TrendingUp, down: TrendingDown, flat: Minus }[trend];
  const bal = d.payments ? Math.max(0, Number(d.payments.fee) - Number(d.payments.paid)) : null;
  const pctText = (v) => (v == null ? '—' : v + '%');
  const attTone = attRate == null ? '' : attRate < 70 ? 'text-rose-600' : attRate < 85 ? 'text-amber-600' : 'text-emerald-600';
  const wa = d.staff_view && s.phone ? toWhatsAppNumber(s.phone) : '';
  const waText = a.waMsg.replace('{url}', window.location.origin + '/me').replace('{name}', s.full_name).replace('{centre}', center.name).replace('{level}', s.level || '—').replace('{att}', pctText(attRate)).replace('{exam}', pctText(examAvg)).replace('{ex}', exr.length ? done + '/' + exr.length : '—');
  const today = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
  const stTone = { present: 'bg-emerald-100 text-emerald-700', late: 'bg-amber-100 text-amber-700', absent: 'bg-rose-100 text-rose-700' };

  return (
    <>
      <div className="space-y-4 print:hidden">
        {top}
        <Card className="flex flex-wrap items-center gap-4 p-5">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-indigo-50 text-lg font-semibold text-brand">{s.full_name.split(' ').map((p) => p[0]).slice(0, 2).join('')}</div>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-xl font-semibold tracking-tight">{s.full_name}</h1>
            <p className="mt-0.5 text-sm text-slate-500">{s.track}{d.class ? ' · ' + d.class.teacher + ' · ' + dayName(t.locale, d.class.day) + ' ' + fmtTime(d.class.start_min) : ' · ' + a.noClass}</p>
            <p className="mt-0.5 text-xs text-slate-400">{a.registered} {dfmt.format(new Date(s.registered_at))} · {a.status[s.status]}</p>
          </div>
          {s.level && <div className="text-center"><div className="text-xs text-slate-500">{a.level}</div><div className="rounded-xl bg-brand px-3 py-1 text-xl font-bold text-white">{s.level}</div></div>}
          <div className="flex flex-wrap gap-2">
            {d.staff_view && <button onClick={() => setPw(true)} className={btnGhost}><KeyRound size={15} />{a.pwBtn}</button>}
            <button onClick={() => window.print()} className={btnGhost}><Printer size={15} />{a.print}</button>
            {wa && !d.self && <a href={'https://wa.me/' + wa + '?text=' + encodeURIComponent(waText)} target="_blank" rel="noopener noreferrer" className={btnGhost + ' !text-emerald-700'}><MessageCircle size={15} />{a.whatsapp}</a>}
          </div>
        </Card>

        <div className={'grid gap-3 sm:grid-cols-2 ' + (bal != null ? 'lg:grid-cols-4' : 'lg:grid-cols-3')}>
          <Stat label={a.cAtt} value={pctText(attRate)} tone={attTone} help={at.total ? a.cAttHelp : a.cNone} />
          <Stat label={a.cExam} value={pctText(examAvg)} help={pcts.length ? a.cExamHelp.replace('{n}', pcts.length) : a.cNone} />
          <Stat label={a.cEx} value={exr.length ? done + '/' + exr.length : '—'} help={exr.length ? a.cExHelp.replace('{n}', exr.length) : a.cNone} />
          {bal != null && <Stat label={a.cBal} value={fmt(bal)} tone={bal > 0 ? 'text-rose-600' : 'text-emerald-600'} help={d.payments.due_date ? a.due + ' ' + dfmt.format(new Date(d.payments.due_date)) : ''} />}
        </div>

        <div className="grid gap-4 lg:grid-cols-2">
          <Card className="p-5">
            <h2 className="text-sm font-semibold">{a.levelsT}</h2>
            {!d.levels.length ? <p className="mt-3 text-sm text-slate-500">{a.levelsNone}</p> : (
              <ol className="mt-4 flex flex-wrap items-center gap-2">
                {d.levels.map((l, i) => (
                  <li key={i} className="flex items-center gap-2"><div className={'rounded-lg border px-3 py-2 text-center ' + (i === d.levels.length - 1 ? 'border-brand bg-indigo-50' : 'border-line')}><div className="text-sm font-bold">{l.level}</div><div className="text-[11px] text-slate-500">{dfmt.format(new Date(l.date))}</div></div>{i < d.levels.length - 1 && <span className="text-slate-300 rtl:-scale-x-100">→</span>}</li>
                ))}
              </ol>
            )}
            {d.placement && (
              <div className="mt-5 border-t border-line pt-4">
                <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{a.placementT}</h3>
                {!d.placement.length ? <p className="mt-2 text-sm text-slate-500">{a.placementNone}</p> : (
                  <ul className="mt-2 space-y-1.5 text-sm">{d.placement.map((p) => <li key={p.id} className="flex flex-wrap items-center gap-2"><span className="rounded-full bg-indigo-50 px-2.5 py-0.5 text-xs font-semibold text-brand">{p.level}</span><span className="text-slate-500">{dfmt.format(new Date(p.date))}</span><span className="text-slate-500">{a.placementScore} {pctText(p.mcq)}{p.writing != null ? ' · ' + a.writing + ' ' + p.writing + '%' : ''}</span></li>)}</ul>
                )}
              </div>
            )}
          </Card>

          <Card className="p-5">
            <div className="flex items-center justify-between"><h2 className="text-sm font-semibold">{a.examsT}</h2>{trend && <span className={'inline-flex items-center gap-1 text-xs font-medium ' + (trend === 'up' ? 'text-emerald-600' : trend === 'down' ? 'text-rose-600' : 'text-slate-500')}><TrendIcon size={14} />{a[trend]}</span>}</div>
            {!ex.length ? <p className="mt-3 text-sm text-slate-500">{a.examsNone}</p> : (
              <div className="mt-3 space-y-3">
                <ExamChart rows={ex} a={a} />
                <ul className="divide-y divide-line text-sm">{[...ex].reverse().map((e) => (
                  <li key={e.exam_id} className="flex items-center justify-between gap-3 py-2"><div className="min-w-0"><div className="truncate font-medium" dir="auto">{e.title}</div><div className="text-xs text-slate-500">{a.kinds[e.kind]} · {dfmt.format(new Date(e.date))}</div></div>
                    <div className="text-end">{e.absent ? <span className="text-xs font-medium text-slate-500">{a.absentExam}</span> : <><div className="font-semibold">{Number(e.score)}/{Number(e.max)}</div><div className="text-xs text-slate-500">{pctText(e.pct)}{e.class_avg_pct != null ? ' · ' + a.classAvg + ' ' + e.class_avg_pct + '%' : ''}</div></>}</div></li>))}</ul>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold">{a.attT}</h2>
            {!at.total ? <p className="mt-3 text-sm text-slate-500">{a.attNone}</p> : (
              <div className="mt-3 space-y-4">
                <div className="flex gap-2 text-xs font-medium"><span className="rounded-full bg-emerald-50 px-2.5 py-1 text-emerald-700">{a.present} {at.present}</span><span className="rounded-full bg-amber-50 px-2.5 py-1 text-amber-700">{a.late} {at.late}</span><span className="rounded-full bg-rose-50 px-2.5 py-1 text-rose-700">{a.absent} {at.absent}</span></div>
                <div>
                  <div className="mb-1 text-xs text-slate-500">{a.months}</div>
                  <ul className="space-y-1.5">{at.months.map((m) => { const n = m.present + m.late + m.absent; const pct = (v) => (n ? (v / n) * 100 : 0) + '%'; return (
                    <li key={m.month} className="flex items-center gap-3 text-xs"><span className="w-14 shrink-0 text-slate-500">{mfmt.format(new Date(m.month + '-01'))}</span><div className="flex h-2.5 flex-1 overflow-hidden rounded-full bg-slate-100" dir="ltr"><div className="bg-emerald-500" style={{ width: pct(m.present) }} /><div className="bg-amber-400" style={{ width: pct(m.late) }} /><div className="bg-rose-500" style={{ width: pct(m.absent) }} /></div><span className="w-10 text-end font-medium">{n ? Math.round(((m.present + m.late) / n) * 100) : 0}%</span></li>); })}</ul>
                </div>
                <div>
                  <div className="mb-1 text-xs text-slate-500">{a.recent}</div>
                  <div className="flex flex-wrap gap-1.5">{at.recent.map((r, i) => <span key={i} title={r.note || ''} className={'rounded-md px-2 py-1 text-[11px] font-medium ' + stTone[r.status]}>{dfmt.format(new Date(r.date))} · {a[r.status]}</span>)}</div>
                </div>
              </div>
            )}
          </Card>

          <Card className="p-5">
            <h2 className="text-sm font-semibold">{a.exT}</h2>
            {!exr.length ? <p className="mt-3 text-sm text-slate-500">{a.exNone}</p> : (
              <ul className="mt-3 divide-y divide-line text-sm">{exr.map((e, i) => (
                <li key={i} className="py-2.5"><div className="flex items-start justify-between gap-3"><div className="min-w-0"><div className="truncate font-medium" dir="auto">{e.title}</div><div className="text-xs text-slate-500">{a.week} {dfmt.format(new Date(e.week))}</div></div>
                  <div className="shrink-0 text-end text-xs">{e.submitted_at ? (e.graded ? <span className="inline-flex items-center gap-1 font-semibold text-emerald-700"><Check size={13} />{a.grade} {Number(e.score)}/20</span> : <span className="text-amber-700">{a.waiting}</span>) : <span className="inline-flex items-center gap-1 text-slate-400"><AlertTriangle size={12} />{a.notSubmitted}</span>}</div></div>
                  {e.feedback && <p className="mt-1 text-xs text-slate-500" dir="auto">{e.feedback}</p>}</li>))}</ul>
            )}
          </Card>
        </div>

        {d.payments && !d.self && (
          <Card className="p-5">
            <h2 className="text-sm font-semibold">{a.payT}</h2>
            <div className="mt-3 grid gap-4 sm:grid-cols-3 text-sm"><div><div className="text-xs text-slate-500">{a.fee}</div><div className="font-semibold">{fmt(d.payments.fee)}</div></div><div><div className="text-xs text-slate-500">{a.paid}</div><div className="font-semibold">{fmt(d.payments.paid)}</div></div><div><div className="text-xs text-slate-500">{a.balance}</div><div className={'font-semibold ' + (bal > 0 ? 'text-rose-600' : 'text-emerald-600')}>{fmt(bal)}</div></div></div>
            {!d.payments.recent.length ? <p className="mt-3 text-sm text-slate-500">{a.payNone}</p> : <ul className="mt-3 divide-y divide-line text-sm">{d.payments.recent.map((p, i) => <li key={i} className="flex justify-between py-1.5"><span className="text-slate-500">{dfmt.format(new Date(p.date))} · {p.method}</span><span className="font-medium">{fmt(p.amount)}</span></li>)}</ul>}
          </Card>
        )}
      </div>

      {pw && <PasswordDialog d={d} onClose={() => setPw(false)} />}

      {/* printable report for the parents: no phone, no payments, only learning progress */}
      <div className="print-only" aria-hidden="true">
        <h1 style={{ fontSize: 22, fontWeight: 700 }}>{center.name}</h1>
        <p style={{ color: '#475569', marginTop: 2 }}>{a.reportTitle} · {today}</p>
        <hr style={{ margin: '14px 0' }} />
        <p style={{ fontSize: 20 }}><b>{s.full_name}</b> — {s.track}{d.class ? ' · ' + d.class.teacher : ''}</p>
        <p style={{ margin: '8px 0' }}>{a.level}: <b>{s.level || '—'}</b>{d.levels.length > 1 ? ' (' + d.levels.map((l) => l.level).join(' → ') + ')' : ''}</p>
        <table style={{ borderCollapse: 'collapse', width: '100%', margin: '10px 0' }}><tbody>
          {[[a.cAtt, pctText(attRate) + (at.total ? ` (${a.present} ${at.present}, ${a.late} ${at.late}, ${a.absent} ${at.absent})` : '')], [a.cExam, pctText(examAvg)], [a.cEx, exr.length ? done + '/' + exr.length : '—']].map(([k, v]) => <tr key={k}><td style={{ padding: '6px 0', width: '40%' }}>{k}</td><td style={{ padding: '6px 0', fontWeight: 600 }}>{v}</td></tr>)}
        </tbody></table>
        {ex.length > 0 && (<><h2 style={{ fontSize: 15, fontWeight: 700, marginTop: 14 }}>{a.examsT}</h2><table style={{ borderCollapse: 'collapse', width: '100%', marginTop: 4 }}><tbody>{ex.map((e) => <tr key={e.exam_id}><td style={{ padding: '4px 0' }}>{e.title} · {dfmt.format(new Date(e.date))}</td><td style={{ padding: '4px 0', fontWeight: 600 }}>{e.absent ? a.absentExam : Number(e.score) + '/' + Number(e.max)}</td><td style={{ padding: '4px 0', color: '#475569' }}>{e.class_avg_pct != null ? a.classAvg + ' ' + e.class_avg_pct + '%' : ''}</td></tr>)}</tbody></table></>)}
        <p style={{ marginTop: 24, fontSize: 12, color: '#64748B' }}>{a.reportFoot}</p>
      </div>
    </>
  );
}

/** staff: create or reset the student's password; it is shown once and sent on WhatsApp */
function PasswordDialog({ d, onClose }) {
  const { t } = useLang();
  const a = t.sp;
  const center = useCenter();
  const toast = useToast();
  const [info, setInfo] = useState(undefined);          // undefined = loading, null = none, string = date
  const [pass, setPass] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  useEffect(() => { studentPasswordInfo(d.student.id).then(setInfo).catch(() => setInfo(null)); }, [d.student.id]);
  const make = async () => {
    setBusy(true); setErr('');
    try { setPass(await setStudentPassword(d.student.id)); setInfo(new Date().toISOString()); } catch { setErr(a.pwError); } finally { setBusy(false); }
  };
  const copy = async () => { try { await navigator.clipboard.writeText(pass); toast.success(a.pwCopied); } catch { /* clipboard blocked */ } };
  const wa = toWhatsAppNumber(d.student.phone || '');
  const msg = a.pwMsg.split('{name}').join(d.student.full_name).replace('{centre}', center.name).replace('{url}', window.location.origin + '/').replace('{pw}', pass);
  const dateText = info ? new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(info)) : '';
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div className="pop w-full max-w-md rounded-t-2xl border border-line bg-white p-6 shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <h3 className="text-lg font-semibold">{a.pwTitle}</h3>
        <p className="mt-0.5 text-sm text-slate-500">{d.student.full_name}</p>
        <div className="mt-4 space-y-3 text-sm">
          {info === undefined ? <Loader size={16} className="animate-spin text-slate-400" />
            : <p className="text-slate-600">{info ? a.pwHas.replace('{date}', dateText) : a.pwNone}</p>}
          {pass ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-xs font-medium text-emerald-800">{a.pwShown}</p>
              <p className="mt-2 select-all text-center text-2xl font-bold tracking-widest text-emerald-900" dir="ltr">{pass}</p>
              <div className="mt-3 flex flex-wrap justify-center gap-2">
                <button onClick={copy} className={btnGhost}><Copy size={14} />{a.pwCopy}</button>
                {wa && <a href={'https://wa.me/' + wa + '?text=' + encodeURIComponent(msg)} target="_blank" rel="noopener noreferrer" className={btnGhost + ' !text-emerald-700'}><MessageCircle size={14} />{a.pwWhatsapp}</a>}
              </div>
            </div>
          ) : (
            <>
              {info && <p className="text-xs text-amber-700">{a.pwResetWarn}</p>}
              <button onClick={make} disabled={busy || info === undefined} className={btnPrimary}>{busy && <Loader size={15} className="animate-spin" />}{info ? a.pwReset : a.pwCreate}</button>
            </>
          )}
          {err && <p role="alert" className="text-rose-700">{err}</p>}
        </div>
        <div className="mt-5 text-end"><button onClick={onClose} className={btnGhost}>{a.pwClose}</button></div>
      </div>
    </div>
  );
}
