import type { Confidence } from '../core/confidence';
import type { TripEval } from '../core/metrics';
import type { ProfileId } from '../core/schema';

export const aed = (n: number) => `${Math.round(n).toLocaleString('en-US')} AED`;
export const pct = (x: number) => `${Math.round(x * 100)}%`;
export const km = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(2)} km` : `${Math.round(m)} m`);

export const PROFILE_LABEL: Record<ProfileId, string> = { wheelchair: 'Wheelchair users', blv: 'Blind or low-vision people' };
export const PROFILE_SHORT: Record<ProfileId, string> = { wheelchair: 'Wheelchair', blv: 'Blind / low vision' };
export const CONFIDENCE_LABEL: Record<Confidence, string> = { verified: 'Verified', estimated: 'Estimated', unknown: 'Unknown' };

export function outcomeText(e: Pick<TripEval, 'outcome'>): string {
  switch (e.outcome) {
    case 'passable':
      return 'Passable';
    case 'too_long':
      return 'Blocked: detour too long';
    case 'no_route':
      return 'Blocked: no route';
    case 'disconnected':
      return 'No path in the map data';
    case 'no_usable_entrance':
      return 'No step-free entrance';
  }
}

/** "11 Dec 2026" from YYYY-MM-DD, without time zone surprises. */
export function shortDate(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split('-').map(Number);
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${d} ${months[(m ?? 1) - 1]} ${y}`;
}
