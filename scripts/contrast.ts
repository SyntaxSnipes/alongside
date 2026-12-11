/**
 * npm run contrast: checks every colour pair the pages use, in light and dark, against WCAG 2.2.
 * Reads src/styles/tokens.css itself, so the check cannot drift from the CSS. Exits 1 on a failure.
 *   text  4.5:1 (1.4.3)   large text and UI parts 3:1 (1.4.3, 1.4.11)   route lines 6.5:1 (design spec)
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export type Kind = 'text' | 'large' | 'ui' | 'route';
export const MIN: Record<Kind, number> = { text: 4.5, large: 3, ui: 3, route: 6.5 };

/**
 * [foreground, background, kind, what it is]. Names are tokens (without --) or #hex literals.
 * "a|b" as the foreground: a shape drawn in two colours (outline and fill); it is seen if either stands out.
 * "*" as the background: any colour at all (satellite imagery). For a two-colour shape the worst
 * case over every background is the square root of the contrast between its two colours (at the
 * background luminance where both contrasts are equal), so that is what is checked.
 */
export const PAIRS: readonly [string, string, Kind, string][] = [
  ['ink', 'bg', 'text', 'body text on the page'],
  ['ink', 'surface', 'text', 'text in cards and tables'],
  ['ink-muted', 'bg', 'text', 'helper text on the page'],
  ['ink-muted', 'surface', 'text', 'helper text in cards, table headers'],
  ['ink-muted', 'primary-tint', 'text', 'helper text in tint notices'],
  ['ink', 'primary-tint', 'text', 'text in tint notices'],
  ['ink', 'primary-tint-2', 'text', 'text on soft panels'],
  ['primary', 'bg', 'text', 'links and eyebrows on the page'],
  ['primary', 'surface', 'text', 'links in cards'],
  ['primary', 'primary-tint', 'text', 'tint chips and badges'],
  ['primary', 'primary-tint-2', 'text', '"In review" style badge'],
  ['on-primary', 'primary', 'text', 'primary buttons, active nav pill'],
  ['on-nav', 'nav-dark', 'text', 'sidebar links'],
  ['nav-label', 'nav-dark', 'text', 'sidebar section label'],
  ['on-nav', 'nav-dark-2', 'text', 'sidebar workspace card'],
  ['nav-label', 'nav-dark-2', 'text', 'sidebar workspace card, small text'],
  ['accent-lime', 'nav-dark', 'text', 'lime text on the dark sidebar'],
  ['on-lime', 'accent-lime', 'text', 'logo tile, lime pills'],
  ['danger', 'danger-bg', 'text', '"High" badges, barrier alerts'],
  ['danger', 'surface', 'text', 'danger text in cards'],
  ['success', 'success-bg', 'text', '"Fixed" badges'],
  ['placeholder', 'surface', 'text', 'input placeholders'],
  ['ink', 'map-land', 'text', 'map labels'],
  ['#111111', 'yel', 'text', 'SIMULATED banner'],
  ['control-border', 'surface', 'ui', 'input and button borders in cards'],
  ['control-border', 'bg', 'ui', 'input and button borders on the page'],
  ['focus', 'bg', 'ui', 'focus ring on the page'],
  ['focus', 'surface', 'ui', 'focus ring in cards'],
  ['accent-lime', 'nav-dark', 'ui', 'focus ring in the sidebar'],
  ['chart-1', 'chart-track', 'ui', 'bar 1 on its track'],
  ['chart-2', 'chart-track', 'ui', 'bar 2 on its track'],
  ['chart-3', 'chart-track', 'ui', 'bar 3 on its track'],
  ['chart-4', 'chart-track', 'ui', 'bar 4 on its track'],
  ['map-verified', 'map-land', 'ui', 'owner map: verified paths (solid)'],
  ['map-estimated', 'map-land', 'ui', 'owner map: estimated paths (dashed)'],
  ['map-unknown', 'map-land', 'ui', 'owner map: unknown paths (dotted)'],
  ['marker-stroke|yel', 'map-land', 'ui', 'owner map: barrier marker (outline or fill) against the map'],
  ['ink', 'map-land', 'ui', 'route map: your-report marker outline against the map'],
  ['ink', 'surface', 'text', 'route map: your-report marker "?"'],
  ['marker-stroke', 'yel', 'ui', 'owner map: barrier marker outline against its yellow fill'],
  ['map-today', 'map-land', 'route', 'owner map: trip route today'],
  ['map-plan', 'map-land', 'route', 'owner map: trip route with the plan'],
  ['primary-route', 'map-land', 'route', 'route page: the route line on the map'],
  ['primary-route', 'map-path', 'route', 'route page: the route line where it runs over a mapped path'],
  ['primary-route', 'surface', 'route', 'route page: line-pattern swatch beside each step'],
  ['on-nav', 'nav-dark', 'text', 'turn banner: instruction and buttons'],
  ['nav-label', 'nav-dark', 'ui', 'turn banner: button borders'],
  ['success', 'surface', 'text', 'route summary and audit: success text in cards'],
  ['ink-muted', 'primary-tint-2', 'text', 'audit: helper text in the location card'],
  ['map-path|map-halo', '*', 'ui', 'satellite imagery: route casing and its halo, against any colour of imagery'],
  ['map-path|map-halo', '*', 'ui', 'satellite imagery: position dot ring and halo, against any colour of imagery'],
  ['primary-route', 'map-path', 'ui', 'live map: position dot and heading arrow against their light ring'],
  ['control-border', 'map-land', 'ui', 'map controls: the panel\'s edge against the map'],
  ['primary', 'surface', 'ui', 'map controls: zoom slider fill and thumb'],
  ['danger', 'surface', 'ui', 'map controls: the compass needle\'s north half'],
  ['surface|ink', '*', 'ui', 'satellite imagery: numbered step circles (fill and outline), against any colour'],
  ['yel|marker-stroke', '*', 'ui', 'satellite imagery: barrier markers (fill and outline), against any colour'],
  ['primary|map-path', '*', 'ui', 'satellite imagery: start and end dots (fill and outline), against any colour'],
  ['ink', 'surface', 'text', 'satellite imagery: the imagery credit on the map'],
  ['#111111', 'yel', 'text', 'live banner: SIMULATED walk label'],
  ['on-nav', 'nav-dark', 'large', 'live banner: distance to the next turn'],
  ['on-nav', 'banner', 'text', 'live turn banner (design B5): instruction'],
  ['accent-lime', 'banner', 'text', 'live turn banner: distance and step line in lime'],
  ['on-lime', 'accent-lime', 'ui', 'live turn banner and arrival: icon on the lime tile'],
  ['danger', 'danger-bg', 'ui', 'route page: alert banner icon'],
  ['danger', 'bg', 'ui', 'audit: the barrier card\'s border on the page'],
  ['danger', 'surface', 'ui', 'audit: warning icon in the barrier card\'s white tile'],
  ['primary', 'primary-tint', 'ui', 'tab bar: current tab underline and icon'],
  ['ink-muted', 'surface', 'ui', 'tab bar: other tabs\' icons'],
];

