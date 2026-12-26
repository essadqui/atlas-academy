import { useCallback, useEffect, useRef, useState } from 'react';
import { Bot, Send, Loader, Plus, Trash2, MessageSquare, ShieldCheck, Database, AlertTriangle, RotateCcw, Sparkles, ArrowRight, History, X } from 'lucide-react';
import { Card } from './ui';
import Markdown from './Markdown';
import { assistantAsk, listConversations, getConversation, deleteConversation } from '../lib/db';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { useLang } from '../lib/lang';

const MAX = 1500;

export default function Assistant({ go }) {
  const { t } = useLang();
  const a = t.ai;
  const toast = useToast();
  const { isTeacher } = useAuth();
  const [convs, setConvs] = useState([]);
  const [cid, setCid] = useState(null);
  const [msgs, setMsgs] = useState([]);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);       // { text, retry }
  const [showHist, setShowHist] = useState(false);
  const bottom = useRef(null);
  const input = useRef(null);

  const loadList = useCallback(() => listConversations().then(setConvs).catch(() => setConvs([])), []);
  useEffect(() => { loadList(); }, [loadList]);
  useEffect(() => { bottom.current?.scrollIntoView?.({ behavior: 'smooth', block: 'end' }); }, [msgs, busy, error]);

  const explain = (e) => {
    const m = String(e?.message || '');
    if (e?.reason === 'gemini_key_invalid') return a.errKey;
    if (e?.reason === 'gemini_quota') return a.errQuota;
    if (e?.reason === 'gemini_unavailable' || e?.reason === 'gemini_timeout' || m.includes('assistant_timeout')) return a.errBusy;
    if (m.includes('daily_limit')) return a.errLimit;
    if (m.includes('gemini_not_configured')) return a.errNoGemini;
    if (m.includes('migration_missing')) return a.errMigration;
    if (m.includes('server_not_configured')) return a.errNoServer;
    if (e?.status === 404 && m === 'api_error') return a.errNoApi;
    if (e?.status === 401 || e?.status === 403) return a.errSession;
    if (m.includes('database_error') || /relation|schema cache|PGRST205|42P01/.test(m + (e?.code || ''))) return a.errMigration;
    return a.errGeneric;
  };

  const open = async (id) => {
    setShowHist(false); setError(null); setCid(id); setMsgs([]);
    try { setMsgs(await getConversation(id)); } catch { setError({ text: explain(null) }); }
  };
  const fresh = () => { setCid(null); setMsgs([]); setError(null); setShowHist(false); setTimeout(() => input.current?.focus(), 0); };
  const remove = async (id) => {
    try { await deleteConversation(id); toast.success(a.deleted); if (id === cid) fresh(); loadList(); } catch { toast.error(t.msg.genericError); }
  };

  const send = async (raw) => {
    const message = String(raw ?? text).trim();
    if (!message || busy) return;
    setError(null); setBusy(true); setText('');
    setMsgs((m) => [...m, { id: 'tmp' + Date.now(), role: 'user', content: message, sources: [] }]);
    try {
      const r = await assistantAsk(message, cid);
      setCid(r.conversationId);
      setMsgs((m) => [...m, { id: 'a' + Date.now(), role: 'assistant', content: r.reply, sources: r.sources || [] }]);
      loadList();
    } catch (e) {
      if (e?.conversationId) setCid(e.conversationId);
      setError({ text: explain(e), detail: e?.detail, retry: () => { setMsgs((m) => m.slice(0, -1)); send(message); } });
    } finally { setBusy(false); }
  };
  const onKey = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); send(); } };

  const suggestions = isTeacher ? a.sugTeacher : a.sugStaff;
  const fmt = new Intl.DateTimeFormat(t.locale, { day: 'numeric', month: 'short' });

  const History_ = (
    <div className="flex h-full flex-col">
      <div className="flex items-center justify-between border-b border-line px-4 py-3">
        <span className="text-sm font-semibold">{a.history}</span>
        <button onClick={fresh} className="inline-flex items-center gap-1 rounded-lg bg-brand px-2.5 py-1.5 text-xs font-semibold text-white transition-colors hover:bg-indigo-600"><Plus size={13} />{a.newChat}</button>
      </div>
      {convs.length === 0 ? <p className="px-4 py-6 text-sm text-slate-500">{a.noHistory}</p> : (
        <ul className="min-h-0 flex-1 divide-y divide-line overflow-y-auto">
          {convs.map((c) => (
            <li key={c.id} className={'group flex items-center gap-1 ' + (c.id === cid ? 'bg-indigo-50/60' : 'hover:bg-slate-50')}>
              <button onClick={() => open(c.id)} className="flex min-w-0 flex-1 items-start gap-2 px-4 py-3 text-start">
                <MessageSquare size={15} className="mt-0.5 shrink-0 text-slate-400" />
                <span className="min-w-0"><span className="block truncate text-sm font-medium">{c.title || a.untitled}</span><span className="text-xs text-slate-500">{fmt.format(new Date(c.updated_at))}</span></span>
              </button>
              <button onClick={() => remove(c.id)} className="me-2 rounded-md p-1.5 text-slate-400 transition-colors hover:bg-rose-50 hover:text-rose-600" aria-label={a.delete} title={a.delete}><Trash2 size={14} /></button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="mt-1 flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-white shadow-sm shadow-brand/30"><Bot size={22} /></span>
          <div><h1 className="text-2xl font-semibold tracking-tight">{a.title}</h1><p className="mt-1 max-w-2xl text-sm text-slate-500">{a.sub}</p></div>
        </div>
        <button onClick={() => setShowHist(true)} className="inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3 py-2 text-sm font-medium transition-colors hover:bg-slate-50 lg:hidden"><History size={15} />{a.history}</button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[18rem_1fr]">
        <Card className="hidden h-[calc(100vh-15rem)] min-h-[28rem] overflow-hidden lg:block">{History_}</Card>
        {showHist && (
          <div className="fixed inset-0 z-50 flex lg:hidden" onClick={() => setShowHist(false)}>
            <div className="absolute inset-0 bg-ink/40 backdrop-blur-sm"></div>
            <div className="pop relative ms-0 h-full w-80 max-w-[85vw] bg-white shadow-2xl" onClick={(e) => e.stopPropagation()}>
              <button onClick={() => setShowHist(false)} className="absolute end-2 top-2 rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label={t.close}><X size={16} /></button>
              {History_}
            </div>
          </div>
        )}

        <Card className="flex h-[calc(100vh-15rem)] min-h-[28rem] flex-col overflow-hidden">
          <div className="flex items-center gap-2 border-b border-line bg-canvas px-4 py-2.5 text-xs text-slate-600">
            <ShieldCheck size={14} className="shrink-0 text-emerald-600" /><span className="font-semibold text-emerald-700">{a.level}</span><span className="hidden truncate sm:inline">· {a.levelHelp}</span>
          </div>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-4 py-5 sm:px-6" aria-live="polite">
            {msgs.length === 0 && !busy && (
              <div className="mx-auto max-w-xl py-4 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-brand"><Sparkles size={22} /></span>
                <p className="mt-3 text-base font-semibold">{a.welcome}</p>
                <p className="mt-1 text-sm text-slate-500">{a.welcomeHelp}</p>
                <div className="mt-5 flex flex-wrap justify-center gap-2">
                  {suggestions.map((s) => <button key={s} onClick={() => send(s)} className="rounded-full border border-line bg-white px-3.5 py-2 text-start text-[13px] font-medium text-slate-700 transition-colors hover:border-brand/40 hover:bg-indigo-50/50 hover:text-brand">{s}</button>)}
                </div>
                <button onClick={() => go('/exercises')} className="mt-5 inline-flex items-center gap-2 rounded-lg border border-line bg-white px-3.5 py-2 text-sm font-medium transition-colors hover:bg-slate-50">{a.openExercises}<ArrowRight size={14} className="rtl:rotate-180" /></button>
              </div>
            )}
            {msgs.map((m) => (
              m.role === 'user' ? (
                <div key={m.id} className="flex justify-end"><div className="max-w-[85%] whitespace-pre-wrap rounded-2xl rounded-ee-md bg-brand px-4 py-2.5 text-[15px] leading-6 text-white">{m.content}</div></div>
              ) : (
                <div key={m.id} className="flex items-start gap-3">
                  <span className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-indigo-50 text-brand"><Bot size={17} /></span>
                  <div className="min-w-0 max-w-[92%] flex-1">
                    <div className="rounded-2xl rounded-ss-md border border-line bg-white px-4 py-3"><Markdown text={m.content} /></div>
                    {m.sources?.length > 0 && (
                      <div className="mt-2 flex flex-wrap items-center gap-1.5 text-[11px] text-slate-500">
                        <Database size={12} /><span className="font-medium">{a.sources}:</span>
                        {[...new Map(m.sources.map((s) => [s.label, s])).values()].map((s) => <span key={s.label} className="rounded-full bg-slate-100 px-2 py-0.5 font-medium text-slate-600">{s.label}</span>)}
                        <span>· {m.sources.reduce((n, s) => n + (s.rows || 0), 0)} {a.rows}</span>
                      </div>
                    )}
                  </div>
                </div>
              )
            ))}
            {busy && <div className="flex items-center gap-3 text-sm text-slate-500"><span className="flex h-8 w-8 items-center justify-center rounded-lg bg-indigo-50 text-brand"><Loader size={16} className="animate-spin" /></span>{a.thinking}</div>}
            {error && (
              <div role="alert" className="flex items-start gap-3 rounded-xl border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800">
                <AlertTriangle size={18} className="mt-0.5 shrink-0" />
                <div className="min-w-0 flex-1"><p>{error.text}</p>{error.detail && <p className="mt-1 break-words text-xs text-rose-600/80" dir="ltr">[{error.detail}]</p>}</div>
                {error.retry && <button onClick={error.retry} className="inline-flex shrink-0 items-center gap-1 font-semibold text-rose-700 hover:underline"><RotateCcw size={14} />{a.retry}</button>}
              </div>
            )}
            <div ref={bottom}></div>
          </div>
          <div className="border-t border-line bg-white p-3 sm:p-4">
            <div className="flex items-end gap-2">
              <textarea ref={input} value={text} onChange={(e) => setText(e.target.value.slice(0, MAX))} onKeyDown={onKey} rows={1} placeholder={a.placeholder} aria-label={a.placeholder}
                className="max-h-40 min-h-[2.75rem] flex-1 resize-none rounded-xl border border-line bg-canvas px-3.5 py-2.5 text-[15px] outline-none transition-all placeholder:text-slate-400 focus:border-brand focus:bg-white focus:ring-4 focus:ring-brand/10"></textarea>
              <button onClick={() => send()} disabled={busy || !text.trim()} className="inline-flex h-11 shrink-0 items-center gap-2 rounded-xl bg-brand px-4 text-sm font-semibold text-white shadow-sm shadow-brand/30 transition-colors hover:bg-indigo-600 disabled:opacity-50" aria-label={a.send}>
                {busy ? <Loader size={16} className="animate-spin" /> : <Send size={16} className="rtl:-scale-x-100" />}<span className="hidden sm:inline">{a.send}</span>
              </button>
            </div>
            <p className="mt-2 text-[11px] text-slate-400">{a.disclaimer}</p>
          </div>
        </Card>
      </div>
    </>
  );
}
