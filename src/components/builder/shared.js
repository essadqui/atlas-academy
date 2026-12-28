import { isDenied, isMissing } from '../formKit';

export const LEVELS = ['A1', 'A2', 'B1', 'B2', 'C1', 'C2'];
export const LANG_CODES = ['en', 'fr', 'de', 'es'];
export const fill = (s, o) => Object.keys(o).reduce((x, k) => x.split('{' + k + '}').join(String(o[k])), s);

/** turns a database/storage error into a sentence the person understands */
export function builderError(e, a) {
  const m = String(e?.message || '') + ' ' + String(e?.code || '');
  if (/in_use/.test(m) || e?.code === '23503') return a.errInUse;
  if (e?.code === '23505' || /duplicate key/.test(m)) return a.errDuplicate;
  if (/has_questions/.test(m)) return a.errHasQuestions;
  if (isMissing(e)) return a.errMigration;
  if (isDenied(e)) return a.errDenied;
  return null;
}
