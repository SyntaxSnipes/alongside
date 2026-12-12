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

/** The demo pack's mark: small, fixed to the top edge, over every page and map. */
export const DemoMark = () => <p className="demo-mark">SIMULATED</p>;
