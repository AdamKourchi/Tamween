const STORAGE_KEY = 'color-scheme';

function getMeta() {
  return document.querySelector('meta[name="color-scheme"]');
}

function readStored() {
  try {
    const v = localStorage.getItem(STORAGE_KEY);
    return v === 'light' || v === 'dark' ? v : 'system';
  } catch (_) {
    return 'system';
  }
}

function applyScheme(mode) {
  const meta = getMeta();
  if (meta) {
    meta.setAttribute('content', mode === 'system' ? 'light dark' : mode);
  }
  try {
    if (mode === 'system') localStorage.removeItem(STORAGE_KEY);
    else localStorage.setItem(STORAGE_KEY, mode);
  } catch (_) {
    /* Storage unavailable; visual scheme still applied */
  }
}

export function initThemeControls() {
  const radios = document.querySelectorAll('input[name="theme-mode"]');
  const sysLabel = document.getElementById('theme-system-label');
  const mq = window.matchMedia('(prefers-color-scheme: dark)');

  const updateSystemLabel = () => {
    if (sysLabel) {
      sysLabel.textContent = mq.matches
        ? '🖥️ تلقائي (داكن حالياً)'
        : '🖥️ تلقائي (فاتح حالياً)';
    }
  };

  const syncRadios = () => {
    const current = readStored();
    radios.forEach((r) => {
      r.checked = r.value === current;
    });
  };

  radios.forEach((r) => {
    r.addEventListener('change', () => {
      if (r.checked) applyScheme(r.value);
    });
  });

  mq.addEventListener('change', updateSystemLabel);

  window.addEventListener('storage', (e) => {
    if (e.key === STORAGE_KEY) {
      applyScheme(readStored());
      syncRadios();
    }
  });

  updateSystemLabel();
  syncRadios();
}
