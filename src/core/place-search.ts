/**
 * Place search for the start and destination comboboxes. Pure: no DOM, no React.
 *
 * Every word typed must begin a word of the place's name, one of its other names (aka), or its
 * category label or synonyms. "lib" finds Library; "men dorm" finds the men's halls; "bus" finds
 * every bus stop. Matching the start of words (not any substring) keeps a short query like "a" from
 * matching nearly everything.
 */
import type { Place, PlaceCategory } from './schema';

/** Category labels as shown to people, in the order groups are listed. */
export const CATEGORY_LABEL: Readonly<Record<PlaceCategory, string>> = {
  dorm: 'dorm',
  classroom: 'teaching',
  library: 'library',
  services: 'services',
  clinic: 'clinic',
  sports: 'sport',
  prayer: 'prayer',
  gate: 'gate',
  bus_stop: 'bus stop',
  parking: 'parking',
  other: 'other',
};

/** Group headings, plural, in display order. */
export const CATEGORY_GROUP: Readonly<Record<PlaceCategory, string>> = {
  dorm: 'Dorms',
  classroom: 'Teaching buildings',
  library: 'Library',
  services: 'Services',
  clinic: 'Clinic',
  sports: 'Sport',
  prayer: 'Prayer',
  gate: 'Gates',
  bus_stop: 'Bus stops',
  parking: 'Parking',
  other: 'Other places',
};

/** Extra words that find a category, beyond its label. */
const CATEGORY_SYNONYMS: Readonly<Record<PlaceCategory, readonly string[]>> = {
  dorm: ['dorms', 'residence', 'hall', 'halls', 'housing'],
  classroom: ['classroom', 'class', 'academic', 'building'],
  library: [],
  services: ['food', 'shop'],
  clinic: ['health', 'medical'],
  sports: ['sports', 'gym'],
  prayer: ['mosque'],
  gate: ['gates', 'entrance'],
  bus_stop: ['stops'],
  parking: ['car'],
  other: [],
};

const ORDER = Object.keys(CATEGORY_LABEL) as PlaceCategory[];

/** Lower case, accents removed, punctuation as spaces: "KL Men's Dorms" → "kl men s dorms". */
export function normalise(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();
}
const words = (s: string): string[] => normalise(s).split(' ').filter(Boolean);
const allBegin = (query: readonly string[], target: readonly string[]): boolean => query.every((q) => target.some((t) => t.startsWith(q)));

export interface PlaceMatch {
  place: Place;
  /** Which field matched every word: shown so people see why a place is listed. */
  via: 'name' | 'aka' | 'mixed';
  /** The other name that matched, when via is 'aka'. */
  aka?: string;
}
export interface PlaceGroup {
  category: PlaceCategory;
  label: string;
  matches: PlaceMatch[];
}

/**
 * Places matching `query`, grouped by category in a fixed order (so a screen reader user meets
 * the groups in the same order every time). Within a group: names starting with the query first,
 * then other name matches, then the rest, each alphabetical. An empty query lists every place.
 */
export function searchPlaces(places: readonly Place[], query: string): PlaceGroup[] {
  const q = words(query);
  const byCat = new Map<PlaceCategory, { m: PlaceMatch; rank: number }[]>();
  const nq = normalise(query);
  for (const place of places) {
    let m: PlaceMatch | null = null;
    let rank = 3;
    const name = words(place.name);
    const akaHit = (place.aka ?? []).find((a) => allBegin(q, words(a)));
    if (allBegin(q, name)) {
      m = { place, via: 'name' };
      rank = nq && normalise(place.name).startsWith(nq) ? 0 : 1;
    } else if (akaHit !== undefined) {
      m = { place, via: 'aka', aka: akaHit };
      rank = 2;
    } else {
      const all = [...name, ...(place.aka ?? []).flatMap(words), ...words(CATEGORY_LABEL[place.category]), ...CATEGORY_SYNONYMS[place.category]];
      if (allBegin(q, all)) m = { place, via: 'mixed' };
    }
    if (!m) continue;
    const list = byCat.get(place.category) ?? [];
    list.push({ m, rank });
    byCat.set(place.category, list);
  }
  return ORDER.filter((c) => byCat.has(c)).map((category) => ({
    category,
    label: CATEGORY_GROUP[category],
    matches: byCat
      .get(category)!
      .sort((a, b) => a.rank - b.rank || a.m.place.name.localeCompare(b.m.place.name))
      .map((x) => x.m),
  }));
}

export function matchCount(groups: readonly PlaceGroup[]): number {
  return groups.reduce((n, g) => n + g.matches.length, 0);
}

/** The one place whose name or other name is exactly `text` (ignoring case and punctuation), if any. */
export function exactPlace(places: readonly Place[], text: string): Place | null {
  const t = normalise(text);
  if (!t) return null;
  const hits = places.filter((p) => normalise(p.name) === t || (p.aka ?? []).some((a) => normalise(a) === t));
  return hits.length === 1 ? hits[0]! : null;
}

/** "Engineering Sciences Building (teaching)": the label used in lists and error messages. */
export function placeLabel(p: Pick<Place, 'name' | 'category'>): string {
  return `${p.name} (${CATEGORY_LABEL[p.category]})`;
}
