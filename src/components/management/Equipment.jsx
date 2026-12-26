import { useCallback, useMemo, useState } from 'react';
import { Plus, Package, Trash2, AlertTriangle, Video } from 'lucide-react';
import { Card, Skeleton } from '../ui';
import { Field, Modal, Empty, LoadError, inputCls, btnPrimary, btnGhost, todayStr } from '../formKit';
import { useLive } from '../../lib/useLive';
import { listEquipment, saveEquipment, deleteEquipment, fetchSessions } from '../../lib/db';
import { useToast } from '../../lib/toast';
import { useLang } from '../../lib/lang';

const CATS = ['furniture', 'electronics', 'books', 'teaching_aids', 'safety', 'other'];
const CONDS = ['good', 'fair', 'needs_repair', 'broken'];
const TONE = { good: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', fair: 'bg-sky-50 text-sky-700 ring-sky-600/20', needs_repair: 'bg-amber-50 text-amber-700 ring-amber-600/20', broken: 'bg-rose-50 text-rose-700 ring-rose-600/20' };
const WEEK_MINUTES = 6 * 12 * 60;   // Monday–Saturday, 08:00–20:00

export default function Equipment() {
  const { t } = useLang();
  const a = t.mg;
  const { data, loading, error, reload } = useLive(listEquipment, ['equipment_items']);
  const sessions = useLive(useCallback(() => fetchSessions().catch(() => []), []), ['timetable_sessions']).data || [];
  const [edit, setEdit] = useState(null);
  const today = todayStr();

  const rooms = useMemo(() => {
    const m = new Map([1, 2, 3, 4, 5, 6].map((r) => [r, { room: r, mins: 0, classes: 0 }]));
    let online = 0;
    sessions.forEach((s) => { if (s.mode === 'online' || !s.room) { online++; return; } const e = m.get(s.room); if (e) { e.mins += s.dur; e.classes++; } });
    return { list: [...m.values()], online };
  }, [sessions]);
  const attention = (data || []).filter((e) => ['needs_repair', 'broken'].includes(e.condition) || (e.next_check && e.next_check <= today));
  const fmtDate = (d) => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d + 'T12:00:00'));

  return (
    <>
      <Card className="p-5">
        <h2 className="text-base font-semibold">{a.roomUse}</h2>
        <p className="mt-0.5 text-sm text-slate-500">{a.roomUseSub}</p>
        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {rooms.list.map((r) => {
            const pct = Math.round((r.mins / WEEK_MINUTES) * 100);
            return (
              <div key={r.room} className="rounded-lg border border-line p-3">
                <div className="text-xs font-medium text-slate-500">{a.roomN} {r.room}</div>
                <div className="mt-1 text-lg font-semibold">{Math.round((r.mins / 60) * 10) / 10} <span className="text-xs font-normal text-slate-500">{a.hoursWeek}</span></div>
                <div className="mt-2 h-1.5 rounded-full bg-slate-100"><div className="h-full rounded-full bg-brand" style={{ width: Math.min(100, pct) + '%' }} /></div>
                <div className="mt-1 text-xs text-slate-500">{pct}% {a.occupancy}</div>
              </div>
            );
          })}
        </div>
        {rooms.online > 0 && <p className="mt-3 flex items-center gap-2 text-sm text-slate-500"><Video size={15} />{a.onlineClasses}: {rooms.online} {a.onlineN}</p>}
      </Card>

      {attention.length > 0 && (
        <Card className="border-amber-200 bg-amber-50/50 p-4">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-amber-800"><AlertTriangle size={16} />{a.attention} ({attention.length})</h3>
          <ul className="mt-2 space-y-1 text-sm text-amber-900">{attention.map((e) => <li key={e.id}>{e.name}{e.room ? ' · ' + a.roomN + ' ' + e.room : ''} — {['needs_repair', 'broken'].includes(e.condition) ? a.conditions[e.condition] : a.checkDue + ' ' + fmtDate(e.next_check)}</li>)}</ul>
        </Card>
      )}

      <Card>
        <div className="flex justify-end border-b border-line p-4"><button onClick={() => setEdit('new')} className={btnPrimary}><Plus size={16} />{a.addItem}</button></div>
        {loading && !data ? <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          : error && !data ? <LoadError t={t} onRetry={reload} />
          : !data.length ? <Empty icon={Package} title={a.noItems} help={a.noItemsHelp} action={<button onClick={() => setEdit('new')} className={btnPrimary}><Plus size={16} />{a.addItem}</button>} />
          : (
            <div className="overflow-x-auto"><table className="w-full text-sm">
              <thead className="border-b border-line text-xs text-slate-500"><tr>{[a.itemName, a.eqCategory, a.room, a.qty, a.condition, a.nextCheck].map((h) => <th key={h} className="px-4 py-2.5 text-start font-medium">{h}</th>)}</tr></thead>
              <tbody className="divide-y divide-line">{data.map((e) => (
                <tr key={e.id} className="cursor-pointer hover:bg-slate-50" onClick={() => setEdit(e)}>
                  <td className="px-4 py-3 font-medium">{e.name}</td><td className="px-4 py-3 text-slate-600">{a.eqCats[e.category]}</td>
                  <td className="px-4 py-3 text-slate-600">{e.room ? a.roomN + ' ' + e.room : '—'}</td><td className="px-4 py-3">{e.quantity}</td>
                  <td className="px-4 py-3"><span className={'rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset ' + TONE[e.condition]}>{a.conditions[e.condition]}</span></td>
                  <td className={'px-4 py-3 text-xs ' + (e.next_check && e.next_check <= today ? 'font-semibold text-amber-700' : 'text-slate-600')}>{e.next_check ? fmtDate(e.next_check) : '—'}</td></tr>
              ))}</tbody></table></div>
          )}
        {edit && <ItemModal item={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
      </Card>
    </>
  );
}

function ItemModal({ item, onClose, onSaved }) {
  const { t } = useLang();
  const a = t.mg;
  const toast = useToast();
  const [f, setF] = useState(item ? { ...item, room: item.room || '', next_check: item.next_check || '', notes: item.notes || '' } : { name: '', category: 'electronics', room: '', quantity: 1, condition: 'good', next_check: '', notes: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    if (!f.name.trim()) return setErr(a.required);
    setBusy(true); setErr('');
    try { await saveEquipment(item?.id, f); toast.success(a.itemSaved); onSaved(); } catch { setErr(t.msg.genericError); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirmDel) return setConfirmDel(true);
    setBusy(true);
    try { await deleteEquipment(item.id); toast.success(a.itemDeleted); onSaved(); } catch { setErr(t.msg.genericError); setBusy(false); }
  };
  return (
    <Modal title={item ? a.editItem : a.addItem} onClose={onClose} onSubmit={save} busy={busy} saveLabel={a.save} cancelLabel={a.cancel} closeLabel={a.cancel}
      footerExtra={item && <button type="button" onClick={remove} disabled={busy} className={btnGhost + ' !text-rose-600'}><Trash2 size={15} />{confirmDel ? a.confirmDelete : a.delete}</button>}>
      <Field label={a.itemName}><input value={f.name} onChange={set('name')} placeholder={a.itemPh} maxLength={120} className={inputCls} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={a.eqCategory}><select value={f.category} onChange={set('category')} className={inputCls}>{CATS.map((c) => <option key={c} value={c}>{a.eqCats[c]}</option>)}</select></Field>
        <Field label={a.room}><select value={f.room} onChange={set('room')} className={inputCls}><option value="">{a.noRoom}</option>{[1, 2, 3, 4, 5, 6].map((r) => <option key={r} value={r}>{a.roomN} {r}</option>)}</select></Field>
        <Field label={a.qty}><input type="number" min="1" max="10000" value={f.quantity} onChange={set('quantity')} className={inputCls} /></Field>
        <Field label={a.condition}><select value={f.condition} onChange={set('condition')} className={inputCls}>{CONDS.map((c) => <option key={c} value={c}>{a.conditions[c]}</option>)}</select></Field>
        <Field label={a.nextCheck}><input type="date" value={f.next_check} onChange={set('next_check')} className={inputCls} /></Field>
      </div>
      <Field label={a.notes}><textarea rows={2} value={f.notes} onChange={set('notes')} maxLength={300} className={inputCls} /></Field>
      {err && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">{err}</div>}
    </Modal>
  );
}
