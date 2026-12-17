/**
 * Accessible form validation sync (:user-invalid + ARIA + fallback)
 * and password visibility toggles.
 */

const supportsUserInvalid = typeof CSS !== 'undefined' && CSS.supports?.('selector(:user-invalid)');
const dirtyState = new WeakMap();

function linkError(input, shown) {
  const errorId = input.dataset?.error;
  if (!errorId) return;
  const existing = (input.getAttribute('aria-describedby') || '')
    .split(/\s+/)
    .filter((id) => id && id !== errorId);
  if (shown) existing.push(errorId);
  if (existing.length) input.setAttribute('aria-describedby', existing.join(' '));
  else input.removeAttribute('aria-describedby');
}

export function syncFieldAria(el) {
  if (!el?.matches?.('input, select, textarea')) return;
  let isInvalid = false;

  if (supportsUserInvalid) {
    isInvalid = el.matches(':user-invalid');
  } else {
    isInvalid = el.classList.contains('user-invalid-fallback');
  }

  el.setAttribute('aria-invalid', isInvalid ? 'true' : 'false');
  linkError(el, isInvalid);
}

export function validateForm(form) {
  const controls = [...form.querySelectorAll('input, select, textarea')];
  let firstInvalid = null;

  for (const control of controls) {
    if (control.disabled || control.readOnly) continue;
    const ok = control.checkValidity();
    if (!supportsUserInvalid) {
      control.classList.toggle('user-invalid-fallback', !ok);
    }
    if (!ok) {
      control.setAttribute('aria-invalid', 'true');
      linkError(control, true);
      if (!firstInvalid) firstInvalid = control;
    } else {
      control.setAttribute('aria-invalid', 'false');
      linkError(control, false);
    }
  }

  if (firstInvalid) {
    // Trigger :user-invalid state across browsers without native bubbles
    if (supportsUserInvalid) {
      firstInvalid.classList.add('user-invalid-fallback');
    }
    firstInvalid.focus();
    return false;
  }
  return true;
}

export function resetFormValidation(form) {
  for (const el of form.querySelectorAll('input, select, textarea')) {
    dirtyState.delete(el);
    el.classList.remove('user-invalid-fallback');
    el.setAttribute('aria-invalid', 'false');
    linkError(el, false);
  }
}

export function initFormEnhancements() {
  document.querySelectorAll('input, select, textarea').forEach((el) => {
    if (!el.hasAttribute('aria-invalid')) el.setAttribute('aria-invalid', 'false');
  });

  document.addEventListener('blur', (e) => {
    const el = e.target;
    if (!el?.matches?.('input, select, textarea')) return;
    if (!supportsUserInvalid) {
      const s = dirtyState.get(el) || { interacted: false, blurred: false };
      s.blurred = true;
      dirtyState.set(el, s);
      if (s.interacted) el.classList.toggle('user-invalid-fallback', !el.validity.valid);
    }
    syncFieldAria(el);
  }, true);

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!el?.matches?.('input, select, textarea')) return;
    if (!supportsUserInvalid) {
      const s = dirtyState.get(el) || { interacted: false, blurred: false };
      s.interacted = true;
      dirtyState.set(el, s);
      if (s.blurred) el.classList.toggle('user-invalid-fallback', !el.validity.valid);
    }
    if (el.validity.valid) el.classList.remove('user-invalid-fallback');
    syncFieldAria(el);
  });

  document.addEventListener('change', (e) => {
    const el = e.target;
    if (!el?.matches?.('select, input[type="date"], input[type="datetime-local"]')) return;
    if (el.validity.valid) el.classList.remove('user-invalid-fallback');
    syncFieldAria(el);
  }, true);

  // Password show/hide toggles
  document.querySelectorAll('[data-toggle-password]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = document.getElementById(btn.dataset.togglePassword);
      if (!target) return;
      const reveal = target.type === 'password';
      target.type = reveal ? 'text' : 'password';
      btn.setAttribute('aria-pressed', reveal ? 'true' : 'false');
      btn.setAttribute('aria-label', reveal ? 'إخفاء كلمة المرور' : 'إظهار كلمة المرور');
      btn.querySelector('.eye-open')?.classList.toggle('hidden', reveal);
      btn.querySelector('.eye-closed')?.classList.toggle('hidden', !reveal);
      target.focus();
    });
  });
}
