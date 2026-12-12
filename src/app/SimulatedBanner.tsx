import { useEffect, useRef } from 'react';

/**
 * Persistent banner shown whenever the loaded site pack contains simulated data.
 * The word SIMULATED carries the meaning; the yellow is reinforcement, not the only signal.
 */
export function SimulatedBanner({ show }: { show: boolean }) {
  if (!show) return null;
  return (
    <div className="sim-banner" role="note" aria-label="Simulated data warning">
      <div className="wrap">
        <strong>SIMULATED DATA.</strong> Some or all of this site's data is invented for demonstration.
        Do not quote these numbers as measured.
      </div>
    </div>
  );
}

/**
 * The demo pack's label, on every page while it is loaded. It stays at the top while the page
 * scrolls, so it is in every screenshot and video frame.
 */
export function DemoBanner({ audit }: { audit: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  // Sticky things below it (the route map) need to know how much room it takes.
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const root = document.documentElement;
    const watch = new ResizeObserver(() => root.style.setProperty('--demo-banner-h', `${el.offsetHeight}px`));
    watch.observe(el);
    return () => {
      watch.disconnect();
      root.style.removeProperty('--demo-banner-h');
    };
  }, []);
  return (
    <div ref={ref} className="sim-banner demo-banner" role="note" aria-label="Demo data warning">
      <strong>Demo data, not surveyed.</strong> SIMULATED: the verified and estimated path labels are invented.
      {audit && ' Records saved on this page still go to the real AUS pilot.'}
    </div>
  );
}

/** The same label as a small tag, for views that cover the page (full-screen and live maps). */
export const DemoTag = () => <p className="demo-tag">Demo data, not surveyed</p>;
