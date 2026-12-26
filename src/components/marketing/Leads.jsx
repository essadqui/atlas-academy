import { useCallback, useEffect, useMemo, useState } from 'react';
import { Plus, Search, Users, MessageCircle, Trash2, Loader, BellRing } from 'lucide-react';
import { Card, Skeleton } from '../ui';
import { Field, Modal, Empty, LoadError, inputCls, btnPrimary, btnGhost, todayStr } from '../formKit';
import { useLive } from '../../lib/useLive';
import { listLeads, saveLead, deleteLead, listCampaigns, listLeadNotes, addLeadNote } from '../../lib/db';
import { toWhatsAppNumber } from '../../lib/phone';
import { useToast } from '../../lib/toast';
import { useLang } from '../../lib/lang';

const SOURCES = ['instagram', 'facebook', 'whatsapp', 'tiktok', 'google', 'walk_in', 'referral', 'flyers', 'website', 'placement_test', 'other'];
const STATUSES = ['new', 'contacted', 'trial', 'enrolled', 'lost'];
const LANGS = ['German', 'French', 'English', 'Spanish', 'Web Dev'];
const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
const PHONE = /^\+?[0-9 ()-]{8,20}$/;
const key9 = (p) => String(p || '').replace(/\D/g, '').slice(-9);
const TONE = { new: 'bg-sky-50 text-sky-700 ring-sky-600/20', contacted: 'bg-amber-50 text-amber-700 ring-amber-600/20', trial: 'bg-violet-50 text-violet-700 ring-violet-600/20', enrolled: 'bg-emerald-50 text-emerald-700 ring-emerald-600/20', lost: 'bg-slate-100 text-slate-600 ring-slate-500/20' };
const TABLES = ['leads', 'campaigns'];
const EMPTY = { full_name: '', phone: '', language: '', level: '', source: 'instagram', status: 'new', campaign_id: '', next_follow_up: '', notes: '', lost_reason: '' };

