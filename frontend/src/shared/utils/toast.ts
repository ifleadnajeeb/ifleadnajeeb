/**
 * Small "saved" message in the bottom-right corner that slides in and fades out by itself.
 * No provider needed: call toast('Lead updated') from anywhere.
 */
type Tone = 'success' | 'error' | 'info';

const STYLE_ID = 'app-toast-style';
const CSS = `
.app-toast-wrap{position:fixed;right:20px;bottom:88px;z-index:9999;display:flex;flex-direction:column;gap:8px;pointer-events:none}
.app-toast{pointer-events:auto;display:flex;align-items:flex-start;gap:10px;min-width:260px;max-width:380px;padding:12px 14px;border-radius:12px;
  background:#fff;border:1px solid #e5e7eb;box-shadow:0 10px 30px -8px rgba(0,0,0,.25);font:500 13.5px/1.4 inherit;color:#1f2937;
  animation:app-toast-in .32s cubic-bezier(.2,.9,.3,1.2) both}
.app-toast.out{animation:app-toast-out .25s ease-in both}
.app-toast .dot{flex:none;width:22px;height:22px;border-radius:999px;display:flex;align-items:center;justify-content:center;color:#fff;font-size:13px;font-weight:700}
.app-toast.success .dot{background:#16a34a}.app-toast.error .dot{background:#dc2626}.app-toast.info .dot{background:#e71d33}
.app-toast small{display:block;color:#6b7280;font-weight:400;font-size:12.5px;margin-top:1px}
@keyframes app-toast-in{from{opacity:0;transform:translateY(12px) scale(.96)}to{opacity:1;transform:none}}
@keyframes app-toast-out{to{opacity:0;transform:translateX(24px)}}
`;

function wrap() {
  if (!document.getElementById(STYLE_ID)) {
    const s = document.createElement('style');
    s.id = STYLE_ID; s.textContent = CSS;
    document.head.appendChild(s);
  }
  let w = document.querySelector<HTMLDivElement>('.app-toast-wrap');
  if (!w) { w = document.createElement('div'); w.className = 'app-toast-wrap'; document.body.appendChild(w); }
  return w;
}

export function toast(title: string, detail?: string, tone: Tone = 'success', ms = 2800) {
  if (typeof document === 'undefined') return;
  const el = document.createElement('div');
  el.className = `app-toast ${tone}`;
  el.setAttribute('role', 'status');
  const dot = document.createElement('span');
  dot.className = 'dot';
  dot.textContent = tone === 'success' ? '✓' : tone === 'error' ? '!' : 'i';
  const text = document.createElement('div');
  text.textContent = title;
  if (detail) { const sm = document.createElement('small'); sm.textContent = detail; text.appendChild(sm); }
  el.append(dot, text);
  wrap().appendChild(el);
  const close = () => { el.classList.add('out'); setTimeout(() => el.remove(), 260); };
  el.addEventListener('click', close);
  setTimeout(close, ms);
}
