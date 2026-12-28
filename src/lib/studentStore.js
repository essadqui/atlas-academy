const KEY = 'maamoura_student_session';
/** the student's signed session token (browser storage can be blocked, so every access is guarded) */
export const studentStore = {
  get: () => { try { return window.localStorage.getItem(KEY) || ''; } catch { return ''; } },
  set: (v) => { try { v ? window.localStorage.setItem(KEY, v) : window.localStorage.removeItem(KEY); } catch { /* private mode */ } }
};
