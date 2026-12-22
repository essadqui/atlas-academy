import { useState } from 'react';
import { X, UserPlus, Pencil, Loader } from 'lucide-react';
import { Select } from './ui';
import { TRACKS, trackLabel } from '../timetableData';
import { insertStudent, updateStudent } from '../lib/db';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const PHONE = /^\+?[0-9 ()-]{8,20}$/;
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const inputCls = 'w-full rounded-lg border border-line bg-white px-3 py-2 text-sm outline-none transition-all placeholder:text-slate-400 hover:border-slate-300 focus:border-brand focus:ring-4 focus:ring-brand/10';

export default function AddStudentModal({ student, onClose, onSaved }) {
  const { t } = useLang();
  const toast = useToast();
  const s = t.st;
  const [f, setF] = useState(student
    ? { name: student.full_name, phone: student.phone, language: student.language || 'German', level: student.level || 'B1', fee: student.tuition_fee, due: student.due_date || '' }
    : { name: '', phone: '', language: 'German', level: 'B1', fee: 4800, due: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));
  const isLang = f.language !== 'Web Dev';

  const save = async (e) => {
    e.preventDefault();
    if (f.name.trim().length < 2) return setErr(s.invalidName);
    if (!PHONE.test(f.phone.trim())) return setErr(s.invalidPhone);
    setBusy(true);
    setErr('');
    try {
      const row = {
        full_name: f.name.trim(), phone: f.phone.trim(), language: f.language,
        level: isLang ? f.level : null, track: f.language + (isLang ? ' ' + f.level : ''),
        tuition_fee: Number(f.fee) || 0, due_date: f.due || null
      };
      if (student) await updateStudent(student.id, row);
      else await insertStudent({ ...row, source: 'staff', status: 'pending' });
      toast.success(student ? t.msg.studentUpdated : t.msg.studentAdded);
      onSaved();
      onClose();
    } catch {
      toast.error(t.msg.genericError);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-ink/40 p-0 backdrop-blur-sm sm:items-center sm:p-4" onClick={onClose}>
      <form onSubmit={save} noValidate className="pop flex max-h-[92vh] w-full max-w-lg flex-col rounded-t-2xl border border-line bg-white shadow-2xl sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-6 py-4">
          <h3 className="text-lg font-semibold">{student ? s.editStudent : s.newStudent}</h3>
          <button type="button" onClick={onClose} className="rounded-md p-1.5 text-slate-500 transition-colors hover:bg-slate-100" aria-label={t.close}><X size={18} /></button>
        </div>
        <div className="space-y-4 overflow-y-auto px-6 py-5">
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{s.fullName}</span><input value={f.name} onChange={(e) => set('name', e.target.value)} className={inputCls} /></label>
          <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{s.phone}</span><input type="tel" dir="ltr" value={f.phone} onChange={(e) => set('phone', e.target.value)} placeholder="06 12 34 56 78" className={inputCls + ' text-start'} /></label>
          <div className="grid gap-4 sm:grid-cols-2">
            <Select label={s.trackL} value={f.language} onChange={(v) => set('language', v)}>{TRACKS.map((x) => <option key={x.key} value={x.key}>{trackLabel(t, x.key)}</option>)}</Select>
            {isLang && <Select label={s.levelL} value={f.level} onChange={(v) => set('level', v)}>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</Select>}
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{s.fee}</span><input type="number" min="0" step="50" value={f.fee} onChange={(e) => set('fee', e.target.value)} className={inputCls} /></label>
            <label className="block"><span className="mb-1 block text-xs font-medium text-slate-500">{s.due}</span><input type="date" value={f.due} onChange={(e) => set('due', e.target.value)} className={inputCls} /></label>
          </div>
          {err && <div role="alert" className="pop rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">{err}</div>}
        </div>
        <div className="flex gap-2 border-t border-line px-6 py-4">
          <button type="button" onClick={onClose} className="flex-1 rounded-lg border border-line bg-white px-4 py-2.5 text-sm font-medium transition-colors hover:bg-slate-50 sm:flex-none">{s.cancel}</button>
          <button type="submit" disabled={busy} className="flex flex-1 items-center justify-center gap-2 rounded-lg bg-brand px-4 py-2.5 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-all hover:bg-indigo-600 disabled:cursor-not-allowed disabled:opacity-70">
            {busy ? <><Loader size={16} className="animate-spin" />{s.creating}</> : <>{student ? <Pencil size={16} /> : <UserPlus size={16} />}{student ? s.save : s.create}</>}
          </button>
        </div>
      </form>
    </div>
  );
}
