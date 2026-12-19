import { showToast } from './toast.js';

let deferredPrompt = null;

function isStandaloneMode() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function isIOSDevice() {
  const ua = window.navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function initPWA() {
  // Register service worker in production / secure contexts
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('/sw.js').catch(() => {
        /* Ignore registration errors on unsupported local origins */
      });
    });
  }

  const installBox = document.getElementById('pwa-install-box');
  const installBtn = document.getElementById('pwa-install-btn');
  const installDialog = document.getElementById('pwa-install-dialog');
  const iosSteps = document.getElementById('pwa-steps-ios');
  const genericSteps = document.getElementById('pwa-steps-generic');

  if (!installBox || !installBtn) return;

  const hideInstallUI = () => {
    installBox.classList.add('hidden');
  };

  if (isStandaloneMode()) {
    hideInstallUI();
    return;
  }

  // Show the install button on the login screen whenever not already installed
  installBox.classList.remove('hidden');

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    installBox.classList.remove('hidden');
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    hideInstallUI();
    showToast('تم تثبيت التطبيق بنجاح على جهازك.', 'success');
  });

  installBtn.addEventListener('click', async () => {
    if (deferredPrompt) {
      installBtn.disabled = true;
      try {
        deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
          deferredPrompt = null;
          hideInstallUI();
        }
      } catch (_) {
        /* Ignore prompt cancellation */
      } finally {
        installBtn.disabled = false;
      }
      return;
    }

    // Fallback instructions dialog for iOS Safari or browsers without beforeinstallprompt
    if (installDialog) {
      const ios = isIOSDevice();
      iosSteps?.classList.toggle('hidden', !ios);
      genericSteps?.classList.toggle('hidden', ios);
      installDialog.showModal();
    } else {
      showToast('لتثبيت التطبيق، افتح قائمة المتصفح واختر "تثبيت التطبيق" أو "إضافة إلى الشاشة الرئيسية".', 'info', 5000);
    }
  });
}
