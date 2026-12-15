import { useState } from 'react';
import { KeyRound, X, Eye, EyeOff, Copy, Check, Wand2 } from 'lucide-react';
import { api } from '@/shared/api/client';
import { useAuth } from '@/app/providers/auth-provider';

// Admin sets a new password for a user. Old passwords are stored as one-way hashes
// and cannot be shown, so the admin sets a new one and shares it.

type Target = { id: string; name: string; email: string; role: any };

const roleName = (r: any) => (typeof r === 'object' ? r?.name : r) as string;

function generatePassword(len = 10) {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnpqrstuvwxyz23456789';
  const bytes = new Uint32Array(len);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => chars[b % chars.length]).join('') + '@' + (bytes[0] % 90 + 10);
}

export function SetPasswordButton({ user: target }: { user: Target }) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  const role = user?.role ?? '';
  if (!['ADMIN', 'CEO'].includes(role)) return null;
  if (role === 'CEO' && ['ADMIN', 'CEO'].includes(roleName(target.role))) return null;
  return (
    <>
      <button
        onClick={() => setOpen(true)}
        className="text-[12px] text-ink font-medium hover:underline flex items-center gap-1"
        title="Set a new password"
      >
        <KeyRound size={12} /> Password
      </button>
      {open && <SetPasswordModal target={target} onClose={() => setOpen(false)} />}
    </>
  );
}

function SetPasswordModal({ target, onClose }: { target: Target; onClose: () => void }) {
  const [password, setPassword] = useState('');
  const [show, setShow] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);

  const save = async () => {
    if (password.length < 8) { setError('Password must be at least 8 characters'); return; }
    setSaving(true); setError('');
    try {
      await api.patch(`/users/${target.id}/password`, { password });
      setDone(true);
    } catch (e: any) {
      setError(e?.response?.data?.message || e?.response?.data?.error?.message || 'Could not set the password');
    } finally {
      setSaving(false);
    }
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(`Login: ${target.email}\nPassword: ${password}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch { /* clipboard blocked */ }
  };

  return (
    <div className="fixed inset-0 bg-black/40 z-[60] flex items-center justify-center p-4" onClick={onClose}>
      <div className="bg-white rounded-2xl shadow-2xl max-w-[440px] w-full p-6 text-left" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between mb-1">
          <h2 className="text-[16px] font-semibold text-ink">
            {done ? 'Password updated' : `Set password for ${target.name}`}
          </h2>
          <button onClick={onClose} className="text-gray-400 hover:text-gray-600"><X className="w-5 h-5" /></button>
        </div>

        {!done ? (
          <>
            <p className="text-[12.5px] text-ink-muted mb-4">
              Current passwords are stored encrypted and can't be viewed by anyone. Set a new one here and share it with {target.name.split(' ')[0]}.
            </p>
            <label className="block text-[13px] text-gray-600 mb-1">New password</label>
            <div className="flex gap-2">
              <div className="relative flex-1">
                <input
                  type={show ? 'text' : 'password'}
                  value={password}
                  onChange={(e) => { setPassword(e.target.value); setError(''); }}
                  autoFocus
                  autoComplete="new-password"
                  placeholder="At least 8 characters"
                  className="w-full h-10 pl-3 pr-9 border border-gray-300 rounded-md text-[14px] focus:outline-none focus:border-brand"
                />
                <button type="button" onClick={() => setShow((v) => !v)} className="absolute right-2.5 top-1/2 -translate-y-1/2 text-gray-400 hover:text-gray-600" title={show ? 'Hide' : 'Show'}>
                  {show ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              </div>
              <button
                type="button"
                onClick={() => { setPassword(generatePassword()); setShow(true); setError(''); }}
                className="inline-flex items-center gap-1.5 px-3 h-10 border border-gray-300 rounded-md text-[13px] hover:bg-gray-50"
              >
                <Wand2 className="w-4 h-4 text-brand" /> Generate
              </button>
            </div>
            <p className="text-[12px] text-ink-muted mt-2">They will be logged out on all devices and must sign in with the new password.</p>
            {error && <div className="mt-3 text-[13px] text-red-600 bg-red-50 p-2 rounded-md">{error}</div>}
            <div className="flex justify-end gap-2 pt-5">
              <button onClick={onClose} className="px-4 py-2 text-sm border rounded-md hover:bg-gray-50">Cancel</button>
              <button onClick={save} disabled={saving || !password} className="px-4 py-2 text-sm text-white bg-brand rounded-md hover:bg-brand-hover disabled:opacity-50">
                {saving ? 'Saving…' : 'Set password'}
              </button>
            </div>
          </>
        ) : (
          <>
            <p className="text-[12.5px] text-ink-muted mb-4">
              Share these login details with {target.name.split(' ')[0]}. This is the only time the password is shown.
            </p>
            <div className="bg-ink-bg border border-ink-border rounded-lg p-3 text-[13.5px] space-y-1 font-mono break-all">
              <div><span className="text-ink-muted">Login: </span>{target.email}</div>
              <div><span className="text-ink-muted">Password: </span>{password}</div>
            </div>
            <div className="flex justify-end gap-2 pt-5">
              <button onClick={copy} className="inline-flex items-center gap-1.5 px-4 py-2 text-sm border rounded-md hover:bg-gray-50">
                {copied ? <><Check className="w-4 h-4 text-green-600" /> Copied</> : <><Copy className="w-4 h-4" /> Copy</>}
              </button>
              <button onClick={onClose} className="px-4 py-2 text-sm text-white bg-brand rounded-md hover:bg-brand-hover">Done</button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
