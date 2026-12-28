import { useRef, useState } from 'react';
import { Plus, BookOpen, Headphones, Pencil, Trash2, AlertTriangle, Loader, Upload } from 'lucide-react';
import { Card } from '../ui';
import { Modal, Field, Empty, inputCls, btnPrimary, btnGhost } from '../formKit';
import { QuestionModal } from './QuestionsTab';
import { LEVELS, builderError } from './shared';
import { saveBankPassage, deleteBankPassage, uploadPlacementAudio, removePlacementAudio, placementAudioUrl } from '../../lib/db';
import { useLang } from '../../lib/lang';
import { useToast } from '../../lib/toast';

const MAX_AUDIO = 5 * 1024 * 1024;

export default function PassagesTab({ code, data, reload }) {
  const { t } = useLang();
  const a = t.tb;
  const [edit, setEdit] = useState(null);
  const [addQ, setAddQ] = useState(null);
  const nq = (p) => data.questions.filter((x) => x.passage_id === p.id).length;
  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="max-w-2xl text-sm text-slate-500">{a.noPassagesHelp}</p>
        <div className="flex gap-2">
          <button onClick={() => setEdit({ kind: 'reading' })} className={btnPrimary}><Plus size={16} />{a.addReading}</button>
          <button onClick={() => setEdit({ kind: 'listening' })} className={btnPrimary}><Plus size={16} />{a.addListening}</button>
        </div>
      </div>
      {!data.passages.length ? <Card><Empty icon={BookOpen} title={a.noPassages} help={a.noPassagesHelp} /></Card> : (
        <div className="grid gap-4 md:grid-cols-2">
          {data.passages.map((p) => (
            <Card key={p.id} className={'flex flex-col gap-3 p-4 ' + (p.active ? '' : 'opacity-60')}>
              <div className="flex items-start justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2 text-xs font-semibold">
                  <span className="inline-flex items-center gap-1 rounded-full bg-sky-50 px-2.5 py-1 text-sky-700">{p.kind === 'reading' ? <BookOpen size={12} /> : <Headphones size={12} />}{p.kind === 'reading' ? a.pReading : a.pListening}</span>
                  <span className="rounded-full bg-indigo-50 px-2.5 py-1 text-brand">{LEVELS[p.level]}</span>
                  {!p.active && <span className="rounded-full bg-slate-100 px-2.5 py-1 text-slate-500">{a.inactive}</span>}
                </div>
                <button onClick={() => setEdit(p)} className="rounded-md p-1.5 text-slate-500 hover:bg-slate-100" aria-label={a.pTitle + ' ' + (p.title || '')}><Pencil size={15} /></button>
              </div>
              {p.title && <div className="text-sm font-semibold" dir="auto">{p.title}</div>}
              {p.kind === 'reading' ? <p className="line-clamp-4 text-sm text-slate-600" dir="auto">{p.body}</p>
                : <audio controls preload="none" src={placementAudioUrl(p.audio_path)} className="w-full" />}
              <div className="mt-auto flex items-center justify-between text-xs text-slate-500">
                <span>{nq(p) ? nq(p) + ' ' + a.questionsN : a.noQ}</span>
                <button onClick={() => setAddQ({ kind: p.kind === 'reading' ? 'r' : 'l', passage_id: p.id, level: p.level })} className="font-medium text-brand hover:underline">+ {a.addQ}</button>
              </div>
            </Card>
          ))}
        </div>
      )}
      {edit && <PassageModal code={code} p={edit} count={edit.id ? nq(edit) : 0} onClose={() => setEdit(null)} onDone={() => { setEdit(null); reload(); }} />}
      {addQ && <QuestionModal code={code} q={addQ} passages={data.passages} onClose={() => setAddQ(null)} onDone={() => { setAddQ(null); reload(); }} />}
    </>
  );
}

