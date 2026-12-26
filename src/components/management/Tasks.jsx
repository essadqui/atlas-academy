import { useState } from 'react';
import { Plus, ListChecks, Trash2, Check, RotateCcw } from 'lucide-react';
import { Card, Skeleton } from '../ui';
import { Field, Modal, Empty, LoadError, inputCls, btnPrimary, btnGhost, todayStr } from '../formKit';
import { useLive } from '../../lib/useLive';
import { listTasks, saveTask, setTaskStatus, deleteTask } from '../../lib/db';
import { useToast } from '../../lib/toast';
import { useLang } from '../../lib/lang';

const PRI = { high: 'bg-rose-50 text-rose-700 ring-rose-600/20', normal: 'bg-slate-100 text-slate-600 ring-slate-500/20', low: 'bg-sky-50 text-sky-700 ring-sky-600/20' };
const TABLES = ['tasks'];

export default function Tasks() {
  const { t } = useLang();
  const a = t.mg;
  const toast = useToast();
  const { data, loading, error, reload } = useLive(listTasks, TABLES);
  const [show, setShow] = useState('open');
  const [edit, setEdit] = useState(null);
  const today = todayStr();
  const rows = (data || []).filter((x) => show === 'all' || x.status === show).sort((x, y) => (x.status !== y.status ? (x.status === 'open' ? -1 : 1) : (x.due_date || '9999').localeCompare(y.due_date || '9999')));
  const fmtDate = (d) => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short' }).format(new Date(d + 'T12:00:00'));
  const toggle = async (x) => { try { await setTaskStatus(x.id, x.status === 'open' ? 'done' : 'open'); reload(); } catch { toast.error(t.msg.genericError); } };

  return (
    <Card>
      <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
        <div className="flex rounded-lg border border-line p-0.5 text-sm">
          {['open', 'done', 'all'].map((k) => <button key={k} onClick={() => setShow(k)} className={'rounded-md px-3 py-1.5 font-medium transition-colors ' + (show === k ? 'bg-indigo-50 text-brand' : 'text-slate-500 hover:text-ink')}>{k === 'all' ? a.allTasks : a[k]}</button>)}
        </div>
        <span className="flex-1" />
        <button onClick={() => setEdit('new')} className={btnPrimary}><Plus size={16} />{a.addTask}</button>
      </div>
      {loading && !data ? <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
        : error && !data ? <LoadError t={t} onRetry={reload} />
        : !rows.length ? <Empty icon={ListChecks} title={a.noTasks} help={a.noTasksHelp} action={<button onClick={() => setEdit('new')} className={btnPrimary}><Plus size={16} />{a.addTask}</button>} />
        : (
          <ul className="divide-y divide-line">
            {rows.map((x) => {
              const late = x.status === 'open' && x.due_date && x.due_date < today;
              return (
                <li key={x.id} className="flex items-start gap-3 p-4">
                  <button onClick={() => toggle(x)} title={x.status === 'open' ? a.markDone : a.reopen} aria-label={x.status === 'open' ? a.markDone : a.reopen}
                    className={'mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border transition-colors ' + (x.status === 'done' ? 'border-emerald-500 bg-emerald-500 text-white' : 'border-slate-300 text-transparent hover:border-brand hover:text-brand')}>
                    {x.status === 'done' ? <RotateCcw size={12} className="hidden" /> : null}<Check size={14} />
                  </button>
                  <div className="min-w-0 flex-1 cursor-pointer" onClick={() => setEdit(x)}>
                    <div className={'font-medium ' + (x.status === 'done' ? 'text-slate-400 line-through' : '')}>{x.title}</div>
                    {x.details && <div className="mt-0.5 truncate text-sm text-slate-500">{x.details}</div>}
                    <div className="mt-1.5 flex flex-wrap items-center gap-2 text-xs">
                      <span className={'rounded-full px-2 py-0.5 font-medium ring-1 ring-inset ' + PRI[x.priority]}>{a.priorities[x.priority]}</span>
                      {x.owner && <span className="text-slate-500">{x.owner}</span>}
                      {x.due_date && <span className={late ? 'font-semibold text-rose-600' : 'text-slate-500'}>{late ? a.overdue + ' · ' : ''}{fmtDate(x.due_date)}</span>}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      {edit && <TaskModal task={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </Card>
  );
}

function TaskModal({ task, onClose, onSaved }) {
  const { t } = useLang();
  const a = t.mg;
  const toast = useToast();
  const [f, setF] = useState(task ? { ...task, details: task.details || '', owner: task.owner || '', due_date: task.due_date || '' } : { title: '', details: '', owner: '', due_date: '', priority: 'normal', status: 'open' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    if (!f.title.trim()) return setErr(a.required);
    setBusy(true); setErr('');
    try { await saveTask(task?.id, f); toast.success(a.taskSaved); onSaved(); } catch { setErr(t.msg.genericError); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirmDel) return setConfirmDel(true);
    setBusy(true);
    try { await deleteTask(task.id); toast.success(a.taskDeleted); onSaved(); } catch { setErr(t.msg.genericError); setBusy(false); }
  };
  return (
    <Modal title={task ? a.editTask : a.addTask} onClose={onClose} onSubmit={save} busy={busy} saveLabel={a.save} cancelLabel={a.cancel} closeLabel={a.cancel}
      footerExtra={task && <button type="button" onClick={remove} disabled={busy} className={btnGhost + ' !text-rose-600'}><Trash2 size={15} />{confirmDel ? a.confirmDelete : a.delete}</button>}>
      <Field label={a.taskTitle}><input value={f.title} onChange={set('title')} placeholder={a.taskPh} maxLength={160} className={inputCls} /></Field>
      <Field label={a.details}><textarea rows={2} value={f.details} onChange={set('details')} maxLength={1000} className={inputCls} /></Field>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label={a.owner}><input value={f.owner} onChange={set('owner')} placeholder={a.ownerPh} maxLength={80} className={inputCls} /></Field>
        <Field label={a.due2}><input type="date" value={f.due_date} onChange={set('due_date')} className={inputCls} /></Field>
        <Field label={a.priority}><select value={f.priority} onChange={set('priority')} className={inputCls}>{['low', 'normal', 'high'].map((p) => <option key={p} value={p}>{a.priorities[p]}</option>)}</select></Field>
      </div>
      {err && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">{err}</div>}
    </Modal>
  );
}
