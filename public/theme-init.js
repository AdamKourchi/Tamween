/* Synchronous theme initialization before first paint to prevent FOUC */
(function () {
  try {
    var saved = localStorage.getItem('color-scheme');
    var meta = document.querySelector('meta[name="color-scheme"]');
    if (meta && (saved === 'light' || saved === 'dark')) {
      meta.setAttribute('content', saved);
    }
  } catch (_) {
    /* Storage blocked; stay on system default "light dark" */
  }
})();