function PassageModal({ code, p, count, onClose, onDone }) {
  const { t } = useLang();
  const a = t.tb;
  const toast = useToast();
  const isNew = !p.id;
  const listening = p.kind === 'listening';
  const [f, setF] = useState({ level: p.level ?? 0, title: p.title || '', body: p.body || '', active: p.active ?? true });
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState('');
  const [confirm, setConfirm] = useState(false);
  const input = useRef(null);
  const set = (k, v) => setF((x) => ({ ...x, [k]: v }));

  const pick = (e) => {
    const x = e.target.files && e.target.files[0]; if (!x) return;
    if (x.type && !x.type.startsWith('audio/') && x.type !== 'video/mp4') { setErr(a.audioErrType); e.target.value = ''; return; }
    if (x.size > MAX_AUDIO) { setErr(a.audioErrSize); e.target.value = ''; return; }
    setErr(''); setFile(x);
  };

  const submit = async () => {
    if (!listening && (f.body.trim().length < 10 || f.body.trim().length > 3000)) return setErr(a.errText);
    if (listening && !file && !p.audio_path) return setErr(a.errAudio);
    setErr(''); setBusy(true);
    let uploaded = null;
    try {
      if (listening && file) { try { uploaded = await uploadPlacementAudio(file); } catch { setErr(a.audioErr); setBusy(false); return; } }
      await saveBankPassage({ id: p.id, language: code, kind: p.kind, level: Number(f.level), title: f.title.trim(), body: f.body.trim(), audio_path: uploaded || p.audio_path, active: f.active });
      if (uploaded && p.audio_path) await removePlacementAudio(p.audio_path);   // the old clip is no longer used
      toast.success(a.saved); onDone();
    } catch (e) {
      if (uploaded) await removePlacementAudio(uploaded);
      setErr(builderError(e, a) || t.msg.genericError);
    } finally { setBusy(false); }
  };
  const remove = async () => {
    if (!confirm) { setConfirm(true); return; }
    setBusy(true);
    try { await deleteBankPassage(p); toast.success(a.deleted); onDone(); } catch (e) { setErr(/in_use/.test(String(e?.message)) ? a.errPassInUse : builderError(e, a) || t.msg.genericError); setConfirm(false); } finally { setBusy(false); }
  };

  return (
    <Modal wide title={(listening ? a.pListening : a.pReading)} onClose={onClose} onSubmit={submit} busy={busy} saveLabel={a.save} cancelLabel={a.cancel} closeLabel={t.mk.tr.close}
      footerExtra={!isNew && <button type="button" onClick={remove} disabled={busy} className={btnGhost + ' !text-rose-600'}><Trash2 size={15} />{confirm ? a.confirmDelete : a.delete}</button>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={a.pTitle}><input value={f.title} maxLength={120} onChange={(e) => set('title', e.target.value)} dir="auto" className={inputCls} /></Field>
        <Field label={a.level}><select value={f.level} onChange={(e) => set('level', e.target.value)} className={inputCls}>{LEVELS.map((l, i) => <option key={l} value={i}>{l}</option>)}</select></Field>
      </div>
      {listening ? (
        <div>
          <div className="mb-1 text-xs font-medium text-slate-500">{a.audio}</div>
          {p.audio_path && !file && <div className="mb-2"><div className="mb-1 text-xs text-slate-500">{a.audioCurrent}</div><audio controls preload="none" src={placementAudioUrl(p.audio_path)} className="w-full" /></div>}
          <input ref={input} type="file" accept="audio/*,.mp3,.m4a,.wav,.ogg" onChange={pick} className="sr-only" aria-label={a.audio} />
          <button type="button" onClick={() => input.current && input.current.click()} className={btnGhost}>{busy && file ? <Loader size={15} className="animate-spin" /> : <Upload size={15} />}{busy && file ? a.audioUploading : p.audio_path || file ? a.audioReplace : a.audioChoose}</button>
          {file && <span className="ms-2 text-sm text-slate-600" dir="ltr">{file.name}</span>}
          <p className="mt-1 text-xs text-slate-400">{a.audioHelp}</p>
        </div>
      ) : (
        <Field label={a.pText}><textarea value={f.body} onChange={(e) => set('body', e.target.value)} rows={7} maxLength={3000} placeholder={a.pTextPh} dir="auto" className={inputCls} /></Field>
      )}
      {!isNew && count > 0 && <p className="text-xs text-slate-500">{count} {a.questionsN}</p>}
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={f.active} onChange={(e) => set('active', e.target.checked)} className="h-4 w-4 accent-indigo-600" />{a.active}</label>
      {err && <div role="alert" className="flex items-start gap-2 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2.5 text-sm text-rose-800"><AlertTriangle size={16} className="mt-0.5 shrink-0" />{err}</div>}
    </Modal>
  );
}
