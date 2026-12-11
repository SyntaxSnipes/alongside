import type { MarkerShape, XY } from '../core/dashboard';

// SVG path strings shared by the owner map and the route page's map.

/** Polylines in map units as one SVG path. */
export const pathD = (lines: readonly (readonly XY[])[]) =>
  lines.map((pts) => `M${pts.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`).join('L')}`).join('');

/** A marker shape centred on a point; r is the radius in map units. */
export function shapePath(shape: MarkerShape, [x, y]: XY, r: number): string {
  const poly = (n: number, rot: number) =>
    `M${Array.from({ length: n }, (_, i) => {
      const a = rot + (i * 2 * Math.PI) / n;
      return `${(x + r * Math.cos(a)).toFixed(1)} ${(y + r * Math.sin(a)).toFixed(1)}`;
    }).join('L')}Z`;
  switch (shape) {
    case 'triangle':
      return poly(3, -Math.PI / 2);
    case 'square':
      return poly(4, Math.PI / 4);
    case 'diamond':
      return poly(4, 0);
    case 'pentagon':
      return poly(5, -Math.PI / 2);
    case 'circle':
      return `M${x - r} ${y}a${r} ${r} 0 1 0 ${2 * r} 0a${r} ${r} 0 1 0 ${-2 * r} 0Z`;
  }
}

/** The "your report" marker's outline: a hexagon, unlike every barrier shape (triangle, square, diamond, circle, pentagon). */
export function hexagonPath([x, y]: XY, r: number): string {
  return `M${Array.from({ length: 6 }, (_, i) => {
    const a = (i * Math.PI) / 3;
    return `${(x + r * Math.cos(a)).toFixed(1)} ${(y + r * Math.sin(a)).toFixed(1)}`;
  }).join('L')}Z`;
}
