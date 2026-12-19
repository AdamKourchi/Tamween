import { Notyf } from 'notyf';
import 'notyf/notyf.min.css';

function escapeHtml(text) {
  return String(text ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function announce(text) {
  if (typeof document.ariaNotify === 'function') {
    document.ariaNotify(text);
    return;
  }
  const region = document.getElementById('sr-announcer');
  if (!region) return;
  region.textContent = '';
  requestAnimationFrame(() => {
    region.textContent = text;
  });
}

let notyfInstance = null;

function getNotyf() {
  if (!notyfInstance) {
    notyfInstance = new Notyf({
      duration: 3600,
      ripple: false,
      dismissible: true,
      position: { x: 'center', y: 'top' },
      types: [
        {
          type: 'success',
          className: 'app-toast app-toast--success',
          background: '#15803d',
          icon: {
            className: 'notyf__icon--success',
            tagName: 'i',
          },
        },
        {
          type: 'error',
          className: 'app-toast app-toast--error',
          background: '#b91c1c',
          icon: {
            className: 'notyf__icon--error',
            tagName: 'i',
          },
        },
        {
          type: 'info',
          className: 'app-toast app-toast--info',
          background: '#0369a1',
          icon: false,
        },
      ],
    });
  }
  return notyfInstance;
}

export function showToast(message, variant = 'info', durationMs = 3600) {
  const safeVariant = variant === 'success' || variant === 'error' ? variant : 'info';
  const text = String(message ?? '');
  if (!text) return;

  getNotyf().open({
    type: safeVariant,
    message: escapeHtml(text),
    duration: durationMs,
  });

  announce(text);
}
