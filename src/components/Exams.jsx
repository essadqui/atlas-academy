import { useCallback, useEffect, useMemo, useState } from 'react';
import { Check, Loader, Award, AlertTriangle, Plus, Pencil, Trash2, X } from 'lucide-react';
import { Card, Skeleton, Select } from './ui';
import { useLive } from '../lib/useLive';
import { fetchSessions, listExams, createExam, updateExam, deleteExam, examRoster, saveExamResults } from '../lib/db';
import { trackLabel, dayName, fmtTime } from '../timetableData';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const TABLES = ['timetable_sessions', 'students', 'exams', 'exam_results'];
const KINDS = ['quiz', 'test', 'midterm', 'final', 'oral', 'other'];
const field = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10';
const today = () => { const d = new Date(); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); };
const num = (v) => { const s = String(v ?? '').trim().replace(',', '.'); return s === '' ? null : /^\d+(\.\d{1,2})?$/.test(s) ? Number(s) : NaN; };
const fmtN = (n, loc) => (n == null ? '–' : new Intl.NumberFormat(loc, { maximumFractionDigits: 2 }).format(n));

export default function Exams() {
  const { t } = useLang();
  const a = t.exm;
  const toast = useToast();
  const { data: sessions, loading, error, reload } = useLive(fetchSessions, TABLES);
  const [sid, setSid] = useState('');
  const [exams, setExams] = useState(null);
  const [eid, setEid] = useState('');
  const [form, setForm] = useState(null);          // null = closed, { id?, title, kind, exam_date, max_score }
  const [rows, setRows] = useState(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);

  const list = useMemo(() => sessions || [], [sessions]);
  const ses = list.find((s) => s.id === sid) || null;
  const exam = (exams || []).find((e) => e.id === eid) || null;

  useEffect(() => { if (!sid && list.length) setSid(list[0].id); }, [list, sid]);
  const refresh = useCallback(() => (sid ? listExams(sid).then(setExams).catch(() => setExams([])) : Promise.resolve()), [sid]);
  useEffect(() => { setExams(null); setEid(''); setForm(null); refresh(); }, [refresh]);
  useEffect(() => { if (exams && eid && !exams.some((e) => e.id === eid)) setEid(''); }, [exams, eid]);
  const loadRows = useCallback(() => (eid ? examRoster(eid).then((r) => { setRows(r.map((x) => ({ ...x, score: x.score == null ? '' : String(x.score) }))); setDirty(false); }).catch(() => setRows([])) : Promise.resolve()), [eid]);
  useEffect(() => { setRows(null); setConfirmDel(false); loadRows(); }, [loadRows]);

  const err = (e) => { const m = String(e?.message || ''); return m.includes('score_too_high') ? a.errTooHigh : m.includes('invalid_score') ? a.errInvalid : m.includes('exam_has_results') ? a.errHasResults : /row-level|forbidden/.test(m) ? a.errForbidden : t.msg.genericError; };

  const openNew = () => setForm({ title: '', kind: 'test', exam_date: today(), max_score: '20' });
  const openEdit = () => setForm({ id: exam.id, title: exam.title, kind: exam.kind, exam_date: exam.exam_date, max_score: String(exam.max_score) });
  const submitForm = async () => {
    const max = num(form.max_score);
    if (!form.title.trim()) { toast.error(a.titleRequired); return; }
    if (max == null || Number.isNaN(max) || max <= 0 || max > 1000) { toast.error(a.errMax); return; }
    setBusy(true);
    try {
      const payload = { session_id: sid, title: form.title.trim(), kind: form.kind, exam_date: form.exam_date, max_score: max };
      let newId = null;
      if (form.id) { await updateExam(form.id, payload); toast.success(a.updated); }
      else { const r = await createExam(payload); newId = r.id; toast.success(a.created); }
      setForm(null); await refresh(); if (newId) setEid(newId);
    } catch (e) { toast.error(err(e)); } finally { setBusy(false); }
  };
  const removeExam = async () => {
    if (!confirmDel) { setConfirmDel(true); return; }
    setBusy(true);
    try { await deleteExam(eid); toast.success(a.deleted); setEid(''); await refresh(); } catch { toast.error(t.msg.genericError); } finally { setBusy(false); setConfirmDel(false); }
  };

  const setScore = (id, v) => { setDirty(true); setRows((r) => r.map((x) => (x.student_id === id ? { ...x, score: v, absent: v ? false : x.absent } : x))); };
  const toggleAbsent = (id) => { setDirty(true); setRows((r) => r.map((x) => (x.student_id === id ? { ...x, absent: !x.absent, score: !x.absent ? '' : x.score } : x))); };
  const bad = (r) => { const n = num(r.score); return Number.isNaN(n) || (n != null && exam && n > Number(exam.max_score)); };
  const anyBad = (rows || []).some(bad);
  const stats = useMemo(() => {
    const v = (rows || []).map((r) => num(r.score)).filter((n) => n != null && !Number.isNaN(n));
    return { n: v.length, avg: v.length ? v.reduce((p, c) => p + c, 0) / v.length : null, best: v.length ? Math.max(...v) : null, low: v.length ? Math.min(...v) : null, absent: (rows || []).filter((r) => r.absent).length };
  }, [rows]);
  const saveSheet = async () => {
    setBusy(true);
    try { await saveExamResults(eid, rows.map((r) => ({ student_id: r.student_id, score: r.absent ? '' : r.score, absent: r.absent, note: r.note || '' }))); toast.success(a.saved); setDirty(false); await refresh(); await loadRows(); }
    catch (e) { toast.error(err(e)); } finally { setBusy(false); }
  };

  const dfmt = (d) => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d + 'T12:00:00'));

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div><h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1><p className="mt-1 max-w-2xl text-sm text-slate-500">{a.sub}</p></div>
        {list.length > 0 && <button onClick={openNew} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-colors hover:bg-indigo-600"><Plus size={16} />{a.newExam}</button>}
      </div>

      {error && !sessions ? (
        <Card className="p-6"><div className="flex items-center gap-3 text-sm text-slate-600"><AlertTriangle size={18} className="text-amber-600" />{t.msg.genericError}<button onClick={reload} className="ms-auto text-brand">{t.msg.retry}</button></div></Card>
      ) : loading && !sessions ? <Skeleton className="h-40 w-full" /> : !list.length ? (
        <Card className="p-8 text-center text-sm text-slate-500">{a.noClasses}</Card>
      ) : (
        <>
          <Card className="p-4 sm:p-5">
            <Select label={a.class} value={sid} onChange={setSid}>
              {list.map((s) => <option key={s.id} value={s.id}>{s.title} — {dayName(t.locale, s.day, 'short')} {fmtTime(s.start)}</option>)}
            </Select>
            {ses && <p className="mt-3 text-xs text-slate-500">{trackLabel(t, ses.track)}{ses.level ? ' · ' + ses.level : ''} · {ses.teacher}</p>}
          </Card>

          {form && (
            <Card className="p-4 sm:p-5">
              <div className="mb-4 flex items-center justify-between"><h2 className="text-sm font-semibold">{form.id ? a.editExam : a.newExam}</h2><button onClick={() => setForm(null)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label={t.close}><X size={16} /></button></div>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-medium text-slate-500">{a.examTitle} *</span><input value={form.title} maxLength={120} onChange={(e) => setForm({ ...form, title: e.target.value })} placeholder={a.examTitlePh} className={field} /></label>
                <Select label={a.kind} value={form.kind} onChange={(v) => setForm({ ...form, kind: v })}>{KINDS.map((k) => <option key={k} value={k}>{a.kinds[k]}</option>)}</Select>
                <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{a.date}</span><input type="date" value={form.exam_date} onChange={(e) => setForm({ ...form, exam_date: e.target.value })} className={field} /></label>
                <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{a.max}</span><input inputMode="decimal" value={form.max_score} onChange={(e) => setForm({ ...form, max_score: e.target.value })} className={field} dir="ltr" /></label>
              </div>
              <div className="mt-4 flex justify-end gap-2">
                <button onClick={() => setForm(null)} className="rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">{a.cancel}</button>
                <button onClick={submitForm} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white hover:bg-indigo-600 disabled:opacity-50">{busy ? <Loader size={15} className="animate-spin" /> : <Check size={15} />}{form.id ? a.saveExam : a.createExam}</button>
              </div>
            </Card>
          )}

          <div className="grid gap-5 lg:grid-cols-[20rem_1fr]">
            <Card className="overflow-hidden self-start">
              <div className="border-b border-line px-4 py-3 text-sm font-semibold">{a.exams}</div>
              {exams === null ? <div className="p-4"><Skeleton className="h-12 w-full" /></div> : !exams.length ? (
                <p className="flex items-center gap-2 px-4 py-6 text-sm text-slate-500"><Award size={16} />{a.none}</p>
              ) : (
                <ul className="max-h-[28rem] divide-y divide-line overflow-y-auto">
                  {exams.map((e) => (
                    <li key={e.id}><button onClick={() => setEid(e.id)} className={'w-full px-4 py-3 text-start transition-colors hover:bg-slate-50 ' + (e.id === eid ? 'bg-indigo-50/60' : '')}>
                      <span className="block truncate text-sm font-medium">{e.title}</span>
                      <span className="mt-0.5 block text-xs text-slate-500">{a.kinds[e.kind]} · {dfmt(e.exam_date)}</span>
                      <span className="mt-1 block text-xs text-slate-500">{e.entered ? <>{a.average}: <b className="text-ink">{fmtN(e.average, t.locale)}</b> / {fmtN(e.max_score, t.locale)}</> : a.noResults}</span>
                    </button></li>
                  ))}
                </ul>
              )}
            </Card>

            <Card className="overflow-hidden">
              {!exam ? <p className="px-5 py-10 text-center text-sm text-slate-500">{a.pick}</p> : (
                <>
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-4 py-3 sm:px-5">
                    <div className="min-w-0"><p className="truncate text-sm font-semibold">{exam.title}</p><p className="text-xs text-slate-500">{a.kinds[exam.kind]} · {dfmt(exam.exam_date)} · {a.max}: {fmtN(exam.max_score, t.locale)}</p></div>
                    <div className="flex items-center gap-2">
                      <button onClick={openEdit} className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-3 py-1.5 text-xs font-medium hover:bg-slate-50"><Pencil size={13} />{a.edit}</button>
                      <button onClick={removeExam} disabled={busy} className={'inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors ' + (confirmDel ? 'border-rose-600 bg-rose-600 text-white' : 'border-line bg-white text-slate-600 hover:bg-rose-50 hover:text-rose-600')}><Trash2 size={13} />{confirmDel ? a.confirmDelete : a.delete}</button>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center gap-2 border-b border-line bg-canvas px-4 py-2.5 text-xs font-semibold sm:px-5">
                    <span className="rounded-full bg-white px-2.5 py-1 text-slate-600 ring-1 ring-line">{a.average} {fmtN(stats.avg, t.locale)}</span>
                    <span className="rounded-full bg-white px-2.5 py-1 text-emerald-700 ring-1 ring-line">{a.best} {fmtN(stats.best, t.locale)}</span>
                    <span className="rounded-full bg-white px-2.5 py-1 text-amber-700 ring-1 ring-line">{a.lowest} {fmtN(stats.low, t.locale)}</span>
                    <span className="rounded-full bg-white px-2.5 py-1 text-rose-700 ring-1 ring-line">{a.absentLabel} {stats.absent}</span>
                  </div>
                  {rows === null ? <div className="space-y-2 p-5"><Skeleton className="h-10 w-full" /><Skeleton className="h-10 w-full" /></div> : !rows.length ? (
                    <p className="px-5 py-8 text-sm text-slate-500">{a.noStudents}</p>
                  ) : (
                    <ul className="divide-y divide-line">
                      {rows.map((r) => (
                        <li key={r.student_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-5">
                          <span className="min-w-0 flex-1 truncate text-sm font-medium">{r.full_name}</span>
                          <div className="flex items-center gap-2">
                            <input inputMode="decimal" dir="ltr" value={r.score} disabled={r.absent} onChange={(e) => setScore(r.student_id, e.target.value)} aria-label={a.score + ' ' + r.full_name} placeholder="–"
                              className={'w-20 rounded-lg border px-3 py-1.5 text-center text-sm outline-none transition-all focus:ring-4 disabled:bg-slate-50 disabled:text-slate-400 ' + (bad(r) ? 'border-rose-400 bg-rose-50 focus:border-rose-500 focus:ring-rose-100' : 'border-line bg-white focus:border-brand focus:ring-brand/10')} />
                            <span className="w-12 text-xs text-slate-400" dir="ltr">/ {fmtN(exam.max_score, t.locale)}</span>
                            <button onClick={() => toggleAbsent(r.student_id)} aria-pressed={r.absent} className={'rounded-lg border px-3 py-1.5 text-xs font-semibold transition-colors ' + (r.absent ? 'border-rose-600 bg-rose-600 text-white' : 'border-line bg-white text-slate-600 hover:border-rose-300 hover:bg-rose-50')}>{a.absentBtn}</button>
                          </div>
                        </li>
                      ))}
                    </ul>
                  )}
                  <div className="flex items-center justify-between gap-3 border-t border-line bg-canvas px-4 py-3 sm:px-5">
                    <span className={'text-xs ' + (anyBad ? 'text-rose-600' : 'text-slate-500')}>{anyBad ? a.fixScores : dirty ? a.unsaved : ''}</span>
                    <button onClick={saveSheet} disabled={busy || !dirty || anyBad || !rows?.length} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-colors hover:bg-indigo-600 disabled:opacity-50">{busy ? <Loader size={15} className="animate-spin" /> : <Check size={15} />}{a.save}</button>
                  </div>
                </>
              )}
            </Card>
          </div>
        </>
      )}
    </>
  );
}
