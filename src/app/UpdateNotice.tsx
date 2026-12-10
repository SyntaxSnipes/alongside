import { useRegisterSW } from 'virtual:pwa-register/react';

/**
 * Registers the service worker and reports its state:
 * - first install finished → "ready to work offline" (dismissible)
 * - a newer build is waiting → offer a reload, never force one (an auditor may be mid-entry)
 * In `npm run dev` the plugin supplies a no-op, so nothing shows; offline only exists in a build.
 */
export function UpdateNotice() {
  const {
    offlineReady: [offlineReady, setOfflineReady],
    needRefresh: [needRefresh, setNeedRefresh],
    updateServiceWorker,
  } = useRegisterSW({
    onRegisterError(error: unknown) {
      console.error('Service worker registration failed', error);
    },
  });

  // The live region is always in the DOM so screen readers announce text added to it.
  return (
    <div className="notice-region" aria-live="polite">
      {needRefresh ? (
        <div className="notice wrap">
          <p>A new version of ButterflyNAV is ready. Reload when you are not in the middle of an entry.</p>
          <div className="notice-actions">
            <button type="button" onClick={() => void updateServiceWorker(true)}>
              Reload now
            </button>
            <button type="button" onClick={() => setNeedRefresh(false)}>
              Later
            </button>
          </div>
        </div>
      ) : offlineReady ? (
        <div className="notice wrap">
          <p>ButterflyNAV is ready to work offline.</p>
          <div className="notice-actions">
            <button type="button" onClick={() => setOfflineReady(false)}>
              Dismiss
            </button>
          </div>
        </div>
      ) : null}
    </div>
  );
}
