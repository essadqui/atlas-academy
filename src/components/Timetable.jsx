import { useState, useMemo } from 'react';
import { Plus, X, Clock, DoorOpen, Users, Trash2, User, Minus, AlertTriangle, RefreshCw, Video, Copy, ExternalLink } from 'lucide-react';
import { Card, Select, Skeleton } from './ui';
import AddSessionModal from './AddSessionModal';
import { useLive } from '../lib/useLive';
import { fetchSessions, fetchTeachers, insertSession, updateSession, deleteSession, errKind } from '../lib/db';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';
import {
  ROOMS, TRACKS, TEACHERS, ROW, DAY_START, DAY_END,
  layoutDay, trackOf, teacherOf, trackLabel, fmtTime, dayName
} from '../timetableData';

const TABLES = ['timetable_sessions'];
const HOURS = Array.from({ length: (DAY_END - DAY_START) / 60 }, (_, i) => DAY_START / 60 + i);
const GRID_H = ((DAY_END - DAY_START) / 60) * ROW;
const COLS = 'grid grid-cols-[56px_repeat(6,minmax(0,1fr))]';

function SessionDetail({ s, onClose, onRemove, onSeats }) {
  const { t } = useLang();
  const toast = useToast();
  const copy = async (text, ok) => { try { await navigator.clipboard.writeText(text); toast.success(ok); } catch { toast.error(t.onl.copyFail); } };
  const message = () => t.onl.shareMsg.replace('{title}', s.title).replace('{when}', dayName(t.locale, s.day) + ' ' + fmtTime(s.start) + '–' + fmtTime(s.start + s.dur)).replace('{url}', s.meetingUrl);
  const tt = t.tt;
  const tr = trackOf(s.track);
  const pct = Math.round((s.enrolled / s.cap) * 100);
  const rows = [
    [User, tt.fTeacher, teacherOf(s.teacher).name],
    s.mode === 'online' ? [Video, tt.fRoom, t.onl.online] : [DoorOpen, tt.fRoom, tt.room + ' ' + s.room],
    [Clock, tt.time, dayName(t.locale, s.day) + ' · ' + fmtTime(s.start) + '–' + fmtTime(s.start + s.dur)]
  ];
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-4 backdrop-blur-sm sm:items-center" onClick={onClose}>
      <div className="pop w-full max-w-sm overflow-hidden rounded-2xl border border-line bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className={'h-1.5 ' + tr.bar}></div>
        <div className="p-6">
          <div className="flex items-start justify-between">
            <div>
              <p className="text-xs font-medium text-slate-500">{tt.detail} · {trackLabel(t, s.track)}{s.level ? ' · ' + s.level : ''}</p>
              <h3 className="mt-1 text-lg font-semibold">{s.title}</h3>
            </div>
            <button onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100" aria-label={tt.close}><X size={18} /></button>
          </div>
          <dl className="mt-5 space-y-3 text-sm">
            {rows.map(([Ic, k, v]) => (
              <div key={k} className="flex items-center gap-3"><Ic size={16} className="text-slate-400" /><dt className="w-20 text-slate-500">{k}</dt><dd className="font-medium">{v}</dd></div>
            ))}
          </dl>
          {s.mode === 'online' && (
            <div className="mt-4 rounded-lg border border-line bg-canvas p-3 text-sm">
              {s.meetingUrl ? (
                <>
                  <a href={s.meetingUrl} target="_blank" rel="noopener noreferrer" dir="ltr" className="flex items-center gap-1.5 break-all font-medium text-brand hover:underline"><ExternalLink size={14} className="shrink-0" />{s.meetingUrl}</a>
                  <div className="mt-3 flex flex-wrap gap-2">
                    <button onClick={() => copy(s.meetingUrl, t.onl.copied)} className="inline-flex items-center gap-1.5 rounded-md border border-line bg-white px-2.5 py-1.5 text-xs font-medium hover:bg-slate-50"><Copy size={13} />{t.onl.copyLink}</button>
                    <button onClick={() => copy(message(), t.onl.copied)} className="inline-flex items-center gap-1.5 rounded-md bg-brand px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-indigo-600"><Copy size={13} />{t.onl.copyMsg}</button>
                  </div>
                </>
              ) : <p className="text-xs text-slate-500">{t.onl.noLink}</p>}
            </div>
          )}
          <div className="mt-5">
            <div className="mb-1.5 flex items-center justify-between text-sm">
              <span className="flex items-center gap-1.5 text-slate-500"><Users size={15} />{s.enrolled}/{s.cap} {tt.seats}</span>
              <span className="font-semibold">{pct}% {tt.filled}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-slate-100"><div className={'h-full rounded-full transition-all ' + (pct >= 100 ? 'bg-rose-500' : tr.bar)} style={{ width: pct + '%' }}></div></div>
            <div className="mt-3 flex items-center justify-between rounded-lg border border-line px-3 py-2">
              <span className="text-xs font-medium text-slate-500">{tt.adjust}</span>
              <div className="flex items-center gap-1">
                <button disabled={s.enrolled <= 0} onClick={() => onSeats(s, s.enrolled - 1)} className="rounded-md border border-line p-1.5 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40" aria-label="-1"><Minus size={14} /></button>
                <button disabled={s.enrolled >= s.cap} onClick={() => onSeats(s, s.enrolled + 1)} className="rounded-md border border-line p-1.5 transition-colors hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-40" aria-label="+1"><Plus size={14} /></button>
              </div>
            </div>
          </div>
          <div className="mt-6 flex gap-2">
            <button onClick={onClose} className="flex-1 rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium transition-colors hover:bg-slate-50">{tt.close}</button>
            <button onClick={() => onRemove(s)} className="inline-flex items-center justify-center gap-2 rounded-lg border border-rose-200 bg-rose-50 px-4 py-2 text-sm font-medium text-rose-700 transition-colors hover:bg-rose-100"><Trash2 size={15} />{tt.remove}</button>
          </div>
        </div>
      </div>
    </div>
  );
}

