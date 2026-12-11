import { describe, expect, it } from 'vitest';
import { exactPlace, matchCount, normalise, placeLabel, searchPlaces } from '../../src/core/place-search';
import type { Place } from '../../src/core/schema';

const P = (id: string, name: string, category: Place['category'], aka?: string[]): Place => ({
  id,
  name,
  category,
  entrances: [{ nodeId: 'n1', accessibleEntrance: null }],
  provenance: 'osm',
  ...(aka ? { aka } : {}),
});
const places: Place[] = [
  P('kl-men', "KL Men's Dorms", 'dorm'),
  P('mn-men', 'Dorm MN', 'dorm'),
  P('ab-women', 'AB Women', 'dorm'),
  P('esb', 'Engineering Sciences Building', 'classroom', ['ESB', 'Engineering and Science Building']),
  P('main-building', 'Main Building', 'classroom', ['Main Building Auditorium', 'MB']),
  P('library', 'Library', 'library', ['AUS Library']),
  P('main-gate', 'Main Gate', 'gate'),
  P('bus-main-gate', 'Bus stop: Main Gate drop-off', 'bus_stop'),
  P('bus-library', 'Bus stop: Library', 'bus_stop'),
  P('mosque', 'Mosque', 'prayer'),
];
const ids = (q: string) => searchPlaces(places, q).flatMap((g) => g.matches.map((m) => m.place.id));
const groups = (q: string) => searchPlaces(places, q).map((g) => g.label);

describe('searchPlaces', () => {
  it('an empty query lists every place, grouped in the fixed category order', () => {
    expect(matchCount(searchPlaces(places, '  '))).toBe(10);
    expect(groups('')).toEqual(['Dorms', 'Teaching buildings', 'Library', 'Prayer', 'Gates', 'Bus stops']);
    expect(ids('').slice(0, 3)).toEqual(['ab-women', 'mn-men', 'kl-men']); // alphabetical within a group
  });

  it('matches the start of words in the name, not any substring', () => {
    expect(ids('lib')).toEqual(['library', 'bus-library']);
    expect(ids('ibrary')).toEqual([]);
    expect(ids('mn')).toEqual(['mn-men']);
  });

  it('needs every word, in any field and any order', () => {
    expect(ids('men dorm')).toEqual(['kl-men']); // "Dorm MN" has no word starting "men"
    expect(ids('dorm men')).toEqual(['kl-men']);
    expect(ids('dorm mn')).toEqual(['mn-men']);
    expect(ids('women dorm')).toEqual(['ab-women']); // "women" begins only "Women", not "Men's"
  });

  it('matches categories by label and synonyms', () => {
    expect(ids('dorm')).toEqual(['mn-men', 'kl-men', 'ab-women']); // name starting "Dorm" first
    expect(groups('gate')).toEqual(['Gates', 'Bus stops']); // "Main Gate drop-off" has "Gate" in its name
    expect(ids('bus')).toEqual(['bus-library', 'bus-main-gate']);
    expect(ids('residence')).toEqual(['ab-women', 'mn-men', 'kl-men']);
    expect(ids('mosque')).toEqual(['mosque']);
    expect(ids('prayer')).toEqual(['mosque']);
  });

  it('matches other names and says which one', () => {
    const esb = searchPlaces(places, 'esb')[0]!.matches[0]!;
    expect(esb).toMatchObject({ via: 'aka', aka: 'ESB' });
    expect(ids('auditorium')).toEqual(['main-building']);
    expect(searchPlaces(places, 'engineering')[0]!.matches[0]!.via).toBe('name');
  });

  it('ranks a name starting with the query first, then other names', () => {
    const P2 = [P('a', 'Building Annex', 'classroom'), P('b', 'Arts Building', 'classroom'), P('c', 'Zeta', 'classroom', ['Building Z'])];
    expect(searchPlaces(P2, 'building')[0]!.matches.map((m) => m.place.id)).toEqual(['a', 'b', 'c']);
  });

  it('ignores case, accents and punctuation', () => {
    expect(normalise("KL Men's  Dorms")).toBe('kl men s dorms');
    expect(normalise('Café')).toBe('cafe');
    expect(ids("KL MEN'S")).toEqual(['kl-men']);
    expect(ids('bus stop: library')).toEqual(['bus-library']);
  });

  it('finds nothing for an unknown word', () => {
    expect(searchPlaces(places, 'zzz')).toEqual([]);
  });
});

describe('exactPlace and placeLabel', () => {
  it('finds the one place whose name or other name is the text', () => {
    expect(exactPlace(places, 'library')?.id).toBe('library');
    expect(exactPlace(places, 'ESB')?.id).toBe('esb');
    expect(exactPlace(places, 'lib')).toBeNull();
    expect(exactPlace(places, '')).toBeNull();
  });
  it('labels a place with its category', () => {
    expect(placeLabel(places[3]!)).toBe('Engineering Sciences Building (teaching)');
    expect(placeLabel(places[7]!)).toBe('Bus stop: Main Gate drop-off (bus stop)');
  });
});
