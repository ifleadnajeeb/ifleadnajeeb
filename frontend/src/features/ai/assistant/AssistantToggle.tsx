import { useState } from 'react';
import { Sparkles, ChevronRight } from 'lucide-react';
import { useAuth } from '@/app/providers/auth-provider';
import { ASSISTANT_ROLES, Target } from './assistant';
import { CustomerAssistant } from './CustomerAssistant';

/** A button that opens the AI Sales Assistant in place, so the AI only runs when someone asks for it. */
export function AssistantToggle(t: Target) {
  const { user } = useAuth();
  const [open, setOpen] = useState(false);
  if (!ASSISTANT_ROLES.includes(String(user?.role || '').toUpperCase())) return null;
  if (open) return <CustomerAssistant {...t} />;
  return (
    <button onClick={() => setOpen(true)} className="w-full bg-white border border-ink-border rounded-xl px-5 py-4 flex items-center gap-3 text-left hover:border-brand hover:shadow-sm transition-all">
      <div className="w-9 h-9 rounded-lg bg-brand-light flex items-center justify-center"><Sparkles className="w-4 h-4 text-brand" /></div>
      <div className="flex-1"><div className="text-[14px] font-semibold text-ink">AI Sales Assistant</div><div className="text-[12px] text-ink-muted">Summary, requirements, suggested replies and next steps</div></div>
      <ChevronRight className="w-4 h-4 text-ink-muted" />
    </button>
  );
}
