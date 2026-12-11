import { useEffect, useRef } from 'react';
import type { XY } from '../core/dashboard';
import { pointAtAlong } from '../core/live-nav';
import { between, easeHeading, GPS_TWEEN_S, simAlong } from '../core/smooth';
import type { Motion, Position } from './useLiveNav';

/**
 * Draws the live position every animation frame, without re-rendering React. The simulator is
 * interpolated along the route; GPS readings (and the simulator off the route) glide to the new
 * point over about a second. With reduced motion the dot jumps to each new position instead.
 * `draw` returns false while the map is not ready, so the frame is offered again.
 */
export function useSmoothPosition(motion: () => Motion | null, draw: (p: Position) => boolean) {
  const fns = useRef({ motion, draw });
  fns.current = { motion, draw };
  useEffect(() => {
    const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
    let frame = 0;
    let last: number | null = null;
    let shown: Position | null = null;
    let along: { line: unknown; m: number } | null = null;
    let tween: { to: Position; from: XY; t: number } | null = null;
    let drawn = '';
    const step = (now: number) => {
      frame = requestAnimationFrame(step);
      const dt = last === null ? 0 : Math.min(0.1, (now - last) / 1000);
      last = now;
      const m = fns.current.motion();
      if (!m) return;
      let xy: XY;
      let heading: number | null;
      if (reduced.matches) {
        ({ xy, headingDeg: heading } = m.pos);
        along = null;
        tween = null;
      } else if (m.walk) {
        const { line, tickM, mps } = m.walk;
        const from = along?.line === line ? along.m : tickM;
        along = { line, m: simAlong(from, tickM, mps, dt) };
        const at = pointAtAlong(line, along.m);
        xy = at.xy;
        heading = at.headingDeg;
        tween = null;
      } else {
        along = null;
        if (tween?.to !== m.pos) tween = { to: m.pos, from: shown?.xy ?? m.pos.xy, t: 0 };
        tween.t += dt;
        xy = between(tween.from, m.pos.xy, tween.t / GPS_TWEEN_S);
        heading = m.pos.headingDeg;
      }
      if (heading !== null && shown && shown.headingDeg !== null && !reduced.matches) heading = easeHeading(shown.headingDeg, heading, dt);
      shown = { xy, headingDeg: heading, accuracyM: m.pos.accuracyM };
      const key = `${xy[0].toFixed(2)},${xy[1].toFixed(2)},${heading?.toFixed(0)},${shown.accuracyM}`;
      // Redraw only on change, so a person standing still costs nothing but this comparison.
      if (key !== drawn && fns.current.draw(shown)) drawn = key;
    };
    frame = requestAnimationFrame(step);
    return () => cancelAnimationFrame(frame);
  }, []);
}
