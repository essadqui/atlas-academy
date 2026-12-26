import { useMemo, useState } from 'react';
import { Plus, Megaphone, Trash2 } from 'lucide-react';
import { Card, Skeleton } from '../ui';
import { Field, Modal, Empty, LoadError, inputCls, btnPrimary, btnGhost, todayStr } from '../formKit';
import { useLive } from '../../lib/useLive';
import { listCampaigns, saveCampaign, deleteCampaign, marketingReport } from '../../lib/db';
import { useToast } from '../../lib/toast';
import { useLang } from '../../lib/lang';
import { useCallback } from 'react';

const CHANNELS = ['instagram', 'facebook', 'whatsapp', 'tiktok', 'google', 'flyers', 'radio', 'school_visit', 'referral', 'other'];
const CSTAT = ['planned', 'running', 'done', 'cancelled'];
const TONE = { planned: 'bg-sky-50 text-sky-700 ring-sky-600/20', running: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', done: 'bg-slate-100 text-slate-600 ring-slate-500/20', cancelled: 'bg-rose-50 text-rose-700 ring-rose-600/20' };
const TABLES = ['campaigns', 'leads', 'expenses'];

export default function Campaigns() {
  const { t, fmt } = useLang();
  const a = t.mk;
  const { data: camps, loading, error, reload } = useLive(listCampaigns, TABLES);
  // results per campaign over the last year (money fields are empty for non-admins)
  const loadStats = useCallback(async () => { const to = todayStr(); const from = new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10); try { return await marketingReport(from, to); } catch { return null; } }, []);
  const { data: rep } = useLive(loadStats, TABLES);
  const stats = useMemo(() => Object.fromEntries((rep?.by_campaign || []).map((c) => [c.id, c])), [rep]);
  const [edit, setEdit] = useState(null);
  const fmtDate = (d) => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(d + 'T12:00:00'));

  return (
    <Card>
      <div className="flex items-center justify-between gap-3 border-b border-line p-4">
        <p className="text-sm text-slate-500">{a.spentHint}</p>
        <button onClick={() => setEdit('new')} className={btnPrimary + ' shrink-0'}><Plus size={16} />{a.addCampaign}</button>
      </div>
      {loading && !camps ? <div className="space-y-3 p-4">{[0, 1].map((i) => <Skeleton key={i} className="h-20" />)}</div>
        : error && !camps ? <LoadError t={t} onRetry={reload} />
        : !camps.length ? <Empty icon={Megaphone} title={a.noCampaigns} help={a.noCampaignsHelp} action={<button onClick={() => setEdit('new')} className={btnPrimary}><Plus size={16} />{a.addCampaign}</button>} />
        : (
          <ul className="divide-y divide-line">
            {camps.map((c) => {
              const s = stats[c.id];
              return (
                <li key={c.id} className="cursor-pointer p-4 transition-colors hover:bg-slate-50" onClick={() => setEdit(c)}>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="font-semibold">{c.name}</span>
                    <span className={'rounded-full px-2.5 py-0.5 text-xs font-medium ring-1 ring-inset ' + TONE[c.status]}>{a.cStatuses[c.status]}</span>
                    <span className="text-xs text-slate-500">{a.channels[c.channel]} · {fmtDate(c.start_date)}{c.end_date ? ' → ' + fmtDate(c.end_date) : ''}</span>
                  </div>
                  {c.goal && <p className="mt-1 text-sm text-slate-600">{c.goal}</p>}
                  <dl className="mt-3 grid grid-cols-2 gap-3 text-sm sm:grid-cols-5">
                    <div><dt className="text-xs text-slate-500">{a.budget}</dt><dd className="font-semibold">{fmt(c.budget_planned)}</dd></div>
                    <div><dt className="text-xs text-slate-500">{a.spent}</dt><dd className="font-semibold">{s?.spent != null ? fmt(s.spent) : '—'}</dd></div>
                    <div><dt className="text-xs text-slate-500">{a.leadsCol}</dt><dd className="font-semibold">{s ? s.leads : '—'}</dd></div>
                    <div><dt className="text-xs text-slate-500">{a.enrolledCol}</dt><dd className="font-semibold">{s ? s.enrolled : '—'}</dd></div>
                    <div><dt className="text-xs text-slate-500">{a.costEnrolled}</dt><dd className="font-semibold">{s?.cost_per_enrolled != null ? fmt(s.cost_per_enrolled) : '—'}</dd></div>
                  </dl>
                </li>
              );
            })}
          </ul>
        )}
      {edit && <CampaignModal camp={edit === 'new' ? null : edit} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </Card>
  );
}

function CampaignModal({ camp, onClose, onSaved }) {
  const { t } = useLang();
  const a = t.mk;
  const toast = useToast();
  const [f, setF] = useState(camp ? { ...camp, end_date: camp.end_date || '', goal: camp.goal || '', notes: camp.notes || '' } : { name: '', channel: 'instagram', start_date: todayStr(), end_date: '', budget_planned: '', goal: '', status: 'planned', notes: '' });
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const save = async () => {
    if (!f.name.trim()) return setErr(a.nameRequired);
    if (f.end_date && f.end_date < f.start_date) return setErr(a.dateOrder);
    setBusy(true); setErr('');
    try { await saveCampaign(camp?.id, { ...f, name: f.name }); toast.success(a.campSaved); onSaved(); } catch { setErr(t.msg.genericError); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirmDel) return setConfirmDel(true);
    setBusy(true);
    try { await deleteCampaign(camp.id); toast.success(a.campDeleted); onSaved(); } catch { setErr(t.msg.genericError); setBusy(false); }
  };
  return (
    <Modal title={camp ? a.editCampaign : a.addCampaign} onClose={onClose} onSubmit={save} busy={busy} saveLabel={a.save} cancelLabel={a.cancel} closeLabel={a.close}
      footerExtra={camp && <button type="button" onClick={remove} disabled={busy} className={btnGhost + ' !text-rose-600'}><Trash2 size={15} />{confirmDel ? a.confirmDelete : a.delete}</button>}>
      <Field label={a.cName}><input value={f.name} onChange={set('name')} placeholder={a.cNamePh} maxLength={120} className={inputCls} /></Field>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={a.channel}><select value={f.channel} onChange={set('channel')} className={inputCls}>{CHANNELS.map((c) => <option key={c} value={c}>{a.channels[c]}</option>)}</select></Field>
        <Field label={a.status}><select value={f.status} onChange={set('status')} className={inputCls}>{CSTAT.map((c) => <option key={c} value={c}>{a.cStatuses[c]}</option>)}</select></Field>
        <Field label={a.start}><input type="date" value={f.start_date} onChange={set('start_date')} className={inputCls} /></Field>
        <Field label={a.end}><input type="date" value={f.end_date} onChange={set('end_date')} className={inputCls} /></Field>
        <Field label={a.budget}><input type="number" min="0" step="50" value={f.budget_planned} onChange={set('budget_planned')} className={inputCls} /></Field>
      </div>
      <Field label={a.goal}><input value={f.goal} onChange={set('goal')} placeholder={a.goalPh} maxLength={300} className={inputCls} /></Field>
      <Field label={a.cNotes}><textarea rows={2} value={f.notes} onChange={set('notes')} maxLength={1000} className={inputCls} /></Field>
      {err && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">{err}</div>}
    </Modal>
  );
}
