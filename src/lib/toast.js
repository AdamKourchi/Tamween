import { el } from './dom.js';

const supportsPopover = Object.hasOwn(HTMLElement.prototype, 'popover');
const activeToasts = [];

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

function repositionToasts() {
  let offset = 0;
  for (const item of activeToasts) {
    item.style.setProperty('--toast-offset', `${offset}px`);
    offset += (item.offsetHeight || 52) + 8;
  }
}

export function showToast(message, variant = 'info', durationMs = 3600) {
  // Don't float toasts behind open modal dialogs; defer until closed
  const openModal = document.querySelector('dialog[open]');
  if (openModal) {
    openModal.addEventListener('close', () => showToast(message, variant, durationMs), { once: true });
    return;
  }

  const host = document.getElementById('toast-region');
  if (!host) return;

  const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const closeBtn = el('button', {
    type: 'button',
    class: 'toast-close',
    'aria-label': 'إغلاق الإشعار',
    ...(supportsPopover ? { popovertarget: id, popovertargetaction: 'hide' } : {}),
  }, '✕');

  const toastEl = el('div', {
    id,
    class: `toast-item is-${variant}`,
    ...(supportsPopover ? { popover: 'manual' } : {}),
  }, el('span', {}, message), closeBtn);

  let timer = null;
  let paused = false;

  const removeToast = () => {
    clearTimeout(timer);
    const idx = activeToasts.indexOf(toastEl);
    if (idx !== -1) activeToasts.splice(idx, 1);
    if (supportsPopover && toastEl.matches(':popover-open')) {
      try { toastEl.hidePopover(); } catch (_) { /* noop */ }
    }
    toastEl.remove();
    repositionToasts();
  };

  closeBtn.addEventListener('click', () => {
    const prevFocus = activeToasts[activeToasts.indexOf(toastEl) + 1]?.querySelector('.toast-close');
    removeToast();
    if (prevFocus) prevFocus.focus();
  });

  const scheduleDismiss = () => {
    clearTimeout(timer);
    if (paused) return;
    timer = setTimeout(removeToast, durationMs);
  };

  toastEl.addEventListener('focusin', () => {
    paused = true;
    clearTimeout(timer);
  });
  toastEl.addEventListener('focusout', () => {
    paused = false;
    scheduleDismiss();
  });
  toastEl.addEventListener('pointerenter', () => {
    paused = true;
    clearTimeout(timer);
  });
  toastEl.addEventListener('pointerleave', () => {
    paused = false;
    scheduleDismiss();
  });

  host.appendChild(toastEl);
  activeToasts.push(toastEl);

  if (supportsPopover) {
    toastEl.showPopover();
  }
  repositionToasts();
  announce(message);
  scheduleDismiss();
}
