import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MessageCircle, Globe, Facebook, Instagram, Mail, CalendarDays, HardDrive, CreditCard, BarChart3,
  CheckCircle2, AlertCircle, XCircle, CircleSlash, Clock, Copy, Check, Plug, Unplug, FlaskConical, Settings2,
  ScrollText, X, ExternalLink, KeyRound, Lock, RefreshCw,
} from 'lucide-react';
import { api } from '@/shared/api/client';
import { toast } from '@/shared/utils/toast';
import { cn } from '@/shared/utils/cn';

/* ───────── API ───────── */

type Status = 'connected' | 'needs_test' | 'error' | 'disconnected' | 'not_configured' | 'not_available';
interface Integration {
  key: string; name: string; description: string; features: string[]; docs: string; pending: string | null; testable: boolean;
  requiredEnv: string[]; optionalEnv: string[]; missingEnv: string[]; status: Status;
  enabled: boolean; account: string | null; lastTestAt: string | null; lastTestOk: boolean | null; lastError: string | null; lastSyncAt: string | null;
  webhookUrl?: string; endpoint?: string | null; snippet?: string | null; allowedSites?: string[]; ownerId?: string | null; events?: string[];
  stats?: { label: string; value: string | number }[];
}
interface ListResponse { integrations: Integration[]; owners: { id: string; name: string; role: string }[] }
interface LogRow { id: string; at: string; kind: 'test' | 'settings' | 'event'; ok: boolean; text: string; by: string | null }
type TestResult = { result: { ok: boolean; account: string | null; error: string | null }; integration: Integration };

const svc = {
  list: async () => (await api.get('/integrations')).data.data as ListResponse,
  logs: async (key: string) => (await api.get(`/integrations/${key}/logs`)).data.data as LogRow[],
  test: async (key: string) => (await api.post(`/integrations/${key}/test`)).data.data as TestResult,
  connect: async (key: string) => (await api.post(`/integrations/${key}/connect`)).data.data as TestResult,
  disconnect: async (key: string) => (await api.post(`/integrations/${key}/disconnect`)).data.data as Integration,
  configure: async (key: string, body: Record<string, unknown>) => (await api.patch(`/integrations/${key}`, body)).data.data as Integration,
};
const errMsg = (e: any) => e?.response?.data?.message || e?.message || 'Something went wrong';

/* ───────── helpers ───────── */

const ICONS: Record<string, typeof Globe> = {
  whatsapp: MessageCircle, website: Globe, facebook_leads: Facebook, instagram: Instagram, gmail: Mail,
  google_calendar: CalendarDays, google_drive: HardDrive, razorpay: CreditCard, google_analytics: BarChart3,
};
const STATUS: Record<Status, { label: string; cls: string; icon: typeof Globe }> = {
  connected: { label: 'Connected', cls: 'bg-green-50 text-green-700 border-green-200', icon: CheckCircle2 },
  needs_test: { label: 'Not tested yet', cls: 'bg-amber-50 text-amber-800 border-amber-200', icon: Clock },
  error: { label: 'Error', cls: 'bg-red-50 text-red-700 border-red-200', icon: XCircle },
  disconnected: { label: 'Disconnected', cls: 'bg-gray-100 text-gray-700 border-gray-200', icon: CircleSlash },
  not_configured: { label: 'Not configured', cls: 'bg-amber-50 text-amber-800 border-amber-200', icon: AlertCircle },
  not_available: { label: 'Not available yet', cls: 'bg-gray-100 text-gray-600 border-gray-200', icon: Lock },
};
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { timeZone: 'Asia/Kolkata', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : 'Never');

function CopyField({ label, value, multiline }: { label: string; value: string; multiline?: boolean }) {
  const [done, setDone] = useState(false);
  const copy = async () => { try { await navigator.clipboard.writeText(value); setDone(true); setTimeout(() => setDone(false), 1500); } catch { toast('Could not copy', undefined, 'error'); } };
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted mb-1">{label}</div>
      <div className="flex items-start gap-2">
        {multiline
          ? <pre className="flex-1 min-w-0 text-[11.5px] bg-ink-bg border border-ink-border rounded-md p-2 max-h-40 overflow-auto whitespace-pre-wrap break-all">{value}</pre>
          : <code className="flex-1 min-w-0 text-[12px] bg-ink-bg border border-ink-border rounded-md px-2 py-1.5 truncate" title={value}>{value}</code>}
        <button onClick={copy} className="h-8 px-2 rounded-md border border-ink-border bg-white text-[12px] flex items-center gap-1 shrink-0 hover:bg-gray-50" aria-label={`Copy ${label}`}>
          {done ? <Check className="w-3.5 h-3.5 text-green-600" /> : <Copy className="w-3.5 h-3.5" />}{done ? 'Copied' : 'Copy'}
        </button>
      </div>
    </div>
  );
}

