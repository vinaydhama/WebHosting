(function (root) {
  'use strict';

  function create({ checkbox, status, storageKey, testTitle, testBody, onEnabled }) {
    let enabled = false;
    let pending = false;
    let registrationPromise;
    const note = message => { status.textContent = message; };
    const save = value => { try { root.localStorage.setItem(storageKey, value ? 'enabled' : 'disabled'); } catch (_) {} };
    let saved = false;
    try { saved = root.localStorage.getItem(storageKey) === 'enabled'; enabled = saved && root.Notification?.permission === 'granted'; } catch (_) {}
    checkbox.checked = enabled;
    if (saved && !enabled) { save(false); note('Browser notification permission is no longer allowed. Check browser site settings.'); }
    root.document?.addEventListener('visibilitychange', () => {
      if (enabled && root.Notification?.permission !== 'granted') {
        enabled = false; checkbox.checked = false; save(false);
        note('Browser notification permission is no longer allowed. Check browser site settings.');
      }
    });

    async function registration() {
      if (!root.isSecureContext || !root.navigator?.serviceWorker) return null;
      if (!registrationPromise) {
        registrationPromise = (async () => {
          const workerUrl = new URL('notification-worker.js', root.location.href);
          const reg = await root.navigator.serviceWorker.register(workerUrl.href);
          if (reg.active) return reg;
          let timeout;
          try {
            return await Promise.race([
              root.navigator.serviceWorker.ready,
              new Promise((_, reject) => { timeout = setTimeout(() => reject(new Error('Notification service did not start.')), 10000); })
            ]);
          } finally { clearTimeout(timeout); }
        })().catch(error => { registrationPromise = null; throw error; });
      }
      return registrationPromise;
    }

    async function deliver(title, options) {
      if (!root.isSecureContext) throw new Error('Open this page over HTTPS (or localhost on this device) to enable notifications.');
      if (!root.Notification || root.Notification.permission !== 'granted') throw new Error('Notification permission is not allowed. Check browser site settings.');
      let reg = null;
      try { reg = await registration(); } catch (_) { /* Desktop browsers may support Notification directly. */ }
      if (reg?.showNotification) await reg.showNotification(title, options);
      else new root.Notification(title, options);
    }

    async function show(title, options = {}) {
      if (!enabled) return false;
      try { await deliver(title, options); return true; }
      catch (_) { note('Could not display a browser alert. Check site and device notification settings; on-page updates still work.'); return false; }
    }

    checkbox.addEventListener('change', async () => {
      if (pending) return;
      if (!checkbox.checked) {
        enabled = false; save(false);
        note('Browser alerts are off for this page. On-page updates still work.');
        return;
      }
      if (!root.isSecureContext) {
        checkbox.checked = false; save(false);
        note('Open this page over HTTPS (or localhost on this device) to enable notifications.'); return;
      }
      if (!root.Notification) {
        checkbox.checked = false; save(false);
        note('Notifications are unavailable here. On iPhone/iPad, use an HTTPS Home Screen web app on iOS 16.4 or newer.'); return;
      }
      pending = true; checkbox.disabled = true;
      try {
        if (root.Notification.permission === 'denied') throw new Error('Notifications are blocked. Allow them in browser site settings and device settings.');
        const permission = root.Notification.permission === 'granted' ? 'granted' : await root.Notification.requestPermission();
        if (permission !== 'granted') throw new Error(permission === 'denied' ? 'Notifications are blocked. Allow them in browser site settings and device settings.' : 'Notification permission was not granted.');
        await deliver(testTitle, { body:testBody, tag:storageKey + '-test' });
        enabled = true; save(true); checkbox.checked = true;
        note('Browser alerts enabled. Keep this page open; background or closed-page delivery is not guaranteed.');
        if (onEnabled) onEnabled();
      } catch (error) {
        enabled = false; save(false); checkbox.checked = false;
        note(error?.message || 'Could not display a browser alert. Check browser and device settings.');
      } finally { pending = false; checkbox.disabled = false; }
    });
    return { show, isEnabled: () => enabled && root.Notification?.permission === 'granted' };
  }
  root.EejoBrowserAlerts = { create };
})(window);