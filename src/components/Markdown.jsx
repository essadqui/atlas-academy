import { Fragment } from 'react';

/** Small, safe Markdown renderer for assistant answers (headings, lists, tables, **bold**, `code`). No HTML is ever injected. */
const inline = (text) => text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((p, i) => {
  if (p.startsWith('**') && p.endsWith('**') && p.length > 4) return <strong key={i} className="font-semibold text-ink">{p.slice(2, -2)}</strong>;
  if (p.startsWith('`') && p.endsWith('`') && p.length > 2) return <code key={i} className="rounded bg-slate-100 px-1 py-0.5 text-[0.85em]">{p.slice(1, -1)}</code>;
  return <Fragment key={i}>{p}</Fragment>;
});

const cells = (line) => line.trim().replace(/^\|/, '').replace(/\|$/, '').split('|').map((c) => c.trim());
const isSep = (line) => /^\s*\|?\s*:?-{2,}:?\s*(\|\s*:?-{2,}:?\s*)*\|?\s*$/.test(line);

export default function Markdown({ text }) {
  const lines = String(text || '').replace(/\r/g, '').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i++; continue; }
    if (/^\s*\|/.test(line) && i + 1 < lines.length && isSep(lines[i + 1])) {
      const head = cells(line); i += 2; const body = [];
      while (i < lines.length && /^\s*\|/.test(lines[i])) { body.push(cells(lines[i])); i++; }
      out.push(
        <div key={out.length} className="my-3 overflow-x-auto rounded-lg border border-line">
          <table className="w-full min-w-max text-start text-[13px]">
            <thead className="bg-canvas text-xs font-semibold uppercase tracking-wide text-slate-500"><tr>{head.map((h, k) => <th key={k} className="px-3 py-2 text-start">{inline(h)}</th>)}</tr></thead>
            <tbody className="divide-y divide-line">{body.map((r, k) => <tr key={k}>{head.map((_, c) => <td key={c} className="px-3 py-2 align-top">{inline(r[c] || '')}</td>)}</tr>)}</tbody>
          </table>
        </div>
      );
      continue;
    }
    const h = line.match(/^(#{1,4})\s+(.*)$/);
    if (h) { out.push(<h4 key={out.length} className="mb-1 mt-4 text-sm font-semibold text-ink first:mt-0">{inline(h[2])}</h4>); i++; continue; }
    if (/^\s*[-*•]\s+/.test(line)) {
      const items = []; while (i < lines.length && /^\s*[-*•]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*[-*•]\s+/, '')); i++; }
      out.push(<ul key={out.length} className="my-2 list-disc space-y-1 ps-5">{items.map((t, k) => <li key={k}>{inline(t)}</li>)}</ul>); continue;
    }
    if (/^\s*\d+[.)]\s+/.test(line)) {
      const items = []; while (i < lines.length && /^\s*\d+[.)]\s+/.test(lines[i])) { items.push(lines[i].replace(/^\s*\d+[.)]\s+/, '')); i++; }
      out.push(<ol key={out.length} className="my-2 list-decimal space-y-1 ps-5">{items.map((t, k) => <li key={k}>{inline(t)}</li>)}</ol>); continue;
    }
    const para = [line]; i++;
    while (i < lines.length && lines[i].trim() && !/^\s*([-*•]\s|\d+[.)]\s|#{1,4}\s|\|)/.test(lines[i])) { para.push(lines[i]); i++; }
    out.push(<p key={out.length} className="my-2 first:mt-0 last:mb-0">{inline(para.join(' '))}</p>);
  }
  return <div className="text-[15px] leading-7 text-slate-800">{out}</div>;
}
