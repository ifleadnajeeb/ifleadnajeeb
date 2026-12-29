import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Sparkles, Search, X, ChevronRight } from 'lucide-react';
import { useAuth } from '@/app/providers/auth-provider';
import { api } from '@/shared/api/client';
import { cn } from '@/shared/utils/cn';
import { ASSISTANT_ROLES } from './assistant';
import { CustomerAssistant } from './CustomerAssistant';

type LeadHit = { id: string; name: string; phone?: string | null; status: string; company?: string | null };

/** Dashboard entry point: pick one of your customers and open the AI Sales Assistant for them. */
export function SalesAssistantCard({ className }: { className?: string }) {
  const { user } = useAuth();
  const [q, setQ] = useState('');
  const [debounced, setDebounced] = useState('');
  const [open, setOpen] = useState<LeadHit | null>(null);
  useEffect(() => { const t = setTimeout(() => setDebounced(q.trim()), 300); return () => clearTimeout(t); }, [q]);
  const allowed = ASSISTANT_ROLES.includes(String(user?.role || '').toUpperCase());
  // Leads list is already limited on the server to what this employee may see.
  const hits = useQuery({
    queryKey: ['leads', 'assistant-pick', debounced],
    queryFn: () => api.get('/leads', { params: { search: debounced || undefined, view: 'all', pageSize: 6, sortBy: 'updatedAt' } }).then((r) => {
      const d = r.data; return (Array.isArray(d) ? d : Array.isArray(d?.data) ? d.data : []) as LeadHit[];
    }),
    enabled: allowed,
    staleTime: 30_000,
  });
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(null); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  if (!allowed) return null;

  return (
    <div className={cn('bg-white border border-ink-border rounded-xl p-4 shadow-sm', className)}>
      <div className="flex items-center gap-2 mb-3">
        <div className="w-8 h-8 rounded-lg bg-brand-light flex items-center justify-center"><Sparkles className="w-4 h-4 text-brand" /></div>
        <div className="flex-1 min-w-0">
          <div className="text-[14px] font-semibold text-ink">AI Sales Assistant</div>
          <div className="text-[11.5px] text-ink-muted">Summaries, replies and next steps for your customers</div>
        </div>
      </div>
      <div className="relative mb-2">
        <Search className="w-4 h-4 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Find a customer by name or phone…" className="w-full h-9 pl-8 pr-3 border border-ink-border rounded-md text-[13px] focus:outline-none focus:border-brand" />
      </div>
      <div className="divide-y divide-ink-border">
        {hits.isLoading && <div className="text-[12.5px] text-ink-muted py-2">Loading…</div>}
        {hits.data?.length === 0 && <div className="text-[12.5px] text-ink-muted py-2">No customers found.</div>}
        {hits.data?.map((l) => (
          <button key={l.id} onClick={() => setOpen(l)} className="w-full flex items-center gap-2 py-2 text-left hover:bg-ink-bg/50 rounded px-1">
            <div className="flex-1 min-w-0"><div className="text-[13px] text-ink font-medium truncate">{l.name}</div><div className="text-[11.5px] text-ink-muted truncate">{[l.phone, l.company, l.status?.replace(/_/g, ' ').toLowerCase()].filter(Boolean).join(' · ')}</div></div>
            <ChevronRight className="w-4 h-4 text-ink-muted" />
          </button>
        ))}
      </div>

      {open && (
        <div className="fixed inset-0 z-[80] bg-black/40 flex justify-end" onMouseDown={(e) => { if (e.target === e.currentTarget) setOpen(null); }}>
          <div className="bg-ink-bg w-full max-w-[640px] h-full overflow-y-auto shadow-2xl">
            <div className="sticky top-0 z-10 bg-white border-b border-ink-border px-4 py-3 flex items-center gap-2">
              <div className="flex-1 min-w-0 font-semibold text-ink truncate">{open.name}</div>
              <button onClick={() => setOpen(null)} className="w-8 h-8 rounded-md hover:bg-ink-bg flex items-center justify-center" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <div className="p-4"><CustomerAssistant leadId={open.id} /></div>
          </div>
        </div>
      )}
    </div>
  );
}