/* ───────── panel ───────── */

export default function IntegrationsPanel() {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ['integrations'], queryFn: svc.list });
  const [logsFor, setLogsFor] = useState<Integration | null>(null);
  const [configFor, setConfigFor] = useState<Integration | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const run = async (key: string, what: 'test' | 'connect' | 'disconnect') => {
    setBusy(key + what);
    try {
      if (what === 'disconnect') {
        await svc.disconnect(key);
        toast('Disconnected', undefined, 'success');
      } else {
        const r = await (what === 'test' ? svc.test(key) : svc.connect(key));
        if (r.result.ok) toast(what === 'connect' ? 'Connected and tested' : 'Test passed', r.result.account ?? undefined, 'success');
        else toast('Test failed', r.result.error ?? undefined, 'error');
      }
      await qc.invalidateQueries({ queryKey: ['integrations'] });
    } catch (e) {
      toast(what === 'disconnect' ? 'Could not disconnect' : 'Could not complete', errMsg(e), 'error');
    } finally { setBusy(null); }
  };

  if (q.isError) {
    const forbidden = (q.error as any)?.response?.status === 403;
    return <div className="bg-white border border-ink-border rounded-xl p-8 text-center text-ink-muted text-[13.5px]"><Lock className="w-6 h-6 mx-auto mb-2" />{forbidden ? 'Integrations are for Admin only.' : errMsg(q.error)}</div>;
  }
  if (!q.data) return <div className="text-[13px] text-ink-muted">Loading integrations…</div>;
  const list = q.data.integrations;
  const counts = { connected: list.filter((i) => i.status === 'connected').length, attention: list.filter((i) => ['error', 'needs_test', 'not_configured'].includes(i.status)).length };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex-1 min-w-[240px]">
          <h2 className="text-lg font-semibold text-ink">Integrations</h2>
          <p className="text-[13px] text-ink-muted">Official APIs only. Keys stay on the server (Render Environment) and are never shown here.</p>
        </div>
        <span className="text-[12.5px] text-ink-muted">{counts.connected} connected · {counts.attention} need attention</span>
        <button onClick={() => q.refetch()} className="h-8 px-3 rounded-md border border-ink-border bg-white text-[12.5px] flex items-center gap-1.5 hover:bg-gray-50">
          <RefreshCw className={cn('w-3.5 h-3.5', q.isFetching && 'animate-spin')} />Refresh
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-4 items-start">
        {list.map((i) => <Card key={i.key} i={i} busy={busy} run={run} onLogs={() => setLogsFor(i)} onConfigure={() => setConfigFor(i)} />)}
      </div>

      {logsFor && <LogsModal i={logsFor} onClose={() => setLogsFor(null)} />}
      {configFor && <ConfigureModal i={list.find((x) => x.key === configFor.key) ?? configFor} owners={q.data.owners} onClose={() => setConfigFor(null)} />}
    </div>
  );
}

