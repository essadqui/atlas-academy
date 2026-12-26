import { useState } from 'react';
import { X, AlertTriangle, Lightbulb, Check, ArrowRight, Plus, Loader } from 'lucide-react';
import {
  ROOMS, TRACKS, TEACHERS, DAY_START, DAY_END,
  findConflicts, freeRoom, nextSlot, teacherOf, trackLabel, fmtTime, dayName
} from '../timetableData';
import { Select } from './ui';
import { useLang } from '../lib/lang';
import { useLive } from '../lib/useLive';
import { fetchTeachers } from '../lib/db';

const TCH = ['teachers'];

const STARTS = Array.from({ length: (DAY_END - DAY_START) / 30 }, (_, i) => DAY_START + i * 30);
const DURATIONS = [60, 90, 120, 150, 180];

const inputCls = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10';

export default function AddSessionModal({ sessions: all, session, onAdd, onClose }) {
  const { t } = useLang();
  const tt = t.tt;
  const [busy, setBusy] = useState(false);
  const sessions = session ? all.filter((s) => s.id !== session.id) : all;
  const { data: tList } = useLive(fetchTeachers, TCH);
  const [d, setD] = useState({
    title: '', track: 'German', level: 'B1', teacher: 'Karim Benali', room: 1, mode: 'in_person', meetingUrl: '', day: 0, start: 9 * 60, dur: 90, cap: 16, enrolled: 0, price: 600,
    ...(session ? { title: session.title, track: session.track, level: session.level || '', teacher: session.teacher, room: session.room, mode: session.mode || 'in_person', meetingUrl: session.meetingUrl || '', day: session.day, start: session.start, dur: session.dur, cap: session.cap, enrolled: session.enrolled, price: session.price } : {})
  });
  const pool = tList && tList.length ? tList.filter((x) => x.active) : TEACHERS;
  const teachers = pool.some((x) => x.id === d.teacher) ? pool : [...pool, teacherOf(d.teacher)];
  const set = (k, v) => setD((x) => ({ ...x, [k]: v }));
  const setTrack = (track) => setD((x) => ({ ...x, track, level: track === 'Web Dev' ? '' : x.level || 'B1', teacher: (pool.find((p) => p.track === track) || pool[0] || TEACHERS[0]).id }));

  const { roomC, teacherC } = findConflicts({ ...d, room: d.mode === 'online' ? null : d.room }, sessions);
  const late = d.start + d.dur > DAY_END;
  const hasConflict = roomC.length > 0 || teacherC.length > 0;
  const roomFix = roomC.length && !teacherC.length ? freeRoom(d, sessions) : null;
  const slotFix = hasConflict ? nextSlot(d, sessions) : null;
  const online = d.mode === 'online';
  const urlBad = online && d.meetingUrl.trim() !== '' && !/^https:\/\/[^\s<>"]{4,}$/.test(d.meetingUrl.trim());
  const canSave = !hasConflict && !late && !urlBad;
  const range = (s, dur) => fmtTime(s) + '–' + fmtTime(s + dur);

  const save = async () => {
    if (!canSave || busy) return;
    setBusy(true);
    const ok = await onAdd({
      title: d.title.trim() || trackLabel(t, d.track),
      track: d.track, level: d.level || null, teacher: d.teacher, room: online ? null : d.room, mode: d.mode, meetingUrl: online ? d.meetingUrl.trim() : '', day: d.day, start: d.start, dur: d.dur,
      cap: d.cap, enrolled: Math.min(d.enrolled, d.cap), price: Number(d.price) || 0
    });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <div className="pop flex max-h-[92vh] w-full max-w-xl flex-col rounded-t-2xl border border-line bg-white shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h3 className="text-lg font-semibold">{session ? t.cls.editTitle : tt.mTitle}</h3>
          <button onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100" aria-label={tt.close}><X size={18} /></button>
        </div>

        <div className="space-y-4 overflow-y-auto px-6 py-5">
          <label className="block">
            <span className="mb-1 block text-xs font-medium text-slate-500">{tt.course}</span>
            <input value={d.title} onChange={(e) => set('title', e.target.value)} placeholder={tt.coursePh} className={inputCls} />
          </label>

          <div className="grid gap-4 sm:grid-cols-2">
            <Select label={tt.track} value={d.track} onChange={setTrack}>
              {TRACKS.map((x) => <option key={x.key} value={x.key}>{trackLabel(t, x.key)}</option>)}
            </Select>
            <Select label={tt.teacher} value={d.teacher} onChange={(v) => set('teacher', v)}>
              {teachers.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </Select>
            <div className="sm:col-span-2">
              <span className="mb-1 block text-xs font-medium text-slate-500">{t.onl.mode}</span>
              <div className="inline-flex rounded-lg border border-line bg-canvas p-0.5">
                {[['in_person', t.onl.inPerson], ['online', t.onl.online]].map(([k, label]) => (
                  <button key={k} type="button" aria-pressed={d.mode === k} onClick={() => set('mode', k)} className={'rounded-md px-3 py-1.5 text-sm font-medium transition-colors ' + (d.mode === k ? 'bg-white text-brand shadow-sm' : 'text-slate-500 hover:text-ink')}>{label}</button>
                ))}
              </div>
            </div>
            {online ? (
              <label className="block sm:col-span-2"><span className="mb-1 block text-xs font-medium text-slate-500">{t.onl.link}</span>
                <input value={d.meetingUrl} onChange={(e) => set('meetingUrl', e.target.value)} dir="ltr" maxLength={500} placeholder="https://meet.google.com/…" className={'w-full rounded-lg border bg-white px-3 py-2 text-sm outline-none transition-all focus:ring-4 ' + (urlBad ? 'border-rose-400 focus:border-rose-500 focus:ring-rose-100' : 'border-line focus:border-brand focus:ring-brand/10')} />
                <span className={'mt-1 block text-xs ' + (urlBad ? 'text-rose-600' : 'text-slate-400')}>{urlBad ? t.onl.linkInvalid : t.onl.linkHelp}</span></label>
            ) : (
              <Select label={tt.fRoom} value={d.room} onChange={(v) => set('room', Number(v))}>
                {ROOMS.map((r) => <option key={r} value={r}>{tt.room} {r}</option>)}
              </Select>
            )}
            <Select label={tt.day} value={d.day} onChange={(v) => set('day', Number(v))}>
              {[0, 1, 2, 3, 4, 5].map((i) => <option key={i} value={i}>{dayName(t.locale, i)}</option>)}
            </Select>
            <Select label={tt.start} value={d.start} onChange={(v) => set('start', Number(v))}>
              {STARTS.map((s) => <option key={s} value={s}>{fmtTime(s)}</option>)}
            </Select>
            <Select label={tt.duration} value={d.dur} onChange={(v) => set('dur', Number(v))}>
              {DURATIONS.map((m) => <option key={m} value={m}>{m} {tt.min}</option>)}
            </Select>
            <Select label={tt.level} value={d.level} onChange={(v) => set('level', v)}>
              <option value="">{tt.noLevel}</option>
              {['A1', 'A2', 'B1', 'B2', 'C1', 'C2'].map((l) => <option key={l} value={l}>{l}</option>)}
            </Select>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">{tt.price}</span>
              <input type="number" min="0" step="50" value={d.price} onChange={(e) => set('price', e.target.value)} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">{tt.capacity}</span>
              <input type="number" min="1" max="40" value={d.cap} onChange={(e) => set('cap', Math.max(1, Number(e.target.value) || 1))} className={inputCls} />
            </label>
            <label className="block">
              <span className="mb-1 block text-xs font-medium text-slate-500">{tt.enrolled}</span>
              <input type="number" min="0" max={d.cap} value={d.enrolled} onChange={(e) => set('enrolled', Math.max(0, Number(e.target.value) || 0))} className={inputCls} />
            </label>
          </div>

          {hasConflict ? (
            <div className="pop rounded-xl border border-rose-200 bg-rose-50 p-4 text-rose-800" role="alert">
              <div className="flex items-center gap-2 text-sm font-semibold"><AlertTriangle size={16} />{tt.conflict}</div>
              <ul className="mt-2 space-y-1 text-sm">
                {roomC.map((s) => (
                  <li key={'r' + s.id}><b>{tt.room} {d.room}</b> {tt.roomBusy} {s.title} ({range(s.start, s.dur)})</li>
                ))}
                {teacherC.map((s) => (
                  <li key={'t' + s.id}><b>{teacherOf(d.teacher).name}</b> {tt.teacherBusy} {s.title} ({range(s.start, s.dur)})</li>
                ))}
              </ul>
              <div className="mt-3 space-y-2 border-t border-rose-200/80 pt-3">
                <div className="flex items-center gap-1.5 text-xs font-semibold text-rose-700"><Lightbulb size={14} />{tt.suggest}</div>
                {roomFix && (
                  <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-2 text-sm">
                    <span><b>{tt.room} {roomFix}</b> {tt.freeRoom}</span>
                    <button onClick={() => set('room', roomFix)} className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-rose-700">{tt.useRoom}<ArrowRight size={12} className="rtl:-scale-x-100" /></button>
                  </div>
                )}
                <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-white/70 px-3 py-2 text-sm">
                  {slotFix ? (
                    <>
                      <span>{tt.nextSlot}: <b>{dayName(t.locale, slotFix.day)} {range(slotFix.start, d.dur)}</b></span>
                      <button onClick={() => setD((x) => ({ ...x, day: slotFix.day, start: slotFix.start }))} className="inline-flex items-center gap-1 rounded-md bg-rose-600 px-2.5 py-1 text-xs font-semibold text-white transition-colors hover:bg-rose-700">{tt.useSlot}<ArrowRight size={12} className="rtl:-scale-x-100" /></button>
                    </>
                  ) : (
                    <span>{tt.none}</span>
                  )}
                </div>
              </div>
            </div>
          ) : late ? (
            <div className="pop flex items-center gap-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm font-medium text-rose-800" role="alert"><AlertTriangle size={16} />{tt.late}</div>
          ) : (
            <div className="flex items-center gap-2 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm font-medium text-emerald-800"><Check size={16} />{tt.ok}</div>
          )}
        </div>

        <div className="flex gap-2 border-t border-line px-6 py-4">
          <button onClick={onClose} className="flex-1 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-medium transition-colors hover:bg-slate-50 sm:flex-none">{tt.cancel}</button>
          <button disabled={!canSave || busy} onClick={save} className={'flex flex-1 items-center justify-center gap-2 rounded-lg px-4 py-2.5 text-sm font-semibold transition-all ' + (canSave ? 'bg-brand text-white shadow-sm shadow-brand/30 hover:bg-indigo-600 hover:shadow-md' : 'cursor-not-allowed bg-slate-100 text-slate-400')}>
            {busy ? <Loader size={16} className="animate-spin" /> : session ? <Check size={16} /> : <Plus size={16} />}{busy ? tt.saving : session ? t.st.save : tt.save}
          </button>
        </div>
      </div>
    </div>
  );
}
