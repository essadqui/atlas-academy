import { useCallback, useState } from 'react';
import { Sparkles, Loader, Copy, Trash2, FileText } from 'lucide-react';
import { Card } from '../ui';
import Markdown from '../Markdown';
import { Field, Empty, inputCls, btnPrimary, btnGhost } from '../formKit';
import { useLive } from '../../lib/useLive';
import { listPlans, deletePlan, generatePlan } from '../../lib/db';
import { useToast } from '../../lib/toast';
import { useLang } from '../../lib/lang';

const nextMonth = () => { const d = new Date(); d.setUTCDate(1); d.setUTCMonth(d.getUTCMonth() + 1); return d.toISOString().slice(0, 7); };

export default function PlanTab() {
  const { t, lang } = useLang();
  const a = t.mk;
  const toast = useToast();
  const load = useCallback(() => listPlans().catch(() => []), []);
  const { data: plans, reload } = useLive(load, ['marketing_plans']);
  const [f, setF] = useState({ month: nextMonth(), language: lang, goal: '', budget: '' });
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [openId, setOpenId] = useState(null);
  const [confirmDel, setConfirmDel] = useState(null);
  const set = (k) => (e) => setF((x) => ({ ...x, [k]: e.target.value }));
  const shown = (plans || []).find((p) => p.id === openId) || (plans || [])[0] || null;

  const why = (e) => {
    const m = String(e?.message || '');
    if (m.includes('gemini_not_configured')) return a.eGemini;
    if (e?.reason === 'gemini_key_invalid') return a.eKey;
    if (e?.reason === 'gemini_quota') return a.eQuota;
    if (e?.reason === 'gemini_unavailable') return a.eBusy;
    if (e?.reason === 'gemini_timeout') return a.eTime;
    if (m.includes('daily_limit')) return a.eLimit;
    if (m.includes('migration_missing')) return a.eMigration;
    return a.eGeneric;
  };
  const run = async () => {
    setBusy(true); setErr('');
    try {
      const out = await generatePlan({ month: f.month, language: f.language, goal: f.goal.trim() || undefined, budget: f.budget === '' ? undefined : Number(f.budget) });
      await reload(); setOpenId(out.id);
    } catch (e) { setErr(why(e)); } finally { setBusy(false); }
  };
  const copy = async (p) => { try { await navigator.clipboard.writeText(p.content); toast.success(a.copied); } catch { toast.error(t.msg.genericError); } };
  const remove = async (p) => {
    if (confirmDel !== p.id) { setConfirmDel(p.id); return; }
    try { await deletePlan(p.id); toast.success(a.planDeleted); setOpenId(null); setConfirmDel(null); reload(); } catch { toast.error(t.msg.genericError); }
  };
  const monthLabel = (ym) => new Intl.DateTimeFormat(t.locale, { month: 'long', year: 'numeric' }).format(new Date(ym.slice(0, 7) + '-15T12:00:00'));

  return (
    <div className="grid gap-5 lg:grid-cols-[22rem_1fr]">
      <div className="space-y-5">
        <Card className="p-5">
          <h2 className="flex items-center gap-2 text-base font-semibold"><Sparkles size={18} className="text-brand" />{a.planTitle}</h2>
          <p className="mt-1 text-sm text-slate-500">{a.planSub}</p>
          <div className="mt-4 space-y-3">
            <div className="grid grid-cols-2 gap-3">
              <Field label={a.month}><input type="month" value={f.month} onChange={set('month')} className={inputCls} /></Field>
              <Field label={a.planLang}><select value={f.language} onChange={set('language')} className={inputCls}><option value="en">English</option><option value="fr">Français</option><option value="ar">العربية</option></select></Field>
            </div>
            <Field label={a.planGoal}><textarea rows={2} value={f.goal} onChange={set('goal')} placeholder={a.planGoalPh} maxLength={300} className={inputCls} /></Field>
            <Field label={a.planBudget}><input type="number" min="0" step="100" value={f.budget} onChange={set('budget')} className={inputCls} /></Field>
            <button onClick={run} disabled={busy || !f.month} className={btnPrimary + ' w-full'}>{busy ? <Loader size={16} className="animate-spin" /> : <Sparkles size={16} />}{busy ? a.generating : a.generate}</button>
            {err && <div role="alert" className="rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm font-medium text-rose-800">{err}</div>}
          </div>
        </Card>
        {!!plans?.length && (
          <Card className="p-3">
            <h3 className="px-2 py-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{a.savedPlans}</h3>
            <ul className="mt-1 space-y-1">
              {plans.map((p) => (
                <li key={p.id}><button onClick={() => setOpenId(p.id)} className={'flex w-full items-start gap-2 rounded-lg px-2 py-2 text-start text-sm transition-colors ' + (shown?.id === p.id ? 'bg-indigo-50 text-brand' : 'hover:bg-slate-50')}>
                  <FileText size={15} className="mt-0.5 shrink-0" /><span className="min-w-0"><span className="block truncate font-medium">{p.title}</span><span className="block text-xs text-slate-500">{a.planFor} {p.period_month ? monthLabel(p.period_month) : ''}</span></span></button></li>
              ))}
            </ul>
          </Card>
        )}
      </div>
      <Card className="min-h-[16rem] p-5 sm:p-6">
        {!shown ? <Empty icon={Sparkles} title={a.noPlans} help={a.planSub} /> : (
          <>
            <div className="flex flex-wrap items-center gap-2 border-b border-line pb-3">
              <h2 className="mr-auto text-lg font-semibold">{shown.title}</h2>
              <button onClick={() => copy(shown)} className={btnGhost}><Copy size={15} />{a.copy}</button>
              <button onClick={() => remove(shown)} className={btnGhost + ' !text-rose-600'}><Trash2 size={15} />{confirmDel === shown.id ? a.confirmDelete : a.delete}</button>
            </div>
            <div className="mt-4 text-sm" dir={shown.language === 'ar' ? 'rtl' : 'ltr'}><Markdown text={shown.content} /></div>
          </>
        )}
      </Card>
    </div>
  );
}
