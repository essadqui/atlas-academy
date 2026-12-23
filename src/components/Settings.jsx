import { useEffect, useState } from 'react';
import { supabase } from '../lib/supabase';

export default function Settings() {
  const [userEmail, setUserEmail] = useState('');
  const [role, setRole] = useState('staff');
  const [status, setStatus] = useState('');

  useEffect(() => {
    async function load() {
      const { data: { user } } = await supabase.auth.getUser();
      if (user) {
        setUserEmail(user.email || '');
        const { data } = await supabase.from('staff').select('role').eq('user_id', user.id).maybeSingle();
        if (data?.role) setRole(data.role);
      }
    }
    load();
  }, []);

  async function handleSignOut() {
    await supabase.auth.signOut();
    setStatus('Signed out.');
  }

  return (
    <div className="p-6 max-w-3xl mx-auto space-y-6">
      <div>
        <h1 className="text-2xl font-bold text-ink">Settings</h1>
        <p className="text-sm text-slate-500">Staff session, academy defaults, and deployment checks.</p>
      </div>

      <div className="rounded-xl border border-line bg-white p-5 space-y-3 text-sm">
        <div className="flex justify-between">
          <span className="text-slate-500">Signed-in account</span>
          <span className="font-medium text-ink">{userEmail || '—'}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Staff role</span>
          <span className="font-medium text-ink">{role}</span>
        </div>
        <div className="flex justify-between">
          <span className="text-slate-500">Evening schedule</span>
          <span className="font-medium text-ink">18:30–20:00 & 20:00–21:30</span>
        </div>
        <div className="pt-3 border-t border-line flex items-center justify-between">
          <span className="text-xs text-slate-500">{status}</span>
          <button type="button" onClick={handleSignOut} className="rounded-lg border border-red-200 px-3 py-1.5 text-xs text-red-600 hover:bg-red-50">
            Sign out
          </button>
        </div>
      </div>
    </div>
  );
}
