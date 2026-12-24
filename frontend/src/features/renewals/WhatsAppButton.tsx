import { cn } from '@/shared/utils/cn';
import { Renewal, daysLeft, fmtDay } from './renewals';

/** Phone number in the form WhatsApp wants: digits only, with India's 91 in front of a 10-digit number */
export function waNumber(phone?: string) {
  let d = String(phone || '').replace(/\D/g, '');
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (d.length === 10) d = '91' + d;
  return d.length >= 11 ? d : '';
}

/** The renewal reminder sent to the client */
export function renewalMessage(r: Pick<Renewal, 'clientName' | 'domain' | 'renewalDate'>) {
  const left = daysLeft(r.renewalDate);
  const when = left < 0
    ? `expired on ${fmtDay(r.renewalDate)}`
    : left === 0 ? `is due for renewal today (${fmtDay(r.renewalDate)})`
    : `is due for renewal on ${fmtDay(r.renewalDate)} (in ${left} day${left === 1 ? '' : 's'})`;
  return [
    `Hello ${r.clientName},`,
    '',
    `This is a friendly reminder from Creatif Group of Companies: your domain *${r.domain}* ${when}.`,
    '',
    left < 0
      ? 'Please renew it as soon as possible so your website and emails come back online.'
      : left === 0
        ? 'Please renew it today so your website and emails keep working without interruption.'
        : 'Please renew it before the due date so your website and emails keep working without interruption.',
    '',
    'Reply to this message and we will take care of the renewal for you.',
    'Thank you!',
  ].join('\n');
}

export const waLink = (r: Pick<Renewal, 'clientName' | 'domain' | 'renewalDate' | 'phone'>) =>
  `https://wa.me/${waNumber(r.phone)}?text=${encodeURIComponent(renewalMessage(r))}`;

function WhatsAppIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden="true">
      <path d="M17.47 14.38c-.3-.15-1.76-.87-2.03-.97-.27-.1-.47-.15-.67.15-.2.3-.77.97-.94 1.17-.17.2-.35.22-.65.07-.3-.15-1.26-.46-2.4-1.48-.89-.79-1.49-1.77-1.66-2.07-.17-.3-.02-.46.13-.61.13-.13.3-.35.45-.52.15-.17.2-.3.3-.5.1-.2.05-.37-.02-.52-.08-.15-.67-1.62-.92-2.22-.24-.58-.49-.5-.67-.51h-.57c-.2 0-.52.07-.8.37-.27.3-1.04 1.02-1.04 2.48s1.07 2.88 1.21 3.08c.15.2 2.1 3.2 5.08 4.49.71.31 1.26.49 1.7.63.71.23 1.36.2 1.87.12.57-.09 1.76-.72 2.01-1.41.25-.7.25-1.29.17-1.41-.07-.13-.27-.2-.57-.35zM12.05 21.5h-.01a9.43 9.43 0 0 1-4.8-1.31l-.35-.2-3.57.93.95-3.48-.22-.36a9.4 9.4 0 0 1-1.44-5.02c0-5.2 4.24-9.44 9.45-9.44a9.4 9.4 0 0 1 6.68 2.77 9.38 9.38 0 0 1 2.76 6.68c0 5.21-4.24 9.44-9.45 9.44zm8.04-17.48A11.3 11.3 0 0 0 12.05.7C5.78.7.68 5.8.68 12.06c0 2 .52 3.96 1.52 5.68L.58 23.7l6.1-1.6a11.33 11.33 0 0 0 5.37 1.37h.01c6.26 0 11.36-5.1 11.37-11.36a11.3 11.3 0 0 0-3.34-8.08z" />
    </svg>
  );
}

/** Green WhatsApp button: opens WhatsApp with the renewal reminder already typed for that client's number */
export function WhatsAppButton({ r, label, className }: { r: Pick<Renewal, 'clientName' | 'domain' | 'renewalDate' | 'phone'>; label?: string; className?: string }) {
  const ok = !!waNumber(r.phone);
  return (
    <a
      href={ok ? waLink(r) : undefined}
      target="_blank"
      rel="noopener noreferrer"
      onClick={(e) => { e.stopPropagation(); if (!ok) { e.preventDefault(); alert('Add a valid phone number for this client first.'); } }}
      title={ok ? `Send renewal reminder to ${r.clientName} on WhatsApp` : 'No valid number'}
      className={cn(
        'inline-flex items-center justify-center gap-1.5 rounded-full font-medium transition-all shrink-0',
        label ? 'h-8 px-3 text-[12.5px]' : 'w-8 h-8',
        ok ? 'bg-[#25D366] text-white hover:bg-[#1ebe5b] hover:shadow-md active:scale-95' : 'bg-gray-100 text-gray-400 cursor-not-allowed',
        className,
      )}
    >
      <WhatsAppIcon className="w-4 h-4" />
      {label && <span>{label}</span>}
    </a>
  );
}
