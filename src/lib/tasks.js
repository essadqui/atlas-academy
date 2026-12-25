/** Splits an exercise body into its numbered tasks so each one can get its own answer box. */
export function splitTasks(body) {
  const blocks = String(body || '').split(/\n\s*\n/).map((b) => b.trim()).filter(Boolean);
  const intro = [];
  const tasks = [];
  for (const b of blocks) {
    if (/^\d{1,2}\s*[.)\-:]/.test(b)) tasks.push(b);
    else if (tasks.length) tasks[tasks.length - 1] += '\n\n' + b;
    else intro.push(b);
  }
  return tasks.length >= 2 ? { intro: intro.join('\n\n'), tasks } : null;
}

/** PostgREST returns a one-to-one embed as an object, older shapes as an array */
export const oneSub = (v) => (Array.isArray(v) ? v[0] : v) || null;
