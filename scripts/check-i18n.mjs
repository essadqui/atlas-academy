// Fails the build if FR / AR miss (or add) any key that EN has, or contain empty strings.
import { T } from '../src/i18n.js';

const base = 'en';
const problems = [];

function walk(ref, other, path, lang) {
  if (Array.isArray(ref)) {
    if (!Array.isArray(other)) return problems.push(`${lang}: ${path} should be an array`);
    if (ref.length !== other.length) problems.push(`${lang}: ${path} has ${other.length} items, expected ${ref.length}`);
    ref.forEach((r, i) => typeof r === 'object' && walk(r, other[i], `${path}[${i}]`, lang));
    other.forEach((o, i) => { if (typeof o === 'string' && !o.trim()) problems.push(`${lang}: ${path}[${i}] is empty`); });
  } else if (ref && typeof ref === 'object') {
    if (!other || typeof other !== 'object') return problems.push(`${lang}: ${path} is missing`);
    for (const k of Object.keys(ref)) {
      if (!(k in other)) problems.push(`${lang}: missing key ${path}.${k}`);
      else walk(ref[k], other[k], `${path}.${k}`, lang);
    }
    for (const k of Object.keys(other)) if (!(k in ref)) problems.push(`${lang}: extra key ${path}.${k}`);
  } else if (typeof other === 'string' && !other.trim()) {
    problems.push(`${lang}: ${path} is empty`);
  }
}

for (const lang of Object.keys(T)) if (lang !== base) walk(T[base], T[lang], lang, lang);

if (problems.length) {
  console.error('\n✖ i18n check failed:\n' + problems.map((p) => '  - ' + p).join('\n') + '\n');
  process.exit(1);
}
const count = (o) => Object.values(o).reduce((n, v) => n + (v && typeof v === 'object' && !Array.isArray(v) ? count(v) : 1), 0);
console.log(`✔ i18n OK – ${Object.keys(T).join(' / ').toUpperCase()} share ${count(T[base])} identical keys`);
