import { barrierTypeInfo } from '../core/barrier-types';
import { barrierRows, type Dashboard, type MapModel, type Priority } from '../core/dashboard';
import type { SitePack } from '../core/schema';
import { aed } from './format';

const PRIORITY: Record<Priority, { label: string; className: string }> = {
  high: { label: 'High', className: 'badge badge-danger' },
  medium: { label: 'Medium', className: 'badge' },
  low: { label: 'Low', className: 'badge badge-outline' },
};
const STATUS: Record<'verified' | 'estimated' | 'unknown', { label: string; className: string }> = {
  verified: { label: 'Verified', className: 'badge badge-success' },
  estimated: { label: 'Estimated', className: 'badge badge-soft' },
  unknown: { label: 'Unknown', className: 'badge badge-outline' },
};

/**
 * Every barrier as a table row, in the style of the design's "Recent community reports": what it
 * is, where (the nearest place), its priority in the plan and how sure we are of it. The pills'
 * words carry the meaning; colour is a second cue.
 */
export function BarrierTable({ d, pack, model }: { d: Dashboard; pack: SitePack; model: MapModel }) {
  const rows = barrierRows(d, pack, model);
  const goDetail = () => {
    const h = document.getElementById('fixes-h');
    h?.scrollIntoView({ block: 'start' });
    h?.focus();
  };
  return (
    <section aria-labelledby="barriers-h" className="card table-card">
      <div className="card-head">
        <div>
          <h2 id="barriers-h">Barriers and their priority</h2>
          <p className="card-sub">Every barrier found, the plan's priority for its fix, and how sure we are that it is there.</p>
        </div>
        <button type="button" className="no-print" onClick={goDetail}>
          View ranked fixes
        </button>
      </div>
      <div className="table-scroll" tabIndex={0} role="group" aria-labelledby="barriers-h">
        <table className="data-table">
          <thead>
            <tr>
              <th scope="col">Barrier</th>
              <th scope="col">Location</th>
              <th scope="col">Fix cost</th>
              <th scope="col">Priority</th>
              <th scope="col">Status</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const b = r.barrier;
              const st = STATUS[b.verification.status];
              return (
                <tr key={b.id}>
                  <th scope="row">
                    #{r.number} {barrierTypeInfo(b.type).label}
                    <span className="cell-sub">{b.provenance === 'osm' ? 'From OpenStreetMap tags' : b.provenance === 'simulated' ? 'Simulated record' : 'From the audit'}</span>
                  </th>
                  <td>{r.near ? `Near ${r.near.name} (${Math.round(r.near.distanceM)} m)` : 'Not placed on the map'}</td>
                  <td>{b.fix?.costAED != null ? aed(b.fix.costAED) : b.fix ? 'Needs a cost' : 'No capital fix'}</td>
                  <td>
                    <span className={PRIORITY[r.priority].className}>{PRIORITY[r.priority].label}</span>
                    {r.step !== null && <span className="cell-sub">Step {r.step}</span>}
                  </td>
                  <td>
                    <span className={st.className}>{st.label}</span>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="hint">
        Priority restates the ranked plan for the current budget: <strong>High</strong>, funded within it; <strong>Medium</strong>, next if the budget
        grows; <strong>Low</strong>, fixing it unlocks no further key trip, or it has no cost yet. Status: <strong>Verified</strong> on foot,{' '}
        <strong>Estimated</strong> from map tags or a desk audit, <strong>Unknown</strong>. Distances are straight lines to the nearest entrance.
      </p>
    </section>
  );
}