export default function Leads() {
  const { t } = useLang();
  const a = t.mk;
  const toast = useToast();
  const { data: leads, loading, error, reload } = useLive(listLeads, TABLES);
  const loadCamps = useCallback(() => listCampaigns().catch(() => []), []);
  const { data: camps } = useLive(loadCamps, TABLES);
  const [q, setQ] = useState('');
  const [filter, setFilter] = useState('open');
  const [edit, setEdit] = useState(null);   // null | 'new' | lead

  const today = todayStr();
  const rows = useMemo(() => {
    const s = q.trim().toLowerCase();
    return (leads || []).filter((l) => {
      if (filter === 'open' ? !['new', 'contacted', 'trial'].includes(l.status) : filter !== 'all' && l.status !== filter) return false;
      return !s || l.full_name.toLowerCase().includes(s) || (l.phone || '').replace(/\s/g, '').includes(s.replace(/\s/g, ''));
    });
  }, [leads, q, filter]);
  const open = (leads || []).filter((l) => ['new', 'contacted', 'trial'].includes(l.status));
  const overdue = open.filter((l) => l.next_follow_up && l.next_follow_up < today).length;
  const dueToday = open.filter((l) => l.next_follow_up === today).length;
  const fmtDate = (d) => new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short' }).format(new Date(d + 'T12:00:00'));

  const setStatus = async (l, status) => {
    try { await saveLead(l.id, { ...l, status }); toast.success(a.saved); } catch { toast.error(t.msg.genericError); }
    reload();
  };

  return (
    <>
      <div className="grid gap-3 sm:grid-cols-3">
        <Card className={'flex items-center gap-3 p-4 ' + (overdue ? 'border-rose-200 bg-rose-50/40' : '')}>
          <BellRing size={20} className={overdue ? 'text-rose-600' : 'text-slate-400'} />
          <div><div className="text-xs font-medium text-slate-500">{a.dueTitle}</div>
            <div className="text-sm font-semibold">{overdue + dueToday === 0 ? a.nothingDue : `${overdue} ${a.overdue} · ${dueToday} ${a.dueToday}`}</div></div>
        </Card>
        <Card className="p-4"><div className="text-xs font-medium text-slate-500">{a.openOnly}</div><div className="text-2xl font-semibold">{open.length}</div></Card>
        <Card className="p-4"><div className="text-xs font-medium text-slate-500">{a.statuses.enrolled}</div><div className="text-2xl font-semibold">{(leads || []).filter((l) => l.status === 'enrolled').length}</div></Card>
      </div>

      <Card>
        <div className="flex flex-wrap items-center gap-2 border-b border-line p-4">
          <div className="relative min-w-[12rem] flex-1">
            <Search size={16} className="pointer-events-none absolute start-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder={a.search} className={inputCls + ' ps-9'} aria-label={a.search} />
          </div>
          <select value={filter} onChange={(e) => setFilter(e.target.value)} className={inputCls + ' !w-auto'} aria-label={a.status}>
            <option value="open">{a.openOnly}</option><option value="all">{a.all}</option>
            {STATUSES.map((s) => <option key={s} value={s}>{a.statuses[s]}</option>)}
          </select>
          <button onClick={() => setEdit('new')} className={btnPrimary}><Plus size={16} />{a.addLead}</button>
        </div>
        <p className="border-b border-line bg-slate-50/60 px-4 py-2 text-xs text-slate-500">{a.autoNote}</p>

        {loading && !leads ? <div className="space-y-3 p-4">{[0, 1, 2].map((i) => <Skeleton key={i} className="h-12" />)}</div>
          : error && !leads ? <LoadError t={t} onRetry={reload} />
          : !rows.length ? <Empty icon={Users} title={a.noLeads} help={a.noLeadsHelp} action={<button onClick={() => setEdit('new')} className={btnPrimary}><Plus size={16} />{a.addLead}</button>} />
          : (
            <div className="overflow-x-auto">
              <table className="w-full text-start text-sm">
                <thead className="border-b border-line text-xs font-medium text-slate-500"><tr>
                  {[a.colLead, a.colInterest, a.colSource, a.colStatus, a.colFollow].map((h) => <th key={h} className="px-4 py-2.5 text-start font-medium">{h}</th>)}
                </tr></thead>
                <tbody className="divide-y divide-line">
                  {rows.map((l) => {
                    const late = l.next_follow_up && l.next_follow_up < today && ['new', 'contacted', 'trial'].includes(l.status);
                    return (
                      <tr key={l.id} className="cursor-pointer transition-colors hover:bg-slate-50" onClick={() => setEdit(l)}>
                        <td className="px-4 py-3"><div className="font-medium">{l.full_name}</div><div className="text-xs text-slate-500" dir="ltr">{l.phone || '—'}</div></td>
                        <td className="px-4 py-3 text-slate-600">{[l.language, l.level].filter(Boolean).join(' ') || '—'}</td>
                        <td className="px-4 py-3 text-slate-600">{a.sources[l.source]}</td>
                        <td className="px-4 py-3" onClick={(e) => e.stopPropagation()}>
                          <select value={l.status} onChange={(e) => setStatus(l, e.target.value)} aria-label={a.status}
                            className={'cursor-pointer rounded-full px-2.5 py-1 text-xs font-medium ring-1 ring-inset outline-none ' + TONE[l.status]}>
                            {STATUSES.map((s) => <option key={s} value={s}>{a.statuses[s]}</option>)}
                          </select>
                        </td>
                        <td className={'px-4 py-3 text-xs font-medium ' + (late ? 'text-rose-600' : 'text-slate-600')}>{l.next_follow_up ? fmtDate(l.next_follow_up) : '—'}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
      </Card>
      {edit && <LeadModal lead={edit === 'new' ? null : edit} all={leads || []} camps={camps || []} onClose={() => setEdit(null)} onSaved={() => { setEdit(null); reload(); }} />}
    </>
  );
}

function LeadModal({ lead, all, camps, onClose, onSaved }) {
  const { t } = useLang();
  const a = t.mk;
  const toast = useToast();
  const [f, setF] = useState(lead ? { ...EMPTY, ...Object.fromEntries(Object.entries(lead).map(([k, v]) => [k, v ?? ''])) } : EMPTY);
  const [err, setErr] = useState('');
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState(false);
  const [notes, setNotes] = useState(null);
  const [nk, setNk] = useState('note');
  const [nt, setNt] = useState('');
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const loadNotes = useCallback(() => (lead ? listLeadNotes(lead.id).then(setNotes).catch(() => setNotes([])) : Promise.resolve()), [lead]);
  useEffect(() => { loadNotes(); }, [loadNotes]);

  const dup = f.phone && PHONE.test(f.phone.trim()) ? all.find((l) => l.id !== lead?.id && key9(l.phone) === key9(f.phone)) : null;
  const wa = toWhatsAppNumber(f.phone);

  const save = async () => {
    if (f.full_name.trim().length < 2) return setErr(a.nameRequired);
    if (f.phone.trim() && !PHONE.test(f.phone.trim())) return setErr(a.phoneBad);
    setBusy(true); setErr('');
    try { await saveLead(lead?.id, f); toast.success(a.saved); onSaved(); }
    catch { setErr(t.msg.genericError); } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirmDel) return setConfirmDel(true);
    setBusy(true);
    try { await deleteLead(lead.id); toast.success(a.deleted); onSaved(); } catch { setErr(t.msg.genericError); setBusy(false); }
  };
  const addNote = async () => {
    if (!nt.trim()) return;
    try { await addLeadNote(lead.id, nk, nt); setNt(''); await loadNotes(); } catch { toast.error(t.msg.genericError); }
  };

  return (
    <Modal wide title={lead ? a.editLead : a.addLead} onClose={onClose} onSubmit={save} busy={busy} saveLabel={a.save} cancelLabel={a.cancel} closeLabel={a.close}
      footerExtra={lead && <button type="button" onClick={remove} disabled={busy} className={btnGhost + ' !text-rose-600'}><Trash2 size={15} />{confirmDel ? a.confirmDelete : a.delete}</button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={a.name} className="sm:col-span-2"><input value={f.full_name} onChange={set('full_name')} className={inputCls} /></Field>
        <Field label={a.phone}><input type="tel" dir="ltr" value={f.phone} onChange={set('phone')} placeholder="06 12 34 56 78" className={inputCls + ' text-start'} /></Field>
        <Field label={a.source}><select value={f.source} onChange={set('source')} className={inputCls}>{SOURCES.map((s) => <option key={s} value={s}>{a.sources[s]}</option>)}</select></Field>
        <Field label={a.language}><select value={f.language} onChange={set('language')} className={inputCls}><option value="">{a.anyLang}</option>{LANGS.map((l) => <option key={l} value={l}>{l}</option>)}</select></Field>
        <Field label={a.level}><select value={f.level} onChange={set('level')} className={inputCls}><option value="">{a.anyLevel}</option>{LEVELS.map((l) => <option key={l} value={l}>{l}</option>)}</select></Field>
        <Field label={a.status}><select value={f.status} onChange={set('status')} className={inputCls}>{STATUSES.map((s) => <option key={s} value={s}>{a.statuses[s]}</option>)}</select></Field>
        <Field label={a.campaign}><select value={f.campaign_id} onChange={set('campaign_id')} className={inputCls}><option value="">{a.noCampaign}</option>{camps.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
        {!['enrolled', 'lost'].includes(f.status) && <Field label={a.nextFollowUp}><input type="date" value={f.next_follow_up} onChange={set('next_follow_up')} className={inputCls} /></Field>}
        {f.status === 'lost' && <Field label={a.lostReason}><input value={f.lost_reason} onChange={set('lost_reason')} className={inputCls} maxLength={200} /></Field>}
        <Field label={a.notes} className="sm:col-span-2"><textarea rows={2} value={f.notes} onChange={set('notes')} className={inputCls} maxLength={1000} /></Field>
      </div>
      {dup && <div className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">{a.duplicate} <b>{dup.full_name}</b></div>}
      {wa && <a href={'https://wa.me/' + wa} target="_blank" rel="noopener noreferrer" className={btnGhost + ' !text-emerald-700'}><MessageCircle size={16} />{a.openWhatsapp}</a>}
      {err && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">{err}</div>}

      {lead && (
        <div className="border-t border-line pt-4">
          <h4 className="text-sm font-semibold">{a.activity}</h4>
          <div className="mt-2 flex gap-2">
            <select value={nk} onChange={(e) => setNk(e.target.value)} className={inputCls + ' !w-auto'} aria-label={a.activity}>{Object.keys(a.kinds).map((k) => <option key={k} value={k}>{a.kinds[k]}</option>)}</select>
            <input value={nt} onChange={(e) => setNt(e.target.value)} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); addNote(); } }} placeholder={a.notePh} maxLength={500} className={inputCls} />
            <button type="button" onClick={addNote} className={btnGhost}>{a.addNote}</button>
          </div>
          <ul className="mt-3 space-y-2">
            {notes === null ? <li className="text-xs text-slate-400"><Loader size={14} className="inline animate-spin" /></li>
              : !notes.length ? <li className="text-sm text-slate-500">{a.noActivity}</li>
              : notes.map((n) => (
                <li key={n.id} className="rounded-lg bg-slate-50 px-3 py-2 text-sm">
                  <div className="flex items-center gap-2 text-xs text-slate-500"><span className="font-semibold text-slate-700">{a.kinds[n.kind]}</span>{new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' }).format(new Date(n.created_at))}</div>
                  <div className="mt-0.5 whitespace-pre-wrap">{n.note}</div>
                </li>
              ))}
          </ul>
        </div>
      )}
    </Modal>
  );
}
