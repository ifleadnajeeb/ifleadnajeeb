import { useEffect, useState } from 'react';
import { Check } from 'lucide-react';
import { configService, type ConfigItem } from '@/features/config/services/config.service';
import { cn } from '@/shared/utils/cn';

/** A lead's services are stored together in one field: "Website Development, Logo Brandkit". */
export const splitServices = (s?: string | null) => (s ?? '').split(',').map((x) => x.trim()).filter(Boolean);
export const joinServices = (list: string[]) => list.join(', ');

/** Tap to select one or more services. */
export function ServicePicker({ value, onChange }: { value: string[]; onChange: (v: string[]) => void }) {
  const [items, setItems] = useState<ConfigItem[] | null>(null);
  useEffect(() => { configService.list('service').then(setItems).catch(() => setItems([])); }, []);
  if (items === null) return <p className="text-[12px] text-ink-muted">Loading services…</p>;
  // keep services already on the lead even if they were later removed from Configuration
  const names = [...items.map((s: any) => s.name as string), ...value.filter((v) => !items.some((s: any) => s.name === v))];
  if (!names.length) return <p className="text-[12px] text-ink-muted">No services yet. Add them in Configuration → Service.</p>;
  return (
    <div className="flex flex-wrap gap-1.5">
      {names.map((n) => {
        const on = value.includes(n);
        return (
          <button type="button" key={n} aria-pressed={on} onClick={() => onChange(on ? value.filter((x) => x !== n) : [...value, n])}
            className={cn('h-8 px-3 rounded-full text-[13px] border inline-flex items-center gap-1 transition-colors',
              on ? 'bg-brand text-white border-brand' : 'bg-white border-ink-border text-ink hover:border-brand')}>
            {on && <Check className="w-3.5 h-3.5" />}{n}
          </button>
        );
      })}
    </div>
  );
}