/** Custom properties of the first block matching `selector`, e.g. ":root {" or ":root[data-theme='dark'] {". */
export function tokensIn(css: string, selector: string): Record<string, string> {
  const at = css.indexOf(selector);
  if (at < 0) throw new Error(`no ${selector} block in tokens.css`);
  const body = css.slice(at + selector.length, css.indexOf('}', at));
  const out: Record<string, string> = {};
  for (const m of body.matchAll(/--([a-z0-9-]+)\s*:\s*([^;]+);/g)) out[m[1]!] = m[2]!.trim();
  return out;
}

export function themes(css: string): Record<'light' | 'dark', Record<string, string>> {
  const light = tokensIn(css, ':root {');
  return { light, dark: { ...light, ...tokensIn(css, ":root[data-theme='dark'] {") } };
}

function resolve(t: Record<string, string>, name: string, seen = 0): string {
  if (name.startsWith('#')) return name;
  const v = t[name];
  if (v === undefined) throw new Error(`unknown token --${name}`);
  const ref = /^var\(--([a-z0-9-]+)\)$/.exec(v);
  if (ref) {
    if (seen > 8) throw new Error(`token loop at --${name}`);
    return resolve(t, ref[1]!, seen + 1);
  }
  if (!/^#[0-9a-f]{6}$/i.test(v)) throw new Error(`--${name} is not a 6-digit hex colour: ${v}`);
  return v;
}

function luminance(hex: string): number {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((x) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0]! + 0.7152 * c[1]! + 0.0722 * c[2]!;
}

export function ratio(a: string, b: string): number {
  const [l1, l2] = [luminance(a), luminance(b)].sort((x, y) => y - x) as [number, number];
  return (l1 + 0.05) / (l2 + 0.05);
}

export interface Row {
  theme: 'light' | 'dark';
  fg: string;
  bg: string;
  kind: Kind;
  what: string;
  fgHex: string;
  bgHex: string;
  ratio: number;
  pass: boolean;
}

export function checkContrast(css: string): Row[] {
  const t = themes(css);
  return (['light', 'dark'] as const).flatMap((theme) =>
    PAIRS.map(([fg, bg, kind, what]) => {
      if (bg === '*') {
        const [a, b] = fg.split('|').map((f) => resolve(t[theme], f)) as [string, string];
        const r = Math.sqrt(ratio(a, b));
        return { theme, fg, bg, kind, what, fgHex: `${a}|${b}`, bgHex: 'any colour', ratio: r, pass: r >= MIN[kind] };
      }
      const bgHex = resolve(t[theme], bg);
      const best = fg
        .split('|')
        .map((f) => ({ hex: resolve(t[theme], f), r: ratio(resolve(t[theme], f), bgHex) }))
        .sort((a, b) => b.r - a.r)[0]!;
      const fgHex = best.hex;
      const r = best.r;
      return { theme, fg, bg, kind, what, fgHex, bgHex, ratio: r, pass: r >= MIN[kind] };
    }),
  );
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const rows = checkContrast(readFileSync(join(import.meta.dirname, '../src/styles/tokens.css'), 'utf8'));
  for (const theme of ['light', 'dark'] as const) {
    console.log(`\n${theme.toUpperCase()}`);
    console.log(`  ${'ratio'.padStart(6)}  ${'need'.padStart(4)}  ${'foreground'.padEnd(28)} ${'background'.padEnd(24)} use`);
    for (const r of rows.filter((x) => x.theme === theme)) {
      console.log(
        `  ${r.ratio.toFixed(2).padStart(6)}  ${MIN[r.kind].toFixed(1).padStart(4)}  ${`${r.fg} ${r.fgHex}`.padEnd(28)} ${`${r.bg} ${r.bgHex}`.padEnd(24)} ${r.what}${r.pass ? '' : '   FAIL'}`,
      );
    }
  }
  const failed = rows.filter((r) => !r.pass);
  console.log(`\n${rows.length - failed.length} of ${rows.length} pairs pass.`);
  if (failed.length > 0) process.exit(1);
}
