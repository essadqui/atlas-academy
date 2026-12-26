export const ROOMS = [1, 2, 3, 4, 5, 6];
export const DAY_START = 8 * 60;
export const DAY_END = 20 * 60;
export const ROW = 72; // px per hour in the grid

export const TRACKS = [
  { key: 'German',  code: 'de', block: 'bg-amber-50 border-amber-200 text-amber-950 hover:bg-amber-100',   bar: 'bg-amber-500' },
  { key: 'French',  code: 'fr', block: 'bg-sky-50 border-sky-200 text-sky-950 hover:bg-sky-100',           bar: 'bg-sky-500' },
  { key: 'English', code: 'en', block: 'bg-indigo-50 border-indigo-200 text-indigo-950 hover:bg-indigo-100', bar: 'bg-indigo-500' },
  { key: 'Spanish', code: 'es', block: 'bg-rose-50 border-rose-200 text-rose-950 hover:bg-rose-100',       bar: 'bg-rose-500' },
  { key: 'Web Dev', code: null, block: 'bg-emerald-50 border-emerald-200 text-emerald-950 hover:bg-emerald-100', bar: 'bg-emerald-500' }
];

export const TEACHERS = [
  { id: 'Karim Benali', name: 'Karim Benali', track: 'German' },
  { id: 'Nadia Fassi', name: 'Nadia Fassi', track: 'French' },
  { id: 'Imane Tazi', name: 'Imane Tazi', track: 'French' },
  { id: 'Sarah Mitchell', name: 'Sarah Mitchell', track: 'English' },
  { id: 'Carlos Ruiz', name: 'Carlos Ruiz', track: 'Spanish' },
  { id: 'Youssef Amrani', name: 'Youssef Amrani', track: 'Web Dev' }
];

export const trackOf = (key) => TRACKS.find((x) => x.key === key) || TRACKS[0];
export const teacherOf = (id) => TEACHERS.find((x) => x.id === id) || { id, name: id, track: null };
export const trackLabel = (t, key) => { const tr = trackOf(key); return tr.code ? t.pt.langs[tr.code] : tr.key; };

export const fmtTime = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
export const dayName = (locale, i, weekday = 'long') => new Intl.DateTimeFormat(locale, { weekday }).format(new Date(2026, 11, 21 + i));

/* ---------- conflict detection ---------- */
export const overlaps = (a, b) => a.day === b.day && a.start < b.start + b.dur && b.start < a.start + a.dur;

export function findConflicts(draft, sessions) {
  const clash = sessions.filter((s) => overlaps(s, draft));
  return { roomC: draft.room == null ? [] : clash.filter((s) => s.room === draft.room), teacherC: clash.filter((s) => s.teacher === draft.teacher) };
}

/* nearest other room (cycling upward) that is free at the same time */
export function freeRoom(draft, sessions) {
  for (let k = 1; k < ROOMS.length; k++) {
    const r = ((draft.room - 1 + k) % ROOMS.length) + 1;
    if (!sessions.some((s) => overlaps(s, draft) && s.room === r)) return r;
  }
  return null;
}

/* next 30-minute slot (this day, then the following days) where room AND teacher are free */
export function nextSlot(draft, sessions) {
  for (let d = 0; d < 6; d++) {
    const day = (draft.day + d) % 6;
    for (let st = d === 0 ? draft.start + 30 : DAY_START; st + draft.dur <= DAY_END; st += 30) {
      const c = { ...draft, day, start: st };
      const { roomC, teacherC } = findConflicts(c, sessions);
      if (!roomC.length && !teacherC.length) return { day, start: st };
    }
  }
  return null;
}

/* place overlapping sessions of one day side by side */
export function layoutDay(list) {
  const sorted = [...list].sort((a, b) => a.start - b.start || b.dur - a.dur);
  const out = [];
  let cluster = [];
  let clusterEnd = 0;
  const flush = () => {
    if (!cluster.length) return;
    const lanes = [];
    cluster.forEach((x) => {
      let l = lanes.findIndex((end) => end <= x.start);
      if (l === -1) { l = lanes.length; lanes.push(0); }
      lanes[l] = x.start + x.dur;
      x.lane = l;
    });
    cluster.forEach((x) => out.push({ ...x, lanes: lanes.length }));
    cluster = [];
  };
  sorted.forEach((x) => {
    if (cluster.length && x.start >= clusterEnd) { flush(); clusterEnd = 0; }
    cluster.push({ ...x });
    clusterEnd = Math.max(clusterEnd, x.start + x.dur);
  });
  flush();
  return out;
}
