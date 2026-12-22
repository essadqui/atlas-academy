export default function LangSwitch({ lang, setLang }) {
  return (
    <div className="inline-flex rounded-lg border border-line bg-white p-0.5" role="group" aria-label="Language">
      {['fr', 'ar', 'en'].map((l) => (
        <button
          key={l}
          onClick={() => setLang(l)}
          aria-pressed={lang === l}
          className={'rounded-md px-2.5 py-1 text-xs font-semibold uppercase tracking-wide transition-all ' + (lang === l ? 'bg-brand text-white shadow-sm' : 'text-slate-500 hover:bg-slate-50 hover:text-ink')}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