function Block({ s, onOpen }) {
  const { t } = useLang();
  const tt = t.tt;
  const tr = trackOf(s.track);
  const full = s.enrolled >= s.cap;
  return (
    <button
      onClick={() => onOpen(s)}
      className={'absolute overflow-hidden rounded-lg border text-start transition-all hover:z-10 hover:shadow-md focus:outline-none focus-visible:ring-2 focus-visible:ring-brand ' + tr.block}
      style={{ top: ((s.start - DAY_START) / 60) * ROW + 1, height: (s.dur / 60) * ROW - 2, left: `calc(${(s.lane / s.lanes) * 100}% + 3px)`, width: `calc(${100 / s.lanes}% - 6px)` }}
    >
      <span className={'absolute inset-y-0 start-0 w-1 ' + tr.bar}></span>
      <div className="flex h-full flex-col justify-between py-1.5 pe-1.5 ps-3">
        <div>
          <div className={'text-xs font-semibold leading-tight ' + (s.dur < 90 ? 'line-clamp-1' : 'line-clamp-2')}>{s.title}</div>
          <div className="mt-0.5 truncate text-[11px] opacity-80">{teacherOf(s.teacher).name}</div>
          {s.dur >= 120 && <div className="mt-0.5 text-[11px] opacity-70" dir="ltr">{fmtTime(s.start)}–{fmtTime(s.start + s.dur)}</div>}
        </div>
        <div className="flex items-center justify-between gap-1 text-[11px] font-medium">
          <span className="rounded bg-white/70 px-1">{s.mode === 'online' ? t.onl.online : tt.room + ' ' + s.room}</span>
          <span className={full ? 'font-semibold text-rose-600' : ''}>{s.enrolled}/{s.cap} {tt.seats}</span>
        </div>
      </div>
    </button>
  );
}

function GridSkeleton() {
  return (
    <Card className="overflow-hidden">
      <div className="grid grid-cols-6 gap-px bg-line">
        {[0, 1, 2, 3, 4, 5].map((d) => (
          <div key={d} className="space-y-3 bg-white p-3">
            <Skeleton className="mx-auto h-4 w-16" />
            <Skeleton className="h-20 w-full" /><Skeleton className="h-28 w-full" /><Skeleton className="h-16 w-full" />
          </div>
        ))}
      </div>
    </Card>
  );
}