function Card({ i, busy, run, onLogs, onConfigure }: { i: Integration; busy: string | null; run: (k: string, w: 'test' | 'connect' | 'disconnect') => void; onLogs: () => void; onConfigure: () => void }) {
  const Icon = ICONS[i.key] ?? Plug;
  const st = STATUS[i.status];
  const [open, setOpen] = useState(false);
  const can = !i.pending && i.missingEnv.length === 0;
  const configurable = ['website', 'facebook_leads'].includes(i.key);
  const btn = 'h-8 px-3 rounded-md text-[12.5px] font-medium flex items-center gap-1.5 disabled:opacity-50 disabled:cursor-not-allowed';

  return (
    <section className={cn('bg-white border rounded-xl p-4 flex flex-col min-w-0', i.status === 'error' ? 'border-red-200' : 'border-ink-border')} aria-label={i.name}>
      <div className="flex items-start gap-3">
        <div className="w-10 h-10 rounded-lg bg-ink-bg flex items-center justify-center shrink-0"><Icon className="w-5 h-5 text-ink" /></div>
        <div className="flex-1 min-w-0">
          <h3 className="text-[14.5px] font-semibold text-ink">{i.name}</h3>
          <p className="text-[12.5px] text-ink-muted">{i.description}</p>
        </div>
        <span className={cn('text-[11px] font-semibold px-2 py-1 rounded-full border flex items-center gap-1 shrink-0', st.cls)}><st.icon className="w-3 h-3" />{st.label}</span>
      </div>

      {!i.pending && <dl className="grid grid-cols-2 gap-x-4 gap-y-1.5 mt-3 text-[12.5px]">
        <div className="min-w-0"><dt className="text-ink-muted">Connected account</dt><dd className="text-ink font-medium truncate" title={i.account ?? ''}>{i.account ?? '—'}</dd></div>
        <div><dt className="text-ink-muted">Last synchronisation</dt><dd className="text-ink">{i.pending ? '—' : when(i.lastSyncAt)}</dd></div>
        <div><dt className="text-ink-muted">Last test</dt><dd className={cn(i.lastTestOk === false ? 'text-red-700' : 'text-ink')}>{i.lastTestAt ? `${i.lastTestOk ? 'Passed' : 'Failed'} · ${when(i.lastTestAt)}` : 'Never'}</dd></div>
        {i.stats && i.stats.length > 0 && <div><dt className="text-ink-muted">{i.stats[0].label}</dt><dd className="text-ink font-medium">{i.stats[0].value}</dd></div>}
      </dl>}

      {i.lastError && <div className="mt-3 text-[12.5px] bg-red-50 border border-red-200 text-red-700 rounded-md px-2.5 py-2 flex gap-1.5"><XCircle className="w-3.5 h-3.5 mt-0.5 shrink-0" /><span className="break-words min-w-0">{i.lastError}</span></div>}
      {i.pending && <div className="mt-3 text-[12.5px] bg-ink-bg border border-ink-border text-ink-muted rounded-md px-2.5 py-2">{i.pending}</div>}
      {!i.pending && i.missingEnv.length > 0 && (
        <div className="mt-3 text-[12.5px] bg-amber-50 border border-amber-200 text-amber-900 rounded-md px-2.5 py-2">
          <div className="font-medium flex items-center gap-1"><KeyRound className="w-3.5 h-3.5" />Add these in Render → Environment, then redeploy:</div>
          <div className="flex flex-wrap gap-1 mt-1">{i.missingEnv.map((n) => <code key={n} className="bg-amber-100 px-1.5 rounded text-[11.5px]">{n}</code>)}</div>
        </div>
      )}

      <button onClick={() => setOpen(!open)} className="text-[12px] text-brand font-medium mt-3 self-start">{open ? 'Hide details' : 'Features and setup'}</button>
      {open && (
        <div className="mt-2 space-y-3">
          <div>
            <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted mb-1">Available features</div>
            <ul className="text-[12.5px] text-ink space-y-0.5">{i.features.map((f) => <li key={f} className="flex gap-1.5"><Check className="w-3.5 h-3.5 text-green-600 mt-0.5 shrink-0" />{f}</li>)}</ul>
          </div>
          {i.requiredEnv.length > 0 && (
            <div>
              <div className="text-[11px] font-semibold uppercase tracking-wide text-ink-muted mb-1">Server keys (names only)</div>
              <div className="flex flex-wrap gap-1.5">
                {[...i.requiredEnv, ...i.optionalEnv].map((n) => {
                  const set = !i.missingEnv.includes(n);
                  const optional = i.optionalEnv.includes(n);
                  return <span key={n} className={cn('text-[11.5px] px-1.5 py-0.5 rounded border flex items-center gap-1', set || optional ? 'border-ink-border text-ink' : 'border-amber-300 text-amber-800 bg-amber-50')}>
                    {i.pending ? null : !optional && (set ? <Check className="w-3 h-3 text-green-600" /> : <X className="w-3 h-3" />)}{n}{optional && <span className="text-ink-muted">(optional)</span>}
                  </span>;
                })}
              </div>
            </div>
          )}
          {i.webhookUrl && <CopyField label="Webhook URL (paste in the provider's dashboard)" value={i.webhookUrl} />}
          {i.events && <p className="text-[12px] text-ink-muted">Webhook events to enable: {i.events.join(', ')}. Use the same webhook secret as RAZORPAY_WEBHOOK_SECRET.</p>}
          {i.key === 'whatsapp' && <p className="text-[12px] text-ink-muted">Use META_VERIFY_TOKEN as the verify token and subscribe to the "messages" field. Free text is only sent inside Meta's 24-hour window; after that the Inbox asks for an approved template. STOP and START are handled automatically.</p>}
          {i.key === 'facebook_leads' && <p className="text-[12px] text-ink-muted">Subscribe the Page to the "leadgen" field. META_PAGE_ACCESS_TOKEN needs the leads_retrieval and pages_manage_metadata permissions.</p>}
          {i.endpoint && <CopyField label="Enquiry address" value={i.endpoint} />}
          {i.snippet && <CopyField label="Form code for your website" value={i.snippet} multiline />}
          {i.stats && i.stats.length > 1 && (
            <div className="grid grid-cols-3 gap-2">
              {i.stats.map((s) => <div key={s.label} className="bg-ink-bg rounded-md px-2 py-1.5"><div className="text-[11px] text-ink-muted">{s.label}</div><div className="text-[13px] font-semibold text-ink">{s.value}</div></div>)}
            </div>
          )}
          {i.docs && <a href={i.docs} target="_blank" rel="noreferrer" className="text-[12px] text-brand inline-flex items-center gap-1">Official documentation<ExternalLink className="w-3 h-3" /></a>}
        </div>
      )}

      {!i.pending && <div className="flex flex-wrap gap-2 mt-auto pt-4">
        {i.enabled && i.status !== 'not_configured' && !i.pending && i.lastTestAt ? (
          <button disabled={!!busy} onClick={() => { if (confirm(`Disconnect ${i.name}? ${i.key === 'whatsapp' ? 'WhatsApp replies from the CRM will stop until you connect again.' : 'New events will be ignored until you connect again.'}`)) run(i.key, 'disconnect'); }}
            className={cn(btn, 'border border-ink-border bg-white text-ink hover:bg-gray-50')}><Unplug className="w-3.5 h-3.5" />{busy === i.key + 'disconnect' ? 'Disconnecting…' : 'Disconnect'}</button>
        ) : (
          <button disabled={!can || !!busy} onClick={() => run(i.key, 'connect')} title={!can ? (i.pending ? 'Not available yet' : 'Add the server keys first') : ''}
            className={cn(btn, 'bg-brand text-white hover:bg-brand-hover')}><Plug className="w-3.5 h-3.5" />{busy === i.key + 'connect' ? 'Connecting…' : 'Connect'}</button>
        )}
        <button disabled={!can || !!busy} onClick={() => run(i.key, 'test')} className={cn(btn, 'border border-ink-border bg-white text-ink hover:bg-gray-50')}>
          <FlaskConical className="w-3.5 h-3.5" />{busy === i.key + 'test' ? 'Testing…' : 'Test connection'}
        </button>
        {configurable && <button disabled={!can} onClick={onConfigure} className={cn(btn, 'border border-ink-border bg-white text-ink hover:bg-gray-50')}><Settings2 className="w-3.5 h-3.5" />Configure</button>}
        <button onClick={onLogs} className={cn(btn, 'border border-ink-border bg-white text-ink hover:bg-gray-50')}><ScrollText className="w-3.5 h-3.5" />View logs</button>
      </div>}
    </section>
  );
}

function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  return (
    <div className="fixed inset-0 z-50 bg-black/40 flex items-end sm:items-center justify-center p-0 sm:p-4" onClick={onClose}>
      <div role="dialog" aria-label={title} className="bg-white w-full sm:max-w-xl rounded-t-2xl sm:rounded-xl max-h-[85vh] flex flex-col" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center px-4 py-3 border-b border-ink-border"><h3 className="text-[15px] font-semibold text-ink flex-1">{title}</h3><button onClick={onClose} aria-label="Close" className="p-1 rounded hover:bg-gray-100"><X className="w-4 h-4" /></button></div>
        <div className="p-4 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

function LogsModal({ i, onClose }: { i: Integration; onClose: () => void }) {
  const q = useQuery({ queryKey: ['integration-logs', i.key], queryFn: () => svc.logs(i.key) });
  return (
    <Modal title={`${i.name} · logs`} onClose={onClose}>
      {!q.data ? <p className="text-[13px] text-ink-muted">{q.isError ? errMsg(q.error) : 'Loading…'}</p> : q.data.length === 0 ? <p className="text-[13px] text-ink-muted">Nothing logged yet.</p> : (
        <ul className="divide-y divide-ink-border">
          {q.data.map((l) => (
            <li key={l.id} className="py-2 flex gap-2 text-[13px]">
              {l.kind === 'settings' ? <Settings2 className="w-4 h-4 text-ink-muted mt-0.5 shrink-0" /> : l.ok ? <CheckCircle2 className="w-4 h-4 text-green-600 mt-0.5 shrink-0" /> : <XCircle className="w-4 h-4 text-red-600 mt-0.5 shrink-0" />}
              <div className="flex-1 min-w-0"><div className="text-ink break-words">{l.text}</div><div className="text-[11.5px] text-ink-muted">{when(l.at)}{l.by ? ` · ${l.by}` : ''}</div></div>
            </li>
          ))}
        </ul>
      )}
    </Modal>
  );
}

function ConfigureModal({ i, owners, onClose }: { i: Integration; owners: ListResponse['owners']; onClose: () => void }) {
  const qc = useQueryClient();
  const [ownerId, setOwnerId] = useState(i.ownerId ?? '');
  const [sites, setSites] = useState((i.allowedSites ?? []).join(', '));
  const [regen, setRegen] = useState(false);
  const save = useMutation({
    mutationFn: () => svc.configure(i.key, {
      ownerId: ownerId || null,
      ...(i.key === 'website' ? { allowedSites: sites.split(/[\s,]+/).filter(Boolean), regenerateKey: regen } : {}),
    }),
    onSuccess: async () => { toast('Saved', undefined, 'success'); await qc.invalidateQueries({ queryKey: ['integrations'] }); onClose(); },
    onError: (e) => toast('Could not save', errMsg(e), 'error'),
  });
  return (
    <Modal title={`Configure ${i.name}`} onClose={onClose}>
      <div className="space-y-4 text-[13px]">
        <label className="block">
          <span className="font-medium text-ink">New leads go to</span>
          <select value={ownerId} onChange={(e) => setOwnerId(e.target.value)} className="mt-1 w-full h-9 px-2 border border-ink-border rounded-md bg-white">
            <option value="">An Admin (default)</option>
            {owners.map((o) => <option key={o.id} value={o.id}>{o.name} · {o.role === 'BDM' ? 'GM' : o.role.replace('_', ' ')}</option>)}
          </select>
          <span className="text-[12px] text-ink-muted">An enquiry from a number already in the CRM is added to that lead and stays with its owner.</span>
        </label>
        {i.key === 'website' && (
          <>
            <label className="block">
              <span className="font-medium text-ink">Allowed websites</span>
              <input value={sites} onChange={(e) => setSites(e.target.value)} placeholder="creatifgroup.com, creatif.in" className="mt-1 w-full h-9 px-2 border border-ink-border rounded-md" />
              <span className="text-[12px] text-ink-muted">Only these sites (and their subdomains) can send enquiries. Leave empty to allow any site.</span>
            </label>
            <label className="flex items-start gap-2">
              <input type="checkbox" checked={regen} onChange={(e) => setRegen(e.target.checked)} className="mt-0.5" />
              <span><span className="font-medium text-ink">Create a new form key</span><br /><span className="text-[12px] text-ink-muted">The form code already on your website will stop working until you paste the new code.</span></span>
            </label>
          </>
        )}
        <div className="flex justify-end gap-2 pt-1">
          <button onClick={onClose} className="h-9 px-4 rounded-md border border-ink-border">Cancel</button>
          <button disabled={save.isPending} onClick={() => save.mutate()} className="h-9 px-4 rounded-md bg-brand text-white font-medium disabled:opacity-50">{save.isPending ? 'Saving…' : 'Save'}</button>
        </div>
      </div>
    </Modal>
  );
}