export default function Timetable() {
  const { t } = useLang();
  const tt = t.tt;
  const toast = useToast();
  const { data, loading, error, reload } = useLive(fetchSessions, TABLES);
  const sessions = data || [];
  const { data: tList } = useLive(fetchTeachers, ['teachers']);

  const [room, setRoom] = useState('all');
  const [teacher, setTeacher] = useState('all');
  const [track, setTrack] = useState('all');
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState(null);

  const filtered = useMemo(
    () => sessions.filter((s) => (room === 'all' || (room === 'online' ? s.mode === 'online' : s.room === Number(room))) && (teacher === 'all' || s.teacher === teacher) && (track === 'all' || s.track === track)),
    [sessions, room, teacher, track]
  );
  const byDay = useMemo(() => [0, 1, 2, 3, 4, 5].map((d) => layoutDay(filtered.filter((s) => s.day === d))), [filtered]);
  const teacherNames = useMemo(() => Array.from(new Set([...(tList && tList.length ? tList : TEACHERS).map((p) => p.id), ...sessions.map((s) => s.teacher)])).sort(), [sessions, tList]);
  const active = room !== 'all' || teacher !== 'all' || track !== 'all';
  const clear = () => { setRoom('all'); setTeacher('all'); setTrack('all'); };
  const open = sessions.find((s) => s.id === openId) || null;

  const fail = (e) => toast.error(errKind(e) === 'conflict' ? t.msg.conflictDb : t.msg.genericError);
  const add = async (s) => {
    try { await insertSession(s); toast.success(t.msg.sessionAdded); reload(); return true; } catch (e) { fail(e); return false; }
  };
  const remove = async (s) => {
    try { await deleteSession(s.id); toast.success(t.msg.sessionRemoved); setOpenId(null); reload(); } catch (e) { fail(e); }
  };
  const seats = async (s, enrolled) => {
    try { await updateSession(s.id, { enrolled }); toast.success(t.msg.seatsUpdated); reload(); } catch (e) { fail(e); }
  };

  return (
    <>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight">{tt.title}</h1>
          <p className="mt-1 text-sm text-slate-500">{tt.sub}</p>
        </div>
        <button onClick={() => setAdding(true)} disabled={loading && !data} className="inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white shadow-sm shadow-brand/30 transition-all hover:-translate-y-px hover:bg-indigo-600 hover:shadow-md disabled:opacity-60">
          <Plus size={16} />{tt.add}
        </button>
      </div>

      <Card className="p-4">
        <div className="flex flex-wrap items-end gap-3">
          <Select className="min-w-[9rem] flex-1" label={tt.fRoom} value={room} onChange={setRoom}>
            <option value="all">{tt.allRooms}</option>
            {ROOMS.map((r) => <option key={r} value={r}>{tt.room} {r}</option>)}
            <option value="online">{t.onl.online}</option>
          </Select>
          <Select className="min-w-[9rem] flex-1" label={tt.fTeacher} value={teacher} onChange={setTeacher}>
            <option value="all">{tt.allTeachers}</option>
            {teacherNames.map((n) => <option key={n} value={n}>{n}</option>)}
          </Select>
          <Select className="min-w-[9rem] flex-1" label={tt.fTrack} value={track} onChange={setTrack}>
            <option value="all">{tt.allTracks}</option>
            {TRACKS.map((x) => <option key={x.key} value={x.key}>{trackLabel(t, x.key)}</option>)}
          </Select>
          <div className="flex items-center gap-3 pb-2">
            <span className="text-sm text-slate-500"><b className="text-ink">{filtered.length}</b> {tt.count}</span>
            {active && <button onClick={clear} className="inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-semibold text-brand transition-colors hover:bg-indigo-50"><X size={13} />{tt.clear}</button>}
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2 border-t border-line pt-3">
          {TRACKS.map((x) => (
            <button key={x.key} onClick={() => setTrack(track === x.key ? 'all' : x.key)} className={'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-medium transition-all ' + (track === x.key ? 'border-brand bg-indigo-50 text-brand' : 'border-line bg-white text-slate-600 hover:border-slate-300')}>
              <span className={'h-2 w-2 rounded-full ' + x.bar}></span>{trackLabel(t, x.key)}
            </button>
          ))}
        </div>
      </Card>

      {loading && !data ? <GridSkeleton /> : error && !data ? (
        <Card className="mx-auto max-w-md p-8 text-center">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-rose-50 text-rose-600"><AlertTriangle size={22} /></div>
          <p className="mt-4 font-medium">{t.msg.loadError}</p>
          <button onClick={reload} className="mt-4 inline-flex items-center gap-2 rounded-lg bg-brand px-4 py-2 text-sm font-medium text-white transition-colors hover:bg-indigo-600"><RefreshCw size={15} />{t.msg.retry}</button>
        </Card>
      ) : (
        <Card className="overflow-hidden">
          <div className="overflow-x-auto">
            <div dir="ltr" className="min-w-[1440px]">
              <div className={COLS + ' border-b border-line bg-canvas'}>
                <div></div>
                {[0, 1, 2, 3, 4, 5].map((d) => <div key={d} className="border-s border-line px-3 py-3 text-center text-sm font-semibold">{dayName(t.locale, d)}</div>)}
              </div>
              <div className={COLS}>
                <div className="relative" style={{ height: GRID_H }}>
                  {HOURS.map((h, i) => (
                    <div key={h} className="absolute end-2 -translate-y-1/2 text-[11px] font-medium text-slate-400" style={{ top: i * ROW, display: i === 0 ? 'none' : 'block' }}>{fmtTime(h * 60)}</div>
                  ))}
                </div>
                {byDay.map((list, d) => (
                  <div key={d} className="relative border-s border-line" style={{ height: GRID_H }}>
                    {HOURS.map((h, i) => <div key={h} className="absolute inset-x-0 border-t border-slate-100" style={{ top: i * ROW }}></div>)}
                    {list.map((s) => <Block key={s.id} s={s} onOpen={(x) => setOpenId(x.id)} />)}
                  </div>
                ))}
              </div>
            </div>
          </div>
          {filtered.length === 0 && <div className="border-t border-line p-10 text-center text-sm text-slate-500">{tt.empty}</div>}
        </Card>
      )}

      {adding && <AddSessionModal sessions={sessions} onAdd={add} onClose={() => setAdding(false)} />}
      {open && <SessionDetail s={open} onClose={() => setOpenId(null)} onRemove={remove} onSeats={seats} />}
    </>
  );
}
